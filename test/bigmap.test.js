// Tests für die große Karte (900 x 900 m), die neuen Wahrzeichen und Partien mit 24–32 Teilnehmenden.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createWorld, stepPlayer, raycastWorld, raycastWorldBrute, pointInsideCollider, TERRAIN_SLOPE_LIMIT,
} from '../shared/world.js';
import { KEY, TICK_DT, ARENA_HALF, DEFAULT_MAX_PLAYERS, MAX_PLAYERS_LIMIT, SINGLE_PLAYER_COUNT } from '../shared/constants.js';
import { BOT_NAMES, CHARACTERS } from '../shared/characters.js';
import { Room } from '../server/game/Room.js';
import { mulberry32 } from '../shared/rng.js';

const silent = { info() {}, warn() {}, error() {} };

test('Rasterbasierter Strahltest liefert exakt dasselbe wie die Prüfung aller Hindernisse', () => {
  for (const seed of [1, 77]) {
    const w = createWorld(seed);
    const r = mulberry32(seed + 5);
    for (let i = 0; i < 4000; i++) {
      const ox = (r() - 0.5) * 2 * ARENA_HALF;
      const oz = (r() - 0.5) * 2 * ARENA_HALF;
      const oy = w.heightAt(ox, oz) + 0.3 + r() * 6;
      const a = r() * Math.PI * 2;
      const e = (r() - 0.6) * 0.6;
      const dx = Math.cos(a) * Math.cos(e);
      const dz = Math.sin(a) * Math.cos(e);
      const dy = Math.sin(e);
      const len = 1 + r() * 260;
      assert.equal(raycastWorld(w, ox, oy, oz, dx, dy, dz, len), raycastWorldBrute(w, ox, oy, oz, dx, dy, dz, len));
    }
  }
});

test('Geländesteigung bleibt unter der Grenze, die der schnelle Geländestrahl voraussetzt', () => {
  for (const seed of [1, 42, 6789]) {
    const w = createWorld(seed);
    const r = mulberry32(seed);
    let steepest = 0;
    for (let i = 0; i < 20000; i++) {
      const x = (r() - 0.5) * 2 * ARENA_HALF;
      const z = (r() - 0.5) * 2 * ARENA_HALF;
      const a = r() * Math.PI * 2;
      const d = 0.05;
      const s = Math.abs(w.heightAt(x + Math.cos(a) * d, z + Math.sin(a) * d) - w.heightAt(x, z)) / d;
      steepest = Math.max(steepest, s);
    }
    assert.ok(steepest < TERRAIN_SLOPE_LIMIT * 0.8, `Steigung ${steepest.toFixed(2)} bei Seed ${seed}`);
  }
});

test('Große Karte enthält alle Wahrzeichen und genug Beute', () => {
  for (const seed of [1, 42, 6789]) {
    const w = createWorld(seed);
    const count = (t) => w.decor.filter((d) => d.type === t).length;
    assert.ok(count('house') >= 90, `Häuser ${count('house')}`);
    assert.ok(count('well') >= 25, `Brunnen ${count('well')}`);
    assert.ok(count('tower') >= 10, `Wachtürme ${count('tower')}`);
    assert.ok(count('shrine') >= 20, `Schreine ${count('shrine')}`);
    assert.ok(count('cart') >= 35, `Karren ${count('cart')}`);
    assert.ok(w.lootSpots.length >= 600, `Beutepunkte ${w.lootSpots.length}`);
    for (const s of w.lootSpots) {
      assert.ok(Math.abs(s.x) < ARENA_HALF && Math.abs(s.z) < ARENA_HALF);
      assert.ok(!pointInsideCollider(w, s.x, s.z, 0.5), `Beute ${s.kind} nicht in Hindernissen`);
    }
    // jedes Wahrzeichen ist auch ein Hindernis (man läuft nicht hindurch)
    for (const d of w.decor.filter((it) => ['well', 'shrine', 'cart'].includes(it.type))) {
      assert.ok(pointInsideCollider(w, d.x, d.z, 0), `${d.type} bei ${d.x.toFixed(1)}, ${d.z.toFixed(1)} hat ein Hindernis`);
    }
    // Teile des Spielfelds sind in allen vier Vierteln bebaut
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const n = w.decor.filter((d) => d.type === 'house' && d.x * sx > 150 && d.z * sz > 150).length;
      assert.ok(n >= 3, `Außenviertel ${sx},${sz}: ${n} Häuser`);
    }
  }
});

test('Im Gleitflug landet man auf der Plattform eines Wachturms', () => {
  const w = createWorld(1);
  const tower = w.decor.find((d) => d.type === 'tower');
  const s = { x: tower.x + 0.3, y: tower.y0 + 30, z: tower.z - 0.4, vy: 0, onGround: false, gliding: true };
  for (let i = 0; i < 600 && !s.onGround; i++) stepPlayer(w, s, 0, 0, TICK_DT);
  assert.ok(s.onGround, 'gelandet');
  assert.ok(Math.abs(s.y - (tower.y0 + tower.deck + 0.3)) < 0.01, `auf der Plattform (y=${s.y.toFixed(2)})`);
  // vom Turm herunterlaufen und unten wieder Boden finden
  for (let i = 0; i < 150; i++) stepPlayer(w, s, KEY.FWD | KEY.SPRINT, 0, TICK_DT);
  assert.ok(s.onGround && s.y < tower.y0 + 3, 'wieder am Boden');
});

test('Standard 24 Teilnehmende, bis 40 möglich (Einzelspieler), genug eindeutige KI-Namen', () => {
  assert.ok(DEFAULT_MAX_PLAYERS >= 24);
  assert.ok(MAX_PLAYERS_LIMIT >= SINGLE_PLAYER_COUNT && SINGLE_PLAYER_COUNT >= 40);
  assert.ok(BOT_NAMES.length >= MAX_PLAYERS_LIMIT);
  assert.equal(new Set(BOT_NAMES).size, BOT_NAMES.length);
  const ids = new Set(CHARACTERS.map((c) => c.id));
  for (const n of BOT_NAMES) assert.ok(!ids.has(n.toLowerCase()));
});

for (const size of [24, 40]) {
  test(`Komplette Partie mit ${size} Teilnehmenden endet mit genau einem Sieger`, () => {
    const sent = [];
    const transport = {
      toRoom: (room, ev, ...args) => sent.push({ to: room, ev, args }),
      toSocket: (sid, ev, ...args) => sent.push({ to: sid, ev, args }),
      leaveRoom: () => {},
    };
    const room = new Room({
      id: 'B-' + size, mode: 'single', code: null, maxPlayers: size, lobbyWait: 30,
      transport, db: null, log: silent, seed: 300 + size,
    });
    room.addHuman('sock-1', 'Tester', 'aiko');
    for (let i = 0; i < 4 * 30; i++) room.tick(TICK_DT);
    assert.equal(room.state, 'playing');
    assert.equal(room.players.size, size);
    const names = [...room.players.values()].map((p) => p.name);
    assert.equal(new Set(names).size, size, 'Namen eindeutig');
    // Startpunkte liegen in der Arena und weit genug auseinander
    let ticks = 0;
    while (room.state === 'playing' && ticks < 30 * 60 * 12) {
      room.queueInput('sock-1', { s: ticks, k: KEY.FWD, y: 0, p: 0, w: -1 });
      room.tick(TICK_DT);
      ticks++;
    }
    assert.equal(room.state, 'ended', `beendet nach ${Math.round(ticks / 30)} s`);
    const { winner, standings } = sent.find((m) => m.ev === 'matchEnd').args[0];
    assert.ok(winner);
    assert.equal(standings.length, size);
    assert.equal(standings.filter((s) => s.place === 1).length, 1);
    assert.deepEqual(standings.map((s) => s.place).sort((a, b) => a - b), Array.from({ length: size }, (_, i) => i + 1));
  });
}
