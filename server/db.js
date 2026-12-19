// SQLite-Persistenz (better-sqlite3). Die Datenbank ist für das Spielen nicht
// zwingend erforderlich: Fällt sie aus, läuft das Spiel weiter und Fehler werden protokolliert.
import fs from 'node:fs';
import path from 'node:path';
import { isGenericName } from './game/validation.js';
import { createProgress, PROGRESS_SCHEMA, migrateProgress } from './progress.js';
import { createClans, CLAN_SCHEMA } from './clans.js';
import { clanPoints } from '../shared/clans.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS matches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id TEXT NOT NULL,
  mode TEXT NOT NULL,
  seed INTEGER NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT NOT NULL,
  duration_s INTEGER NOT NULL,
  winner_name TEXT,
  winner_is_bot INTEGER NOT NULL DEFAULT 0,
  participants INTEGER NOT NULL,
  humans INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS match_players (
  match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  character TEXT NOT NULL,
  is_bot INTEGER NOT NULL,
  place INTEGER NOT NULL,
  kills INTEGER NOT NULL,
  damage INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_match_players_match ON match_players(match_id);
-- Alte Namensbindung an Geräte (vor 1.23.0); wird nicht mehr befüllt
CREATE TABLE IF NOT EXISTS name_owners (
  name TEXT PRIMARY KEY COLLATE NOCASE,
  key_hash TEXT NOT NULL,
  claimed_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,
  pass_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_login TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_account ON sessions(account_id);
CREATE TABLE IF NOT EXISTS player_stats (
  name TEXT PRIMARY KEY COLLATE NOCASE,
  matches INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0,
  kills INTEGER NOT NULL DEFAULT 0,
  deaths INTEGER NOT NULL DEFAULT 0,
  damage INTEGER NOT NULL DEFAULT 0,
  best_place INTEGER,
  last_played TEXT
);
-- Freundesliste (1.41.0): offene Anfragen und bestätigte Freundschaften (a_id < b_id, je Paar eine Zeile)
CREATE TABLE IF NOT EXISTS friend_requests (
  from_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  to_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (from_id, to_id)
);
CREATE INDEX IF NOT EXISTS idx_friend_requests_to ON friend_requests(to_id);
CREATE TABLE IF NOT EXISTS friendships (
  a_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  b_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (a_id, b_id),
  CHECK (a_id < b_id)
);
CREATE INDEX IF NOT EXISTS idx_friendships_b ON friendships(b_id);
-- Anti-Cheat (1.49.0): Befunde je Person und Partie (ohne IP-Adresse)
CREATE TABLE IF NOT EXISTS anticheat_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  room_id TEXT NOT NULL,
  map TEXT,
  mode TEXT,
  account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  verdict TEXT NOT NULL,
  detail TEXT
);
CREATE INDEX IF NOT EXISTS idx_anticheat_account ON anticheat_reports(account_id);
-- Replays (1.49.0): Aufnahme liegt als Datei im Ordner replays/ neben der Datenbank
CREATE TABLE IF NOT EXISTS replays (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  map TEXT NOT NULL,
  mode TEXT NOT NULL,
  team_size INTEGER NOT NULL DEFAULT 1,
  duration_s INTEGER NOT NULL,
  participants INTEGER NOT NULL,
  winner_name TEXT,
  bytes INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_replays_created ON replays(created_at);
CREATE TABLE IF NOT EXISTS replay_players (
  replay_id TEXT NOT NULL REFERENCES replays(id) ON DELETE CASCADE,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  place INTEGER NOT NULL,
  kills INTEGER NOT NULL,
  PRIMARY KEY (replay_id, account_id)
);
CREATE INDEX IF NOT EXISTS idx_replay_players_account ON replay_players(account_id);
`;

// Obergrenzen der Freundesliste je Konto
export const FRIENDS_MAX = 200;
export const FRIEND_REQUESTS_MAX = 50;

function nullDb(reason) {
  return {
    available: false,
    reason,
    recordMatch() {},
    leaderboard() { return []; },
    playerStats() { return null; },
    recentMatches() { return []; },
    purgeGenericNames() { return 0; },
    createAccount() { return { error: 'unavailable' }; },
    accountByName() { return null; },
    touchLogin() {},
    createSession() { return false; },
    sessionAccount() { return null; },
    deleteSession() {},
    purgeExpiredSessions() { return 0; },
    loadout() { return null; },
    profile() { return null; },
    publicProfile() { return null; },
    setSkins() { return null; },
    rankedLeaderboard() { return { season: null, players: [] }; },
    rankedStake() { return null; },
    quests() { return null; },
    anticheatReport() {},
    anticheatReports() { return []; },
    saveReplay() { return false; },
    replayInfo() { return null; },
    myReplays() { return []; },
    replaysToPrune() { return []; },
    deleteReplay() {},
    friendsOf() { return []; },
    friendRequests() { return { incoming: [], outgoing: [] }; },
    requestFriend() { return 'unavailable'; },
    acceptFriend() { return 'unavailable'; },
    declineFriend() { return false; },
    removeFriend() { return false; },
    clanOf() { return null; },
    clanTag() { return null; },
    clanInfo() { return null; },
    clanMemberIds() { return []; },
    createClan() { return { error: 'unavailable' }; },
    clanInvite() { return { result: 'unavailable' }; },
    clanInvitesFor() { return []; },
    clanAccept() { return { result: 'unavailable' }; },
    clanDecline() { return false; },
    clanLeave() { return { left: false }; },
    clanKick() { return { result: 'unavailable' }; },
    clanSetRole() { return { result: 'unavailable' }; },
    clanSay() { return null; },
    clanMessages() { return []; },
    topClans() { return []; },
    lastWinClip() { return null; },
    close() {},
  };
}

// Treiber laden; null, wenn better-sqlite3 nicht verfügbar ist
async function loadDriver(log) {
  try {
    return (await import('better-sqlite3')).default;
  } catch (err) {
    log.error(`[DB] better-sqlite3 konnte nicht geladen werden (${err.message}). `
      + 'Statistiken werden NICHT gespeichert. Abhilfe: better-sqlite3 selbst kompilieren (siehe README, Abschnitt Systempakete).');
    return { error: err.message };
  }
}

// Datei öffnen und Tabellen anlegen
function openFile(Database, dbPath, log) {
  let db;
  try {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    db.pragma('busy_timeout = 2000');
    db.exec(SCHEMA);
    db.exec(PROGRESS_SCHEMA);
    migrateProgress(db);
    db.exec(CLAN_SCHEMA);
    migrateClips(db);
    return { db };
  } catch (err) {
    log.error(`[DB] Datenbank ${dbPath} konnte nicht geöffnet werden: ${err.message}. Statistiken werden NICHT gespeichert.`);
    try { db?.close(); } catch { /* ignorieren */ }
    return { error: err.message };
  }
}

// Highlight-Clips (1.53.0): Ausschnitt der Siegpartie je Konto in replay_players
function migrateClips(db) {
  const cols = new Set(db.prepare('PRAGMA table_info(replay_players)').all().map((c) => c.name));
  if (!cols.has('clip_from')) db.exec('ALTER TABLE replay_players ADD COLUMN clip_from REAL');
  if (!cols.has('clip_to')) db.exec('ALTER TABLE replay_players ADD COLUMN clip_to REAL');
  if (!cols.has('pov')) db.exec('ALTER TABLE replay_players ADD COLUMN pov INTEGER');
}

function prepareStatements(db) {
  const columns = 'name, matches, wins, kills, deaths, damage, best_place AS bestPlace, last_played AS lastPlayed';
  return {
    insertMatch: db.prepare(`INSERT INTO matches
      (room_id, mode, seed, started_at, ended_at, duration_s, winner_name, winner_is_bot, participants, humans, map, ranked, team_size, event)
      VALUES (@roomId, @mode, @seed, @startedAt, @endedAt, @duration, @winner, @winnerIsBot, @participants, @humans, @map, @ranked, @teamSize, @event)`),
    insertPlayer: db.prepare(`INSERT INTO match_players
      (match_id, name, character, is_bot, place, kills, damage, account_id)
      VALUES (@matchId, @name, @character, @isBot, @place, @kills, @damage, @accountId)`),
    upsertStats: db.prepare(`INSERT INTO player_stats (name, matches, wins, kills, deaths, damage, best_place, last_played)
      VALUES (@name, 1, @win, @kills, @death, @damage, @place, @now)
      ON CONFLICT(name) DO UPDATE SET
        matches = matches + 1,
        wins = wins + excluded.wins,
        kills = kills + excluded.kills,
        deaths = deaths + excluded.deaths,
        damage = damage + excluded.damage,
        best_place = MIN(COALESCE(best_place, excluded.best_place), excluded.best_place),
        last_played = excluded.last_played`),
    // Team Deathmatch: zählt als Partie mit Ausschaltungen und Toden, aber nicht als Sieg oder Platzierung
    upsertStatsTdm: db.prepare(`INSERT INTO player_stats (name, matches, wins, kills, deaths, damage, best_place, last_played)
      VALUES (@name, 1, 0, @kills, @death, @damage, NULL, @now)
      ON CONFLICT(name) DO UPDATE SET
        matches = matches + 1,
        kills = kills + excluded.kills,
        deaths = deaths + excluded.deaths,
        damage = damage + excluded.damage,
        last_played = excluded.last_played`),
    selectLeaderboard: db.prepare(`SELECT ${columns} FROM player_stats ORDER BY wins DESC, kills DESC, matches ASC LIMIT ?`),
    selectPlayer: db.prepare(`SELECT ${columns} FROM player_stats WHERE name = ?`),
    insertAccount: db.prepare('INSERT INTO accounts (name, name_key, pass_hash, created_at) VALUES (?, ?, ?, ?)'),
    selectAccountByKey: db.prepare('SELECT id, name, pass_hash AS passHash FROM accounts WHERE name_key = ?'),
    updateLogin: db.prepare('UPDATE accounts SET last_login = ? WHERE id = ?'),
    insertSession: db.prepare('INSERT INTO sessions (token_hash, account_id, created_at, expires_at) VALUES (?, ?, ?, ?)'),
    selectSession: db.prepare(`SELECT a.id, a.name FROM sessions s JOIN accounts a ON a.id = s.account_id
      WHERE s.token_hash = ? AND s.expires_at > ?`),
    deleteSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
    deleteExpiredSessions: db.prepare('DELETE FROM sessions WHERE expires_at <= ?'),
    // Kandidaten für die Bereinigung; das genaue Muster prüft isGenericName()
    selectSpielerNames: db.prepare("SELECT name FROM player_stats WHERE name LIKE 'spieler%' OR name LIKE 'player%' UNION SELECT name FROM name_owners WHERE name LIKE 'spieler%' OR name LIKE 'player%'"),
    deleteStats: db.prepare('DELETE FROM player_stats WHERE name = ?'),
    deleteOwner: db.prepare('DELETE FROM name_owners WHERE name = ?'),
    selectFriends: db.prepare(`SELECT a.id, a.name FROM friendships f
      JOIN accounts a ON a.id = CASE WHEN f.a_id = @me THEN f.b_id ELSE f.a_id END
      WHERE f.a_id = @me OR f.b_id = @me ORDER BY a.name COLLATE NOCASE`),
    countFriends: db.prepare('SELECT COUNT(*) AS n FROM friendships WHERE a_id = @me OR b_id = @me'),
    selectFriendship: db.prepare('SELECT 1 FROM friendships WHERE a_id = ? AND b_id = ?'),
    insertFriendship: db.prepare('INSERT OR IGNORE INTO friendships (a_id, b_id, created_at) VALUES (?, ?, ?)'),
    deleteFriendship: db.prepare('DELETE FROM friendships WHERE a_id = ? AND b_id = ?'),
    selectIncoming: db.prepare(`SELECT a.id, a.name FROM friend_requests r JOIN accounts a ON a.id = r.from_id
      WHERE r.to_id = ? ORDER BY r.created_at`),
    selectOutgoing: db.prepare(`SELECT a.id, a.name FROM friend_requests r JOIN accounts a ON a.id = r.to_id
      WHERE r.from_id = ? ORDER BY r.created_at`),
    countOutgoing: db.prepare('SELECT COUNT(*) AS n FROM friend_requests WHERE from_id = ?'),
    selectRequest: db.prepare('SELECT 1 FROM friend_requests WHERE from_id = ? AND to_id = ?'),
    insertRequest: db.prepare('INSERT OR IGNORE INTO friend_requests (from_id, to_id, created_at) VALUES (?, ?, ?)'),
    deleteRequest: db.prepare('DELETE FROM friend_requests WHERE from_id = ? AND to_id = ?'),
    insertCheat: db.prepare(`INSERT INTO anticheat_reports (at, room_id, map, mode, account_id, name, kind, verdict, detail)
      VALUES (@at, @roomId, @map, @mode, @accountId, @name, @kind, @verdict, @detail)`),
    selectCheats: db.prepare(`SELECT id, at, room_id AS roomId, map, mode, account_id AS accountId, name, kind, verdict, detail
      FROM anticheat_reports ORDER BY id DESC LIMIT ?`),
    insertReplay: db.prepare(`INSERT OR REPLACE INTO replays (id, created_at, map, mode, team_size, duration_s, participants, winner_name, bytes)
      VALUES (@id, @createdAt, @map, @mode, @teamSize, @duration, @participants, @winner, @bytes)`),
    insertReplayPlayer: db.prepare(`INSERT OR IGNORE INTO replay_players (replay_id, account_id, name, place, kills, clip_from, clip_to, pov)
      VALUES (@replayId, @accountId, @name, @place, @kills, @clipFrom, @clipTo, @pov)`),
    selectReplay: db.prepare(`SELECT id, created_at AS createdAt, map, mode, team_size AS teamSize, duration_s AS duration,
      participants, winner_name AS winner, bytes FROM replays WHERE id = ?`),
    selectMyReplays: db.prepare(`SELECT r.id, r.created_at AS createdAt, r.map, r.mode, r.team_size AS teamSize, r.duration_s AS duration,
      r.participants, r.winner_name AS winner, r.bytes, p.place, p.kills, p.clip_from AS clipFrom, p.clip_to AS clipTo, p.pov
      FROM replay_players p JOIN replays r ON r.id = p.replay_id
      WHERE p.account_id = ? ORDER BY r.created_at DESC LIMIT ?`),
    selectLastClip: db.prepare(`SELECT r.id, r.created_at AS createdAt, r.map, r.mode, r.team_size AS teamSize, r.duration_s AS duration,
      r.participants, p.kills, p.clip_from AS "from", p.clip_to AS "to", p.pov FROM replay_players p JOIN replays r ON r.id = p.replay_id
      WHERE p.account_id = ? AND p.clip_from IS NOT NULL ORDER BY r.created_at DESC LIMIT 1`),
    selectOldReplays: db.prepare('SELECT id FROM replays WHERE created_at < ? ORDER BY created_at'),
    selectReplayIds: db.prepare('SELECT id, bytes FROM replays ORDER BY created_at DESC'),
    deleteReplay: db.prepare('DELETE FROM replays WHERE id = ?'),
    selectRecent: db.prepare(`SELECT id, mode, ended_at AS endedAt, duration_s AS duration, winner_name AS winner,
      winner_is_bot AS winnerIsBot, participants, humans FROM matches ORDER BY id DESC LIMIT ?`),
  };
}

// Eine Partie samt Teilnehmern und Statistik in einer Transaktion speichern. Liefert die ID der Partie und
// je Konto die Belohnungen (XP, Level, Erfolge, Skins, Ranked), siehe progress.js.
function createRecorder(db, st, progress, clans) {
  const recordHuman = (p, endedAt, event) => {
    // In die Rangliste kommen nur angemeldete Spieler (Konto); Gäste werden nicht gewertet
    if (!p.accountId) return;
    if (event === 'tdm') {
      st.upsertStatsTdm.run({ name: p.accountName || p.name, kills: p.kills, death: p.deaths || 0, damage: p.damage, now: endedAt });
      return;
    }
    st.upsertStats.run({
      // Kontoname, auch wenn der Raum den Anzeigenamen wegen Doppelung angepasst hat
      name: p.accountName || p.name,
      win: p.place === 1 ? 1 : 0,
      kills: p.kills,
      death: p.place === 1 ? 0 : 1,
      damage: p.damage,
      place: p.place,
      now: endedAt,
    });
  };
  return db.transaction((m) => {
    const info = st.insertMatch.run({
      roomId: m.roomId,
      mode: m.mode,
      seed: m.seed,
      startedAt: m.startedAt,
      endedAt: m.endedAt,
      duration: m.duration,
      winner: m.winner,
      winnerIsBot: m.winnerIsBot ? 1 : 0,
      participants: m.participants.length,
      humans: m.participants.filter((p) => !p.isBot).length,
      map: m.map || null,
      ranked: m.ranked ? 1 : 0,
      teamSize: m.teamSize || 1,
      event: m.event || null,
    });
    const matchId = info.lastInsertRowid;
    // Ranked: Punkte für Platz und Ausschaltungen (Einsatz beim Start gezahlt)
    const ranked = m.ranked ? progress.rankedResults(m) : null;
    const awards = {};
    for (const p of m.participants) {
      st.insertPlayer.run({
        matchId,
        name: p.name,
        character: p.character,
        isBot: p.isBot ? 1 : 0,
        place: p.place,
        kills: p.kills,
        damage: p.damage,
        accountId: !p.isBot && p.accountId ? p.accountId : null,
      });
      // Custom Game mit eigenen Regeln (shared/custom.js): Partie wird gespeichert, zählt aber für niemanden
      if (m.custom) continue;
      // Fortschritt vor der Statistik anlegen: Sonst zählte diese Partie als „alte“ Statistik (legacyXp)
      if (!p.isBot && p.accountId) progress.ensure(p.accountId, p.accountName || p.name);
      if (!p.isBot) recordHuman(p, m.endedAt, m.event);
      const award = !p.isBot && p.accountId ? progress.award(p, m, ranked) : null;
      // Clan-Punkte (nicht auf dem Trainingsplatz)
      if (!p.isBot && p.accountId && m.mode !== 'training') {
        const clan = clans.record(p.accountId, {
          points: clanPoints({ place: p.place, total: m.teamCount || m.participants.length, kills: p.kills }),
          win: p.place === 1,
          kills: p.kills,
        });
        if (award && clan) award.clan = clan;
      }
      if (award) awards[p.accountId] = award;
    }
    return { matchId: Number(matchId), awards };
  });
}

// Rangliste von automatisch vergebenen Namen (Spieler1234) bereinigen. Entfernt deren
// Ranglistenwerte und die Namensbindung; die Partienhistorie bleibt unverändert.
function createPurger(db, st) {
  return db.transaction(() => {
    const names = st.selectSpielerNames.all().map((r) => r.name).filter(isGenericName);
    for (const name of names) {
      st.deleteStats.run(name);
      st.deleteOwner.run(name);
    }
    return names.length;
  });
}

// Konto anlegen. Alte Ranglistenwerte unter demselben Namen (aus der Zeit vor den Konten)
// gehören nicht dem neuen Konto und werden dabei entfernt.
function createAccountTx(db, st) {
  return db.transaction((name, key, passHash, now) => {
    if (st.selectAccountByKey.get(key)) return { error: 'taken' };
    const info = st.insertAccount.run(name, key, passHash, now);
    st.deleteStats.run(name);
    st.deleteOwner.run(name);
    return { id: Number(info.lastInsertRowid), name };
  });
}

// Freundschaften: je Paar eine Zeile mit der kleineren ID zuerst
const pair = (x, y) => (x < y ? [x, y] : [y, x]);

function createFriendTx(db, st) {
  const isFriend = (x, y) => !!st.selectFriendship.get(...pair(x, y));
  const full = (id) => st.countFriends.get({ me: id }).n >= FRIENDS_MAX;
  const befriend = (x, y) => {
    st.deleteRequest.run(x, y);
    st.deleteRequest.run(y, x);
    st.insertFriendship.run(...pair(x, y), new Date().toISOString());
  };
  // Anfrage senden. Liegt schon eine Anfrage der anderen Person vor, sind beide sofort befreundet.
  const request = db.transaction((from, to) => {
    if (from === to) return 'self';
    if (isFriend(from, to)) return 'already';
    if (st.selectRequest.get(to, from)) {
      if (full(from) || full(to)) return 'limit';
      befriend(from, to);
      return 'accepted';
    }
    if (st.selectRequest.get(from, to)) return 'pending';
    if (full(from) || st.countOutgoing.get(from).n >= FRIEND_REQUESTS_MAX) return 'limit';
    st.insertRequest.run(from, to, new Date().toISOString());
    return 'sent';
  });
  // Anfrage von other annehmen
  const accept = db.transaction((me, other) => {
    if (!st.selectRequest.get(other, me)) return isFriend(me, other) ? 'already' : 'missing';
    if (full(me) || full(other)) return 'limit';
    befriend(me, other);
    return 'accepted';
  });
  return { request, accept };
}

const clampLimit = (limit) => Math.max(1, Math.min(50, limit | 0));

export async function openDatabase(dbPath, log = console) {
  const Database = await loadDriver(log);
  if (Database.error) return nullDb(Database.error);
  const { db, error } = openFile(Database, dbPath, log);
  if (error) return nullDb(error);
  const st = prepareStatements(db);
  const progress = createProgress(db);
  const clans = createClans(db);
  clans.purgeInvites();
  const recordTx = createRecorder(db, st, progress, clans);
  const purgeTx = createPurger(db, st);
  const accountTx = createAccountTx(db, st);
  const friendTx = createFriendTx(db, st);
  log.info(`[DB] SQLite-Datenbank geöffnet: ${path.resolve(dbPath)}`);

  // Datenbankfehler protokollieren statt das Spiel zu stören
  const guarded = (what, fallback, fn) => (...args) => {
    try {
      return fn(...args);
    } catch (err) {
      log.error(`[DB] ${what}: ${err.message}`);
      return fallback;
    }
  };

  return {
    available: true,
    recordMatch: guarded('Partie konnte nicht gespeichert werden', null, (m) => recordTx(m)),
    leaderboard: guarded('Rangliste konnte nicht gelesen werden', [], (limit = 10) => st.selectLeaderboard.all(clampLimit(limit))),
    playerStats: guarded('Statistik konnte nicht gelesen werden', null, (name) => st.selectPlayer.get(name) || null),
    recentMatches: guarded('Partien konnten nicht gelesen werden', [], (limit = 10) => st.selectRecent.all(clampLimit(limit))),
    purgeGenericNames: guarded('Rangliste konnte nicht bereinigt werden', 0, () => purgeTx()),
    // Konten und Sitzungen (key = nameKey() aus auth.js)
    createAccount: guarded('Konto konnte nicht angelegt werden', { error: 'db' }, (name, key, passHash) => {
      try {
        return accountTx(name, key, passHash, new Date().toISOString());
      } catch (err) {
        if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') return { error: 'taken' };
        throw err;
      }
    }),
    accountByName: guarded('Konto konnte nicht gelesen werden', null, (key) => st.selectAccountByKey.get(key) || null),
    touchLogin: guarded('Anmeldezeit konnte nicht gespeichert werden', null, (id) => { st.updateLogin.run(new Date().toISOString(), id); }),
    createSession: guarded('Sitzung konnte nicht gespeichert werden', false, (tokenHash, accountId, expiresAt) => {
      st.insertSession.run(tokenHash, accountId, new Date().toISOString(), expiresAt);
      return true;
    }),
    sessionAccount: guarded('Sitzung konnte nicht gelesen werden', null, (tokenHash) => (tokenHash ? st.selectSession.get(tokenHash, Date.now()) || null : null)),
    deleteSession: guarded('Sitzung konnte nicht gelöscht werden', null, (tokenHash) => { if (tokenHash) st.deleteSession.run(tokenHash); }),
    purgeExpiredSessions: guarded('Alte Sitzungen konnten nicht gelöscht werden', 0, () => st.deleteExpiredSessions.run(Date.now()).changes),
    // Fortschritt (Level, Skins, Statistikseite, Ranked)
    loadout: guarded('Ausrüstung konnte nicht gelesen werden', null, (accountId, name) => progress.loadout(accountId, name)),
    profile: guarded('Profil konnte nicht gelesen werden', null, (accountId) => progress.profile(accountId)),
    publicProfile: guarded('Profil konnte nicht gelesen werden', null, (key) => progress.publicProfile(key)),
    setSkins: guarded('Skins konnten nicht gespeichert werden', null, (accountId, name, wanted) => progress.setSkins(accountId, name, wanted)),
    rankedStake: guarded('Ranked-Einsatz konnte nicht gespeichert werden', null, (accountId) => progress.rankedStake(accountId)),
    quests: guarded('Aufgaben konnten nicht gelesen werden', null, (accountId) => progress.quests(accountId)),
    rankedLeaderboard: guarded('Ranked-Rangliste konnte nicht gelesen werden', { season: null, players: [] }, (limit = 10) => progress.rankedLeaderboard(clampLimit(limit))),
    // Anti-Cheat-Befunde (1.49.0)
    anticheatReport: guarded('Anti-Cheat-Befund konnte nicht gespeichert werden', null, (r) => {
      st.insertCheat.run({
        at: new Date().toISOString(), roomId: r.roomId, map: r.map || null, mode: r.mode || null, accountId: r.accountId || null,
        name: r.name, kind: r.kind, verdict: r.verdict, detail: r.detail ? JSON.stringify(r.detail) : null,
      });
    }),
    anticheatReports: guarded('Anti-Cheat-Befunde konnten nicht gelesen werden', [], (limit = 50) => st.selectCheats.all(Math.max(1, Math.min(1000, limit | 0)))),
    // Replays (1.49.0): Kopfdaten und beteiligte Konten
    saveReplay: guarded('Replay konnte nicht eingetragen werden', false, (r) => {
      db.transaction(() => {
        st.insertReplay.run({
          id: r.id, createdAt: r.createdAt, map: r.map, mode: r.mode, teamSize: r.teamSize || 1, duration: r.duration,
          participants: r.participants, winner: r.winner || null, bytes: r.bytes,
        });
        for (const p of r.accounts || []) st.insertReplayPlayer.run({
          replayId: r.id, accountId: p.accountId, name: p.name, place: p.place, kills: p.kills,
          clipFrom: p.clip ? p.clip.from : null, clipTo: p.clip ? p.clip.to : null, pov: p.clip ? p.clip.pov : null,
        });
      })();
      return true;
    }),
    replayInfo: guarded('Replay konnte nicht gelesen werden', null, (id) => st.selectReplay.get(id) || null),
    myReplays: guarded('Replays konnten nicht gelesen werden', [], (accountId, limit = 30) => st.selectMyReplays.all(accountId, Math.max(1, Math.min(100, limit | 0)))),
    // Aufräumen: alles vor `before` (ISO-Zeit) und alles über keep Stück bzw. maxBytes Byte (älteste zuerst)
    replaysToPrune: guarded('Replays konnten nicht gelesen werden', [], (before, keep, maxBytes) => {
      const old = new Set(st.selectOldReplays.all(before).map((r) => r.id));
      let bytes = 0;
      st.selectReplayIds.all().forEach((r, i) => {
        bytes += r.bytes;
        if (i >= keep || bytes > maxBytes) old.add(r.id);
      });
      return [...old];
    }),
    deleteReplay: guarded('Replay konnte nicht gelöscht werden', null, (id) => { st.deleteReplay.run(id); }),
    // Freundesliste (Konto-IDs)
    friendsOf: guarded('Freunde konnten nicht gelesen werden', [], (id) => st.selectFriends.all({ me: id })),
    friendRequests: guarded('Freundschaftsanfragen konnten nicht gelesen werden', { incoming: [], outgoing: [] }, (id) => ({
      incoming: st.selectIncoming.all(id),
      outgoing: st.selectOutgoing.all(id),
    })),
    // 'sent' | 'accepted' | 'already' | 'pending' | 'self' | 'limit'
    requestFriend: guarded('Freundschaftsanfrage konnte nicht gespeichert werden', 'error', (from, to) => friendTx.request(from, to)),
    // 'accepted' | 'already' | 'missing' | 'limit'
    acceptFriend: guarded('Freundschaft konnte nicht gespeichert werden', 'error', (me, other) => friendTx.accept(me, other)),
    // Eingehende Anfrage ablehnen oder eigene zurückziehen
    declineFriend: guarded('Anfrage konnte nicht gelöscht werden', false, (me, other) => (
      st.deleteRequest.run(other, me).changes + st.deleteRequest.run(me, other).changes > 0
    )),
    removeFriend: guarded('Freundschaft konnte nicht gelöscht werden', false, (me, other) => st.deleteFriendship.run(...pair(me, other)).changes > 0),
    // Clans (1.53.0), siehe server/clans.js
    clanOf: guarded('Clan konnte nicht gelesen werden', null, (accountId) => clans.clanOf(accountId)),
    clanTag: guarded('Clan konnte nicht gelesen werden', null, (accountId) => clans.tagOf(accountId)),
    clanInfo: guarded('Clan konnte nicht gelesen werden', null, (clanId) => clans.clanInfo(clanId)),
    clanMemberIds: guarded('Clan konnte nicht gelesen werden', [], (clanId) => clans.memberIds(clanId)),
    createClan: guarded('Clan konnte nicht angelegt werden', { error: 'db' }, (accountId, tag, name) => clans.create(accountId, tag, name)),
    clanInvite: guarded('Clan-Einladung konnte nicht gespeichert werden', { result: 'error' }, (a, b, from) => clans.invite(a, b, from)),
    clanInvitesFor: guarded('Clan-Einladungen konnten nicht gelesen werden', [], (accountId) => clans.invitesFor(accountId)),
    clanAccept: guarded('Clan-Einladung konnte nicht angenommen werden', { result: 'error' }, (accountId, clanId) => clans.accept(accountId, clanId)),
    clanDecline: guarded('Clan-Einladung konnte nicht gelöscht werden', false, (accountId, clanId) => clans.decline(accountId, clanId)),
    clanLeave: guarded('Clan konnte nicht verlassen werden', { left: false }, (accountId) => clans.leave(accountId)),
    clanKick: guarded('Mitglied konnte nicht entfernt werden', { result: 'error' }, (a, b) => clans.kick(a, b)),
    clanSetRole: guarded('Rolle konnte nicht geändert werden', { result: 'error' }, (a, b, role) => clans.setRole(a, b, role)),
    clanSay: guarded('Clan-Nachricht konnte nicht gespeichert werden', null, (clanId, name, text) => clans.say(clanId, name, text)),
    clanMessages: guarded('Clan-Chat konnte nicht gelesen werden', [], (clanId) => clans.messages(clanId)),
    topClans: guarded('Clan-Rangliste konnte nicht gelesen werden', [], (limit = 10) => clans.top(limit)),
    // Highlight-Clip der letzten Siegpartie eines Kontos (solange das Replay existiert)
    lastWinClip: guarded('Clip konnte nicht gelesen werden', null, (accountId) => st.selectLastClip.get(accountId) || null),
    close() {
      try { db.close(); } catch { /* ignorieren */ }
    },
  };
}
