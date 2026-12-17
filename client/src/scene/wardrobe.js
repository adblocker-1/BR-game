// Uniformteile in Gelenkkoordinaten. Alle festen Details eines Gelenks
// werden zu einem einzigen Mesh mit eingefärbten Eckpunkten gebündelt.
import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toon, darken } from './toon.js';

const ink = '#17203a', slate = '#354566', steel = '#9bacc9', gold = '#edb667', ivory = '#e2e8fc';
const pi = Math.PI;
const sides = [-1, 1];
const vec = p => new T.Vector3(...p);
const cloth = toon('#ffffff', { vertexColors:true, side:T.DoubleSide, rim:0.065, rimColor:'#abcfff' });

// Das Gewebe läuft im lokalen Raum mit jedem Gelenk mit. In der Ferne
// die feinen Fäden ausblenden, damit die Textur beim Laufen ruhig bleibt.
const applyRim = cloth.onBeforeCompile;
cloth.onBeforeCompile = shader => {
  applyRim(shader);
  shader.vertexShader = 'varying vec3 vFabric;\n'+shader.vertexShader.replace('#include <begin_vertex>', `
    #include <begin_vertex>
    vFabric = position;
  `);
  shader.fragmentShader = 'varying vec3 vFabric;\n'+shader.fragmentShader.replace('#include <color_fragment>', `
    #include <color_fragment>
    vec2 weave = vec2(vFabric.x + vFabric.z*0.52, vFabric.y);
    float detail = 1.-smoothstep(0.001,0.005,length(fwidth(weave)));
    float threads = sin(weave.x*670.) * sin(weave.y*630.);
    float fold = sin(weave.x*81. + 2.4*sin(weave.y*24.));
    diffuseColor.rgb *= 1.0 + 0.086*detail*threads + 0.055*fold;
  `);
};
cloth.customProgramCacheKey = () => 'uniform-weave';

class Panels {
  parts = [];

  add(g, dye, at = [0,0,0], rotation = [0,0,0]) {
    const pos = g.attributes.position;
    if (!g.attributes.color) {
      const col = new T.Color(dye);
      const data = new Float32Array(pos.count*3);
      for (let i=0; i<pos.count; i++) col.toArray(data,i*3);
      g.setAttribute('color',new T.BufferAttribute(data,3));
    }
    g.deleteAttribute('uv');
    if (!g.index) g.setIndex(Array.from({length:pos.count},(_,i)=>i));
    g.applyMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler(...rotation)));
    g.translate(...at);
    this.parts.push(g);
  }

  box(at, size, dye, rotation) {
    this.add(new T.BoxGeometry(...size),dye,at,rotation);
  }

  // Rechteckiges Schnittmuster mit frei positionierten Reihen.
  grid(rows, dye) {
    const w=rows[0].length, points=[], indices=[], colors=[];
    const base=new T.Color(dye);
    rows.forEach((row,j)=>row.forEach(([x,y,z,shade=1],i)=>{
      points.push(x,y,z);
      colors.push(base.r*shade,base.g*shade,base.b*shade);
      const k=j*w+i;
      if (i && j) indices.push(k-w-1,k-w,k, k,k-1,k-w-1);
    }));
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(points,3));
    g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    g.setIndex(indices);
    g.computeVertexNormals();
    this.add(g,dye);
  }

  cord(path,r,dye) {
    const curve=new T.CatmullRomCurve3(path.map(vec));
    this.add(new T.TubeGeometry(curve,path.length*3,r,5,false),dye);
  }

  // Jede Reihe definiert Höhe, Breite, Tiefe, Öffnung und Schattierung.
  wrap(profile,dye,start=0,end=2*pi) {
    this.grid(profile.map(([y,w,d,gap=0,shade=1])=>Array.from({length:25},(_,i)=>{
      const a=T.MathUtils.lerp(start+gap,end-gap,i/24);
      const fold=gap>0 && y<0.44 ? Math.sin(a*4+16*y)*Math.sin(pi*i/24) : 0;
      return [Math.sin(a)*w,y+0.02*fold,-Math.cos(a)*d,shade*(0.89+0.14*Math.sin(a*5+y*9)+fold*0.19)];
    })),dye);
  }

  band(y,w,d,h,dye) {
    this.wrap([[y+h/2,w,d],[y-h/2,w,d,0,0.74]],dye);
  }

  finish(joint) {
    const geo=mergeGeometries(this.parts);
    for(const g of this.parts) g.dispose();
    const m=new T.Mesh(geo,cloth);
    m.castShadow=true;
    joint.add(m);
    return m;
  }
}

// Geflügeltes Rautenabzeichen auf der Rückseite.
function crest(p,y,z,scale,accent) {
  for(const s of sides) {
    for(let i=0;i<3;i++) {
      const x=0.018+i*0.004;
      const tip=0.102-i*0.019;
      const v=(u,h)=>[s*u*scale,y+(h-i*0.016)*scale,z-u*u*1.52];
      p.grid([[v(x,0.01),v(tip,0.056-i*0.008)],[v(x,0),v(tip-0.013,0.032-i*0.007)]],i===0?accent:ivory);
    }
  }
  p.box([0,y,z],[0.026*scale,0.026*scale,0.004],accent,[0,0,pi/4]);
}

export function uniform(model) {
  const {id,colors:c,gender,outfit}=model.def;
  const p=new Panels();
  const officer=id==='ren', moon=id==='hikari', flight=id==='aiko';
  const hood=outfit==='hoodie', coat=outfit==='coat';
  const w=gender==='f'?0.151:0.174;
  const waist=gender==='f'?0.116:0.132;
  const shirt=officer || id==='kaito' || id==='yuna' ? ivory : ink;
  const trim=c.accent;
  const hem=flight?0.192:hood?0.088:0.056;

  // Die Weste verjüngt sich an der Taille. Dunkle Falten unter dem Revers.
  p.wrap([[0.55,0.054,0.052,0,0.55],[0.51,0.094,0.07,0,0.7],
    [0.46,w*0.9,0.088],[0.39,w,0.105],[0.31,w*0.95,0.103,0,0.86],
    [0.2,waist,0.083,0,0.76],[0.174,waist+0.006,0.09],[0.158,waist,0.084,0,0.62],
    [0.13,waist+0.006,0.09],[0.068,0.135,0.093,0,0.7],[0,0.132,0.086]],shirt);

  // Offene Jacke mit geschwungenem Saum und kontrastierender Einfassung.
  const jacket=[[0.536,0.083,0.074,0.67,0.74],[0.502,w*0.79,0.096,0.6,1.08],
    [0.457,w+0.014,0.118,0.56,0.95],[0.39,w+0.021,0.132,0.45,1],
    [0.326,w+0.012,0.128,0.37,0.79],[0.277,w+0.008,0.124,0.35,0.96],
    [0.254,w-0.004,0.117,0.34,0.55],[0.232,w+0.002,0.12,0.37,0.84],
    [hem+0.018,waist+0.044,0.114,0.56,0.84],[hem,waist+0.04,0.11,0.59,0.59]];
  if (officer) for (const row of jacket) row[3]+=0.29;
  p.wrap(jacket,c.top);
  p.wrap(jacket.slice(-2).map(([y,x,z,a])=>[y,x+0.002,z+0.002,a]),ink);
  for(const s of sides) {
    const seam=jacket.map(([y,x,z,a])=>[s*x*Math.sin(a),y,-z*Math.cos(a)-0.002]);
    p.cord(seam,0.003,trim);
    // Aufgeschlagener Kragen, Revers und Hemdspitzen
    const lapel=[
      [[0.052,0.56,-0.05],[0.101,0.502,-0.076]],
      [[0.059,0.5,-0.092],[0.128,0.463,-0.103]],
      [[0.053,0.443,-0.122],[0.086,0.446,-0.129]],
      [[0.044,0.415,-0.139],[0.106,0.429,-0.127]],
      [[0.033,0.303,-0.137],[0.043,0.32,-0.138]],
    ].map(row=>row.map(([x,y,z])=>[x*s*(officer?1.26:1),y,z]));
    p.grid(lapel,moon?slate:ink);
    p.cord(lapel.map(r=>r[1]),0.0021,trim);
    if(officer || flight) {
      p.grid([[[0,0.503,-0.09],[s*0.054,0.543,-0.067]],
        [[s*0.036,0.445,-0.127],[s*0.064,0.492,-0.11]]],ivory);
    }
    // Schulterklappe und Niet
    p.box([s*w*0.82,0.493,-0.001],[0.101,0.015,0.069],ink,[0,0,-s*0.32]);
    p.box([s*w*0.68,0.508,-0.004],[0.018,0.009,0.056],trim,[0,0,-s*0.32]);
    p.add(new T.SphereGeometry(0.008,8,6),gold,[s*0.097,0.518,0]);
    // Rückenpasse
    p.cord([[s*w,0.446,0.067],[s*w*0.67,0.403,0.116],[0,0.376,0.135]],0.003,trim);
  }
  // Dreiteilige Flügelspange passend zum Rückenwappen.
  for(let i=0;i<3;i++) {
    p.box([0.113+i*0.004,0.392-i*0.012,-0.116],[0.051-i*0.009,0.006,0.006],i===0?gold:steel,[0,0.41,0.19]);
  }
  p.box([0.097,0.38,-0.13],[0.016,0.016,0.005],trim,[0,0.34,pi/4]);
  if(officer || moon || flight) {
    const tie=officer?'#2451a3':trim;
    p.box([0,0.481,-0.106],[0.035,0.041,0.024],tie,[0,0,0.76]);
    p.grid([[0,0.47,-0.116,0.011],[-0.009,0.39,-0.129,0.017],
      [-0.014,0.32,-0.137,0.021],[-0.03,0.233,-0.146,0.026],[-0.037,0.201,-0.15,0.001]]
      .map(([x,y,z,r])=>[[x-r,y,z],[x,y,z-0.005,1.25],[x+r,y,z,0.64]]),tie);
    p.box([-0.011,0.35,-0.143],[0.043,0.007,0.006],gold,[0,0,0.17]);
  }
  if(!hood) {
    p.wrap([[0.576,0.063,0.06,0.21],[0.526,0.076,0.074,0.04,0.74]],shirt);
  }
  if(hood) {
    p.add(new T.SphereGeometry(1,16,12).scale(0.159,0.111,0.083),darken(c.top,0.25),[0,0.436,0.097]);
    p.wrap([[0.577,0.085,0.078,0.36],[0.542,0.112,0.095,0.29,0.7],[0.479,0.14,0.123,0.39]],c.top);
    for(const s of sides) {
      p.cord([[s*0.045,0.505,-0.115],[s*0.054,0.446,-0.144],[s*0.04,0.369+s*0.029,-0.147]],0.004,ivory);
      p.box([s*0.04,0.369+s*0.029,-0.147],[0.01,0.023,0.01],trim);
    }
  }
  crest(p,hood?0.259:0.326,hood?0.13:0.135,hood?0.71:1,trim);
  // Diagonaler Rückengurt mit Schieber und kleiner Kuriertasche
  p.grid([[0.148,0.481,0.092],[0.103,0.405,0.135],[0.071,0.31,0.146],
    [0.023,0.214,0.136],[-0.075,0.091,0.118],[-0.143,0.04,0.067]]
    .map(([x,y,z])=>[[x-0.018,y,z],[x+0.018,y,z]]),ink);
  p.box([0.048,0.266,0.146],[0.046,0.028,0.009],steel,[0,0,-0.48]);
  p.box([0.048,0.266,0.152],[0.033,0.017,0.005],ink,[0,0,-0.48]);
  p.box([-0.044,0.099,0.122],[0.179,0.098,0.055],ink,[0,0,0.14]);
  p.box([-0.044,0.119,0.153],[0.174,0.051,0.011],slate,[0,0,0.14]);
  p.box([-0.044,0.103,0.161],[0.022,0.027,0.01],trim,[0,0,0.14]);
  // Verschluss und diagonale Abnäher der Weste
  if (officer || id==='kaito') {
    p.grid([[[0.001,0.336,-0.106],[0.006,0.336,-0.106]],
      [[0.001,0.219,-0.094],[0.006,0.219,-0.094]],
      [[0.001,0.061,-0.098],[0.006,0.061,-0.098]]],steel);
    for(let i=0;i<4;i++) p.add(new T.SphereGeometry(0.007,8,6),ink,[0.012,0.105+i*0.058,-0.095-i*0.002]);
    for(const s of sides) {
      p.grid([[[s*0.109,0.203,-0.072],[s*0.084,0.19,-0.089]],
        [[s*0.068,0.094,-0.094],[s*0.045,0.087,-0.099]]],steel);
    }
  }
  if(flight || moon) {
    p.band(0.135,0.143,0.098,0.047,slate);
    p.box([-0.054,0.135,-0.099],[0.047,0.032,0.008],gold,[0,0.2,0]);
    p.box([-0.054,0.135,-0.104],[0.032,0.021,0.006],ink,[0,0.2,0]);
  }
  if(officer) {
    p.cord([[-0.146,0.474,-0.09],[-0.146,0.352,-0.109],[-0.11,0.262,-0.128],
      [-0.067,0.244,-0.123],[-0.057,0.3,-0.121]],0.0028,gold);
    p.box([-0.121,0.39,-0.119],[0.022,0.022,0.007],gold,[0,0.47,pi/4]);
  }
  if(id==='yuna' || id==='takeshi') {
    p.grid([[[0.115,0.51,-0.099],[0.158,0.486,-0.074]],
      [[0.042,0.387,-0.159],[0.085,0.366,-0.155]],
      [[-0.078,0.225,-0.135],[-0.036,0.199,-0.146]],
      [[-0.15,0.091,-0.07],[-0.115,0.077,-0.098]]],slate);
    p.box([0.027,0.324,-0.162],[0.064,0.041,0.01],steel,[0,0,-0.6]);
    p.box([0.027,0.324,-0.17],[0.047,0.026,0.008],ink,[0,0,-0.6]);
  }
  p.band(0.035,0.15,0.105,0.055,ink);
  p.band(0.053,0.152,0.107,0.004,steel);
  p.box([0,0.037,-0.115],[0.077,0.049,0.014],steel);
  p.box([0,0.037,-0.123],[0.06,0.032,0.006],ink);
  p.box([0,0.037,-0.128],[0.017,0.017,0.005],trim,[0,0,pi/4]);
  for(const s of sides) p.box([s*0.072,0.037,-0.101],[0.018,0.063,0.016],slate,[0,-s*0.38,0]);
  for(const drop of [0.085,0.118]) {
    p.cord([[0.061,0.033,-0.116],[0.118,-drop*0.67,-0.118],[0.173,-drop,-0.052],
      [0.182,-drop*0.57,0.033],[0.155,0.049,0.061]],0.003,drop>0.1?trim:steel);
  }
  p.finish(model.torso);

  // Seitlich geschlitzte Schöße. Der kurze vordere Rand lässt das Knie frei.
  if(coat || flight || id==='kaito') {
    const tails=new Panels();
    for(const s of sides) {
      const length=(coat?0.54:0.225)*(s===1?1:moon?0.9:0.5);
      const panel=[0,0.08,0.51,0.91,0.96,1].map(t=>Array.from({length:16},(_,i)=>{
        const u=i/15, a=0.61+u*2.52+t*(0.6-u*0.67);
        const fold=0.012*Math.sin(u*19)*t;
        return [s*Math.sin(a)*(0.158+t*0.12+fold),0.015-length*t*(0.65+0.35*u),
          -Math.cos(a)*(0.117+t*0.132+fold)+t*0.048,0.83+0.22*Math.sin(u*19)];
      }));
      tails.grid(panel,c.top);
      tails.grid(panel.slice(3,5).map(r=>r.map(([x,y,z])=>[x*1.009,y,z*1.009])),trim);
      tails.cord(panel.map(row=>row[0]),0.003,ink);
    }
    model.coatTail=tails.finish(model.torso);
  }
}

export function sleeves(def,shoulder,elbow,side) {
  const {id,colors:c}=def;
  const rolled=id==='aiko'||id==='ren'||id==='takeshi';
  const p=new Panels();
  const fabric=side<0 && id==='hikari'?slate:c.top;
  // Weite, zusammengeschobene Ärmel mit unregelmäßigen Falten am Saum
  const rings=[[0.052,0.001,0.86],[0.043,0.043,1.1],[0.017,0.065,1],
    [-0.017,0.073,0.91],[-0.077,0.071,0.82],[-0.132,0.066,0.72],
    [-0.153,0.06,0.46],[-0.161,0.067,1],[-0.183,0.071,0.87],
    [-0.208,0.057,0.51],[-0.221,0.065,0.98],[-0.244,0.059,0.63],
    [-0.272,0.049,0.5],[-0.304,0.033,0.45],[-0.316,0.002,0.4]];
  p.grid(rings.map(([y,r,shade],k)=>Array.from({length:21},(_,i)=>{
    const a=pi*i/10, f=Math.sin(a*3+0.74*k);
    return [Math.sin(a)*r,y+(k>4 && k<12?0.014*f:0),Math.cos(a)*r,shade*(1+0.11*f)];
  })),fabric);
  p.band(-0.257,0.063,0.063,0.048,ink);
  p.band(-0.245,0.065,0.065,0.007,c.accent);
  if(side===1) {
    // Aufnäher am Oberarm
    const a=side*0.68;
    const patch=(r,y,w,h,dye,angle=0)=>p.box([Math.sin(a)*r,y,-Math.cos(a)*r],[w,h,0.005],dye,[0,-a,angle]);
    patch(0.072,-0.072,0.079,0.088,ink);
    patch(0.075,-0.072,0.069,0.078,gold);
    patch(0.078,-0.072,0.061,0.069,slate);
    patch(0.081,-0.066,0.028,0.028,c.accent,pi/4);
    patch(0.082,-0.091,0.039,0.005,ivory);
  } else {
    p.band(-0.092,0.073,0.073,0.03,ink);
    p.band(-0.093,0.074,0.074,0.008,c.accent);
  }
  p.finish(shoulder);
  const q=new Panels();
  if (rolled) {
    q.add(new T.SphereGeometry(0.052,18,14),ink);
    q.band(-0.027,0.051,0.051,0.038,ink);
    q.band(-0.04,0.052,0.052,0.006,c.accent);
  }
  if (!rolled) {
    q.band(-0.066,0.054,0.055,0.074,darken(fabric,0.14));
    q.band(-0.094,0.056,0.057,0.009,c.accent);
  }
  q.band(-0.211,0.045,0.046,0.083,ink);
  q.band(-0.19,0.046,0.047,0.009,steel);
  q.band(-0.242,0.045,0.047,0.008,c.accent);
  if(side===-1) {
    q.box([0,-0.21,-0.046],[0.055,0.041,0.013],slate);
    q.box([0,-0.21,-0.054],[0.038,0.025,0.006],'#5cd7ff');
  }
  q.finish(elbow);
  return rolled?c.skin:fabric;
}

// Kurzfingerhandschuh in Handgelenkkoordinaten, inklusive gekrümmter
// Fingersegmente. Sämtliche Details teilen sich einen Zeichenaufruf.
export function makeHand(def,elbow,side) {
  const {skin,accent,pants}=def.colors;
  const leather=darken(pants,0.28);
  const p=new Panels();
  const oval=(center,size,dye,rotation)=>p.add(
    new T.SphereGeometry(1,12,8).scale(...size),dye,center,rotation
  );
  p.wrap([[0.016,0.034,0.035],[0,0.036,0.037],[-0.012,0.031,0.034]],leather);
  p.band(0.003,0.037,0.038,0.005,steel);
  oval([0,-0.032,0],[0.026,0.042,0.041],leather);
  oval([side*0.019,-0.032,0],[0.01,0.026,0.032],slate);
  p.box([side*0.029,-0.032,0],[0.002,0.017,0.017],accent,[pi/4,0,0]);
  for(let i=0;i<4;i++){
    const z=(i-1.5)*0.018;
    const drop=[0.06,0.065,0.062,0.054][i];
    const radius=i===3?0.0085:0.0095;
    oval([side*0.012,-drop+0.006,z],[0.012,0.019,radius+0.001],ink);
    oval([side*0.007,-drop-0.012,z],[0.011,0.017,radius],skin,[0,0,-side*0.54]);
    oval([-side*0.008,-drop-0.021,z],[0.016,0.009,radius],skin,[0,0,side*0.31]);
    oval([-side*0.021,-drop-0.012,z],[0.008,0.014,radius*0.91],darken(skin,0.1),[0,0,side*0.48]);
  }
  oval([-side*0.017,-0.033,-0.024],[0.014,0.027,0.016],leather,[0.65,0,0]);
  oval([-side*0.023,-0.053,-0.036],[0.012,0.019,0.012],skin,[-0.21,0,-side*0.24]);
  oval([-side*0.027,-0.067,-0.023],[0.011,0.017,0.012],skin,[-1.05,0,0]);
  const hand=p.finish(elbow);
  hand.position.y=-0.253;
  return hand;
}

// Hand, die einen Griff umschließt (Waffengriff oder Handschutz). Der Griff läuft entlang der lokalen
// z-Achse, sein Querschnitt ist a (quer zur Hand) mal b (entlang des Unterarms) halbe Breite.
// Der Handrücken liegt außen (side·x), die Finger legen sich vorn um den Griff, der Daumen um die
// Rückseite. Rückgabe: Mesh und Mitte des Griffs im Handraum (für die Waffenlage).
// thumb 'side': Daumen liegt seitlich am Handschutz nach vorn statt über die Oberkante zu greifen (Stützhand
// in der Ich-Sicht: sonst ragt die Daumenspitze über Handschutz oder Lauf ins Bild)
export function makeGripHand(def,elbow,side,a,b,thumb='wrap') {
  const {skin,accent,pants}=def.colors;
  const leather=darken(pants,0.28);
  const p=new Panels();
  const cx=0.014-0.011-a, cy=-0.014-b;
  const oval=(center,size,dye,rotation=[0,0,0])=>p.add(
    new T.SphereGeometry(1,12,8).scale(...size),dye,[side*center[0],center[1],center[2]],[rotation[0],side*rotation[1],side*rotation[2]]
  );
  p.wrap([[0.016,0.034,0.035],[0,0.036,0.037],[-0.012,0.031,0.034]],leather);
  p.band(0.003,0.037,0.038,0.005,steel);
  // Handfläche liegt flach an der Außenseite des Griffs
  oval([0.014,cy+0.006,0],[0.012,b+0.018,0.04],leather);
  oval([0.022,cy+0.006,0],[0.007,b*0.7,0.03],slate);
  p.box([side*0.029,cy+0.006,0],[0.002,0.017,0.017],accent,[pi/4,0,0]);
  for(let i=0;i<4;i++){
    const z=(i-1.5)*0.0185;
    const r=i===3?0.0085:0.0095;
    const front=cy-b-r*0.85;
    oval([cx+a+0.004,cy-b+0.004,z],[0.011,0.015,r+0.001],ink);
    oval([cx+a*0.3,front,z],[a*0.62+0.004,r,r],skin);
    oval([cx-a*0.55,front+0.002,z],[a*0.5+0.003,r*0.95,r*0.97],skin,[0,0,side*0.25]);
    oval([cx-a-r*0.75,cy-b+0.011,z],[r*0.88,0.013,r*0.92],darken(skin,0.1),[0,0,-side*0.3]);
  }
  // Daumen: über die Rückseite des Griffs auf die Innenseite
  oval([cx+a*0.6,cy+b+0.008,-0.036],[0.014,0.011,0.013],leather);
  if(thumb==='side') {
    oval([cx+a*0.45,cy+b*0.7+0.006,-0.046],[0.012,0.009,0.013],skin,[0,0,side*0.2]);
    oval([cx+a*0.2,cy+b*0.65+0.004,-0.064],[0.009,0.008,0.014],skin);
  } else {
    oval([cx-a*0.2,cy+b+0.009,-0.038],[0.015,0.009,0.011],skin,[0,0,side*0.2]);
    oval([cx-a-0.006,cy+b*0.45,-0.038],[0.009,0.015,0.011],skin,[0,0,-side*0.25]);
  }
  const hand=p.finish(elbow);
  hand.position.y=-0.253;
  hand.visible=false;
  return {hand,center:new T.Vector3(side*cx,cy,0)};
}

export function cargo(def,hip,knee,side) {
  const p=new Panels();
  const c=def.colors;
  const y=side===1?-0.195:-0.285;
  p.band(y,0.081,0.093,0.034,ink);
  p.band(y+0.012,0.082,0.094,0.004,steel);
  p.box([side*0.035,y,-0.085],[0.036,0.032,0.014],slate,[0,-side*0.38,0]);
  p.box([side*0.035,y,-0.094],[0.022,0.014,0.005],c.accent,[0,-side*0.38,0]);
  if(side===1) {
    p.band(y-0.123,0.075,0.086,0.025,ink);
    p.box([0.074,y-0.056,-0.038],[0.057,0.156,0.101],ink,[0,-0.39,0]);
    p.box([0.087,y-0.061,-0.047],[0.051,0.127,0.089],slate,[0,-0.39,0]);
    p.box([0.098,y-0.012,-0.052],[0.042,0.052,0.101],ink,[0,-0.39,0]);
    p.box([0.118,y-0.025,-0.061],[0.011,0.026,0.025],steel,[0,-0.39,0]);
  }
  p.finish(hip);
  const q=new Panels();
  q.wrap([[-0.197,0.065,0.073],[-0.23,0.059,0.067],[-0.31,0.055,0.061],
    [-0.326,0.056,0.062],[-0.345,0.051,0.054],[-0.394,0.06,0.067]],c.shoes);
  q.band(-0.204,0.068,0.076,0.028,ink);
  q.band(-0.215,0.069,0.077,0.006,c.accent);
  for(let i=0;i<3;i++) q.box([0,-0.252-i*0.024,-0.065],[0.066,0.009,0.006],steel,[0,0,i===1?0.24:-0.24]);
  q.finish(knee);
}

export function headwear(model) {
  const {id,colors:c}=model.def;
  const p=new Panels();
  if(id==='aiko'||id==='takeshi') {
    for(const s of sides) {
      for(const [x,r,h,col] of [[0.149,0.056,0.034,ink],[0.17,0.045,0.013,slate],
        [0.178,0.034,0.007,c.accent],[0.182,0.029,0.008,ink],[0.188,0.014,0.005,steel]]) {
        p.add(new T.CylinderGeometry(r,r,h,18),col,[s*x,-0.014,0.014],[0,0,pi/2]);
      }
      p.cord([[s*0.16,0,0.014],[s*0.149,0.085,0.027],[s*0.091,0.139,0.033],[0,0.16,0.036]],0.011,ink);
      p.cord([[s*0.165,0.048,0.014],[s*0.147,0.11,0.027],[s*0.085,0.15,0.033],[0,0.17,0.036]],0.003,c.accent);
    }
  } else if(id==='hikari') {
    p.add(new T.SphereGeometry(1,28,12).scale(0.182,0.069,0.166),ink,[0.024,0.122,0.023],[0,0,-0.14]);
    p.band(0.112,0.147,0.15,0.02,slate);
    p.box([-0.056,0.128,-0.139],[0.032,0.032,0.009],gold,[0,0.35,pi/4]);
  } else if(id==='ren') {
    for(const s of sides) {
      p.add(new T.OctahedronGeometry(0.013).scale(0.63,2.1,0.63),gold,[s*0.125,-0.089,-0.025]);
      p.cord([[s*0.124,-0.025,-0.024],[s*0.125,-0.07,-0.025]],0.002,steel);
    }
  } else return;
  p.finish(model.head);
}
