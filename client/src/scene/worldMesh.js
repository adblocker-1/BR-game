// Baut die sichtbare Arena aus der gemeinsamen, deterministischen Weltbeschreibung.
// Gleichfarbige Objekte werden zu wenigen Meshes zusammengefasst (wenige Draw Calls).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toon, outlineMaterial } from './toon.js';
import { ARENA_HALF } from '../../../shared/constants.js';
import { mulberry32 } from '../../../shared/rng.js';

class Batcher {
  constructor() {
    this.byColor = new Map();
    this.outlines = [];
    this.tmp = new THREE.Matrix4();
  }

  add(geometry, matrix, color, outline = 1.04) {
    const g = (geometry.index ? geometry.toNonIndexed() : geometry.clone()).applyMatrix4(matrix);
    if (!this.byColor.has(color)) this.byColor.set(color, []);
    this.byColor.get(color).push(g);
    if (outline) {
      const s = new THREE.Matrix4().makeScale(outline, outline, outline);
      const og = (geometry.index ? geometry.toNonIndexed() : geometry.clone()).applyMatrix4(this.tmp.multiplyMatrices(matrix, s));
      og.deleteAttribute('uv');
      og.deleteAttribute('normal');
      this.outlines.push(og);
    }
    geometry.dispose();
  }

  build(group, { castShadow = true, receiveShadow = true } = {}) {
    for (const [color, list] of this.byColor) {
      const merged = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      if (!merged) continue;
      const m = new THREE.Mesh(merged, toon(color));
      m.castShadow = castShadow;
      m.receiveShadow = receiveShadow;
      group.add(m);
    }
    if (this.outlines.length) {
      const merged = mergeGeometries(this.outlines, false);
      this.outlines.forEach((g) => g.dispose());
      if (merged) group.add(new THREE.Mesh(merged, outlineMaterial));
    }
  }
}

const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const P = new THREE.Vector3();
const S = new THREE.Vector3();

function mat(x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  return M.clone().compose(P.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), S.set(sx, sy, sz));
}

export function buildWorldMesh(world) {
  const group = new THREE.Group();
  const rand = mulberry32(world.seed ^ 0xabcdef);
  const b = new Batcher();
  const fine = new Batcher(); // kleine Details ohne Schatten

  group.add(buildTerrain(world));
  group.add(buildOuterLand(world));
  group.add(buildBoundary());

  for (const d of world.decor) {
    switch (d.type) {
      case 'house': {
        const w = d.hx * 2;
        const dd = d.hz * 2;
        const wallH = d.h - 1.6;
        b.add(new THREE.BoxGeometry(w, wallH, dd), mat(d.x, d.y0 + wallH / 2, d.z), d.wall, 1.015);
        b.add(new THREE.BoxGeometry(w + 0.3, 0.5, dd + 0.3), mat(d.x, d.y0 + 0.25, d.z), '#8d8aa0', 1.03);
        // Dach (Pyramide mit Überstand)
        const rr = Math.max(d.hx, d.hz) * Math.SQRT2 * 1.18;
        b.add(new THREE.ConeGeometry(rr, 2.4, 4), mat(d.x, d.y0 + wallH + 1.2, d.z, 0, Math.PI / 4, 0, d.hx / Math.max(d.hx, d.hz), 1, d.hz / Math.max(d.hx, d.hz)), d.roof, 1.03);
        b.add(new THREE.BoxGeometry(w + 0.6, 0.18, dd + 0.6), mat(d.x, d.y0 + wallH + 0.05, d.z), '#5b4a5e', 1.03);
        // Tür und Fenster
        const side = d.door % 4;
        const dx = side === 0 ? d.hx + 0.03 : side === 1 ? -d.hx - 0.03 : 0;
        const dz = side === 2 ? d.hz + 0.03 : side === 3 ? -d.hz - 0.03 : 0;
        const doorGeo = side < 2 ? new THREE.BoxGeometry(0.08, 2.1, 1.2) : new THREE.BoxGeometry(1.2, 2.1, 0.08);
        fine.add(doorGeo, mat(d.x + dx, d.y0 + 1.4, d.z + dz), '#6b4636', false);
        for (const sgn of [-1, 1]) {
          fine.add(new THREE.BoxGeometry(0.06, 0.9, 1.1), mat(d.x + sgn * (d.hx + 0.03), d.y0 + wallH * 0.62, d.z + (side < 2 && sgn === (side === 0 ? 1 : -1) ? d.hz * 0.5 : 0)), '#9fd8ff', false);
          fine.add(new THREE.BoxGeometry(1.1, 0.9, 0.06), mat(d.x + d.hx * 0.45, d.y0 + wallH * 0.62, d.z + sgn * (d.hz + 0.03)), '#9fd8ff', false);
        }
        break;
      }
      case 'crate': {
        const s = d.hx * 2;
        b.add(new THREE.BoxGeometry(s, d.h - 0.35, s), mat(d.x, d.y0 + 0.35 + (d.h - 0.35) / 2, d.z), '#d39a5b', 1.05);
        b.add(new THREE.BoxGeometry(s + 0.04, 0.12, s + 0.04), mat(d.x, d.y0 + d.h - 0.12, d.z), '#8c5a32', false);
        b.add(new THREE.BoxGeometry(s + 0.04, 0.12, s + 0.04), mat(d.x, d.y0 + 0.5, d.z), '#8c5a32', false);
        break;
      }
      case 'wall': {
        b.add(new THREE.BoxGeometry(d.hx * 2, d.h, d.hz * 2), mat(d.x, d.y0 + d.h / 2, d.z), '#b3adc4', 1.03);
        b.add(new THREE.BoxGeometry(d.hx * 2 + 0.15, 0.15, d.hz * 2 + 0.15), mat(d.x, d.y0 + d.h, d.z), '#d8d3e6', 1.05);
        break;
      }
      case 'rock': {
        const g = new THREE.DodecahedronGeometry(1, 0);
        b.add(g, mat(d.x, d.y0 + d.h * 0.45, d.z, 0.3, d.rot, 0.2, d.r * 1.05, d.h * 0.6, d.r * 1.05), '#9ea3bd', 1.06);
        break;
      }
      case 'tree': {
        const s = d.scale;
        b.add(new THREE.CylinderGeometry(0.28 * s, 0.42 * s, 3.4 * s, 8), mat(d.x, d.y0 + 1.7 * s, d.z), '#7a5542', 1.08);
        if (d.kind === 'cherry') {
          const blobs = 4;
          for (let i = 0; i < blobs; i++) {
            const a = d.rot + (i / blobs) * Math.PI * 2;
            const r = i === 0 ? 0 : 1.1 * s;
            const col = i % 2 ? '#ffb7d5' : '#ff9cc6';
            b.add(new THREE.IcosahedronGeometry(1, 1), mat(d.x + Math.cos(a) * r, d.y0 + (3.9 + (i === 0 ? 1 : rand() * 0.6)) * s, d.z + Math.sin(a) * r, 0, a, 0, 1.6 * s, 1.3 * s, 1.6 * s), col, 1.06);
          }
        } else {
          for (let i = 0; i < 3; i++) {
            const r = (2.1 - i * 0.55) * s;
            b.add(new THREE.ConeGeometry(r, 2.4 * s, 8), mat(d.x, d.y0 + (3.2 + i * 1.3) * s, d.z, 0, d.rot, 0), i === 1 ? '#5aa86a' : '#468f5a', 1.06);
          }
        }
        break;
      }
      case 'lantern': {
        b.add(new THREE.CylinderGeometry(0.35, 0.45, 0.3, 8), mat(d.x, d.y0 + 0.45, d.z), '#a8a3b8', 1.06);
        b.add(new THREE.CylinderGeometry(0.12, 0.12, 0.9, 8), mat(d.x, d.y0 + 1.0, d.z), '#a8a3b8', 1.08);
        b.add(new THREE.BoxGeometry(0.5, 0.4, 0.5), mat(d.x, d.y0 + 1.6, d.z), '#ffe9a6', 1.06);
        b.add(new THREE.ConeGeometry(0.5, 0.35, 4), mat(d.x, d.y0 + 1.98, d.z, 0, Math.PI / 4, 0), '#7c768f', 1.06);
        break;
      }
      case 'gate': {
        for (const sx of [-3.4, 3.4]) {
          b.add(new THREE.CylinderGeometry(0.38, 0.45, 6.8, 12), mat(d.x + sx, d.y0 + 3.4, d.z), '#e0473f', 1.04);
          b.add(new THREE.CylinderGeometry(0.55, 0.55, 0.5, 12), mat(d.x + sx, d.y0 + 0.25, d.z), '#2c2433', 1.04);
        }
        b.add(new THREE.BoxGeometry(9.6, 0.5, 0.7), mat(d.x, d.y0 + 6.9, d.z, 0, 0, 0), '#e0473f', 1.03);
        b.add(new THREE.BoxGeometry(10.6, 0.35, 0.9), mat(d.x, d.y0 + 7.3, d.z), '#2c2433', 1.03);
        b.add(new THREE.BoxGeometry(8, 0.35, 0.45), mat(d.x, d.y0 + 5.6, d.z), '#e0473f', 1.04);
        b.add(new THREE.BoxGeometry(0.5, 1.2, 0.3), mat(d.x, d.y0 + 6.25, d.z), '#2c2433', 1.04);
        break;
      }
      case 'flower': {
        const colors = ['#fff6a5', '#ffffff', '#ffa8d8'];
        fine.add(new THREE.ConeGeometry(0.12, 0.35, 5), mat(d.x, d.y0 + 0.12, d.z, 0, d.rot, 0), '#6fbf5a', false);
        fine.add(new THREE.IcosahedronGeometry(0.11, 0), mat(d.x + 0.05, d.y0 + 0.34, d.z, 0, d.rot, 0), colors[d.color], false);
        break;
      }
      default:
        break;
    }
  }
  b.build(group);
  fine.build(group, { castShadow: false, receiveShadow: true });
  return group;
}

function buildTerrain(world) {
  const size = ARENA_HALF * 2 + 24;
  const seg = 160;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  const grassA = new THREE.Color('#8fd46b');
  const grassB = new THREE.Color('#6dbb5a');
  const plaza = new THREE.Color('#eadcc2');
  const sand = new THREE.Color('#d7c99a');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = world.heightAt(x, z);
    pos.setY(i, y);
    const n = Math.sin(x * 0.11 + world.ox) * Math.cos(z * 0.13 + world.oz);
    c.copy(n > 0.25 ? grassB : grassA);
    if (y < -2.2) c.lerp(sand, 0.6);
    const d = Math.hypot(x, z);
    if (d < 14) c.copy(plaza);
    else if (d < 16) c.lerp(plaza, 0.5);
    if (Math.abs(x) > ARENA_HALF || Math.abs(z) > ARENA_HALF) c.lerp(new THREE.Color('#5e8f6a'), 0.6);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, toon('#ffffff', { vertexColors: true }));
  m.receiveShadow = true;
  return m;
}

function buildOuterLand(world) {
  const g = new THREE.Group();
  const ground = new THREE.Mesh(new THREE.CircleGeometry(900, 48), toon('#76b47a'));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -3.5;
  g.add(ground);
  const rand = mulberry32(world.seed ^ 0x1234);
  const b = new Batcher();
  for (let i = 0; i < 46; i++) {
    const a = (i / 46) * Math.PI * 2 + rand() * 0.1;
    const r = 260 + rand() * 160;
    const h = 40 + rand() * 90;
    const col = rand() < 0.5 ? '#8f8fd0' : '#a49ad9';
    b.add(new THREE.ConeGeometry(25 + rand() * 30, h, 6), mat(Math.cos(a) * r, h / 2 - 5, Math.sin(a) * r, 0, rand() * 3, 0), col, false);
    if (h > 90) b.add(new THREE.ConeGeometry(10, 18, 6), mat(Math.cos(a) * r, h - 14, Math.sin(a) * r), '#ffffff', false);
  }
  b.build(g, { castShadow: false, receiveShadow: false });
  return g;
}

function buildBoundary() {
  const g = new THREE.Group();
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color('#6fe7ff') } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform float uTime; uniform vec3 uColor; varying vec2 vUv;
      void main(){
        float stripes = step(0.5, fract(vUv.x * 60.0 - uTime * 0.4));
        float fade = pow(1.0 - vUv.y, 1.6);
        float a = fade * (0.18 + stripes * 0.22) + smoothstep(0.03, 0.0, vUv.y) * 0.5;
        gl_FragColor = vec4(uColor, a);
      }`,
  });
  const len = ARENA_HALF * 2;
  const h = 18;
  const geo = new THREE.PlaneGeometry(len, h);
  const walls = [
    [0, -ARENA_HALF, 0],
    [0, ARENA_HALF, Math.PI],
    [-ARENA_HALF, 0, Math.PI / 2],
    [ARENA_HALF, 0, -Math.PI / 2],
  ];
  for (const [x, z, ry] of walls) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, h / 2 - 4, z);
    m.rotation.y = ry;
    g.add(m);
  }
  const postGeo = new THREE.CylinderGeometry(0.35, 0.35, 14, 8);
  const postMat = toon('#b6f3ff');
  for (let i = 0; i <= 8; i++) {
    const t = -ARENA_HALF + (i / 8) * len;
    for (const [x, z] of [[t, -ARENA_HALF], [t, ARENA_HALF], [-ARENA_HALF, t], [ARENA_HALF, t]]) {
      const p = new THREE.Mesh(postGeo, postMat);
      p.position.set(x, 3, z);
      g.add(p);
    }
  }
  g.userData.material = mat;
  g.name = 'boundary';
  return g;
}

export function buildSky() {
  const group = new THREE.Group();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(950, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        top: { value: new THREE.Color('#4f8dff') },
        mid: { value: new THREE.Color('#9cc9ff') },
        horizon: { value: new THREE.Color('#ffd1e6') },
      },
      vertexShader: `varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 horizon; varying vec3 vPos;
        void main(){
          float h = normalize(vPos).y;
          vec3 c = mix(horizon, mid, smoothstep(-0.05, 0.25, h));
          c = mix(c, top, smoothstep(0.25, 0.8, h));
          gl_FragColor = vec4(c, 1.0);
        }`,
    }),
  );
  group.add(sky);
  // Sonne
  const sun = new THREE.Mesh(new THREE.CircleGeometry(40, 32), new THREE.MeshBasicMaterial({ color: '#fff4c2', fog: false }));
  sun.position.set(-420, 380, -520);
  sun.lookAt(0, 0, 0);
  group.add(sun);
  // Stilisierte Wolken
  const rand = mulberry32(77);
  const b = new Batcher();
  for (let i = 0; i < 26; i++) {
    const a = rand() * Math.PI * 2;
    const r = 180 + rand() * 380;
    const cx = Math.cos(a) * r;
    const cz = Math.sin(a) * r;
    const cy = 95 + rand() * 80;
    const puffs = 4 + Math.floor(rand() * 4);
    for (let k = 0; k < puffs; k++) {
      const s = 10 + rand() * 12;
      b.add(new THREE.IcosahedronGeometry(1, 1), mat(cx + (k - puffs / 2) * 11, cy + rand() * 6, cz + rand() * 8, 0, 0, 0, s * 1.4, s * 0.8, s), '#ffffff', false);
    }
  }
  const clouds = new THREE.Group();
  b.build(clouds, { castShadow: false, receiveShadow: false });
  clouds.traverse((o) => {
    if (o.isMesh) o.material = new THREE.MeshToonMaterial({ color: '#ffffff', emissive: '#fff0f8', emissiveIntensity: 0.35, fog: false });
  });
  clouds.name = 'clouds';
  group.add(clouds);
  return group;
}
