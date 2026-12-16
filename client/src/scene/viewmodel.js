// Waffe in der Ich-Sicht beim Zielen: dasselbe Modell wie in der Hand der Figur, dazu ein Visier
// (Kimme und Korn, Rotpunkt, Leuchtkreis oder Klappvisier). Die Visierlinie liegt genau in der Bildmitte,
// also dort, wo der Schuss hingeht.
import * as THREE from 'three';
import { createWeaponMesh } from './weapons.js';
import { weaponStats } from '../../../shared/weapons.js';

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

// Baut die Waffe samt Visier. Rückgabe: Gruppe, Höhe der Visierlinie und Mündung (lokal)
export function createViewModel(id, rarity) {
  const W = weaponStats(id, rarity);
  const group = new THREE.Group();
  const gun = createWeaponMesh(id, rarity);
  group.add(gun);
  const m = MOUNT[id] || { y: 0.1, mid: -0.1 };
  const sight = W.aim?.sight || 'iron';
  let line = m.y;
  if (sight === 'iron') {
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
