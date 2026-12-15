// Drachenflug zum Partiestart (shared/dragon.js, server/game/Room.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDragonRoute, dragonAt } from '../shared/dragon.js';
import { mulberry32 } from '../shared/rng.js';
import { ARENA_HALF, KEY, TICK_DT, FLAG } from '../shared/constants.js';
import { Room } from '../server/game/Room.js';

const silent = { info() {}, warn() {}, error() {} };

test('Drachenroute: startet außerhalb, überquert die Karte, Absprungfenster liegt über der Karte', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const r = createDragonRoute(mulberry32(seed));
    const start = dragonAt(r, 0);
    assert.ok(Math.max(Math.abs(start.x), Math.abs(start.z)) > ARENA_HALF, 'Start außerhalb');
    assert.ok(r.open > 0 && r.forced > r.open + 25 && r.forced < 60, `Fenster ${r.open.toFixed(1)}–${r.forced.toFixed(1)} s`);
    for (const t of [r.open, (r.open + r.forced) / 2, r.forced]) {
      const p = dragonAt(r, t);
      assert.ok(Math.abs(p.x) < ARENA_HALF && Math.abs(p.z) < ARENA_HALF, 'über der Karte');
    }
    assert.ok(Math.abs(Math.hypot(r.dx, r.dz) - 1) < 1e-9);
  }
});

function startRoom(seed, size = 8) {
  const sent = [];
  const transport = {
    toRoom: (room, ev, ...args) => sent.push({ to: room, ev, args }),
    toSocket: (sid, ev, ...args) => sent.push({ to: sid, ev, args }),
    leaveRoom: () => {},
  };
  const room = new Room({ id: 'D', mode: 'single', code: null, maxPlayers: size, lobbyWait: 30, transport, db: null, log: silent, seed });
  const human = room.addHuman('sock', 'Tester', 'aiko');
  for (let i = 0; i < 4 * 30; i++) room.tick(TICK_DT);
  return { room, human, sent };
}

test('Partiestart: alle sitzen auf dem Drachen, Absprung erst über der Karte, am Ende alle unten', () => {
  const { room, human, sent } = startRoom(11);
  assert.equal(room.state, 'playing');
  const start = sent.find((m) => m.ev === 'matchStart' && m.to === 'sock').args[0];
  assert.deepEqual(start.dragon, room.dragon);
  for (const p of room.players.values()) assert.ok(p.riding && p.gliding);
  // Leertaste vor dem Absprungfenster: bleibt sitzen, fliegt mit
  let seq = 0;
  room.queueInput('sock', { s: ++seq, k: KEY.JUMP, y: 0, p: 0, w: -1 });
  room.tick(TICK_DT);
  assert.ok(human.riding);
  const at = dragonAt(room.dragon, room.time);
  assert.ok(Math.abs(human.x - at.x) < 1e-6 && human.y === room.dragon.y);
  // Snapshot markiert Reiter
  const state = sent.filter((m) => m.ev === 'state' && m.to === 'sock').pop();
  if (state) {
    const [common, me] = state.args;
    assert.equal(me.rd, 1);
    assert.ok(common.p.every((e) => e[8] & FLAG.RIDING));
  }
  // Bis zum Fenster warten, dann abspringen
  while (room.time < room.dragon.open + 0.5) {
    room.queueInput('sock', { s: ++seq, k: 0, y: 0, p: 0, w: -1 });
    room.tick(TICK_DT);
  }
  assert.ok(human.riding);
  room.queueInput('sock', { s: ++seq, k: KEY.JUMP, y: 0, p: 0, w: -1 });
  room.tick(TICK_DT);
  assert.ok(!human.riding && human.gliding && human.y < room.dragon.y);
  // Gleitet herunter und landet
  for (let i = 0; i < 30 * 40 && !human.onGround; i++) {
    room.queueInput('sock', { s: ++seq, k: KEY.FWD, y: 0, p: 0, w: -1 });
    room.tick(TICK_DT);
  }
  assert.ok(human.onGround && !human.gliding, 'gelandet');
  // Nach dem Ende der Route sitzt niemand mehr auf dem Drachen, alle KI landen verteilt
  while (room.time < room.dragon.forced + 30 && room.state === 'playing') {
    room.queueInput('sock', { s: ++seq, k: 0, y: 0, p: 0, w: -1 });
    room.tick(TICK_DT);
  }
  const bots = [...room.players.values()].filter((p) => p.isBot && p.alive);
  assert.ok(bots.every((p) => !p.riding && !p.gliding), 'alle gelandet');
  let close = 0;
  for (let i = 0; i < bots.length; i++) for (let j = i + 1; j < bots.length; j++) if (Math.hypot(bots[i].x - bots[j].x, bots[i].z - bots[j].z) < 15) close++;
  assert.ok(close <= 2, `zu viele Landungen dicht beieinander (${close})`);
});

test('Wer nicht abspringt, wird am Ende der Route abgeworfen', () => {
  const { room, human } = startRoom(23, 4);
  while (room.time < room.dragon.forced + 0.2) room.tick(TICK_DT); // keine Eingaben (Leerlauf)
  assert.ok(!human.riding && human.gliding);
  const p = human;
  assert.ok(Math.abs(p.x) < ARENA_HALF && Math.abs(p.z) < ARENA_HALF);
});
