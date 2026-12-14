import test from 'node:test';
import assert from 'node:assert/strict';
import { KEY, TICK_DT, WALK_SPEED, SPRINT_SPEED, WATER_LEVEL, ARENA_HALF, PLAYER_RADIUS } from '../shared/constants.js';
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
  for(const id of WEAPON_IDS) {
    const group=createWeaponMesh(id);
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
