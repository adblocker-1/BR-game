// Datenbankteil für Admin-Panel und Statusseite (1.54.0): Sperren, Admin-Protokoll, Servereinstellungen.
//
// Sperren gelten für Konten. Zusätzlich kann die Adresse (IP) einer gerade verbundenen Person gesperrt
// werden, damit sie nicht als Gast weiterspielt. Die Adresse wird nie im Klartext gespeichert, nur als
// HMAC mit einem zufälligen Schlüssel dieses Servers, und höchstens IP_BAN_MAX_DAYS Tage.
import { createHmac, randomBytes } from 'node:crypto';

export const ADMIN_SCHEMA = `
CREATE TABLE IF NOT EXISTS bans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  ip_hash TEXT,
  ip_until INTEGER,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at INTEGER,
  lifted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_bans_account ON bans(account_id);
CREATE INDEX IF NOT EXISTS idx_bans_ip ON bans(ip_hash);
CREATE TABLE IF NOT EXISTS admin_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT,
  detail TEXT
);
CREATE TABLE IF NOT EXISTS server_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

export const IP_BAN_MAX_DAYS = 7;
export const BAN_REASON_MAX = 200;
const DAY = 24 * 3600e3;

export function createAdminStore(db, now = () => Date.now()) {
  db.exec(ADMIN_SCHEMA);
  const st = {
    getSetting: db.prepare('SELECT value FROM server_settings WHERE key = ?'),
    setSetting: db.prepare(`INSERT INTO server_settings (key, value, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`),
    deleteSetting: db.prepare('DELETE FROM server_settings WHERE key = ?'),
    insertBan: db.prepare(`INSERT INTO bans (account_id, name, ip_hash, ip_until, reason, created_at, expires_at)
      VALUES (@accountId, @name, @ipHash, @ipUntil, @reason, @createdAt, @expiresAt)`),
    liftBan: db.prepare('UPDATE bans SET lifted_at = ? WHERE id = ? AND lifted_at IS NULL'),
    banById: db.prepare('SELECT * FROM bans WHERE id = ?'),
    activeByAccount: db.prepare(`SELECT * FROM bans WHERE account_id = ? AND lifted_at IS NULL
      AND (expires_at IS NULL OR expires_at > ?) ORDER BY expires_at IS NULL DESC, expires_at DESC LIMIT 1`),
    activeByIp: db.prepare(`SELECT * FROM bans WHERE ip_hash = ? AND lifted_at IS NULL AND ip_until > ?
      AND (expires_at IS NULL OR expires_at > ?) ORDER BY ip_until DESC LIMIT 1`),
    listBans: db.prepare(`SELECT * FROM bans ORDER BY id DESC LIMIT ?`),
    // Abgelaufene Adress-Sperren: Hash löschen (Datensparsamkeit), die Sperre des Kontos bleibt
    forgetIps: db.prepare('UPDATE bans SET ip_hash = NULL WHERE ip_hash IS NOT NULL AND (ip_until <= ? OR lifted_at IS NOT NULL)'),
    deleteSessions: db.prepare('DELETE FROM sessions WHERE account_id = ?'),
    insertLog: db.prepare('INSERT INTO admin_log (at, action, target, detail) VALUES (?, ?, ?, ?)'),
    listLog: db.prepare('SELECT id, at, action, target, detail FROM admin_log ORDER BY id DESC LIMIT ?'),
    trimLog: db.prepare('DELETE FROM admin_log WHERE id <= (SELECT id FROM admin_log ORDER BY id DESC LIMIT 1 OFFSET 5000)'),
    searchAccounts: db.prepare(`SELECT a.id, a.name, a.created_at AS createdAt, a.last_login AS lastLogin, COALESCE(p.xp, 0) AS xp
      FROM accounts a LEFT JOIN account_progress p ON p.account_id = a.id
      WHERE a.name_key LIKE ? ESCAPE '\\' ORDER BY a.last_login IS NULL, a.last_login DESC LIMIT ?`),
    accountByKey: db.prepare('SELECT id, name FROM accounts WHERE name_key = ?'),
    accountById: db.prepare('SELECT id, name FROM accounts WHERE id = ?'),
    countAccounts: db.prepare('SELECT COUNT(*) AS n FROM accounts'),
    matchesSince: db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(humans), 0) AS humans FROM matches WHERE ended_at >= ?'),
    cheatsFor: db.prepare(`SELECT COUNT(*) AS n FROM anticheat_reports WHERE account_id = ?`),
    listCheats: db.prepare(`SELECT id, at, room_id AS roomId, map, mode, account_id AS accountId, name, kind, verdict, detail
      FROM anticheat_reports WHERE (@verdict IS NULL OR verdict = @verdict) AND (@name IS NULL OR name LIKE @name ESCAPE '\\')
      ORDER BY id DESC LIMIT @limit`),
    cheatSummary: db.prepare(`SELECT name, account_id AS accountId, COUNT(*) AS reports, MAX(at) AS lastAt,
      SUM(CASE WHEN verdict = 'kicked' THEN 1 ELSE 0 END) AS kicks
      FROM anticheat_reports WHERE at >= ? GROUP BY COALESCE(account_id, name) ORDER BY reports DESC, lastAt DESC LIMIT 20`),
  };

  // Schlüssel für Adress-Hashes: einmal zufällig erzeugt und in der Datenbank behalten
  let ipKey = st.getSetting.get('ip_key')?.value;
  if (!ipKey) {
    ipKey = randomBytes(32).toString('hex');
    st.setSetting.run('ip_key', ipKey, new Date(now()).toISOString());
  }
  const hashIp = (ip) => (ip ? createHmac('sha256', ipKey).update(String(ip)).digest('hex') : null);

  const rowToBan = (r) => (r ? {
    id: r.id,
    accountId: r.account_id,
    name: r.name,
    ip: !!r.ip_hash && r.ip_until > now(),
    ipUntil: r.ip_until || null,
    reason: r.reason,
    createdAt: r.created_at,
    expiresAt: r.expires_at, // null = für immer
    liftedAt: r.lifted_at,
    active: !r.lifted_at && (r.expires_at === null || r.expires_at > now()),
  } : null);

  const likePrefix = (s) => `${String(s).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

  return {
    hashIp,
    getSetting(key) {
      const v = st.getSetting.get(key)?.value;
      if (v === undefined) return null;
      try {
        return JSON.parse(v);
      } catch {
        return null;
      }
    },
    setSetting(key, value) {
      if (value === null || value === undefined) st.deleteSetting.run(key);
      else st.setSetting.run(key, JSON.stringify(value), new Date(now()).toISOString());
    },
    /**
     * Sperre anlegen. hours = 0/null: für immer. ip: Adresse der Person (Klartext, wird gehasht) oder null.
     * Löscht alle Sitzungen des Kontos. Liefert die Sperre.
     */
    ban({ accountId = null, name, reason, hours = null, ip = null }) {
      const t = now();
      const expiresAt = hours ? t + hours * 3600e3 : null;
      const ipLimit = t + IP_BAN_MAX_DAYS * DAY;
      const ipUntil = ip ? Math.min(expiresAt ?? ipLimit, ipLimit) : null;
      const info = st.insertBan.run({
        accountId, name: String(name).slice(0, 32), ipHash: hashIp(ip), ipUntil,
        reason: String(reason || '').slice(0, BAN_REASON_MAX), createdAt: new Date(t).toISOString(), expiresAt,
      });
      if (accountId) st.deleteSessions.run(accountId);
      return rowToBan(st.banById.get(info.lastInsertRowid));
    },
    unban(id) {
      const ok = st.liftBan.run(new Date(now()).toISOString(), id).changes > 0;
      st.forgetIps.run(now());
      return ok ? rowToBan(st.banById.get(id)) : null;
    },
    activeBan({ accountId = null, ip = null } = {}) {
      const t = now();
      if (accountId) {
        const b = st.activeByAccount.get(accountId, t);
        if (b) return rowToBan(b);
      }
      if (ip) {
        const b = st.activeByIp.get(hashIp(ip), t, t);
        if (b) return rowToBan(b);
      }
      return null;
    },
    bans(limit = 100) {
      st.forgetIps.run(now());
      return st.listBans.all(Math.max(1, Math.min(500, limit | 0))).map(rowToBan);
    },
    log(action, target = null, detail = null) {
      st.insertLog.run(new Date(now()).toISOString(), action, target, detail ? JSON.stringify(detail) : null);
      if (Math.random() < 0.02) st.trimLog.run();
    },
    logEntries(limit = 100) {
      return st.listLog.all(Math.max(1, Math.min(500, limit | 0))).map((r) => ({ ...r, detail: r.detail ? JSON.parse(r.detail) : null }));
    },
    searchAccounts(key, limit = 25) {
      return st.searchAccounts.all(likePrefix(key || ''), Math.max(1, Math.min(100, limit | 0))).map((a) => ({
        ...a,
        cheatReports: st.cheatsFor.get(a.id).n,
        ban: rowToBan(st.activeByAccount.get(a.id, now())),
      }));
    },
    accountByKey(key) {
      return st.accountByKey.get(key) || null;
    },
    accountById(id) {
      return st.accountById.get(id) || null;
    },
    counts(sinceIso) {
      const m = st.matchesSince.get(sinceIso);
      return { accounts: st.countAccounts.get().n, matches: m.n, humanSlots: m.humans };
    },
    cheatReports({ verdict = null, name = null, limit = 100 } = {}) {
      return st.listCheats.all({
        verdict: verdict || null,
        name: name ? likePrefix(name) : null,
        limit: Math.max(1, Math.min(500, limit | 0)),
      }).map((r) => {
        let detail = null;
        try { detail = r.detail ? JSON.parse(r.detail) : null; } catch { detail = r.detail; }
        return { ...r, detail };
      });
    },
    cheatSummary(sinceIso) {
      return st.cheatSummary.all(sinceIso);
    },
  };
}
