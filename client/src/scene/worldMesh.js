// Sichtbare Arena im Anime-Stil, aufgebaut aus der gemeinsamen, deterministischen Weltbeschreibung:
// gemaltes Gelände, flache Teiche, Gras im Wind, weich schattierte Bäume, japanisch anmutende Häuser,
// Himmel mit gezeichneten Wolken und dunstigen Bergen. Gleiche Materialien werden zu wenigen Meshes zusammengefasst.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toon, outlineMaterial, canvasTexture, lighten, darken } from './toon.js';
import { ARENA_HALF, WATER_LEVEL } from '../../../shared/constants.js';
import { mulberry32 } from '../../../shared/rng.js';

// GLSL-Portierung von shared/world.js -> terrainHeight (für Gras und Wasser)
const TERRAIN_GLSL = `
  uniform vec2 uOff;
  float terrainH(vec2 p) {
    float X = p.x + uOff.x;
    float Z = p.y + uOff.y;
    float h = sin(X * 0.031) * 1.7 + cos(Z * 0.027) * 1.5 + sin((X + Z) * 0.017) * 2.0 + cos((X - Z) * 0.047) * 0.6;
    float t = clamp((length(p) - 10.0) / 24.0, 0.0, 1.0);
    float v = h * (0.2 + 0.8 * t * t * (3.0 - 2.0 * t));
    float f = ${(WATER_LEVEL - 0.05).toFixed(3)};
    if (v < f) v = f - 0.45 * (1.0 - exp((v - f) * 1.5));
    return v;
  }
`;

class Batcher {
  constructor() {
    this.byMaterial = new Map();
    this.outlines = [];
    this.tmp = new THREE.Matrix4();
    this.v = new THREE.Vector3();
  }

  /**
   * @param geometry  wird verbraucht (dispose)
   * @param matrix    Welttransformation
   * @param material  Farbstring (Toon) oder Material
   * @param outline   Skalierung der Umriss-Hülle (false = keine)
   * @param normalCenter optional: Normalen zeigen vom Zentrum weg (weiche "Wattebausch"-Schattierung für Laub)
   */
  add(geometry, matrix, material, outline = 1.04, normalCenter = null) {
    const mat = typeof material === 'string' ? toon(material) : material;
    const g = (geometry.index ? geometry.toNonIndexed() : geometry.clone()).applyMatrix4(matrix);
    if (normalCenter) {
      const p = g.attributes.position;
      const n = g.attributes.normal;
      for (let i = 0; i < p.count; i++) {
        this.v.set(p.getX(i) - normalCenter.x, p.getY(i) - normalCenter.y, p.getZ(i) - normalCenter.z).normalize();
        n.setXYZ(i, n.getX(i) * 0.3 + this.v.x * 0.7, n.getY(i) * 0.3 + this.v.y * 0.7, n.getZ(i) * 0.3 + this.v.z * 0.7);
      }
      g.normalizeNormals();
    }
    if (!this.byMaterial.has(mat)) this.byMaterial.set(mat, []);
    this.byMaterial.get(mat).push(g);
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
    for (const [mat, list] of this.byMaterial) {
      const merged = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      if (!merged) continue;
      const m = new THREE.Mesh(merged, mat);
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

// ---------- Gezeichnete Texturen ----------

let textures = null;
function getTextures() {
  if (textures) return textures;
  const shoji = canvasTexture(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#fff7e2';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#6a4636';
    ctx.lineWidth = 12;
    ctx.strokeRect(0, 0, w, h);
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#8d6a50';
    for (let i = 1; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo((w / 3) * i, 0);
      ctx.lineTo((w / 3) * i, h);
      ctx.stroke();
    }
    for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(0, (h / 4) * i);
      ctx.lineTo(w, (h / 4) * i);
      ctx.stroke();
    }
  });
  const crate = canvasTexture(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#e0a964';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#c48a48';
    ctx.lineWidth = 3;
    for (let i = 1; i < 5; i++) {
      ctx.beginPath();
      ctx.moveTo(0, (h / 5) * i);
      ctx.lineTo(w, (h / 5) * i);
      ctx.stroke();
    }
    ctx.strokeStyle = '#8f5b32';
    ctx.lineWidth = 16;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(10, 10);
    ctx.lineTo(w - 10, h - 10);
    ctx.stroke();
  });
  const stone = canvasTexture(256, 128, (ctx, w, h) => {
    ctx.fillStyle = '#8f89a3';
    ctx.fillRect(0, 0, w, h);
    const rand = mulberry32(5);
    for (let row = 0; row < 3; row++) {
      let x = row % 2 ? -30 : 0;
      while (x < w) {
        const bw = 50 + rand() * 40;
        ctx.fillStyle = ['#c9c4d8', '#bdb7cf', '#d5d0e2'][Math.floor(rand() * 3)];
        ctx.beginPath();
        ctx.roundRect(x + 3, row * (h / 3) + 3, bw - 6, h / 3 - 6, 9);
        ctx.fill();
        x += bw;
      }
    }
  });
  stone.wrapS = THREE.RepeatWrapping;
  const tiles = canvasTexture(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#d9d9e4';
    for (let i = 0; i < 4; i++) ctx.fillRect(i * 32 + 22, 0, 10, h);
    ctx.fillStyle = 'rgba(120,120,150,0.35)';
    for (let j = 0; j < 4; j++) ctx.fillRect(0, j * 32 + 26, w, 6);
  });
  tiles.wrapS = THREE.RepeatWrapping;
  tiles.wrapT = THREE.RepeatWrapping;
  tiles.repeat.set(6, 2);
  const paving = canvasTexture(1024, 1024, (ctx, w) => {
    ctx.clearRect(0, 0, w, w);
    const cx = w / 2;
    // Fugenfarbe als Grundfläche, darauf versetzte Steinringe
    ctx.fillStyle = '#c9b592';
    ctx.beginPath();
    ctx.arc(cx, cx, cx - 4, 0, Math.PI * 2);
    ctx.fill();
    const rings = 13;
    const rw = (cx - 10) / rings;
    for (let ring = rings; ring >= 1; ring--) {
      const r0 = (ring - 1) * rw + 5;
      const r1 = ring * rw;
      const n = ring === 1 ? 1 : 5 + ring * 3;
      for (let i = 0; i < n; i++) {
        const gap = 5 / r1;
        const a0 = (i / n) * Math.PI * 2 + ring * 0.37;
        const a1 = ((i + 1) / n) * Math.PI * 2 + ring * 0.37 - gap;
        ctx.fillStyle = ['#f3e8d2', '#eadcc0', '#f9f1df', '#e4d4b6'][(i * 3 + ring) % 4];
        ctx.beginPath();
        ctx.arc(cx, cx, r1, a0, a1);
        ctx.arc(cx, cx, r0, a1, a0, true);
        ctx.closePath();
        ctx.fill();
      }
    }
    // Blütenmotiv in der Mitte
    ctx.fillStyle = '#ffb3d1';
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      ctx.beginPath();
      ctx.ellipse(cx + Math.cos(a) * rw * 0.48, cx + Math.sin(a) * rw * 0.48, rw * 0.36, rw * 0.22, a, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  textures = { shoji, crate, stone, tiles, paving };
  return textures;
}

const roofMaterials = new Map();
function roofMaterial(color) {
  if (!roofMaterials.has(color)) roofMaterials.set(color, toon(color, { map: getTextures().tiles }));
  return roofMaterials.get(color);
}

// ---------- Hauptaufbau ----------

export function buildWorldMesh(world, { grass = 60000 } = {}) {
  const group = new THREE.Group();
  const rand = mulberry32(world.seed ^ 0xabcdef);
  const b = new Batcher();
  const fine = new Batcher(); // kleine Details ohne Schattenwurf
  const tex = getTextures();
  const shojiMat = toon('#ffffff', { map: tex.shoji });
  const crateMat = toon('#ffffff', { map: tex.crate });
  const stoneMat = toon('#ffffff', { map: tex.stone });
  const animated = [];

  group.add(buildTerrain(world));
  const water = buildWater(world);
  group.add(water);
  animated.push(water.material);
  group.add(buildOuterLand(world));
  const boundary = buildBoundary();
  group.add(boundary);
  animated.push(boundary.userData.material);
  if (grass > 0) {
    const g = buildGrass(world, grass);
    group.add(g);
    animated.push(g.material);
    group.userData.grass = g;
  }

  // Gepflasterter Platz in der Mitte
  {
    const plaza = new THREE.Mesh(new THREE.CircleGeometry(13.5, 48), new THREE.MeshBasicMaterial({ map: tex.paving, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    plaza.rotation.x = -Math.PI / 2;
    plaza.position.y = world.heightAt(0, 0) + 0.06;
    const pos = plaza.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setZ(i, world.heightAt(pos.getX(i), -pos.getY(i)) - world.heightAt(0, 0));
    plaza.renderOrder = 1;
    group.add(plaza);
  }

  for (const d of world.decor) {
    switch (d.type) {
      case 'house':
        addHouse(b, fine, d, shojiMat, rand);
        break;
      case 'crate': {
        const s = d.hx * 2;
        b.add(new THREE.BoxGeometry(s, d.h - 0.35, s), mat(d.x, d.y0 + 0.35 + (d.h - 0.35) / 2, d.z), crateMat, 1.05);
        break;
      }
      case 'wall': {
        const g = new THREE.BoxGeometry(d.hx * 2, d.h, d.hz * 2);
        scaleUv(g, Math.max(d.hx, d.hz) / 1.6, 1);
        b.add(g, mat(d.x, d.y0 + d.h / 2, d.z), stoneMat, 1.03);
        b.add(new THREE.BoxGeometry(d.hx * 2 + 0.2, 0.16, d.hz * 2 + 0.2), mat(d.x, d.y0 + d.h + 0.02, d.z), '#e4dff0', 1.05);
        break;
      }
      case 'rock':
        addRock(b, d, rand);
        break;
      case 'tree':
        addTree(b, d, rand);
        break;
      case 'lantern': {
        b.add(new THREE.CylinderGeometry(0.36, 0.46, 0.3, 8), mat(d.x, d.y0 + 0.45, d.z), '#b7b2c6', 1.06);
        b.add(new THREE.CylinderGeometry(0.11, 0.14, 0.9, 8), mat(d.x, d.y0 + 1.0, d.z), '#b7b2c6', 1.08);
        b.add(new THREE.BoxGeometry(0.56, 0.1, 0.56), mat(d.x, d.y0 + 1.42, d.z), '#a49fb6', 1.06);
        fine.add(new THREE.BoxGeometry(0.4, 0.36, 0.4), mat(d.x, d.y0 + 1.64, d.z), GLOW, 1.1);
        b.add(new THREE.ConeGeometry(0.52, 0.34, 4), mat(d.x, d.y0 + 2.0, d.z, 0, Math.PI / 4, 0), '#7c768f', 1.06);
        break;
      }
      case 'gate':
        addGate(b, d);
        break;
      case 'flower': {
        if (d.y0 < WATER_LEVEL + 0.1) break;
        const colors = ['#fff6a5', '#ffffff', '#ffa8d8'];
        for (let k = 0; k < 3; k++) {
          const a = d.rot + k * 2.1;
          const ox = Math.cos(a) * 0.22 * k * 0.6;
          const oz = Math.sin(a) * 0.22 * k * 0.6;
          fine.add(new THREE.SphereGeometry(0.1, 6, 4), mat(d.x + ox, d.y0 + 0.42 + k * 0.05, d.z + oz, 0, 0, 0, 1, 0.5, 1), colors[d.color], false);
          fine.add(new THREE.SphereGeometry(0.04, 5, 4), mat(d.x + ox, d.y0 + 0.46 + k * 0.05, d.z + oz), '#ffcf4d', false);
        }
        break;
      }
      default:
        break;
    }
  }
  b.build(group);
  fine.build(group, { castShadow: false, receiveShadow: false });
  group.userData.animated = animated;
  group.userData.boundary = boundary;
  return group;
}

const GLOW = new THREE.MeshBasicMaterial({ color: '#fff0b0' });

function scaleUv(geo, su, sv) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
}

function addHouse(b, fine, d, shojiMat, rand) {
  const wallH = d.h - 1.6;
  const alongX = d.hx >= d.hz;
  const lh = alongX ? d.hx : d.hz; // halbe Länge (Firstrichtung)
  const sh = alongX ? d.hz : d.hx; // halbe Breite
  const wood = '#6f4a38';
  const y0 = d.y0;

  // Sockel, Wände, Fachwerk
  b.add(new THREE.BoxGeometry(d.hx * 2 + 0.35, 0.5, d.hz * 2 + 0.35), mat(d.x, y0 + 0.25, d.z), '#b9b2c6', 1.03);
  b.add(new THREE.BoxGeometry(d.hx * 2, wallH, d.hz * 2), mat(d.x, y0 + wallH / 2, d.z), d.wall, 1.012);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.add(new THREE.BoxGeometry(0.26, wallH, 0.26), mat(d.x + sx * d.hx, y0 + wallH / 2, d.z + sz * d.hz), wood, 1.04);
    }
  }
  for (const yy of [0.62, wallH - 0.12]) {
    fine.add(new THREE.BoxGeometry(d.hx * 2 + 0.08, 0.16, d.hz * 2 + 0.08), mat(d.x, y0 + yy, d.z), wood, false);
  }

  // Satteldach mit Überstand
  const over = 0.8;
  const rise = 1.75;
  const ang = Math.atan2(rise, sh);
  const slabW = (sh + over) / Math.cos(ang);
  const len = lh * 2 + 1.3;
  const roofMat = roofMaterial(d.roof);
  const ridgeY = y0 + wallH + rise;
  for (const s of [-1, 1]) {
    const cy = ridgeY - Math.tan(ang) * (sh + over) * 0.5 + 0.1;
    const off = s * (sh + over) * 0.5;
    if (alongX) b.add(new THREE.BoxGeometry(len, 0.18, slabW), mat(d.x, cy, d.z + off, s * ang, 0, 0), roofMat, 1.02);
    else b.add(new THREE.BoxGeometry(slabW, 0.18, len), mat(d.x + off, cy, d.z, 0, 0, -s * ang), roofMat, 1.02);
  }
  // Firstbalken
  if (alongX) b.add(new THREE.BoxGeometry(len + 0.2, 0.24, 0.34), mat(d.x, ridgeY + 0.16, d.z), darken(d.roof, 0.45), 1.04);
  else b.add(new THREE.BoxGeometry(0.34, 0.24, len + 0.2), mat(d.x, ridgeY + 0.16, d.z), darken(d.roof, 0.45), 1.04);
  // Giebeldreiecke
  const tri = new THREE.Shape();
  tri.moveTo(-sh, 0);
  tri.lineTo(sh, 0);
  tri.lineTo(0, rise);
  tri.closePath();
  for (const s of [-1, 1]) {
    const g = new THREE.ExtrudeGeometry(tri, { depth: 0.18, bevelEnabled: false });
    g.translate(0, 0, -0.09);
    if (alongX) b.add(g, mat(d.x + s * (lh - 0.1), y0 + wallH, d.z, 0, Math.PI / 2, 0), d.wall, false);
    else b.add(g, mat(d.x, y0 + wallH, d.z + s * (lh - 0.1)), d.wall, false);
  }

  // Schiebetür (Shoji) und Fenster
  const side = d.door % 4;
  const onX = side < 2;
  const sgn = side % 2 === 0 ? 1 : -1;
  const doorPos = onX ? [d.x + sgn * (d.hx + 0.04), d.z] : [d.x, d.z + sgn * (d.hz + 0.04)];
  const doorGeo = onX ? new THREE.BoxGeometry(0.08, 2.15, 1.7) : new THREE.BoxGeometry(1.7, 2.15, 0.08);
  fine.add(doorGeo, mat(doorPos[0], y0 + 0.5 + 1.08, doorPos[1]), shojiMat, false);
  for (const [fx, fz, wx] of [[1, 0, true], [-1, 0, true], [0, 1, false], [0, -1, false]]) {
    const isDoorSide = (wx === onX) && (wx ? fx === sgn : fz === sgn);
    const offsets = isDoorSide ? [0.62] : [-0.45, 0.45];
    for (const o of offsets) {
      const along = (wx ? d.hz : d.hx) * o;
      const wxPos = wx ? d.x + fx * (d.hx + 0.04) : d.x + along;
      const wzPos = wx ? d.z + along : d.z + fz * (d.hz + 0.04);
      const g = wx ? new THREE.BoxGeometry(0.08, 1.0, 1.15) : new THREE.BoxGeometry(1.15, 1.0, 0.08);
      fine.add(g, mat(wxPos, y0 + wallH * 0.6, wzPos), shojiMat, false);
    }
  }
  // Rote Papierlaterne neben der Tür
  const lx = onX ? doorPos[0] + sgn * 0.25 : doorPos[0] + 1.25;
  const lz = onX ? doorPos[1] + 1.25 : doorPos[1] + sgn * 0.25;
  fine.add(new THREE.SphereGeometry(0.2, 10, 8), mat(lx, y0 + wallH - 0.75, lz, 0, 0, 0, 1, 1.25, 1), new THREE.MeshBasicMaterial({ color: '#ff5a4d' }), 1.12);
  fine.add(new THREE.CylinderGeometry(0.09, 0.09, 0.06, 8), mat(lx, y0 + wallH - 0.47, lz), '#2c2433', false);
  fine.add(new THREE.CylinderGeometry(0.09, 0.09, 0.06, 8), mat(lx, y0 + wallH - 1.03, lz), '#2c2433', false);
  void rand;
}

function addRock(b, d, rand) {
  const g = new THREE.SphereGeometry(1, 9, 7);
  const p = g.attributes.position;
  const jitter = new Map();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!jitter.has(key)) jitter.set(key, 0.78 + rand() * 0.44);
    const k = jitter.get(key);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  b.add(g, mat(d.x, d.y0 + d.h * 0.42, d.z, 0, d.rot, 0, d.r * 1.08, d.h * 0.62, d.r * 1.08), '#a9aecb', 1.05);
  // heller "Moos"-Fleck obenauf
  b.add(new THREE.SphereGeometry(1, 8, 6), mat(d.x, d.y0 + d.h * 0.86, d.z, 0, 0, 0, d.r * 0.62, d.h * 0.16, d.r * 0.62), '#8fd46b', false);
}

function addTree(b, d, rand) {
  const s = d.scale;
  const kindRoll = Math.floor(d.rot * 100) % 3;
  const kind = d.kind === 'cherry' ? 'cherry' : kindRoll === 0 ? 'oak' : 'pine';
  const lean = Math.sin(d.rot * 5) * 0.08;
  const trunkCol = kind === 'cherry' ? '#6e4a52' : '#7a5542';
  if (kind === 'pine') {
    b.add(new THREE.CylinderGeometry(0.2 * s, 0.4 * s, 3.2 * s, 9), mat(d.x, d.y0 + 1.6 * s, d.z), trunkCol, 1.07);
    const cols = ['#2f8f6a', '#3aa173', '#4bb37d', '#62c489'];
    for (let i = 0; i < 4; i++) {
      const r = (2.3 - i * 0.48) * s;
      b.add(new THREE.ConeGeometry(r, 2.3 * s, 11), mat(d.x, d.y0 + (2.9 + i * 1.15) * s, d.z, 0, d.rot + i, 0), cols[i], 1.05);
    }
    return;
  }
  // geschwungener Stamm mit Ästen
  b.add(new THREE.CylinderGeometry(0.22 * s, 0.44 * s, 3.4 * s, 9), mat(d.x, d.y0 + 1.7 * s, d.z, lean, 0, lean), trunkCol, 1.07);
  for (const a of [d.rot, d.rot + 2.4]) {
    b.add(new THREE.CylinderGeometry(0.09 * s, 0.16 * s, 1.9 * s, 6), mat(d.x + Math.cos(a) * 0.55 * s, d.y0 + 3.4 * s, d.z + Math.sin(a) * 0.55 * s, Math.sin(a) * 0.75, 0, -Math.cos(a) * 0.75), trunkCol, 1.1);
  }
  const palette = kind === 'cherry' ? ['#ff9fc4', '#ffb7d3', '#ffd0e3'] : ['#48b05c', '#66c866', '#8fdf72'];
  const center = new THREE.Vector3(d.x, d.y0 + 4.4 * s, d.z);
  const puffs = [[0, 0.9, 0, 1.75, 2], [0, 0, 0, 2.0, 1]];
  const n = 5;
  for (let i = 0; i < n; i++) {
    const a = d.rot + (i / n) * Math.PI * 2;
    puffs.push([Math.cos(a) * 1.35, -0.35 + rand() * 0.5, Math.sin(a) * 1.35, 1.25 + rand() * 0.35, i % 2 ? 0 : 1]);
  }
  for (const [px, py, pz, r, ci] of puffs) {
    b.add(new THREE.SphereGeometry(1, 11, 8), mat(d.x + px * s, center.y + py * s, d.z + pz * s, 0, d.rot, 0, r * s, r * 0.86 * s, r * s), palette[ci], 1.045, center);
  }
}

function addGate(b, d) {
  const red = '#e8452c';
  const black = '#2c2433';
  for (const sx of [-1, 1]) {
    b.add(new THREE.CylinderGeometry(0.34, 0.42, 6.8, 14), mat(d.x + sx * 3.4, d.y0 + 3.4, d.z, 0, 0, sx * 0.03), red, 1.035);
    b.add(new THREE.CylinderGeometry(0.56, 0.6, 0.6, 14), mat(d.x + sx * 3.4, d.y0 + 0.3, d.z), black, 1.04);
    // nach oben geschwungene Enden des oberen Balkens
    b.add(new THREE.BoxGeometry(2.4, 0.42, 0.86), mat(d.x + sx * 4.6, d.y0 + 7.36, d.z, 0, 0, sx * 0.2), black, 1.03);
    b.add(new THREE.BoxGeometry(2.3, 0.4, 0.66), mat(d.x + sx * 4.5, d.y0 + 6.98, d.z, 0, 0, sx * 0.2), red, 1.03);
  }
  b.add(new THREE.BoxGeometry(7.4, 0.42, 0.86), mat(d.x, d.y0 + 7.14, d.z), black, 1.03);
  b.add(new THREE.BoxGeometry(7.3, 0.4, 0.66), mat(d.x, d.y0 + 6.76, d.z), red, 1.03);
  b.add(new THREE.BoxGeometry(8.4, 0.36, 0.44), mat(d.x, d.y0 + 5.5, d.z), red, 1.04);
  b.add(new THREE.BoxGeometry(0.6, 0.95, 0.3), mat(d.x, d.y0 + 6.1, d.z), black, 1.05);
}

// ---------- Gelände ----------

const ASSET_BASE = import.meta.env.BASE_URL || '/';
const textureLoader = new THREE.TextureLoader();
const loadedTextures = new Map();

// Lädt eine Bilddatei aus client/public/textures (einmalig, danach aus dem Zwischenspeicher)
function loadTexture(name, setup) {
  if (!loadedTextures.has(name)) {
    const tex = textureLoader.load(`${ASSET_BASE}textures/${name}`);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    setup?.(tex);
    loadedTextures.set(name, tex);
  }
  return loadedTextures.get(name);
}

const GRASS_TILE = 9; // Kantenlänge einer Texturkachel in Metern
let terrainMaterial = null;

// Toon-Material für den Boden: gemalte Grastextur (zwei Maßstäbe gemischt, damit die Kachelung nicht auffällt),
// eingefärbt über Eckenfarben; an Ufern wird auf Sand übergeblendet.
function getTerrainMaterial() {
  if (terrainMaterial) return terrainMaterial;
  const map = loadTexture('grass.jpg', (t) => {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
  });
  const base = toon('#ffffff', { soft: true });
  terrainMaterial = new THREE.MeshToonMaterial({ color: '#ffffff', map, vertexColors: true, gradientMap: base.gradientMap });
  terrainMaterial.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSand;\nvarying float vSand;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSand = aSand;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vSand;')
      .replace('#include <map_fragment>', `
        #ifdef USE_MAP
          vec3 grassNear = texture2D(map, vMapUv).rgb;
          vec3 grassFar = texture2D(map, vMapUv * 0.31 + vec2(0.37, 0.11)).rgb;
          diffuseColor.rgb = mix(grassNear, grassFar, 0.4);
        #endif`)
      .replace('#include <color_fragment>', 'diffuseColor.rgb = mix(diffuseColor.rgb * vColor.rgb, vColor.rgb, vSand);');
  };
  terrainMaterial.customProgramCacheKey = () => 'terrain-grass';
  return terrainMaterial;
}

function buildTerrain(world) {
  const size = ARENA_HALF * 2 + 24;
  const seg = 176;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const colors = new Float32Array(pos.count * 3);
  const sandAmount = new Float32Array(pos.count);
  const c = new THREE.Color();
  // Farbstiche über der Textur: große, gemalte Flecken (heller/gelblicher bzw. dunkler/kühler)
  const tints = [new THREE.Color(1, 1, 1), new THREE.Color(1.1, 1.08, 0.9), new THREE.Color(0.84, 0.92, 0.9), new THREE.Color(1.14, 1.12, 0.84)];
  const sand = new THREE.Color('#f3e6b3');
  const wet = new THREE.Color('#c9c58f');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = world.heightAt(x, z);
    pos.setY(i, y);
    uv.setXY(i, x / GRASS_TILE, z / GRASS_TILE);
    const n1 = Math.sin(x * 0.045 + world.ox) * Math.cos(z * 0.052 + world.oz);
    const n2 = Math.sin((x + z) * 0.11 + world.oz * 0.7) * Math.cos((x - z) * 0.09);
    c.copy(tints[n1 > 0.35 ? 1 : n1 < -0.4 ? 2 : 0]);
    if (n2 > 0.6) c.lerp(tints[3], 0.6);
    if (Math.abs(x) > ARENA_HALF || Math.abs(z) > ARENA_HALF) c.multiplyScalar(0.86);
    const s = Math.min(1, Math.max(0, (WATER_LEVEL + 0.45 - y) / 0.35));
    if (s > 0) {
      c.lerp(sand, s);
      if (y < WATER_LEVEL - 0.05) c.lerp(wet, 0.7);
    }
    sandAmount[i] = s;
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aSand', new THREE.BufferAttribute(sandAmount, 1));
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, getTerrainMaterial());
  m.receiveShadow = true;
  return m;
}

function buildWater(world) {
  const size = ARENA_HALF * 2 + 24;
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      { uTime: { value: 0 }, uOff: { value: new THREE.Vector2(world.ox, world.oz) } },
    ]),
    vertexShader: `
      varying vec2 vWorld;
      #include <fog_pars_vertex>
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vWorld;
      ${TERRAIN_GLSL}
      #include <fog_pars_fragment>
      void main() {
        float depth = ${WATER_LEVEL.toFixed(2)} - terrainH(vWorld);
        if (depth < 0.0) discard;
        // Anime-Wasser: flächige Türkistöne, weiße Uferlinie, wandernde Glanzstreifen
        vec3 shallow = vec3(0.62, 0.93, 0.95);
        vec3 deep = vec3(0.25, 0.68, 0.92);
        vec3 col = mix(shallow, deep, smoothstep(0.0, 0.45, depth));
        float foam = 1.0 - smoothstep(0.03, 0.07 + 0.02 * sin(uTime * 1.5 + vWorld.x * 0.8 + vWorld.y * 0.6), depth);
        float streak = sin(vWorld.x * 1.3 + sin(vWorld.y * 0.9 + uTime * 0.6) * 2.0 + uTime * 0.8);
        float glint = smoothstep(0.93, 0.97, streak) * smoothstep(0.1, 0.3, depth);
        col = mix(col, vec3(1.0), clamp(foam + glint * 0.85, 0.0, 1.0));
        gl_FragColor = vec4(col, mix(0.72, 0.9, smoothstep(0.0, 0.4, depth)) + foam * 0.3);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), material);
  m.rotation.x = -Math.PI / 2;
  m.position.y = WATER_LEVEL;
  m.renderOrder = 2;
  return m;
}

// ---------- Gras (Instanzen, folgen der Kamera, wiegen im Wind) ----------

function buildGrass(world, count) {
  const AREA = 72;
  const blade = new THREE.BufferGeometry();
  const w = 0.034;
  blade.setAttribute('position', new THREE.Float32BufferAttribute([
    -w, 0, 0, w, 0, 0, -w * 0.62, 0.5, 0, w * 0.62, 0.5, 0, 0, 1, 0,
  ], 3));
  blade.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4]);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = blade.index;
  geo.setAttribute('position', blade.attributes.position);
  const rand = mulberry32(world.seed ^ 0x77aa);
  const off = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    off[i * 4] = (rand() - 0.5) * AREA;
    off[i * 4 + 1] = (rand() - 0.5) * AREA;
    off[i * 4 + 2] = rand();
    off[i * 4 + 3] = rand();
  }
  geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(off, 4));
  geo.instanceCount = count;

  // Maske: kein Gras in Gebäuden, auf dem Platz und außerhalb der Arena
  const N = 256;
  const size = ARENA_HALF * 2;
  const mask = canvasTexture(N, N, (ctx) => {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, N, N);
    ctx.fillStyle = '#fff';
    const s = N / (size + 16);
    const tx = (v) => (v + size / 2 + 8) * s;
    ctx.fillRect(tx(-ARENA_HALF), tx(-ARENA_HALF), size * s, size * s);
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.arc(tx(0), tx(0), 14 * s, 0, Math.PI * 2);
    ctx.fill();
    for (const c of world.colliders) {
      if (c.t === 'b') {
        if (c.hx < 1 && c.hz < 1) continue;
        ctx.fillRect(tx(c.x - c.hx - 0.2), tx(c.z - c.hz - 0.2), (c.hx * 2 + 0.4) * s, (c.hz * 2 + 0.4) * s);
      } else if (c.r > 0.9) {
        ctx.beginPath();
        ctx.arc(tx(c.x), tx(c.z), c.r * s, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });
  mask.colorSpace = THREE.NoColorSpace;
  mask.flipY = false;

  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uCam: { value: new THREE.Vector3() },
        uOff: { value: new THREE.Vector2(world.ox, world.oz) },
        uArea: { value: AREA },
        uMaskSize: { value: size + 16 },
      },
    ]),
    vertexShader: `
      attribute vec4 aOffset;
      uniform float uTime;
      uniform vec3 uCam;
      uniform float uArea;
      uniform float uMaskSize;
      uniform sampler2D uMask;
      varying vec3 vColor;
      ${TERRAIN_GLSL}
      #include <fog_pars_vertex>
      void main() {
        // Halme "wandern" mit der Kamera: Position wird in ein Kachelraster um die Kamera gefaltet
        vec2 p = aOffset.xy + floor((uCam.xz - aOffset.xy) / uArea + 0.5) * uArea;
        float h = terrainH(p);
        float dist = length(p - uCam.xz);
        float fade = 1.0 - smoothstep(uArea * 0.36, uArea * 0.48, dist);
        fade *= smoothstep(0.6, 2.2, distance(vec3(p.x, h, p.y), uCam)); // direkt vor der Kamera keine Riesenhalme
        float allowed = texture2D(uMask, p / uMaskSize + 0.5).r;
        allowed *= step(${(WATER_LEVEL + 0.12).toFixed(2)}, h);
        // Halme stehen in Büscheln: Höhe hängt von einem groben Muster ab
        float clump = 0.55 + 0.45 * sin(p.x * 1.7 + sin(p.y * 1.3) * 2.0) * sin(p.y * 1.9 + aOffset.w * 3.0);
        float height = (0.16 + aOffset.z * 0.3 * clump + 0.1 * clump) * fade * step(0.5, allowed);
        float a = aOffset.w * 6.2831;
        vec3 pos = position;
        pos.y *= height;
        float wind = sin(uTime * 1.7 + p.x * 0.32 + p.y * 0.27) * 0.5 + sin(uTime * 2.9 + p.x * 0.11) * 0.25;
        float bend = position.y * position.y * height * 1.4;
        vec3 world = vec3(p.x, h - 0.02, p.y);
        world.x += cos(a) * pos.x + wind * bend * 0.55;
        world.z += sin(a) * pos.x + wind * bend * 0.3;
        world.y += pos.y;
        // gemalte Farbflecken wie beim Gelände, Spitzen heller
        float n1 = sin(p.x * 0.045 + uOff.x) * cos(p.y * 0.052 + uOff.y);
        vec3 base = n1 > 0.35 ? vec3(0.25, 0.53, 0.10) : (n1 < -0.4 ? vec3(0.15, 0.40, 0.11) : vec3(0.20, 0.47, 0.10));
        vec3 tip = base + vec3(0.12, 0.14, 0.03) + aOffset.z * 0.04;
        vColor = mix(base * 0.86, tip, position.y);
        vec4 mvPosition = viewMatrix * vec4(world, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      varying vec3 vColor;
      #include <fog_pars_fragment>
      void main() {
        gl_FragColor = vec4(vColor, 1.0);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  material.uniforms.uMask = { value: mask };
  const m = new THREE.Mesh(geo, material);
  m.frustumCulled = false;
  m.name = 'grass';
  return m;
}

// ---------- Umland, Grenze, Himmel ----------

function buildOuterLand(world) {
  const g = new THREE.Group();
  const ground = new THREE.Mesh(new THREE.CircleGeometry(1100, 64), new THREE.MeshBasicMaterial({ color: '#7db857' }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -3.6;
  g.add(ground);
  const rand = mulberry32(world.seed ^ 0x1234);
  // Sanfte Hügel in der Nähe (Toon), dahinter dunstige Bergketten als flächige Silhouetten
  const hills = new Batcher();
  for (let i = 0; i < 34; i++) {
    const a = (i / 34) * Math.PI * 2 + rand() * 0.15;
    const r = 200 + rand() * 70;
    const w = 38 + rand() * 40;
    hills.add(new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat(Math.cos(a) * r, -4, Math.sin(a) * r, 0, rand() * 3, 0, w, 10 + rand() * 16, w * (0.7 + rand() * 0.5)), ['#74c96a', '#66bd66', '#84d571'][i % 3], false);
  }
  hills.build(g, { castShadow: false, receiveShadow: false });
  const layers = [
    { r: 380, count: 26, h: [70, 130], w: [60, 110], color: '#8f9fe6' },
    { r: 520, count: 22, h: [120, 220], w: [90, 150], color: '#b3b9f2' },
  ];
  for (const L of layers) {
    const geos = [];
    for (let i = 0; i < L.count; i++) {
      const a = (i / L.count) * Math.PI * 2 + rand() * 0.2;
      const h = L.h[0] + rand() * (L.h[1] - L.h[0]);
      const w = L.w[0] + rand() * (L.w[1] - L.w[0]);
      const cone = new THREE.ConeGeometry(w, h, 5, 1, true);
      cone.applyMatrix4(mat(Math.cos(a) * L.r, h / 2 - 8, Math.sin(a) * L.r, 0, rand() * 3, 0));
      geos.push(cone);
      if (h > L.h[1] * 0.75) {
        const snow = new THREE.ConeGeometry(w * 0.26, h * 0.26, 5, 1, true);
        snow.applyMatrix4(mat(Math.cos(a) * L.r, h * 0.87 - 8 + 0.5, Math.sin(a) * L.r, 0, 0, 0));
        snow.userData.snow = true;
        geos.push(snow);
      }
    }
    const rock = mergeGeometries(geos.filter((x) => !x.userData.snow), false);
    g.add(new THREE.Mesh(rock, new THREE.MeshBasicMaterial({ color: L.color })));
    const snows = geos.filter((x) => x.userData.snow);
    if (snows.length) g.add(new THREE.Mesh(mergeGeometries(snows, false), new THREE.MeshBasicMaterial({ color: '#ffffff' })));
  }
  return g;
}

export const HEX_GLSL = `
  // Abstand zur nächsten Wabenkante (0 = Kante, 0.5 = Zellmitte)
  float hexEdge(vec2 uv) {
    vec2 r = vec2(1.0, 1.7320508);
    vec2 h = r * 0.5;
    vec2 a = mod(uv, r) - h;
    vec2 b = mod(uv - h, r) - h;
    vec2 gv = dot(a, a) < dot(b, b) ? a : b;
    gv = abs(gv);
    return 0.5 - max(dot(gv, vec2(0.5, 0.8660254)), gv.x);
  }
  float hexLine(vec2 p) {
    return 1.0 - smoothstep(0.02, 0.07, hexEdge(p));
  }
`;

function buildBoundary() {
  const g = new THREE.Group();
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color('#7df0ff') } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform float uTime; uniform vec3 uColor; varying vec2 vUv;
      ${HEX_GLSL}
      void main(){
        float hex = hexLine(vec2(vUv.x * 80.0, vUv.y * 6.0 - uTime * 0.15));
        float fade = pow(1.0 - vUv.y, 2.2);
        float a = fade * (0.08 + hex * 0.4) + smoothstep(0.035, 0.0, vUv.y) * 0.5;
        gl_FragColor = vec4(mix(uColor, vec3(1.0), hex * 0.5), a);
      }`,
  });
  const len = ARENA_HALF * 2;
  const h = 18;
  const geo = new THREE.PlaneGeometry(len, h);
  for (const [x, z, ry] of [[0, -ARENA_HALF, 0], [0, ARENA_HALF, Math.PI], [-ARENA_HALF, 0, Math.PI / 2], [ARENA_HALF, 0, -Math.PI / 2]]) {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, h / 2 - 4, z);
    m.rotation.y = ry;
    m.renderOrder = 3;
    g.add(m);
  }
  const posts = new Batcher();
  for (let i = 0; i <= 8; i++) {
    const t = -ARENA_HALF + (i / 8) * len;
    for (const [x, z] of [[t, -ARENA_HALF], [t, ARENA_HALF], [-ARENA_HALF, t], [ARENA_HALF, t]]) {
      posts.add(new THREE.CylinderGeometry(0.3, 0.42, 9, 8), mat(x, 0.5, z), '#e9e4f5', 1.06);
      posts.add(new THREE.OctahedronGeometry(0.62), mat(x, 5.9, z), new THREE.MeshBasicMaterial({ color: '#9ff4ff' }), false);
    }
  }
  posts.build(g, { castShadow: false, receiveShadow: false });
  g.userData.material = material;
  g.name = 'boundary';
  return g;
}

export function buildSky() {
  const group = new THREE.Group();
  // Gemaltes Wolkenpanorama. Es wird zweimal (gespiegelt) um den Horizont gelegt: so bleiben die Wolken
  // unverzerrt und es gibt keine sichtbare Naht. Oberhalb des Bildes läuft der Himmel in sattes Blau aus.
  const map = loadTexture('sky.jpg', (t) => {
    t.wrapS = THREE.MirroredRepeatWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    t.minFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
  });
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(1000, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uSky: { value: map },
        uTop: { value: new THREE.Color('#0a4ec4') },
        uBottom: { value: new THREE.Color('#d2effd') },
      },
      vertexShader: 'varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform sampler2D uSky; uniform vec3 uTop; uniform vec3 uBottom; varying vec3 vPos;
        void main(){
          vec3 d = normalize(vPos);
          float u = atan(d.z, d.x) / 3.14159265;
          float v = (asin(clamp(d.y, -1.0, 1.0)) + 0.03) / 1.08;
          vec3 c = texture2D(uSky, vec2(u, clamp(v, 0.003, 0.997))).rgb;
          c = mix(c, uTop, smoothstep(0.82, 1.0, v));
          c = mix(uBottom, c, smoothstep(-0.03, 0.02, v));
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    }),
  );
  sky.renderOrder = -10;
  group.add(sky);
  return group;
}
