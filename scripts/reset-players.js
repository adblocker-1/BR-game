// Einmaliges Aufräumen beim Umstieg auf Konten (1.23.0): löscht die bisherige Rangliste
// (player_stats) und die alte Namensbindung an Geräte (name_owners). Die Partienhistorie
// (matches, match_players) sowie Konten und Sitzungen bleiben unverändert.
// Vorher wird eine vollständige Sicherungskopie der Datenbank angelegt.
//
// Aufruf (Dienst vorher stoppen):
//   sudo systemctl stop kumo-royale
//   sudo -u kumo DB_PATH=/opt/kumo-royale/data/kumo-royale.db node scripts/reset-players.js --ja
//   sudo systemctl start kumo-royale
// Ohne --ja zeigt das Skript nur an, was gelöscht würde.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function count(db, table) {
  const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
  return exists ? db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n : 0;
}

/**
 * Führt das Aufräumen aus. Liefert { backup, deleted: { stats, owners }, kept: { matches } }.
 * dryRun = true: nichts ändern, nur zählen.
 */
export async function resetPlayers(dbPath, { dryRun = false, log = console.log } = {}) {
  if (!fs.existsSync(dbPath)) throw new Error(`Datenbank nicht gefunden: ${dbPath}`);
  const Database = (await import('better-sqlite3')).default;
  const db = new Database(dbPath, { fileMustExist: true });
  try {
    db.pragma('busy_timeout = 5000');
    const before = { stats: count(db, 'player_stats'), owners: count(db, 'name_owners'), matches: count(db, 'matches') };
    log(`Datenbank: ${dbPath}`);
    log(`  Ranglisteneinträge (player_stats): ${before.stats}`);
    log(`  Namensbindungen (name_owners):     ${before.owners}`);
    log(`  Partien (bleiben erhalten):        ${before.matches}`);
    if (dryRun) {
      log('Probelauf: nichts geändert. Zum Löschen mit --ja aufrufen.');
      return { backup: null, deleted: { stats: 0, owners: 0 }, kept: { matches: before.matches } };
    }
    const backup = `${dbPath}.sicherung-${stamp()}`;
    await db.backup(backup);
    if (!fs.existsSync(backup) || fs.statSync(backup).size === 0) throw new Error('Sicherungskopie konnte nicht angelegt werden – nichts gelöscht.');
    log(`Sicherung angelegt: ${backup}`);
    const deleted = db.transaction(() => ({
      stats: before.stats ? db.prepare('DELETE FROM player_stats').run().changes : 0,
      owners: before.owners ? db.prepare('DELETE FROM name_owners').run().changes : 0,
    }))();
    log(`Gelöscht: ${deleted.stats} Ranglisteneinträge, ${deleted.owners} Namensbindungen. Partienhistorie unverändert.`);
    return { backup, deleted, kept: { matches: count(db, 'matches') } };
  } finally {
    db.close();
  }
}

// Direkt aufgerufen?
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dbPath = path.resolve(ROOT, process.env.DB_PATH || 'data/kumo-royale.db');
  const yes = process.argv.includes('--ja') || process.argv.includes('--yes');
  resetPlayers(dbPath, { dryRun: !yes }).catch((err) => {
    console.error(`Fehler: ${err.message}`);
    process.exit(1);
  });
}
