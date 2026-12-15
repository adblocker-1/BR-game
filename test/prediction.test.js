// Client-Vorhersage und Server-Abgleich (client/src/prediction.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Predictor, MAX_PENDING, SNAP_DISTANCE } from '../client/src/prediction.js';
import { createWorld, stepPlayer } from '../shared/world.js';
import { KEY, TICK_DT } from '../shared/constants.js';

const world = createWorld(1234);

// Ein Spieler, der auf dem Platz in der Mitte steht (wie der Server ihn hält)
function spawn() {
  const s = { x: 0, y: world.heightAt(0, 0), z: 0, vx: 0, vz: 0, vy: 0, onGround: true, gliding: false };
  for (let i = 0; i < 10; i++) stepPlayer(world, s, 0, 0, TICK_DT); // setzen lassen
  return s;
}

// Snapshot der eigenen Figur, wie ihn der Server sendet
const snap = (s, seq) => ({ x: s.x, y: s.y, z: s.z, vx: s.vx, vz: s.vz, vy: s.vy, g: s.onGround ? 1 : 0, gl: s.gliding ? 1 : 0, s: seq });

const inputs = Array.from({ length: 40 }, (_, i) => ({ s: i + 1, k: KEY.FWD | (i > 20 ? KEY.SPRINT : 0) | (i === 10 ? KEY.JUMP : 0), y: 0.3 + i * 0.02 }));

test('Erster Snapshot übernimmt den Serverzustand', () => {
  const pr = new Predictor(world);
  assert.equal(pr.ready, false);
  pr.predict(1, KEY.FWD, 0); // vor dem ersten Zustand wird nichts vorhergesagt
  assert.equal(pr.pending.length, 0);
  const server = spawn();
  assert.equal(pr.reconcile(snap(server, 0)), true);
  assert.equal(pr.ready, true);
  assert.equal(pr.state.x, server.x);
  assert.equal(pr.state.onGround, true);
});

test('Gleiche Physik auf Server und Client: Abgleich ohne Ruckeln', () => {
  const server = spawn();
  const pr = new Predictor(world);
  pr.reconcile(snap(server, 0));
  // Der Client sagt 40 Eingaben voraus, der Server hat wegen Latenz erst 32 verarbeitet
  for (const i of inputs) pr.predict(i.s, i.k, i.y);
  const predicted = { ...pr.state };
  for (const i of inputs.slice(0, 32)) stepPlayer(world, server, i.k, i.y, TICK_DT);
  pr.reconcile(snap(server, 32));
  assert.equal(pr.pending.length, 8, 'bestätigte Eingaben werden verworfen');
  assert.ok(Math.abs(pr.state.x - predicted.x) < 1e-9 && Math.abs(pr.state.z - predicted.z) < 1e-9, 'erneutes Abspielen ergibt dieselbe Position');
  assert.ok(Math.hypot(pr.smooth.x, pr.smooth.y, pr.smooth.z) < 1e-9, 'kein Korrekturversatz');
  assert.ok(Math.hypot(pr.state.x, pr.state.z) > 5, 'die Figur hat sich bewegt');
});

test('Abweichung vom Server wird übernommen und weich ausgeblendet', () => {
  const server = spawn();
  const pr = new Predictor(world);
  pr.reconcile(snap(server, 0));
  for (const i of inputs.slice(0, 10)) pr.predict(i.s, i.k, i.y);
  for (const i of inputs.slice(0, 10)) stepPlayer(world, server, i.k, i.y, TICK_DT);
  const before = { ...pr.state };
  server.x += 1.2; // z. B. vom Server verschobene Position
  pr.reconcile(snap(server, 10));
  assert.ok(Math.abs(pr.state.x - server.x) < 1e-9, 'Server ist maßgeblich');
  const out = pr.displayPosition({});
  assert.ok(Math.abs(out.x - before.x) < 1e-9, 'im selben Bild kein sichtbarer Sprung');
  for (let f = 0; f < 30; f++) pr.decay(1 / 60);
  assert.ok(Math.abs(pr.smooth.x) < 1.2 * 0.01, 'nach 0,5 s ist der Versatz praktisch abgebaut');
});

test('Große Korrekturen werden sofort übernommen', () => {
  const server = spawn();
  const pr = new Predictor(world);
  pr.reconcile(snap(server, 0));
  server.x += SNAP_DISTANCE + 3;
  pr.reconcile(snap(server, 0));
  assert.deepEqual(pr.smooth, { x: 0, y: 0, z: 0 });
  assert.equal(pr.displayPosition({}).x, server.x);
});

test('Ausgeschieden: keine erneut abgespielten Eingaben', () => {
  const server = spawn();
  const pr = new Predictor(world);
  pr.reconcile(snap(server, 0));
  for (const i of inputs.slice(0, 10)) pr.predict(i.s, i.k, i.y);
  pr.reconcile(snap(server, 2), false);
  assert.equal(pr.state.x, server.x);
  assert.equal(pr.state.z, server.z);
});

test('Liste offener Eingaben ist begrenzt', () => {
  const pr = new Predictor(world);
  pr.reconcile(snap(spawn(), 0));
  for (let s = 1; s <= MAX_PENDING + 50; s++) pr.predict(s, 0, 0);
  assert.equal(pr.pending.length, MAX_PENDING);
  assert.equal(pr.pending[0].s, 51);
});
