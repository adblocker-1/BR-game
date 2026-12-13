// Prozedurale Waffenmodelle (zeigen entlang −Z).
import * as THREE from 'three';
import { mesh } from './toon.js';
import { RARITY_COLORS, WEAPONS } from '../../../shared/weapons.js';

const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (r, h, s = 10) => new THREE.CylinderGeometry(r, r, h, s);

function part(group, geo, color, x, y, z, rx = 0, outline = 0.005) {
  const m = mesh(geo, color, { outline });
  m.position.set(x, y, z);
  m.rotation.x = rx;
  group.add(m);
  return m;
}

export function createWeaponMesh(id) {
  const g = new THREE.Group();
  const accent = RARITY_COLORS[WEAPONS[id]?.rarity ?? 0];
  switch (id) {
    case 'blade': {
      part(g, cyl(0.025, 0.2), '#3b2f4a', 0, 0, 0.05, Math.PI / 2);
      part(g, box(0.12, 0.03, 0.04), '#ffd166', 0, 0, -0.06);
      const blade = new THREE.Mesh(box(0.03, 0.06, 0.7), new THREE.MeshBasicMaterial({ color: '#8ff7ff' }));
      blade.position.set(0, 0, -0.42);
      g.add(blade);
      const glow = new THREE.Mesh(box(0.06, 0.1, 0.72), new THREE.MeshBasicMaterial({ color: '#46d9ff', transparent: true, opacity: 0.35, depthWrite: false }));
      glow.position.copy(blade.position);
      g.add(glow);
      break;
    }
    case 'pistol':
      part(g, box(0.07, 0.09, 0.26), '#3d3f55', 0, 0.02, -0.08);
      part(g, box(0.06, 0.13, 0.07), '#2a2b38', 0, -0.07, 0.02, 0.25);
      part(g, box(0.075, 0.03, 0.2), accent, 0, 0.075, -0.09);
      break;
    case 'smg':
      part(g, box(0.08, 0.11, 0.38), '#34364a', 0, 0.02, -0.1);
      part(g, cyl(0.022, 0.16), '#20212b', 0, 0.03, -0.36, Math.PI / 2);
      part(g, box(0.05, 0.18, 0.06), '#20212b', 0, -0.1, -0.12);
      part(g, box(0.06, 0.1, 0.06), '#2a2b38', 0, -0.07, 0.05, 0.25);
      part(g, box(0.085, 0.03, 0.3), accent, 0, 0.085, -0.1);
      break;
    case 'shotgun':
      part(g, cyl(0.035, 0.75), '#2f3040', 0, 0.03, -0.38, Math.PI / 2);
      part(g, cyl(0.045, 0.22), '#8a5a3c', 0, -0.02, -0.33, Math.PI / 2);
      part(g, box(0.08, 0.1, 0.3), '#3a3c50', 0, 0, 0.05);
      part(g, box(0.07, 0.14, 0.26), '#8a5a3c', 0, -0.04, 0.28, -0.2);
      part(g, box(0.085, 0.025, 0.2), accent, 0, 0.065, 0.03);
      break;
    case 'rifle':
      part(g, box(0.09, 0.13, 0.55), '#2f3a4f', 0, 0.02, -0.12);
      part(g, cyl(0.022, 0.38), '#1e2230', 0, 0.04, -0.57, Math.PI / 2);
      part(g, box(0.06, 0.2, 0.09), '#1e2230', 0, -0.12, -0.15, 0.2);
      part(g, box(0.07, 0.13, 0.25), '#2f3a4f', 0, -0.01, 0.27);
      part(g, box(0.095, 0.03, 0.45), accent, 0, 0.095, -0.12);
      break;
    case 'sniper':
      part(g, box(0.09, 0.12, 0.6), '#3b3350', 0, 0.02, -0.1);
      part(g, cyl(0.022, 0.7), '#1d1a28', 0, 0.04, -0.75, Math.PI / 2);
      part(g, cyl(0.04, 0.3), '#1d1a28', 0, 0.14, -0.12, Math.PI / 2);
      part(g, box(0.07, 0.14, 0.3), '#3b3350', 0, -0.02, 0.32, -0.15);
      part(g, box(0.095, 0.03, 0.5), accent, 0, 0.09, -0.1);
      break;
    default:
      part(g, box(0.08, 0.1, 0.3), '#555', 0, 0, 0);
  }
  return g;
}
