// Wolkendrache für den Start der Partie: trägt alle Teilnehmenden über das Tal.
// Aufgebaut aus einfachen Grundformen im Toon-Stil (weiß-blaue Schuppen, goldene Hörner, Sattel mit Laternen).
// Lokale Achsen: vorwärts = -Z (wie die Figuren), damit rotation.y = Blickwinkel der Flugrichtung ist.
import * as THREE from 'three';
import { mesh, toon } from './toon.js';

const LINE = 0.004;
const SCALE_WHITE = '#eef4ff';
const SCALE_BLUE = '#7fb3ff';
const DEEP_BLUE = '#3f62b8';
const BELLY = '#ffe6b8';
const GOLD = '#f2c45a';
const LACQUER = '#c8324a';
const MEMBRANE = '#a9cdfa';

const NECK_SEGMENTS = 7;
const TAIL_SEGMENTS = 14;
export const SEAT_HEIGHT = 0.55; // Sitzfläche über dem Bezugspunkt des Drachen

function part(geo, color, { outline = LINE, rim = 0.35, pos, rot, scale } = {}) {
  const m = mesh(geo, color && color.isMaterial ? color : toon(color, { rim }), { outline, cast: false });
  if (pos) m.position.set(...pos);
  if (rot) m.rotation.set(...rot);
  if (scale) m.scale.set(...scale);
  return m;
}

const sphere = () => new THREE.SphereGeometry(1, 20, 14);

// Flughaut als Dreiecksfächer zwischen Knochenpunkten (x nach außen, z nach hinten)
function membrane(points) {
  const pos = [];
  for (let i = 1; i < points.length - 1; i++) pos.push(...points[0], ...points[i], ...points[i + 1]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function buildWing(side) {
  const skin = new THREE.MeshToonMaterial({ color: MEMBRANE, side: THREE.DoubleSide, transparent: true, opacity: 0.92 });
  const inner = new THREE.Group();
  inner.position.set(side * 2.4, -0.9, -2.2);
  // Oberarm (Vorderkante) und innere Flughaut
  inner.add(part(new THREE.CylinderGeometry(0.32, 0.42, 7.4, 10), SCALE_WHITE, { pos: [side * 3.6, 0, -0.6], rot: [0, 0, Math.PI / 2] }));
  inner.add(part(membrane([[0, 0, -0.4], [side * 7.2, 0, -0.9], [side * 7.2, 0, 3.6], [side * 4.5, 0, 4.4], [side * 1.6, 0, 5.4], [0, 0, 5.2]]), skin, { outline: 0 }));
  const outer = new THREE.Group();
  outer.position.set(side * 7.2, 0, -0.6);
  inner.add(outer);
  outer.add(part(new THREE.SphereGeometry(0.55, 12, 10), SCALE_BLUE));
  outer.add(part(new THREE.CylinderGeometry(0.16, 0.3, 9.7, 8), SCALE_WHITE, { pos: [side * 4.8, 0, 0.75], rot: [0, -side * 0.155, Math.PI / 2] }));
  // Fingerknochen der Spitze und gezackte Hinterkante
  for (const [x, z] of [[9.2, 2.2], [6.6, 4.4], [3.6, 5.4]]) {
    const len = Math.hypot(x, z);
    outer.add(part(new THREE.CylinderGeometry(0.06, 0.12, len, 6), SCALE_BLUE, { outline: 0, pos: [side * x / 2, 0.02, z / 2], rot: [0, -Math.atan2(z, side * x), Math.PI / 2] }));
  }
  outer.add(part(membrane([[0, 0, -0.2], [side * 9.6, 0, 1.5], [side * 9.2, 0, 2.2], [side * 7.6, 0, 3.4], [side * 6.6, 0, 4.4], [side * 5.0, 0, 4.4], [side * 3.6, 0, 5.4], [side * 1.8, 0, 4.6], [0, 0, 4.2]]), skin, { outline: 0 }));
  outer.add(part(new THREE.ConeGeometry(0.22, 1.1, 8), GOLD, { pos: [side * 9.9, 0, 1.4], rot: [0, 0, -side * Math.PI / 2] }));
  return { inner, outer };
}

function buildHead() {
  const head = new THREE.Group();
  head.add(part(sphere(), SCALE_WHITE, { scale: [1.35, 1.15, 1.7] }));
  head.add(part(sphere(), SCALE_WHITE, { pos: [0, -0.25, -1.75], scale: [0.95, 0.66, 1.45] }));
  head.add(part(sphere(), BELLY, { pos: [0, -0.72, -1.3], scale: [0.85, 0.32, 1.45], rim: 0 }));
  // Augen (leuchtend golden) mit Pupillen und blauen Brauenwülsten
  for (const s of [-1, 1]) {
    head.add(part(new THREE.SphereGeometry(0.34, 14, 10), new THREE.MeshBasicMaterial({ color: '#ffd56b' }), { outline: LINE, pos: [s * 0.86, 0.32, -0.85] }));
    head.add(part(new THREE.SphereGeometry(0.16, 10, 8), new THREE.MeshBasicMaterial({ color: '#1d1530' }), { outline: 0, pos: [s * 1.06, 0.34, -0.95], scale: [0.5, 1.2, 1] }));
    head.add(part(new THREE.BoxGeometry(0.55, 0.18, 0.9), DEEP_BLUE, { pos: [s * 0.78, 0.68, -0.8], rot: [0.2, 0, -s * 0.35] }));
    // Hörner: zwei große geschwungene, zwei kleine
    const horn = new THREE.Group();
    horn.position.set(s * 0.62, 0.95, 0.3);
    horn.rotation.set(-1.05, 0, -s * 0.32);
    horn.add(part(new THREE.ConeGeometry(0.3, 2.4, 10), GOLD, { pos: [0, 1.1, 0] }));
    horn.add(part(new THREE.ConeGeometry(0.17, 1.2, 8), GOLD, { pos: [0, 2.3, 0.35], rot: [0.6, 0, 0] }));
    head.add(horn);
    head.add(part(new THREE.ConeGeometry(0.14, 0.9, 8), GOLD, { pos: [s * 1.05, 0.35, 0.55], rot: [-1.3, 0, -s * 0.9] }));
    // Nüstern
    head.add(part(new THREE.SphereGeometry(0.1, 8, 6), '#2c3d6e', { outline: 0, pos: [s * 0.36, 0.0, -3.0] }));
  }
  // Mähne aus blauen Zacken
  for (let i = 0; i < 4; i++) {
    head.add(part(new THREE.ConeGeometry(0.32, 1.3, 6), SCALE_BLUE, { pos: [0, 1.0 - i * 0.12, 0.55 + i * 0.45], rot: [-1.15, 0, 0] }));
  }
  // Barteln (wie bei östlichen Drachen), schwingen beim Flug nach hinten
  const whiskers = [];
  for (const s of [-1, 1]) {
    const w = new THREE.Group();
    w.position.set(s * 0.55, -0.15, -2.7);
    const pts = [];
    for (let i = 0; i <= 8; i++) pts.push(new THREE.Vector3(s * i * 0.35, -i * 0.08, i * 0.55));
    w.add(part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.06, 5), GOLD, { outline: 0 }));
    head.add(w);
    whiskers.push(w);
  }
  // Unterkiefer (öffnet sich beim Ruf)
  const jaw = new THREE.Group();
  jaw.position.set(0, -0.55, -0.6);
  jaw.add(part(sphere(), SCALE_WHITE, { pos: [0, -0.12, -1.1], scale: [0.8, 0.3, 1.25] }));
  for (const s of [-1, 1]) jaw.add(part(new THREE.ConeGeometry(0.08, 0.28, 6), '#ffffff', { outline: 0, pos: [s * 0.45, 0.16, -1.7], rot: [Math.PI, 0, 0] }));
  head.add(jaw);
  return { head, jaw, whiskers };
}

function buildSaddle() {
  const g = new THREE.Group();
  g.add(part(new THREE.BoxGeometry(2.6, 0.34, 3.4), LACQUER, { pos: [0, 0.2, 0] }));
  g.add(part(new THREE.BoxGeometry(2.8, 0.12, 3.6), GOLD, { pos: [0, 0.02, 0], outline: 0 }));
  g.add(part(new THREE.BoxGeometry(2.4, 0.7, 0.3), LACQUER, { pos: [0, 0.6, 1.6] }));
  g.add(part(new THREE.BoxGeometry(0.16, 0.5, 2.8), GOLD, { pos: [-1.25, 0.55, 0.1], outline: 0 }));
  g.add(part(new THREE.BoxGeometry(0.16, 0.5, 2.8), GOLD, { pos: [1.25, 0.55, 0.1], outline: 0 }));
  // Zügel nach vorn zum Hals
  for (const s of [-1, 1]) {
    const pts = [new THREE.Vector3(s * 0.5, 0.9, -1.2), new THREE.Vector3(s * 0.6, 0.5, -3.0), new THREE.Vector3(s * 0.9, -0.2, -5.0)];
    g.add(part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, 0.04, 4), '#5a2a1e', { outline: 0 }));
  }
  // Laternen an den Seiten
  const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.0, 1.35, 0.45) });
  for (const s of [-1, 1]) {
    g.add(part(new THREE.CylinderGeometry(0.02, 0.02, 0.7, 4), '#3a2a24', { outline: 0, pos: [s * 1.5, -0.1, 0.8] }));
    g.add(part(new THREE.SphereGeometry(0.26, 12, 10), glow, { outline: LINE, pos: [s * 1.5, -0.55, 0.8], scale: [1, 1.3, 1] }));
  }
  return g;
}

// Stoffbanner hinter dem Sattel (wehen im Flugwind)
function buildBanners() {
  const banners = [];
  const g = new THREE.Group();
  for (const s of [-1, 1]) {
    const pole = part(new THREE.CylinderGeometry(0.05, 0.05, 2.8, 6), GOLD, { outline: 0, pos: [s * 1.1, 1.6, 1.7] });
    g.add(pole);
    const geo = new THREE.PlaneGeometry(2.4, 0.7, 12, 1);
    geo.translate(1.2, 0, 0);
    geo.rotateY(-Math.PI / 2); // Stoff zeigt nach hinten (+Z)
    const flag = new THREE.Mesh(geo, new THREE.MeshToonMaterial({ color: s < 0 ? '#ff7a9c' : '#ffd36b', side: THREE.DoubleSide }));
    flag.position.set(s * 1.1, 2.7, 1.7);
    flag.userData.base = geo.attributes.position.array.slice();
    g.add(flag);
    banners.push(flag);
  }
  return { group: g, banners };
}

export class DragonModel {
  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'dragon';
    const body = new THREE.Group();
    this.body = body;
    this.root.add(body);
    // Rumpf, Bauch und Brust
    body.add(part(sphere(), SCALE_WHITE, { pos: [0, -1.9, 0.4], scale: [2.7, 2.2, 6.4], rim: 0.45 }));
    body.add(part(sphere(), BELLY, { pos: [0, -2.75, 0.2], scale: [2.1, 1.55, 5.6], rim: 0 }));
    body.add(part(sphere(), SCALE_WHITE, { pos: [0, -1.5, -4.0], scale: [2.3, 2.0, 2.6] }));
    // Rückenzacken
    for (let i = 0; i < 6; i++) {
      body.add(part(new THREE.ConeGeometry(0.42 - i * 0.03, 1.4, 6), SCALE_BLUE, { pos: [0, 0.2 - i * 0.05, 2.4 + i * 1.0], rot: [0.5, 0, 0] }));
    }
    // Beine angezogen (Flugpose) mit goldenen Krallen
    for (const [x, z, front] of [[-1.7, -3.6, 1], [1.7, -3.6, 1], [-1.9, 3.4, 0], [1.9, 3.4, 0]]) {
      const leg = new THREE.Group();
      leg.position.set(x, -3.1, z);
      leg.rotation.x = front ? -0.9 : 0.9;
      leg.add(part(sphere(), SCALE_WHITE, { pos: [0, -0.6, 0], scale: [0.6, 1.1, 0.7] }));
      leg.add(part(sphere(), SCALE_BLUE, { pos: [0, -1.5, front ? -0.2 : 0.2], scale: [0.45, 0.4, 0.6] }));
      for (const c of [-0.25, 0, 0.25]) leg.add(part(new THREE.ConeGeometry(0.08, 0.4, 6), GOLD, { outline: 0, pos: [c, -1.7, front ? -0.6 : -0.2], rot: [-1.6, 0, 0] }));
      body.add(leg);
    }
    // Hals als Kette von Segmenten (schwingt leicht), Kopf am Ende
    this.neck = [];
    for (let i = 0; i < NECK_SEGMENTS; i++) {
      const t = i / (NECK_SEGMENTS - 1);
      const r = 1.45 - t * 0.55;
      const seg = part(sphere(), SCALE_WHITE, { scale: [r, r * 0.95, r * 1.25] });
      if (i % 2 === 0) seg.add(part(new THREE.ConeGeometry(0.28, 1.0, 6), SCALE_BLUE, { outline: 0, pos: [0, 0.95, 0.1], rot: [0.55, 0, 0] }));
      body.add(seg);
      this.neck.push({ seg, t });
    }
    const { head, jaw, whiskers } = buildHead();
    this.head = head;
    this.jaw = jaw;
    this.whiskers = whiskers;
    body.add(head);
    // Schwanz: Kette von Segmenten mit Flosse am Ende
    this.tail = [];
    for (let i = 0; i < TAIL_SEGMENTS; i++) {
      const t = i / (TAIL_SEGMENTS - 1);
      const r = 1.5 * (1 - t) + 0.25;
      const seg = part(sphere(), i % 3 === 2 ? SCALE_BLUE : SCALE_WHITE, { scale: [r, r * 0.9, 1.3] });
      body.add(seg);
      this.tail.push({ seg, t });
    }
    const fin = new THREE.Group();
    fin.add(part(new THREE.ConeGeometry(1.0, 2.6, 4), SCALE_BLUE, { pos: [0, 0, 1.1], rot: [Math.PI / 2, 0, 0], scale: [1.4, 1, 0.25] }));
    this.tail[TAIL_SEGMENTS - 1].seg.add(fin);
    // Flügel
    this.wings = [buildWing(-1), buildWing(1)];
    for (const w of this.wings) body.add(w.inner);
    // Sattel und Banner auf dem Rücken
    this.saddle = buildSaddle();
    this.saddle.position.set(0, -0.1, -1.2);
    body.add(this.saddle);
    const { group: bannerGroup, banners } = buildBanners();
    this.banners = banners;
    this.saddle.add(bannerGroup);

    this.phase = 0;
    this.time = 0;
    this.roarT = 0;
    this.lastFlap = 0;
    this.update(0);
  }

  roar() {
    this.roarT = 1.4;
  }

  // Sitzposition (Weltkoordinaten) für die eigene Figur
  seatPosition(out = new THREE.Vector3()) {
    this.saddle.updateWorldMatrix(true, false);
    return out.set(0, SEAT_HEIGHT, -0.4).applyMatrix4(this.saddle.matrixWorld);
  }

  // Liefert true beim Abschlag der Flügel (für das Geräusch)
  update(dt) {
    this.time += dt;
    const prev = Math.sin(this.phase);
    this.phase += dt * (Math.PI * 2) / 1.7;
    const flap = Math.sin(this.phase);
    const t = this.time;
    // Flügelschlag: innen kräftig, außen verzögert nachschwingend
    this.wings.forEach((w, i) => {
      const s = i === 0 ? -1 : 1;
      w.inner.rotation.z = s * (0.18 + flap * 0.55);
      w.inner.rotation.y = s * 0.08 * Math.cos(this.phase);
      w.outer.rotation.z = s * (0.1 + Math.sin(this.phase - 0.7) * 0.42);
    });
    // Körper hebt sich beim Abschlag, leichtes Rollen
    this.body.position.y = -flap * 0.55;
    this.body.rotation.z = Math.sin(t * 0.37) * 0.05;
    this.body.rotation.x = Math.sin(t * 0.5) * 0.03;
    // Hals: Bogen nach vorn oben mit leichtem Pendeln
    for (const { seg, t: k } of this.neck) {
      const sway = Math.sin(t * 1.1 - k * 1.6) * 0.5 * k;
      seg.position.set(sway, -1.6 + k * 3.4 + Math.sin(k * Math.PI) * 0.4, -5.4 - k * 6.2);
    }
    const tip = this.neck[this.neck.length - 1].seg.position;
    this.head.position.set(tip.x * 1.1, tip.y + 0.55, tip.z - 1.6);
    this.head.rotation.set(0.12 + Math.sin(t * 0.8) * 0.05, Math.sin(t * 0.55) * 0.18, Math.sin(t * 1.1) * 0.05);
    // Ruf: Maul öffnen
    if (this.roarT > 0) this.roarT -= dt;
    const open = this.roarT > 0 ? Math.sin(Math.min(1, (1.4 - this.roarT) / 1.4) * Math.PI) * 0.55 : 0.05;
    this.jaw.rotation.x = open;
    this.whiskers.forEach((w, i) => {
      w.rotation.y = Math.sin(t * 2.4 + i) * 0.25;
      w.rotation.x = Math.sin(t * 1.9 + i * 2) * 0.15;
    });
    // Schwanz: Welle nach hinten
    for (const { seg, t: k } of this.tail) {
      const wave = Math.sin(t * 1.7 - k * 4.2) * (0.3 + k * 2.6);
      const lift = Math.sin(t * 1.3 - k * 3.1) * k * 1.2;
      seg.position.set(wave, -1.9 + lift - k * 0.8, 5.6 + k * 15.5);
      seg.rotation.y = Math.cos(t * 1.7 - k * 4.2) * 0.4 * k;
    }
    // Banner flattern
    for (const flag of this.banners) {
      const pos = flag.geometry.attributes.position;
      const base = flag.userData.base;
      for (let i = 0; i < pos.count; i++) {
        const z = base[i * 3 + 2];
        pos.setX(i, base[i * 3] + Math.sin(t * 9 + z * 2.2) * 0.12 * z);
        pos.setY(i, base[i * 3 + 1] + Math.sin(t * 7 + z * 1.6) * 0.05 * z);
      }
      pos.needsUpdate = true;
    }
    return prev > 0 && flap <= 0; // Flügel geht nach unten
  }

  dispose() {
    this.root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
    });
    this.root.removeFromParent();
  }
}
