// Community (1.53.0): Clans, Custom Games und Turniere, Freunden live zuschauen, Highlight-Clips.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TICK_DT } from '../shared/constants.js';
import { ZONE_PHASES, ZONE_MOVE } from '../shared/constants.js';
import {
  sanitizeClanTag, sanitizeClanName, reservedTag, clanPoints, withTag, canKick, CLAN_MAX_MEMBERS,
} from '../shared/clans.js';
import {
  sanitizeRules, isCustomRules, scaleZone, allowedWeapons, rulesSummary, placementPoints, seriesPoints, DEFAULT_RULES,
  WEAPON_GROUPS, sortSeriesTable,
} from '../shared/custom.js';
import { pickHighlight, clipQuery, parseClipQuery, CLIP_LEN, CLIP_MIN } from '../shared/clips.js';
import { Room } from '../server/game/Room.js';
import { RoomManager } from '../server/game/RoomManager.js';
import { Social } from '../server/social.js';
import { ClanService } from '../server/clanService.js';
import { openDatabase } from '../server/db.js';
import { nameKey } from '../server/auth.js';
import { CHANGELOG } from '../client/src/changelog.js';

const silent = { info() {}, warn() {}, error() {} };
const sock = (id, extra = {}) => ({ id, data: { ip: '10.9.0.1', guestName: `Guest${id}`, ...extra }, join() {}, leave() {}, emit() {} });

function tempDb(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kumo-community-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'test.sqlite');
}

function fakeTransport() {
  const sent = [];
  return {
    sent,
    toRoom: (room, ev, ...args) => sent.push({ to: room, ev, args }),
    toSocket: (sid, ev, ...args) => sent.push({ to: sid, ev, args }),
    leaveRoom: () => {},
  };
}

function makeRoom(opts = {}) {
  const transport = fakeTransport();
  const recorded = [];
  const room = new Room({
    id: 'R-1', mode: 'multi', code: 'ABCDEF', maxPlayers: 16, lobbyWait: 30, teamSize: 1, transport,
    db: { recordMatch: (m) => { recorded.push(m); return null; } }, log: silent, seed: 7, map: 'kirschhof', ...opts,
  });
  return { room, transport, recorded };
}

function manager(db = null) {
  return new RoomManager({ io: null, db, log: silent, config: { maxRooms: 50, maxRoomsPerIp: 20, lobbyWaitSeconds: 30 } });
}

function runUntilPlaying(room) {
  for (let i = 0; i < 30 * 60 && room.state !== 'playing'; i++) room.tick(TICK_DT);
  assert.equal(room.state, 'playing');
}

// ---------- Clans: Regeln ----------

test('Clan-Kürzel und -Name: säubern, reservierte Kürzel, Anzeige', () => {
  assert.equal(sanitizeClanTag(' kumo '), 'KUMO');
  assert.equal(sanitizeClanTag('A'), null, 'zu kurz');
  assert.equal(sanitizeClanTag('ABCDEF'), null, 'zu lang');
  assert.equal(sanitizeClanTag('AB-C'), null, 'nur A–Z und Ziffern');
  assert.equal(sanitizeClanTag('ÄÖ'), null);
  assert.equal(sanitizeClanTag(42), null);
  assert.ok(reservedTag('ADMIN') && reservedTag('BOT') && !reservedTag('FLX'));
  assert.equal(sanitizeClanName('  Wolken   Läufer '), 'Wolken Läufer');
  assert.equal(sanitizeClanName('ab'), null);
  assert.equal(sanitizeClanName('<script>'), null);
  assert.equal(sanitizeClanName('x'.repeat(25)), null);
  assert.equal(withTag('Felix', 'KUMO'), '[KUMO] Felix');
  assert.equal(withTag('Felix', null), 'Felix');
  assert.ok(canKick('owner', 'officer') && canKick('officer', 'member'));
  assert.ok(!canKick('officer', 'officer') && !canKick('member', 'member') && !canKick('owner', 'owner'));
});

test('Clan-Punkte: Platz und Ausschaltungen', () => {
  assert.equal(clanPoints({ place: 1, total: 50, kills: 0 }), 20);
  assert.equal(clanPoints({ place: 1, total: 50, kills: 6 }), 32);
  assert.equal(clanPoints({ place: 4, total: 50, kills: 0 }), 10, 'Top 10 %');
  assert.equal(clanPoints({ place: 12, total: 50, kills: 0 }), 6, 'Top 25 %');
  assert.equal(clanPoints({ place: 25, total: 50, kills: 0 }), 3, 'obere Hälfte');
  assert.equal(clanPoints({ place: 40, total: 50, kills: 1 }), 3, 'sonst 1 + 2');
  assert.equal(clanPoints({ place: 30, total: 50, kills: 40 }), 21, 'höchstens 20 für Ausschaltungen');
  assert.equal(clanPoints({ place: 2, total: 2, kills: 0 }), 10, 'kleine Partie: Platz 2 zählt als Top 10 %');
});

// ---------- Clans: Server ----------

async function clanSetup(t) {
  const db = await openDatabase(tempDb(t), silent);
  t.after(() => db.close());
  const accounts = {};
  for (const n of ['Felix', 'Mika', 'Ren', 'Yuna', 'Kai']) accounts[n] = db.createAccount(n, nameKey(n), 'scrypt$x');
  const sent = [];
  const mgr = manager(db);
  const social = new Social({ db, manager: mgr, log: silent, send: (sid, ev, data) => sent.push({ sid, ev, data }) });
  const clans = new ClanService({ db, social, log: silent });
  social.onPresence = (id) => clans.touchAccount(id);
  const connect = (id, name) => {
    const s = sock(id);
    const c = social.connect(s, name ? accounts[name] : null);
    return { s, c };
  };
  return { db, social, clans, sent, connect, mgr, accounts };
}

test('Clan: gründen, Kürzel belegt, einladen, beitreten, Chat, Rollen, entfernen, verlassen, auflösen', async (t) => {
  const { db, clans, sent, connect } = await clanSetup(t);
  const felix = connect('f', 'Felix');
  const mika = connect('m', 'Mika');
  const ren = connect('r', 'Ren');
  const guest = connect('g', null);
  assert.equal(clans.create(guest.c, { tag: 'GAST', name: 'Gäste' }).ok, false, 'nur mit Konto');
  assert.match(clans.create(felix.c, { tag: 'admin', name: 'Admins' }).error, /reserved/);
  assert.match(clans.create(felix.c, { tag: 'K', name: 'Kumo' }).error, /2–5/);
  const made = clans.create(felix.c, { tag: 'kumo', name: 'Cloud Walkers' });
  assert.ok(made.ok, made.error);
  assert.match(clans.create(felix.c, { tag: 'ZWEI', name: 'Zweiter' }).error, /already in a clan/);
  assert.match(clans.create(mika.c, { tag: 'KUMO', name: 'Andere' }).error, /taken/, 'Kürzel ohne Groß/Klein eindeutig');
  assert.match(clans.create(mika.c, { tag: 'CW', name: 'cloud walkers' }).error, /already exists/);
  let st = clans.payload(felix.c.account.id);
  assert.equal(st.clan.tag, 'KUMO');
  assert.equal(st.role, 'owner');
  assert.equal(st.clan.members[0].status, 'menu');

  // Einladen: nur Leitung/Offiziere, Doppelte, nicht vorhandene Namen
  sent.length = 0;
  assert.ok(clans.invite(felix.c, { name: 'mika' }).ok);
  assert.ok(sent.some((x) => x.sid === 'm' && x.ev === 'clan' && x.data.invites.length === 1), 'Mika sieht die Einladung');
  assert.ok(sent.some((x) => x.sid === 'm' && x.ev === 'social:notice'));
  assert.match(clans.invite(felix.c, { name: 'Mika' }).error, /already has an invite/);
  assert.equal(clans.invite(felix.c, { name: 'Niemand' }).ok, false);
  const inv = db.clanInvitesFor(mika.c.account.id)[0];
  assert.equal(inv.tag, 'KUMO');
  assert.equal(inv.from, 'Felix');
  assert.equal(clans.accept(ren.c, { id: inv.id }).ok, false, 'ohne Einladung');
  assert.ok(clans.accept(mika.c, { id: inv.id }).ok);
  assert.equal(db.clanInvitesFor(mika.c.account.id).length, 0);
  assert.match(clans.invite(mika.c, { name: 'Ren' }).error, /leader and officers/, 'Mitglieder laden nicht ein');

  // Chat: an alle Mitglieder, Verlauf bleibt
  sent.length = 0;
  assert.ok(clans.chat(mika.c, { text: '  gg  ' }).ok);
  const chat = sent.filter((x) => x.ev === 'chat' && x.data.ch === 'clan' && x.data.text === 'gg');
  assert.deepEqual(chat.map((x) => x.sid).sort(), ['f', 'm']);
  assert.equal(chat[0].data.tag, 'KUMO');
  assert.equal(clans.chat(ren.c, { text: 'hallo' }).ok, false, 'nicht im Clan');
  const hist = clans.history(felix.c).messages;
  assert.ok(hist.some((m) => m.name === 'Mika' && m.text === 'gg'));
  assert.ok(hist.some((m) => m.name === '' && /joined/.test(m.text)), 'Beitritt steht im Verlauf');

  // Rollen: Offizier darf einladen, aber keine Offiziere entfernen
  assert.ok(clans.setRole(felix.c, { name: 'Mika', role: 'officer' }).ok);
  assert.equal(clans.setRole(mika.c, { name: 'Felix', role: 'member' }).ok, false);
  assert.ok(clans.invite(mika.c, { name: 'Ren' }).ok);
  assert.ok(clans.accept(ren.c, { id: inv.id }).ok);
  assert.ok(clans.kick(mika.c, { name: 'Ren' }).ok, 'Offizier entfernt Mitglied');
  assert.equal(db.clanOf(ren.c.account.id), null);
  assert.equal(clans.kick(mika.c, { name: 'Felix' }).ok, false);

  // Leitung übergeben, dann verlassen: Clan bleibt mit neuer Leitung
  assert.ok(clans.setRole(felix.c, { name: 'Mika', role: 'owner' }).ok);
  assert.equal(db.clanOf(felix.c.account.id).role, 'officer');
  assert.equal(db.clanOf(mika.c.account.id).role, 'owner');
  assert.ok(clans.leave(mika.c).ok);
  assert.equal(db.clanOf(felix.c.account.id).role, 'owner', 'dienstälteste Person übernimmt');
  // Letzte Person geht: Clan aufgelöst, Kürzel wieder frei
  assert.match(clans.leave(felix.c).text, /disbanded/);
  assert.equal(db.topClans(10).length, 0);
  assert.ok(clans.create(ren.c, { tag: 'KUMO', name: 'Neu' }).ok);
});

test('Clan: voll, Einladung an Mitglied eines anderen Clans, Status im Clan', async (t) => {
  const { db, social, clans, sent, connect, accounts } = await clanSetup(t);
  const felix = connect('f', 'Felix');
  const yuna = connect('y', 'Yuna');
  clans.create(felix.c, { tag: 'AAA', name: 'Clan A' });
  clans.create(yuna.c, { tag: 'BBB', name: 'Clan B' });
  assert.match(clans.invite(felix.c, { name: 'Yuna' }).error, /another clan/);
  // Mitglied geht offline: Leitung bekommt den neuen Status
  const kai = connect('k', 'Kai');
  clans.invite(felix.c, { name: 'Kai' });
  clans.accept(kai.c, { id: db.clanOf(felix.c.account.id).id });
  sent.length = 0;
  social.disconnect(kai.s);
  const push = sent.filter((x) => x.sid === 'f' && x.ev === 'clan').pop();
  assert.equal(push.data.clan.members.find((m) => m.name === 'Kai').status, 'offline');
  // Voll: weitere Konten direkt in die Datenbank, dann ist kein Platz mehr
  const clanId = db.clanOf(felix.c.account.id).id;
  for (let i = 0; i < CLAN_MAX_MEMBERS - 2; i++) {
    const a = db.createAccount(`Fill${i}`, nameKey(`Fill${i}`), 'x');
    db.clanInvite(accounts.Felix.id, a.id, 'Felix');
    assert.equal(db.clanAccept(a.id, clanId).result, 'joined');
  }
  assert.match(clans.invite(felix.c, { name: 'Mika' }).error, /full/);
});

test('Clan-Punkte kommen aus gewerteten Partien, Custom Games und Training zählen nicht', async (t) => {
  const { db, clans, connect, accounts } = await clanSetup(t);
  const felix = connect('f', 'Felix');
  clans.create(felix.c, { tag: 'KUMO', name: 'Cloud Walkers' });
  const match = (extra = {}) => ({
    roomId: 'R', mode: 'multi', seed: 1, map: 'kirschhof', ranked: false, teamSize: 1, teamCount: 30,
    startedAt: new Date().toISOString(), endedAt: new Date().toISOString(), duration: 300, winner: 'Felix', winnerIsBot: false,
    participants: [
      { id: 1, name: 'Felix', character: 'aiko', bot: false, isBot: false, team: 1, place: 1, kills: 3, damage: 400, accountId: accounts.Felix.id, accountName: 'Felix', seconds: 300 },
      { id: 2, name: 'Bot', character: 'ren', bot: true, isBot: true, team: 2, place: 2, kills: 1, damage: 100, accountId: null, seconds: 280 },
    ],
    ...extra,
  });
  const res = db.recordMatch(match());
  assert.equal(res.awards[accounts.Felix.id].clan.points, 26, 'Sieg 20 + 3 × 2');
  db.recordMatch(match({ custom: true }));
  assert.equal(db.playerStats('Felix').matches, 1, 'Custom Game: auch keine Rangliste');
  db.recordMatch(match({ mode: 'training' }));
  const top = db.topClans(5);
  assert.equal(top[0].points, 26);
  assert.equal(top[0].wins, 1);
  assert.equal(top[0].matches, 1);
  assert.equal(db.clanInfo(top[0].id).members[0].points, 26);
});

test('Clan-Kürzel in Lobby und Kader', async (t) => {
  const { db, clans, connect, mgr } = await clanSetup(t);
  const felix = connect('f', 'Felix');
  clans.create(felix.c, { tag: 'KUMO', name: 'Cloud Walkers' });
  felix.s.data.sessionHash = 'h';
  db.sessionAccount = () => ({ id: felix.c.account.id, name: 'Felix' });
  const res = mgr.join(felix.s, { mode: 'single', map: 'kirschhof' });
  assert.ok(res.ok, res.error);
  assert.equal(res.lobby.players[0].clan, 'KUMO');
  const room = mgr.roomOf(felix.s);
  const sent = [];
  room.transport = { ...room.transport, toSocket: (sid, ev, ...a) => sent.push({ ev, a }), toRoom: () => {}, leaveRoom: () => {} };
  runUntilPlaying(room);
  const start = sent.find((x) => x.ev === 'matchStart').a[0];
  assert.equal(start.players.find((p) => !p.bot).clan, 'KUMO');
  assert.equal(start.players.find((p) => p.bot).clan, undefined);
});

// ---------- Custom Games ----------

test('Regeln: säubern, Standard erkennen, Zusammenfassung', () => {
  assert.deepEqual(sanitizeRules(null), { ...DEFAULT_RULES, weapons: [...DEFAULT_RULES.weapons] });
  assert.equal(isCustomRules(null), false);
  assert.equal(isCustomRules({ rounds: 3 }), false, 'Runden allein ändern das Spiel nicht');
  assert.equal(isCustomRules({ zone: 'fast' }), true);
  assert.equal(isCustomRules({ bots: false }), true);
  assert.equal(isCustomRules({ weapons: ['snipers'] }), true);
  const r = sanitizeRules({ zone: 'warp', weapons: [], rounds: 7, bots: 'x' });
  assert.equal(r.zone, 'normal');
  assert.equal(r.weapons.length, WEAPON_GROUPS.length, 'ohne Waffen geht es nicht');
  assert.equal(r.rounds, 1);
  assert.equal(r.bots, true);
  assert.equal(rulesSummary({ zone: 'blitz', weapons: ['snipers', 'rockets'], bots: false, airdrops: false, rounds: 3 }),
    'Blitz zone · Snipers + Rockets only · No AI · No airdrops · Tournament, 3 rounds');
  assert.equal(rulesSummary(null), '');
  assert.deepEqual([...allowedWeapons({ weapons: ['shotguns'] })].sort(), ['autoshotgun', 'shotgun']);
  assert.equal(allowedWeapons(null), null);
});

test('Zonentempo: Phasen und wandernde Endzone werden schneller bzw. langsamer', () => {
  const fast = scaleZone(ZONE_PHASES, ZONE_MOVE, 2);
  assert.equal(fast.phases[0].wait, ZONE_PHASES[0].wait / 2);
  assert.equal(fast.phases[0].shrink, ZONE_PHASES[0].shrink / 2);
  assert.equal(fast.phases[0].radius, ZONE_PHASES[0].radius, 'Größe bleibt');
  assert.equal(fast.move.time, ZONE_MOVE.time / 2);
  assert.equal(fast.move.speed, ZONE_MOVE.speed * 2);
  assert.equal(scaleZone(ZONE_PHASES, ZONE_MOVE, 1).phases, ZONE_PHASES);
  const slow = scaleZone(ZONE_PHASES, ZONE_MOVE, 0.6);
  assert.ok(slow.phases[0].wait > ZONE_PHASES[0].wait);
});

test('Custom Game: nur Sniper, ohne KI, ohne Kisten, Blitz-Zone; zählt nicht', () => {
  const { room, transport, recorded } = makeRoom();
  room.addHuman('h', 'Gast', 'aiko');
  room.addHuman('g', 'Freund', 'ren');
  assert.equal(room.configure('g', { map: 'kirschhof', team: 1, rules: { bots: false } }).ok, false, 'nur die gastgebende Person');
  const res = room.configure('h', { map: 'kirschhof', team: 1, rules: { zone: 'blitz', weapons: ['snipers'], bots: false, airdrops: false } });
  assert.ok(res.ok, res.error);
  const info = room.lobbyInfo();
  assert.equal(info.bots, 0);
  assert.equal(info.custom, true);
  assert.equal(info.rules.zone, 'blitz');
  assert.ok(room.startNow('h'));
  runUntilPlaying(room);
  assert.equal(room.players.size, 2, 'keine KI');
  assert.equal(room.airdropsLeft, 0);
  const weapons = [...room.loot.values()].filter((it) => it.t === 'weapon').map((it) => it.w);
  assert.ok(weapons.length > 0);
  assert.ok(weapons.every((w) => w === 'sniper' || w === 'dmr'), `nur Sniper: ${[...new Set(weapons)]}`);
  // Startwaffe auf Kirschhof (schnelle Karte): Pistole ist nicht erlaubt → erlaubte Waffe
  for (const p of room.players.values()) assert.ok(['sniper', 'dmr'].includes(p.slots[1]?.w), p.slots[1]?.w);
  assert.equal(room.zone.timer, room.map.zone.phases[0].wait / 2.5, 'Blitz: 2,5× schneller');
  const start = transport.sent.find((x) => x.ev === 'matchStart').args[0];
  assert.match(start.custom, /Blitz zone · Snipers only · No AI/);
  // Ende: Partie gespeichert, aber als Custom Game, Fortschritt sagt „custom“
  const [a, b] = [...room.players.values()];
  b.place = 2;
  room.endMatch(a);
  assert.equal(recorded[0].custom, true);
  const prog = transport.sent.filter((x) => x.ev === 'progress');
  assert.equal(prog.length, 2);
  assert.ok(prog.every((x) => x.args[0].custom === true && x.args[0].xp === 0));
});

test('Custom Game: ohne KI braucht der Start zwei Personen; Regeln gelten nur in privaten Lobbys', () => {
  const { room, transport } = makeRoom();
  room.addHuman('h', 'Gast', 'aiko');
  room.configure('h', { map: 'kirschhof', team: 1, rules: { bots: false } });
  assert.equal(room.startNow('h'), false);
  assert.ok(transport.sent.some((x) => x.ev === 'chat' && /at least 2 players/.test(x.args[0].text)));
  // Öffentliche Lobby: keine Regeln, keine Wertungssperre
  const pub = makeRoom({ code: null, memo: { rules: { bots: false, weapons: ['rockets'] } } }).room;
  pub.addHuman('h', 'Gast', 'aiko');
  assert.equal(pub.lobbyInfo().rules, null);
  pub.beginCountdown(0);
  runUntilPlaying(pub);
  assert.equal(pub.custom, false);
  assert.ok(pub.players.size > 1, 'KI füllt auf');
  assert.equal(pub.allowed, null);
});

test('Custom Game: nur Raketen ergibt Raketen trotz Obergrenze, Kisten nur mit erlaubten Waffen', () => {
  const { room } = makeRoom();
  room.addHuman('h', 'Gast', 'aiko');
  room.configure('h', { map: 'bergtal', team: 1, rules: { weapons: ['rockets'] } });
  room.startNow('h');
  runUntilPlaying(room);
  const weapons = [...room.loot.values()].filter((it) => it.t === 'weapon').map((it) => it.w);
  assert.ok(weapons.length > 20);
  assert.ok(weapons.every((w) => w === 'rocket'));
  room.configure('h', {});
  // Kiste öffnen: nur erlaubte Waffe, Panzerfaust ist erlaubt
  const before = room.loot.size;
  room.openAirdrop({ x: 0, y: 0, z: 0, state: 1 });
  const fresh = [...room.loot.values()].slice(before).filter((it) => it.t === 'weapon');
  assert.ok(fresh.length >= 1 && fresh.every((it) => it.w === 'rocket'));
});

test('Turnierpunkte und Tabelle', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 10, 11, 20, 21].map(placementPoints), [12, 9, 7, 5, 4, 2, 2, 1, 1, 0]);
  assert.equal(seriesPoints({ place: 1, kills: 4 }), 16);
  const rows = sortSeriesTable([
    { name: 'B', points: 20, wins: 1, kills: 3 },
    { name: 'A', points: 20, wins: 1, kills: 5 },
    { name: 'C', points: 25, wins: 0, kills: 1 },
  ]);
  assert.deepEqual(rows.map((r) => r.name), ['C', 'A', 'B']);
});

test('Turnier über drei Runden: Regeln, Karte und Tabelle bleiben beim Code, „Play again“ sofort möglich', () => {
  const m = manager();
  const host = sock('h');
  const friend = sock('f');
  const r1 = m.join(host, { mode: 'multi', private: true, map: 'kirschhof', team: 1 });
  assert.ok(r1.ok, r1.error);
  const code = r1.code;
  assert.ok(m.join(friend, { mode: 'multi', code, map: 'bergtal', team: 1 }).ok);
  let room = m.roomOf(host);
  assert.ok(m.configure(host, { map: 'tokio', team: 2, rules: { rounds: 3, zone: 'fast' } }).ok);
  assert.equal(room.lobbyInfo().series.round, 1);
  for (let round = 1; round <= 3; round++) {
    room = m.roomOf(host);
    assert.equal(room.map.id, 'tokio', `Runde ${round}: Karte bleibt`);
    assert.equal(room.teamSize, 2);
    assert.equal(room.rules.rounds, 3);
    assert.equal(room.rules.zone, 'fast');
    if (round > 1) assert.equal(room.lobbyInfo().series.round, round);
    room.startNow(host.id);
    runUntilPlaying(room);
    assert.equal(room.series.round, round);
    const sent = [];
    room.transport = { ...room.transport, toRoom: (id, ev, ...a) => sent.push({ ev, a }), toSocket: () => {} };
    // Die Person „h“ gewinnt jede Runde
    const h = room.bySocket.get('h');
    for (const p of room.players.values()) if (p.team !== h.team) p.place = 2;
    h.kills = round;
    room.endMatch(h);
    const end = sent.find((x) => x.ev === 'matchEnd').a[0];
    assert.equal(end.series.played, round);
    assert.equal(end.series.rounds, 3);
    assert.equal(end.custom, 'Fast zone · Tournament, 3 rounds');
    const top = end.series.table[0];
    assert.equal(top.name, h.name);
    assert.equal(top.wins, round);
    assert.equal(top.rounds, round);
    // Gleich nochmal mit demselben Code (die beendete Partie ist noch offen)
    if (round < 3) {
      const again = m.join(host, { mode: 'multi', code, map: 'bergtal', team: 1 });
      assert.ok(again.ok, again.error);
      assert.notEqual(again.room, room.id, 'neuer Raum, gleicher Code');
      assert.ok(m.join(friend, { mode: 'multi', code, map: 'bergtal', team: 1 }).ok);
    }
  }
  const last = m.roomOf(host).series;
  assert.equal(last.played, 3);
  assert.equal([...last.table.values()].find((e) => e.wins === 3).points, (12 + 1) + (12 + 2) + (12 + 3));
  // Nach dem Ende beginnt ein neues Turnier
  m.join(host, { mode: 'multi', code, map: 'bergtal', team: 1 });
  assert.equal(m.roomOf(host).lobbyInfo().series.round, 1);
  // Rundenzahl ändern setzt das Turnier zurück
  m.configure(host, { map: 'tokio', team: 2, rules: { rounds: 2 } });
  assert.equal(m.memos.get(code).series, null);
});

// ---------- Freunden live zuschauen ----------

function playingManagerRoom() {
  const m = manager();
  const player = sock('p');
  const res = m.join(player, { mode: 'single', map: 'kirschhof' });
  assert.ok(res.ok);
  const room = m.roomOf(player);
  const sent = [];
  // Raum-Ereignisse gehen über den Basis-Transport des RoomManagers an Zuschauende
  const push = (sid, ev, ...a) => sent.push({ sid, ev, a });
  m.transport.toSocket = push;
  room.transport.toSocket = push;
  runUntilPlaying(room);
  return { m, room, player, sent };
}

test('Zuschauen: Startdaten, gleiche Sicht wie die beobachtete Person, danach alles; Ende', () => {
  const { m, room, player, sent } = playingManagerRoom();
  const viewer = sock('v');
  const me = room.bySocket.get('p');
  for (let i = 0; i < 60; i++) room.tick(TICK_DT);
  // Ein Holzteil zerstören: Zuschauende sehen es von Anfang an kaputt
  const wood = room.world.breakables[0];
  if (wood) room.damageBreakable(wood.id, 1e6);
  const res = m.watch(viewer, room, me.id);
  assert.ok(res.ok, res.error);
  const st = res.start;
  assert.equal(st.you, 0);
  assert.equal(st.watch.target, me.id);
  assert.equal(st.watch.name, me.name);
  assert.equal(st.players.length, room.players.size);
  assert.equal(st.loot.length, room.loot.size, 'aktuelle Beute');
  assert.equal(st.map, 'kirschhof');
  if (wood) assert.ok(st.broken.includes(wood.id));
  assert.equal(m.statusOf(viewer), 'watching');
  // Snapshot: Zuschauende bekommen genau das Bild der beobachteten Person (ohne „me“)
  sent.length = 0;
  room.sendSnapshot();
  const mine = sent.find((x) => x.sid === 'p' && x.ev === 'state');
  const theirs = sent.find((x) => x.sid === 'v' && x.ev === 'state');
  assert.ok(theirs);
  assert.equal(theirs.a[0], mine.a[0], 'dieselbe Sicht');
  assert.equal(theirs.a[1], null);
  // Beobachtete Person raus: alle Figuren (wie beim Zuschauen)
  room.eliminate(me, null, 'zone');
  assert.ok(sent.some((x) => x.sid === 'v' && x.ev === 'feed'), 'Killfeed geht an Zuschauende');
  sent.length = 0;
  room.sendSnapshot();
  const god = sent.find((x) => x.sid === 'v' && x.ev === 'state').a[0];
  const alive = [...room.players.values()].filter((p) => p.alive).length;
  assert.ok(god.p.length >= alive, 'alle lebenden Figuren');
  // Aufhören, dann wieder; Raum zu: watch:end
  assert.ok(m.unwatch(viewer));
  assert.equal(room.watchers.size, 0);
  assert.equal(m.statusOf(viewer), 'menu');
  m.watch(viewer, room, me.id);
  sent.length = 0;
  room.close('match over');
  assert.ok(sent.some((x) => x.sid === 'v' && x.ev === 'watch:end'));
  assert.equal(m.watchRoom.size, 0);
  assert.equal(m.statusOf(player), 'menu');
});

test('Zuschauen: nur Freunde, nur laufende Partien, nicht aus der eigenen Partie heraus', async (t) => {
  const db = await openDatabase(tempDb(t), silent);
  t.after(() => db.close());
  const acc = {};
  for (const n of ['Felix', 'Mika', 'Ren']) acc[n] = db.createAccount(n, nameKey(n), 'x');
  const mgr = manager();
  const sent = [];
  const social = new Social({ db, manager: mgr, log: silent, send: (sid, ev, data) => sent.push({ sid, ev, data }) });
  const felix = sock('f');
  const mika = sock('m');
  const ren = sock('r');
  const cf = social.connect(felix, acc.Felix);
  const cm = social.connect(mika, acc.Mika);
  const cr = social.connect(ren, acc.Ren);
  social.addFriend(cf, { name: 'Mika' });
  social.acceptFriend(cm, { name: 'Felix' });
  assert.match(social.watchFriend(cr, { name: 'Mika' }).error, /only watch your friends/);
  assert.match(social.watchFriend(cf, { name: 'Mika' }).error, /not in a match/);
  assert.ok(mgr.join(mika, { mode: 'single', map: 'kirschhof' }).ok);
  assert.match(social.watchFriend(cf, { name: 'Mika' }).error, /not in a match/, 'Lobby zählt nicht');
  runUntilPlaying(mgr.roomOf(mika));
  // Felix spielt selbst noch: erst die eigene Partie beenden
  assert.ok(mgr.join(felix, { mode: 'single', map: 'kirschhof' }).ok);
  runUntilPlaying(mgr.roomOf(felix));
  assert.match(social.watchFriend(cf, { name: 'Mika' }).error, /own match/);
  mgr.leave(felix);
  const res = social.watchFriend(cf, { name: 'mika' });
  assert.ok(res.ok, res.error);
  assert.equal(res.start.watch.target, mgr.roomOf(mika).bySocket.get('m').id);
  assert.equal(social.accountStatus(acc.Felix.id), 'watching');
  // Wer zuschaut und einer Partie beitritt, schaut nicht mehr zu
  mgr.join(felix, { mode: 'single', map: 'kirschhof' });
  assert.equal(mgr.roomOf(mika).watchers.size, 0);
  social.stopWatching(cf);
});

// ---------- Highlight-Clips ----------

test('Highlight: meiste Ausschaltungen, spätere bei Gleichstand, sonst das Ende; Grenzen', () => {
  // Ohne Ausschaltungen: die letzten Sekunden bis kurz nach dem Sieg
  let c = pickHighlight({ kills: [], end: 300 });
  assert.equal(c.to, 303);
  assert.ok(c.to - c.from >= CLIP_MIN && c.to - c.from <= CLIP_LEN);
  // Drei Ausschaltungen dicht beieinander schlagen eine einzelne kurz vor dem Ende
  c = pickHighlight({ kills: [100, 104, 110, 290], end: 300 });
  assert.equal(c.kills, 3);
  assert.ok(c.from <= 95 && c.to >= 113);
  assert.ok(c.to - c.from <= CLIP_LEN);
  // Gleichstand: der spätere Ausschnitt; nah am Sieg reicht er bis zum Sieg
  c = pickHighlight({ kills: [50, 290], end: 300 });
  assert.equal(c.kills, 1);
  assert.equal(c.to, 303);
  // Nie vor dem Start, nie länger als erlaubt, auch bei sehr frühem Sieg
  c = pickHighlight({ kills: [2, 3], end: 8, start: 0 });
  assert.equal(c.from, 0);
  assert.ok(c.to <= 11);
  c = pickHighlight({ kills: Array.from({ length: 30 }, (_, i) => 100 + i * 3), end: 400 });
  assert.ok(c.to - c.from <= CLIP_LEN);
  assert.equal(c.kills >= 6, true);
});

test('Highlight-Link: schreiben und lesen', () => {
  const q = clipQuery({ from: 120.5, to: 145.5, pov: 7 });
  assert.equal(q, 'clip=120.5-145.5&pov=7');
  assert.deepEqual(parseClipQuery(`?replay=ABCDEFGHJKLM&${q}`), { from: 120.5, to: 145.5, pov: 7 });
  assert.deepEqual(parseClipQuery('?clip=10-30'), { from: 10, to: 30, pov: null });
  assert.equal(parseClipQuery('?clip=30-10'), null, 'Ende vor Anfang');
  assert.equal(parseClipQuery('?clip=0-500'), null, 'zu lang');
  assert.equal(parseClipQuery('?replay=x'), null);
});

test('Sieg: Clip an die siegreiche Person und in die Replay-Datenbank', async (t) => {
  const db = await openDatabase(tempDb(t), silent);
  t.after(() => db.close());
  const acc = db.createAccount('Felix', nameKey('Felix'), 'x');
  let saved = null;
  const replays = {
    start: () => ({ id: 'ABCDEFGHJKLM', frame() {}, event() {}, finish(end, done) { done(1234); }, abort() {} }),
    saved: (info) => { saved = info; db.saveReplay(info); },
  };
  const transport = fakeTransport();
  const room = new Room({
    id: 'R-9', mode: 'single', code: null, maxPlayers: 8, lobbyWait: 30, teamSize: 1, transport, db, log: silent, seed: 3, map: 'kirschhof', replays,
  });
  const me = room.addHuman('s', 'Felix', 'aiko', { id: acc.id, name: 'Felix' });
  runUntilPlaying(room);
  for (let i = 0; i < 300; i++) room.tick(TICK_DT);
  // Zwei Ausschaltungen durch „Felix“, dann der Sieg
  const bots = [...room.players.values()].filter((p) => p.isBot);
  room.eliminate(bots[0], me, 'pistol');
  for (let i = 0; i < 60; i++) room.tick(TICK_DT);
  room.eliminate(bots[1], me, 'pistol');
  for (const b of bots.slice(2)) b.place = 2;
  room.startFinale(me);
  room.endMatch(me);
  const clip = transport.sent.find((x) => x.ev === 'clip' && x.to === 's')?.args[0];
  assert.ok(clip, 'Clip an die Person');
  assert.equal(clip.replay, 'ABCDEFGHJKLM');
  assert.equal(clip.pov, me.id);
  assert.equal(clip.kills, 2);
  assert.ok(clip.to - clip.from >= CLIP_MIN);
  // Nur Menschen im Siegerteam
  assert.equal(transport.sent.filter((x) => x.ev === 'clip').length, 1);
  assert.equal(saved.accounts[0].clip.from, clip.from);
  const last = db.lastWinClip(acc.id);
  assert.equal(last.id, 'ABCDEFGHJKLM');
  assert.equal(last.from, clip.from);
  assert.equal(last.to, clip.to);
  assert.equal(last.pov, me.id);
  const mine = db.myReplays(acc.id)[0];
  assert.equal(mine.clipFrom, clip.from);
});

test('Datenbank: ältere Replay-Tabelle bekommt die Clip-Spalten', async (t) => {
  const file = tempDb(t);
  const first = await openDatabase(file, silent);
  first.close();
  // Spalten entfernen wie vor 1.53.0 (neue Tabelle ohne Clip)
  const Database = (await import('better-sqlite3')).default;
  const raw = new Database(file);
  raw.exec(`DROP TABLE replay_players; CREATE TABLE replay_players (
    replay_id TEXT NOT NULL REFERENCES replays(id) ON DELETE CASCADE, account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    name TEXT NOT NULL, place INTEGER NOT NULL, kills INTEGER NOT NULL, PRIMARY KEY (replay_id, account_id));`);
  raw.close();
  const db = await openDatabase(file, silent);
  t.after(() => db.close());
  const acc = db.createAccount('Mika', nameKey('Mika'), 'x');
  assert.ok(db.saveReplay({
    id: 'ZZZZZZZZZZZZ', createdAt: new Date().toISOString(), map: 'bergtal', mode: 'multi', teamSize: 1, duration: 200, participants: 50, winner: 'Mika', bytes: 10,
    accounts: [{ accountId: acc.id, name: 'Mika', place: 1, kills: 4, clip: { from: 170, to: 195, pov: 3 } }],
  }));
  assert.equal(db.lastWinClip(acc.id).to, 195);
});

test('Changelog 1.53.0 nennt Clans, Custom Games, Zuschauen und Clips', () => {
  const e = CHANGELOG.find((x) => x.version === '1.53.0');
  assert.ok(e);
  const text = e.changes.map((c) => c.text).join(' ');
  for (const word of ['Clans', 'Custom games', 'Tournaments', 'Watch', 'Highlight']) assert.ok(text.includes(word), word);
});
