// Shinkansen in Tokio: Fahrplan aus dem Seed, Treffer auf dem Gleis = sofort ausgeschieden, KI räumt das Gleis.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TICK_DT } from '../shared/constants.js';
import { createWorld } from '../shared/world.js';
import { SHINKANSEN, SHINKANSEN_LENGTH, shinkansenSchedule, shinkansenAt, inShinkansenLane } from '../shared/shinkansen.js';
import { Room } from '../server/game/Room.js';

const silent = { info() {}, warn() {}, error() {} };
const transport = { toRoom() {}, toSocket() {}, leaveRoom() {} };

function tokioRoom(seed = 4321, teamSize = 1) {
  const room = new Room({ id: 'R-1', mode: 'single', code: null, map: 'tokio', maxPlayers: 20, lobbyWait: 30, transport, db: { recordMatch() {} }, log: silent, seed, teamSize });
  const human = room.addHuman('sock-1', 'Tester', 'aiko');
  for (let i = 0; i < 4 * 30 && room.state !== 'playing'; i++) room.tick(TICK_DT);
  assert.equal(room.state, 'playing');
  for (const p of room.players.values()) {
    p.riding = false;
    p.gliding = false;
  }
  return { room, human };
}

test('Fahrplan: nur Tokio, fest aus dem Seed, 4–5 Durchfahrten in einer 9-Minuten-Runde', () => {
  for (const map of ['bergtal', 'kirschhof']) assert.equal(shinkansenSchedule(7, createWorld(7, map)), null, map);
  for (const seed of [1, 2, 3, 99, 12345]) {
    const world = createWorld(seed, 'tokio');
    const a = shinkansenSchedule(seed, world);
    const b = shinkansenSchedule(seed, createWorld(seed, 'tokio'));
    assert.deepEqual(a, b, 'Server und Client rechnen denselben Fahrplan');
    const inRound = a.passes.filter((p) => p.t0 < 540);
    assert.ok(inRound.length >= 4 && inRound.length <= 5, `${inRound.length} Durchfahrten`);
    assert.ok(a.passes[0].t0 >= SHINKANSEN.first[0], 'erst nach der Landung');
    for (let i = 1; i < a.passes.length; i++) assert.equal(a.passes[i].dir, -a.passes[i - 1].dir, 'abwechselnde Richtung');
    // Das östliche Gleis ist frei (keine Trümmer, keine abgestellten Züge im Weg)
    const blocked = world.colliders.filter((c) => c.t === 'b' && c.type !== 'roof' && c.type !== 'rail' && Math.abs(c.x - a.x) < c.hx + SHINKANSEN.half && c.y0 + c.h > a.y + 0.1 && c.y0 < a.y + SHINKANSEN.height);
    assert.deepEqual(blocked, [], `Gleis frei (Seed ${seed})`);
  }
});

test('Phasen: Warnung, Fahrt, danach Ruhe; Zug fährt durch die ganze Karte', () => {
  const world = createWorld(5, 'tokio');
  const s = shinkansenSchedule(5, world);
  const p = s.passes[0];
  assert.equal(shinkansenAt(s, p.t0 - SHINKANSEN.warn - 0.1).phase, 0);
  const w = shinkansenAt(s, p.t0 - 3);
  assert.equal(w.phase, 1);
  assert.ok(Math.abs(w.left - 3) < 1e-9);
  const start = shinkansenAt(s, p.t0);
  assert.equal(start.phase, 2);
  assert.ok(Math.abs(start.head) > world.half, 'Einfahrt außerhalb der Karte');
  const end = shinkansenAt(s, p.t0 + s.duration - 0.01);
  assert.equal(end.phase, 2);
  assert.ok(Math.abs(end.tail) > world.half, 'Ausfahrt erst, wenn das Zugende die Karte verlassen hat');
  assert.ok(Math.abs(Math.abs(end.head - end.tail) - SHINKANSEN_LENGTH) < 1e-9);
  assert.equal(shinkansenAt(s, p.t0 + s.duration + 0.01).phase, 0);
});

test('Wer auf dem Gleis steht, scheidet sofort aus (Ursache train), daneben passiert nichts', () => {
  const { room, human } = tokioRoom();
  const s = room.shinkansen;
  assert.ok(s, 'Tokio hat einen Fahrplan');
  for (const p of room.players.values()) if (p !== human) p.alive = false;
  const neighbour = [...room.players.values()].find((p) => p.isBot);
  neighbour.alive = true;
  neighbour.brain = null; // steht still
  const pass = s.passes[0];
  human.hp = 100;
  human.armor = 100; // Schild hilft nicht
  // vom Zug erfasst: Mitte des Gleises, auf der Fahrbahn
  human.x = s.x; human.y = s.y; human.z = 0;
  // Westliches Gleis, 3,5 m neben der Mitte des Zuges: sicher
  neighbour.x = s.x - 3.5; neighbour.y = s.y; neighbour.z = 1;
  let hitAt = null;
  for (room.time = pass.t0 - 1; room.time < pass.t0 + s.duration; room.time += TICK_DT) {
    room.tickShinkansen();
    if (!human.alive && hitAt === null) hitAt = room.time;
  }
  assert.equal(human.alive, false);
  assert.equal(human.outCause, 'train');
  // getroffen, als die Spitze z = 0 erreicht hat (bis auf einen Tick)
  const reach = pass.t0 + (s.half + SHINKANSEN.runOut) / SHINKANSEN.speed;
  assert.ok(Math.abs(hitAt - reach) <= TICK_DT * 1.5, `Treffer bei ${hitAt.toFixed(2)} s, erwartet ${reach.toFixed(2)} s`);
  assert.equal(neighbour.alive, true);
});

test('Im Team: auf dem Gleis kein Niederschlagen, sondern direkt raus', () => {
  const { room, human } = tokioRoom(777, 2);
  const s = room.shinkansen;
  const mate = room.teamOf(human.team).find((m) => m !== human);
  assert.ok(mate, 'Teammitglied vorhanden');
  for (const p of room.players.values()) if (p !== human && p !== mate) p.alive = false;
  mate.brain = null;
  mate.x = 0; mate.z = 0; mate.y = 0;
  human.x = s.x; human.y = s.y; human.z = 0;
  const pass = s.passes[0];
  for (room.time = pass.t0; room.time < pass.t0 + s.duration && human.alive; room.time += TICK_DT) room.tickShinkansen();
  assert.equal(human.alive, false);
  assert.equal(human.downed, false);
});

test('KI räumt bei der Warnung das Gleis, auch neben den abgestellten Zügen', () => {
  const { room } = tokioRoom(2468);
  const s = room.shinkansen;
  const parked = room.world.colliders.filter((c) => c.type === 'train');
  assert.ok(parked.length > 0);
  // Stellen auf dem Gleis: frei und direkt neben einem abgestellten Zug (dort ist kein Platz zur Seite)
  const spots = [-420, -150, 40, 330, parked[1].z, parked[parked.length - 2].z];
  const bots = [...room.players.values()].filter((p) => p.isBot).slice(0, spots.length);
  assert.equal(bots.length, spots.length);
  for (const p of room.players.values()) if (!bots.includes(p)) p.alive = false;
  for (const [i, b] of bots.entries()) {
    b.x = s.x + 0.3; b.z = spots[i]; b.y = s.y;
    b.vx = b.vy = b.vz = 0;
    b.brain.target = null;
    assert.ok(inShinkansenLane(s, b.x, b.y), `KI ${i} startet auf dem Gleis`);
  }
  const pass = s.passes[0];
  for (room.time = pass.t0 - SHINKANSEN.warn; room.time < pass.t0 + s.duration; room.time += TICK_DT) {
    shinkansenAt(s, room.time, room.train);
    for (const b of bots) if (b.alive) room.applyInput(b, b.brain.think(TICK_DT), TICK_DT);
    room.tickShinkansen();
  }
  // (Andere Ursachen wie ein Sturz beim Weiterlaufen zum Ziel gehören nicht zu diesem Test)
  for (const [i, b] of bots.entries()) {
    assert.notEqual(b.outCause, 'train', `KI ${i} (z ${spots[i].toFixed(0)}) vom Zug erfasst, stand bei x ${(b.x - s.x).toFixed(1)}`);
  }
});
