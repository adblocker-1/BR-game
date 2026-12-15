// Automatische Tests für gemeinsame Logik und eine komplette KI-Partie ohne Netzwerk.
// Ausführen: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepPlayer, raycastWorld, rayCylinder, pointInsideCollider } from '../shared/world.js';
import { KEY, KEY_MASK, TICK_DT, ARENA_HALF } from '../shared/constants.js';
import { Room } from '../server/game/Room.js';
import { Zone } from '../server/game/Zone.js';
import { mulberry32 } from '../shared/rng.js';
import { sanitizeInput, sanitizeName, sanitizeRoomCode, sanitizeCharacter } from '../server/game/validation.js';

const silent = { info() {}, warn() {}, error() {} };

function fakeTransport() {
  const sent = [];
  return {
    sent,
    toRoom: (room, ev, ...args) => sent.push({ to: room, ev, args }),
    toSocket: (sid, ev, ...args) => sent.push({ to: sid, ev, args }),
    leaveRoom: () => {},
  };
}

test('Arena ist deterministisch (gleicher Seed => gleiche Arena)', () => {
  const a = createWorld(1234);
  const b = createWorld(1234);
  assert.equal(a.colliders.length, b.colliders.length);
  assert.deepEqual(a.colliders.slice(0, 5).map((c) => [c.x, c.z]), b.colliders.slice(0, 5).map((c) => [c.x, c.z]));
  assert.equal(a.heightAt(10, 20), b.heightAt(10, 20));
  assert.ok(a.lootSpots.length > 40, 'genug Beutepunkte');
  for (const s of a.lootSpots) assert.ok(!pointInsideCollider(a, s.x, s.z, 0.5), 'Beute nicht in Hindernissen');
});

test('Bewegung: Spieler landet, läuft und bleibt in der Arena', () => {
  const w = createWorld(42);
  const s = { x: 0, y: 30, z: 5, vy: 0, onGround: false, gliding: true };
  for (let i = 0; i < 400 && !s.onGround; i++) stepPlayer(w, s, 0, 0, TICK_DT);
  assert.ok(s.onGround, 'gelandet');
  assert.equal(s.gliding, false);
  const startZ = s.z;
  for (let i = 0; i < 30; i++) stepPlayer(w, s, KEY.FWD, 0, TICK_DT);
  assert.ok(s.z < startZ - 3, 'vorwärts (−Z) bewegt');
  for (let i = 0; i < 2000; i++) stepPlayer(w, s, KEY.FWD | KEY.SPRINT, 0, TICK_DT);
  assert.ok(Math.abs(s.z) <= ARENA_HALF, 'Arenagrenze eingehalten');
});

test('Strahltests treffen Zylinder und Gelände', () => {
  assert.ok(Math.abs(rayCylinder(0, 1, 0, 0, 0, -1, 0, -10, 0.5, 0, 2) - 9.5) < 1e-6);
  assert.equal(rayCylinder(0, 5, 0, 0, 0, -1, 0, -10, 0.5, 0, 2), Infinity);
  const w = createWorld(7);
  const t = raycastWorld(w, 0, 30, 0, 0, -1, 0, 100);
  assert.ok(t > 20 && t < 40, `Boden getroffen (t=${t})`);
});

test('Validierung begrenzt ungültige Eingaben', () => {
  assert.equal(sanitizeInput(null), null);
  assert.equal(sanitizeInput({ s: 'x' }), null);
  const i = sanitizeInput({ s: 5, k: 99999, y: NaN, p: 99, w: 7 });
  assert.equal(i.k, 99999 & KEY_MASK);
  assert.equal(i.y, 0);
  assert.equal(i.p, 1.3);
  assert.equal(i.w, -1);
  assert.match(sanitizeName(''), /^Spieler\d{4}$/);
  assert.equal(sanitizeName('  <b>Akira</b>  '), 'bAkirab');
  assert.equal(sanitizeRoomCode('ab-12'), 'AB12');
  assert.equal(sanitizeRoomCode('a'), null);
  assert.equal(sanitizeCharacter('unbekannt'), 'kaito');
});

test('Zone schrumpft über alle Phasen, die Endzone wandert und wird kleiner', () => {
  const z = new Zone(mulberry32(1));
  const r0 = z.r;
  let t = 0;
  while (z.stage !== 'move' && t < 600) { z.update(TICK_DT); t += TICK_DT; }
  assert.equal(z.stage, 'move');
  const start = { cx: z.cx, cz: z.cz, r: z.r };
  assert.ok(start.r > 0 && start.r < 30);
  let prevR = z.r;
  let moved = 0;
  for (let i = 0; i < 30 * 30; i++) {
    const x = z.cx, zz = z.cz;
    z.update(TICK_DT);
    moved += Math.hypot(z.cx - x, z.cz - zz);
    assert.ok(z.r <= prevR + 1e-9, 'Endzone wird nie größer');
    assert.ok(Math.hypot(z.cx - x, z.cz - zz) <= 3.2 * TICK_DT + 1e-6, 'wandert in Laufgeschwindigkeit');
    prevR = z.r;
  }
  assert.ok(moved > 40, `Endzone ist gewandert (${moved.toFixed(1)} m)`);
  assert.ok(z.r < start.r);
  for (let i = 0; i < 120 * 30; i++) z.update(TICK_DT);
  assert.equal(z.stage, 'final');
  assert.ok(z.r < r0);
  assert.equal(z.r, 0);
});

test('Komplette Einzelspielerpartie: Mensch + 11 KI (12er-Raum), endet mit genau einem Sieger', () => {
  const transport = fakeTransport();
  const recorded = [];
  const room = new Room({
    id: 'T-1', mode: 'single', code: null, maxPlayers: 12, lobbyWait: 30,
    transport, db: { recordMatch: (m) => recorded.push(m) }, log: silent, seed: 99,
  });
  const human = room.addHuman('sock-1', 'Tester', 'aiko');
  assert.equal(room.state, 'countdown');
  // Countdown durchlaufen
  for (let i = 0; i < 4 * 30; i++) room.tick(TICK_DT);
  assert.equal(room.state, 'playing');
  assert.equal(room.players.size, 12);
  assert.ok(transport.sent.some((m) => m.ev === 'matchStart' && m.to === 'sock-1'));

  // Der Mensch sendet ungültige und gültige Eingaben, bleibt aber passiv
  let seq = 0;
  let ticks = 0;
  const maxTicks = 30 * 60 * 10;
  while (room.state === 'playing' && ticks < maxTicks) {
    room.queueInput('sock-1', { s: seq++, k: KEY.FWD, y: 0, p: 0, w: -1 });
    room.tick(TICK_DT);
    ticks++;
  }
  assert.equal(room.state, 'ended', `Partie beendet nach ${Math.round(ticks / 30)}s`);
  const end = transport.sent.find((m) => m.ev === 'matchEnd');
  assert.ok(end, 'matchEnd gesendet');
  const { winner, standings } = end.args[0];
  assert.ok(winner, 'Sieger vorhanden');
  assert.equal(standings.filter((s) => s.place === 1).length, 1, 'genau ein Platz 1');
  assert.equal(standings.length, 12);
  assert.equal(recorded.length, 1, 'Partie gespeichert');
  assert.ok(human.place >= 1);
  const kills = standings.reduce((a, s) => a + s.kills, 0);
  assert.ok(kills > 0, `Es gab Eliminierungen (${kills})`);
  assert.ok(transport.sent.some((m) => m.ev === 'state'), 'Snapshots gesendet');
});

test('Verbindungsabbruch während der Partie schließt Raum ohne Fehler', () => {
  const transport = fakeTransport();
  const room = new Room({ id: 'T-2', mode: 'multi', code: 'TEST', maxPlayers: 4, lobbyWait: 5, transport, db: null, log: silent, seed: 5 });
  room.addHuman('a', 'Anna', 'yuna');
  room.addHuman('b', 'Ben', 'kaito');
  assert.equal(room.startNow('b'), false, 'nur Host darf starten');
  assert.equal(room.startNow('a'), true);
  for (let i = 0; i < 4 * 30; i++) room.tick(TICK_DT);
  assert.equal(room.state, 'playing');
  assert.equal(room.players.size, 4);
  room.removeHuman('b', 'disconnect');
  assert.ok(transport.sent.some((m) => m.ev === 'feed' && m.args[0].cause === 'disconnect'));
  for (let i = 0; i < 60; i++) room.tick(TICK_DT);
  room.removeHuman('a', 'disconnect');
  assert.equal(room.state, 'closed');
});
