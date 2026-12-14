// Prozedurale Waffenmodelle (zeigen entlang −Z).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { addOutline } from './toon.js';
import { RARITY_COLORS, WEAPONS } from '../../../shared/weapons.js';

const box = (w,h,d) => new RoundedBoxGeometry(w,h,d,1,Math.min(w,h,d)*0.16);
const cyl = (r,h,s=12) => new THREE.CylinderGeometry(r,r,h,s);
const enamel = new THREE.MeshStandardMaterial({vertexColors:true,metalness:0.22,roughness:0.38});
const luminous = new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide});
const gold = '#ffc273', midnight = '#202b45';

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

export function createWeaponMesh(id) {
  const g = [[],[]];
  const accent = RARITY_COLORS[WEAPONS[id]?.rarity ?? 0];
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
    default:
      part(g, box(0.08, 0.1, 0.3), '#555', 0, 0, 0);
  }
  if(id!=='blade') {
    // Lackierte Flanken mit Sternmotiv und leuchtender Seltenheitsfarbe.
    const size = id==='pistol' ? 0.65 : 1;
    const glow = new THREE.Color(accent).multiplyScalar(2.2);
    for (const sign of [-1,1]) {
      const x=sign*0.047;
      part(g,box(0.013,0.087*size,0.24*size),midnight,x,0.023,-0.063);
      part(g,box(0.014,0.01,0.225*size),gold,x,0.058*size,-0.064);
      part(g,new THREE.BoxGeometry(0.012,0.045*size,0.045*size),gold,x*1.12,0.021,-0.042,Math.PI/4);
      part(g,new THREE.BoxGeometry(0.009,0.026*size,0.026*size),glow,x*1.22,0.021,-0.042,Math.PI/4,true);
      for(let j=0;j<3;j++) part(g,new THREE.BoxGeometry(0.006,0.046*size,0.008),glow,
        x*1.17,0.014,-0.061-(0.045+0.022*j)*size,-0.36,true);
    }
  }
  const group = new THREE.Group();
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
