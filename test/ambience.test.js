// Tests für die belebenden Kartendetails (client/src/scene/ambience.js): reine Darstellung,
// die Welt bleibt unverändert, Mengen bleiben im Rahmen und nichts steckt in Hindernissen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../shared/world.js';
import { WATER_LEVEL } from '../shared/constants.js';
import { riverZ, RIVER } from '../shared/city.js';
import { buildAmbience } from '../client/src/scene/ambience.js';

const MAPS = ['bergtal', 'kirschhof', 'tokio'];
const attr = (group, name) => group.getObjectByName(name)?.geometry.attributes.aA.array;

function inside(world, x, z) {
  return world.colliders.some((c) => (c.t === 'b'
    ? Math.abs(x - c.x) < c.hx && Math.abs(z - c.z) < c.hz
    : Math.hypot(x - c.x, z - c.z) < c.r));
}

test('Details ändern die Welt nicht und sind je Seed gleich', () => {
  for (const map of MAPS) {
    const world = createWorld(4242, map);
    const before = JSON.stringify({ c: world.colliders, d: world.decor, l: world.lootSpots });
    const a = buildAmbience(world, [], 1);
    assert.equal(JSON.stringify({ c: world.colliders, d: world.decor, l: world.lootSpots }), before, map);
    const b = buildAmbience(createWorld(4242, map), [], 1);
    for (const name of ['birds', 'petals', 'butterflies', 'ducks']) {
      assert.deepEqual(attr(a, name), attr(b, name), `${map} ${name}`);
    }
  }
});

test('Alle Karten bekommen Vögel, Blüten, Schmetterlinge und Enten; Mengen bleiben klein', () => {
  for (const map of MAPS) {
    for (const seed of [1, 99, 31337]) {
      const animated = [];
      const g = buildAmbience(createWorld(seed, map), animated, 1);
      for (const name of ['birds', 'petals', 'butterflies']) assert.ok(attr(g, name)?.length > 0, `${map}/${seed}: ${name} fehlt`);
      if (map !== 'kirschhof') assert.ok(attr(g, 'ducks')?.length > 0, `${map}/${seed}: Enten fehlen`);
      if (map === 'tokio') for (const name of ['lights', 'lanterns', 'puffs']) assert.ok(attr(g, name)?.length > 0, `${map}: ${name} fehlt`);
      // jedes animierte Material bekommt uTime
      for (const m of animated) assert.ok(m.uniforms?.uTime, `${map}: Material ohne uTime`);
      // Obergrenze: wenige Zeichenaufrufe und überschaubar viele Instanzen
      assert.ok(g.children.length <= 10, `${map}: ${g.children.length} Meshes`);
      let instances = 0;
      g.traverse((o) => { if (o.geometry?.isInstancedBufferGeometry) instances += o.geometry.instanceCount; });
      assert.ok(instances < 6000, `${map}: ${instances} Instanzen`);
    }
  }
});

test('Niedrige Qualität erzeugt weniger Teilchen', () => {
  const world = createWorld(7, 'bergtal');
  const hi = attr(buildAmbience(world, [], 1), 'petals').length;
  const lo = attr(buildAmbience(world, [], 0.4), 'petals').length;
  assert.ok(lo < hi * 0.6, `${lo} vs ${hi}`);
});

test('Schmetterlinge, Dampf und Enten stecken nicht in Hindernissen', () => {
  for (const map of MAPS) {
    const world = createWorld(2024, map);
    const g = buildAmbience(world, [], 1);
    const fl = attr(g, 'butterflies');
    for (let i = 0; i < fl.length; i += 4) assert.ok(!inside(world, fl[i], fl[i + 2]), `${map}: Schmetterling in Hindernis`);
    const puffs = attr(g, 'puffs');
    if (map === 'tokio') for (let i = 0; i < puffs.length; i += 4) assert.ok(!inside(world, puffs[i], puffs[i + 2]), 'Dampf in Hindernis');
    // Enten schwimmen: der ganze Kreis liegt im Wasser
    const d = attr(g, 'ducks');
    for (let i = 0; d && i < d.length; i += 4) {
      const [x, z, r] = [d[i], d[i + 1], d[i + 2]];
      for (let k = 0; k < 8; k++) {
        const px = x + Math.cos((k / 8) * Math.PI * 2) * r, pz = z + Math.sin((k / 8) * Math.PI * 2) * r;
        if (map === 'tokio') assert.ok(Math.abs(pz - riverZ(px)) < RIVER.half, 'Ente außerhalb des Flusses');
        else assert.ok(world.heightAt(px, pz) < WATER_LEVEL, `${map}: Ente auf dem Trockenen`);
      }
    }
  }
});
