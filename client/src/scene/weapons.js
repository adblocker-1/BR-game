// Prozedurale Waffenmodelle (zeigen entlang −Z).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { addOutline } from './toon.js';
import { RARITY_COLORS, weaponStats } from '../../../shared/weapons.js';

const box = (w,h,d) => new RoundedBoxGeometry(w,h,d,1,Math.min(w,h,d)*0.16);
const cyl = (r,h,s=12) => new THREE.CylinderGeometry(r,r,h,s);
const enamel = new THREE.MeshStandardMaterial({vertexColors:true,metalness:0.22,roughness:0.38});
const luminous = new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide});
const gold = '#ffc273', midnight = '#202b45';
// Lauf je Waffe: [Höhe, Mitte der Leuchtringe, Ringradius]
const BARREL = {
  pistol: [0.02,-0.17,0.042], revolver: [0.045,-0.24,0.032], smg: [0.03,-0.36,0.028], shotgun: [0.03,-0.52,0.04],
  autoshotgun: [0.035,-0.45,0.044], rifle: [0.04,-0.6,0.028], lmg: [0.04,-0.66,0.036], dmr: [0.04,-0.66,0.026], sniper: [0.04,-0.85,0.028],
  rocket: [0,-0.52,0.072],
};

function part(parts, geometry, color, x,y,z, rx=0, glow=false) {
  const geo=geometry.index ? geometry.toNonIndexed() : geometry;
  if (geo!==geometry) geometry.dispose();
  geo.rotateX(rx).translate(x,y,z);
  geo.deleteAttribute('uv');
  const pos=geo.attributes.position;
  const colors = new Float32Array(pos.count*3);
  const c=new THREE.Color(color);
  for(let i=0;i<pos.count;i++) c.toArray(colors,3*i);
  geo.setAttribute('color',new THREE.BufferAttribute(colors,3));
  parts[glow ? 1 : 0].push(geo);
}

// Facetten aus blauem Kristall mit einer schmalen Lichtader.
function prism(parts) {
  part(parts,cyl(0.021,0.19),midnight,0,0,0.05,Math.PI/2);
  for (let i=0;i<6;i++) part(parts,cyl(0.023,0.009),gold,0,0,0.129-0.032*i,Math.PI/2);
  part(parts,box(0.115,0.039,0.046),gold,0,0,-0.052);
  const jewel = new THREE.OctahedronGeometry(0.046).scale(0.8,1,1.42);
  part(parts,jewel,'#328ecc',0,0,-0.084);
  const vertices=[], colors=[];
  const profile=[[0,0.031,0.006],[0.12,0.044,0],[0.36,0.034,-0.007],[0.63,0.026,-0.022],[0.73,0.001,-0.048]];
  function point(index,side,edge) {
    const [t,width,curve]=profile[index];
    return [side*(edge?0.001:width*0.52),curve+edge*width,-0.092-t];
  }
  for(const s of [-1,1]) for(const e of [-1,1]) for(let i=0;i<profile.length-1;i++){
    const a=point(i,s,0), b=point(i,s,e), c=point(i+1,s,e), d=point(i+1,s,0);
    for(const v of [a,b,c,a,c,d]) {
      vertices.push(...v);
      const ridge=v===a || v===d;
      colors.push(...(ridge?[0.015,0.41,1.1]:e>0?[0.72,2.1,3.8]:[0.04,1.25,1.75]));
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geo.computeVertexNormals();
  parts[1].push(geo);
}

export function createWeaponMesh(id, rarity = 0) {
  const g = [[],[]];
  const tier = weaponStats(id, rarity).rarity;
  const accent = RARITY_COLORS[tier];
  switch (id) {
    case 'blade':
      prism(g);
      break;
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
    case 'revolver':
      part(g, cyl(0.026, 0.26), '#2c2a36', 0, 0.045, -0.2, Math.PI / 2);
      part(g, cyl(0.05, 0.09, 8), '#3d3b4c', 0, 0.03, -0.04, Math.PI / 2);
      part(g, box(0.06, 0.08, 0.1), '#3d3b4c', 0, 0.035, 0.03);
      part(g, box(0.055, 0.15, 0.07), '#7a4a32', 0, -0.07, 0.07, 0.35);
      part(g, box(0.065, 0.025, 0.18), accent, 0, 0.08, -0.14);
      break;
    case 'autoshotgun':
      part(g, cyl(0.038, 0.55), '#2f3040', 0, 0.035, -0.34, Math.PI / 2);
      part(g, box(0.1, 0.13, 0.36), '#383a4e', 0, 0, -0.02);
      part(g, cyl(0.065, 0.08, 14), '#20212b', 0, -0.12, -0.1, 0);
      part(g, box(0.06, 0.12, 0.07), '#2a2b38', 0, -0.08, 0.13, 0.25);
      part(g, box(0.07, 0.11, 0.2), '#383a4e', 0, -0.01, 0.3);
      part(g, box(0.105, 0.03, 0.32), accent, 0, 0.08, -0.04);
      break;
    case 'lmg':
      part(g, box(0.11, 0.15, 0.6), '#2e3445', 0, 0.02, -0.1);
      part(g, cyl(0.03, 0.45), '#1b1f2a', 0, 0.04, -0.62, Math.PI / 2);
      part(g, cyl(0.05, 0.2, 10), '#3a4152', 0, 0.04, -0.5, Math.PI / 2);
      part(g, box(0.16, 0.14, 0.16), '#4a3b2a', 0.04, -0.09, -0.08);
      part(g, box(0.012, 0.22, 0.012), '#1b1f2a', 0.03, -0.16, -0.72, 0.35);
      part(g, box(0.012, 0.22, 0.012), '#1b1f2a', -0.03, -0.16, -0.72, 0.35);
      part(g, box(0.08, 0.15, 0.25), '#2e3445', 0, -0.02, 0.3);
      part(g, box(0.115, 0.03, 0.5), accent, 0, 0.105, -0.1);
      break;
    case 'dmr':
      part(g, box(0.085, 0.12, 0.58), '#3a3346', 0, 0.02, -0.1);
      part(g, cyl(0.02, 0.5), '#1d1a28', 0, 0.04, -0.62, Math.PI / 2);
      part(g, cyl(0.032, 0.22), '#1d1a28', 0, 0.13, -0.1, Math.PI / 2);
      part(g, box(0.05, 0.15, 0.08), '#1d1a28', 0, -0.11, -0.12, 0.15);
      part(g, box(0.07, 0.14, 0.28), '#6e4a33', 0, -0.03, 0.3, -0.12);
      part(g, box(0.09, 0.03, 0.42), accent, 0, 0.088, -0.12);
      break;
    case 'rocket': {
      // Phönix-Panzerfaust: Rohr über der Schulter, Gefechtskopf vorn, Griffe und Klappvisier.
      // Das Rohr ragt nach hinten über die Schulter hinaus (z > 0).
      part(g, cyl(0.062, 1.05, 14), '#3a4a3c', 0, 0.02, -0.18, Math.PI / 2);
      part(g, cyl(0.07, 0.07, 14), '#262b24', 0, 0.02, 0.33, Math.PI / 2); // hinterer Trichter
      part(g, new THREE.CylinderGeometry(0.085, 0.07, 0.12, 14), '#262b24', 0, 0.02, 0.41, Math.PI / 2);
      part(g, cyl(0.068, 0.05, 14), '#262b24', 0, 0.02, -0.7, Math.PI / 2); // Mündung
      // Gefechtskopf: rote Spitze mit goldenem Ring
      part(g, new THREE.CylinderGeometry(0.095, 0.06, 0.16, 14), '#b8382a', 0, 0.02, -0.8, -Math.PI / 2);
      part(g, new THREE.ConeGeometry(0.095, 0.22, 14), '#d94a2b', 0, 0.02, -0.99, -Math.PI / 2);
      part(g, cyl(0.098, 0.025, 14), gold, 0, 0.02, -0.865, Math.PI / 2);
      // Griffe, Abzug und Schulterpolster
      part(g, box(0.05, 0.15, 0.065), '#2a2b38', 0, -0.1, 0.0, 0.25);
      part(g, box(0.045, 0.13, 0.06), '#2a2b38', 0, -0.09, -0.3, 0.1);
      part(g, box(0.09, 0.05, 0.22), '#6e4a33', 0, -0.045, 0.16);
      // Klappvisier und Seltenheitsstreifen
      part(g, box(0.02, 0.05, 0.02), '#1c1e29', 0, 0.095, -0.38);
      part(g, box(0.05, 0.018, 0.5), accent, 0, 0.082, -0.1);
      break;
    }
    default:
      part(g, box(0.08, 0.1, 0.3), '#555', 0, 0, 0);
  }
  if(id!=='blade') {
    // Lackierte Flanken mit Sternmotiv und leuchtender Seltenheitsfarbe.
    const size = id==='pistol' || id==='revolver' ? 0.65 : 1;
    const glow = new THREE.Color(accent).multiplyScalar(2.2);
    for (const sign of [-1,1]) {
      const x=sign*(id==='rocket' ? 0.066 : 0.047);
      part(g,box(0.013,0.087*size,0.24*size),midnight,x,0.023,-0.063);
      part(g,box(0.014,0.01,0.225*size),gold,x,0.058*size,-0.064);
      part(g,new THREE.BoxGeometry(0.012,0.045*size,0.045*size),gold,x*1.12,0.021,-0.042,Math.PI/4);
      part(g,new THREE.BoxGeometry(0.009,0.026*size,0.026*size),glow,x*1.22,0.021,-0.042,Math.PI/4,true);
      for(let j=0;j<3;j++) part(g,new THREE.BoxGeometry(0.006,0.046*size,0.008),glow,
        x*1.17,0.014,-0.061-(0.045+0.022*j)*size,-0.36,true);
    }
  }
  // Ab Episch: leuchtende Kerben am Lauf; Legendär zusätzlich goldene Zierringe.
  if (id!=='blade' && tier>=2) {
    const glow = new THREE.Color(accent).multiplyScalar(tier===3 ? 2.6 : 2);
    const [y,z,r]=BARREL[id]||[0.04,-0.3,0.03];
    for (let j=0;j<tier;j++) part(g,cyl(r,0.012,10),glow,0,y,z-0.045*j,Math.PI/2,true);
    if (tier===3) {
      // Panzerfaust: Kristall rechts am Rohr (oben läge er im Blickfeld des Visiers)
      const [cx,cy,cz] = id==='rocket' ? [0.085,0.03,0.12] : [0,0.12,-0.02];
      part(g,box(0.03,0.03,0.03),gold,cx,cy,cz);
      part(g,new THREE.OctahedronGeometry(0.03),glow,cx+(id==='rocket'?0.03:0),cy+(id==='rocket'?0:0.035),cz,0,true);
    }
  }
  const group = new THREE.Group();
  group.userData.rarity = tier;
  g.forEach((list,i)=>{
    if (!list.length) return;
    const geometry=mergeGeometries(list);
    list.forEach(geo=>geo.dispose());
    const model=new THREE.Mesh(geometry,i?luminous:enamel);
    if (!i) addOutline(model,0.0021);
    group.add(model);
  });
  return group;
}
