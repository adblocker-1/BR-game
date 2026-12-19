// Tests für 1.54.0: Statusseite (/api/status, /api/ping, /api/regions), Admin-Panel (/api/admin),
// Sperren (Konto und Adresse), Event-Override, Regionsliste und Ping-Stufen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import { openDatabase } from '../server/db.js';
import { nameKey, newSessionToken, hashSessionToken } from '../server/auth.js';
import { createAuthRouter } from '../server/authRoutes.js';
import { RoomManager } from '../server/game/RoomManager.js';
import { StatusMonitor, loadLevel, sanitizeNotice } from '../server/status.js';
import { createAdmin, makePasswordCheck, sanitizeBanRequest, adminCookie, banMessage, ADMIN_COOKIE } from '../server/admin.js';
import { IP_BAN_MAX_DAYS } from '../server/adminStore.js';
import { createSecurityHeaders } from '../server/security.js';
import { parseRegions, pingQuality, robustPing, cleanOrigin } from '../shared/regions.js';
import { scheduleWithOverride, sanitizeOverride, eventSchedule, OVERRIDE_MAX_HOURS } from '../shared/events.js';
import { fromBerlin } from '../shared/calendar.js';
import { CHANGELOG } from '../client/src/changelog.js';

const silent = { info() {}, warn() {}, error() {} };
const PASSWORD = 'sehr-geheim-und-lang';
const H = 3600e3;

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kumo-admin-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// ---------- Regionen und Ping ----------

test('Regionsliste: eigene Region zuerst, fehlerhafte Einträge übersprungen', () => {
  const { regions, errors } = parseRegions(
    'eu|Europe (Spain)|https://kumo.example.de/ignored?x=1, us|North America|https://us.example.de, bad id|x|https://a.de, as|Asia|javascript:alert(1), us|Doppelt|https://b.de, jp|Japan|https://user:pw@jp.de',
    { id: 'eu', name: '' },
  );
  assert.deepEqual(regions.map((r) => r.id), ['eu', 'us']);
  assert.equal(regions[0].self, true);
  assert.equal(regions[0].url, '');
  assert.equal(regions[0].name, 'Europe (Spain)', 'Name aus der Liste ergänzt REGION_NAME');
  assert.equal(regions[1].url, 'https://us.example.de');
  assert.equal(errors.length, 4);
  // Ohne REGIONS: nur dieser Server, lesbarer Name aus dem Kürzel
  const solo = parseRegions('', { id: 'eu' });
  assert.deepEqual(solo.regions, [{ id: 'eu', name: 'Europe', url: '', self: true }]);
  assert.equal(parseRegions(undefined, { id: 'EU', name: 'Frankfurt <b>' }).regions[0].name, 'Frankfurt b');
  assert.equal(cleanOrigin('ftp://x.de'), null);
  assert.equal(cleanOrigin('https://x.de:8443/a/b'), 'https://x.de:8443');
});

test('Ping-Stufen und robuste Messung', () => {
  assert.equal(pingQuality(20), 'good');
  assert.equal(pingQuality(90), 'ok');
  assert.equal(pingQuality(300), 'bad');
  assert.equal(pingQuality(null), 'none');
  assert.equal(robustPing([]), null);
  assert.equal(robustPing([30, 32, 400, 500]), 31, 'Ausreißer zählen nicht');
  assert.equal(robustPing([null, 50]), 50);
});

// ---------- Event-Override ----------

test('Event-Override: Admin-Event, gestoppte Events, Ablauf und Grenzen', () => {
  const wed = fromBerlin(2026, 12, 23, 12); // Mittwoch, kein Wochenend-Event
  assert.equal(eventSchedule(wed).current, null);
  const forced = scheduleWithOverride(wed, { id: 'tdm', from: wed, until: wed + 2 * H });
  assert.equal(forced.current.id, 'tdm');
  assert.equal(forced.current.forced, true);
  assert.equal(forced.current.end, wed + 2 * H);
  assert.equal(forced.next.id, eventSchedule(wed).next.id, 'danach geht der Plan weiter');
  // Abgelaufen: wieder der Plan
  assert.equal(scheduleWithOverride(wed + 3 * H, { id: 'tdm', from: wed, until: wed + 2 * H }).current, null);
  // Am Wochenende stoppen: kein Event, danach der Rest des Wochenendes
  const sat = fromBerlin(2026, 12, 19, 20);
  const planned = eventSchedule(sat).current;
  assert.ok(planned);
  const stopped = scheduleWithOverride(sat, { id: 'none', from: sat, until: sat + H });
  assert.equal(stopped.current, null);
  assert.equal(stopped.stopped.until, sat + H);
  assert.equal(stopped.next.id, planned.id);
  assert.equal(stopped.next.start, sat + H);
  // Ungültig
  assert.equal(sanitizeOverride({ id: 'quatsch', from: wed, until: wed + H }, wed), null);
  assert.equal(sanitizeOverride({ id: 'tdm', from: wed, until: wed + (OVERRIDE_MAX_HOURS + 1) * H }, wed), null);
  assert.equal(sanitizeOverride({ id: 'tdm', from: wed + H, until: wed }, wed), null);
});

test('Matchmaking folgt dem Override', () => {
  const wed = fromBerlin(2026, 12, 23, 12);
  const m = new RoomManager({ io: null, db: null, log: silent, config: { lobbyWaitSeconds: 30, maxRooms: 40, maxRoomsPerIp: 9 }, clock: () => wed });
  const sock = (id) => ({ id, data: { guestName: `Player${id}` }, join() {}, leave() {} });
  assert.equal(m.join(sock('a'), { mode: 'multi', event: 'rockets' }).ok, false);
  m.setEventOverride({ id: 'rockets', from: wed, until: wed + H });
  const ok = m.join(sock('b'), { mode: 'multi', event: 'rockets' });
  assert.equal(ok.ok, true);
  assert.equal(ok.event, 'rockets');
  assert.equal(m.join(sock('c'), { mode: 'single', event: 'snipers' }).ok, false, 'nur das gestartete Event');
  m.setEventOverride(null);
  assert.equal(m.join(sock('d'), { mode: 'multi', event: 'rockets' }).ok, false);
  // Stopp am Wochenende sperrt auch das geplante Event (private Lobbys gehen weiter)
  const sat = fromBerlin(2026, 12, 19, 20);
  const m2 = new RoomManager({ io: null, db: null, log: silent, config: { lobbyWaitSeconds: 30, maxRooms: 40, maxRoomsPerIp: 9 }, clock: () => sat });
  const planned = eventSchedule(sat).current.id;
  m2.setEventOverride({ id: 'none', from: sat, until: sat + H });
  assert.equal(m2.join(sock('e'), { mode: 'multi', event: planned }).ok, false);
  assert.equal(m2.join(sock('f'), { mode: 'multi', event: planned, private: true }).ok, true);
});

// ---------- Datenbank: Sperren ----------

test('Sperren: Konto, Adresse nur als Hash und höchstens 7 Tage, Aufheben, Sitzungen gelöscht', async (t) => {
  const dir = tempDir(t);
  const db = await openDatabase(path.join(dir, 'k.db'), silent);
  t.after(() => db.close());
  const a = db.createAccount('Mogler', nameKey('Mogler'), 'scrypt$x');
  const tok = hashSessionToken(newSessionToken());
  db.createSession(tok, a.id, Date.now() + H);
  assert.ok(db.sessionAccount(tok));
  const ban = db.admin.ban({ accountId: a.id, name: a.name, reason: 'Aimbot', hours: 0, ip: '198.51.100.7' });
  assert.equal(ban.active, true);
  assert.equal(ban.expiresAt, null, 'für immer');
  assert.ok(ban.ip);
  assert.ok(ban.ipUntil - Date.now() <= IP_BAN_MAX_DAYS * 24 * H + 1000, 'Adresse höchstens 7 Tage');
  assert.equal(db.sessionAccount(tok), null, 'Sitzungen des Kontos gelöscht');
  assert.equal(db.admin.activeBan({ accountId: a.id }).id, ban.id);
  assert.equal(db.admin.activeBan({ ip: '198.51.100.7' }).id, ban.id);
  assert.equal(db.admin.activeBan({ ip: '198.51.100.8' }), null);
  // Klartext-Adresse steht nirgends in der Datei
  db.close();
  const raw = fs.readFileSync(path.join(dir, 'k.db'));
  assert.equal(raw.includes(Buffer.from('198.51.100.7')), false);
  const db2 = await openDatabase(path.join(dir, 'k.db'), silent);
  t.after(() => db2.close());
  assert.equal(db2.admin.activeBan({ ip: '198.51.100.7' })?.id, ban.id, 'Schlüssel bleibt über Neustarts gleich');
  const lifted = db2.admin.unban(ban.id);
  assert.ok(lifted.liftedAt);
  assert.equal(db2.admin.activeBan({ accountId: a.id }), null);
  assert.equal(db2.admin.activeBan({ ip: '198.51.100.7' }), null);
  assert.equal(db2.admin.unban(ban.id), null, 'schon aufgehoben');
  // Befristete Sperre läuft ab
  const short = db2.admin.ban({ accountId: a.id, name: a.name, reason: 'Test', hours: 1 });
  assert.ok(short.expiresAt > Date.now());
  assert.match(banMessage(short), /until .* UTC\. Reason: Test/);
  assert.match(banMessage({ expiresAt: null, reason: 'x' }), /permanently/);
});

// ---------- Kleine Hilfen ----------

test('Admin-Hilfen: Passwortprüfung, Cookie, Sperranfrage, Hinweis, Last', () => {
  const check = makePasswordCheck(PASSWORD);
  assert.equal(check(PASSWORD), true);
  assert.equal(check(`${PASSWORD}x`), false);
  assert.equal(check(''), false);
  assert.equal(check(null), false);
  assert.equal(check('x'.repeat(600)), false);
  const c = adminCookie('abc', { secure: true });
  for (const part of ['Path=/api/admin', 'HttpOnly', 'SameSite=Strict', 'Secure']) assert.ok(c.includes(part), part);
  assert.ok(!adminCookie('abc', { secure: false }).includes('Secure'));
  assert.ok(sanitizeBanRequest({ hours: 5, reason: 'abc', name: 'x' }).error, 'nur feste Dauern');
  assert.ok(sanitizeBanRequest({ hours: 24, reason: 'a', name: 'x' }).error, 'Grund nötig');
  assert.ok(sanitizeBanRequest({ hours: 24, reason: 'abc' }).error, 'Ziel nötig');
  assert.deepEqual(sanitizeBanRequest({ hours: 0, reason: '  Cheat\n ing ', name: 'Mo', ip: 'yes' }), { hours: 0, reason: 'Cheat ing', name: 'Mo', socketId: null, ip: false });
  assert.equal(sanitizeNotice({ text: '  ' }), null);
  assert.equal(sanitizeNotice({ text: 'x'.repeat(400), level: 'evil' }).text.length, 280);
  assert.equal(sanitizeNotice({ text: 'Wartung', level: 'maintenance' }).level, 'maintenance');
  assert.equal(loadLevel({ avg: 1, p95: 2, samples: 10 }), 'ok');
  assert.equal(loadLevel({ avg: 10, p95: 20, samples: 10 }), 'busy');
  assert.equal(loadLevel({ avg: 20, p95: 30, samples: 10 }), 'overloaded');
});

test('CSP erlaubt die Ursprünge der anderen Regionen', () => {
  const headers = {};
  createSecurityHeaders({ connectOrigins: ['https://us.example.de', 'javascript:alert(1)', "https://x.de; script-src *"] })(
    { path: '/' }, { setHeader: (k, v) => { headers[k] = v; } }, () => {},
  );
  const csp = headers['Content-Security-Policy'];
  assert.match(csp, /connect-src 'self' ws: wss: blob: https:\/\/us\.example\.de;/);
  assert.ok(!csp.includes('javascript:'));
  assert.ok(!csp.includes('script-src *'));
});

// ---------- HTTP: Status und Admin ----------

// Socket.IO-Ersatz: Verbindungen mit Daten, emit/disconnect werden mitgeschrieben
function fakeIo() {
  const sockets = new Map();
  const sent = [];
  const io = {
    sockets: { sockets },
    engine: { get clientsCount() { return sockets.size; } },
    emit: (ev, d) => sent.push({ to: '*', ev, d }),
    to: (id) => ({ emit: (ev, d) => sent.push({ to: id, ev, d }) }),
    sent,
    add(id, data) {
      const s = {
        id, data: { guestName: `Player${id}`, ...data }, disconnected: false,
        emit: (ev, d) => sent.push({ to: id, ev, d }), join() {}, leave() {},
        disconnect() { this.disconnected = true; sockets.delete(id); },
      };
      sockets.set(id, s);
      return s;
    },
  };
  return io;
}

async function setup(t, { password = PASSWORD, allowIps = [], clock } = {}) {
  const dir = tempDir(t);
  const db = await openDatabase(path.join(dir, 'k.db'), silent);
  const io = fakeIo();
  const manager = new RoomManager({ io, db, log: silent, config: { lobbyWaitSeconds: 30, maxRooms: 40, maxRoomsPerIp: 9, anticheat: 'on' }, clock });
  const { regions } = parseRegions('', { id: 'eu', name: 'Europe (Spain)' });
  const status = new StatusMonitor({ manager, db, io, version: '1.54.0', protocol: 27, region: { id: 'eu', name: 'Europe (Spain)' }, regions });
  status.sample();
  let ip = '203.0.113.9';
  const requestIp = () => ip;
  const admin = createAdmin({ db, manager, io, status, requestIp, log: silent, config: { password, allowIps, allowedOrigins: [] } });
  const app = express();
  app.use('/api', status.router());
  app.use('/api/admin', admin.router);
  app.use('/api/auth', createAuthRouter({ db, requestIp, log: silent, banFor: (w) => admin.banFor(w), banMessage }));
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => {
    admin.stop();
    server.close();
    db.close();
  });
  const port = server.address().port;
  let cookie = null;
  const call = (p, body, { origin = 'https://spiel.example.de', host = 'spiel.example.de', withCookie = true } = {}) => new Promise((resolve, reject) => {
    const headers = { Host: host };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (origin) headers.Origin = origin;
    if (withCookie && cookie) headers.Cookie = cookie;
    const payload = body === undefined ? null : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, path: p, method: payload === null ? 'GET' : 'POST', headers }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { text += c; });
      res.on('end', () => {
        const sc = res.headers['set-cookie']?.[0] || null;
        if (sc && sc.startsWith(`${ADMIN_COOKIE}=`)) cookie = sc.split(';')[0];
        resolve({ status: res.statusCode, data: text ? JSON.parse(text) : null, headers: res.headers, setCookie: sc });
      });
    });
    req.on('error', reject);
    req.end(payload ?? undefined);
  });
  const login = () => call('/api/admin/login', { password: PASSWORD });
  return { db, io, manager, status, admin, call, login, setIp: (v) => { ip = v; }, dropCookie: () => { cookie = null; } };
}

test('Status: öffentlich, mit CORS, ohne Namen', async (t) => {
  const s = await setup(t);
  const a = s.db.createAccount('Geheimname', nameKey('Geheimname'), 'scrypt$x');
  s.io.add('x1', { accountId: a.id, accountName: a.name, ip: '203.0.113.50' });
  s.status.cache = null;
  const r = await s.call('/api/status');
  assert.equal(r.status, 200);
  assert.equal(r.headers['access-control-allow-origin'], '*');
  assert.equal(r.data.ok, true);
  assert.equal(r.data.version, '1.54.0');
  assert.equal(r.data.players.online, 1);
  assert.equal(r.data.region.name, 'Europe (Spain)');
  assert.ok(Array.isArray(r.data.services) && r.data.services.length === 4);
  assert.ok(r.data.tick, 'Rechenzeit');
  const text = JSON.stringify(r.data);
  assert.ok(!text.includes('Geheimname') && !text.includes('203.0.113.50'), 'keine Namen oder Adressen');
  const p = await s.call('/api/ping');
  assert.equal(p.data.region, 'eu');
  const g = await s.call('/api/regions');
  assert.equal(g.data.regions.length, 1);
});

test('Admin: ohne Passwort oder mit kurzem Passwort aus, ADMIN_IPS', async (t) => {
  for (const password of ['', 'kurz']) {
    const s = await setup(t, { password });
    assert.equal(s.admin.enabled, false);
    assert.equal((await s.call('/api/admin/me')).status, 404);
    assert.equal((await s.call('/api/admin/login', { password })).status, 404);
  }
  const s = await setup(t, { allowIps: ['198.51.100.1'] });
  assert.equal((await s.call('/api/admin/me')).status, 404, 'fremde Adresse sieht nichts');
  s.setIp('198.51.100.1');
  assert.equal((await s.call('/api/admin/me')).status, 200);
});

test('Admin: Anmeldung, Bremse, Origin-Prüfung, Abmelden', async (t) => {
  const s = await setup(t);
  assert.equal((await s.call('/api/admin/overview')).status, 401);
  // Fremde Seite darf nicht anmelden (CSRF)
  assert.equal((await s.call('/api/admin/login', { password: PASSWORD }, { origin: 'https://boese.example' })).status, 403);
  const ok = await s.login();
  assert.equal(ok.status, 200);
  assert.match(ok.setCookie, /^kumo_admin=[A-Za-z0-9_-]{43}; Path=\/api\/admin; HttpOnly; SameSite=Strict/);
  assert.match(ok.setCookie, /Secure/, 'HTTPS laut Origin');
  assert.equal((await s.call('/api/admin/me')).data.signedIn, true);
  const ov = await s.call('/api/admin/overview');
  assert.equal(ov.status, 200);
  assert.equal(ov.data.status.version, '1.54.0');
  assert.equal(ov.headers['cache-control'], 'no-store');
  // Ändernde Anfrage mit gültiger Sitzung, aber von fremder Seite
  assert.equal((await s.call('/api/admin/announce', { text: 'Hallo' }, { origin: 'https://boese.example' })).status, 403);
  await s.call('/api/admin/logout', {});
  assert.equal((await s.call('/api/admin/overview')).status, 401, 'Sitzung beendet');
  // Bremse: 5 Fehlversuche je Adresse
  s.dropCookie();
  s.setIp('203.0.113.77');
  for (let i = 0; i < 5; i++) assert.equal((await s.call('/api/admin/login', { password: `falsch${i}` })).status, 401);
  const blocked = await s.call('/api/admin/login', { password: PASSWORD });
  assert.equal(blocked.status, 429, 'auch das richtige Passwort wartet');
  s.setIp('203.0.113.78');
  assert.equal((await s.login()).status, 200, 'andere Adresse geht');
});

test('Admin: Sperre per Name trennt Verbindungen und verhindert Anmeldung', async (t) => {
  const s = await setup(t);
  await s.login();
  const reg = await s.call('/api/auth/register', { name: 'Mogler', password: 'passwort-123' });
  assert.equal(reg.status, 201);
  const acc = s.db.accountByName(nameKey('Mogler'));
  const sock = s.io.add('m1', { accountId: acc.id, accountName: 'Mogler', ip: '203.0.113.20' });
  assert.equal((await s.call('/api/admin/bans', { name: 'Unbekannt', hours: 24, reason: 'Test' })).status, 404);
  assert.equal((await s.call('/api/admin/bans', { name: 'Mogler', hours: 3, reason: 'Test' })).status, 400);
  const r = await s.call('/api/admin/bans', { name: 'mogler', hours: 24, reason: 'Aimbot', ip: true });
  assert.equal(r.status, 200);
  assert.equal(r.data.kicked, 1);
  assert.equal(r.data.ipBlocked, true, 'Adresse der verbundenen Person');
  const msg = s.io.sent.find((m) => m.to === 'm1' && m.ev === 'banned');
  assert.equal(msg.d.reason, 'Aimbot');
  await new Promise((res) => setTimeout(res, 80));
  assert.equal(sock.disconnected, true);
  // Anmelden geht nicht mehr, neue Konten von der Adresse auch nicht
  s.setIp('203.0.113.30');
  const login = await s.call('/api/auth/login', { name: 'Mogler', password: 'passwort-123' });
  assert.equal(login.status, 403);
  assert.match(login.data.error, /banned until .* Reason: Aimbot/);
  s.setIp('203.0.113.20');
  const again = await s.call('/api/auth/register', { name: 'Mogler2', password: 'passwort-123' });
  assert.equal(again.status, 403);
  assert.equal(s.admin.banFor({ ip: '203.0.113.20' })?.id, r.data.ban.id);
  assert.equal(s.admin.banFor({ ip: '127.0.0.1' }), null, 'Loopback (Proxy ohne echte Adresse) nie gesperrt');
  // Liste und Aufheben
  const list = await s.call('/api/admin/bans');
  assert.equal(list.data.bans[0].name, 'Mogler');
  const lift = await s.call(`/api/admin/bans/${r.data.ban.id}/lift`, {});
  assert.equal(lift.status, 200);
  s.setIp('203.0.113.30');
  assert.equal((await s.call('/api/auth/login', { name: 'Mogler', password: 'passwort-123' })).status, 200);
  // Protokoll
  const log = await s.call('/api/admin/log');
  assert.deepEqual(log.data.log.map((l) => l.action).slice(0, 3), ['unban', 'ban', 'login']);
});

test('Admin: Gast sperren nur mit Adresse, Kick aus der Partie, Raum schließen', async (t) => {
  const s = await setup(t);
  await s.login();
  const g = s.io.add('g1', { ip: '203.0.113.40' });
  const joined = s.manager.join(g, { mode: 'multi', map: 'kirschhof' });
  assert.equal(joined.ok, true);
  const ov = await s.call('/api/admin/overview');
  const room = ov.data.rooms.find((r) => r.id === joined.room);
  assert.equal(room.humans[0].socketId, 'g1');
  assert.equal(ov.data.online[0].where, 'lobby');
  assert.ok(!JSON.stringify(ov.data.online).includes('203.0.113.40'), 'Adressen werden nicht gezeigt');
  // Kick
  const kick = await s.call('/api/admin/kick', { socketId: 'g1', reason: 'AFK' });
  assert.equal(kick.status, 200);
  assert.ok(s.io.sent.some((m) => m.to === 'g1' && m.ev === 'roomClosed' && m.d.admin && /AFK/.test(m.d.reason)));
  assert.equal(s.manager.roomOf(g), null);
  assert.equal((await s.call('/api/admin/kick', { socketId: 'g1' })).status, 409, 'nicht mehr in einem Raum');
  // Gast ohne Adresssperre geht nicht
  assert.equal((await s.call('/api/admin/bans', { socketId: 'g1', hours: 24, reason: 'Cheat' })).status, 400);
  const ban = await s.call('/api/admin/bans', { socketId: 'g1', hours: 24, reason: 'Cheat', ip: true });
  assert.equal(ban.status, 200);
  assert.equal(ban.data.ban.accountId, null);
  assert.equal(ban.data.ban.name, 'Playerg1');
  assert.ok(s.admin.banFor({ ip: '203.0.113.40' }));
  // Raum schließen
  const h = s.io.add('h1', { ip: '203.0.113.41' });
  const j2 = s.manager.join(h, { mode: 'multi', map: 'kirschhof' });
  assert.equal((await s.call(`/api/admin/rooms/${j2.room}/close`, {})).status, 200);
  assert.equal(s.manager.rooms.has(j2.room), false);
  assert.equal((await s.call('/api/admin/rooms/M-nix/close', {})).status, 404);
});

test('Admin: Event starten/stoppen, Hinweis, Durchsage', async (t) => {
  const wed = fromBerlin(2026, 12, 23, 12);
  const s = await setup(t);
  await s.login();
  assert.equal((await s.call('/api/admin/event', { id: 'quatsch', hours: 2 })).status, 400);
  assert.equal((await s.call('/api/admin/event', { id: 'tdm', hours: 0 })).status, 400);
  assert.equal((await s.call('/api/admin/event', { id: 'tdm', hours: 100 })).status, 400);
  const ev = await s.call('/api/admin/event', { id: 'tdm', hours: 2 });
  assert.equal(ev.status, 200);
  assert.equal(ev.data.schedule.current.id, 'tdm');
  assert.equal(s.db.admin.getSetting('eventOverride').id, 'tdm', 'übersteht Neustarts');
  assert.ok(s.io.sent.some((m) => m.ev === 'eventsChanged'));
  s.status.cache = null;
  assert.equal((await s.call('/api/status')).data.event.current.name, 'Team Deathmatch');
  const back = await s.call('/api/admin/event', { id: null });
  assert.equal(back.data.override, null);
  assert.equal(s.db.admin.getSetting('eventOverride'), null);
  assert.ok(wed); // Plan selbst ist in eigenen Tests geprüft
  // Hinweis
  const n = await s.call('/api/admin/notice', { text: 'Wartung um 22 Uhr', level: 'maintenance' });
  assert.equal(n.data.notice.level, 'maintenance');
  s.status.cache = null;
  const st = await s.call('/api/status');
  assert.equal(st.data.notice.text, 'Wartung um 22 Uhr');
  assert.equal(st.data.state, 'degraded', 'Wartung zeigt die Statusseite an');
  assert.equal(s.db.admin.getSetting('notice').text, 'Wartung um 22 Uhr');
  assert.ok(s.io.sent.some((m) => m.ev === 'serverNotice' && m.d.text === 'Wartung um 22 Uhr'));
  await s.call('/api/admin/notice', { text: '' });
  assert.equal(s.status.notice, null);
  // Durchsage
  s.io.add('z1', {});
  assert.equal((await s.call('/api/admin/announce', { text: ' ' })).status, 400);
  const a = await s.call('/api/admin/announce', { text: 'Neustart in 5 Minuten' });
  assert.equal(a.data.reached, 1);
  assert.ok(s.io.sent.some((m) => m.to === '*' && m.ev === 'announcement' && m.d.text === 'Neustart in 5 Minuten'));
});

test('Admin: Anti-Cheat-Meldungen und Kontosuche', async (t) => {
  const s = await setup(t);
  await s.login();
  const a = s.db.createAccount('Zielwasser', nameKey('Zielwasser'), 'scrypt$x');
  s.db.anticheatReport({ roomId: 'M-1', map: 'tokio', mode: 'multi', accountId: a.id, name: 'Zielwasser', kind: 'snap', verdict: 'flagged', detail: { n: 9 } });
  s.db.anticheatReport({ roomId: 'M-2', map: 'tokio', mode: 'multi', accountId: a.id, name: 'Zielwasser', kind: 'accuracy', verdict: 'kicked', detail: { acc: 0.95 } });
  s.db.anticheatReport({ roomId: 'M-3', map: 'bergtal', mode: 'multi', accountId: null, name: 'Player1', kind: 'rate', verdict: 'kicked', detail: null });
  const all = await s.call('/api/admin/reports');
  assert.equal(all.data.reports.length, 3);
  assert.equal(all.data.summary[0].name, 'Zielwasser');
  assert.equal(all.data.summary[0].reports, 2);
  assert.equal(all.data.summary[0].kicks, 1);
  assert.equal((await s.call('/api/admin/reports?verdict=kicked')).data.reports.length, 2);
  assert.equal((await s.call('/api/admin/reports?name=ziel')).data.reports.length, 2);
  assert.equal((await s.call('/api/admin/reports?name=%25')).data.reports.length, 0, 'Platzhalter werden maskiert');
  const acc = await s.call('/api/admin/accounts?q=ZIEL');
  assert.equal(acc.data.accounts[0].name, 'Zielwasser');
  assert.equal(acc.data.accounts[0].cheatReports, 2);
  assert.equal(acc.data.accounts[0].ban, null);
});

test('Changelog 1.54.0 ist englisch und oben', () => {
  assert.equal(CHANGELOG[0].version, '1.54.0');
  assert.ok(CHANGELOG[0].changes.every((c) => !/[äöüß]/i.test(c.text)));
});

test('Statusverlauf wird verdichtet, Spitzen bleiben', async () => {
  const { compactHistory } = await import('../server/status.js');
  const h = Array.from({ length: 1440 }, (_, i) => ({ t: i, online: i === 700 ? 99 : 1, inMatch: 0 }));
  const c = compactHistory(h, 288);
  assert.equal(c.length, 288);
  assert.equal(Math.max(...c.map((p) => p[1])), 99);
  assert.equal(c[c.length - 1][0], 1439);
  assert.deepEqual(compactHistory([{ t: 1, online: 2, inMatch: 1 }], 288), [[1, 2, 1]]);
});
