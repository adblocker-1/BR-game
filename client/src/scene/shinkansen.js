// Shinkansen-Modell und Warnsignale an der Hochbahn (Tokio).
// Der ganze Zug ist ein einziges Mesh mit Vertexfarben (plus Umriss), die Signale sind drei Meshes:
// so kostet der Zug kaum Zeichenaufrufe. Vorn ist −Z: root.rotation.y = 0 fährt nach Norden (−z).
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mesh, toon } from './toon.js';
import { SHINKANSEN, SHINKANSEN_LENGTH } from '../../../shared/shinkansen.js';

const WHITE = new THREE.Color('#f6f7f9');
const BLUE = new THREE.Color('#1f4fae');
const GREY = new THREE.Color('#c9ced6');
const WINDOW = new THREE.Color('#1d2733');
const GAP = new THREE.Color('#3a3f47');
const LIGHT = new THREE.Color('#fff3c4');
const UNDER = new THREE.Color('#2a2d33');

// Rechte Hälfte des Querschnitts (x, y über der Schiene), von unten Mitte bis oben Mitte.
// Die Abschnitte haben Rollen für die Farbe: Schürze, Zierstreifen, Fensterband, Dach.
const PROFILE = [
  [0, 0.4, 'under'], [1.42, 0.4, 'skirt'], [1.6, 0.85, 'stripe'], [1.65, 1.15, 'body'],
  [1.65, 1.55, 'body'], [1.65, 2.0, 'window'], [1.63, 2.55, 'body'], [1.56, 3.1, 'roof'],
  [1.32, 3.58, 'roof'], [0.8, 3.84, 'roof'], [0, SHINKANSEN.height, null],
];
const NOSE = 13; // m lange Nase am ersten und letzten Wagen
const WIN_PITCH = 1.05; // Fensterteilung (m)

// Querschnitt als Ring (links + rechts gespiegelt), skaliert für die Nase
function ring(sx, sy) {
  const pts = [];
  const w = (SHINKANSEN.half / 1.65) * sx; // Profil ist für 1,65 m halbe Breite gezeichnet
  const half = PROFILE.map(([x, y, role]) => ({ x: x * w, y: 0.4 + (y - 0.4) * sy, role }));
  for (let i = half.length - 1; i >= 1; i--) pts.push({ x: -half[i].x, y: half[i].y, role: half[i - 1].role });
  for (let i = 0; i < half.length; i++) pts.push({ x: half[i].x, y: half[i].y, role: half[i].role });
  return pts;
}

// Nasenform: t = 0 Spitze … 1 voller Querschnitt. Breit und flach wie ein Entenschnabel, Kanzel oben.
const noseSx = (t) => 0.2 + 0.8 * Math.sin((t * Math.PI) / 2) ** 0.55;
const noseSy = (t) => 0.13 + 0.87 * (t < 0.5 ? 0.35 * (t / 0.5) ** 1.3 : 0.35 + 0.65 * Math.sin(((t - 0.5) / 0.5) * (Math.PI / 2)));

// Wagenkasten als Loft über die Ringe (z-Werte zs, Skalen je Ring), Farbe je Viereck über color(role, zMitte, nose)
function loft(zs, scales, color) {
  const rings = zs.map((z, i) => ({ z, pts: ring(scales[i][0], scales[i][1]), t: scales[i][2] }));
  const n = rings[0].pts.length;
  const pos = [];
  const col = [];
  const push = (p, z, c) => {
    pos.push(p.x, p.y, z);
    col.push(c.r, c.g, c.b);
  };
  for (let r = 0; r < rings.length - 1; r++) {
    const A = rings[r], B = rings[r + 1];
    const zm = (A.z + B.z) / 2;
    for (let i = 0; i < n - 1; i++) {
      const c = color(A.pts[i].role, zm, (A.t + B.t) / 2, A.pts[i].x + A.pts[i + 1].x);
      const a0 = A.pts[i], a1 = A.pts[i + 1], b0 = B.pts[i], b1 = B.pts[i + 1];
      // Außenseite zeigt nach außen (Ring läuft gegen den Uhrzeigersinn um die Längsachse)
      push(a0, A.z, c); push(a1, A.z, c); push(b0, B.z, c);
      push(a1, A.z, c); push(b1, B.z, c); push(b0, B.z, c);
    }
  }
  // Spitzen schließen (Fächer um die Mitte des ersten und letzten Rings)
  for (const [R, front] of [[rings[0], true], [rings[rings.length - 1], false]]) {
    const cx = 0, cy = R.pts.reduce((a, p) => a + p.y, 0) / n;
    const c = WHITE;
    for (let i = 0; i < n - 1; i++) {
      const a = R.pts[i], b = R.pts[i + 1];
      if (front) { push({ x: cx, y: cy }, R.z, c); push(b, R.z, c); push(a, R.z, c); }
      else { push({ x: cx, y: cy }, R.z, c); push(a, R.z, c); push(b, R.z, c); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

// Ein Kasten mit einheitlicher Farbe (für Unterbau, Stromabnehmer)
function coloredBox(w, h, d, x, y, z, c) {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  g.translate(x, y, z);
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  return g;
}

export function buildShinkansenGeometry() {
  const S = SHINKANSEN;
  const L = SHINKANSEN_LENGTH;
  const zs = [];
  const scales = [];
  // Spitze vorn bei z = 0, Zug reicht nach +z (hinten). Hinten liegt eine zweite, gespiegelte Nase.
  const NOSE_STEPS = 14;
  for (let i = 0; i <= NOSE_STEPS; i++) {
    const t = i / NOSE_STEPS;
    const tt = t ** 0.8;
    zs.push(NOSE * t);
    scales.push([noseSx(tt), noseSy(tt), tt]);
  }
  // Rumpf: Ringe an Fenstergrenzen und Wagenübergängen
  for (let z = NOSE + WIN_PITCH / 2; z < L - NOSE; z += WIN_PITCH / 2) {
    zs.push(z);
    scales.push([1, 1, 1]);
  }
  for (let i = NOSE_STEPS; i >= 0; i--) {
    const t = i / NOSE_STEPS;
    const tt = t ** 0.8;
    zs.push(L - NOSE * t);
    scales.push([noseSx(tt), noseSy(tt), tt]);
  }
  const carOf = (z) => Math.floor(z / S.carLen);
  const color = (role, z, t, xs) => {
    const inCar = z - carOf(z) * S.carLen;
    const nearGap = inCar < 0.45 || inCar > S.carLen - 0.45;
    const nose = t < 0.999;
    if (role === 'under') return UNDER;
    if (nose) {
      // Kanzelfenster oben auf der Nase, Scheinwerfer im Streifen nahe der Spitze
      const end = z < L / 2 ? z / NOSE : (L - z) / NOSE;
      if ((role === 'roof' || role === 'window') && end > 0.5 && end < 0.78 && Math.abs(xs) < 2.2) return WINDOW;
      if (role === 'stripe' && end > 0.12 && end < 0.3) return LIGHT;
      if (role === 'stripe') return BLUE;
      return role === 'skirt' ? GREY : WHITE;
    }
    if (nearGap && z > NOSE && z < L - NOSE) return GAP;
    if (role === 'window') {
      // Fensterband mit Stegen; Türen (kein Fenster) an den Wagenenden
      if (inCar < 2.2 || inCar > S.carLen - 2.2) return WHITE;
      return Math.floor(inCar / (WIN_PITCH / 2)) % 2 ? WHITE : WINDOW;
    }
    if (role === 'stripe') return BLUE;
    if (role === 'skirt') return GREY;
    return WHITE;
  };
  const parts = [loft(zs, scales, color)];
  // Blauer Zierstreifen unter den Fenstern (schmal, leicht abgesetzt)
  parts.push(coloredBox(S.half * 2 + 0.04, 0.12, L - NOSE * 2 + 2, 0, 1.75, L / 2, BLUE));
  // Drehgestelle und Stromabnehmer
  for (let c = 0; c < S.cars; c++) {
    for (const k of [0.18, 0.82]) parts.push(coloredBox(2.4, 0.45, 3, 0, 0.22, c * S.carLen + S.carLen * k, UNDER));
    if (c === 2 || c === 5) {
      parts.push(coloredBox(1.4, 0.18, 0.5, 0, S.height + 0.25, c * S.carLen + 12, GAP));
      parts.push(coloredBox(0.12, 0.5, 0.12, 0, S.height + 0.05, c * S.carLen + 12, GAP));
    }
  }
  const merged = mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)), false);
  parts.forEach((g) => g.dispose());
  // Gleiche Ecken mit gleicher Farbe zusammenlegen: weiche Normalen auf dem runden Wagenkasten
  const smooth = mergeVertices(merged, 1e-3);
  merged.dispose();
  smooth.computeVertexNormals();
  return smooth;
}

export class ShinkansenModel {
  /**
   * @param {object} world  Tokio-Welt (world.city.rail)
   */
  constructor(world) {
    this.root = new THREE.Group();
    this.root.name = 'shinkansen';
    const geo = buildShinkansenGeometry();
    this.train = mesh(geo, toon('#ffffff', { vertexColors: true }), { outline: 0.02, cast: true });
    this.train.name = 'train';
    this.train.visible = false;
    this.train.frustumCulled = false; // 200 m lang: die Hülle wird nicht neu berechnet, also nie wegschneiden
    this.root.add(this.train);
    this.signals = buildSignals(world);
    this.root.add(this.signals.group);
    this.blink = 0;
  }

  // st aus shinkansenAt (Partiezeit), dt für das Blinken
  update(st, dt) {
    const run = st.phase === 2;
    this.train.visible = run;
    if (run) {
      this.train.position.set(st.x, st.y, st.head);
      this.train.rotation.y = st.dir > 0 ? Math.PI : 0;
    }
    const on = st.phase > 0;
    if (on) this.blink += dt;
    else this.blink = 0;
    // Wechselblinken wie an einem japanischen Bahnübergang (zwei Lampen im Wechsel, ca. 1,4 Hz)
    const a = on && Math.floor(this.blink * 2.8) % 2 === 0;
    this.signals.lampA.color.copy(a ? LAMP_ON : LAMP_OFF);
    this.signals.lampB.color.copy(on && !a ? LAMP_ON : LAMP_OFF);
  }

  dispose() {
    this.root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
    });
    this.signals.lampA.dispose();
    this.signals.lampB.dispose();
    this.root.removeFromParent();
  }
}

const LAMP_ON = new THREE.Color('#ff2a2a');
const LAMP_OFF = new THREE.Color('#4a1414');

// Signalkästen an den Oberleitungsmasten (alle 32 m) mit zwei Warnlampen je Seite
function buildSignals(world) {
  const rail = world.city.rail;
  const H = world.half;
  const housing = [];
  const lampsA = [];
  const lampsB = [];
  const mastX = rail.x + rail.half - 0.5;
  const y = rail.top + 3.1;
  for (let z = -H + 3 + 16; z < H - 3; z += 32) {
    const hz = new THREE.BoxGeometry(0.34, 0.9, 1.1);
    hz.translate(mastX - 0.3, y, z);
    housing.push(hz);
    for (const s of [-1, 1]) {
      // je Blickrichtung (Norden/Süden) eine obere und eine untere Lampe
      const a = new THREE.BoxGeometry(0.3, 0.26, 0.08);
      a.translate(mastX - 0.3, y + 0.2, z + s * 0.58);
      lampsA.push(a);
      const b = new THREE.BoxGeometry(0.3, 0.26, 0.08);
      b.translate(mastX - 0.3, y - 0.2, z + s * 0.58);
      lampsB.push(b);
      // Lampe auch zur Gleisseite hin (wer auf dem Gleis steht, sieht sie direkt)
      const c = new THREE.BoxGeometry(0.08, 0.26, 0.3);
      c.translate(mastX - 0.49, s < 0 ? y + 0.2 : y - 0.2, z);
      (s < 0 ? lampsA : lampsB).push(c);
    }
  }
  const group = new THREE.Group();
  group.name = 'signals';
  const merge = (list) => {
    const g = mergeGeometries(list, false);
    list.forEach((x) => x.dispose());
    return g;
  };
  const box = new THREE.Mesh(merge(housing), toon('#2b2f36'));
  const lampA = new THREE.MeshBasicMaterial({ color: LAMP_OFF });
  const lampB = new THREE.MeshBasicMaterial({ color: LAMP_OFF });
  group.add(box, new THREE.Mesh(merge(lampsA), lampA), new THREE.Mesh(merge(lampsB), lampB));
  return { group, lampA, lampB };
}
