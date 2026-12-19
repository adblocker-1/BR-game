// Clans (1.53.0): Tabellen und Abfragen. Ein Konto ist in höchstens einem Clan. Clan-Punkte kommen aus jeder
// gewerteten Partie eines Mitglieds (shared/clans.js clanPoints) und laufen innerhalb der Partie-Transaktion.
import {
  CLAN_MAX_MEMBERS, CLAN_INVITE_DAYS, CLAN_INVITES_MAX, CLAN_CHAT_HISTORY, canInvite, canKick, canPromote,
} from '../shared/clans.js';

export const CLAN_SCHEMA = `
CREATE TABLE IF NOT EXISTS clans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tag TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  points INTEGER NOT NULL DEFAULT 0,
  matches INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0,
  kills INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_clans_points ON clans(points DESC);
CREATE TABLE IF NOT EXISTS clan_members (
  account_id INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  clan_id INTEGER NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  joined_at TEXT NOT NULL,
  points INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_clan_members_clan ON clan_members(clan_id);
CREATE TABLE IF NOT EXISTS clan_invites (
  clan_id INTEGER NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  from_name TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (clan_id, account_id)
);
CREATE INDEX IF NOT EXISTS idx_clan_invites_account ON clan_invites(account_id);
CREATE TABLE IF NOT EXISTS clan_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  clan_id INTEGER NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  text TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_clan_messages_clan ON clan_messages(clan_id, id);
`;

const ROLE_ORDER = "CASE m.role WHEN 'owner' THEN 0 WHEN 'officer' THEN 1 ELSE 2 END";

/** Abfragen rund um Clans. now() für Tests (Einladungen verfallen). */
export function createClans(db, now = () => Date.now()) {
  const st = {
    clanOf: db.prepare(`SELECT c.id, c.tag, c.name, c.points, c.matches, c.wins, c.kills, c.created_at AS createdAt, m.role
      FROM clan_members m JOIN clans c ON c.id = m.clan_id WHERE m.account_id = ?`),
    clan: db.prepare('SELECT id, tag, name, points, matches, wins, kills, created_at AS createdAt FROM clans WHERE id = ?'),
    members: db.prepare(`SELECT a.id, a.name, m.role, m.points, m.joined_at AS joinedAt FROM clan_members m JOIN accounts a ON a.id = m.account_id
      WHERE m.clan_id = ? ORDER BY ${ROLE_ORDER}, m.points DESC, a.name`),
    memberIds: db.prepare('SELECT account_id AS id FROM clan_members WHERE clan_id = ?'),
    count: db.prepare('SELECT COUNT(*) AS n FROM clan_members WHERE clan_id = ?'),
    tagTaken: db.prepare('SELECT 1 FROM clans WHERE tag = ?'),
    nameTaken: db.prepare('SELECT 1 FROM clans WHERE name_key = ?'),
    insertClan: db.prepare('INSERT INTO clans (tag, name, name_key, created_at) VALUES (?, ?, ?, ?)'),
    insertMember: db.prepare('INSERT INTO clan_members (account_id, clan_id, role, joined_at) VALUES (?, ?, ?, ?)'),
    deleteMember: db.prepare('DELETE FROM clan_members WHERE account_id = ?'),
    setRole: db.prepare('UPDATE clan_members SET role = ? WHERE account_id = ?'),
    deleteClan: db.prepare('DELETE FROM clans WHERE id = ?'),
    nextOwner: db.prepare(`SELECT m.account_id AS id FROM clan_members m WHERE m.clan_id = ?
      ORDER BY ${ROLE_ORDER}, m.joined_at, m.account_id LIMIT 1`),
    invite: db.prepare('INSERT OR REPLACE INTO clan_invites (clan_id, account_id, from_name, created_at) VALUES (?, ?, ?, ?)'),
    hasInvite: db.prepare('SELECT 1 FROM clan_invites WHERE clan_id = ? AND account_id = ? AND created_at > ?'),
    countInvites: db.prepare('SELECT COUNT(*) AS n FROM clan_invites WHERE clan_id = ? AND created_at > ?'),
    invitesFor: db.prepare(`SELECT c.id, c.tag, c.name, i.from_name AS "from", i.created_at AS createdAt,
      (SELECT COUNT(*) FROM clan_members m WHERE m.clan_id = c.id) AS members
      FROM clan_invites i JOIN clans c ON c.id = i.clan_id WHERE i.account_id = ? AND i.created_at > ? ORDER BY i.created_at DESC`),
    invitesOf: db.prepare(`SELECT a.name, i.created_at AS createdAt FROM clan_invites i JOIN accounts a ON a.id = i.account_id
      WHERE i.clan_id = ? AND i.created_at > ? ORDER BY i.created_at DESC`),
    deleteInvite: db.prepare('DELETE FROM clan_invites WHERE clan_id = ? AND account_id = ?'),
    deleteInvitesOf: db.prepare('DELETE FROM clan_invites WHERE account_id = ?'),
    purgeInvites: db.prepare('DELETE FROM clan_invites WHERE created_at <= ?'),
    addPoints: db.prepare('UPDATE clans SET points = points + @points, matches = matches + 1, wins = wins + @win, kills = kills + @kills WHERE id = @clan'),
    addMemberPoints: db.prepare('UPDATE clan_members SET points = points + ? WHERE account_id = ?'),
    top: db.prepare(`SELECT c.id, c.tag, c.name, c.points, c.matches, c.wins, c.kills,
      (SELECT COUNT(*) FROM clan_members m WHERE m.clan_id = c.id) AS members
      FROM clans c ORDER BY c.points DESC, c.wins DESC, c.created_at ASC LIMIT ?`),
    rank: db.prepare('SELECT COUNT(*) + 1 AS rank FROM clans WHERE points > ?'),
    insertMessage: db.prepare('INSERT INTO clan_messages (clan_id, name, text, at) VALUES (?, ?, ?, ?)'),
    trimMessages: db.prepare(`DELETE FROM clan_messages WHERE clan_id = ? AND id NOT IN
      (SELECT id FROM clan_messages WHERE clan_id = ? ORDER BY id DESC LIMIT ${CLAN_CHAT_HISTORY})`),
    messages: db.prepare('SELECT name, text, at FROM clan_messages WHERE clan_id = ? ORDER BY id DESC LIMIT ?'),
  };
  const iso = (ms) => new Date(ms).toISOString();
  const inviteCutoff = () => iso(now() - CLAN_INVITE_DAYS * 86400e3);

  const create = db.transaction((accountId, tag, name) => {
    if (st.clanOf.get(accountId)) return { error: 'in_clan' };
    if (st.tagTaken.get(tag)) return { error: 'tag_taken' };
    if (st.nameTaken.get(name.toLowerCase())) return { error: 'name_taken' };
    const at = iso(now());
    const id = Number(st.insertClan.run(tag, name, name.toLowerCase(), at).lastInsertRowid);
    st.insertMember.run(accountId, id, 'owner', at);
    st.deleteInvitesOf.run(accountId);
    return { id };
  });

  // 'sent' | 'member' (schon in diesem Clan) | 'in_clan' (in einem anderen) | 'full' | 'limit' | 'already' | 'denied'
  const invite = db.transaction((actorId, targetId, fromName) => {
    const mine = st.clanOf.get(actorId);
    if (!mine || !canInvite(mine.role)) return { result: 'denied' };
    const theirs = st.clanOf.get(targetId);
    if (theirs) return { result: theirs.id === mine.id ? 'member' : 'in_clan', clan: mine };
    if (st.count.get(mine.id).n >= CLAN_MAX_MEMBERS) return { result: 'full', clan: mine };
    const cut = inviteCutoff();
    if (st.hasInvite.get(mine.id, targetId, cut)) return { result: 'already', clan: mine };
    if (st.countInvites.get(mine.id, cut).n >= CLAN_INVITES_MAX) return { result: 'limit', clan: mine };
    st.invite.run(mine.id, targetId, fromName, iso(now()));
    return { result: 'sent', clan: mine };
  });

  // 'joined' | 'missing' | 'in_clan' | 'full'
  const accept = db.transaction((accountId, clanId) => {
    if (!st.hasInvite.get(clanId, accountId, inviteCutoff())) return { result: 'missing' };
    if (st.clanOf.get(accountId)) return { result: 'in_clan' };
    if (!st.clan.get(clanId)) return { result: 'missing' };
    if (st.count.get(clanId).n >= CLAN_MAX_MEMBERS) return { result: 'full' };
    st.insertMember.run(accountId, clanId, 'member', iso(now()));
    st.deleteInvitesOf.run(accountId);
    return { result: 'joined', clanId };
  });

  // Verlassen. Geht die Leitung, übernimmt der dienstälteste Offizier (sonst das älteste Mitglied);
  // wer als Letzte(r) geht, löst den Clan auf.
  const leave = db.transaction((accountId) => {
    const mine = st.clanOf.get(accountId);
    if (!mine) return { left: false };
    st.deleteMember.run(accountId);
    if (st.count.get(mine.id).n === 0) {
      st.deleteClan.run(mine.id);
      return { left: true, clanId: mine.id, disbanded: true };
    }
    let newOwner = null;
    if (mine.role === 'owner') {
      newOwner = st.nextOwner.get(mine.id)?.id ?? null;
      if (newOwner != null) st.setRole.run('owner', newOwner);
    }
    return { left: true, clanId: mine.id, disbanded: false, newOwner };
  });

  // 'kicked' | 'denied' | 'missing'
  const kick = db.transaction((actorId, targetId) => {
    const mine = st.clanOf.get(actorId);
    const theirs = st.clanOf.get(targetId);
    if (!mine || !theirs || theirs.id !== mine.id || actorId === targetId) return { result: 'missing' };
    if (!canKick(mine.role, theirs.role)) return { result: 'denied' };
    st.deleteMember.run(targetId);
    return { result: 'kicked', clanId: mine.id };
  });

  // Rolle ändern (nur Leitung). role 'owner' übergibt die Leitung: die bisherige Leitung wird Offizier.
  const setRole = db.transaction((actorId, targetId, role) => {
    const mine = st.clanOf.get(actorId);
    const theirs = st.clanOf.get(targetId);
    if (!mine || !theirs || theirs.id !== mine.id || actorId === targetId) return { result: 'missing' };
    if (!canPromote(mine.role) || !['owner', 'officer', 'member'].includes(role)) return { result: 'denied' };
    if (role === 'owner') st.setRole.run('officer', actorId);
    st.setRole.run(role, targetId);
    return { result: 'changed', clanId: mine.id };
  });

  const say = db.transaction((clanId, name, text) => {
    const at = iso(now());
    st.insertMessage.run(clanId, name, text, at);
    st.trimMessages.run(clanId, clanId);
    return at;
  });

  return {
    clanOf: (accountId) => st.clanOf.get(accountId) || null,
    tagOf: (accountId) => st.clanOf.get(accountId)?.tag || null,
    clanInfo(clanId) {
      const c = st.clan.get(clanId);
      if (!c) return null;
      return { ...c, rank: st.rank.get(c.points).rank, members: st.members.all(clanId), invited: st.invitesOf.all(clanId, inviteCutoff()) };
    },
    memberIds: (clanId) => st.memberIds.all(clanId).map((r) => r.id),
    create: (accountId, tag, name) => create(accountId, tag, name),
    invite: (actorId, targetId, fromName) => invite(actorId, targetId, fromName),
    invitesFor: (accountId) => st.invitesFor.all(accountId, inviteCutoff()),
    accept: (accountId, clanId) => accept(accountId, clanId),
    decline: (accountId, clanId) => st.deleteInvite.run(clanId, accountId).changes > 0,
    leave: (accountId) => leave(accountId),
    kick: (actorId, targetId) => kick(actorId, targetId),
    setRole: (actorId, targetId, role) => setRole(actorId, targetId, role),
    say: (clanId, name, text) => say(clanId, name, text),
    messages: (clanId, limit = CLAN_CHAT_HISTORY) => st.messages.all(clanId, Math.max(1, Math.min(CLAN_CHAT_HISTORY, limit | 0))).reverse(),
    top: (limit = 10) => st.top.all(Math.max(1, Math.min(50, limit | 0))),
    purgeInvites: () => st.purgeInvites.run(inviteCutoff()).changes,
    // Innerhalb der Partie-Transaktion (db.js): Punkte für Clan und Mitglied
    record(accountId, { points, win, kills }) {
      const mine = st.clanOf.get(accountId);
      if (!mine || !(points > 0)) return null;
      st.addPoints.run({ clan: mine.id, points, win: win ? 1 : 0, kills: Math.max(0, kills | 0) });
      st.addMemberPoints.run(points, accountId);
      return { clanId: mine.id, tag: mine.tag, points };
    },
  };
}
