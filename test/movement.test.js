import test from 'node:test';
import assert from 'node:assert/strict';
import { KEY, TICK_DT, WALK_SPEED, SPRINT_SPEED, WATER_LEVEL, ARENA_HALF, PLAYER_RADIUS, CROUCH_SPEED, SLIDE_MAX_TIME } from '../shared/constants.js';
import { stepPlayer } from '../shared/world.js';
import { footPose } from '../client/src/scene/stance.js';
import { createWeaponMesh } from '../client/src/scene/weapons.js';
import { WEAPON_IDS } from '../shared/weapons.js';

function flat(height=0) {
  return { heightAt:()=>height,grid:new Map(),_stamp:0,_query:[] };
}
const runner=()=>({ x:0,y:0,z:0,vy:0,onGround:true,gliding:false });
const sprint=KEY.FWD | KEY.SPRINT;
function step(world,player,key,n=1) {
  for(let i=0;i<n;i++) stepPlayer(world,player,key,0,TICK_DT);
}

test('Beschleunigung, Bremsweg und diagonales Tempolimit',()=>{
  const w=flat(), p=runner();
  step(w,p,sprint);
  assert.ok(p.vz<0 && p.vz>-SPRINT_SPEED);
  step(w,p,sprint,10);
  assert.equal(p.vz,-SPRINT_SPEED);
  const z=p.z;
  step(w,p,0);
  assert.ok(p.z<z && p.vz>-SPRINT_SPEED);
  step(w,p,0,6);
  assert.equal(p.vz,0);
  assert.ok(z-p.z<0.7);
  step(w,p,KEY.FWD|KEY.RIGHT,10);
  assert.ok(Math.abs(Math.hypot(p.vx,p.vz)-WALK_SPEED)<1e-6);
});

test('Sprung behält Schwung, Zustandsabgleich reproduziert den Verlauf',()=>{
  const w=flat(), p=runner();
  step(w,p,sprint,12);
  step(w,p,sprint|KEY.JUMP);
  assert.ok(!p.onGround && p.vy>0);
  const replay=structuredClone(p);
  step(w,p,KEY.BACK,4);
  assert.ok(p.vz<0);
  step(w,p,KEY.BACK,30);
  step(w,replay,KEY.BACK,34);
  assert.deepEqual(p,replay);
  assert.ok(p.onGround);
});

test('Wasser bremst. Am Rand bleibt die seitliche Bewegung erhalten',()=>{
  const p=runner();
  p.y=WATER_LEVEL-0.2;
  step(flat(p.y),p,sprint,25);
  assert.ok(-p.vz<SPRINT_SPEED && -p.vz>WALK_SPEED);
  p.x=ARENA_HALF-PLAYER_RADIUS;
  step(flat(p.y),p,KEY.FWD|KEY.RIGHT,12);
  assert.ok(Math.abs(p.vx)<1e-8 && p.vz<0);
  assert.equal(p.x,ARENA_HALF-PLAYER_RADIUS);
});

test('Beinwinkel erreichen den Aufsetzpunkt ohne Überstreckung',()=>{
  for (const forward of [-0.16,0,0.16]) {
    const {hip,knee}=footPose(forward,0.82);
    assert.ok(Math.abs(0.47*Math.sin(hip)+0.415*Math.sin(hip+knee)-forward)<1e-6);
    assert.ok(Math.abs(0.47*Math.cos(hip)+0.415*Math.cos(hip+knee)-0.82)<1e-6);
  }
  for(const down of [0,1.3]) assert.ok(Number.isFinite(footPose(0,down).knee));
});

test('Alle Ausrüstungsmodelle besitzen vollständige Flächen und Farbwerte',()=>{
  for(const id of WEAPON_IDS) for(let r=0;r<4;r++) {
    const group=createWeaponMesh(id,r);
    assert.equal(group.children.length,2);
    for(const mesh of group.children) {
      const {color,normal,position}=mesh.geometry.attributes;
      assert.equal(position.count,normal.count);
      assert.equal(position.count,color.count);
      assert.ok(position.array.every(Number.isFinite));
      mesh.geometry.dispose();
    }
  }
});

test('Ducken: langsamer, niedriger, Aufstehen nur mit Platz über dem Kopf', () => {
  const w = flat(), p = runner();
  step(w, p, KEY.FWD | KEY.CROUCH, 20);
  assert.ok(p.crouching && !p.sliding);
  assert.ok(Math.abs(Math.hypot(p.vx, p.vz) - CROUCH_SPEED) < 1e-6, 'Ducklaufen');
  step(w, p, KEY.FWD | KEY.SPRINT | KEY.CROUCH, 10);
  assert.ok(!p.sprinting && Math.abs(Math.hypot(p.vx, p.vz) - CROUCH_SPEED) < 1e-6, 'kein Sprint geduckt');
  step(w, p, 0, 1);
  assert.equal(p.crouching, false);
  // Niedriges Hindernis über dem Kopf (Unterkante 1,5 m): geduckt bleiben, nicht springen
  const box = { t: 'b', x: 0, z: p.z, hx: 2, hz: 2, h: 0.5, y0: 1.5 };
  const low = { ...flat(), colliders: [box] };
  low.grid = new Map();
  for (let cx = -2; cx <= 2; cx++) for (let cz = -2; cz <= 2; cz++) low.grid.set((Math.floor((box.x + 256) / 16) + cx) * 4096 + Math.floor((box.z + 256) / 16) + cz, [box]);
  const q = { ...runner(), z: p.z };
  step(low, q, KEY.CROUCH, 3);
  assert.ok(q.crouching);
  step(low, q, 0, 3);
  assert.ok(q.crouching, 'kein Platz zum Aufstehen');
  step(low, q, KEY.JUMP, 1);
  assert.ok(q.onGround && q.vy === 0, 'kein Sprung unter dem Hindernis');
});

test('Slide: nur aus dem Sprint, mit Schwung, bremst ab, Abklingzeit, Sprung behält Tempo', () => {
  const w = flat(), p = runner();
  step(w, p, KEY.FWD | KEY.CROUCH, 15); // aus dem Gehen geduckt: kein Slide
  assert.ok(!p.sliding);
  step(w, p, 0, 10);
  step(w, p, sprint, 15);
  const z0 = p.z;
  step(w, p, sprint | KEY.CROUCH, 1);
  assert.ok(p.sliding && p.crouching);
  assert.ok(Math.hypot(p.vx, p.vz) > SPRINT_SPEED + 2, 'Schwung beim Start');
  let n = 1;
  while (p.sliding && n < 200) { step(w, p, sprint | KEY.CROUCH, 1); n++; }
  const slideDist = z0 - p.z;
  assert.ok(n * TICK_DT > 1 && n * TICK_DT <= SLIDE_MAX_TIME + 0.1, `Dauer ${(n * TICK_DT).toFixed(2)} s`);
  assert.ok(slideDist > 10, `Strecke ${slideDist.toFixed(1)} m`);
  assert.ok(p.crouching, 'nach dem Slide geduckt');
  // Abklingzeit: sofort erneut sprinten und ducken startet keinen Slide
  step(w, p, sprint, 3);
  step(w, p, sprint | KEY.CROUCH, 1);
  assert.ok(!p.sliding);
  // Sprung aus dem Slide
  step(w, p, sprint, 30);
  step(w, p, sprint | KEY.CROUCH, 3);
  assert.ok(p.sliding);
  const v = Math.hypot(p.vx, p.vz);
  step(w, p, sprint | KEY.CROUCH | KEY.JUMP, 1);
  assert.ok(!p.sliding && !p.onGround && !p.crouching);
  assert.ok(Math.hypot(p.vx, p.vz) > v - 1, 'Schwung bleibt');
});

test('Slide trägt bergab weiter als bergauf und lässt sich lenken', () => {
  const run = (slope, keys = 0) => {
    const w = { ...flat(), heightAt: (x, z) => 10 - z * slope }; // über dem Wasser
    const p = { ...runner(), y: 10 };
    step(w, p, sprint, 15);
    const z0 = p.z, x0 = p.x;
    let n = 0;
    step(w, p, sprint | KEY.CROUCH, 1);
    while (p.sliding && n < 400) { step(w, p, KEY.CROUCH | keys, 1); n++; }
    return { d: z0 - p.z, side: p.x - x0 };
  };
  // vorwärts = -Z; bergab heißt die Höhe sinkt in -Z-Richtung (slope < 0)
  assert.ok(run(-0.2).d > run(0).d + 1.5 && run(0).d > run(0.2).d + 1.5);
  assert.ok(run(0, KEY.RIGHT).side > 2, 'nach rechts gelenkt');
});
