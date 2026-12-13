// Einfache Effekte: Leuchtspuren, Mündungsfeuer, Funken, Kirschblüten, Zonenwand, Beute.
import * as THREE from 'three';
import { mesh, toon, canvasTexture } from './toon.js';
import { createWeaponMesh } from './weapons.js';
import { RARITY_COLORS, WEAPONS } from '../../../shared/weapons.js';

const UP = new THREE.Vector3(0, 1, 0);

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.tracers = [];
    this.sparks = [];
    this.flashes = [];
    this.tracerGeo = new THREE.CylinderGeometry(0.035, 0.035, 1, 6, 1, true);
    this.tracerGeo.translate(0, 0.5, 0);
    this.sparkGeo = new THREE.OctahedronGeometry(0.08);
    const flashTex = canvasTexture(64, 64, (ctx, w, h) => {
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(255,255,240,1)');
      g.addColorStop(0.3, 'rgba(255,220,120,0.9)');
      g.addColorStop(1, 'rgba(255,150,60,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    });
    this.flashMat = new THREE.SpriteMaterial({ map: flashTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.petals = this.createPetals();
    scene.add(this.petals);
  }

  tracer(from, to, color = '#fff1a8') {
    const dir = new THREE.Vector3().subVectors(to, from);
    const len = dir.length();
    if (len < 0.05) return;
    const m = new THREE.Mesh(this.tracerGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
    m.position.copy(from);
    m.quaternion.setFromUnitVectors(UP, dir.normalize());
    m.scale.set(1, len, 1);
    this.scene.add(m);
    this.tracers.push({ m, t: 0.09 });
  }

  muzzle(pos) {
    const s = new THREE.Sprite(this.flashMat);
    s.position.copy(pos);
    s.scale.setScalar(0.55);
    this.scene.add(s);
    this.flashes.push({ m: s, t: 0.05 });
  }

  impact(pos, color = '#ffe08a', count = 6) {
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(this.sparkGeo, new THREE.MeshBasicMaterial({ color, transparent: true }));
      m.position.copy(pos);
      const v = new THREE.Vector3((Math.random() - 0.5) * 6, Math.random() * 5, (Math.random() - 0.5) * 6);
      this.scene.add(m);
      this.sparks.push({ m, v, t: 0.35 });
    }
  }

  createPetals() {
    const count = 220;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 80;
      pos[i * 3 + 1] = Math.random() * 30;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 80;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const tex = canvasTexture(32, 32, (ctx) => {
      ctx.fillStyle = '#ffc4de';
      ctx.beginPath();
      ctx.ellipse(16, 16, 12, 7, 0.6, 0, Math.PI * 2);
      ctx.fill();
    });
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.35, map: tex, transparent: true, depthWrite: false, alphaTest: 0.2 }));
    pts.frustumCulled = false;
    return pts;
  }

  update(dt, cameraPos, time) {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.t -= dt;
      t.m.material.opacity = Math.max(0, t.t / 0.09);
      if (t.t <= 0) {
        t.m.removeFromParent();
        t.m.material.dispose();
        this.tracers.splice(i, 1);
      }
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.t -= dt;
      if (f.t <= 0) {
        f.m.removeFromParent();
        this.flashes.splice(i, 1);
      }
    }
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.t -= dt;
      s.v.y -= 15 * dt;
      s.m.position.addScaledVector(s.v, dt);
      s.m.material.opacity = Math.max(0, s.t / 0.35);
      if (s.t <= 0) {
        s.m.removeFromParent();
        s.m.material.dispose();
        this.sparks.splice(i, 1);
      }
    }
    // Kirschblüten treiben um die Kamera herum
    const p = this.petals.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i) + Math.sin(time * 0.7 + i) * dt * 0.8 + dt * 1.2;
      let y = p.getY(i) - dt * (0.8 + (i % 5) * 0.15);
      let z = p.getZ(i) + Math.cos(time * 0.5 + i * 1.3) * dt * 0.6;
      if (y < cameraPos.y - 8) y += 30;
      if (x - cameraPos.x > 40) x -= 80;
      if (x - cameraPos.x < -40) x += 80;
      if (z - cameraPos.z > 40) z -= 80;
      if (z - cameraPos.z < -40) z += 80;
      p.setXYZ(i, x, y, z);
    }
    p.needsUpdate = true;
  }

  clear() {
    for (const list of [this.tracers, this.sparks, this.flashes]) {
      for (const t of list) t.m.removeFromParent();
      list.length = 0;
    }
  }
}

// ---------- Zonenwand ----------
export function createZoneMesh() {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color('#b05cff') } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform float uTime; uniform vec3 uColor; varying vec2 vUv;
      void main(){
        float bands = 0.5 + 0.5 * sin((vUv.y * 40.0 + uTime * 2.0));
        float diag = step(0.6, fract(vUv.x * 120.0 + vUv.y * 8.0 - uTime * 0.3));
        float a = 0.16 + bands * 0.12 + diag * 0.1;
        a *= smoothstep(1.0, 0.75, vUv.y);
        gl_FragColor = vec4(uColor + vec3(0.2) * diag, a);
      }`,
  });
  const m = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 120, 96, 1, true), mat);
  m.position.y = 40;
  m.renderOrder = 3;
  m.frustumCulled = false;
  const target = new THREE.Mesh(
    new THREE.RingGeometry(0.985, 1, 128),
    new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false }),
  );
  target.rotation.x = -Math.PI / 2;
  target.frustumCulled = false;
  return { wall: m, target, material: mat };
}

// ---------- Beute ----------
export function createLootMesh(item) {
  const g = new THREE.Group();
  const holder = new THREE.Group();
  g.add(holder);
  let color = '#ffffff';
  if (item.t === 'weapon') {
    const w = createWeaponMesh(item.w);
    w.scale.setScalar(1.6);
    w.rotation.y = Math.PI / 2;
    holder.add(w);
    color = RARITY_COLORS[WEAPONS[item.w]?.rarity ?? 0];
  } else if (item.t === 'ammo') {
    holder.add(mesh(new THREE.BoxGeometry(0.45, 0.3, 0.32), '#e8b23a'));
    const band = mesh(new THREE.BoxGeometry(0.47, 0.08, 0.34), '#5b3d16', { outline: false });
    holder.add(band);
    color = '#ffd166';
  } else if (item.t === 'medkit') {
    holder.add(mesh(new THREE.BoxGeometry(0.5, 0.34, 0.34), '#ffffff'));
    holder.add(mesh(new THREE.BoxGeometry(0.3, 0.09, 0.36), '#ff4d6d', { outline: false }));
    holder.add(mesh(new THREE.BoxGeometry(0.09, 0.3, 0.36), '#ff4d6d', { outline: false }));
    color = '#ff8fa3';
  } else if (item.t === 'armor') {
    const s = mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.1, 6), '#5ab8ff');
    s.rotation.x = Math.PI / 2;
    holder.add(s);
    const c = mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.12, 6), '#c9ecff', { outline: false });
    c.rotation.x = Math.PI / 2;
    holder.add(c);
    color = '#5ab8ff';
  }
  holder.position.y = 0.7;
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.28, item.t === 'weapon' ? 5 : 2.2, 10, 1, true),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
  );
  beam.position.y = item.t === 'weapon' ? 2.5 : 1.1;
  g.add(beam);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.55, 24), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.06;
  g.add(ring);
  g.position.set(item.x, item.y, item.z);
  g.userData = { holder, phase: Math.random() * 6 };
  return g;
}

export function disposeObject(obj) {
  obj.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material && !o.material.userData?.shared) {
      // Toon-Materialien werden zwischengespeichert und wiederverwendet; nur Einweg-Materialien freigeben
      if (o.material.isMeshBasicMaterial && o.material.transparent) o.material.dispose();
    }
  });
  obj.removeFromParent();
}

export { toon };
