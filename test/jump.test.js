// Doppelsprung und Fallschaden (shared/world.js stepPlayer, Server-Raum)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KEY, TICK_DT, JUMP_SPEED, AIR_JUMP_SPEED, FALL_SAFE_HEIGHT, FALL_DAMAGE_PER_M } from '../shared/constants.js';
import { stepPlayer, fallDamage } from '../shared/world.js';
import { characterStats } from '../shared/characters.js';
import { Room } from '../server/game/Room.js';

function flat(height = 0) {
  return { heightAt: () => height, grid: new Map(), _stamp: 0, _query: [] };
}
const standing = (y = 0) => ({ x: 0, y, z: 0, vx: 0, vz: 0, vy: 0, onGround: true, gliding: false });
function step(world, p, keys, n = 1) {
  for (let i = 0; i < n; i++) stepPlayer(world, p, keys, 0, TICK_DT);
}
// Höchster Punkt eines Sprungs mit der gegebenen Tastenfolge
function peak(world, p, seq) {
  let top = p.y;
  for (const k of seq) {
    step(world, p, k);
    top = Math.max(top, p.y);
  }
  return top;
}

test('Doppelsprung braucht einen neuen Tastendruck und geht nur einmal', () => {
  const w = flat();
  const held = standing();
  const single = peak(w, held, Array(40).fill(KEY.JUMP)); // gedrückt halten: nur der Bodensprung
  assert.ok(Math.abs(single - JUMP_SPEED ** 2 / 44) < 0.2, `Bodensprung ${single}`);

  const p = standing();
  step(w, p, KEY.JUMP);
  step(w, p, 0, 8);
  assert.equal(p.airJumps ?? 0, 0);
  step(w, p, KEY.JUMP);
  assert.equal(p.airJumps, 1);
  assert.ok(Math.abs(p.vy - (AIR_JUMP_SPEED - 22 * TICK_DT)) < 1e-9);
  // Ein dritter Druck in der Luft bewirkt nichts
  step(w, p, 0);
  const vy = p.vy;
  step(w, p, KEY.JUMP);
  assert.equal(p.airJumps, 1);
  assert.ok(p.vy < vy);
  // Landung gibt den Sprung zurück
  step(w, p, 0, 60);
  assert.ok(p.onGround);
  assert.equal(p.airJumps, 0);
});

test('Doppelsprung trägt höher, lässt die Richtung neu wählen und nutzt die Sprungkraft', () => {
  const w = flat();
  const seq = [KEY.JUMP, ...Array(8).fill(0), KEY.JUMP, ...Array(30).fill(0)];
  const normal = peak(w, standing(), seq);
  assert.ok(normal > 2.2 && normal < 3, `Doppelsprung ${normal} m`);
  const aiko = standing();
  aiko.stats = characterStats('aiko');
  assert.ok(peak(w, aiko, seq) > normal);

  // Nach vorn gesprungen, in der Luft nach rechts gedrückt
  const p = standing();
  step(w, p, KEY.FWD, 10);
  step(w, p, KEY.FWD | KEY.JUMP);
  step(w, p, KEY.FWD, 5);
  step(w, p, KEY.RIGHT | KEY.JUMP);
  assert.ok(p.vx > 5 && Math.abs(p.vz) < 1e-9, `vx ${p.vx}, vz ${p.vz}`);
});

test('Fallhöhe: vom höchsten Punkt bis zur Landung, Gleiten landet sicher', () => {
  const w = flat();
  const p = standing(30);
  p.onGround = false;
  let drop = 0;
  for (let i = 0; i < 120 && !p.onGround; i++) {
    step(w, p, 0);
    drop = Math.max(drop, p.fallDrop);
  }
  assert.ok(p.onGround);
  assert.ok(Math.abs(drop - 30) < 0.01, `Fall ${drop}`);
  step(w, p, 0); // nur im Landeschritt gesetzt
  assert.equal(p.fallDrop, 0);

  // Doppelsprung kurz vor dem Boden mindert den Fall nicht
  const q = standing(30);
  q.onGround = false;
  let qdrop = 0;
  for (let i = 0; i < 120 && !q.onGround; i++) {
    step(w, q, q.y < 3 && !q.airJumps ? KEY.JUMP : 0);
    qdrop = Math.max(qdrop, q.fallDrop);
  }
  assert.equal(q.airJumps, 0);
  assert.ok(qdrop > 29.9);

  const g = standing(30);
  g.onGround = false;
  g.gliding = true;
  let gdrop = 0;
  for (let i = 0; i < 400 && !g.onGround; i++) {
    step(w, g, 0);
    gdrop = Math.max(gdrop, g.fallDrop);
  }
  assert.ok(g.onGround);
  assert.equal(gdrop, 0);
});

test('Fallschaden: sicher bis FALL_SAFE_HEIGHT, dann je Meter, Sprungkraft hebt die Grenze', () => {
  assert.equal(fallDamage(2.6), 0);
  assert.equal(fallDamage(FALL_SAFE_HEIGHT), 0);
  assert.equal(fallDamage(FALL_SAFE_HEIGHT + 10), Math.round(10 * FALL_DAMAGE_PER_M));
  assert.ok(fallDamage(30) < 100 && fallDamage(32) >= 100);
  const aiko = characterStats('aiko');
  assert.equal(fallDamage(FALL_SAFE_HEIGHT * aiko.jump, aiko), 0);
  assert.ok(fallDamage(20, aiko) < fallDamage(20));
});

const silent = { info() {}, warn() {}, error() {} };
function playingRoom() {
  const transport = { toRoom() {}, toSocket() {}, leaveRoom() {} };
  const room = new Room({
    id: 'J-1', mode: 'single', code: null, maxPlayers: 4, lobbyWait: 30,
    transport, db: { recordMatch() {} }, log: silent, seed: 11,
  });
  const human = room.addHuman('sock-1', 'Tester', 'kaito');
  for (let i = 0; i < 4 * 30 && room.state !== 'playing'; i++) room.tick(TICK_DT);
  assert.equal(room.state, 'playing');
  for (const p of room.players.values()) {
    p.riding = false;
    p.gliding = false;
  }
  return { room, human };
}

test('Server: harte Landung kostet Lebenspunkte am Schild vorbei, tiefer Sturz scheidet aus', () => {
  const { room, human } = playingRoom();
  const ground = room.world.heightAt(0, 0);
  Object.assign(human, { x: 0, z: 0, y: ground + 20, vx: 0, vz: 0, vy: 0, onGround: false, armor: 50 });
  for (let i = 0; i < 90 && !human.onGround; i++) room.applyInput(human, { k: 0, y: 0, p: 0, w: -1 }, TICK_DT);
  assert.ok(human.onGround);
  assert.ok(human.hp < human.maxHp && human.hp > 0, `LP ${human.hp}`);
  assert.equal(human.armor, 50);

  Object.assign(human, { y: human.y + 60, vy: 0, onGround: false });
  for (let i = 0; i < 200 && human.alive && !human.onGround; i++) room.applyInput(human, { k: 0, y: 0, p: 0, w: -1 }, TICK_DT);
  assert.equal(human.alive, false);
});

test('Vorhersage: Abgleich mitten im Sprung reproduziert den Doppelsprung', async () => {
  const { Predictor } = await import('../client/src/prediction.js');
  const w = flat();
  const server = standing();
  const pred = new Predictor(w);
  const snap = (s, seq) => ({
    s: seq, x: s.x, y: s.y, z: s.z, vx: s.vx, vz: s.vz, vy: s.vy, g: s.onGround ? 1 : 0, gl: 0,
    mv: [0, 0, 0, 0, 0, 0, s.jumpHeld ? 1 : 0, s.airJumps || 0],
  });
  pred.reconcile(snap(server, 0));
  const seq = [KEY.JUMP, 0, 0, 0, 0, 0, KEY.JUMP, KEY.JUMP, 0, 0, KEY.JUMP, 0, 0];
  seq.forEach((k, i) => pred.predict(i + 1, k, 0));
  // Server hat bis zum gehaltenen Doppelsprung verarbeitet (Eingabe 7), Rest wird neu abgespielt
  for (let i = 0; i < 7; i++) stepPlayer(w, server, seq[i], 0, TICK_DT);
  const before = { ...pred.state };
  pred.reconcile(snap(server, 7));
  for (const k of ['x', 'y', 'z', 'vy', 'airJumps']) assert.ok(Math.abs(pred.state[k] - before[k]) < 1e-6, k);
  assert.equal(pred.state.airJumps, 1);
});
