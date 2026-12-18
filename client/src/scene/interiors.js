import * as THREE from 'three';
import { canvasTexture } from './toon.js';

// Grundriss und Mobiliar kommen direkt aus der Serversimulation.
// Nur kleine Zierleisten, Beschriftungen und Wandbilder sind rein optisch.
export function addInterior(b, detail, site, mat) {
  function panel(x,y,z,w,h,d,color,angle=0) {
    const geometry=new THREE.BoxGeometry(w,h,d);
    if(color===glass) {
      // Die Spiegelung läuft zusammenhängend über die ganze Häuserfront.
      const uv=geometry.attributes.uv;
      for(let i=0;i<uv.count;i++) uv.setX(i,0.5+(x+(uv.getX(i)-0.5)*w)*Math.sign(z)/32);
    }
    detail.add(geometry,mat(site.x+x,y,site.z+z,0,angle),color);
  }
  const school = (site.style || (site.label === 'School' ? 'school' : '')) === 'school';
  const archive = (site.style || (site.label === 'Archive' ? 'archive' : '')) === 'archive';
  const wood = '#563d36', brass = '#dbad61';
  const paper = '#fff1d2';
  const light = new THREE.MeshBasicMaterial({ color: '#fff3d4' });
  light.userData.transient = true;
  // Blickdichte Fenster. Ein gezeichneter Himmelsverlauf, reflektierte
  // Bergsilhouetten und die Querstrebe geben jeder Scheibe Tiefe.
  const glass = new THREE.MeshBasicMaterial({map:canvasTexture(1536,320,ctx=>{
    ctx.scale(9.6,1);
    const tint=ctx.createLinearGradient(0,0,40,320);
    tint.addColorStop(0,'#1b3853');
    tint.addColorStop(0.6,'#82adb9');
    tint.addColorStop(0.76,'#e1c49d');
    tint.addColorStop(1,'#476076');
    ctx.fillStyle=tint;
    ctx.fillRect(0,0,160,320);
    ctx.fillStyle='#213950aa';
    ctx.beginPath();
    ctx.moveTo(0,320);
    for(let i=0;i<=160;i+=2) ctx.lineTo(i,231+Math.cos(i*0.04)*8+6*Math.sin(i*1.52));
    ctx.lineTo(160,320);
    ctx.fill();
    ctx.fillStyle='#d5ecff30';
    ctx.transform(1,0,-0.042,1,7,0);
    for(const x of [6,17,55,85,91,116,142,163]) {
      ctx.fillRect(x,0,2.4,320);
      ctx.fillRect(x+3.1,0,0.5,320);
    }
    ctx.resetTransform();
    ctx.fillStyle='#2d313a';
    ctx.fillRect(0,78,1536,11);
  })});
  glass.userData={ownMap:true,transient:true};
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
      ctx.fillText('Astronomy',55,78);
      ctx.font='italic 34px serif';
      ctx.fillText('The orbits of the planets',55,147);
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
    // Seitenflügel und die schmalen Eingänge des Kreuzgangs.
    panel(16.23*s,4.76,0,1.26,0.22,23.36,wood);
    panel(16.25*s,4.94,0,1.33,0.14,23.4,brass);
    for(const f of [-1,1]) {
      panel(16.24*s,2.32,2.27*f,0.38,4.64,0.44,site.color);
      panel(16.46*s,3.8,2.27*f,0.12,0.72,0.2,light);
      for(let j=0;j<3;j++){
        const z=(3.72+2.86*j)*f;
        panel(16.23*s,2.66,z,0.11,2.11,2.42,wood);
        for(const half of [-1,1]) {
          const pane=new THREE.BoxGeometry(1.02,1.83,0.05);
          const uv=pane.attributes.uv;
          for(let i=0;i<uv.count;i++) uv.setX(i,0.5+(z+half*0.56+uv.getX(i)-0.5)*s/23);
          detail.add(pane,mat(site.x+16.32*s,2.66,site.z+z+half*0.56,0,s*Math.PI/2),glass);
        }
        panel(16.25*s,1.39,z,0.33,0.12,2.86,wood);
        panel(16.25*s,3.94,z,0.33,0.08,2.86,brass);
      }
    }
    // Tiefe Portale mit gestaffelten Gesimsen und goldenen Konsolen.
    for(const f of [-1,1]){
      const x=2.48*f;
      panel(x,2.38,11.45*s,0.74,4.76,0.53,site.color);
      for(const y of [0.23,0.52,3.98,4.24]) panel(x,y,s*11.46,0.79,0.1,0.59,brass);
      panel(x,2.3,11.74*s,0.135,2.91,0.045,brass);
      for(let k=0;k<8;k++) panel((3.45+k*1.69)*f,4.45,11.61*s,0.18,0.36,0.91,wood);
      panel(9.55*f,0.36,11.33*s,13.3,0.72,0.21,wood);
      for(let k=0;k<4;k++) panel(9.55*f,0.12+k*0.162,11.46*s,13.26,0.132,0.06,site.color);
    }
    panel(0,4.13,11.85*s,6.45,0.135,1.52,wood);
    panel(0,4.18,12.58*s,6.48,0.08,0.089,brass);
    panel(0,5.23,11.86*s,7.19,0.145,1.53,site.color);
    panel(0,5.32,11.86*s,7.23,0.044,1.55,brass);
    panel(0,4.68,11.38*s,33.4,0.25,1.6,wood);
    panel(0,5.08,11.38*s,33.5,0.16,1.7,brass);
    panel(0,4.68,11.51*s,6.6,1.1,1.55,site.color);
    panel(0,4.68,12.30*s,6.5,1.08,0.05,title,angle);
    for(const f of [-1,1]) {
      for(let k=0;k<6;k++){
        panel((2.3+k*2.7)*f,2.36,s*11.2,0.22,4.7,0.22,wood);
        if(k<5){
          panel((3.65+k*2.7)*f,2.6,s*11.23,2.24,2.1,0.08,wood);
          for(const j of [-1,1]) panel((3.65+k*2.7)*f+j*0.52,2.6,s*11.29,0.95,1.86,0.05,glass);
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
