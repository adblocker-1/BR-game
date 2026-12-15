// SQLite-Persistenz (better-sqlite3). Die Datenbank ist für das Spielen nicht
// zwingend erforderlich: Fällt sie aus, läuft das Spiel weiter und Fehler werden protokolliert.
import fs from 'node:fs';
import path from 'node:path';
import { isGenericName } from './game/validation.js';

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
CREATE TABLE IF NOT EXISTS name_owners (
  name TEXT PRIMARY KEY COLLATE NOCASE,
  key_hash TEXT NOT NULL,
  claimed_at TEXT NOT NULL
);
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
`;

function nullDb(reason) {
  return {
    available: false,
    reason,
    recordMatch() {},
    leaderboard() { return []; },
    playerStats() { return null; },
    recentMatches() { return []; },
    nameOwner() { return null; },
    purgeGenericNames() { return 0; },
    close() {},
  };
}

// Treiber laden; null, wenn better-sqlite3 nicht verfügbar ist
async function loadDriver(log) {
  try {
    return (await import('better-sqlite3')).default;
  } catch (err) {
    log.error(`[DB] better-sqlite3 konnte nicht geladen werden (${err.message}). `
      + 'Statistiken werden NICHT gespeichert. Abhilfe: "npm rebuild better-sqlite3" bzw. Build-Werkzeuge installieren (siehe README).');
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
    return { db };
  } catch (err) {
    log.error(`[DB] Datenbank ${dbPath} konnte nicht geöffnet werden: ${err.message}. Statistiken werden NICHT gespeichert.`);
    try { db?.close(); } catch { /* ignorieren */ }
    return { error: err.message };
  }
}

function prepareStatements(db) {
  const columns = 'name, matches, wins, kills, deaths, damage, best_place AS bestPlace, last_played AS lastPlayed';
  return {
    insertMatch: db.prepare(`INSERT INTO matches
      (room_id, mode, seed, started_at, ended_at, duration_s, winner_name, winner_is_bot, participants, humans)
      VALUES (@roomId, @mode, @seed, @startedAt, @endedAt, @duration, @winner, @winnerIsBot, @participants, @humans)`),
    insertPlayer: db.prepare(`INSERT INTO match_players
      (match_id, name, character, is_bot, place, kills, damage)
      VALUES (@matchId, @name, @character, @isBot, @place, @kills, @damage)`),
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
    selectLeaderboard: db.prepare(`SELECT ${columns} FROM player_stats ORDER BY wins DESC, kills DESC, matches ASC LIMIT ?`),
    selectPlayer: db.prepare(`SELECT ${columns} FROM player_stats WHERE name = ?`),
    selectOwner: db.prepare('SELECT key_hash AS keyHash FROM name_owners WHERE name = ?'),
    claimName: db.prepare('INSERT OR IGNORE INTO name_owners (name, key_hash, claimed_at) VALUES (?, ?, ?)'),
    // Kandidaten für die Bereinigung; das genaue Muster prüft isGenericName()
    selectSpielerNames: db.prepare("SELECT name FROM player_stats WHERE name LIKE 'spieler%' UNION SELECT name FROM name_owners WHERE name LIKE 'spieler%'"),
    deleteStats: db.prepare('DELETE FROM player_stats WHERE name = ?'),
    deleteOwner: db.prepare('DELETE FROM name_owners WHERE name = ?'),
    selectRecent: db.prepare(`SELECT id, mode, ended_at AS endedAt, duration_s AS duration, winner_name AS winner,
      winner_is_bot AS winnerIsBot, participants, humans FROM matches ORDER BY id DESC LIMIT ?`),
  };
}

// Eine Partie samt Teilnehmern und Statistik in einer Transaktion speichern
function createRecorder(db, st) {
  const recordHuman = (p, endedAt) => {
    // Name beim ersten gewerteten Spiel an das Gerät binden; fremde Namen sammeln keine Punkte
    if (p.keyHash) st.claimName.run(p.name, p.keyHash, endedAt);
    const owner = st.selectOwner.get(p.name)?.keyHash || null;
    if (owner && owner !== p.keyHash) return;
    st.upsertStats.run({
      name: p.name,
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
    });
    const matchId = info.lastInsertRowid;
    for (const p of m.participants) {
      st.insertPlayer.run({
        matchId,
        name: p.name,
        character: p.character,
        isBot: p.isBot ? 1 : 0,
        place: p.place,
        kills: p.kills,
        damage: p.damage,
      });
      if (!p.isBot) recordHuman(p, m.endedAt);
    }
    return matchId;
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

const clampLimit = (limit) => Math.max(1, Math.min(50, limit | 0));

export async function openDatabase(dbPath, log = console) {
  const Database = await loadDriver(log);
  if (Database.error) return nullDb(Database.error);
  const { db, error } = openFile(Database, dbPath, log);
  if (error) return nullDb(error);
  const st = prepareStatements(db);
  const recordTx = createRecorder(db, st);
  const purgeTx = createPurger(db, st);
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
    nameOwner: guarded('Namensbesitz konnte nicht gelesen werden', null, (name) => st.selectOwner.get(name)?.keyHash || null),
    recentMatches: guarded('Partien konnten nicht gelesen werden', [], (limit = 10) => st.selectRecent.all(clampLimit(limit))),
    purgeGenericNames: guarded('Rangliste konnte nicht bereinigt werden', 0, () => purgeTx()),
    close() {
      try { db.close(); } catch { /* ignorieren */ }
    },
  };
}
