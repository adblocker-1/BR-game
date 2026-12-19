// Prozedurale Kulisse und Vegetation. Alle Positionen folgen dem Raum-Seed.
import * as THREE from 'three';
import { mulberry32 } from '../../../shared/rng.js';
import { WATER_LEVEL } from '../../../shared/constants.js';
import { canvasTexture } from './toon.js';
import { realisticSurfaces, surfaceMaterial } from './surfaces.js';
import { plantTrees } from './trees.js';

const TAU = Math.PI * 2;
const up = new THREE.Vector3(0, 1, 0);

// Blattgruppen mit durchbrochener Silhouette statt geschlossener Baumkronen.
function sprayMap() {
  const rand = mulberry32(825);
  return canvasTexture(256, 256, ctx => {
    for (let i = 0; i < 105; i++) {
      const a = i * 2.4, r = Math.sqrt(rand()) * 103;
      const x = 128 + r * Math.cos(a), y = 128 + r * Math.sin(a);
      for (let j = 0; j < 24; j++) {
        const angle = rand() * TAU, dist = rand() * 22;
        const light = 48 + rand() * 30 + y * 0.075;
        ctx.fillStyle = `hsl(62 23% ${light}%)`;
        ctx.beginPath();
        ctx.ellipse(x + Math.sin(angle)*dist, y + Math.cos(angle)*dist, 2 + rand()*5, 1 + rand()*2, -angle, 0, TAU);
        ctx.fill();
      }
    }
  });
}

let leaves;
function foliageMaterial() {
  if (leaves) return leaves;
  leaves = new THREE.MeshLambertMaterial({
    map: sprayMap(), side: THREE.DoubleSide, alphaTest: 0.34,
  });
  const time = { value: 0 };
  leaves.uniforms = { uTime: time };
  leaves.onBeforeCompile = shader => {
    shader.uniforms.uTime = time;
    shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vec3 origin = instanceMatrix[3].xyz;
      transformed.x += 0.034 * uv.y * sin(uTime*2.2 + origin.x*0.52 + origin.z + origin.y);
    `);
    // Gleichmäßiges Streulicht im Inneren der Krone.
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', `
      #include <normal_fragment_begin>
      normal = normalize(normal * 0.42 + mat3(viewMatrix) * vec3(0.,1.,0.));
    `);
  };
  return leaves;
}

// In Sektoren zusammenfassen, damit Three.js entfernte oder abgewandte
// Vegetation im Kamera- und Schattenpass auslassen kann.
function sectors(group,geometry,material,items,shadow) {
  const tiles = new Map();
  for(const entry of items) {
    const m=entry[0].elements;
    const key=Math.floor(m[12]/96)*100+Math.floor(m[14]/96);
    if(!tiles.has(key)) tiles.set(key,[]);
    tiles.get(key).push(entry);
  }
  for(const tile of tiles.values()) {
    const mesh=new THREE.InstancedMesh(geometry,material,tile.length);
    tile.forEach(([matrix,color],i)=>{
      mesh.setMatrixAt(i,matrix);
      if(color) mesh.setColorAt(i,color);
    });
    mesh.receiveShadow = material !== leaves;
    mesh.castShadow = shadow;
    mesh.computeBoundingSphere();
    mesh.userData.range = shadow ? 430 : 95;
    group.add(mesh);
  }
}

// Bäume kommen als Modelle aus trees.js. Die alten, gebauten Bäume bleiben als Ersatz, falls die Modelle
// nicht laden; die Farne am Stammfuß gibt es immer (gleicher Zufall wie früher, daher dieselbe Schleife).
export function plantValley(group, world, animated, low, bark) {
  const rand = mulberry32(world.seed ^ 9577);
  const crowns = [], limbs = [], ferns = [];
  const matrix = new THREE.Object3D();
  function spray(x,y,z,size,color,tilt,list=crowns) {
    matrix.position.set(x,y,z);
    matrix.rotation.set(tilt, rand()*TAU, rand()-0.5, 'YXZ');
    matrix.scale.set(size, size*(0.62+rand()*0.32), 1);
    matrix.updateMatrix();
    list.push([matrix.matrix.clone(),color]);
  }
  function branch(a,b,width) {
    const delta = b.clone().sub(a);
    matrix.position.lerpVectors(a,b,0.5);
    matrix.scale.set(width,delta.length()+0.08,width);
    matrix.quaternion.setFromUnitVectors(up,delta.normalize());
    matrix.updateMatrix();
    limbs.push([matrix.matrix.clone()]);
  }
  for (const tree of world.decor) {
    if (tree.type !== 'tree') continue;
    const {x,z,y0,scale:s,rot} = tree;
    const cherry = tree.kind === 'cherry';
    const pine = !cherry && (rand() < 0.72 || Boolean(world.map?.snowy));
    const tint = new THREE.Color(cherry ? (rand()<0.45 ? '#ffe0da' : '#ff92b0') :
      pine ? '#46836d' : (rand()<0.5 ? '#b1bb62' : '#d87f40'));
    const at = (u,v,w) => new THREE.Vector3(x+u*s,y0+v*s,z+w*s);
    const fork = at(0.18*Math.cos(rot),2.6,0.18*Math.sin(rot));
    branch(at(0,-0.36,0),fork,0.43*s);
    branch(fork, at(0,pine?9:5.8,0),0.23*s);
    const count = pine ? 21 : 11;
    for (let i=0;i<count;i++) {
      const f = i/count, a = rot+i*2.4;
      const reach = (pine?2.1:2.55)*(1-f*0.92)*(0.8+rand()*0.36);
      const h = pine ? 2.7+6.6*f : 3.8+2.6*f+rand()*0.65;
      const end = at(Math.cos(a)*reach,h,Math.sin(a)*reach);
      branch(pine ? at(0,h+0.18,0) : fork,end,(pine?0.065:0.14)*s);
      const spread = pine ? 1.85-f*0.82 : 2.26;
      const n = (pine?3:7) - (low?1:0);
      for (let j=0;j<n;j++) {
        const t = j/n, r = spread*s*0.5;
        const c = tint.clone().multiplyScalar((0.57+f*1.24)*(0.8+rand()*0.76));
        spray(end.x+(rand()-0.5)*r,end.y+(rand()-0.5)*r,end.z+(rand()-0.5)*r,
          spread*s*(0.8+rand()*0.6),c,t*2.5);
      }
    }
    // Niedrige Farne am Stamm.
    for(let i=0;i<8;i++){
      const a = rand()*TAU, r = 0.4+rand()*1.25;
      const u=x+r*Math.cos(a), v=z+r*Math.sin(a);
      spray(u,world.heightAt(u,v)+0.26,v,1.05,new THREE.Color('#718340'),rand(),ferns);
    }
  }
  // Gewölbte Zweige behalten auch in der Seitenansicht Volumen.
  const sprayGeo = new THREE.PlaneGeometry(1,1,2,2);
  const pos = sprayGeo.attributes.position;
  for (let i=0; i<pos.count; i++) {
    pos.setZ(i, 0.38*(pos.getX(i)**2 + pos.getY(i)**2));
  }
  sprayGeo.computeVertexNormals();
  sectors(group,sprayGeo,foliageMaterial(),ferns,true);
  animated.push(foliageMaterial());
  plantTrees(group, world, animated, () => {
    // Ersatz: Rinde gemalt oder (realistische Texturen) echte Baumrinde mit Normal-Map
    let wood;
    if (realisticSurfaces()) wood = surfaceMaterial('bark', { scale: 1.6 });
    else {
      wood = new THREE.MeshLambertMaterial({color:'#ac8075',map:bark});
      wood.userData.transient = true;
    }
    sectors(group,new THREE.CylinderGeometry(0.36,1,1,8),wood,limbs,true);
    sectors(group,sprayGeo,foliageMaterial(),crowns,true);
  });
}

// Wege und weiche Bodenschatten in den Farbkanälen einer gemeinsamen Karte.
export function landscapeMap(world) {
  const N=2048, span=world.half*2+24;
  const map = canvasTexture(N,N,ctx=>{
    ctx.fillStyle='#ff0000';
    ctx.fillRect(0,0,N,N);
    const scale=N/span;
    ctx.translate(N/2,N/2);
    ctx.scale(scale,scale);
    const nodes=[{x:0,z:0}];
    const houses=world.decor.filter(d=>d.type==='house'||d.type==='district');
    // Kurze Zugangswege zu den vier Portalen jedes öffentlichen Gebäudes.
    ctx.strokeStyle='#ffff00';
    ctx.lineWidth=4;
    for(const d of houses) if(d.type==='district'){
      ctx.beginPath();
      ctx.moveTo(d.x-23,d.z);
      ctx.lineTo(d.x+23,d.z);
      ctx.moveTo(d.x,d.z-21);
      ctx.lineTo(d.x,d.z+21);
      ctx.stroke();
    }
    // Kürzeste Verbindung zum bisherigen Netz.
    while(houses.length) {
      let best=Infinity, start, index;
      for(const a of nodes) houses.forEach((b,i)=>{
        const dist=Math.hypot(a.x-b.x,a.z-b.z);
        if(dist<best){best=dist;start=a;index=i;}
      });
      const [end]=houses.splice(index,1);
      nodes.push(end);
      ctx.beginPath();
      ctx.moveTo(start.x,start.z);
      ctx.quadraticCurveTo((start.x+end.x)*0.5+(end.z-start.z)*0.18,
        (start.z+end.z)*0.5-(end.x-start.x)*0.18,end.x,end.z);
      for(const w of [7,5.5,4,3,2]){
        ctx.lineWidth=w;
        ctx.strokeStyle='rgba(255,255,0,0.42)';
        ctx.stroke();
      }
    }
    ctx.globalCompositeOperation='multiply';
    for(const d of world.decor){
      if(!['tree','house','rock','wall','crate','well','shrine','cart','tower'].includes(d.type)) continue;
      ctx.save();
      ctx.translate(d.x,d.z);
      const ext=d.type==='tower'?2.6:(d.hx||d.r||1.1), ezt=d.type==='tower'?2.6:(d.hz||d.r||1.1);
      ctx.scale(ext*1.5+1.6,ezt*1.5+1.6);
      const shade=ctx.createRadialGradient(0,0,0,0,0,1);
      shade.addColorStop(0,'#31ffff');
      shade.addColorStop(1,'#ffffff');
      ctx.fillStyle=shade;
      ctx.fillRect(-1,-1,2,2);
      ctx.restore();
    }
  });
  map.flipY=false;
  map.colorSpace=THREE.NoColorSpace;
  return map;
}

// In der Ferne folgen die Hänge dem quadratischen Spielfeld. Jede Bergkette
// hat echte Tiefe, damit sich die Silhouetten beim Gleitflug gegeneinander bewegen.
export function foothills(group,world) {
  const rand=mulberry32(world.seed ^ 3751);
  const conifers=[];
  const transform=new THREE.Object3D();
  for(let layer=0;layer<2;layer++){
    const segments=384, rows=18;
    const geo=new THREE.PlaneGeometry(1,1,segments,rows);
    const pos=geo.attributes.position;
    const colors=[];
    for(let i=0;i<=segments;i++){
      const a=i/segments*TAU;
      const x=Math.cos(a),z=Math.sin(a);
      // Insel: ferne Küsten weit draußen im Meer (Kreis), sonst direkt am quadratischen Kartenrand
      const start=world.island ? world.half*1.45+150+40*Math.sin(a*3+1) : (world.half+10)/Math.max(Math.abs(x),Math.abs(z));
      const crest=layer? 40+17*Math.sin(a*7)+17*Math.cos(a*11) : 17+8*Math.sin(a*9)+6*Math.cos(a*17);
      for(let j=0;j<=rows;j++){
        const f=j/rows;
        const r=start+layer*88+f*(layer?175:110);
        // Die vordere Kette setzt an der Geländehöhe des Kartenrands an (Hügel im Außenbereich), ohne Stufe
        const base=layer||world.island ? -5 : world.heightAt(x*start,z*start)*(1-f)-0.6-4.4*f;
        const h=base+Math.sin(f*Math.PI)*(crest+2*Math.sin(a*52+f*6)+rand()*2.2);
        pos.setXYZ(j*(segments+1)+i,x*r,h,z*r);
        const tint=new THREE.Color(layer?'#57627c':'#27464d');
        tint.lerp(new THREE.Color('#a7a4aa'),Math.min(0.7,h/165+rand()*0.13));
        if(world.map?.snowy) tint.lerp(new THREE.Color(layer?'#dfe6f0':'#eef3f8'),Math.min(0.92,0.55+h/60)); // verschneite Hänge
        colors.push(tint.r,tint.g,tint.b);
        if(!layer && j>0 && j<10 && rand()<0.65) {
          const s=2+rand()*6;
          transform.position.set(x*r,h+s*0.28,z*r);
          transform.scale.set(s*0.32,s,s*0.32);
          transform.updateMatrix();
          conifers.push(transform.matrix.clone());
        }
      }
    }
    geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    geo.computeVertexNormals();
    const material=new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide});
    material.userData.transient=true;
    group.add(new THREE.Mesh(geo,material));
  }
  const mat=new THREE.MeshLambertMaterial({color:'#1e4142'});
  mat.userData.transient=true;
  const forest=new THREE.InstancedMesh(new THREE.ConeGeometry(1,1,6),mat,conifers.length);
  conifers.forEach((m,i)=>forest.setMatrixAt(i,m));
  group.add(forest);
}

// Blüten und Schilf als gekreuzte, instanzierte Büschel.
let meadow;
export function wildflowers(world,group,land) {
  const rand=mulberry32(world.seed ^ 43912);
  if (!meadow) {
    const rng=mulberry32(398);
    const map=canvasTexture(256,128,ctx=>{
      ctx.lineCap='round';
      for(let i=0;i<78;i++){
        const x=38+rng()*180, bend=(x-128)*0.28;
        const y=18+rng()*84;
        ctx.beginPath();
        ctx.moveTo(x,130);
        ctx.quadraticCurveTo(x, y+18,x+bend,y);
        ctx.lineWidth=1+rng()*2;
        ctx.strokeStyle=rng()<0.5?'#627542':'#b7b865';
        ctx.stroke();
        if (i%2) {
          ctx.fillStyle=rng()<0.65?'#fff5cd':'#ffb156';
          for(let petal=0;petal<5;petal++) {
            ctx.beginPath();
            ctx.ellipse(x+bend+Math.cos(petal*1.257)*3,y+Math.sin(petal*1.257)*3,3,2,petal*1.257,0,TAU);
            ctx.fill();
          }
        }
      }
    });
    meadow=new THREE.MeshLambertMaterial({map,side:THREE.DoubleSide,alphaTest:0.36});
  }
  const N=land.image.width;
  const pixels=land.image.getContext('2d').getImageData(0,0,N,N).data;
  const coord=p=>Math.floor(N*(0.5+p/(world.half*2+24)));
  const transforms=[];
  const temp=new THREE.Object3D();
  for(const d of world.decor) {
    if(d.type!=='flower' && d.type!=='tree' && d.type!=='rock') continue;
    for(let i=0;i<5;i++){
      const a=rand()*TAU,r=(d.r||0)+rand()*3;
      const x=d.x+r*Math.cos(a),z=d.z+r*Math.sin(a),y=world.heightAt(x,z);
      if(Math.hypot(x,z)<13.7 || y<WATER_LEVEL+0.03 || pixels[4*(coord(z)*N+coord(x))+1]>90) continue;
      const h=0.28+rand()*0.43;
      temp.position.set(x,y+h*0.42,z);
      temp.scale.set(2*h,h,1);
      for(const rotation of [a,a+Math.PI/2]){
        temp.rotation.set(0,rotation,0);
        temp.updateMatrix();
        transforms.push([temp.matrix.clone()]);
      }
    }
  }
  sectors(group,new THREE.PlaneGeometry(),meadow,transforms,false);
  riverbank(world,group,rand);
}

// Schilf in kleinen Gruppen und Seerosen auf dem flachen Wasser.
function riverbank(world,group,rand) {
  const reeds=[], pads=[];
  const transform=new THREE.Object3D();
  const add=(list,x,y,z,w,h,color)=>{
    transform.position.set(x,y,z);
    transform.scale.set(w,h,w);
    transform.rotation.set(0,rand()*TAU,0);
    transform.updateMatrix();
    list.push([transform.matrix.clone(),new THREE.Color(color)]);
  };
  for(let i=0;i<26000;i++) {
    const x=(rand()*2-1)*world.half, z=(rand()*2-1)*world.half;
    const level=world.heightAt(x,z)-WATER_LEVEL;
    if(level>0.14 || level< -0.29) continue;
    for(let j=0;j<9;j++){
      const u=x+rand()*2.9, v=z+rand()*2.9, y=world.heightAt(u,v);
      const h=0.28+rand()*0.65;
      if(y<WATER_LEVEL-0.16) {
        add(pads,u,WATER_LEVEL+0.014+rand()*0.009,v,0.08+rand()*0.19,1,rand()<0.5?'#5c954d':'#3c7962');
      } else if(y<WATER_LEVEL+0.25) add(reeds,u,y-0.03,v,h,h,rand()<0.5?'#829943':'#a3b764');
    }
  }
  const geo=new THREE.BufferGeometry(), points=[], colors=[];
  for(let i=0;i<13;i++){
    const a=i*2.4, x=Math.sin(a), z=Math.cos(a), r=rand()*0.29;
    const h=0.48+rand()*0.52;
    points.push(x*r,0,z*r, x*r+z*0.06,0,z*r-x*0.06,x*(r+0.33),h,z*(r+0.33));
    colors.push(0.19,0.27,0.35,0.24,0.34,0.36,1.5,1.2,0.74);
  }
  geo.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geo.computeVertexNormals();
  for(const [g,list,vertexColors] of [[geo,reeds,true],[new THREE.CircleGeometry(1,11,0,5.93).rotateX(-Math.PI/2),pads,false]]){
    const material=new THREE.MeshLambertMaterial({side:THREE.DoubleSide,vertexColors});
    material.userData.transient=true;
    sectors(group,g,material,list,false);
  }
}

// Seidenbanner mit handgezeichnetem Sonnensiegel. Die oberste Kante
// bleibt am Querholz, die freie Unterkante reagiert am stärksten.
export function shrineFlags(group, animated, world) {
  const map=canvasTexture(192,576,ctx=>{
    const dye=ctx.createLinearGradient(0,0,0,576);
    dye.addColorStop(0,'#203153');
    dye.addColorStop(0.65,'#304d75');
    dye.addColorStop(1,'#101d49');
    ctx.fillStyle=dye;
    ctx.fillRect(0,0,192,576);
    ctx.fillStyle=ctx.strokeStyle='#ffcb74';
    ctx.lineWidth=4;
    ctx.strokeRect(9,8,174,552);
    ctx.beginPath();
    ctx.arc(96,164,64,0,TAU);
    ctx.stroke();
    ctx.translate(96,164);
    for(let i=0;i<8;i++){
      ctx.rotate(TAU/8);
      ctx.beginPath();
      ctx.ellipse(0,31,9,23,0,0,TAU);
      ctx.fill();
    }
    ctx.resetTransform();
    for(let j=0;j<4;j++) {
      ctx.beginPath();
      ctx.moveTo(32,292+23*j);
      ctx.lineTo(96,324+23*j);
      ctx.lineTo(160,292+23*j);
      ctx.stroke();
    }
    for(let i=0;i<3;i++)ctx.fillRect(87+i*8,409,3,118);
  });
  const time={value:0};
  const silk=new THREE.MeshLambertMaterial({map,side:THREE.DoubleSide});
  silk.userData={transient:true,ownMap:true};
  silk.uniforms={uTime:time};
  silk.onBeforeCompile=shader=>{
    shader.uniforms.uTime=time;
    shader.vertexShader='uniform float uTime;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      float freeEdge=1.-uv.y;
      float wave=sin(uv.y*5.+uv.x*3.+modelMatrix[3].x+uTime*2.7);
      transformed.z+=freeEdge*(0.17*wave+0.065*sin(uv.x*12.+uTime*3.1));
      transformed.x+=freeEdge*freeEdge*(0.18+0.095*wave);
    `);
  };
  animated.push(silk);
  const geo=new THREE.PlaneGeometry(0.82,2.63,12,22);
  for(const s of [-1,1]) {
    const flag=new THREE.Mesh(geo,silk);
    flag.position.set(s*4.29,world.heightAt(0,0)+3.36,0);
    flag.receiveShadow=true;
    group.add(flag);
  }
}
