import * as THREE from 'three';
import { canvasTexture } from './toon.js';

// Grundriss und Mobiliar kommen direkt aus der Serversimulation.
// Nur kleine Zierleisten, Beschriftungen und Wandbilder sind rein optisch.
export function addInterior(b, detail, site, mat) {
  function panel(x,y,z,w,h,d,color,angle=0) {
    detail.add(new THREE.BoxGeometry(w,h,d),mat(site.x+x,y,site.z+z,0,angle),color);
  }
  const school = site.label === 'Schule';
  const archive = site.label === 'Archiv';
  const wood = '#563d36', brass = '#dbad61';
  const paper = '#fff1d2';
  const light = new THREE.MeshBasicMaterial({ color: '#fff3d4' });
  light.userData.transient = true;
  const sign = canvasTexture(768,128,ctx=>{
    ctx.fillStyle=site.color;
    ctx.fillRect(0,0,768,128);
    ctx.strokeStyle='#f4ce90';
    ctx.lineWidth=4;
    ctx.strokeRect(7,7,754,114);
    ctx.textAlign='center';
    ctx.font='bold 60px sans-serif';
    ctx.fillStyle='#fff4d3';
    ctx.fillText(site.name.toUpperCase(),384,85);
  });
  const title = new THREE.MeshBasicMaterial({map:sign});
  title.userData.transient=true;
  title.userData.ownMap=true;
  let board;
  if (school) {
    const map=canvasTexture(1024,320,ctx=>{
      ctx.fillStyle='#153e3d';
      ctx.fillRect(0,0,1024,320);
      ctx.font='italic 52px serif';
      ctx.fillStyle='#fff6d0';
      ctx.fillText('Astronomie',55,78);
      ctx.font='italic 34px serif';
      ctx.fillText('Der Lauf der Planeten',55,147);
      ctx.fillText('T²  ∝  a³',55,232);
      ctx.strokeStyle='#c2dfd1';
      ctx.lineWidth=3;
      for(let i=1;i<=4;i++) {
        ctx.beginPath();
        ctx.ellipse(746,160,52*i,27*i,-0.26,0,Math.PI*2);
        ctx.stroke();
        const t=i*4;
        ctx.beginPath();
        ctx.arc(746+52*i*Math.cos(t),160+27*i*Math.sin(t)-13*i*Math.cos(t),5+i,0,Math.PI*2);
        ctx.fill();
      }
      ctx.fillStyle='#efbe65';
      ctx.beginPath();
      ctx.arc(746,160,19,0,Math.PI*2);
      ctx.fill();
    });
    board=new THREE.MeshBasicMaterial({map});
    board.userData={transient:true,ownMap:true};
  }
  panel(0,0.015,0,32,0.03,22,archive?'#95745b':'#d7b78a');
  for(let i=-10;i<=10;i++) panel(0,0.032,i,32,0.005,0.022,'#987456');
  panel(0,0.04,0,3.2,0.01,22,site.color);
  panel(0,0.05,0,32,0.01,3.2,site.color);
  for (const part of site.parts) {
    const {x,z,hx,hz,h,y0,type}=part;
    const u=x-site.x, v=z-site.z;
    if(type==='desk') {
      panel(u,0.85,v,2*hx,0.14,2*hz,'#a46436');
      panel(u,0.47,v,2*hx-0.18,0.65,0.82,wood);
      for(const sign of [-1,1]) {
        panel(u+sign*1.35,0.41,v,0.12,0.82,1,wood);
        panel(u+sign*0.8,0.95,v,0.48,0.06,0.39,paper,sign*0.18);
      }
    } else if(type==='shelf') {
      panel(u,1.15,v,1,2.3,4.1,wood);
      const side=Math.sign(u);
      for(let j=0;j<4;j++){
        for(let i=0;i<15;i++){
          const height=0.28+0.06*((i+j)%3);
          panel(u-side*0.5,0.22+height/2+j*0.5,v-1.82+i*0.26,0.08,height,0.22,
            [site.color,brass,'#954b3e','#496e61',paper][(i+j)%5]);
        }
      }
    } else {
      b.add(new THREE.BoxGeometry(2*hx,h,2*hz),mat(x,y0+h/2,z),type==='roof'?site.color:paper);
      if(type==='roof') continue;
      panel(u,0.48,v,2*hx+0.04,0.96,2*hz+0.04,site.color);
      panel(u,1,v,2*hx+0.06,0.07,2*hz+0.06,brass);
    }
  }
  for(const s of [-1,1]) {
    const angle=s<0?Math.PI:0;
    panel(0,4.68,11.38*s,33.4,0.25,1.6,wood);
    panel(0,5.08,11.38*s,33.5,0.16,1.7,brass);
    panel(0,4.68,11.51*s,6.6,1.1,1.55,site.color);
    panel(0,4.68,12.30*s,6.5,1.08,0.05,title,angle);
    for(const f of [-1,1]) {
      for(let k=0;k<6;k++){
        panel((2.3+k*2.7)*f,2.36,s*11.2,0.22,4.7,0.22,wood);
        if(k<5){
          panel((3.65+k*2.7)*f,2.6,s*11.23,2.24,2.1,0.08,wood);
          for(const j of [-1,1]) panel((3.65+k*2.7)*f+j*0.52,2.6,s*11.29,0.95,1.86,0.05,'#648c98');
        }
      }
      panel(8*s,4.68,6.6*f,5,0.1,0.6,light);
      panel(8*s,2.32,10.76*f,7,2.25,0.08,wood);
      panel(8*s,2.32,10.7*f,6.8,2.07,0.08,board || site.color,f>0?Math.PI:0);
      if(!school) for(let j=0;j<4;j++) {
        panel(8*s+(j-1.5)*1.6,2.32,10.64*f,1.35,1.55,0.025,[brass,'#bb7254',paper,'#78a79c'][j]);
      }
      panel(8*s,1.15,10.62*f,7.2,0.08,0.32,wood);
      panel(2.2*f,2.25,s*11.41,0.35,4.5,0.48,wood);
      panel(2.2*f,3.8,s*11.69,0.21,0.7,0.08,light);
      panel(8*f,3.94,11.31*s,11.7,0.13,0.27,brass);
      panel(8*f,1.46,11.33*s,11.7,0.15,0.3,wood);
    }
  }
}
