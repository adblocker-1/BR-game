// Waffe in der Ich-Sicht (Ich-Perspektive und Zielen): dasselbe Modell wie in der Hand der Figur, gehalten von
// den Händen und Unterarmen der eigenen Figur, dazu ein Visier (Kimme und Korn, Rotpunkt, Leuchtkreis oder
// Klappvisier). Beim Zielen liegt die Visierlinie genau in der Bildmitte, also dort, wo der Schuss hingeht.
// Alles liegt auf der Ebene VIEW_LAYER und wird nach der Welt gezeichnet (eigene Tiefe), damit die Waffe
// nicht in Wänden verschwindet.
import * as THREE from 'three';
import { createWeaponMesh, holdOf, sightMount } from './weapons.js';
import { makeGripHand, makeHand } from './wardrobe.js';
import { forearm } from './characters.js';
import { mesh, toon } from './toon.js';
import { weaponStats } from '../../../shared/weapons.js';

export const VIEW_LAYER = 3;

// Je Waffe: Oberkante der Schiene (y), Lage des Visiers entlang des Laufs (z) und bei Kimme und Korn
// die Positionen von Korn (vorn) und Kimme (hinten). Zielfernrohre: y = Mitte des Rohrs.
const MOUNT = {
  pistol: { y: 0.09, front: -0.18, rear: 0.0 },
  revolver: { y: 0.08, front: -0.3, rear: 0.0 },
  shotgun: { y: 0.0775, front: -0.73, rear: 0.11 },
  smg: { y: 0.095, mid: -0.08 },
  autoshotgun: { y: 0.098, mid: -0.02 },
  rifle: { y: 0.102, mid: -0.1 },
  lmg: { y: 0.12, mid: -0.08 },
  dmr: { y: 0.13 },
  sniper: { y: 0.14 },
  // Panzerfaust: Klappvisier links neben dem Rohr (side), das Auge sitzt dahinter; das Rohr liegt rechts
  // unten im Bild und ragt hinter das Auge (rear = Augenpunkt statt Waffenende)
  rocket: { y: 0.05, mid: -0.32, side: -0.17, rear: 0.2 },
};

const metal = new THREE.MeshStandardMaterial({ color: '#1c1e29', metalness: 0.3, roughness: 0.45 });
const glowDot = new THREE.MeshBasicMaterial({ color: '#ff5a3c' });
const glass = new THREE.MeshBasicMaterial({ color: '#bfe3ff', transparent: true, opacity: 0.12, depthWrite: false });

function block(group, w, h, d, x, y, z, mat = metal) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  group.add(m);
  return m;
}

// Rahmen eines Reflexvisiers: vier Stäbe um ein Glas, darunter ein Fuß auf der Schiene
function frame(group, w, h, t, y, z, rail) {
  block(group, w, t, 0.03, 0, y + h / 2 - t / 2, z);
  block(group, t, h, 0.03, -w / 2 + t / 2, y, z);
  block(group, t, h, 0.03, w / 2 - t / 2, y, z);
  block(group, w, t * 1.4, 0.04, 0, y - h / 2 + t * 0.7, z);
  const foot = Math.max(0.004, y - h / 2 - rail);
  block(group, w * 0.7, foot, 0.05, 0, rail + foot / 2, z);
  block(group, w - 2 * t, h - 2 * t, 0.002, 0, y, z, glass);
}

const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);

// Unterarm am Handgelenk (wrist: Gruppe im Waffenraum, Unterarm läuft dort entlang +y), Ellbogen in Richtung
// toward (Waffenraum): nach hinten unten aus dem Bild
function attachForearm(def, side, wrist, toward) {
  const pivot = new THREE.Group();
  wrist.add(pivot);
  wrist.updateMatrix();
  const dir = toward.clone().normalize().applyQuaternion(_q.copy(wrist.quaternion).invert());
  pivot.quaternion.setFromUnitVectors(UP, dir);
  const elbow = forearm(def, side);
  elbow.position.y = 0.253;
  pivot.add(elbow);
  // Oberarm gerade weiter (Ärmel), damit der Arm nie mitten im Bild endet
  const upper = mesh(new THREE.CylinderGeometry(0.056, 0.05, 0.34, 14), toon(def.colors.top, { rim: 0.28 }), { outline: 0.0032 });
  upper.position.y = 0.253 + 0.15;
  pivot.add(upper);
}

// Hände und Unterarme an die Waffe (Waffenraum = Raum der Gruppe). Griffhand rechts wie an der Figur, Stützhand
// links an Handschutz oder Griff. Nahkampfklinge: Faust um den Griff.
function addHands(group, id, def) {
  const H = holdOf(id);
  const wrist = new THREE.Group(); // Handgelenk der Schusshand
  group.add(wrist);
  if (!H) {
    // Klinge: wie an der Figur (Halterung 4,7 cm unter dem Handgelenk, um −90° um x gedreht)
    wrist.matrix.copy(_m.makeRotationX(-Math.PI / 2).setPosition(0, -0.047, 0)).invert();
    wrist.matrix.decompose(wrist.position, wrist.quaternion, wrist.scale);
    const fist = makeHand(def, wrist, 1);
    fist.position.y = 0;
    attachForearm(def, 1, wrist, new THREE.Vector3(0.25, -0.35, 1));
    return;
  }
  const [gy, gz, a, b, rake] = H.grip;
  const R = makeGripHand(def, wrist, 1, a, b);
  R.hand.position.y = 0;
  R.hand.rotation.x = -rake;
  R.hand.visible = true;
  R.hand.updateMatrix();
  const c = R.center.clone().applyMatrix4(R.hand.matrix);
  // Waffe (x, y, z) liegt im Handgelenksraum bei mount + (x, z, −y); hier umgekehrt das Handgelenk im Waffenraum
  wrist.matrix.copy(_m.makeRotationX(-Math.PI / 2).setPosition(c.x, c.y - gz, c.z + gy)).invert();
  wrist.matrix.decompose(wrist.position, wrist.quaternion, wrist.scale);
  attachForearm(def, 1, wrist, new THREE.Vector3(0.15, -1, 0.45));
  // Stützhand: Handfläche unter dem Handschutz (Achse z) bzw. seitlich am senkrechten Griff (Achse y)
  const f = H.fore;
  const left = new THREE.Group();
  group.add(left);
  const L = makeGripHand(def, left, -1, f.a, f.b);
  L.hand.position.y = 0;
  L.hand.visible = true;
  const Z = f.axis === 'y' ? new THREE.Vector3(0, -1, 0) : new THREE.Vector3(0, 0, 1);
  const X = f.axis === 'y' ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(f.roll || 0, 1, 0).normalize();
  const Y = new THREE.Vector3().crossVectors(Z, X);
  left.quaternion.setFromRotationMatrix(_m.makeBasis(X, Y, Z));
  left.position.fromArray(f.at).sub(L.center.clone().applyQuaternion(left.quaternion));
  const pistol = f.axis === 'y';
  attachForearm(def, -1, left, pistol ? new THREE.Vector3(-0.2, -1, 0.5) : new THREE.Vector3(-0.6, -1, 0.45));
}

// Baut die Waffe samt Visier und (mit def) Händen. Rückgabe: Gruppe, Höhe der Visierlinie und Mündung (lokal)
export function createViewModel(id, rarity, def = null) {
  const W = weaponStats(id, rarity);
  const group = new THREE.Group();
  const gun = createWeaponMesh(id, rarity);
  group.add(gun);
  if (def) addHands(group, id, def);
  const m = sightMount(id) || MOUNT[id] || { y: 0.1, mid: -0.1 };
  const sight = W.aim?.sight || 'iron';
  let line = m.y;
  if (id === 'blade') {
    line = 0;
  } else if (sight === 'iron' && m.line !== undefined) {
    // Echtes Modell mit eigener Kimme und eigenem Korn: nur der Leuchtpunkt auf dem Korn kommt dazu
    line = m.line;
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0035, 8, 6), glowDot);
    dot.position.set(0, line - 0.0025, m.front);
    group.add(dot);
  } else if (sight === 'iron') {
    // Korn vorn (mit Leuchtpunkt), Kimme hinten mit Kerbe; Oberkante beider = Visierlinie
    line = m.y + 0.028;
    block(group, 0.008, 0.06, 0.01, 0, line - 0.03, m.front);
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0045, 8, 6), glowDot);
    dot.position.set(0, line - 0.002, m.front - 0.002);
    group.add(dot);
    for (const s of [-1, 1]) block(group, 0.018, 0.032, 0.014, s * 0.016, line - 0.016, m.rear);
  } else if (sight === 'red') {
    line = m.y + 0.034;
    frame(group, 0.064, 0.05, 0.007, line, m.mid, m.y);
  } else if (sight === 'rocket') {
    // Klappvisier der Panzerfaust: Rahmen links am Rohr; Leuchtpunkt und Entfernungsmarken zeichnet das Overlay
    line = m.y;
    const leaf = new THREE.Group();
    leaf.position.x = m.side;
    group.add(leaf);
    frame(leaf, 0.12, 0.1, 0.006, line, m.mid, line - 0.056);
    block(group, Math.abs(m.side) - 0.05, 0.014, 0.05, (m.side - 0.05) / 2, line - 0.057, m.mid); // Halter am Rohr
  } else if (sight === 'holo') {
    line = m.y + 0.044;
    frame(group, 0.088, 0.066, 0.009, line, m.mid, m.y);
  }
  group.traverse((o) => {
    o.layers.set(VIEW_LAYER);
    if (o.isMesh) {
      o.castShadow = false;
      o.receiveShadow = false;
      o.frustumCulled = false;
    }
  });
  const box = new THREE.Box3().setFromObject(gun);
  return {
    group, line, sight, side: m.side || 0, rear: m.rear ?? box.max.z,
    muzzle: gun.userData.muzzle?.clone() || new THREE.Vector3(0, Math.min(line - 0.04, 0.04), box.min.z),
  };
}
