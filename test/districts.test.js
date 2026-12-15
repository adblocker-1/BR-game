import test from 'node:test';
import assert from 'node:assert/strict';
import { DISTRICTS } from '../shared/districts.js';
import { createWorld, stepPlayer, reachableLoot, raycastWorld } from '../shared/world.js';
import { KEY, TICK_DT, ZONE_PHASES, ZONE_MOVE, ARENA_HALF, ZONE_START_RADIUS } from '../shared/constants.js';

test('Der Startring deckt die ganze Karte ab, Phasen werden immer schneller, Schluss nach rund acht Minuten', () => {
  assert.ok(ZONE_START_RADIUS >= Math.SQRT2 * ARENA_HALF);
  const duration = ZONE_PHASES.reduce((n, p) => n+p.wait+p.shrink,0) + ZONE_MOVE.time;
  assert.ok(duration > 440 && duration < 540, `Zonendauer ${duration} s`);
  for (let i = 1; i < ZONE_PHASES.length; i++) {
    assert.ok(ZONE_PHASES[i].wait < ZONE_PHASES[i - 1].wait && ZONE_PHASES[i].shrink < ZONE_PHASES[i - 1].shrink);
  }
});

for (const site of DISTRICTS) {
  test(site.name + ' – Durchgang, Raumzugang, Beute, Dach und Wände', () => {
    for (const seed of [1, 42, 6789]) {
      const w = createWorld(seed);
      const {x,z} = site;
      const at = (u,v) => ({x:x+u,z:z+v,y:0,vy:0,onGround:true,gliding:false});
      const walk = (p, key, ticks) => {
        for(let i=0;i<ticks;i++) stepPlayer(w,p,key,0,TICK_DT);
      };
      const p=at(0,13);
      walk(p,KEY.FWD,130);
      assert.ok(p.z < z-12);
      const q=at(0,0);
      walk(q,KEY.RIGHT,40);
      walk(q,KEY.FWD,43);
      assert.ok(q.z < z-8);
      assert.ok(w.lootSpots.some(it=>it.kind==='district' && Math.hypot(it.x-q.x,it.z-q.z)<1));
      walk(q,KEY.FWD,30);
      assert.ok(q.z > z-11);
      assert.equal(reachableLoot(w,at(8,-10),at(8,-12)),false);
      assert.ok(raycastWorld(w,x+8,1.5,z-9,0,0,-1,6)<2);
      const drop={...at(0,0),gliding:true,y:25,onGround:false};
      walk(drop,0,180);
      assert.ok(drop.onGround && Math.abs(drop.y-5.22)<0.001);
      const jump={...at(15,8),y:2.3};
      walk(jump,KEY.JUMP,12);
      assert.ok(jump.y<=3 && jump.x<x+16);
    }
  });
}
