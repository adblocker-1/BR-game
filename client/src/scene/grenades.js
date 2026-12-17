// Granaten im Bild: fliegende/rollende Granaten (Flug rechnet der Client mit shared/grenades.js selbst nach),
// Rauchwolken und die Flugbahn-Vorschau beim Bereithalten.
// Leistung: Alle Rauchwolken zusammen sind EIN Zeichenaufruf (InstancedMesh aus weichen Flächen, die zur
// Kamera zeigen), die Vorschau ebenfalls (Punkte als InstancedMesh). Keine Partikelsysteme pro Wolke.
import * as THREE from 'three';
import { mesh, canvasTexture } from './toon.js';
import {
  createGrenade, advanceGrenade, predictPath, smokeRadius, insideSmoke, SMOKE, FRAG, THROW,
} from '../../../shared/grenades.js';

const MAX_CLOUDS = 8; // gleichzeitig dargestellte Rauchwolken (älteste fallen zuerst weg)
const PUFFS = 16; // Flächen je Wolke
const MAX_DOTS = 200; // Punkte der Flugbahn-Vorschau
const PATH_COLORS = { frag: '#ff7a4d', smoke: '#e4ebf2' };

// Granatenmodelle (auch für die Bodenbeute)
export function createGrenadeMesh(kind) {
  const g = new THREE.Group();
  if (kind === 'frag') {
    const body = mesh(new THREE.SphereGeometry(0.075, 12, 10).scale(1, 1.2, 1), '#4f5d3a', { outline: 0.004 });
    g.add(body);
    // Rillen (Splittermantel) als dunkle Ringe
    for (const y of [-0.035, 0, 0.035]) {
      const ring = mesh(new THREE.TorusGeometry(0.073 * Math.cos(Math.asin(y / 0.09)), 0.006, 4, 16).rotateX(Math.PI / 2), '#36402a', { outline: false });
      ring.position.y = y;
      g.add(ring);
    }
    const cap = mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.035, 10), '#9aa0a6', { outline: 0.003 });
    cap.position.y = 0.1;
    g.add(cap);
    const lever = mesh(new THREE.BoxGeometry(0.018, 0.11, 0.012), '#b8bec4', { outline: false });
    lever.position.set(0.035, 0.07, 0);
    lever.rotation.z = -0.35;
    g.add(lever);
    const pin = mesh(new THREE.TorusGeometry(0.02, 0.004, 4, 12), '#d8c27a', { outline: false });
    pin.position.set(-0.03, 0.115, 0);
    g.add(pin);
  } else {
    const can = mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.2, 12), '#8f969e', { outline: 0.004 });
    g.add(can);
    const band = mesh(new THREE.CylinderGeometry(0.057, 0.057, 0.045, 12), '#e9eef4', { outline: false });
    band.position.y = 0.035;
    g.add(band);
    const top = mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.03, 10), '#5c636b', { outline: 0.003 });
    top.position.y = 0.115;
    g.add(top);
    const lever = mesh(new THREE.BoxGeometry(0.016, 0.12, 0.01), '#c4c9ce', { outline: false });
    lever.position.set(0.058, 0.03, 0);
    g.add(lever);
  }
  return g;
}

function cloudTexture() {
  return canvasTexture(128, 128, (ctx, w, h) => {
    // Mehrere weiche Kreise übereinander: wirkt wie ein Wattebausch statt einer glatten Scheibe
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 18; i++) {
      const a = rnd() * Math.PI * 2;
      const d = rnd() * w * 0.2;
      const x = w / 2 + Math.cos(a) * d;
      const y = h / 2 + Math.sin(a) * d;
      const r = w * (0.16 + rnd() * 0.18);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,0.62)');
      g.addColorStop(0.6, 'rgba(255,255,255,0.36)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
  });
}

function smokeMaterial(map) {
  return new THREE.ShaderMaterial({
    uniforms: { uMap: { value: map }, uColor: { value: new THREE.Color('#d9dde2') }, uShadow: { value: new THREE.Color('#9aa1aa') } },
    vertexShader: /* glsl */`
      attribute float aAlpha;
      attribute float aSeed;
      varying vec2 vUv;
      varying float vAlpha;
      varying float vShade;
      void main() {
        vec4 c = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float s = length(instanceMatrix[0].xyz);
        float a = aSeed * 6.2832;
        vec2 p = mat2(cos(a), -sin(a), sin(a), cos(a)) * position.xy;
        c.xy += p * s;
        gl_Position = projectionMatrix * c;
        vUv = uv;
        // Direkt vor der Kamera ausblenden (dort übernimmt der Schleier über dem Bild)
        vAlpha = aAlpha * smoothstep(0.4, 2.5, -c.z);
        vShade = clamp(0.55 + position.y * 0.9 + aSeed * 0.15, 0.0, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uMap;
      uniform vec3 uColor;
      uniform vec3 uShadow;
      varying vec2 vUv;
      varying float vAlpha;
      varying float vShade;
      void main() {
        float a = texture2D(uMap, vUv).a * vAlpha;
        if (a < 0.004) discard;
        gl_FragColor = vec4(mix(uShadow, uColor, vShade), a);
      }`,
    transparent: true,
    depthWrite: false,
    fog: false,
  });
}

export class GrenadeView {
  constructor(scene, effects) {
    this.scene = scene;
    this.effects = effects;
    this.flying = []; // { id, owner, kind, sim, mesh, blink }
    this.clouds = []; // { id, x, y, z, t0, puffs: [{ ox, oy, oz, size, rise, delay }] }
    this.pool = { frag: [], smoke: [] };
    this.time = 0;

    const tex = cloudTexture();
    this.smokeGeo = new THREE.PlaneGeometry(1, 1);
    const count = MAX_CLOUDS * PUFFS;
    this.alpha = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
    this.seed = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
    this.alpha.setUsage(THREE.DynamicDrawUsage);
    this.smokeGeo.setAttribute('aAlpha', this.alpha);
    this.smokeGeo.setAttribute('aSeed', this.seed);
    this.smoke = new THREE.InstancedMesh(this.smokeGeo, smokeMaterial(tex), count);
    this.smoke.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.smoke.frustumCulled = false;
    this.smoke.renderOrder = 5;
    this.smoke.count = 0;
    scene.add(this.smoke);

    // Flugbahn-Vorschau: Punkte und ein Ring am Landepunkt (Wirkungsradius)
    this.dotMat = new THREE.MeshBasicMaterial({ color: PATH_COLORS.frag, transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false });
    this.dots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.065, 6, 4), this.dotMat, MAX_DOTS);
    this.dots.frustumCulled = false;
    this.dots.count = 0;
    this.dots.renderOrder = 6;
    this.ringMat = new THREE.MeshBasicMaterial({ color: PATH_COLORS.frag, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 48).rotateX(-Math.PI / 2), this.ringMat);
    this.ring.renderOrder = 6;
    this.preview = new THREE.Group();
    this.preview.add(this.dots, this.ring);
    this.preview.visible = false;
    scene.add(this.preview);
    this.path = [];

    this.blinkMat = new THREE.SpriteMaterial({ map: effects.puffTex, color: '#ff3b2f', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    this.m4 = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.v3 = new THREE.Vector3();
    this.s3 = new THREE.Vector3();
  }

  // Geworfene Granate (Start und Geschwindigkeit genau wie auf dem Server)
  launch(id, owner, kind, o, v) {
    if (this.flying.some((g) => g.id === id)) return;
    const sim = createGrenade(id, kind, owner, 0, o, v);
    const m = this.pool[kind].pop() || this.makeMesh(kind);
    m.position.set(sim.x, sim.y, sim.z);
    this.scene.add(m);
    this.flying.push({ id, owner, kind, sim, mesh: m, spin: (Math.random() - 0.5) * 30 });
  }

  makeMesh(kind) {
    const g = createGrenadeMesh(kind);
    g.scale.setScalar(1.3); // etwas größer als echt, damit man sie im Flug erkennt
    if (kind === 'frag') {
      const s = new THREE.Sprite(this.blinkMat);
      s.position.y = 0.12;
      s.scale.setScalar(0.25);
      g.add(s);
      g.userData.blink = s;
    }
    return g;
  }

  // Explosion bzw. Rauch gezündet: Granate entfernen, Endposition liefern (falls bekannt)
  remove(id) {
    const i = this.flying.findIndex((g) => g.id === id);
    if (i < 0) return null;
    const g = this.flying[i];
    g.mesh.removeFromParent();
    if (this.pool[g.kind].length < 8) this.pool[g.kind].push(g.mesh);
    this.flying.splice(i, 1);
    return g.sim;
  }

  // Rauchwolke an (x, y, z) beginnt jetzt
  addCloud(id, x, y, z) {
    if (this.clouds.some((c) => c.id === id)) return;
    if (this.clouds.length >= MAX_CLOUDS) this.clouds.shift();
    let seed = id * 9301 + 49297;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const puffs = [];
    for (let i = 0; i < PUFFS; i++) {
      // Gleichmäßig in der (flachen) Halbkugel verteilt, innen größere Flächen
      const a = rnd() * Math.PI * 2;
      const u = Math.pow(rnd(), 0.6);
      const h = rnd();
      puffs.push({
        ox: Math.cos(a) * u * 0.72,
        oy: (h * 0.9 - 0.25) * SMOKE.squash,
        oz: Math.sin(a) * u * 0.72,
        size: (1.15 - u * 0.45) * (0.85 + rnd() * 0.3),
        rise: 0.05 + rnd() * 0.1,
        drift: (rnd() - 0.5) * 0.15,
        seed: rnd(),
      });
    }
    this.clouds.push({ id, x, y, z, t0: this.time, puffs });
  }

  // Wolken für Sichtprüfungen (Namensschilder) in der Zeit dieser Ansicht
  get cloudList() {
    return this.clouds;
  }

  // Wie tief steckt der Punkt im Rauch? 0 = draußen, 1 = Mitte der Wolke
  fogAt(p) {
    let best = 0;
    for (const c of this.clouds) {
      const r = smokeRadius(this.time - c.t0);
      if (r <= 0.3) continue;
      const dy = (p.y - (c.y + r * SMOKE.lift)) / SMOKE.squash;
      const d = Math.hypot(p.x - c.x, dy, p.z - c.z) / r;
      if (d < 1) best = Math.max(best, 1 - d);
    }
    return best;
  }

  hidden(x, y, z) {
    return this.clouds.length > 0 && insideSmoke(this.clouds, this.time, x, y, z);
  }

  // Nächste scharfe Sprenggranate in der Nähe von pos (für die Warnung): { x, z, d } oder null
  nearestFrag(pos, range = FRAG.radius + 1.5) {
    let best = null;
    for (const g of this.flying) {
      if (g.kind !== 'frag' || g.sim.age < 0.25) continue;
      const d = Math.hypot(g.sim.x - pos.x, g.sim.z - pos.z);
      if (d < range && Math.abs(g.sim.y - pos.y) < 4 && (!best || d < best.d)) best = { x: g.sim.x, z: g.sim.z, d };
    }
    return best;
  }

  // Flugbahn-Vorschau zeigen (kind = 'frag'/'smoke') bzw. mit null ausblenden
  showPath(world, kind, o, v) {
    if (!kind) {
      this.preview.visible = false;
      return;
    }
    const path = predictPath(world, kind, o, v, this.path, 2);
    const n = Math.min(MAX_DOTS, path.length / 3);
    for (let i = 0; i < n; i++) {
      this.m4.makeTranslation(path[i * 3], path[i * 3 + 1] + 0.05, path[i * 3 + 2]);
      this.dots.setMatrixAt(i, this.m4);
    }
    this.dots.count = n;
    this.dots.instanceMatrix.needsUpdate = true;
    const color = PATH_COLORS[kind];
    this.dotMat.color.set(color);
    this.ringMat.color.set(color);
    const last = (path.length / 3 - 1) * 3;
    const r = kind === 'frag' ? FRAG.radius : SMOKE.radius;
    this.ring.position.set(path[last], path[last + 1] + 0.06, path[last + 2]);
    this.ring.scale.set(r, 1, r);
    this.preview.visible = true;
  }

  update(dt, world) {
    this.time += dt;
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const g = this.flying[i];
      const hits = world ? advanceGrenade(world, g.sim, dt) : 0;
      if (hits && this.onBounce) this.onBounce(g.sim);
      const m = g.mesh;
      m.position.set(g.sim.x, g.sim.y + 0.09, g.sim.z);
      if (!g.sim.rest) {
        const sp = Math.hypot(g.sim.vx, g.sim.vy, g.sim.vz);
        m.rotation.x += g.spin * dt * Math.min(1, sp / 6);
        m.rotation.z += g.spin * 0.4 * dt * Math.min(1, sp / 6);
      } else {
        // Liegend: auf die Seite kippen
        m.rotation.x = THREE.MathUtils.lerp(m.rotation.x, Math.PI / 2, Math.min(1, dt * 8));
        m.rotation.z = THREE.MathUtils.lerp(m.rotation.z, 0, Math.min(1, dt * 8));
      }
      const blink = m.userData.blink;
      if (blink) {
        // Blinkt immer schneller, je näher die Zündung
        const left = Math.max(0, FRAG.fuse - g.sim.age);
        const rate = 2 + (FRAG.fuse - left) * 4;
        blink.visible = Math.sin(g.sim.age * rate * Math.PI * 2) > 0;
      }
      // Ohne Meldung vom Server (z. B. außer Sichtweite gezündet) nach einer Weile entfernen
      if (g.sim.age > (g.kind === 'frag' ? FRAG.fuse : THROW.maxAge) + 1.5) this.remove(g.id);
    }
    this.updateClouds(dt);
  }

  updateClouds() {
    let n = 0;
    this.clouds = this.clouds.filter((c) => this.time - c.t0 < SMOKE.life);
    for (const c of this.clouds) {
      const age = this.time - c.t0;
      const R = smokeRadius(age);
      if (R <= 0.05) continue;
      // Deckkraft: schnell da, am Ende verblassen
      const fade = Math.min(1, (SMOKE.life - age) / SMOKE.fade);
      const cy = c.y + R * SMOKE.lift;
      for (const p of c.puffs) {
        const grow = Math.min(1, age / (SMOKE.grow * 0.8));
        this.v3.set(c.x + p.ox * R + p.drift * age, cy + p.oy * R + p.rise * age, c.z + p.oz * R - p.drift * age * 0.5);
        const s = R * p.size * (0.7 + 0.3 * grow);
        this.s3.set(s, s, s);
        this.m4.compose(this.v3, this.q, this.s3);
        this.smoke.setMatrixAt(n, this.m4);
        this.alpha.array[n] = Math.min(1, grow * 1.6) * fade;
        this.seed.array[n] = p.seed;
        n++;
      }
    }
    this.smoke.count = n;
    if (n) {
      this.smoke.instanceMatrix.needsUpdate = true;
      this.alpha.needsUpdate = true;
      this.seed.needsUpdate = true;
    }
  }

  clear() {
    for (const g of [...this.flying]) this.remove(g.id);
    this.clouds.length = 0;
    this.smoke.count = 0;
    this.preview.visible = false;
  }
}
