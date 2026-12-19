// Fortschritt angemeldeter Spieler: XP und Level, Erfolge, Skins, erweiterte Statistik und Ranked-Wertung.
// Läuft innerhalb der Datenbank-Transaktion, die eine Partie speichert (siehe db.js createRecorder).
import { levelFromXp, matchXp, legacyXp, newAchievements, achievementById, ACHIEVEMENT_IDS } from '../shared/progression.js';
import { sanitizeSkins, newlyUnlocked, unlockedSkins, DEFAULT_CHARACTER_SKIN, DEFAULT_WEAPON_SKIN } from '../shared/skins.js';
import { seasonAt, seasonStartRating, rankedOutcome, entryCost, tierIndex, tierFor, START_RATING, PLACEMENT_GAMES, inPlacement, placementOutcome } from '../shared/ranked.js';
import { passTier, passXpFor, passRewards, passRewardsBetween, seasonRewardItems, sanitizeExtras, themeFor, seasonItem, DEFAULT_FRAME, DEFAULT_TITLE } from '../shared/season.js';
import { BASE_WEAPONS } from '../shared/weapons.js';
import { questsFor, questPeriods, questGain } from '../shared/quests.js';

export const PROGRESS_SCHEMA = `
CREATE TABLE IF NOT EXISTS account_progress (
  account_id INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  xp INTEGER NOT NULL DEFAULT 0,
  skin_character TEXT NOT NULL DEFAULT '${DEFAULT_CHARACTER_SKIN}',
  skin_weapon TEXT NOT NULL DEFAULT '${DEFAULT_WEAPON_SKIN}',
  headshots INTEGER NOT NULL DEFAULT 0,
  revives INTEGER NOT NULL DEFAULT 0,
  longest_kill REAL NOT NULL DEFAULT 0,
  play_seconds INTEGER NOT NULL DEFAULT 0,
  top10 INTEGER NOT NULL DEFAULT 0,
  duo_wins INTEGER NOT NULL DEFAULT 0,
  squad_wins INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS account_weapon_kills (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  weapon TEXT NOT NULL,
  kills INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (account_id, weapon)
);
CREATE TABLE IF NOT EXISTS account_map_wins (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  map TEXT NOT NULL,
  wins INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (account_id, map)
);
CREATE TABLE IF NOT EXISTS account_achievements (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  achievement TEXT NOT NULL,
  unlocked_at TEXT NOT NULL,
  PRIMARY KEY (account_id, achievement)
);
CREATE TABLE IF NOT EXISTS ranked_ratings (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  season INTEGER NOT NULL,
  rating INTEGER NOT NULL,
  peak INTEGER NOT NULL,
  games INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0,
  kills INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT,
  PRIMARY KEY (account_id, season)
);
CREATE INDEX IF NOT EXISTS idx_ranked_season ON ranked_ratings(season, rating DESC);
CREATE TABLE IF NOT EXISTS account_quests (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  period TEXT NOT NULL,
  quest TEXT NOT NULL,
  progress INTEGER NOT NULL DEFAULT 0,
  done_at TEXT,
  PRIMARY KEY (account_id, period, quest)
);
CREATE TABLE IF NOT EXISTS account_battlepass (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  season INTEGER NOT NULL,
  xp INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (account_id, season)
);
CREATE TABLE IF NOT EXISTS account_season_rewards (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  season INTEGER NOT NULL,
  tier TEXT NOT NULL,
  granted_at TEXT NOT NULL,
  seen INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (account_id, season)
);
`;

// Spalten, die ältere Datenbanken noch nicht haben
export function migrateProgress(db) {
  const has = (table, col) => db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col);
  if (!has('match_players', 'account_id')) db.exec('ALTER TABLE match_players ADD COLUMN account_id INTEGER');
  if (!has('matches', 'map')) db.exec('ALTER TABLE matches ADD COLUMN map TEXT');
  if (!has('matches', 'ranked')) db.exec('ALTER TABLE matches ADD COLUMN ranked INTEGER NOT NULL DEFAULT 0');
  if (!has('matches', 'team_size')) db.exec('ALTER TABLE matches ADD COLUMN team_size INTEGER NOT NULL DEFAULT 1');
  if (!has('matches', 'event')) db.exec('ALTER TABLE matches ADD COLUMN event TEXT');
  // 1.50.0: Rahmen und Titel (Battle Pass, Saison-Belohnungen)
  if (!has('account_progress', 'skin_frame')) db.exec(`ALTER TABLE account_progress ADD COLUMN skin_frame TEXT NOT NULL DEFAULT '${DEFAULT_FRAME}'`);
  if (!has('account_progress', 'skin_title')) db.exec(`ALTER TABLE account_progress ADD COLUMN skin_title TEXT NOT NULL DEFAULT '${DEFAULT_TITLE}'`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_match_players_account ON match_players(account_id)');
}

const KILL_WEAPONS = new Set([...Object.keys(BASE_WEAPONS), 'frag', 'crash']);

export function createProgress(db, now = () => new Date()) {
  const st = {
    progress: db.prepare(`SELECT xp, skin_character AS skinCharacter, skin_weapon AS skinWeapon, skin_frame AS skinFrame, skin_title AS skinTitle, headshots, revives,
      longest_kill AS longestKill, play_seconds AS playSeconds, top10, duo_wins AS duoWins, squad_wins AS squadWins
      FROM account_progress WHERE account_id = ?`),
    insertProgress: db.prepare('INSERT OR IGNORE INTO account_progress (account_id, xp) VALUES (?, ?)'),
    updateProgress: db.prepare(`UPDATE account_progress SET xp = xp + @xp, headshots = headshots + @headshots,
      revives = revives + @revives, longest_kill = MAX(longest_kill, @longest), play_seconds = play_seconds + @seconds,
      top10 = top10 + @top10, duo_wins = duo_wins + @duoWin, squad_wins = squad_wins + @squadWin WHERE account_id = @id`),
    addXp: db.prepare('UPDATE account_progress SET xp = xp + ? WHERE account_id = ?'),
    setSkins: db.prepare('UPDATE account_progress SET skin_character = ?, skin_weapon = ?, skin_frame = ?, skin_title = ? WHERE account_id = ?'),
    weaponKills: db.prepare('SELECT weapon, kills FROM account_weapon_kills WHERE account_id = ? ORDER BY kills DESC, weapon'),
    addWeaponKills: db.prepare(`INSERT INTO account_weapon_kills (account_id, weapon, kills) VALUES (?, ?, ?)
      ON CONFLICT(account_id, weapon) DO UPDATE SET kills = kills + excluded.kills`),
    mapWins: db.prepare('SELECT map, wins FROM account_map_wins WHERE account_id = ?'),
    addMapWin: db.prepare(`INSERT INTO account_map_wins (account_id, map, wins) VALUES (?, ?, 1)
      ON CONFLICT(account_id, map) DO UPDATE SET wins = wins + 1`),
    achievements: db.prepare('SELECT achievement AS id, unlocked_at AS at FROM account_achievements WHERE account_id = ? ORDER BY unlocked_at, achievement'),
    addAchievement: db.prepare('INSERT OR IGNORE INTO account_achievements (account_id, achievement, unlocked_at) VALUES (?, ?, ?)'),
    account: db.prepare('SELECT id, name, created_at AS createdAt FROM accounts WHERE id = ?'),
    accountByKey: db.prepare('SELECT id, name, created_at AS createdAt FROM accounts WHERE name_key = ?'),
    stats: db.prepare(`SELECT matches, wins, kills, deaths, damage, best_place AS bestPlace, last_played AS lastPlayed
      FROM player_stats WHERE name = ?`),
    rating: db.prepare('SELECT season, rating, peak, games, wins, kills FROM ranked_ratings WHERE account_id = ? AND season = ?'),
    lastRating: db.prepare('SELECT season, rating, peak FROM ranked_ratings WHERE account_id = ? AND season < ? ORDER BY season DESC LIMIT 1'),
    ratings: db.prepare('SELECT season, rating, peak, games, wins, kills FROM ranked_ratings WHERE account_id = ? ORDER BY season DESC'),
    bestPeak: db.prepare(`SELECT MAX(peak) AS peak FROM ranked_ratings WHERE account_id = ? AND games >= ${PLACEMENT_GAMES}`),
    insertRating: db.prepare('INSERT OR IGNORE INTO ranked_ratings (account_id, season, rating, peak, updated_at) VALUES (?, ?, ?, ?, ?)'),
    // Höchstwert zählt erst ab der letzten Platzierungspartie (dort = Einstufung)
    updateRating: db.prepare(`UPDATE ranked_ratings SET rating = @rating,
      peak = CASE WHEN games + 1 < ${PLACEMENT_GAMES} THEN peak WHEN games + 1 = ${PLACEMENT_GAMES} THEN @rating ELSE MAX(peak, @rating) END, games = games + 1,
      wins = wins + @win, kills = kills + @kills, updated_at = @now WHERE account_id = @id AND season = @season`),
    payEntry: db.prepare('UPDATE ranked_ratings SET rating = MAX(0, rating - @entry), updated_at = @now WHERE account_id = @id AND season = @season'),
    rankedTop: db.prepare(`SELECT a.name, r.rating, r.peak, r.games, r.wins FROM ranked_ratings r JOIN accounts a ON a.id = r.account_id
      WHERE r.season = ? AND r.games >= ${PLACEMENT_GAMES} ORDER BY r.rating DESC, r.games DESC LIMIT ?`),
    passXp: db.prepare('SELECT season, xp FROM account_battlepass WHERE account_id = ? ORDER BY season'),
    passRow: db.prepare('SELECT xp FROM account_battlepass WHERE account_id = ? AND season = ?'),
    addPassXp: db.prepare(`INSERT INTO account_battlepass (account_id, season, xp) VALUES (?, ?, ?)
      ON CONFLICT(account_id, season) DO UPDATE SET xp = xp + excluded.xp`),
    finishedSeasons: db.prepare(`SELECT r.season, r.peak FROM ranked_ratings r WHERE r.account_id = ? AND r.season < ? AND r.games >= ${PLACEMENT_GAMES}
      AND NOT EXISTS (SELECT 1 FROM account_season_rewards w WHERE w.account_id = r.account_id AND w.season = r.season)`),
    addSeasonReward: db.prepare('INSERT OR IGNORE INTO account_season_rewards (account_id, season, tier, granted_at) VALUES (?, ?, ?, ?)'),
    seasonRewards: db.prepare('SELECT season, tier, granted_at AS at, seen FROM account_season_rewards WHERE account_id = ? ORDER BY season DESC'),
    seenRewards: db.prepare('UPDATE account_season_rewards SET seen = 1 WHERE account_id = ?'),
    questRows: db.prepare('SELECT quest, progress, done_at AS doneAt FROM account_quests WHERE account_id = ? AND period = ?'),
    upsertQuest: db.prepare(`INSERT INTO account_quests (account_id, period, quest, progress, done_at) VALUES (@id, @period, @quest, @progress, @doneAt)
      ON CONFLICT(account_id, period, quest) DO UPDATE SET progress = excluded.progress, done_at = COALESCE(account_quests.done_at, excluded.done_at)`),
    purgeQuests: db.prepare('DELETE FROM account_quests WHERE account_id = ? AND period NOT IN (?, ?)'),
    recent: db.prepare(`SELECT m.id, m.ended_at AS endedAt, m.duration_s AS duration, m.mode, m.map, m.ranked, m.team_size AS team, m.event,
      m.participants, mp.place, mp.kills, mp.damage, mp.character
      FROM match_players mp JOIN matches m ON m.id = mp.match_id WHERE mp.account_id = ? ORDER BY m.id DESC LIMIT ?`),
  };

  // Fortschrittszeile anlegen. Wer schon vor 1.43.0 gespielt hat, bekommt XP und Erfolge aus der bisherigen Statistik.
  // Liefert null, wenn es das Konto nicht (mehr) gibt (z. B. während der Partie gelöscht).
  function ensure(accountId, name) {
    let row = st.progress.get(accountId);
    if (row) return row;
    if (!st.account.get(accountId)) return null;
    const stats = name ? st.stats.get(name) : null;
    st.insertProgress.run(accountId, legacyXp(stats));
    if (stats) {
      const totals = totalsFor(accountId, name);
      const at = now().toISOString();
      for (const id of newAchievements([], totals, null)) st.addAchievement.run(accountId, id, at);
    }
    row = st.progress.get(accountId);
    return row;
  }

  function ownedAchievements(accountId) {
    return st.achievements.all(accountId).map((a) => a.id).filter((id) => ACHIEVEMENT_IDS.includes(id));
  }

  // Saison-Belohnungen für beendete Saisons nachtragen (Höchstrang nach abgeschlossener Einstufung).
  // Läuft beim Laden von Profil, Ausrüstung und nach jeder Partie; es gibt keinen Zeitplan, der sie verteilen muss.
  function grantSeasonRewards(accountId) {
    const current = seasonAt(now().getTime()).number;
    const at = now().toISOString();
    for (const r of st.finishedSeasons.all(accountId, current)) st.addSeasonReward.run(accountId, r.season, tierFor(r.peak).id, at);
  }

  // Alle freigeschalteten Saison-Gegenstände (Battle Pass aller Saisons + Saison-Belohnungen)
  function seasonItemsOwned(accountId) {
    const ids = [];
    for (const row of st.passXp.all(accountId)) {
      const tier = passTier(row.xp).tier;
      for (const it of passRewards(row.season).slice(0, tier)) ids.push(it.id);
    }
    for (const r of st.seasonRewards.all(accountId)) for (const it of seasonRewardItems(r.season, r.tier)) ids.push(it.id);
    return ids;
  }

  // Erfolge + Saison-Gegenstände: entscheidet, welche Skins, Rahmen und Titel man tragen darf
  function ownedAll(accountId) {
    grantSeasonRewards(accountId);
    return [...ownedAchievements(accountId), ...seasonItemsOwned(accountId)];
  }

  function equipped(row, level, owned) {
    return {
      ...sanitizeSkins({ character: row.skinCharacter, weapon: row.skinWeapon }, level, owned),
      ...sanitizeExtras({ frame: row.skinFrame, title: row.skinTitle }, owned),
    };
  }

  // Battle Pass der laufenden Saison
  function passState(accountId) {
    const season = seasonAt(now().getTime());
    const xp = st.passRow.get(accountId, season.number)?.xp || 0;
    const theme = themeFor(season.number);
    return { season: season.number, name: theme.name, color: theme.color, start: season.start, end: season.end, xp, ...passTier(xp) };
  }

  // Summen für die Erfolge
  function totalsFor(accountId, name) {
    const s = (name && st.stats.get(name)) || {};
    const pr = st.progress.get(accountId) || {};
    const weaponKills = Object.fromEntries(st.weaponKills.all(accountId).map((r) => [r.weapon, r.kills]));
    const mapWins = Object.fromEntries(st.mapWins.all(accountId).map((r) => [r.map, r.wins]));
    const peak = st.bestPeak.get(accountId)?.peak;
    return {
      matches: s.matches || 0, wins: s.wins || 0, kills: s.kills || 0, damage: s.damage || 0,
      headshots: pr.headshots || 0, revives: pr.revives || 0, longestKill: pr.longestKill || 0,
      weaponKills, mapWins, duoWins: pr.duoWins || 0, squadWins: pr.squadWins || 0,
      rankedTier: peak != null ? tierIndex(peak) : -1,
      level: levelFromXp(pr.xp || 0).level,
    };
  }

  // Wertung der laufenden Saison (beim ersten Ranked-Spiel der Saison mit weichem Rücksetzen angelegt)
  function seasonRating(accountId, season) {
    let r = st.rating.get(accountId, season);
    if (!r) {
      const prev = st.lastRating.get(accountId, season);
      const start = seasonStartRating(prev ? prev.rating : null);
      st.insertRating.run(accountId, season, start, 0, now().toISOString());
      r = st.rating.get(accountId, season);
    }
    return r;
  }

  // Einsatz beim Start einer Ranked-Partie: sofort von der Wertung abgezogen (Verlassen oder Absturz bringt ihn
  // nicht zurück). Liefert { season, before, entry, after } oder null (kein Konto).
  function rankedStake(accountId) {
    if (!st.account.get(accountId)) return null;
    const season = seasonAt(now().getTime()).number;
    const r = seasonRating(accountId, season);
    // Platzierungsspiele: kein Einsatz
    if (inPlacement(r.games)) return { season, before: r.rating, entry: 0, after: r.rating, placement: r.games + 1, placementGames: PLACEMENT_GAMES };
    const entry = entryCost(r.rating);
    if (entry > 0) st.payEntry.run({ id: accountId, season, entry, now: now().toISOString() });
    return { season, before: r.rating, entry, after: Math.max(0, r.rating - entry) };
  }

  // Ranked-Ergebnisse einer Partie: Punkte für Platz und Ausschaltungen; der Einsatz wurde beim Start gezahlt
  // (p.stake). Fehlt er (z. B. Datenbankfehler beim Start), wird er hier abgezogen.
  function rankedResults(m) {
    const results = new Map();
    const total = m.teamCount || m.participants.length;
    for (const p of m.participants) {
      if (p.isBot || !p.accountId || !st.account.get(p.accountId)) continue;
      const stake = p.stake && p.stake.season ? p.stake : null;
      const season = stake ? stake.season : seasonAt(now().getTime()).number;
      const r = seasonRating(p.accountId, season);
      if (inPlacement(r.games)) {
        results.set(p.accountId, { ...placementOutcome({ rating: r.rating, place: p.place, total, kills: p.kills, game: r.games + 1 }), season });
        continue;
      }
      const out = stake
        ? rankedOutcome({ rating: r.rating + stake.entry, entry: stake.entry, place: p.place, total, kills: p.kills })
        : rankedOutcome({ rating: r.rating, place: p.place, total, kills: p.kills });
      results.set(p.accountId, { ...out, season });
    }
    return { results };
  }

  // Aufgaben einer Person zum Zeitpunkt ms: { daily: { key, resetsAt, quests }, weekly: { … } }
  // quests = [{ id, text, goal, xp, unit, progress, done }]
  function questState(accountId, ms = now().getTime()) {
    const periods = questPeriods(ms);
    const out = {};
    for (const [kind, per] of Object.entries(periods)) {
      const rows = new Map(st.questRows.all(accountId, per.key).map((r) => [r.quest, r]));
      out[kind] = {
        key: per.key,
        resetsAt: per.resetsAt,
        quests: questsFor(accountId, per.key).map((q) => {
          const r = rows.get(q.id);
          return { id: q.id, text: q.text, goal: q.goal, xp: q.xp, unit: q.unit || null, progress: r ? Math.min(q.goal, r.progress) : 0, done: !!r?.doneAt };
        }),
      };
    }
    return out;
  }

  // Fortschritt einer Partie in die Aufgaben eintragen. Liefert { quests: [Änderungen], xp: XP für erledigte }.
  // m = Werte der Partie (siehe questGain in shared/quests.js)
  function advanceQuests(accountId, m) {
    const ms = now().getTime();
    const periods = questPeriods(ms);
    const at = now().toISOString();
    const changes = [];
    let xp = 0;
    for (const [kind, per] of Object.entries(periods)) {
      const rows = new Map(st.questRows.all(accountId, per.key).map((r) => [r.quest, r]));
      for (const q of questsFor(accountId, per.key)) {
        const row = rows.get(q.id);
        const before = row ? Math.min(q.goal, row.progress) : 0;
        if (row?.doneAt) continue;
        const gain = questGain(q, m);
        if (gain <= 0) continue;
        const after = Math.min(q.goal, before + gain);
        const done = after >= q.goal;
        st.upsertQuest.run({ id: accountId, period: per.key, quest: q.id, progress: after, doneAt: done ? at : null });
        if (done) xp += q.xp;
        changes.push({ id: q.id, kind, text: q.text, goal: q.goal, unit: q.unit || null, before, after, done, xp: done ? q.xp : 0 });
      }
    }
    // Alte Zeiträume aufräumen (nur die laufenden zählen)
    st.purgeQuests.run(accountId, periods.daily.key, periods.weekly.key);
    if (xp) st.addXp.run(xp, accountId);
    return { quests: changes, xp };
  }

  // Eine Person nach der Partie: XP, Statistik, Erfolge, Skins, Ranked. Liefert die Belohnungen für die Anzeige.
  function award(p, m, ranked) {
    const id = p.accountId;
    const name = p.accountName || p.name;
    const before = ensure(id, name);
    if (!before) return null;
    const achievedBefore = ownedAchievements(id);
    const levelBefore = levelFromXp(before.xp).level;
    const total = m.teamCount || m.participants.length;
    const tdm = m.event === 'tdm';
    // Team Deathmatch: Sieg des Teams, aber kein Battle-Royale-Sieg (zählt nicht für Siege, Karten, Erfolge)
    const teamWon = p.place === 1;
    const won = teamWon && !tdm;
    const gained = matchXp({ place: p.place, total, kills: p.kills, damage: p.damage, revives: p.revives || 0, seconds: p.seconds || 0, ranked: !!m.ranked, event: m.event || null, won: teamWon });
    st.updateProgress.run({
      id, xp: gained.total, headshots: p.headshots || 0, revives: p.revives || 0, longest: Math.round(p.longestKill || 0),
      seconds: Math.round(p.seconds || 0), top10: !tdm && p.place <= 10 ? 1 : 0,
      duoWin: won && m.teamSize === 2 ? 1 : 0, squadWin: won && m.teamSize === 4 ? 1 : 0,
    });
    for (const [weapon, n] of Object.entries(p.weaponKills || {})) {
      if (KILL_WEAPONS.has(weapon) && n > 0) st.addWeaponKills.run(id, weapon, n | 0);
    }
    if (won && m.map) st.addMapWin.run(id, m.map);
    // Aufgaben (nicht im Training, nicht bei einer vom Anti-Cheat markierten Partie)
    const quest = m.mode === 'training' || p.cheatFlagged ? { quests: [], xp: 0 } : advanceQuests(id, {
      kills: p.kills || 0, damage: p.damage || 0, headshots: p.headshots || 0, revives: p.revives || 0, seconds: p.seconds || 0,
      place: p.place, total, won: teamWon, weaponKills: p.weaponKills || {}, longestKill: p.longestKill || 0,
      event: m.event || null, team: m.teamSize || 1,
    });

    let rankedInfo = null;
    const res = ranked?.results.get(id);
    if (res) {
      st.updateRating.run({ id, season: res.season, rating: res.after, win: won ? 1 : 0, kills: p.kills, now: now().toISOString() });
      rankedInfo = {
        season: res.season, before: res.before, after: res.after, delta: res.delta, entry: res.entry,
        placement: res.placement, placementId: res.placementId, cutoff: res.cutoff, killPoints: res.killPoints, kills: res.kills,
        tierBefore: tierFor(res.before).id, tierAfter: tierFor(res.after).id,
        ...(res.placementGame ? { placementGame: res.placementGame, placementGames: res.placementGames, placed: res.placed } : {}),
      };
    }

    const totals = totalsFor(id, name);
    const unlocked = newAchievements(achievedBefore, totals, {
      kills: p.kills, place: p.place, won, damage: p.damage, team: m.teamSize, map: m.map, longestKill: p.longestKill || 0, ranked: !!m.ranked,
    });
    const at = now().toISOString();
    let bonus = 0;
    for (const a of unlocked) {
      st.addAchievement.run(id, a, at);
      bonus += achievementById(a)?.xp || 0;
    }
    if (bonus) st.addXp.run(bonus, id);
    const xpAfter = before.xp + gained.total + bonus + quest.xp;
    const lv = levelFromXp(xpAfter);
    // Battle Pass der laufenden Saison: alle XP, Aufgaben doppelt
    const passSeason = seasonAt(now().getTime()).number;
    const passBefore = st.passRow.get(id, passSeason)?.xp || 0;
    const passGain = passXpFor({ matchXp: gained.total, achievementXp: bonus, questXp: quest.xp });
    if (passGain > 0) st.addPassXp.run(id, passSeason, passGain);
    const tBefore = passTier(passBefore);
    const tAfter = passTier(passBefore + passGain);
    const passNew = passRewardsBetween(passSeason, tBefore.tier, tAfter.tier);
    return {
      xp: gained,
      achievementXp: bonus,
      questXp: quest.xp,
      quests: quest.quests,
      xpBefore: before.xp,
      xpAfter,
      levelBefore,
      level: lv,
      achievements: unlocked,
      skins: newlyUnlocked(levelBefore, lv.level, achievedBefore, [...achievedBefore, ...unlocked]),
      ranked: rankedInfo,
      pass: {
        season: passSeason, name: themeFor(passSeason).name, gained: passGain, xpBefore: passBefore, xpAfter: passBefore + passGain,
        tierBefore: tBefore.tier, tier: tAfter, rewards: passNew.map((it) => it.id),
      },
    };
  }

  // Ausrüstung beim Beitritt: geprüfte Skins und Level
  function loadout(accountId, name) {
    const row = ensure(accountId, name);
    if (!row) return null;
    const level = levelFromXp(row.xp).level;
    return { level, skins: equipped(row, level, ownedAll(accountId)) };
  }

  function setSkins(accountId, name, wanted) {
    const row = ensure(accountId, name);
    if (!row) return null;
    const level = levelFromXp(row.xp).level;
    const owned = ownedAll(accountId);
    const current = { character: row.skinCharacter, weapon: row.skinWeapon, frame: row.skinFrame, title: row.skinTitle };
    // Nicht freigeschaltete Wünsche ändern nichts (das Getragene bleibt)
    const ok = { ...sanitizeSkins(wanted, level, owned), ...sanitizeExtras(wanted, owned) };
    const next = { ...current };
    for (const k of Object.keys(current)) if (k in wanted && ok[k] === wanted[k]) next[k] = wanted[k];
    const skins = sanitizeSkins(next, level, owned);
    const extras = sanitizeExtras(next, owned);
    st.setSkins.run(skins.character, skins.weapon, extras.frame, extras.title, accountId);
    return { ...skins, ...extras };
  }

  function buildProfile(account, own = true) {
    const row = ensure(account.id, account.name);
    const ownedIds = ownedAll(account.id);
    const stats = st.stats.get(account.name) || { matches: 0, wins: 0, kills: 0, deaths: 0, damage: 0, bestPlace: null, lastPlayed: null };
    const weaponKills = st.weaponKills.all(account.id);
    const achievements = st.achievements.all(account.id).filter((a) => ACHIEVEMENT_IDS.includes(a.id));
    const lv = levelFromXp(row.xp);
    const season = seasonAt(now().getTime());
    const ratings = st.ratings.all(account.id);
    const current = ratings.find((r) => r.season === season.number) || null;
    const prevSeason = ratings.find((r) => r.season < season.number);
    const rating = current ? current.rating : seasonStartRating(prevSeason ? prevSeason.rating : null);
    const games = current ? current.games : 0;
    const placing = games < PLACEMENT_GAMES;
    const eq = equipped(row, lv.level, ownedIds);
    const rewards = st.seasonRewards.all(account.id).map((r) => ({ season: r.season, tier: r.tier, at: r.at, seen: !!r.seen, items: seasonRewardItems(r.season, r.tier).map((it) => it.id) }));
    return {
      name: account.name,
      since: account.createdAt,
      xp: row.xp,
      level: lv,
      stats: {
        ...stats,
        kd: stats.deaths ? Math.round((stats.kills / stats.deaths) * 100) / 100 : stats.kills,
        winRate: stats.matches ? Math.round((stats.wins / stats.matches) * 1000) / 10 : 0,
        avgDamage: stats.matches ? Math.round(stats.damage / stats.matches) : 0,
        headshots: row.headshots, revives: row.revives, longestKill: row.longestKill, playSeconds: row.playSeconds,
        top10: row.top10, duoWins: row.duoWins, squadWins: row.squadWins,
      },
      favoriteWeapon: weaponKills.find((w) => w.weapon !== 'crash') || null,
      weaponKills,
      achievements,
      ranked: {
        season: season.number, seasonStart: season.start, seasonEnd: season.end,
        // Während der Platzierungsspiele bleiben Wertung und Stufe für andere verborgen
        rating: placing && !own ? null : rating, tier: placing ? null : tierFor(rating).id,
        peak: placing ? null : current.peak, games, wins: current ? current.wins : 0, kills: current ? current.kills : 0,
        placement: { played: Math.min(games, PLACEMENT_GAMES), games: PLACEMENT_GAMES, done: !placing },
        history: ratings.filter((r) => r.season !== season.number).map((r) => ({
          ...r, placed: r.games >= PLACEMENT_GAMES, tier: r.games >= PLACEMENT_GAMES ? tierFor(r.peak).id : null,
        })),
        rewards,
      },
      pass: passState(account.id),
      recent: st.recent.all(account.id, 10),
      skins: {
        equipped: eq,
        unlocked: unlockedSkins(lv.level, ownedIds),
        // Saison-Gegenstände im Besitz (Skins, Rahmen, Titel aus Battle Pass und Saison-Belohnungen)
        seasonal: own ? [...new Set(ownedIds.filter((id) => seasonItem(id)))] : [],
      },
    };
  }

  return {
    ensure,
    award,
    rankedResults,
    rankedStake,
    quests: (accountId) => (st.account.get(accountId) ? questState(accountId) : null),
    loadout,
    setSkins,
    profile: (accountId) => {
      const account = st.account.get(accountId);
      return account ? buildProfile(account, true) : null;
    },
    publicProfile: (nameKey) => {
      const account = st.accountByKey.get(nameKey);
      return account ? buildProfile(account, false) : null;
    },
    // Neue Saison-Belohnungen gesehen (Hinweis im Menü nicht mehr zeigen)
    seenRewards: (accountId) => (st.account.get(accountId) ? st.seenRewards.run(accountId).changes : 0),
    pass: (accountId) => (st.account.get(accountId) ? passState(accountId) : null),
    rankedLeaderboard: (limit = 10) => {
      const season = seasonAt(now().getTime()).number;
      return { season, players: st.rankedTop.all(season, limit).map((r) => ({ ...r, tier: tierFor(r.rating).id })) };
    },
    START_RATING,
  };
}
