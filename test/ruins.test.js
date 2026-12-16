// Verwüstetes Tokio: Ruinen und Feuer sind fest aus dem Seed, Feuer macht Schaden, KI läuft hinaus.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TICK_DT } from '../shared/constants.js';
import { createWorld } from '../shared/world.js';
import { FIRE, fireAt } from '../shared/ruins.js';
import { Room } from '../server/game/Room.js';

const silent = { info() {}, warn() {}, error() {} };
const transport = { toRoom() {}, toSocket() {}, leaveRoom() {} };

function bruteFire(world, x, y, z, pad) {
  return world.fires.find((f) => Math.hypot(x - f.x, z - f.z) < f.r + pad && y > f.y - 1.2 && y < f.y + FIRE.height) || null;
}

test('Tokio: gleicher Seed, gleiche Ruinen und Feuer; nur Tokio ist verwüstet', () => {
  const a = createWorld(4242, 'tokio');
  const b = createWorld(4242, 'tokio');
  assert.ok(a.ruins, 'Tokio hat Ruinen');
  assert.ok(a.fires.length > 100, `viele Brandstellen (${a.fires.length})`);
  assert.ok(a.ruins.collapsed.length > 5 && a.ruins.leaning.length > 3);
  assert.deepEqual(a.fires, b.fires);
  assert.equal(a.colliders.length, b.colliders.length);
  for (const id of [undefined, 'kirschhof']) {
    const w = createWorld(4242, id);
    assert.ok(!w.ruins && !(w.fires?.length), `${id || 'bergtal'} ohne Ruinen`);
  }
});

test('fireAt über das Raster liefert dasselbe wie die Suche über alle Feuer', () => {
  const w = createWorld(99, 'tokio');
  let hits = 0;
  for (const f of w.fires) {
    for (const [dx, dz, pad] of [[0, 0, 0], [f.r * 0.9, 0, 0], [0, f.r + 0.5, 0.6], [f.r + 2, 0, 1.2], [3, -3, 0]]) {
      const x = f.x + dx, z = f.z + dz, y = f.y + 0.1;
      const g = fireAt(w, x, y, z, pad);
      assert.equal(Boolean(g), Boolean(bruteFire(w, x, y, z, pad)), `Feuer ${f.kind} bei ${x.toFixed(1)},${z.toFixed(1)}`);
      if (g) hits++;
    }
  }
  assert.ok(hits > w.fires.length);
  // Beute liegt nicht im Feuer
  for (const s of w.lootSpots) assert.ok(!w.fires.some((f) => Math.hypot(s.x - f.x, s.z - f.z) < f.r), 'Beute im Feuer');
});

function tokioRoom() {
  const room = new Room({ id: 'R-1', mode: 'single', code: null, map: 'tokio', lobbyWait: 30, transport, db: { recordMatch() {} }, log: silent, seed: 1234 });
  const human = room.addHuman('sock-1', 'Tester', 'aiko');
  for (let i = 0; i < 4 * 30 && room.state !== 'playing'; i++) room.tick(TICK_DT);
  assert.equal(room.state, 'playing');
  for (const p of room.players.values()) {
    p.riding = false;
    p.gliding = false;
  }
  return { room, human };
}

// Bodenfeuer (Autowrack, Gas, Bus): Mitte frei von Kollision, daneben steht man auf der Straße
function groundFire(room) {
  return room.world.fires.find((f) => f.kind === 'gas' && Math.abs(room.world.heightAt(f.x, f.z) - f.y) < 0.5);
}

test('Feuer macht etwa FIRE.dps Schaden je Sekunde, zur Hälfte am Schild vorbei', () => {
  const { room, human } = tokioRoom();
  const f = groundFire(room);
  assert.ok(f, 'Bodenfeuer gefunden');
  // alle anderen weit weg schicken, damit niemand schießt
  for (const p of room.players.values()) if (p !== human) { p.x = 9999; p.z = 9999; p.y = -500; }
  const place = () => {
    human.x = f.x; human.z = f.z; human.y = room.world.heightAt(f.x, f.z) + 0.05;
    human.vx = human.vy = human.vz = 0;
  };
  human.hp = 100;
  human.armor = 0;
  for (let i = 0; i < 30; i++) {
    place();
    room.tickFires(TICK_DT);
  }
  const lost = 100 - human.hp;
  assert.ok(Math.abs(lost - FIRE.dps * 30 * TICK_DT) <= 3.01, `Schaden ${lost}`);
  human.hp = 100;
  human.armor = 50;
  for (let i = 0; i < 30; i++) {
    place();
    room.tickFires(TICK_DT);
  }
  assert.ok(human.hp < 100 && human.armor < 50, 'Schild hält nur die Hälfte ab');
  // Daneben kein Schaden
  human.hp = 100;
  human.x = f.x + f.r + 3;
  for (let i = 0; i < 30; i++) room.tickFires(TICK_DT);
  assert.equal(human.hp, 100);
});

test('Feuer bis zum Ausscheiden: Ursache fire', () => {
  const { room, human } = tokioRoom();
  const f = groundFire(room);
  human.hp = 4;
  human.armor = 0;
  human.x = f.x; human.z = f.z; human.y = room.world.heightAt(f.x, f.z) + 0.05;
  for (let i = 0; i < 30 && human.alive; i++) room.tickFires(TICK_DT);
  assert.equal(human.alive, false);
  assert.equal(human.outCause, 'fire');
});

test('KI im Feuer läuft hinaus', () => {
  const { room } = tokioRoom();
  const fires = room.world.fires.filter((f) => f.kind === 'gas' && Math.abs(room.world.heightAt(f.x, f.z) - f.y) < 0.5).slice(0, 5);
  const bots = [...room.players.values()].filter((p) => p.isBot).slice(0, fires.length);
  for (const [i, b] of bots.entries()) {
    const f = fires[i];
    b.x = f.x + 0.3; b.z = f.z; b.y = room.world.heightAt(b.x, b.z) + 0.05;
    b.vx = b.vy = b.vz = 0;
    b.hp = 100;
    b.brain.target = null;
  }
  // andere KI weit weg, damit niemand kämpft
  for (const p of room.players.values()) if (!bots.includes(p)) { p.alive = false; }
  for (let i = 0; i < 60 * 3; i++) {
    for (const b of bots) if (b.alive) room.applyInput(b, b.brain.think(TICK_DT), TICK_DT);
  }
  for (const [i, b] of bots.entries()) {
    assert.ok(!fireAt(room.world, b.x, b.y, b.z), `KI ${i} steht nach 3 s nicht mehr im Feuer (${Math.hypot(b.x - fires[i].x, b.z - fires[i].z).toFixed(1)} m vom Brandherd)`);
  }
});
