// Battle Pass, Saison-Belohnungen je Höchstrang, Platzierungsspiele, Rahmen und Titel (1.50.0)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  passTier, passXpFor, passRewards, passRewardsBetween, seasonItem, seasonRewardItems, seasonRewardTable, sanitizeExtras, themeFor,
  PASS_TIERS, PASS_XP_PER_TIER, THEMES, DEFAULT_FRAME, DEFAULT_TITLE,
} from '../shared/season.js';
import { placementOutcome, PLACEMENT_GAMES, PLACEMENT_CAP, SEASON_EPOCH, SEASON_DAYS, TIERS, tierFor } from '../shared/ranked.js';
import { skinById, characterSkin, weaponSkin, sanitizeSkins, skinUnlocked } from '../shared/skins.js';
import { openDatabase } from '../server/db.js';
import { createProgress } from '../server/progress.js';
import { nameKey } from '../server/auth.js';
import { Room } from '../server/game/Room.js';
import { TICK_DT } from '../shared/constants.js';

const silent = { info() {}, warn() {}, error() {} };
const DAY = 86400000;
const seasonStart = (n) => SEASON_EPOCH + (n - 1) * SEASON_DAYS * DAY;

function tempDb(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kumo-season-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'test.db');
}

function match(participants, extra = {}) {
  return {
    roomId: 'R', mode: 'multi', seed: 1, startedAt: 'a', endedAt: new Date().toISOString(), duration: 300,
    winner: participants[0].name, winnerIsBot: false, map: 'tokio', teamSize: 1, teamCount: participants.length,
    participants, ...extra,
  };
}

// 50 Teilnehmende: Person auf Platz `place` mit `kills`, Rest KI
function field(acc, name, place, kills, more = {}) {
  const bots = Array.from({ length: 49 }, (_, i) => ({ id: 10 + i, name: `Bot${i}`, character: 'ren', isBot: true, place: i + 1 < place ? i + 1 : i + 2, kills: 0, damage: 0 }));
  return [{ id: 1, name, character: 'aiko', isBot: false, place, kills, damage: 0, accountId: acc.id, accountName: name, seconds: 60, weaponKills: {}, ...more }, ...bots];
}

// ---------- Battle Pass ----------

test('Battle Pass: 50 Stufen mit festen Skins, Rahmen und Titeln, eindeutige IDs je Saison', () => {
  const r = passRewards(1);
  assert.equal(r.length, PASS_TIERS);
  assert.deepEqual(r.map((x) => x.tier), Array.from({ length: 50 }, (_, i) => i + 1));
  const count = (k) => r.filter((x) => x.kind === k).length;
  assert.equal(count('character'), 5);
  assert.equal(count('weapon'), 5);
  assert.equal(count('frame'), 4);
  assert.equal(count('title'), 36);
  assert.equal(r[49].kind, 'character', 'Stufe 50 ist der große Figuren-Skin');
  assert.equal(new Set(r.map((x) => x.id)).size, 50);
  assert.equal(new Set(r.filter((x) => x.kind === 'title').map((x) => x.name)).size, 36, 'keine doppelten Titel in einer Saison');
  const r2 = passRewards(2);
  assert.ok(r2.every((x) => !r.some((y) => y.id === x.id)), 'Saison 2 hat eigene Gegenstände');
  for (const it of [...r, ...r2]) assert.deepEqual(seasonItem(it.id), it, `Nachschlagen ${it.id}`);
  assert.equal(seasonItem('c-s1-p11'), null, 'Stufe 11 ist kein Figuren-Skin');
  assert.equal(seasonItem('c-s1-p51'), null);
  assert.equal(seasonItem('c-s0-p10'), null);
  assert.equal(seasonItem('x-s1-p10'), null);
  assert.equal(seasonItem("c-s1-p10'); DROP"), null);
});

test('Battle Pass: Themen wiederholen sich mit Zählung', () => {
  assert.equal(themeFor(1).name, 'Cloud Bloom');
  assert.equal(themeFor(2).name, 'Neon Tide');
  assert.equal(themeFor(THEMES.length + 1).name, 'Cloud Bloom II');
  assert.equal(themeFor(2 * THEMES.length + 2).name, 'Neon Tide III');
});

test('Battle Pass: Stufe aus XP, Aufgaben zählen doppelt, neue Belohnungen zwischen zwei Stufen', () => {
  assert.deepEqual(passTier(0), { tier: 0, into: 0, need: PASS_XP_PER_TIER, max: false });
  assert.equal(passTier(PASS_XP_PER_TIER - 1).tier, 0);
  assert.equal(passTier(PASS_XP_PER_TIER).tier, 1);
  assert.equal(passTier(PASS_XP_PER_TIER * 3 + 20).into, 20);
  assert.deepEqual(passTier(1e9), { tier: 50, into: 0, need: 0, max: true });
  assert.equal(passTier(-4).tier, 0);
  assert.equal(passXpFor({ matchXp: 300, achievementXp: 100, questXp: 250 }), 300 + 100 + 500);
  assert.deepEqual(passRewardsBetween(1, 3, 5).map((x) => x.tier), [4, 5]);
  assert.deepEqual(passRewardsBetween(1, 49, 60).map((x) => x.tier), [50]);
  assert.deepEqual(passRewardsBetween(1, 7, 7), []);
});

test('Saison-Skins: nachschlagen, nur mit Besitz freigeschaltet, Art muss passen', () => {
  const c = skinById('c-s1-p10');
  assert.equal(c.kind, 'character');
  assert.equal(characterSkin('c-s1-p10').id, 'c-s1-p10');
  assert.equal(weaponSkin('w-s1-diamond').id, 'w-s1-diamond');
  assert.equal(characterSkin('w-s1-p5').id, 'c-default');
  assert.equal(skinById('f-s1-p8'), null, 'Rahmen sind keine Skins');
  assert.ok(!skinUnlocked(c, 100, []), 'Level allein reicht nicht');
  assert.ok(skinUnlocked(c, 1, ['c-s1-p10']));
  assert.deepEqual(sanitizeSkins({ character: 'c-s1-p10', weapon: 'w-s1-p5' }, 1, ['c-s1-p10']), { character: 'c-s1-p10', weapon: 'w-default' });
  assert.deepEqual(sanitizeExtras({ frame: 'f-s1-p8', title: 't-s1-p1' }, ['f-s1-p8']), { frame: 'f-s1-p8', title: DEFAULT_TITLE });
  assert.deepEqual(sanitizeExtras({ frame: 'c-s1-p10', title: 'f-s1-p8' }, ['c-s1-p10', 'f-s1-p8']), { frame: DEFAULT_FRAME, title: DEFAULT_TITLE }, 'Art muss passen');
  assert.deepEqual(sanitizeExtras(null, []), { frame: DEFAULT_FRAME, title: DEFAULT_TITLE });
});

test('Saison-Belohnungen je Stufe: Rahmen immer, Figuren-Skin ab Gold, Waffen-Skin ab Diamant', () => {
  const kinds = (tier) => seasonRewardItems(3, tier).map((x) => x.kind);
  assert.deepEqual(kinds('bronze'), ['frame']);
  assert.deepEqual(kinds('silver'), ['frame']);
  assert.deepEqual(kinds('gold'), ['frame', 'character']);
  assert.deepEqual(kinds('platinum'), ['frame', 'character']);
  assert.deepEqual(kinds('diamond'), ['frame', 'character', 'weapon']);
  assert.deepEqual(kinds('master'), ['frame', 'character', 'weapon']);
  assert.equal(seasonRewardItems(3, 'gold')[0].id, 'f-s3-gold');
  assert.deepEqual(seasonItem('c-s3-gold'), seasonRewardItems(3, 'gold')[1]);
  assert.equal(seasonItem('c-s3-silver'), null);
  assert.equal(seasonRewardTable(1).length, TIERS.length);
});

// ---------- Platzierungsspiele ----------

test('Platzierung: Soll 35 Punkte, Faktor 1,5, nach oben bis Diamant, nie unter 0', () => {
  const same = placementOutcome({ rating: 1000, place: 11, total: 50, kills: 4, game: 1 });
  assert.equal(same.delta, 0);
  assert.equal(same.entry, 0);
  assert.equal(same.placed, false);
  const win = placementOutcome({ rating: 1000, place: 1, total: 50, kills: 10, game: 5 });
  assert.equal(win.delta, Math.round((150 - 35) * 1.5));
  assert.equal(win.placed, true);
  const bad = placementOutcome({ rating: 1000, place: 50, total: 50, kills: 0 });
  assert.equal(bad.delta, Math.round(-35 * 1.5));
  assert.equal(placementOutcome({ rating: 1350, place: 1, total: 50, kills: 10 }).after, PLACEMENT_CAP, 'Deckel Diamant');
  assert.equal(placementOutcome({ rating: 1500, place: 1, total: 50, kills: 10 }).after, 1500, 'wer höher startet, steigt nicht weiter');
  assert.equal(placementOutcome({ rating: 1500, place: 50, total: 50, kills: 0 }).after, 1500 + Math.round(-35 * 1.5), 'kann aber fallen');
  assert.equal(placementOutcome({ rating: 10, place: 50, total: 50, kills: 0 }).after, 0);
});

test('Platzierungsspiele in der Datenbank: kein Einsatz, verborgen, nicht in der Rangliste, Höchstwert erst danach', async (t) => {
  const db = await openDatabase(tempDb(t), silent);
  t.after(() => db.close());
  const a = db.createAccount('Aoi', nameKey('Aoi'), 'scrypt$x');
  for (let g = 1; g <= PLACEMENT_GAMES; g++) {
    const stake = db.rankedStake(a.id);
    assert.equal(stake.entry, 0, `kein Einsatz in Platzierung ${g}`);
    assert.equal(stake.placement, g);
    const res = db.recordMatch(match(field(a, 'Aoi', 1, 5, { stake }), { ranked: true }));
    const r = res.awards[a.id].ranked;
    assert.equal(r.placementGame, g);
    assert.equal(r.placed, g === PLACEMENT_GAMES);
    assert.equal(r.entry, 0);
    const prof = db.profile(a.id);
    const pub = db.publicProfile(nameKey('Aoi'));
    if (g < PLACEMENT_GAMES) {
      assert.equal(prof.ranked.tier, null, 'Stufe verborgen');
      assert.equal(prof.ranked.placement.played, g);
      assert.equal(pub.ranked.rating, null, 'Wertung für andere verborgen');
      assert.equal(db.rankedLeaderboard(10).players.length, 0, 'nicht in der Rangliste');
    }
  }
  const prof = db.profile(a.id);
  // 5 Siege mit 5 Ausschaltungen: je (125 − 35) × 1,5 = 135 → 1675, Deckel 1400
  assert.equal(prof.ranked.rating, PLACEMENT_CAP);
  assert.equal(prof.ranked.tier, 'diamond');
  assert.equal(prof.ranked.peak, PLACEMENT_CAP);
  assert.equal(prof.ranked.placement.done, true);
  assert.deepEqual(db.rankedLeaderboard(10).players.map((p) => p.name), ['Aoi']);
  assert.ok(prof.achievements.some((x) => x.id === 'ranked-diamond'), 'Erfolg nach der Einstufung');
  // Ab jetzt Einsatz nach Stufe
  assert.equal(db.rankedStake(a.id).entry, 48);
});

test('Höchstwert: schlechte Einstufung zählt nicht mit dem Startwert als Höchstwert', async (t) => {
  const db = await openDatabase(tempDb(t), silent);
  t.after(() => db.close());
  const a = db.createAccount('Bo', nameKey('Bo'), 'scrypt$x');
  for (let g = 0; g < PLACEMENT_GAMES; g++) db.recordMatch(match(field(a, 'Bo', 50, 0), { ranked: true }));
  const prof = db.profile(a.id);
  assert.equal(prof.ranked.rating, 1000 + 5 * Math.round(-35 * 1.5));
  assert.equal(prof.ranked.peak, prof.ranked.rating, 'Höchstwert = Einstufung, nicht 1000');
  assert.equal(tierFor(prof.ranked.peak).id, 'bronze');
});

// ---------- Battle Pass und Saisonwechsel mit fester Uhr ----------

async function progressAt(t) {
  const file = tempDb(t);
  const db = await openDatabase(file, silent);
  const a = db.createAccount('Felix', nameKey('Felix'), 'scrypt$x');
  db.close();
  const Database = (await import('better-sqlite3')).default;
  const raw = new Database(file);
  t.after(() => raw.close());
  let now = seasonStart(1) + DAY;
  const progress = createProgress(raw, () => new Date(now));
  return { raw, progress, a, setNow: (ms) => { now = ms; } };
}

test('Battle Pass füllt sich mit XP der Partie, Aufgaben doppelt, Belohnungen sofort tragbar', async (t) => {
  const { progress, a } = await progressAt(t);
  progress.ensure(a.id, 'Felix');
  const m = match(field(a, 'Felix', 1, 12, { damage: 2400, seconds: 900, headshots: 12 }));
  const award = progress.award(m.participants[0], m, null);
  assert.equal(award.pass.season, 1);
  assert.equal(award.pass.gained, award.xp.total + award.achievementXp + 2 * award.questXp);
  assert.ok(award.pass.gained > PASS_XP_PER_TIER, `mehr als eine Stufe (${award.pass.gained})`);
  assert.equal(award.pass.tier.tier, passTier(award.pass.gained).tier);
  assert.deepEqual(award.pass.rewards, passRewards(1).slice(0, award.pass.tier.tier).map((x) => x.id));
  const prof = progress.profile(a.id);
  assert.equal(prof.pass.xp, award.pass.gained);
  assert.equal(prof.pass.name, 'Cloud Bloom');
  assert.ok(prof.skins.seasonal.includes('t-s1-p1'));
  // Titel aus Stufe 1 tragen, Rahmen aus Stufe 8 noch nicht
  const eq = progress.setSkins(a.id, 'Felix', { title: 't-s1-p1', frame: 'f-s1-p8' });
  assert.equal(eq.title, 't-s1-p1');
  assert.equal(eq.frame, DEFAULT_FRAME);
  assert.equal(progress.loadout(a.id, 'Felix').skins.title, 't-s1-p1');
});

test('Battle Pass alle Stufen: Skins aus dem Pass tragbar, neue Saison beginnt bei 0, alte Belohnungen bleiben', async (t) => {
  const { raw, progress, a, setNow } = await progressAt(t);
  progress.ensure(a.id, 'Felix');
  raw.prepare('INSERT INTO account_battlepass (account_id, season, xp) VALUES (?, 1, ?)').run(a.id, PASS_XP_PER_TIER * 50 + 999);
  assert.equal(progress.profile(a.id).pass.tier, 50);
  const eq = progress.setSkins(a.id, 'Felix', { character: 'c-s1-p50', weapon: 'w-s1-p45', frame: 'f-s1-p48', title: 't-s1-p49' });
  assert.deepEqual(eq, { character: 'c-s1-p50', weapon: 'w-s1-p45', frame: 'f-s1-p48', title: 't-s1-p49' });
  setNow(seasonStart(2) + DAY);
  const p2 = progress.profile(a.id);
  assert.equal(p2.pass.season, 2);
  assert.equal(p2.pass.tier, 0);
  assert.equal(p2.pass.name, 'Neon Tide');
  assert.deepEqual(progress.loadout(a.id, 'Felix').skins, eq, 'Saison-1-Gegenstände bleiben');
  assert.equal(progress.setSkins(a.id, 'Felix', { character: 'c-s2-p10' }).character, 'c-s1-p50', 'Saison 2 noch nicht freigeschaltet');
});

test('Saison-Belohnung nach Saisonende je Höchstrang, nur mit abgeschlossener Einstufung, einmal als neu gezeigt', async (t) => {
  const { raw, progress, a, setNow } = await progressAt(t);
  progress.ensure(a.id, 'Felix');
  raw.prepare('INSERT INTO ranked_ratings (account_id, season, rating, peak, games) VALUES (?, 1, 1180, 1320, 14)').run(a.id);
  assert.deepEqual(progress.profile(a.id).ranked.rewards, [], 'während der Saison noch nichts');
  setNow(seasonStart(2) + 3 * DAY);
  const prof = progress.profile(a.id);
  assert.equal(prof.ranked.rewards.length, 1);
  assert.deepEqual({ season: prof.ranked.rewards[0].season, tier: prof.ranked.rewards[0].tier, seen: prof.ranked.rewards[0].seen }, { season: 1, tier: 'platinum', seen: false });
  assert.deepEqual(prof.ranked.rewards[0].items, ['f-s1-platinum', 'c-s1-platinum']);
  assert.equal(prof.ranked.history[0].tier, 'platinum');
  const eq = progress.setSkins(a.id, 'Felix', { frame: 'f-s1-platinum', character: 'c-s1-platinum', weapon: 'w-s1-diamond' });
  assert.equal(eq.frame, 'f-s1-platinum');
  assert.equal(eq.character, 'c-s1-platinum');
  assert.equal(eq.weapon, 'w-default', 'Diamant-Waffe nicht erreicht');
  // Nur einmal vergeben, gesehen-Markierung bleibt
  assert.equal(progress.seenRewards(a.id), 1);
  const again = progress.profile(a.id);
  assert.equal(again.ranked.rewards.length, 1);
  assert.equal(again.ranked.rewards[0].seen, true);
  // Neue Saison: Einstufung nicht beendet → keine Belohnung für Saison 2
  raw.prepare('INSERT INTO ranked_ratings (account_id, season, rating, peak, games) VALUES (?, 2, 1500, 0, 3)').run(a.id);
  setNow(seasonStart(3) + DAY);
  assert.deepEqual(progress.profile(a.id).ranked.rewards.map((r) => r.season), [1]);
  const hist = progress.profile(a.id).ranked.history.find((h) => h.season === 2);
  assert.equal(hist.placed, false);
  assert.equal(hist.tier, null);
});

test('Neue Saison: weich zurückgesetzt, wieder 5 Platzierungsspiele', async (t) => {
  const { raw, progress, a, setNow } = await progressAt(t);
  progress.ensure(a.id, 'Felix');
  raw.prepare('INSERT INTO ranked_ratings (account_id, season, rating, peak, games) VALUES (?, 1, 1600, 1650, 30)').run(a.id);
  setNow(seasonStart(2) + DAY);
  const stake = progress.rankedStake(a.id);
  assert.deepEqual({ before: stake.before, entry: stake.entry, placement: stake.placement }, { before: 1300, entry: 0, placement: 1 });
  const prof = progress.profile(a.id);
  assert.equal(prof.ranked.placement.done, false);
  assert.equal(prof.ranked.tier, null);
});

// ---------- Rahmen und Titel im Spiel ----------

function fakeTransport() {
  const sent = [];
  return { sent, toRoom: (room, ev, ...args) => sent.push({ to: room, ev, args }), toSocket: (sid, ev, ...args) => sent.push({ to: sid, ev, args }), leaveRoom: () => {} };
}

test('Lobby und Kader zeigen Rahmen und Titel, ohne beides keine Felder', () => {
  const transport = fakeTransport();
  const room = new Room({ id: 'S-1', mode: 'single', code: null, maxPlayers: 4, lobbyWait: 30, transport, db: null, log: silent, seed: 5 });
  room.addHuman('sock-1', 'Tester', 'aiko', { id: 9, name: 'Tester' }, null, { level: 12, skins: { character: 'c-s1-p10', weapon: 'w-default', frame: 'f-s1-gold', title: 't-s1-p1' } });
  for (let i = 0; i < 4 * 30 && room.state !== 'playing'; i++) room.tick(TICK_DT);
  const lobby = transport.sent.filter((m) => m.ev === 'lobby').pop()?.args[0];
  if (lobby) {
    const me = lobby.players.find((p) => p.name === 'Tester');
    assert.equal(me.frame, 'f-s1-gold');
    assert.equal(me.title, 't-s1-p1');
  }
  const start = transport.sent.find((m) => m.ev === 'matchStart').args[0];
  const me = start.players.find((p) => p.id === start.you);
  assert.equal(me.frame, 'f-s1-gold');
  assert.equal(me.title, 't-s1-p1');
  assert.deepEqual(me.skin, ['c-s1-p10', 'w-default']);
  const bot = start.players.find((p) => p.bot);
  assert.equal(bot.frame, undefined);
  assert.equal(bot.title, undefined);
});
