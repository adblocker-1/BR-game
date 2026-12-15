// SQLite-Persistenz (better-sqlite3). Die Datenbank ist für das Spielen nicht
// zwingend erforderlich: Fällt sie aus, läuft das Spiel weiter und Fehler werden protokolliert.
import fs from 'node:fs';
import path from 'node:path';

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
    close() {},
  };
}

export async function openDatabase(dbPath, log = console) {
  let Database;
  try {
    ({ default: Database } = await import('better-sqlite3'));
  } catch (err) {
    log.error(`[DB] better-sqlite3 konnte nicht geladen werden (${err.message}). `
      + 'Statistiken werden NICHT gespeichert. Abhilfe: "npm rebuild better-sqlite3" bzw. Build-Werkzeuge installieren (siehe README).');
    return nullDb(err.message);
  }

  let db;
  try {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    db.pragma('busy_timeout = 2000');
    db.exec(SCHEMA);
  } catch (err) {
    log.error(`[DB] Datenbank ${dbPath} konnte nicht geöffnet werden: ${err.message}. Statistiken werden NICHT gespeichert.`);
    try { db?.close(); } catch { /* ignorieren */ }
    return nullDb(err.message);
  }

  const insertMatch = db.prepare(`INSERT INTO matches
    (room_id, mode, seed, started_at, ended_at, duration_s, winner_name, winner_is_bot, participants, humans)
    VALUES (@roomId, @mode, @seed, @startedAt, @endedAt, @duration, @winner, @winnerIsBot, @participants, @humans)`);
  const insertPlayer = db.prepare(`INSERT INTO match_players
    (match_id, name, character, is_bot, place, kills, damage)
    VALUES (@matchId, @name, @character, @isBot, @place, @kills, @damage)`);
  const upsertStats = db.prepare(`INSERT INTO player_stats (name, matches, wins, kills, deaths, damage, best_place, last_played)
    VALUES (@name, 1, @win, @kills, @death, @damage, @place, @now)
    ON CONFLICT(name) DO UPDATE SET
      matches = matches + 1,
      wins = wins + excluded.wins,
      kills = kills + excluded.kills,
      deaths = deaths + excluded.deaths,
      damage = damage + excluded.damage,
      best_place = MIN(COALESCE(best_place, excluded.best_place), excluded.best_place),
      last_played = excluded.last_played`);
  const selectLeaderboard = db.prepare(`SELECT name, matches, wins, kills, deaths, damage, best_place AS bestPlace, last_played AS lastPlayed
    FROM player_stats ORDER BY wins DESC, kills DESC, matches ASC LIMIT ?`);
  const selectPlayer = db.prepare(`SELECT name, matches, wins, kills, deaths, damage, best_place AS bestPlace, last_played AS lastPlayed
    FROM player_stats WHERE name = ?`);
  const selectOwner = db.prepare('SELECT key_hash AS keyHash FROM name_owners WHERE name = ?');
  const claimName = db.prepare('INSERT OR IGNORE INTO name_owners (name, key_hash, claimed_at) VALUES (?, ?, ?)');
  const selectRecent = db.prepare(`SELECT id, mode, ended_at AS endedAt, duration_s AS duration, winner_name AS winner,
    winner_is_bot AS winnerIsBot, participants, humans FROM matches ORDER BY id DESC LIMIT ?`);

  const recordTx = db.transaction((m) => {
    const humans = m.participants.filter((p) => !p.isBot).length;
    const info = insertMatch.run({
      roomId: m.roomId,
      mode: m.mode,
      seed: m.seed,
      startedAt: m.startedAt,
      endedAt: m.endedAt,
      duration: m.duration,
      winner: m.winner,
      winnerIsBot: m.winnerIsBot ? 1 : 0,
      participants: m.participants.length,
      humans,
    });
    const matchId = info.lastInsertRowid;
    for (const p of m.participants) {
      insertPlayer.run({
        matchId,
        name: p.name,
        character: p.character,
        isBot: p.isBot ? 1 : 0,
        place: p.place,
        kills: p.kills,
        damage: p.damage,
      });
      if (!p.isBot) {
        // Name beim ersten gewerteten Spiel an das Gerät binden; fremde Namen sammeln keine Punkte
        if (p.keyHash) claimName.run(p.name, p.keyHash, m.endedAt);
        const owner = selectOwner.get(p.name)?.keyHash || null;
        if (owner && owner !== p.keyHash) continue;
        upsertStats.run({
          name: p.name,
          win: p.place === 1 ? 1 : 0,
          kills: p.kills,
          death: p.place === 1 ? 0 : 1,
          damage: p.damage,
          place: p.place,
          now: m.endedAt,
        });
      }
    }
    return matchId;
  });

  log.info(`[DB] SQLite-Datenbank geöffnet: ${path.resolve(dbPath)}`);

  return {
    available: true,
    recordMatch(m) {
      try {
        return recordTx(m);
      } catch (err) {
        log.error(`[DB] Partie konnte nicht gespeichert werden: ${err.message}`);
        return null;
      }
    },
    leaderboard(limit = 10) {
      try {
        return selectLeaderboard.all(Math.max(1, Math.min(50, limit | 0)));
      } catch (err) {
        log.error(`[DB] Rangliste konnte nicht gelesen werden: ${err.message}`);
        return [];
      }
    },
    playerStats(name) {
      try {
        return selectPlayer.get(name) || null;
      } catch (err) {
        log.error(`[DB] Statistik konnte nicht gelesen werden: ${err.message}`);
        return null;
      }
    },
    nameOwner(name) {
      try {
        return selectOwner.get(name)?.keyHash || null;
      } catch (err) {
        log.error(`[DB] Namensbesitz konnte nicht gelesen werden: ${err.message}`);
        return null;
      }
    },
    recentMatches(limit = 10) {
      try {
        return selectRecent.all(Math.max(1, Math.min(50, limit | 0)));
      } catch (err) {
        log.error(`[DB] Partien konnten nicht gelesen werden: ${err.message}`);
        return [];
      }
    },
    close() {
      try { db.close(); } catch { /* ignorieren */ }
    },
  };
}
