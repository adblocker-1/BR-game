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
  assert.deepEqual(pr.smooth, { x: 0, y: 0, z: 0, h: 0 });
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

test('Slide: Abgleich mitten im Slide reproduziert den Serververlauf exakt', () => {
  const server = spawn();
  const seq = [];
  for (let i = 0; i < 50; i++) {
    const crouch = i >= 15 && i < 45 ? KEY.CROUCH : 0;
    seq.push({ s: i + 1, k: KEY.FWD | KEY.SPRINT | crouch | (i === 30 ? KEY.JUMP : 0), y: 0.2 });
  }
  const pr = new Predictor(world);
  pr.reconcile(snap(server, 0));
  for (const inp of seq) pr.predict(inp.s, inp.k, inp.y);
  // Der Server hat erst 20 Eingaben verarbeitet (gerade im Slide) und meldet seinen Zustand
  for (const inp of seq.slice(0, 20)) stepPlayer(world, server, inp.k, inp.y, TICK_DT);
  assert.ok(server.sliding, 'Server rutscht');
  const me = { ...snap(server, 20), mv: [server.crouchHeld ? 1 : 0, server.crouching ? 1 : 0, server.sliding ? 1 : 0, server.slideT, server.slideCd] };
  pr.reconcile(me);
  for (const inp of seq.slice(20)) stepPlayer(world, server, inp.k, inp.y, TICK_DT);
  assert.ok(Math.abs(pr.state.x - server.x) < 1e-9 && Math.abs(pr.state.z - server.z) < 1e-9, 'gleiche Position');
  assert.equal(pr.state.crouching, server.crouching);
  assert.equal(pr.state.sliding, server.sliding);
});

test('Auf dem Drachen sagt der Client nichts voraus, nach dem Absprung wieder', () => {
  const pr = new Predictor(world);
  const ride = { x: 10, y: 92, z: 20, vx: 0, vz: 0, vy: 0, g: 0, gl: 1, s: 0, rd: 1 };
  pr.reconcile(ride);
  pr.predict(1, KEY.FWD | KEY.JUMP, 0);
  assert.equal(pr.state.x, 10);
  assert.equal(pr.state.y, 92);
  pr.reconcile({ ...ride, y: 89, rd: 0, vx: 5, s: 1 });
  assert.equal(pr.state.riding, false);
  pr.predict(2, KEY.FWD, 0);
  assert.ok(pr.state.y < 89 && pr.state.gliding, 'gleitet');
});

test('Eigene Figur läuft bei 60+ Bildern pro Sekunde gleichmäßig (Überblendung zwischen Ticks)', () => {
  const server = spawn();
  const pr = new Predictor(world);
  pr.reconcile(snap(server, 0));
  for (const i of inputs.slice(0, 15)) pr.predict(i.s, i.k & ~KEY.JUMP, 0);
  // 144 Hz Bildrate gegen 30 Hz Eingabe: Schritt pro Bild darf nicht zwischen 0 und vollem Tick springen
  const frame = 1 / 144;
  let acc = 0;
  let seq = 15;
  let last = pr.displayPosition({}, 0);
  const steps = [];
  for (let f = 0; f < 144; f++) {
    acc += frame;
    while (acc >= TICK_DT) {
      acc -= TICK_DT;
      pr.predict(++seq, KEY.FWD, 0);
    }
    const pos = pr.displayPosition({}, acc / TICK_DT);
    steps.push(Math.hypot(pos.x - last.x, pos.z - last.z));
    last = pos;
  }
  const mean = steps.reduce((a, b) => a + b, 0) / steps.length;
  assert.ok(mean > 0.01, 'die Figur bewegt sich');
  assert.ok(Math.min(...steps) > mean * 0.5 && Math.max(...steps) < mean * 1.5, 'gleichmäßige Schrittweite pro Bild');
});

test('Korrektur vom Server verschiebt auch die Überblendung (kein Sprung)', () => {
  const server = spawn();
  const pr = new Predictor(world);
  pr.reconcile(snap(server, 0));
  for (const i of inputs.slice(0, 10)) pr.predict(i.s, i.k, i.y);
  for (const i of inputs.slice(0, 10)) stepPlayer(world, server, i.k, i.y, TICK_DT);
  const before = pr.displayPosition({}, 0.4);
  server.x += 1.2;
  pr.reconcile(snap(server, 10));
  const after = pr.displayPosition({}, 0.4);
  assert.ok(Math.abs(after.x - before.x) < 1e-9 && Math.abs(after.z - before.z) < 1e-9);
});

test('Absprung vom Drachen: Figur gleitet vom Sattel zur echten Position statt zu springen', async () => {
  const { SMOOTH_RATE } = await import('../client/src/prediction.js');
  const pr = new Predictor(world);
  const server = spawn();
  pr.reconcile(snap(server, 0));
  // Der Sattel lag 7 m daneben und 3 m höher (größer als SNAP_DISTANCE)
  const seat = { x: server.x + 7, y: server.y + 3, z: server.z };
  pr.blendFrom(seat);
  const out = {};
  pr.displayPosition(out, 0.5);
  assert.ok(Math.hypot(out.x - seat.x, out.y - seat.y, out.z - seat.z) < 1e-9, 'erstes Bild genau am Sattel');
  // Bild für Bild kleine Schritte, nach einer Sekunde praktisch angekommen, dann wieder normale Korrekturrate
  let last = { ...out };
  for (let i = 0; i < 60; i++) {
    pr.decay(1 / 60);
    pr.displayPosition(out, 1);
    assert.ok(Math.hypot(out.x - last.x, out.y - last.y, out.z - last.z) < 0.6, 'kein Sprung zwischen zwei Bildern');
    last = { ...out };
  }
  assert.ok(Math.hypot(out.x - server.x, out.z - server.z) < 0.2);
  for (let i = 0; i < 60; i++) pr.decay(1 / 60);
  assert.equal(pr.smoothRate, SMOOTH_RATE);
});
