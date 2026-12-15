// Tests für die Sicherheitskorrekturen aus dem Audit (SEC-001 bis SEC-004 und niedrige Funde).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveClientIp, originAllowed, sanitizeDeviceKey, hashDeviceKey, createRateLimiter } from '../server/security.js';
import { RoomManager } from '../server/game/RoomManager.js';
import { Room } from '../server/game/Room.js';
import { TICK_DT } from '../shared/constants.js';
import { PROTOCOL_VERSION } from '../shared/constants.js';

const silent = { info() {}, warn() {}, error() {} };

test('SEC-001: Client-Adresse hinter dem Proxy ist nicht fälschbar', () => {
  const proxy = { trustProxy: true, trustedProxies: [] };
  // Nginx hängt die echte Adresse hinten an; vorne steht, was der Client selbst geschickt hat
  assert.equal(resolveClientIp('127.0.0.1', { 'x-forwarded-for': '6.6.6.6, 203.0.113.7' }, proxy), '203.0.113.7');
  assert.equal(resolveClientIp('::ffff:127.0.0.1', { 'x-forwarded-for': '203.0.113.7' }, proxy), '203.0.113.7');
  // Direkte Verbindung (nicht vom Proxy): Kopfzeilen werden ignoriert
  assert.equal(resolveClientIp('198.51.100.9', { 'x-forwarded-for': '1.2.3.4' }, proxy), '198.51.100.9');
  // Ohne TRUST_PROXY zählt immer die Verbindungsadresse
  assert.equal(resolveClientIp('127.0.0.1', { 'x-forwarded-for': '1.2.3.4' }, { trustProxy: false }), '127.0.0.1');
  // Zusätzlich vertrauter Proxy
  assert.equal(resolveClientIp('10.0.0.5', { 'x-forwarded-for': '9.9.9.9, 203.0.113.8' }, { trustProxy: true, trustedProxies: ['10.0.0.5'] }), '203.0.113.8');
  // X-Real-IP als Ersatz
  assert.equal(resolveClientIp('127.0.0.1', { 'x-real-ip': '203.0.113.9' }, proxy), '203.0.113.9');
});

test('Herkunftsprüfung lässt nur die eigene Seite zu', () => {
  assert.equal(originAllowed({ host: 'spiel.example.de', origin: 'https://spiel.example.de' }), true);
  assert.equal(originAllowed({ host: 'localhost:3000', origin: 'http://localhost:5173' }), true, 'Vite-Entwicklung');
  assert.equal(originAllowed({ host: 'spiel.example.de', origin: 'https://boese.example' }), false);
  assert.equal(originAllowed({ host: 'spiel.example.de' }), true, 'ohne Origin (kein Browser)');
  assert.equal(originAllowed({ host: 'a.de', origin: 'https://b.de' }, ['https://b.de']), true, 'ausdrücklich erlaubt');
  assert.equal(originAllowed({ host: 'a.de', origin: 'null' }), false);
});

test('Geräteschlüssel werden geprüft und nur gehasht verwendet', () => {
  assert.equal(sanitizeDeviceKey('zz'), null);
  assert.equal(sanitizeDeviceKey('<script>'), null);
  const key = 'a'.repeat(40);
  assert.equal(sanitizeDeviceKey(key), key);
  assert.match(hashDeviceKey(key), /^[a-f0-9]{64}$/);
  assert.notEqual(hashDeviceKey(key), key);
  assert.equal(hashDeviceKey(null), null);
});

test('API-Ratenlimit antwortet mit 429 nach zu vielen Anfragen', () => {
  const limiter = createRateLimiter({ windowMs: 60000, max: 3, getIp: (req) => req.ip });
  let passed = 0;
  let status = 0;
  const res = { setHeader() {}, status(code) { status = code; return { json() {} }; } };
  for (let i = 0; i < 5; i++) limiter({ ip: '1.1.1.1' }, res, () => passed++);
  limiter({ ip: '2.2.2.2' }, res, () => passed++);
  limiter.stop();
  assert.equal(passed, 4, '3 von 1.1.1.1 + 1 von 2.2.2.2');
  assert.equal(status, 429);
});

function fakeSocket(id, ip) {
  return { id, data: { ip }, join() {}, leave() {} };
}

function makeManager(db = null, extra = {}) {
  return new RoomManager({
    io: null,
    db,
    log: silent,
    config: { maxPlayers: 12, lobbyWaitSeconds: 30, maxRooms: 40, maxRoomsPerIp: 3, ...extra },
  });
}

test('SEC-002: Eine Adresse kann nicht alle Räume belegen', () => {
  const m = makeManager();
  let ok = 0;
  let lastError = '';
  for (let i = 0; i < 10; i++) {
    const r = m.join(fakeSocket(`s${i}`, '6.6.6.6'), { mode: 'single', name: `Angreifer${i}`, protocol: PROTOCOL_VERSION });
    if (r.ok) ok++;
    else lastError = r.error;
  }
  assert.equal(ok, 3, 'höchstens MAX_ROOMS_PER_IP Räume');
  assert.match(lastError, /zu viele Partien/);
  const honest = m.join(fakeSocket('h', '203.0.113.50'), { mode: 'single', name: 'Ehrlich' });
  assert.equal(honest.ok, true, 'andere Spieler kommen weiter rein');
  // Einem bestehenden Mehrspielerraum beitreten zählt nicht als neuer Raum
  const host = m.join(fakeSocket('m1', '7.7.7.7'), { mode: 'multi', name: 'Host', code: 'TEAM1' });
  assert.equal(host.ok, true);
  const guest = m.join(fakeSocket('g1', '6.6.6.6'), { mode: 'multi', name: 'Gast', code: 'TEAM1' });
  assert.equal(guest.ok, true);
});

test('SEC-004: Namen gehören dem Gerät, das sie zuerst gewertet hat', () => {
  const owners = new Map();
  const db = { nameOwner: (n) => owners.get(n.toLowerCase()) || null, recordMatch() {} };
  owners.set('mika', hashDeviceKey('b'.repeat(40)));
  const m = makeManager(db);
  const thief = m.join(fakeSocket('t', '1.1.1.1'), { mode: 'single', name: 'Mika', key: 'c'.repeat(40) });
  assert.equal(thief.ok, false);
  assert.match(thief.error, /gehört bereits/);
  const noKey = m.join(fakeSocket('n', '1.1.1.2'), { mode: 'single', name: 'Mika' });
  assert.equal(noKey.ok, false, 'ohne Schlüssel auch nicht');
  const owner = m.join(fakeSocket('o', '1.1.1.3'), { mode: 'single', name: 'Mika', key: 'b'.repeat(40) });
  assert.equal(owner.ok, true, 'der Besitzer darf');
  const free = m.join(fakeSocket('f', '1.1.1.4'), { mode: 'single', name: 'Neu', key: 'c'.repeat(40) });
  assert.equal(free.ok, true, 'freie Namen sind frei');
});

test('SEC-003: Gegner hinter Deckung oder weit weg werden nicht übertragen', () => {
  const sent = [];
  const transport = { toRoom() {}, toSocket: (sid, ev, common) => { if (ev === 'state') sent.push(common); }, leaveRoom() {} };
  const room = new Room({ id: 'V', mode: 'single', code: null, maxPlayers: 12, lobbyWait: 30, transport, db: null, log: silent, seed: 4242 });
  room.addHuman('s', 'Sicht', 'aiko');
  for (let i = 0; i < 4 * 30 && room.state !== 'playing'; i++) room.tick(TICK_DT);
  assert.equal(room.state, 'playing');
  const me = [...room.players.values()].find((p) => !p.isBot);
  const others = [...room.players.values()].filter((p) => p.isBot);
  // Alle landen lassen und künstlich positionieren
  for (const p of room.players.values()) {
    p.gliding = false;
    p.onGround = true;
  }
  me.x = 0; me.z = 0; me.y = room.world.heightAt(0, 0);
  const far = others[0];
  far.x = 0; far.z = 280; far.y = room.world.heightAt(0, 280);
  const near = others[1];
  near.x = 5; near.z = 5; near.y = room.world.heightAt(5, 5);
  room.time += 10;
  sent.length = 0;
  room.sendSnapshot();
  const snap = sent[0];
  const ids = new Set(snap.p.map((e) => e[0]));
  assert.ok(ids.has(me.id), 'eigene Figur ist enthalten');
  assert.ok(ids.has(near.id), 'nahe Gegner sind enthalten');
  assert.ok(!ids.has(far.id), 'Gegner außerhalb der Sichtweite fehlen');
  assert.equal(snap.r.length, room.players.size, 'Status aller Spieler bleibt bekannt');
  // Zuschauer sehen alle
  me.alive = false;
  sent.length = 0;
  room.sendSnapshot();
  assert.equal(sent[0].p.length, room.players.size);
});

test('SEC-004: Die Datenbank bindet Namen beim ersten gewerteten Spiel', async () => {
  const { openDatabase } = await import('../server/db.js');
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'kumo-db-'));
  const db = await openDatabase(join(dir, 'test.db'), silent);
  try {
    assert.equal(db.available, true);
    const owner = hashDeviceKey('d'.repeat(40));
    const thief = hashDeviceKey('e'.repeat(40));
    const match = (keyHash, kills) => ({
      roomId: 'X', mode: 'single', seed: 1, startedAt: 'a', endedAt: 'b', duration: 60, winner: 'Bot', winnerIsBot: true,
      participants: [{ name: 'Mika', character: 'aiko', isBot: false, place: 2, kills, damage: 10, keyHash }],
    });
    assert.equal(db.nameOwner('Mika'), null);
    db.recordMatch(match(owner, 3));
    assert.equal(db.nameOwner('mika'), owner, 'Name gehört jetzt dem ersten Gerät (Groß/Klein egal)');
    db.recordMatch(match(thief, 50));
    assert.equal(db.playerStats('Mika').kills, 3, 'fremdes Gerät sammelt keine Punkte');
    db.recordMatch(match(owner, 2));
    assert.equal(db.playerStats('Mika').kills, 5);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
