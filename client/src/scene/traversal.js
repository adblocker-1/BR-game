// Seilrutschen, Sprungpads und Funktürme im Bild (1.47.0, Lage aus shared/traversal.js) sowie die
// Schildkuppeln von Takeshi. Masten, Seile und Sockel sind je Art zu einem Mesh zusammengefasst
// (wenige Draw-Calls); nur die Lichter, Leuchtringe und Kuppeln sind einzeln.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mesh } from './toon.js';
import { ZIP, PAD, BEACON } from '../../../shared/traversal.js';

const ROPE_COLOR = '#2b2b33';
const POLE_COLOR = '#c9a24a';
const PAD_BASE = '#3a4150';
const PAD_GLOW = '#59e3ff';
const MAST_RED = '#d94f4f';
const MAST_WHITE = '#f2efe8';

const _up = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _q = new THREE.Quaternion();

// Zylinder von a nach b (für Seil, Streben, Mastbeine)
function strut(a, b, r0, r1 = r0, seg = 6) {
  const len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r1, r0, len, seg, 1);
  g.translate(0, len / 2, 0);
  _q.setFromUnitVectors(_up, _b.copy(b).sub(a).normalize());
  g.applyQuaternion(_q);
  g.translate(a.x, a.y, a.z);
  return g;
}

function box(w, h, d, x, y, z, rotY = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rotY) g.rotateY(rotY);
  g.translate(x, y, z);
  return g;
}

function merged(list, color, outline = 0.005) {
  if (!list.length) return null;
  const g = mergeGeometries(list.map((x) => x.toNonIndexed()), false);
  for (const x of list) x.dispose();
  g.computeVertexNormals();
  return mesh(g, color, { outline, cast: true });
}

// Mast einer Seilrutsche: Pfosten bis über das Seil, Ausleger mit Rolle
function zipPole(x, ground, top, z, dirX, dirZ, poles, metal) {
  poles.push(strut(_a.set(x, ground - 0.2, z).clone(), _b.set(x, top + 0.35, z).clone(), 0.13, 0.1, 8));
  // Ausleger zum Seil hin (das Seil hängt am Ende des Auslegers)
  const ax = x + dirX * 0.05, az = z + dirZ * 0.05;
  metal.push(strut(new THREE.Vector3(ax, top + 0.3, az), new THREE.Vector3(ax + dirX * 0.45, top + 0.05, az + dirZ * 0.45), 0.05, 0.05, 6));
  // Fuß: Betonsockel
  metal.push(box(0.55, 0.3, 0.55, x, ground + 0.05, z));
}

export class TraversalView {
  constructor(world, scene) {
    this.world = world;
    this.scene = scene;
    this.root = new THREE.Group();
    this.root.name = 'traversal';
    scene.add(this.root);
    this.pulses = [];
    this.beacons = new Map(); // id -> { light, ring, used }
    this.t = 0;
    this.build();
  }

  build() {
    const w = this.world;
    const ropes = [];
    const poles = [];
    const metal = [];
    for (const z of w.ziplines || []) {
      const hx = z.bx - z.ax, hz = z.bz - z.az;
      const hl = Math.hypot(hx, hz) || 1;
      const dx = hx / hl, dz = hz / hl;
      // Masten stehen ein Stück hinter den Seilenden (das Seil hängt am Ausleger)
      zipPole(z.ax - dx * 0.5, z.ga, z.ay, z.az - dz * 0.5, dx, dz, poles, metal);
      zipPole(z.bx + dx * 0.5, z.gb, z.by, z.bz + dz * 0.5, -dx, -dz, poles, metal);
      ropes.push(strut(new THREE.Vector3(z.ax, z.ay, z.az), new THREE.Vector3(z.bx, z.by, z.bz), 0.035, 0.035, 5));
      // Kurze gelbe Markierungen an beiden Enden (Griffhöhe gut zu sehen)
      for (const t of [0.6 / z.len, 1 - 0.6 / z.len]) {
        const px = z.ax + (z.bx - z.ax) * t, py = z.ay + (z.by - z.ay) * t, pz = z.az + (z.bz - z.az) * t;
        metal.push(box(0.12, 0.12, 0.12, px, py, pz));
      }
    }
    const rope = merged(ropes, ROPE_COLOR, false);
    const pole = merged(poles, POLE_COLOR);
    const parts = merged(metal, '#6b6f7a');
    for (const m of [rope, pole, parts]) if (m) this.root.add(m);

    // Sprungpads: dunkler Sockel mit leuchtendem Ring und Pfeilen, darüber ein aufsteigender Ring
    const bases = [];
    const glows = [];
    for (const p of w.pads || []) {
      const g = new THREE.CylinderGeometry(PAD.radius, PAD.radius + 0.12, 0.2, 24);
      g.translate(p.x, p.y + 0.06, p.z);
      bases.push(g);
      const ring = new THREE.RingGeometry(PAD.radius * 0.62, PAD.radius * 0.86, 32);
      ring.rotateX(-Math.PI / 2);
      ring.translate(p.x, p.y + 0.17, p.z);
      glows.push(ring);
      for (let i = 0; i < 3; i++) {
        const c = new THREE.CircleGeometry(0.22, 3);
        c.rotateX(-Math.PI / 2);
        c.rotateY((i / 3) * Math.PI * 2);
        c.translate(p.x + Math.cos((i / 3) * Math.PI * 2) * 0.28, p.y + 0.171, p.z - Math.sin((i / 3) * Math.PI * 2) * 0.28);
        glows.push(c);
      }
    }
    const base = merged(bases, PAD_BASE);
    if (base) this.root.add(base);
    if (glows.length) {
      const g = mergeGeometries(glows.map((x) => x.toNonIndexed()), false);
      for (const x of glows) x.dispose();
      this.padGlow = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: PAD_GLOW, transparent: true, opacity: 0.9, depthWrite: false }));
      this.root.add(this.padGlow);
    }
    const pulseMat = new THREE.MeshBasicMaterial({ color: PAD_GLOW, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide });
    const pulseGeo = new THREE.CylinderGeometry(PAD.radius * 0.8, PAD.radius * 0.8, 0.6, 24, 1, true);
    for (const p of w.pads || []) {
      const m = new THREE.Mesh(pulseGeo, pulseMat.clone());
      m.position.set(p.x, p.y + 0.4, p.z);
      m.userData.phase = (p.id * 0.37) % 1;
      m.userData.y0 = p.y + 0.4;
      this.root.add(m);
      this.pulses.push(m);
    }

    // Funktürme: rot-weißer Gittermast, Schaltkasten mit Antenne, Lampe oben und Leuchtring am Boden
    const red = [];
    const white = [];
    const steel = [];
    for (const b of w.beacons || []) {
      const H = BEACON.height;
      const legs = [0, 1, 2].map((i) => {
        const a = (i / 3) * Math.PI * 2 + b.id;
        return [Math.cos(a), Math.sin(a)];
      });
      for (const [cx, cz] of legs) {
        const segs = 5;
        for (let s = 0; s < segs; s++) {
          const y0 = (s / segs) * H, y1 = ((s + 1) / segs) * H;
          const r0 = 0.55 - 0.4 * (s / segs), r1 = 0.55 - 0.4 * ((s + 1) / segs);
          const g = strut(new THREE.Vector3(b.x + cx * r0, b.y + y0 - 0.2, b.z + cz * r0), new THREE.Vector3(b.x + cx * r1, b.y + y1, b.z + cz * r1), 0.05, 0.05, 5);
          (s % 2 ? white : red).push(g);
        }
      }
      // Querstreben
      for (let s = 1; s < 10; s++) {
        const y = b.y + (s / 10) * H;
        const r = 0.55 - 0.4 * (s / 10);
        for (let i = 0; i < 3; i++) {
          const [ax, az] = legs[i];
          const [bx, bz] = legs[(i + 1) % 3];
          steel.push(strut(new THREE.Vector3(b.x + ax * r, y, b.z + az * r), new THREE.Vector3(b.x + bx * r, y, b.z + bz * r), 0.025, 0.025, 4));
        }
      }
      // Schalldose und Antennenschüssel oben
      steel.push(box(0.5, 0.5, 0.5, b.x, b.y + H + 0.1, b.z));
      const dish = new THREE.SphereGeometry(0.55, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2.6);
      dish.rotateX(Math.PI / 2);
      dish.rotateY(b.id);
      dish.translate(b.x, b.y + H - 1.2, b.z);
      white.push(dish);
      // Schaltkasten am Fuß (hier drückt man E)
      steel.push(box(0.3, 1.1, 0.6, b.x + 0.8, b.y + 0.6, b.z, 0));
      const light = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), new THREE.MeshBasicMaterial({ color: '#7dff9a' }));
      light.position.set(b.x, b.y + H + 0.55, b.z);
      this.root.add(light);
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.3), new THREE.MeshBasicMaterial({ color: '#7dff9a' }));
      panel.rotation.y = Math.PI / 2;
      panel.position.set(b.x + 0.96, b.y + 0.85, b.z);
      this.root.add(panel);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(BEACON.range - 0.25, BEACON.range, 40).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: '#7dff9a', transparent: true, opacity: 0.0, depthWrite: false }),
      );
      ring.position.set(b.x, b.y + 0.08, b.z);
      ring.visible = false;
      this.root.add(ring);
      this.beacons.set(b.id, { b, light, panel, ring, used: false, active: false });
    }
    for (const [list, color] of [[red, MAST_RED], [white, MAST_WHITE], [steel, '#7c818c']]) {
      const m = merged(list, color, 0.004);
      if (m) this.root.add(m);
    }
  }

  // used: Set benutzter Turm-IDs; active: Turm-IDs, an denen das eigene Team gerade jemanden zurückholen kann
  update(dt, used, active) {
    this.t += dt;
    for (const m of this.pulses) {
      const k = (this.t * 0.8 + m.userData.phase) % 1;
      m.scale.set(1 + k * 0.25, 1 + k * 3.5, 1 + k * 0.25);
      m.position.y = m.userData.y0 + k * 1.6;
      m.material.opacity = 0.45 * (1 - k);
    }
    if (this.padGlow) this.padGlow.material.opacity = 0.7 + Math.sin(this.t * 4) * 0.2;
    for (const e of this.beacons.values()) {
      const u = !!used?.has(e.b.id);
      if (u !== e.used) {
        e.used = u;
        const c = u ? '#5a5f69' : '#7dff9a';
        e.light.material.color.set(c);
        e.panel.material.color.set(u ? '#3a3f48' : '#7dff9a');
      }
      e.active = !u && !!active?.has(e.b.id);
      e.ring.visible = e.active;
      if (e.active) e.ring.material.opacity = 0.45 + Math.sin(this.t * 5) * 0.25;
      // Lampe blinkt (benutzt: aus)
      e.light.visible = u || Math.sin(this.t * 3 + e.b.id) > -0.3;
    }
  }

  dispose() {
    this.root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material && !o.userData.isOutline && o.material.isMeshBasicMaterial) o.material.dispose();
    });
    this.root.removeFromParent();
  }
}

// ---------- Schildkuppeln (Takeshi) ----------

const DOME_VS = `
  varying vec3 vN;
  varying vec3 vV;
  varying vec3 vP;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vP = position;
    vN = normalize(mat3(modelMatrix) * normal);
    vV = normalize(cameraPosition - wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;
const DOME_FS = `
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uFade;
  uniform float uHit;
  varying vec3 vN;
  varying vec3 vV;
  varying vec3 vP;
  void main() {
    float f = 1.0 - abs(dot(normalize(vN), vV));
    float rim = pow(f, 2.2);
    // Wabenmuster aus zwei Wellen, langsam wandernd
    vec3 p = normalize(vP);
    float hex = abs(sin(p.x * 22.0 + uTime * 0.6) * sin(p.y * 22.0) * sin(p.z * 22.0 - uTime * 0.4));
    float lines = smoothstep(0.86, 1.0, hex);
    // Von innen zeigt jede Fläche zur Kamera (kein Randlicht): dort Muster und Fußring kräftiger
    float inner = gl_FrontFacing ? 0.0 : 1.0;
    float foot = smoothstep(0.22, 0.0, p.y);
    float a = (0.08 + rim * 0.55 + lines * 0.22 + uHit * 0.25 + inner * (0.08 + lines * 0.3 + foot * 0.35)) * uFade;
    gl_FragColor = vec4(uColor * (0.8 + rim * 0.8 + lines * 0.6 + inner * foot * 0.5), a);
  }`;

export class DomeView {
  constructor(scene) {
    this.scene = scene;
    this.domes = new Map();
    this.geo = new THREE.SphereGeometry(1, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2);
    this.t = 0;
  }

  // list = [[ID, x, y, z, Radius, Restzeit], …] aus dem Snapshot
  sync(list) {
    const seen = new Set();
    for (const [id, x, y, z, r, left] of list || []) {
      seen.add(id);
      let d = this.domes.get(id);
      if (!d) {
        const mat = new THREE.ShaderMaterial({
          vertexShader: DOME_VS,
          fragmentShader: DOME_FS,
          uniforms: { uColor: { value: new THREE.Color('#ffb347') }, uTime: { value: 0 }, uFade: { value: 0 }, uHit: { value: 0 } },
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        const m = new THREE.Mesh(this.geo, mat);
        m.position.set(x, y, z);
        m.scale.setScalar(0.01);
        m.renderOrder = 5;
        this.scene.add(m);
        d = { id, mesh: m, r, born: this.t, left, hit: 0 };
        this.domes.set(id, d);
      }
      d.left = left;
      d.syncT = this.t;
    }
    for (const [id, d] of this.domes) {
      if (!seen.has(id) && !d.closing) d.closing = this.t;
    }
  }

  // Kugel trifft die Kuppel: kurz aufleuchten
  hitNear(x, y, z) {
    for (const d of this.domes.values()) {
      if (Math.abs(d.mesh.position.distanceTo(_a.set(x, y, z)) - d.r) < 0.6) d.hit = 1;
    }
  }

  // Liegt ein Punkt in einer Kuppel? (z. B. für den Klang)
  contains(x, y, z) {
    for (const d of this.domes.values()) if (!d.closing && d.mesh.position.distanceTo(_a.set(x, y, z)) < d.r) return true;
    return false;
  }

  update(dt) {
    this.t += dt;
    for (const [id, d] of this.domes) {
      const grow = Math.min(1, (this.t - d.born) / 0.35);
      const k = 1 - (1 - grow) ** 3;
      const leftNow = d.left - (this.t - (d.syncT ?? this.t));
      let fade = Math.min(1, Math.max(0, leftNow / 0.6));
      if (d.closing) fade = Math.max(0, 1 - (this.t - d.closing) / 0.4) * Math.min(fade, 1);
      d.mesh.scale.setScalar(Math.max(0.01, d.r * k));
      d.hit = Math.max(0, d.hit - dt * 4);
      const u = d.mesh.material.uniforms;
      u.uTime.value = this.t;
      u.uFade.value = d.closing ? fade : Math.max(fade, leftNow > 0.6 ? 1 : fade);
      u.uHit.value = d.hit;
      if (d.closing && this.t - d.closing > 0.45) {
        d.mesh.removeFromParent();
        d.mesh.material.dispose();
        this.domes.delete(id);
      }
    }
  }

  dispose() {
    for (const d of this.domes.values()) {
      d.mesh.removeFromParent();
      d.mesh.material.dispose();
    }
    this.domes.clear();
    this.geo.dispose();
  }
}

export { ZIP };
