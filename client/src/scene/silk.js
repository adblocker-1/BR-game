import * as T from 'three';
import { toon } from './toon.js';

// Anker und Schnittmaße im lokalen Raum des Oberkörpers, in Metern.
// Schulterumhang, Schärpe und lose Bänder behalten je eine eigene Silhouette.
const cuts = {
  kaito:   [[0.033,0.54,0.112,0.67,0.089,0.18],[-0.037,0.54,0.112,0.52,0.068,-0.26]],
  ren:     [[0.126,0.474,0.091,0.66,0.145,0.25]],
  aiko:    [[-0.155,0.144,0.068,0.39,0.047,-0.48],[-0.119,0.14,0.089,0.29,0.032,-0.2]],
  takeshi: [[0.14,0.051,0.059,0.32,0.074,0.28]],
  hikari:  [[0,0.468,0.111,0.47,0.36,0]],
  yuna:    [[-0.067,0.479,0.16,0.61,0.092,-0.43],[0.06,0.47,0.15,0.36,0.056,0.28]],
};
const rows=14, columns=7;
const crossSection=[-0.5,-0.45,-0.35,0,0.35,0.45,0.5];
const fabric=toon('#ffffff',{side:T.DoubleSide,vertexColors:true,rim:0.11,rimColor:'#ffdfb8'});

export class SilkPanel {
  constructor(def,[x,y,z,length,width,spread]) {
    const cloak=width>0.1;
    this.spread=spread;
    this.step=length/rows;
    this.width=width;
    this.wide=cloak;
    this.phase=x*16;
    this.clock=0;
    this.nodes=[];
    const tris=[], colors=[];
    const dye=new T.Color(cloak?def.colors.top:def.colors.accent);
    const hem=new T.Color(cloak?def.colors.accent:'#ffe2a6');
    const ink=new T.Color('#1c2847');
    for(let i=0;i<=rows;i++) {
      const t=i/rows;
      const pos=new T.Vector3(x+spread*t*length,y-t*length*0.88,z+0.12*t+0.053*Math.sin(Math.PI*t));
      this.nodes.push({pos,prev:pos.clone()});
      for(let j=0;j<columns;j++){
        const edge=j===0||j===columns-1;
        const detail=i===rows-2 || (i===rows-4 && j===3);
        const color=(edge?ink:detail || (cloak && (j===1||j===5))?hem:dye).clone();
        color.multiplyScalar((0.63+0.35*t)*(j%2===0?0.86:1.13));
        colors.push(color.r,color.g,color.b);
        const index=i*columns+j;
        if(i && j) tris.push(index-columns-1,index-1,index,index-columns-1,index,index-columns);
      }
    }
    const geo=new T.BufferGeometry();
    this.vertices=new T.BufferAttribute(new Float32Array(colors.length),3).setUsage(T.DynamicDrawUsage);
    geo.setIndex(tris);
    geo.setAttribute('position',this.vertices);
    geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    geo.boundingSphere=new T.Sphere(this.nodes[0].pos.clone(),length+width);
    this.mesh=new T.Mesh(geo,fabric);
    this.mesh.castShadow=true;
    this.mesh.receiveShadow=true;
    this.write();
  }

  update(dt,speed,turn,side,fall) {
    // Fester Zeitschritt, begrenzte Nachholzeit nach einem Tabwechsel.
    const h=1/90;
    this.clock+=Math.min(dt,0.1);
    while(this.clock>=h){
      this.clock-=h;
      this.phase+=h*3.2;
      for(let i=1;i<=rows;i++){
        const {pos,prev}=this.nodes[i];
        const gust=Math.sin(this.phase-i*0.29);
        const x=pos.x,y=pos.y,z=pos.z;
        pos.x+=(x-prev.x)*0.951 + (this.spread*12+gust*2.7+side*7-turn*11)*h*h;
        pos.y+=(y-prev.y)*0.951 + (-10+fall*6+gust*0.7)*h*h;
        pos.z+=(z-prev.z)*0.951 + (2.8+speed*speed*0.22+fall*8+gust)*h*h;
        prev.set(x,y,z);
      }
      for(let k=0;k<6;k++){
        for(let i=1;i<=rows;i++){
          const a=this.nodes[i-1].pos, b=this.nodes[i].pos;
          const dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z;
          const f=(1-this.step/Math.max(1e-6,Math.hypot(dx,dy,dz)))*(i===1?1:0.5);
          if(i>1){a.x+=dx*f;a.y+=dy*f;a.z+=dz*f;}
          b.x-=dx*f;b.y-=dy*f;b.z-=dz*f;
          // Rücken, Gürtel und Kuriertasche als gerundete Hülle.
          const clearance=0.16+0.042*Math.exp(-((b.y-0.09)**2)/0.008);
          const limit=clearance*Math.sqrt(Math.max(0,1-(b.x/0.227)**2));
          b.z=Math.max(b.z,Math.min(limit,this.nodes[0].pos.z+i*this.step*0.78));
        }
      }
      // Restdehnung unter starkem Fahrtwind vom festen Ende aus entfernen.
      for(let i=1;i<=rows;i++){
        const a=this.nodes[i-1].pos, b=this.nodes[i].pos;
        const d=a.distanceTo(b);
        if(d>this.step) b.lerp(a,1-this.step/d);
      }
    }
    this.write();
  }

  write(){
    for(let i=0;i<=rows;i++){
      const t=i/rows,p=this.nodes[i].pos;
      const twist=t*(0.26*Math.sin(this.phase-4*t)+this.spread);
      for(let j=0;j<columns;j++){
        const u=crossSection[j];
        const width=this.width*(this.wide?0.7+t*0.67:1-0.21*t);
        const v=u*width;
        const fold=width*0.068*Math.sin(13*u+3*t+this.phase);
        this.vertices.setXYZ(i*columns+j,p.x+v*Math.cos(twist),
          p.y+v*twist-0.036*(t**8)*(1-2*Math.abs(u)),
          p.z+v*Math.sin(twist)+fold-0.49*width*u*u);
      }
    }
    this.vertices.needsUpdate=true;
    this.mesh.geometry.computeVertexNormals();
  }
}

export function drape(def,torso) {
  return cuts[def.id].map(cut=>{
    const cloth=new SilkPanel(def,cut);
    torso.add(cloth.mesh);
    return cloth;
  });
}
