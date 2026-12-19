// Wochenend-Events (Sniper Showdown, Rocket Mayhem, Team Deathmatch) und Aufgaben (1.48.0)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dayKey, weekKey, nextDayStart, nextWeekStart, fromBerlin, berlinParts } from '../shared/calendar.js';
import { EVENTS, TDM, eventSchedule, eventLive, eventWeapon, sanitizeEvent, eventTimeLabel } from '../shared/events.js';
import { DAILY_QUESTS, WEEKLY_QUESTS, questsFor, questPeriods, questGain, questById, questProgressText } from '../shared/quests.js';
import { matchXp } from '../shared/progression.js';
import { Room } from '../server/game/Room.js';
import { RoomManager } from '../server/game/RoomManager.js';
import { openDatabase } from '../server/db.js';
import { nameKey } from '../server/auth.js';
import { TICK_DT } from '../shared/constants.js';
import { mulberry32 } from '../shared/rng.js';
import { pointInsideCollider } from '../shared/world.js';

const silent = { info() {}, warn() {}, error() {} };
const SAT = Date.UTC(2026, 11, 19, 15, 0); // Samstag 19.12.2026, 16:00 in Berlin
const THU = Date.UTC(2026, 11, 24, 10, 0); // Donnerstag 24.12.2026

// ---------- Kalender ----------

test('Kalender: Tage und Wochen in deutscher Zeit, auch mit Sommerzeit', () => {
  assert.equal(dayKey(Date.UTC(2026, 11, 19, 22, 59)), '2026-12-19');
  assert.equal(dayKey(Date.UTC(2026, 11, 19, 23, 0)), '2026-12-20', 'Mitternacht in Berlin = 23:00 UTC im Winter');
  assert.equal(dayKey(Date.UTC(2027, 6, 1, 22, 0)), '2027-07-02', 'Sommer: 22:00 UTC ist schon der nächste Tag');
  assert.equal(nextDayStart(SAT), Date.UTC(2026, 11, 19, 23, 0));
  assert.equal(weekKey(SAT), 'W2026-12-14');
  assert.equal(weekKey(Date.UTC(2026, 11, 20, 22, 59)), 'W2026-12-14', 'Sonntag spätabends: noch dieselbe Woche');
  assert.equal(weekKey(Date.UTC(2026, 11, 20, 23, 0)), 'W2026-12-21');
  assert.equal(nextWeekStart(SAT), Date.UTC(2026, 11, 20, 23, 0));
  assert.equal(fromBerlin(2027, 3, 28, 12), Date.UTC(2027, 2, 28, 10), 'nach der Zeitumstellung +2 h');
  assert.equal(berlinParts(SAT).dow, 6);
});

// ---------- Events ----------

test('Events: Wochenende Freitag 18:00 bis Sonntag 24:00, Modi der Reihe nach', () => {
  const s = eventSchedule(SAT);
  assert.equal(s.current.id, 'snipers', 'erstes Wochenende: Sniper Showdown');
  assert.equal(s.current.start, Date.UTC(2026, 11, 18, 17, 0));
  assert.equal(s.current.end, Date.UTC(2026, 11, 20, 23, 0));
  assert.equal(s.next.id, 'rockets');
  assert.equal(eventSchedule(Date.UTC(2026, 11, 18, 16, 59)).current, null, 'Freitag 17:59: noch kein Event');
  assert.equal(eventSchedule(Date.UTC(2026, 11, 18, 16, 59)).next.id, 'snipers');
  const thu = eventSchedule(THU);
  assert.equal(thu.current, null);
  assert.equal(thu.next.id, 'rockets');
  assert.equal(eventTimeLabel(thu.next.start), 'Fri 18:00');
  assert.equal(eventSchedule(Date.UTC(2027, 0, 2, 12)).current.id, 'tdm');
  assert.equal(eventSchedule(Date.UTC(2027, 0, 9, 12)).current.id, 'snipers');
  assert.ok(eventLive('snipers', SAT));
  assert.ok(!eventLive('tdm', SAT));
  assert.equal(sanitizeEvent('__proto__'), null);
  assert.equal(sanitizeEvent('tdm'), 'tdm');
});

test('Events: Beute nur mit den Waffen des Events', () => {
  const rand = mulberry32(5);
  for (let i = 0; i < 300; i++) {
    const s = eventWeapon('snipers', rand, i % 2 === 0);
    assert.ok(['sniper', 'dmr'].includes(s.w));
    assert.ok(s.r >= 0 && s.r <= 3);
    assert.deepEqual(eventWeapon('rockets', rand, false), { w: 'rocket', r: 3 });
  }
  assert.equal(eventWeapon('tdm', rand, false), null);
  assert.equal(eventWeapon(null, rand, false), null);
});

function makeRoom(opts = {}) {
  const events = [];
  const transport = {
    toRoom: (id, ev, data) => events.push({ ev, data }),
    toSocket: (sid, ev, data) => events.push({ ev, data, sid }),
    leaveRoom() {},
  };
  const room = new Room({ id: 'R-test', mode: 'single', map: 'kirschhof', maxPlayers: 16, lobbyWait: 5, transport, db: null, log: silent, seed: 4242, ...opts });
  return { room, events };
}

function start(room) {
  for (let i = 0; i < 200 && room.state !== 'playing'; i++) room.tick(TICK_DT);
  assert.equal(room.state, 'playing');
}

test('Sniper Showdown: nur Scharfschützengewehre als Beute, alle starten mit einem', () => {
  const { room } = makeRoom({ event: 'snipers', maxPlayers: 32 });
  room.addHuman('s1', 'Felix', 'yuna');
  start(room);
  const weapons = [...room.loot.values()].filter((it) => it.t === 'weapon');
  assert.ok(weapons.length > 40);
  assert.ok(weapons.every((it) => it.w === 'sniper' || it.w === 'dmr'), 'nur Sniper und DMR');
  for (const p of room.players.values()) assert.equal(p.slots[1]?.w, 'sniper');
  assert.ok(room.dragon, 'normaler Absprung vom Drachen');
});

test('Rocket Mayhem: nur Panzerfäuste, Munitionskisten geben Raketen', () => {
  const { room } = makeRoom({ event: 'rockets', maxPlayers: 32 });
  const me = room.addHuman('s1', 'Felix', 'yuna');
  start(room);
  const weapons = [...room.loot.values()].filter((it) => it.t === 'weapon');
  assert.ok(weapons.length > 40);
  assert.ok(weapons.every((it) => it.w === 'rocket' && it.r === 3));
  assert.equal(me.slots[1].w, 'rocket');
  // Munitionskiste unter die Füße legen (am Boden, nicht mehr im Gleitflug)
  me.riding = false;
  me.gliding = false;
  me.onGround = true;
  me.x = 0; me.z = 0; me.y = room.world.heightAt(0, 0);
  me.slots[1].ammo = 1;
  const box = room.addLoot({ t: 'ammo', x: 0, z: 0, y: me.y });
  room.autoPickups();
  assert.ok(!room.loot.has(box.id), 'Kiste genommen');
  assert.equal(me.slots[1].ammo, 3, '+2 Raketen');
});

test('Team Deathmatch: 8 gegen 8 am Boden in der Arena, Wiedereinstieg, Punkte und Sieg', () => {
  const { room, events } = makeRoom({ event: 'tdm', maxPlayers: TDM.teamSize * TDM.teams });
  const me = room.addHuman('s1', 'Felix', 'yuna');
  assert.equal(room.teamSize, TDM.teamSize);
  start(room);
  assert.equal(room.players.size, 16);
  assert.equal(room.teamCount, 2);
  assert.deepEqual([...room.teams.values()].map((t) => t.length), [8, 8]);
  assert.equal(room.dragon, null, 'kein Drache');
  const z = room.zone.serialize();
  assert.equal(z.r, TDM.arena.kirschhof);
  for (const p of room.players.values()) {
    assert.ok(!p.riding && !p.gliding && p.onGround, `${p.name} steht am Boden`);
    assert.ok(Math.hypot(p.x - z.cx, p.z - z.cz) < z.r, `${p.name} in der Arena`);
    assert.ok(!pointInsideCollider(room.world, p.x, p.z, 0.3), `${p.name} nicht in einer Wand`);
    assert.ok(p.slots[1] && p.slots[2], 'zwei Waffen');
    assert.equal(p.vest, 1);
  }
  const start0 = events.find((e) => e.ev === 'matchStart' && e.sid === 's1').data;
  assert.equal(start0.event, 'tdm');
  assert.equal(start0.dragon, null);
  assert.equal(typeof start0.yaw, 'number');

  // Schutz am Anfang: kein Schaden
  const enemy = [...room.players.values()].find((p) => p.team !== me.team);
  room.applyDamage(enemy, 50, me, 'rifle', false);
  assert.equal(enemy.hp, enemy.maxHp, 'geschützt');
  for (let i = 0; i < Math.ceil(TDM.protect / TICK_DT) + 2; i++) room.tick(TICK_DT);

  // Ausschalten: Punkt fürs eigene Team, keine Beute, nach 5 s wieder da
  const lootBefore = room.loot.size;
  enemy.protectUntil = 0;
  room.applyDamage(enemy, 999, me, 'rifle', false);
  assert.equal(enemy.alive, false);
  assert.equal(enemy.downed, false, 'kein Niederschlagen');
  assert.equal(room.tdm.score[(me.team - 1) % 2], 1);
  assert.equal(me.kills, 1);
  assert.equal(enemy.deaths, 1);
  assert.equal(room.loot.size, lootBefore, 'nichts fällt zu Boden');
  assert.equal(room.state, 'playing');
  // Eigene Figur: Ereignis mit Wiedereinstieg
  me.protectUntil = 0;
  room.applyDamage(me, 999, enemy, 'smg', false);
  const elim = events.find((e) => e.ev === 'eliminated' && e.sid === 's1');
  assert.equal(elim.data.respawn, TDM.respawn);
  assert.equal(elim.data.place, 0);
  for (let i = 0; i < Math.ceil(TDM.respawn / TICK_DT) + 2; i++) room.tick(TICK_DT);
  assert.equal(enemy.alive, true, 'KI wieder da');
  assert.equal(me.alive, true, 'Mensch wieder da');
  assert.ok(me.slots[1] && me.hp === me.maxHp);
  assert.ok(events.some((e) => e.ev === 'respawned' && e.sid === 's1'));
  assert.ok(me.protectUntil > room.time - 0.5);

  // Punktgrenze: Siegerteam Platz 1, das andere Platz 2, Partie endet nach der Zeitlupe
  room.tdm.score[(me.team - 1) % 2] = TDM.scoreLimit;
  for (let i = 0; i < 400 && room.state === 'playing'; i++) room.tick(TICK_DT);
  assert.equal(room.state, 'ended');
  const end = events.find((e) => e.ev === 'matchEnd').data;
  assert.equal(end.event, 'tdm');
  assert.ok(end.winnerTeam.includes(me.id));
  for (const s of end.standings) assert.equal(s.place, s.team === me.team ? 1 : 2);
});

test('Team Deathmatch: Zeitende mit Gleichstand ist unentschieden, wer geht, kommt nicht zurück', () => {
  const { room, events } = makeRoom({ event: 'tdm', maxPlayers: 16, seed: 77 });
  room.addHuman('s1', 'Felix', 'yuna');
  room.addHuman('s2', 'Mika', 'ren');
  start(room);
  const mika = room.bySocket.get('s2');
  room.removeHuman('s2', 'leave');
  assert.equal(mika.alive, false);
  room.time = TDM.timeLimit - 6 * TICK_DT;
  for (let i = 0; i < 300 && room.state === 'playing'; i++) room.tick(TICK_DT);
  assert.equal(mika.alive, false, 'nicht wieder eingestiegen');
  assert.equal(room.state, 'ended');
  const end = events.find((e) => e.ev === 'matchEnd').data;
  assert.equal(end.winner, null, 'unentschieden');
  assert.ok(end.standings.every((s) => s.place === 2));
});

test('Matchmaking: Events nur am Wochenende öffentlich, private Lobbys immer, nie Ranked', () => {
  let now = THU;
  const m = new RoomManager({ io: null, db: null, log: silent, config: { lobbyWaitSeconds: 30, maxRooms: 40, maxRoomsPerIp: 9 }, clock: () => now });
  const sock = (id) => ({ id, data: { guestName: `Player${id}` }, join() {}, leave() {} });
  const off = m.join(sock('a'), { mode: 'multi', event: 'snipers' });
  assert.equal(off.ok, false);
  assert.match(off.error, /weekend/);
  const priv = m.join(sock('b'), { mode: 'multi', event: 'tdm', private: true });
  assert.equal(priv.ok, true);
  assert.equal(priv.event, 'tdm');
  assert.equal(priv.lobby.max, 16);
  now = SAT;
  const pub = m.join(sock('c'), { mode: 'multi', event: 'snipers', map: 'bergtal' });
  assert.equal(pub.ok, true);
  assert.equal(pub.event, 'snipers');
  const normal = m.join(sock('d'), { mode: 'multi', map: 'bergtal' });
  assert.notEqual(normal.room, pub.room, 'eigene Warteschlange fürs Event');
  const solo = m.join(sock('e'), { mode: 'single', event: 'snipers' });
  assert.equal(solo.ok, true);
  const wrong = m.join(sock('f'), { mode: 'single', event: 'rockets' });
  assert.equal(wrong.ok, false, 'nur das laufende Event');
  const ranked = m.join(sock('g'), { mode: 'multi', event: 'snipers', ranked: true });
  assert.equal(ranked.ok, false);
  assert.match(ranked.error, /Ranked/);
  // Private Lobby: Event in der Lobby wechseln
  const host = m.join(sock('h'), { mode: 'multi', private: true, map: 'tokio', team: 4 });
  const room = m.rooms.get(host.room);
  assert.equal(room.configure('h', { map: 'tokio', team: 4, event: 'tdm' }).ok, true);
  assert.equal(room.maxPlayers, 16);
  assert.equal(room.teamSize, TDM.teamSize);
  assert.equal(room.configure('h', { map: 'tokio', team: 2, event: null }).ok, true);
  assert.equal(room.event, null);
  assert.equal(room.teamSize, 2);
  assert.equal(room.maxPlayers, 100);
});

test('XP im Team Deathmatch: keine Platzierung, Bonus fürs Siegerteam', () => {
  const won = matchXp({ place: 1, total: 2, kills: 6, damage: 900, seconds: 480, event: 'tdm', won: true });
  assert.deepEqual(won.parts.map((p) => p.label), ['Match played', 'Eliminations ×6', 'Damage', 'Team victory']);
  assert.equal(won.total, 50 + 300 + 90 + 150);
  const lost = matchXp({ place: 2, total: 2, kills: 0, damage: 0, seconds: 480, event: 'tdm', won: false });
  assert.equal(lost.total, 50);
});

// ---------- Aufgaben ----------

test('Aufgaben: je 3 aus verschiedenen Gruppen, fest je Konto und Zeitraum', () => {
  for (let id = 1; id < 60; id++) {
    const d = questsFor(id, 'D2026-12-19');
    const w = questsFor(id, 'W2026-12-14');
    assert.equal(d.length, 3);
    assert.equal(w.length, 3);
    assert.equal(new Set(d.map((q) => q.group)).size, 3);
    assert.equal(new Set(w.map((q) => q.group)).size, 3);
    assert.deepEqual(questsFor(id, 'D2026-12-19').map((q) => q.id), d.map((q) => q.id));
    assert.ok(d.every((q) => q.id.startsWith('d-')) && w.every((q) => q.id.startsWith('w-')));
  }
  // Verschiedene Tage ergeben (meistens) andere Aufgaben
  const days = new Set(Array.from({ length: 10 }, (_, i) => questsFor(7, `D2026-12-${10 + i}`).map((q) => q.id).join()));
  assert.ok(days.size >= 6);
  const p = questPeriods(SAT);
  assert.equal(p.daily.key, 'D2026-12-19');
  assert.equal(p.weekly.key, 'W2026-12-14');
  assert.ok(DAILY_QUESTS.every((q) => q.xp >= 250 && q.goal > 0));
  assert.ok(WEEKLY_QUESTS.every((q) => q.xp >= 1200 && q.goal > 0));
});

test('Aufgaben: Beitrag einer Partie', () => {
  const m = { kills: 4, damage: 812.6, headshots: 3, revives: 1, seconds: 420, place: 7, total: 50, won: false, weaponKills: { shotgun: 1, autoshotgun: 2, sniper: 1, frag: 1 }, longestKill: 130, event: null };
  assert.equal(questGain(questById('d-kills'), m), 4);
  assert.equal(questGain(questById('d-damage'), m), 812);
  assert.equal(questGain(questById('d-top10'), m), 1);
  assert.equal(questGain(questById('d-top10'), { ...m, event: 'tdm', place: 1 }), 0, 'TDM zählt nicht als Platzierung');
  assert.equal(questGain(questById('d-shotgun'), m), 3);
  assert.equal(questGain(questById('w-explosive'), m), 1);
  assert.equal(questGain(questById('w-longshot'), m), 1);
  assert.equal(questGain(questById('w-event'), m), 0);
  assert.equal(questGain(questById('w-event'), { ...m, event: 'snipers' }), 1);
  assert.equal(questGain(questById('w-win'), { ...m, place: 1, won: true }), 1);
  assert.equal(questProgressText(questById('d-survive'), 420), '7 / 15 min');
  assert.equal(questProgressText(questById('w-damage'), 2500), '2,500 / 10,000');
});

function tempDb(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kumo-quests-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'test.db');
}

function match(p, extra = {}) {
  return {
    roomId: 'R', mode: 'multi', seed: 1, startedAt: 'a', endedAt: new Date().toISOString(), duration: 300,
    winner: 'Bot', winnerIsBot: true, map: 'bergtal', teamSize: 1, teamCount: 50,
    participants: [p, { id: 2, name: 'Bot', character: 'ren', isBot: true, place: 1, kills: 3, damage: 300 }], ...extra,
  };
}

test('Aufgaben in der Datenbank: Fortschritt, XP beim Erreichen, nicht doppelt, nicht im Training oder bei Cheat-Verdacht', async (t) => {
  const db = await openDatabase(tempDb(t), silent);
  t.after(() => db.close());
  const acc = db.createAccount('Felix', nameKey('Felix'), 'scrypt$x');
  const before = db.quests(acc.id);
  assert.equal(before.daily.quests.length, 3);
  assert.ok(before.daily.quests.every((q) => q.progress === 0 && !q.done));
  // Eine sehr gute Partie (alles, was zählen kann)
  const big = {
    id: 1, name: 'Felix', character: 'aiko', isBot: false, place: 2, kills: 45, damage: 12000, accountId: acc.id, accountName: 'Felix',
    headshots: 80, revives: 10, longestKill: 160, seconds: 1000,
    weaponKills: { shotgun: 5, rifle: 5, smg: 5, sniper: 5, pistol: 5, frag: 6, rocket: 6, blade: 6 },
  };
  const periods = questPeriods(Date.now());
  const expectDone = [...questsFor(acc.id, periods.daily.key), ...questsFor(acc.id, periods.weekly.key)]
    .filter((q) => questGain(q, { ...big, total: 50, won: false, event: 'snipers' }) >= q.goal);
  const res = db.recordMatch(match(big, { event: 'snipers' }));
  const aw = res.awards[acc.id];
  assert.equal(aw.questXp, expectDone.reduce((s, q) => s + q.xp, 0));
  assert.ok(aw.questXp > 0);
  assert.equal(aw.quests.filter((q) => q.done).length, expectDone.length);
  assert.equal(aw.xpAfter, aw.xpBefore + aw.xp.total + aw.achievementXp + aw.questXp);
  const after = db.quests(acc.id);
  for (const q of [...after.daily.quests, ...after.weekly.quests]) {
    if (expectDone.some((e) => e.id === q.id)) assert.ok(q.done && q.progress === q.goal);
  }
  // Noch einmal: erledigte Aufgaben geben keine XP mehr
  const again = db.recordMatch(match({ ...big }, { event: 'snipers' })).awards[acc.id];
  const doneIds = new Set(expectDone.map((q) => q.id));
  assert.ok(again.quests.every((q) => !doneIds.has(q.id)));
  // Training und Cheat-Verdacht zählen nicht
  const small = { ...big, kills: 1, damage: 10, headshots: 0, revives: 0, seconds: 10, weaponKills: {}, longestKill: 0, place: 30 };
  assert.deepEqual(db.recordMatch(match(small, { mode: 'training' })).awards[acc.id].quests, []);
  assert.deepEqual(db.recordMatch(match({ ...small, cheatFlagged: true })).awards[acc.id].quests, []);
  assert.equal(db.quests(999999), null, 'unbekanntes Konto');
});

test('Team Deathmatch in der Statistik: zählt Ausschaltungen und Tode, aber keinen Sieg', async (t) => {
  const db = await openDatabase(tempDb(t), silent);
  t.after(() => db.close());
  const acc = db.createAccount('Felix', nameKey('Felix'), 'scrypt$x');
  db.recordMatch(match({ id: 1, name: 'Felix', character: 'aiko', isBot: false, place: 1, kills: 12, deaths: 5, damage: 1500, accountId: acc.id, accountName: 'Felix' }, { event: 'tdm', teamSize: 8, teamCount: 2 }));
  const prof = db.profile(acc.id);
  assert.equal(prof.stats.matches, 1);
  assert.equal(prof.stats.wins, 0);
  assert.equal(prof.stats.kills, 12);
  assert.equal(prof.stats.deaths, 5);
  assert.equal(prof.stats.bestPlace, null);
  assert.ok(!prof.achievements.some((a) => a.id === 'first-win'), 'kein Battle-Royale-Sieg');
  assert.equal(prof.recent[0].event, 'tdm');
});

test('Event-Texte sind englisch und vollständig', () => {
  for (const ev of Object.values(EVENTS)) {
    assert.ok(ev.name && ev.desc && ev.short);
    assert.doesNotMatch(ev.desc, /[äöüß]/);
  }
});
