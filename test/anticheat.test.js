// Anti-Cheat (1.49.0): Tempo (zu viele Eingaben), Zielhilfe (Trefferquote, Kopftreffer, Schnappen), Folgen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TICK_DT, TICK_RATE } from '../shared/constants.js';
import { aimPivot } from '../shared/world.js';
import { Room } from '../server/game/Room.js';
import { AntiCheat, AC } from '../server/game/anticheat.js';

const silent = { info() {}, warn() {}, error() {} };

function startRoom(seed, extra = {}) {
  const sent = [];
  const reports = [];
  const transport = { toRoom() {}, toSocket: (sid, ev, data) => sent.push({ sid, ev, data }), leaveRoom() {} };
  const db = { anticheatReport: (r) => reports.push(r), recordMatch: () => null };
  const room = new Room({ id: `AC-${seed}`, mode: 'single', code: null, maxPlayers: 4, lobbyWait: 30, transport, db, log: silent, seed, ...extra });
  const a = room.addHuman('sock-a', 'Tester', 'aiko');
  for (let i = 0; i < 4 * 30; i++) room.tick(TICK_DT);
  assert.equal(room.state, 'playing');
  return { room, a, sent, reports };
}

// Eingaben im Takt von `rate` Paketen pro Sekunde für `seconds` Sekunden schicken und den Raum laufen lassen
function feed(room, a, rate, seconds, seq0 = 0) {
  let seq = seq0;
  let acc = 0;
  for (let i = 0; i < seconds * TICK_RATE; i++) {
    acc += rate / TICK_RATE;
    while (acc >= 1) {
      acc -= 1;
      room.queueInput('sock-a', { s: ++seq, k: 0, y: a.yaw, p: 0, w: -1, v: null, h: 0 });
    }
    room.tick(TICK_DT);
    if (room.state !== 'playing') break;
  }
  return seq;
}

test('Ehrlicher Takt (30/s, auch mit Netzstau-Schüben) bleibt unauffällig', () => {
  const { room, a, sent } = startRoom(1);
  let seq = feed(room, a, 30, 10);
  // 3 s nichts, dann alles auf einmal (TCP-Stau)
  for (let i = 0; i < 90; i++) room.tick(TICK_DT);
  for (let i = 0; i < 90; i++) room.queueInput('sock-a', { s: ++seq, k: 0, y: 0, p: 0, w: -1, v: null, h: 0 });
  feed(room, a, 30, 10, seq);
  assert.deepEqual(room.anticheat.summary(a).flags, []);
  assert.equal(a.cheatFlagged, undefined);
  assert.ok(!sent.some((m) => m.ev === 'roomClosed'));
});

test('Speedhack (45 Eingaben/s) fliegt raus und wird gespeichert', () => {
  const { room, a, sent, reports } = startRoom(2);
  feed(room, a, 45, 15);
  const kick = sent.find((m) => m.ev === 'roomClosed');
  assert.ok(kick, 'Rauswurf gemeldet');
  assert.equal(kick.data.cheat, true);
  assert.match(kick.data.reason, /anti-cheat/);
  assert.equal(a.alive, false, 'scheidet aus');
  assert.equal(a.cheatFlagged, true);
  assert.equal(reports[0].kind, 'rate');
  assert.equal(reports[0].verdict, 'kicked');
  assert.equal(room.bySocket.has('sock-a'), false);
});

test('Modus „log“: nur protokollieren, nicht eingreifen', () => {
  const { room, a, sent, reports } = startRoom(3, { anticheat: 'log' });
  feed(room, a, 45, 15);
  assert.equal(reports[0].verdict, 'logged');
  assert.ok(!sent.some((m) => m.ev === 'roomClosed'));
  assert.notEqual(a.cheatFlagged, true);
});

test('Trainingsplatz: Anti-Cheat aus', () => {
  const room = new Room({ id: 'T-1', mode: 'training', code: null, maxPlayers: 1, lobbyWait: 30, transport: { toRoom() {}, toSocket() {}, leaveRoom() {} }, db: null, log: silent, seed: 4, map: 'training', fillBots: false });
  assert.equal(room.anticheat.enabled, false);
});

// Zielhilfe direkt am Baustein prüfen (Schüsse auf Gegner in 40 m)
function shooter() {
  const ac = new AntiCheat({ mode: 'on', log: silent });
  const kicked = [];
  ac.kick = (p, why) => kicked.push(why);
  const p = { name: 'X', isBot: false };
  const enemy = { x: 0, y: 0, z: -40 };
  const piv = { x: 0, y: 1.1, z: 0 };
  const dir = { x: 0, y: 0, z: -1 };
  return { ac, p, enemy, piv, dir, kicked };
}

test('Trefferquote: 55 % ist menschlich, 95 % über 80 Schuss wird markiert (Partie zählt nicht)', () => {
  const { ac, p, enemy, piv, dir, kicked } = shooter();
  for (let i = 0; i < 100; i++) {
    ac.beginShot(p, piv, dir, [enemy]);
    if (i % 20 < 11) ac.onHit(p, 40, false, i);
    ac.endShot(p);
  }
  assert.deepEqual(ac.summary(p).flags, []);
  const b = shooter();
  for (let i = 0; i < 80; i++) {
    b.ac.beginShot(b.p, b.piv, b.dir, [b.enemy]);
    if (i % 20 !== 0) b.ac.onHit(b.p, 40, i % 2 === 0, i);
    b.ac.endShot(b.p);
  }
  assert.deepEqual(b.ac.summary(b.p).flags, ['accuracy']);
  assert.equal(b.p.cheatFlagged, true);
  assert.equal(b.kicked.length, 0, 'ein Merkmal: kein Rauswurf');
});

test('Schüsse ohne Gegner im Kegel zählen nicht zur Trefferquote', () => {
  const { ac, p, piv } = shooter();
  ac.beginShot(p, piv, { x: 1, y: 0, z: 0 }, [{ x: 0, y: 0, z: -40 }]);
  ac.beginShot(p, piv, { x: 0, y: 0, z: -1 }, [{ x: 0, y: 0, z: -10 }]); // zu nah
  assert.equal(ac.summary(p).engShots, 0);
});

test('Kopftreffer + Schnappen: zwei Merkmale = Rauswurf', () => {
  const { ac, p, enemy, piv, dir, kicked } = shooter();
  let yaw = 0;
  for (let i = 0; i < 60; i++) {
    const t = i * 2;
    ac.onLook(p, yaw, 0, t - 0.1);
    yaw = (yaw + Math.PI / 2) % (Math.PI * 2); // 90° in einem Schritt
    ac.onLook(p, yaw, 0, t);
    ac.beginShot(p, piv, dir, [enemy]);
    if (i % 3) ac.onHit(p, 40, true, t);
    ac.endShot(p);
  }
  const sum = ac.summary(p);
  assert.ok(sum.flags.includes('headshots'), JSON.stringify(sum));
  assert.ok(sum.flags.includes('snap'), JSON.stringify(sum));
  assert.equal(kicked.length, 1);
});

test('Gute Spielerin: 45 % Kopftreffer, gelegentliche schnelle Drehungen, bleibt unauffällig', () => {
  const { ac, p, enemy, piv, dir } = shooter();
  let yaw = 0;
  for (let i = 0; i < 200; i++) {
    const t = i * 0.5;
    // jede 10. Drehung ein Flick
    yaw += i % 10 === 0 ? 0.9 : 0.02;
    ac.onLook(p, yaw % (Math.PI * 2), 0, t);
    ac.beginShot(p, piv, dir, [enemy]);
    if (i % 5 < 3) ac.onHit(p, 40, i % 9 < 4, t);
    ac.endShot(p);
  }
  assert.deepEqual(ac.summary(p).flags, []);
});

test('Markierte Person: endMatch gibt kein Konto weiter, Fortschritt meldet „flagged“', () => {
  const { room, a, sent } = startRoom(5);
  a.account = { id: 7, name: 'Tester' };
  a.cheatFlagged = true;
  let recorded = null;
  room.db.recordMatch = (m) => { recorded = m; return null; };
  room.endMatch(a);
  const me = recorded.participants.find((x) => x.id === a.id);
  assert.equal(me.accountId, null);
  assert.equal(me.cheatFlagged, true);
  const prog = sent.find((m) => m.ev === 'progress');
  assert.equal(prog.data.flagged, true);
  assert.equal(prog.data.xp, 0);
});

test('Echter Schuss im Raum: Treffer auf 30 m werden gezählt', () => {
  const { room, a } = startRoom(6);
  const v = [...room.players.values()].find((q) => q !== a);
  for (const p of [a, v]) Object.assign(p, { gliding: false, riding: false, onGround: true, hist: [], brain: null });
  a.x = 0; a.z = 0; a.y = 50;
  v.x = 0; v.z = -30; v.y = 50;
  v.team = 99;
  a.slots[1] = { w: 'sniper', r: 3, ammo: 10, mag: 5 };
  a.active = 1;
  const piv = aimPivot(a, 0);
  a.yaw = 0;
  a.pitch = Math.asin((v.y + 1 - piv.y) / Math.hypot(0, v.y + 1 - piv.y, 30 - piv.z));
  a.cooldown = 0;
  room.fire(a);
  const s = room.anticheat.summary(a);
  assert.equal(s.engShots, 1);
  assert.ok(AC.ENGAGE_MIN <= 30);
});
