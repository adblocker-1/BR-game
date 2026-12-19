// Clans im Menü (1.53.0): anlegen, einladen, beitreten, verlassen, Rollen, Clan-Chat. Nur mit Konto.
// Die Daten liegen in der Datenbank (server/clans.js); online-Status und Versand kommen von Social.
import {
  sanitizeClanTag, sanitizeClanName, reservedTag, CLAN_TAG_MIN, CLAN_TAG_MAX, CLAN_NAME_MIN, CLAN_NAME_MAX,
  CLAN_MAX_MEMBERS, ROLE_NAMES,
} from '../shared/clans.js';
import { sanitizeChat } from '../shared/social.js';

const signIn = { ok: false, error: 'Sign in to use clans.' };
const unavailable = { ok: false, error: 'Clans are not available right now.' };

export class ClanService {
  /**
   * @param {object} opts
   * @param {object} opts.db      Datenbank (server/db.js)
   * @param {import('./social.js').Social} opts.social
   * @param {object} [opts.log]
   */
  constructor({ db, social, log }) {
    this.db = db;
    this.social = social;
    this.log = log || console;
  }

  // ---------- Zustand an Mitglieder ----------

  // Was das Menü einer Person zeigt: eigener Clan (mit Mitgliedern und deren Status) und offene Einladungen
  payload(accountId) {
    const mine = this.db.clanOf(accountId);
    const invites = mine ? [] : this.db.clanInvitesFor(accountId);
    if (!mine) return { available: !!this.db.available, clan: null, role: null, invites, max: CLAN_MAX_MEMBERS };
    const info = this.db.clanInfo(mine.id);
    if (!info) return { available: !!this.db.available, clan: null, role: null, invites, max: CLAN_MAX_MEMBERS };
    return {
      available: true,
      role: mine.role,
      invites: [],
      max: CLAN_MAX_MEMBERS,
      clan: {
        id: info.id,
        tag: info.tag,
        name: info.name,
        points: info.points,
        matches: info.matches,
        wins: info.wins,
        kills: info.kills,
        rank: info.rank,
        createdAt: info.createdAt,
        members: info.members.map((m) => ({ name: m.name, role: m.role, points: m.points, status: this.social.accountStatus(m.id), you: m.id === accountId })),
        invited: mine.role === 'member' ? [] : info.invited.map((i) => i.name),
      },
    };
  }

  push(accountId) {
    const sids = this.social.byAccount.get(accountId);
    if (!sids?.size) return;
    const data = this.payload(accountId);
    for (const sid of sids) this.social.send(sid, 'clan', data);
  }

  pushClan(clanId) {
    for (const id of this.db.clanMemberIds(clanId)) this.push(id);
  }

  notice(accountId, text) {
    this.social.noticeAccount(accountId, text);
  }

  // Ein Mitglied kommt online, geht offline oder beginnt eine Partie: Status im Clan erneuern
  touchAccount(accountId) {
    const mine = this.db.clanOf(accountId);
    if (mine) this.pushClan(mine.id);
  }

  // ---------- Aktionen ----------

  create(c, data) {
    if (!c.account) return signIn;
    if (!this.db.available) return unavailable;
    const tag = sanitizeClanTag(data?.tag);
    if (!tag) return { ok: false, error: `The clan tag has ${CLAN_TAG_MIN}–${CLAN_TAG_MAX} letters A–Z or digits.` };
    if (reservedTag(tag)) return { ok: false, error: `The tag ${tag} is reserved. Please choose another one.` };
    const name = sanitizeClanName(data?.name);
    if (!name) return { ok: false, error: `The clan name has ${CLAN_NAME_MIN}–${CLAN_NAME_MAX} letters, digits or spaces.` };
    const res = this.db.createClan(c.account.id, tag, name);
    if (res.error === 'in_clan') return { ok: false, error: 'You are already in a clan. Leave it first.' };
    if (res.error === 'tag_taken') return { ok: false, error: `The tag ${tag} is already taken.` };
    if (res.error === 'name_taken') return { ok: false, error: `A clan called “${name}” already exists.` };
    if (res.error) return unavailable;
    this.log.info?.(`[Clan] ${c.account.name} gründet [${tag}] ${name}`);
    this.push(c.account.id);
    return { ok: true, text: `Clan [${tag}] ${name} founded. Invite your friends!` };
  }

  invite(c, data) {
    if (!c.account) return signIn;
    const target = this.social.findAccount(data?.name);
    if (!target) return { ok: false, error: 'There is no player with this name.' };
    if (target.id === c.account.id) return { ok: false, error: 'That is your own name.' };
    const { result, clan } = this.db.clanInvite(c.account.id, target.id, c.account.name);
    const out = {
      sent: { ok: true, text: `Invite sent to ${target.name}.` },
      member: { ok: false, error: `${target.name} is already in your clan.` },
      in_clan: { ok: false, error: `${target.name} is already in another clan.` },
      full: { ok: false, error: `Your clan is full (${CLAN_MAX_MEMBERS} members).` },
      limit: { ok: false, error: 'Your clan has too many open invites. Wait until some are answered.' },
      already: { ok: false, error: `${target.name} already has an invite.` },
      denied: { ok: false, error: 'Only the leader and officers can invite players.' },
    }[result] || unavailable;
    if (result === 'sent') {
      this.push(target.id);
      this.pushClan(clan.id);
      this.notice(target.id, `${c.account.name} invited you to the clan [${clan.tag}] ${clan.name}.`);
    }
    return out;
  }

  accept(c, data) {
    if (!c.account) return signIn;
    const clanId = Number(data?.id);
    if (!Number.isInteger(clanId)) return { ok: false, error: 'This invite is no longer valid.' };
    const { result } = this.db.clanAccept(c.account.id, clanId);
    if (result === 'joined') {
      const info = this.db.clanInfo(clanId);
      this.pushClan(clanId);
      this.systemMessage(clanId, `${c.account.name} joined the clan.`);
      return { ok: true, text: info ? `Welcome to [${info.tag}] ${info.name}!` : 'You joined the clan.' };
    }
    return {
      missing: { ok: false, error: 'This invite is no longer valid.' },
      in_clan: { ok: false, error: 'You are already in a clan. Leave it first.' },
      full: { ok: false, error: `This clan is full (${CLAN_MAX_MEMBERS} members).` },
    }[result] || unavailable;
  }

  decline(c, data) {
    if (!c.account) return signIn;
    const clanId = Number(data?.id);
    const ok = Number.isInteger(clanId) && this.db.clanDecline(c.account.id, clanId);
    this.push(c.account.id);
    if (ok) this.pushClan(clanId);
    return { ok: true };
  }

  leave(c) {
    if (!c.account) return signIn;
    const res = this.db.clanLeave(c.account.id);
    if (!res.left) return { ok: false, error: 'You are not in a clan.' };
    this.push(c.account.id);
    if (!res.disbanded) {
      this.pushClan(res.clanId);
      this.systemMessage(res.clanId, `${c.account.name} left the clan.`);
      if (res.newOwner != null) {
        const info = this.db.clanInfo(res.clanId);
        const leader = info?.members.find((m) => m.role === 'owner');
        if (leader) this.systemMessage(res.clanId, `${leader.name} now leads the clan.`);
      }
    }
    return { ok: true, text: res.disbanded ? 'You left, the clan is disbanded.' : 'You left the clan.' };
  }

  kick(c, data) {
    if (!c.account) return signIn;
    const target = this.social.findAccount(data?.name);
    if (!target) return { ok: false, error: 'There is no player with this name.' };
    const { result, clanId } = this.db.clanKick(c.account.id, target.id);
    if (result === 'kicked') {
      this.push(target.id);
      this.pushClan(clanId);
      this.notice(target.id, 'You were removed from your clan.');
      this.systemMessage(clanId, `${target.name} was removed from the clan.`);
      return { ok: true };
    }
    return result === 'denied' ? { ok: false, error: 'You cannot remove this member.' } : { ok: false, error: 'This player is not in your clan.' };
  }

  setRole(c, data) {
    if (!c.account) return signIn;
    const target = this.social.findAccount(data?.name);
    if (!target) return { ok: false, error: 'There is no player with this name.' };
    const role = data?.role;
    const { result, clanId } = this.db.clanSetRole(c.account.id, target.id, role);
    if (result === 'changed') {
      this.pushClan(clanId);
      this.systemMessage(clanId, role === 'owner' ? `${target.name} now leads the clan.` : `${target.name} is now ${ROLE_NAMES[role] === 'Officer' ? 'an officer' : 'a member'}.`);
      return { ok: true };
    }
    return result === 'denied' ? { ok: false, error: 'Only the clan leader can change roles.' } : { ok: false, error: 'This player is not in your clan.' };
  }

  history(c) {
    if (!c.account) return signIn;
    const mine = this.db.clanOf(c.account.id);
    if (!mine) return { ok: true, messages: [] };
    return { ok: true, messages: this.db.clanMessages(mine.id) };
  }

  chat(c, data) {
    if (!c.account) return signIn;
    const text = sanitizeChat(data?.text);
    if (!text) return { ok: false };
    const mine = this.db.clanOf(c.account.id);
    if (!mine) return { ok: false, error: 'You are not in a clan.' };
    if (!c.chatBucket.take()) {
      this.social.send(c.sid, 'chat', { ch: 'sys', text: 'You are sending messages too fast.' });
      return { ok: false };
    }
    this.db.clanSay(mine.id, c.account.name, text);
    this.broadcast(mine.id, { ch: 'clan', name: c.account.name, tag: mine.tag, text });
    return { ok: true };
  }

  // Hinweis im Clan-Chat (Beitritt, Austritt …), wird mit gespeichert
  systemMessage(clanId, text) {
    this.db.clanSay(clanId, '', text);
    this.broadcast(clanId, { ch: 'clan', name: '', text, sys: true });
  }

  broadcast(clanId, msg) {
    for (const id of this.db.clanMemberIds(clanId)) {
      for (const sid of this.social.byAccount.get(id) || []) this.social.send(sid, 'chat', msg);
    }
  }

  // ---------- Socket-Ereignisse ----------

  attach(socket) {
    const c = this.social.clients.get(socket.id);
    if (!c) return;
    const on = (ev, fn) => {
      socket.on(ev, (data, ack) => {
        const reply = typeof ack === 'function' ? ack : typeof data === 'function' ? data : () => {};
        try {
          if (!c.bucket.take()) {
            reply({ ok: false, error: 'Please slow down a little.' });
            return;
          }
          reply(fn(typeof data === 'function' ? undefined : data) || { ok: true });
        } catch (err) {
          this.log.error?.(`[Clan] ${ev}-Fehler: ${err.stack || err.message}`);
          reply({ ok: false, error: 'Internal error.' });
        }
      });
    };
    on('clan:get', () => (c.account ? { ok: true, ...this.payload(c.account.id) } : signIn));
    on('clan:create', (d) => this.create(c, d));
    on('clan:invite', (d) => this.invite(c, d));
    on('clan:accept', (d) => this.accept(c, d));
    on('clan:decline', (d) => this.decline(c, d));
    on('clan:leave', () => this.leave(c));
    on('clan:kick', (d) => this.kick(c, d));
    on('clan:role', (d) => this.setRole(c, d));
    on('clan:history', () => this.history(c));
    on('clan:chat', (d) => this.chat(c, d));
    on('clan:top', () => ({ ok: true, clans: this.db.topClans(20) }));
  }
}
