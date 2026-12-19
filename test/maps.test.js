// Kartenwahl: Kirschhof (klein, schnell) und Tokio (große Stadt) neben dem Bergtal.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAPS, MAP_IDS, getMap, zoneStartRadius } from '../shared/maps.js';
import { createWorld, stepPlayer, pointInsideCollider, raycastWorld, raycastWorldBrute } from '../shared/world.js';
import { KEY, TICK_DT, WATER_LEVEL } from '../shared/constants.js';
import { RAIL, TV_TOWER, STREET_LINES, riverZ, RIVER } from '../shared/city.js';
import { Room } from '../server/game/Room.js';
import { Zone } from '../server/game/Zone.js';
import { createDragonRoute } from '../shared/dragon.js';
import { mulberry32 } from '../shared/rng.js';
import { sanitizeMap } from '../server/game/validation.js';

const silent = { info() {}, warn() {}, error() {} };
const transport = { toRoom() {}, toSocket() {}, leaveRoom() {} };
const zoneTime = (m) => m.zone.phases.reduce((n, p) => n + p.wait + p.shrink, 0) + m.zone.move.time;

test('Kartenliste: vier Karten, unbekannte Namen fallen auf das Bergtal zurück', () => {
  assert.deepEqual(MAP_IDS, ['bergtal', 'kirschhof', 'tokio', 'schneeinsel']);
  assert.equal(getMap('gibtsnicht').id, 'bergtal');
  assert.equal(sanitizeMap('tokio'), 'tokio');
  assert.equal(sanitizeMap('__proto__'), 'bergtal');
  assert.equal(sanitizeMap(42), 'bergtal');
});

for (const map of Object.values(MAPS)) {
  test(`${map.name}: Welt ist deterministisch, Beute liegt frei und innerhalb der Karte`, () => {
    const a = createWorld(77, map.id);
    const b = createWorld(77, map.id);
    assert.equal(a.half, map.half);
    assert.equal(a.colliders.length, b.colliders.length);
    assert.deepEqual(a.lootSpots, b.lootSpots);
    assert.ok(a.lootSpots.length > map.singlePlayers * 6, `genug Beutepunkte (${a.lootSpots.length})`);
    for (const s of a.lootSpots) {
      assert.ok(Math.abs(s.x) < map.half && Math.abs(s.z) < map.half);
      assert.ok(!pointInsideCollider(a, s.x, s.z, 0.5), 'Beute nicht in Hindernissen');
      assert.ok(s.y > WATER_LEVEL);
    }
  });

  test(`${map.name}: Zone deckt die Karte ab, Phasen werden schneller, Drache überquert die Karte`, () => {
    const z = new Zone(mulberry32(1), map.zone.phases, map.zone.move, map);
    assert.ok(z.r >= zoneStartRadius(map) && z.r >= map.half * Math.SQRT2);
    for (let i = 1; i < map.zone.phases.length; i++) {
      const [p, q] = [map.zone.phases[i - 1], map.zone.phases[i]];
      assert.ok(q.wait < p.wait && q.shrink < p.shrink && q.radius < p.radius);
    }
    for (let t = 0; t < zoneTime(map) + 5; t += 0.5) {
      z.update(0.5);
      assert.ok(Math.abs(z.cx) <= map.half && Math.abs(z.cz) <= map.half);
    }
    assert.equal(z.stage, 'final');
    const route = createDragonRoute(mulberry32(3), map.half, map.dragon.offset);
    assert.ok(route.open < route.forced && route.forced < route.end);
  });
}

test('Kirschhof ist auf schnelle Runden getrimmt', () => {
  const k = MAPS.kirschhof, b = MAPS.bergtal;
  assert.ok(k.half * 2 < 400 && k.singlePlayers <= 32);
  assert.ok(zoneTime(k) < 200, `Zone schließt nach ${zoneTime(k)} s`);
  assert.ok(zoneTime(k) < zoneTime(b) / 2);
  const room = new Room({ id: 'k', mode: 'single', maxPlayers: k.singlePlayers, lobbyWait: 0, seed: 9, map: 'kirschhof', transport, log: silent });
  room.addHuman('s1', 'Probe', 'ren');
  room.startMatch();
  for (const p of room.players.values()) assert.equal(p.slots[1]?.w, 'pistol', 'alle starten mit Pistole');
  assert.equal(room.world.mapId, 'kirschhof');
});

test('Tokio: große Stadt mit Hochhäusern, Fluss, Brücken und Wahrzeichen', () => {
  const w = createWorld(5, 'tokio');
  assert.ok(w.half * 2 >= 1000);
  const buildings = w.decor.filter((d) => d.type === 'building');
  assert.ok(buildings.length > 250, `${buildings.length} Hochhäuser`);
  assert.ok(buildings.some((d) => d.h > 40), 'es gibt hohe Türme');
  for (const label of ['Big Crossing', 'TV Tower', 'Shrine Park', 'Elevated Rail']) {
    assert.ok(w.hotspots.some((h) => h.label === label), label);
  }
  // Keine Gebäude im Fluss, Wasser ist knietief
  for (const d of buildings) assert.ok(Math.abs(d.z - riverZ(d.x)) > RIVER.half + d.hz);
  assert.ok(w.heightAt(0, riverZ(0)) < WATER_LEVEL && w.heightAt(0, riverZ(0)) > WATER_LEVEL - 0.6);
  assert.equal(w.heightAt(0, 0), 0);
});

test('Tokio: Brücken tragen über den Fluss, Hochbahn erkletterbar, Fernsehturm zu hoch zum Klettern', () => {
  const w = createWorld(5, 'tokio');
  for (const lx of STREET_LINES.filter((l) => l !== RAIL.x)) {
    const zc = riverZ(lx);
    const p = { x: lx, y: 0, z: zc - 25, vy: 0, onGround: true, gliding: false };
    let low = 0;
    for (let i = 0; i < 300; i++) {
      stepPlayer(w, p, KEY.FWD, Math.PI, TICK_DT);
      low = Math.min(low, p.y);
    }
    assert.ok(p.z > zc + 20 && low > -0.05, `Brücke bei x=${lx}`);
  }
  const climb = (start, yaw, ok) => {
    const p = { ...start, vy: 0, onGround: true, gliding: false };
    for (let i = 0; i < 600; i++) {
      stepPlayer(w, p, KEY.FWD | KEY.JUMP, yaw, TICK_DT);
      if (p.onGround && ok(p)) return true;
    }
    return false;
  };
  const pillar = w.colliders.find((c) => c.type === 'pillar' && c.x > RAIL.x);
  assert.ok(climb({ x: pillar.x + 1.2, y: 0, z: pillar.z }, Math.PI / 2, (p) => Math.abs(p.y - RAIL.top) < 0.05 && Math.abs(p.x - RAIL.x) < RAIL.half), 'Hochbahn');
  const T = TV_TOWER, o = T.legs + 1;
  // Plattform in 24 m: über der Klettergrenze (CLIMB_MAX_HEIGHT), man rutscht wieder herunter
  assert.ok(!climb({ x: T.x + o, y: 0, z: T.z + o }, Math.PI / 4, (p) => p.y > T.deck && Math.abs(p.x - T.x) < 8 && Math.abs(p.z - T.z) < 8), 'Fernsehturm');
});

test('Tokio: Strahltest mit Raster liefert dasselbe wie ohne Raster', () => {
  const w = createWorld(11, 'tokio');
  const r = mulberry32(4);
  for (let i = 0; i < 400; i++) {
    const ox = (r() * 2 - 1) * 480, oz = (r() * 2 - 1) * 480, oy = r() * 40;
    const a = r() * Math.PI * 2, e = r() - 0.5;
    const d = [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)];
    assert.equal(raycastWorld(w, ox, oy, oz, ...d, 220), raycastWorldBrute(w, ox, oy, oz, ...d, 220));
  }
});

for (const id of ['kirschhof', 'tokio']) {
  test(`${MAPS[id].name}: komplette KI-Partie endet mit einem Sieger`, () => {
    const map = MAPS[id];
    const room = new Room({ id, mode: 'single', maxPlayers: Math.min(16, map.singlePlayers), lobbyWait: 0, seed: 3, map: id, transport, log: silent });
    room.addHuman('s1', 'Probe', 'ren');
    room.startMatch();
    const limit = (zoneTime(map) + 60) / TICK_DT;
    for (let i = 0; i < limit && room.state !== 'ended'; i++) room.tick(TICK_DT);
    assert.equal(room.state, 'ended');
    assert.ok(room.time < zoneTime(map) + 30);
  });
}
