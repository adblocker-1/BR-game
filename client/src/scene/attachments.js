// Rucksack und Waffenaufsätze im Bild (1.46.0): Modelle für die Beute, Aufsätze an der Waffe (Figur, Ich-Sicht,
// Beute) und der Rucksack auf dem Rücken der Figuren.
// Aufsätze liegen im Waffenraum (Waffe zeigt entlang −Z, y nach oben). Visiere stehen auf der Schiene (railOf in
// weapons.js), ihr Mittelpunkt (Visierlinie) liegt SIGHT_HEIGHT über der Schiene.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mesh } from './toon.js';
import { TIER_COLORS } from '../../../shared/gear.js';
import { ATTACHMENTS } from '../../../shared/attachments.js';

// Höhe der Visierlinie über der Schienen-Oberkante (m) je Visier
export const SIGHT_HEIGHT = { reddot: 0.03, holo: 0.032, scope4: 0.042 };

const BODY = '#23262f';
const EDGE = '#3a3f4c';
const glow = (color) => {
  const m = new THREE.MeshBasicMaterial({ color });
  m.userData.shared = true;
  return m;
};
const RED = glow('#ff4a3a');
const CYAN = glow('#62f0ff');
const LENS = new THREE.MeshBasicMaterial({ color: '#9fd8ff', transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide });
LENS.userData.shared = true;
const LENS_DARK = new THREE.MeshBasicMaterial({ color: '#1b3550', transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide });
LENS_DARK.userData.shared = true;

function part(geo, color, x = 0, y = 0, z = 0, opts = {}) {
  const m = mesh(geo, color, { outline: opts.outline ?? 0.0012 });
  m.position.set(x, y, z);
  return m;
}

// Rohr entlang der Laufachse (z), Mitte bei (x, y, z)
function tube(r0, r1, len, color, x, y, z, seg = 16, opts = {}) {
  const g = new THREE.CylinderGeometry(r0, r1, len, seg, 1, !!opts.open);
  g.rotateX(Math.PI / 2);
  return part(g, color, x, y, z, opts);
}

function disc(r, mat, y, z) {
  const d = new THREE.Mesh(new THREE.CircleGeometry(r, 18), mat);
  d.position.set(0, y, z);
  return d;
}

// Rotpunktvisier: kleiner Fuß, rundes Rohr mit Glas, roter Leuchtpunkt
function redDot() {
  const g = new THREE.Group();
  const h = SIGHT_HEIGHT.reddot;
  g.add(part(new THREE.BoxGeometry(0.026, 0.012, 0.042), BODY, 0, 0.006, 0));
  g.add(tube(0.017, 0.017, 0.036, BODY, 0, h, 0, 18, { open: true }));
  g.add(part(new THREE.BoxGeometry(0.008, 0.008, 0.012), EDGE, 0.017, h, 0.004)); // Drehknopf Helligkeit
  g.add(disc(0.0155, LENS, h, -0.017));
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0022, 8, 6), RED);
  dot.position.set(0, h, -0.016);
  g.add(dot);
  g.userData.reticle = dot;
  return g;
}

// Holo-Visier: rechteckiges Fenster auf breitem Fuß, Leuchtkreis mit Punkt
function holo() {
  const g = new THREE.Group();
  const h = SIGHT_HEIGHT.holo;
  g.add(part(new THREE.BoxGeometry(0.036, 0.014, 0.07), BODY, 0, 0.007, 0.005));
  const w = 0.05, hh = 0.04, t = 0.005, z = -0.02;
  g.add(part(new THREE.BoxGeometry(w, t, 0.02), BODY, 0, h + hh / 2 - t / 2, z)); // oben
  g.add(part(new THREE.BoxGeometry(t, hh, 0.02), BODY, -w / 2 + t / 2, h, z));
  g.add(part(new THREE.BoxGeometry(t, hh, 0.02), BODY, w / 2 - t / 2, h, z));
  g.add(part(new THREE.BoxGeometry(w, 0.006, 0.02), BODY, 0, h - hh / 2 + 0.003, z));
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(w - 2 * t, hh - 2 * t), LENS);
  glass.position.set(0, h, z);
  g.add(glass);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0075, 0.0009, 6, 24), CYAN);
  ring.position.set(0, h, z + 0.001);
  g.add(ring);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0013, 8, 6), CYAN);
  dot.position.set(0, h, z + 0.001);
  g.add(dot);
  g.userData.reticle = ring;
  return g;
}

// 4x-Zielfernrohr: Rohr mit zwei Ringmontagen, Objektiv vorn weiter, dunkles Glas
function scope4() {
  const g = new THREE.Group();
  const h = SIGHT_HEIGHT.scope4;
  for (const z of [-0.045, 0.045]) {
    g.add(part(new THREE.BoxGeometry(0.02, h - 0.012, 0.016), BODY, 0, (h - 0.012) / 2, z));
    g.add(tube(0.0185, 0.0185, 0.016, EDGE, 0, h, z, 16));
  }
  g.add(tube(0.0145, 0.0145, 0.12, BODY, 0, h, 0, 18));
  g.add(tube(0.022, 0.016, 0.045, BODY, 0, h, -0.08, 18)); // Objektiv
  g.add(tube(0.017, 0.0145, 0.035, BODY, 0, h, 0.075, 18)); // Okular
  g.add(part(new THREE.CylinderGeometry(0.006, 0.006, 0.012, 10), EDGE, 0, h + 0.018, 0)); // Turm
  const front = disc(0.019, LENS_DARK, h, -0.103);
  front.rotation.y = Math.PI;
  g.add(front);
  g.add(disc(0.014, LENS_DARK, h, 0.093));
  return g;
}

// Schalldämpfer: Rohr mit Ringen, Mitte auf der Laufachse, Länge len, hinten an der Mündung
export function suppressorMesh(r = 0.019, len = 0.15) {
  const g = new THREE.Group();
  g.add(tube(r, r, len, BODY, 0, 0, -len / 2, 18));
  for (const k of [0.15, 0.5, 0.85]) g.add(tube(r + 0.0015, r + 0.0015, 0.006, EDGE, 0, 0, -len * k, 18, { outline: false }));
  const end = disc(r * 0.35, glow('#090a0d'), 0, -len - 0.0005);
  end.rotation.y = Math.PI;
  g.add(end);
  return g;
}

// Verlängerung unter einem Magazin (Größe des Magazins: w × d, Verlängerung h), oben bündig bei y = 0
function magExtension(w, d, h) {
  const g = new THREE.Group();
  g.add(part(new THREE.BoxGeometry(w * 0.98, h, d * 0.96), '#2b2f38', 0, -h / 2, 0));
  g.add(part(new THREE.BoxGeometry(w * 1.12, 0.008, d * 1.08), '#8cf08c', 0, -h - 0.002, 0, { outline: false }));
  return g;
}

// Aufsatz als eigenes Teil (Beute, Vorschau)
export function createAttachmentMesh(id) {
  if (id === 'reddot') return redDot();
  if (id === 'holo') return holo();
  if (id === 'scope4') return scope4();
  if (id === 'suppressor') return suppressorMesh();
  // Erweitertes Magazin: langes, gebogenes Kastenmagazin
  const g = new THREE.Group();
  const body = part(new THREE.BoxGeometry(0.03, 0.2, 0.065), '#2b2f38');
  body.rotation.x = 0.18;
  g.add(body);
  const plate = part(new THREE.BoxGeometry(0.036, 0.01, 0.075), '#8cf08c', 0, -0.1, -0.018, { outline: false });
  plate.rotation.x = 0.18;
  g.add(plate);
  for (let i = 0; i < 3; i++) {
    const r = part(new THREE.BoxGeometry(0.032, 0.004, 0.06), '#d9a441', 0, 0.105 + i * 0.006, 0.02, { outline: false });
    r.rotation.x = 0.18;
    g.add(r);
  }
  return g;
}

// Beute: Aufsatz groß genug, dass man ihn am Boden erkennt
export function buildAttachLoot(id, holder) {
  const A = ATTACHMENTS[id];
  const m = createAttachmentMesh(id);
  const size = id === 'suppressor' ? 4.4 : id === 'extmag' ? 3.4 : id === 'scope4' ? 4.4 : 8;
  m.scale.setScalar(size);
  if (id === 'suppressor') {
    m.rotation.y = Math.PI / 2;
    m.position.x = -0.075 * size;
  } else if (id !== 'extmag') {
    m.rotation.y = Math.PI / 2;
    m.position.y = -0.03 * size;
  }
  holder.add(m);
  return A ? A.color : '#ffffff';
}

// Aufsätze an ein Waffenmodell hängen. P = Anbaupunkte aus weapons.js (rail, bore, muzzle, mag-Teil),
// list = Aufsatz-IDs. Rückgabe: neue Mündung (z) bei Schalldämpfer, sonst null.
export function mountAttachments(group, P, list) {
  let muzzle = null;
  for (const id of list) {
    const A = ATTACHMENTS[id];
    if (!A) continue;
    if (A.slot === 'sight' && P.rail) {
      const s = createAttachmentMesh(id);
      s.position.set(0, P.rail.y, P.rail.z);
      s.name = 'kumo-sight';
      group.add(s);
    } else if (A.slot === 'muzzle') {
      const short = P.short;
      const len = short ? 0.11 : 0.15;
      const s = suppressorMesh(short ? 0.016 : 0.02, len);
      s.position.set(0, P.bore, P.muzzle + 0.005);
      group.add(s);
      muzzle = P.muzzle + 0.005 - len;
    } else if (A.slot === 'mag') {
      const mag = P.magPart;
      if (mag?.pivot && mag.size) {
        // An das abnehmbare Magazin (geht beim Nachladen mit)
        const ext = magExtension(mag.size.x, mag.size.z, Math.max(0.03, mag.size.y * 0.38));
        ext.position.y = -mag.size.y;
        mag.pivot.add(ext);
      } else if (P.magBox) {
        const [x0, x1, y0, , z0, z1] = P.magBox;
        const ext = magExtension(x1 - x0, z1 - z0, 0.045);
        ext.position.set((x0 + x1) / 2, y0, (z0 + z1) / 2);
        group.add(ext);
      }
    }
  }
  return muzzle;
}

// ---------- Rucksack ----------

// Rucksack in Stufe 1–3 (größer je Stufe), Rücken an z = 0, Tasche nach +z (hinter der Figur)
export function createBackpackMesh(tier) {
  const t = Math.max(1, Math.min(3, tier | 0));
  const g = new THREE.Group();
  const w = 0.26 + t * 0.03, h = 0.3 + t * 0.06, d = 0.12 + t * 0.03;
  const cloth = t >= 3 ? '#4a3b63' : t === 2 ? '#3a5170' : '#5d6b4f';
  const body = mesh(new RoundedBoxGeometry(w, h, d, 3, 0.045), cloth, { outline: 0.003 });
  body.position.set(0, 0, d / 2);
  g.add(body);
  // Deckel und Außentasche
  const lid = mesh(new RoundedBoxGeometry(w * 1.02, 0.08, d * 1.08, 2, 0.03), darkerCloth(cloth), { outline: 0.002 });
  lid.position.set(0, h / 2 - 0.02, d / 2 + 0.004);
  g.add(lid);
  const pocket = mesh(new RoundedBoxGeometry(w * 0.7, h * 0.36, 0.06, 2, 0.02), '#c9b48a', { outline: 0.002 });
  pocket.position.set(0, -h * 0.18, d + 0.022);
  g.add(pocket);
  // Riemen und Stufe als Streifen in der Farbe der Stufe
  for (const s of [-1, 1]) {
    const strap = mesh(new THREE.BoxGeometry(0.035, h * 0.9, 0.02), '#2b2b30', { outline: false });
    strap.position.set(s * w * 0.3, 0, -0.008);
    g.add(strap);
  }
  for (let i = 0; i < t; i++) {
    const st = mesh(new THREE.BoxGeometry(0.04, 0.02, 0.01), TIER_COLORS[t], { outline: false });
    st.position.set((i - (t - 1) / 2) * 0.055, h / 2 - 0.02, d + 0.016);
    g.add(st);
  }
  if (t >= 2) {
    // Schlafrolle oben
    const roll = mesh(new THREE.CylinderGeometry(0.05, 0.05, w * 0.95, 14), '#7d8a6a', { outline: 0.002 });
    roll.rotation.z = Math.PI / 2;
    roll.position.set(0, h / 2 + 0.05, d / 2);
    g.add(roll);
  }
  return g;
}

function darkerCloth(c) {
  return '#' + new THREE.Color(c).multiplyScalar(0.78).getHexString();
}

export function buildBackpackLoot(tier, holder) {
  const b = createBackpackMesh(tier);
  b.scale.setScalar(1.25);
  b.rotation.y = 0.5;
  holder.add(b);
  return TIER_COLORS[tier] || '#ffffff';
}

