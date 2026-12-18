// Tests für Konten: Kennwort-Hash, Namensregeln, Sitzungen, Bremse gegen Durchprobieren,
// HTTP-Schnittstelle, Beitritt als Konto/Gast, Rangliste nur für Konten und das Löschskript.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import {
  checkUsername, checkPassword, nameKey, hashPassword, verifyPassword, newSessionToken, hashSessionToken,
  readCookie, sessionCookie, createAttemptLimiter, SESSION_COOKIE,
} from '../server/auth.js';
import { createAuthRouter } from '../server/authRoutes.js';
import { openDatabase } from '../server/db.js';
import { RoomManager } from '../server/game/RoomManager.js';
import { isGenericName } from '../server/game/validation.js';
import { resetPlayers } from '../scripts/reset-players.js';

const silent = { info() {}, warn() {}, error() {} };

function tempDb(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kumo-konto-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'test.db');
}

test('Kennwörter werden mit scrypt gehasht und geprüft', async () => {
  const h = await hashPassword('richtig-gut-1');
  assert.match(h, /^scrypt\$32768\$8\$1\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
  assert.ok(!h.includes('richtig-gut-1'), 'kein Klartext');
  assert.notEqual(await hashPassword('richtig-gut-1'), h, 'eigenes Salz je Hash');
  assert.equal(await verifyPassword('richtig-gut-1', h), true);
  assert.equal(await verifyPassword('richtig-gut-2', h), false);
  assert.equal(await verifyPassword('richtig-gut-1', 'kaputt'), false);
  assert.equal(await verifyPassword('x', 'scrypt$99999999$8$1$AA==$AA=='), false, 'überzogene Parameter abgelehnt');
});

test('Benutzernamen: Länge, Zeichen, reservierte Namen', () => {
  assert.equal(checkUsername('Felix').name, 'Felix');
  assert.equal(checkUsername('  Mia_2.0-x ').name, 'Mia_2.0-x');
  assert.equal(checkUsername('Jürgen').name, 'Jürgen');
  for (const bad of ['ab', 'x'.repeat(17), 'mit leer', 'böse<b>', '', null, 42]) assert.ok(checkUsername(bad).error, String(bad));
  for (const reserved of ['Spieler1234', 'spieler9', 'Player1234', 'player7', 'Gast', 'gast12', 'Guest', 'guest3', 'Admin', 'Haruto']) {
    assert.match(checkUsername(reserved).error, /reserved/, reserved);
  }
  assert.equal(nameKey('FELIX'), nameKey('felix'));
  assert.ok(checkPassword('1234567').error);
  assert.equal(checkPassword('12345678').password, '12345678');
  assert.ok(checkPassword('x'.repeat(129)).error);
});

test('Sitzungstoken und Cookie', () => {
  const tok = newSessionToken();
  assert.match(tok, /^[A-Za-z0-9_-]{43}$/);
  assert.match(hashSessionToken(tok), /^[a-f0-9]{64}$/);
  assert.equal(hashSessionToken('zu-kurz'), null);
  assert.equal(hashSessionToken(undefined), null);
  assert.equal(readCookie(`a=1; ${SESSION_COOKIE}=${tok}; b=2`, SESSION_COOKIE), tok);
  assert.equal(readCookie('a=1', SESSION_COOKIE), null);
  const c = sessionCookie(tok, { secure: true, maxAgeMs: 30 * 24 * 3600 * 1000 });
  for (const part of ['HttpOnly', 'SameSite=Strict', 'Secure', 'Path=/', 'Max-Age=2592000']) assert.ok(c.includes(part), part);
  assert.ok(!sessionCookie(tok, { secure: false, maxAgeMs: null }).includes('Max-Age'), 'ohne „angemeldet bleiben“: Sitzungs-Cookie');
});

test('Bremse sperrt nach zu vielen Fehlversuchen bis zum Fensterende', () => {
  let now = 0;
  const l = createAttemptLimiter({ windowMs: 60000, max: 3, now: () => now });
  for (let i = 0; i < 3; i++) {
    assert.equal(l.blockedFor('a'), 0);
    l.fail('a');
  }
  assert.equal(l.blockedFor('a'), 60);
  assert.equal(l.blockedFor('b'), 0, 'andere Schlüssel frei');
  now = 30000;
  assert.equal(l.blockedFor('a'), 30);
  now = 60000;
  assert.equal(l.blockedFor('a'), 0, 'nach dem Fenster wieder frei');
  l.fail('a');
  l.reset('a');
  assert.equal(l.blockedFor('a'), 0);
  l.stop();
});

test('Datenbank: Konten eindeutig, Sitzungen laufen ab', async (t) => {
  const db = await openDatabase(tempDb(t), silent);
  t.after(() => db.close());
  const a = db.createAccount('Felix', nameKey('Felix'), 'scrypt$x');
  assert.ok(a.id > 0);
  assert.equal(db.createAccount('FELIX', nameKey('FELIX'), 'scrypt$y').error, 'taken');
  assert.equal(db.accountByName(nameKey('felix')).name, 'Felix');
  const tok = hashSessionToken(newSessionToken());
  assert.equal(db.createSession(tok, a.id, Date.now() + 60000), true);
  assert.deepEqual({ ...db.sessionAccount(tok) }, { id: a.id, name: 'Felix' });
  const old = hashSessionToken(newSessionToken());
  db.createSession(old, a.id, Date.now() - 1);
  assert.equal(db.sessionAccount(old), null, 'abgelaufen');
  assert.equal(db.purgeExpiredSessions(), 1);
  db.deleteSession(tok);
  assert.equal(db.sessionAccount(tok), null, 'abgemeldet');
  assert.equal(db.sessionAccount(null), null);
});

// Kleiner HTTP-Server mit der echten Schnittstelle
async function authServer(t, db, opts = {}) {
  const app = express();
  let ip = '203.0.113.1';
  const router = createAuthRouter({ db, requestIp: () => ip, log: silent, ...opts });
  app.use('/api/auth', router);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => {
    router.stop();
    server.close();
  });
  const port = server.address().port;
  // http.request statt fetch, weil fetch die Host-Kopfzeile nicht setzen lässt
  const call = (p, body, { cookie, origin = 'https://spiel.example.de', host = 'spiel.example.de' } = {}) => new Promise((resolve, reject) => {
    const headers = { 'Content-Type': 'application/json', Host: host };
    if (origin) headers.Origin = origin;
    if (cookie) headers.Cookie = cookie;
    const payload = body === undefined ? null : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, path: `/api/auth/${p}`, method: payload === null ? 'GET' : 'POST', headers }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { text += c; });
      res.on('end', () => {
        const setCookie = res.headers['set-cookie']?.[0] || null;
        resolve({ status: res.statusCode, data: JSON.parse(text), cookie: setCookie ? setCookie.split(';')[0] : null, setCookie });
      });
    });
    req.on('error', reject);
    req.end(payload ?? undefined);
  });
  return { call, setIp: (v) => { ip = v; } };
}

test('HTTP: registrieren, anmelden, abmelden', async (t) => {
  const db = await openDatabase(tempDb(t), silent);
  t.after(() => db.close());
  const { call } = await authServer(t, db);

  const reg = await call('register', { name: 'Felix', password: 'geheim123', remember: true });
  assert.equal(reg.status, 201);
  assert.equal(reg.data.account.name, 'Felix');
  assert.match(reg.setCookie, /HttpOnly/);
  assert.match(reg.setCookie, /Secure/, 'Seite läuft über HTTPS (Origin)');
  assert.match(reg.setCookie, /Max-Age=2592000/);
  const me = await call('me', undefined, { cookie: reg.cookie });
  assert.equal(me.data.account.name, 'Felix');

  const dup = await call('register', { name: 'felix', password: 'anderes123' });
  assert.equal(dup.status, 409);
  assert.equal(dup.data.field, 'name');
  assert.match(dup.data.error, /already taken/);

  assert.equal((await call('register', { name: 'Neu', password: 'kurz' })).data.field, 'password');
  assert.equal((await call('register', { name: 'Spieler1234', password: 'langgenug' })).status, 400);

  const wrong = await call('login', { name: 'Felix', password: 'falsch123' });
  assert.equal(wrong.status, 401);
  assert.match(wrong.data.error, /Wrong username or password/);
  const unknown = await call('login', { name: 'Niemand99', password: 'falsch123' });
  assert.equal(unknown.data.error, wrong.data.error, 'unbekannter Name verrät nichts');

  const good = await call('login', { name: 'FELIX', password: 'geheim123', remember: false });
  assert.equal(good.status, 200);
  assert.equal(good.data.account.name, 'Felix', 'Schreibweise des Kontos');
  assert.ok(!good.setCookie.includes('Max-Age'), 'ohne „angemeldet bleiben“');

  const out = await call('logout', {}, { cookie: good.cookie });
  assert.equal(out.status, 200);
  assert.match(out.setCookie, /Max-Age=0/);
  assert.equal((await call('me', undefined, { cookie: good.cookie })).data.account, null, 'Sitzung serverseitig gelöscht');
  assert.equal((await call('me', undefined, { cookie: reg.cookie })).data.account.name, 'Felix', 'andere Sitzung bleibt');
});

test('HTTP: fremde Seiten und falsche Formate werden abgelehnt', async (t) => {
  const db = await openDatabase(tempDb(t), silent);
  t.after(() => db.close());
  const { call } = await authServer(t, db);
  const evil = await call('register', { name: 'Opfer', password: 'geheim123' }, { origin: 'https://boese.example' });
  assert.equal(evil.status, 403);
  assert.equal(db.accountByName(nameKey('Opfer')), null);
  const huge = await call('login', { name: 'x', password: 'y'.repeat(5000) });
  assert.equal(huge.status, 400, 'zu große Anfrage');
  const wrongHost = await call('login', { name: 'x', password: 'y' }, { origin: 'https://spiel.example.de', host: 'anders.example' });
  assert.equal(wrongHost.status, 403);
});

test('HTTP: Durchprobieren wird gebremst (je Name und je Adresse)', async (t) => {
  const db = await openDatabase(tempDb(t), silent);
  t.after(() => db.close());
  const { call, setIp } = await authServer(t, db, { limits: { loginName: 3, loginIp: 5, registerIp: 3 } });
  await call('register', { name: 'Mika', password: 'richtig123' });
  for (let i = 0; i < 3; i++) assert.equal((await call('login', { name: 'Mika', password: `falsch${i}xx` })).status, 401);
  const locked = await call('login', { name: 'mika', password: 'richtig123' });
  assert.equal(locked.status, 429, 'auch das richtige Kennwort wird während der Sperre abgelehnt');
  assert.match(locked.data.error, /Too many failed attempts/);

  // Eine Adresse probiert viele Namen durch
  setIp('198.51.100.7');
  for (let i = 0; i < 5; i++) await call('login', { name: `Name${i}x`, password: 'irgendwas1' });
  assert.equal((await call('login', { name: 'Anderer', password: 'irgendwas1' })).status, 429);
  setIp('198.51.100.8');
  assert.equal((await call('login', { name: 'Anderer', password: 'irgendwas1' })).status, 401, 'andere Adresse nicht betroffen');

  // Registrieren: höchstens 3 Versuche je Adresse
  setIp('198.51.100.9');
  for (let i = 0; i < 3; i++) assert.equal((await call('register', { name: `Neu${i}abc`, password: 'geheim123' })).status, 201);
  assert.equal((await call('register', { name: 'Neu9abc', password: 'geheim123' })).status, 429);

  // Ohne echte Adresse (Proxy ohne TRUST_PROXY) keine Adresssperre, sonst träfe sie alle
  setIp('127.0.0.1');
  for (let i = 0; i < 6; i++) await call('login', { name: `Lokal${i}x`, password: 'irgendwas1' });
  assert.equal((await call('login', { name: 'Lokal9x', password: 'irgendwas1' })).status, 401);
});

test('HTTP: ohne Datenbank gibt es nur Gäste', async (t) => {
  const db = { available: false, sessionAccount: () => null };
  const { call } = await authServer(t, db);
  const r = await call('register', { name: 'Felix', password: 'geheim123' });
  assert.equal(r.status, 503);
  assert.match(r.data.error, /guest/);
  assert.equal((await call('me')).data.account, null);
});

function fakeSocket(id, data) {
  return { id, data: { ip: `10.0.0.${id.length}`, ...data }, join() {}, leave() {} };
}

test('Beitritt: Konto spielt unter Kontonamen, Gast unter Standardnamen', async (t) => {
  const db = await openDatabase(tempDb(t), silent);
  t.after(() => db.close());
  const acc = db.createAccount('Felix', nameKey('Felix'), 'scrypt$x');
  const tok = hashSessionToken(newSessionToken());
  db.createSession(tok, acc.id, Date.now() + 60000);
  const m = new RoomManager({ io: null, db, log: silent, config: { lobbyWaitSeconds: 30, maxRooms: 40, maxRoomsPerIp: 3 } });

  const me = m.join(fakeSocket('a', { sessionHash: tok, guestName: 'Spieler1111' }), { mode: 'single', name: 'Hacker' });
  assert.equal(me.ok, true);
  assert.equal(me.name, 'Felix');
  assert.equal(me.guest, false);

  const g = m.join(fakeSocket('bb', { guestName: 'Spieler2222' }), { mode: 'single', name: 'Felix' });
  assert.equal(g.name, 'Spieler2222', 'Gäste können keinen Namen wählen');
  assert.equal(g.guest, true);

  const bare = m.join(fakeSocket('ccc', {}), { mode: 'single' });
  assert.ok(isGenericName(bare.name));

  db.deleteSession(tok);
  const expired = m.join(fakeSocket('dddd', { sessionHash: tok, guestName: 'Spieler3333' }), { mode: 'single' });
  assert.equal(expired.name, 'Spieler3333', 'abgemeldet = Gast');
  assert.equal(expired.guest, true);
});

test('Rangliste zählt nur Konten', async (t) => {
  const db = await openDatabase(tempDb(t), silent);
  t.after(() => db.close());
  const acc = db.createAccount('Felix', nameKey('Felix'), 'scrypt$x');
  db.recordMatch({
    roomId: 'R', mode: 'multi', seed: 1, startedAt: 'a', endedAt: 'b', duration: 60, winner: 'Felix(2)', winnerIsBot: false,
    participants: [
      { name: 'Felix(2)', character: 'aiko', isBot: false, place: 1, kills: 4, damage: 300, accountId: acc.id, accountName: 'Felix' },
      { name: 'Spieler4821', character: 'ren', isBot: false, place: 2, kills: 2, damage: 100, accountId: null },
      { name: 'Haruto', character: 'ren', isBot: true, place: 3, kills: 1, damage: 50 },
    ],
  });
  const board = db.leaderboard(10);
  assert.deepEqual(board.map((r) => r.name), ['Felix'], 'Gast und Bot fehlen, Kontoname statt Anzeigename');
  assert.equal(board[0].wins, 1);
  assert.equal(db.recentMatches(5).length, 1);
});

test('Neues Konto übernimmt keine alten Werte unter demselben Namen', async (t) => {
  const db = await openDatabase(tempDb(t), silent);
  t.after(() => db.close());
  const old = db.createAccount('Alt', nameKey('Alt'), 'scrypt$x');
  db.recordMatch({
    roomId: 'R', mode: 'single', seed: 1, startedAt: 'a', endedAt: 'b', duration: 60, winner: 'Kaito', winnerIsBot: false,
    participants: [{ name: 'Kaito', character: 'aiko', isBot: false, place: 1, kills: 9, damage: 900, accountId: old.id, accountName: 'Kaito' }],
  });
  assert.equal(db.playerStats('Kaito').kills, 9);
  db.createAccount('kaito', nameKey('kaito'), 'scrypt$y');
  assert.equal(db.playerStats('Kaito'), null);
});

test('Löschskript: sichert zuerst, leert Rangliste und Namensbindung, Partien bleiben', async (t) => {
  const file = tempDb(t);
  const db = await openDatabase(file, silent);
  const acc = db.createAccount('Felix', nameKey('Felix'), 'scrypt$x');
  db.recordMatch({
    roomId: 'R', mode: 'single', seed: 1, startedAt: 'a', endedAt: 'b', duration: 60, winner: 'Felix', winnerIsBot: false,
    participants: [{ name: 'Felix', character: 'aiko', isBot: false, place: 1, kills: 3, damage: 200, accountId: acc.id, accountName: 'Felix' }],
  });
  db.close();
  const Database = (await import('better-sqlite3')).default;
  const raw = new Database(file);
  raw.prepare("INSERT INTO name_owners (name, key_hash, claimed_at) VALUES ('Mika', 'x', 'y')").run();
  raw.prepare("INSERT INTO player_stats (name, matches) VALUES ('Mika', 4)").run();
  raw.close();

  const dry = await resetPlayers(file, { dryRun: true, log() {} });
  assert.equal(dry.backup, null);
  const res = await resetPlayers(file, { log() {} });
  assert.deepEqual(res.deleted, { stats: 2, owners: 1 });
  assert.equal(res.kept.matches, 1);
  assert.ok(fs.existsSync(res.backup));

  const check = new Database(file, { readonly: true });
  assert.equal(check.prepare('SELECT COUNT(*) AS n FROM player_stats').get().n, 0);
  assert.equal(check.prepare('SELECT COUNT(*) AS n FROM name_owners').get().n, 0);
  assert.equal(check.prepare('SELECT COUNT(*) AS n FROM matches').get().n, 1);
  assert.equal(check.prepare('SELECT COUNT(*) AS n FROM accounts').get().n, 1, 'Konten bleiben');
  check.close();
  const backup = new Database(res.backup, { readonly: true });
  assert.equal(backup.prepare('SELECT COUNT(*) AS n FROM player_stats').get().n, 2, 'Sicherung enthält die alten Werte');
  backup.close();

  await assert.rejects(resetPlayers(path.join(path.dirname(file), 'fehlt.db'), { log() {} }), /nicht gefunden/);
});
