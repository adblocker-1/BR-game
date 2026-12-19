// Admin-Panel (1.54.0): Schnittstelle unter /api/admin, Oberfläche unter /admin.
//
// Zugang:
//  - Nur wenn ADMIN_PASSWORD gesetzt ist (mindestens ADMIN_PASSWORD_MIN Zeichen). Sonst antwortet alles mit 404.
//  - Optional ADMIN_IPS: nur diese Adressen (kommagetrennt) sehen das Panel, alle anderen bekommen 404.
//  - Anmeldung mit dem Passwort ergibt ein zufälliges Sitzungs-Token im Cookie kumo_admin (HttpOnly,
//    SameSite=Strict, Path=/api/admin, Secure unter HTTPS). Gültig 12 h, nach 2 h ohne Aktion abgelaufen.
//    Sitzungen liegen nur im Arbeitsspeicher: Ein Neustart meldet alle ab.
//  - Bremse: 5 Fehlversuche je Adresse in 15 min, insgesamt 30 je 15 min (gegen verteiltes Durchprobieren).
//  - Ändernde Anfragen nur als JSON von der eigenen Seite (Origin-Prüfung gegen fremde Seiten).
//  - Jede Aktion landet im Admin-Protokoll (Datenbank, ohne Adressen).
import express from 'express';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readCookie, nameKey, createAttemptLimiter, hashSessionToken } from './auth.js';
import { originAllowed, isLoopback, normalizeIp } from './security.js';
import { EVENTS, EVENT_IDS, OVERRIDE_MAX_HOURS } from '../shared/events.js';
import { sanitizeNotice, NOTICE_MAX } from './status.js';
import { BAN_REASON_MAX, IP_BAN_MAX_DAYS } from './adminStore.js';

export const ADMIN_COOKIE = 'kumo_admin';
export const ADMIN_PASSWORD_MIN = 12;
const SESSION_TTL = 12 * 3600e3;
const SESSION_IDLE = 2 * 3600e3;
const FIFTEEN_MIN = 15 * 60e3;
export const ANNOUNCE_MAX = 200;
// Erlaubte Sperrdauern in Stunden (0 = für immer)
export const BAN_HOURS = [1, 24, 72, 168, 720, 0];

// Passwort prüfen ohne Zeitunterschiede (beide Seiten erst auf gleiche Länge bringen)
export function makePasswordCheck(password) {
  const key = randomBytes(32);
  const want = createHmac('sha256', key).update(String(password)).digest();
  return (given) => {
    if (typeof given !== 'string' || given.length > 512) return false;
    const got = createHmac('sha256', key).update(given).digest();
    return timingSafeEqual(want, got);
  };
}

export function adminCookie(token, { secure }) {
  const attrs = [`${ADMIN_COOKIE}=${token}`, 'Path=/api/admin', 'HttpOnly', 'SameSite=Strict', `Max-Age=${SESSION_TTL / 1000}`];
  if (secure) attrs.push('Secure');
  return attrs.join('; ');
}

export function clearAdminCookie({ secure }) {
  const attrs = [`${ADMIN_COOKIE}=`, 'Path=/api/admin', 'HttpOnly', 'SameSite=Strict', 'Max-Age=0'];
  if (secure) attrs.push('Secure');
  return attrs.join('; ');
}

// Kurzer Text ohne Steuerzeichen
function cleanText(raw, max) {
  return typeof raw === 'string' ? raw.replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

export function sanitizeBanRequest(body) {
  const b = body && typeof body === 'object' ? body : {};
  const hours = Number(b.hours);
  if (!BAN_HOURS.includes(hours)) return { error: 'Choose a ban duration.' };
  const reason = cleanText(b.reason, BAN_REASON_MAX);
  if (reason.length < 3) return { error: 'Please give a reason (at least 3 characters).' };
  const name = cleanText(b.name, 32);
  const socketId = typeof b.socketId === 'string' && /^[\w-]{1,40}$/.test(b.socketId) ? b.socketId : null;
  if (!name && !socketId) return { error: 'Name an account or pick an online player.' };
  return { hours, reason, name: name || null, socketId, ip: b.ip === true };
}

/**
 * @param {object} o
 * @param {object} o.db
 * @param {object} o.manager       RoomManager
 * @param {object} o.io            Socket.IO-Server
 * @param {object} o.status        StatusMonitor
 * @param {object} o.config        password, allowIps, allowedOrigins
 * @param {Function} o.requestIp
 * @param {object} [o.log]
 */
export function createAdmin({ db, manager, io, status, config, requestIp, log = console, now = () => Date.now() }) {
  const password = typeof config.password === 'string' ? config.password : '';
  const enabled = password.length >= ADMIN_PASSWORD_MIN;
  const allowIps = (config.allowIps || []).map(normalizeIp);
  const check = enabled ? makePasswordCheck(password) : () => false;
  const sessions = new Map(); // Hash des Tokens -> { created, seen }
  const perIp = createAttemptLimiter({ windowMs: FIFTEEN_MIN, max: 5 });
  const global = createAttemptLimiter({ windowMs: FIFTEEN_MIN, max: 30 });
  const store = db.admin || null;

  if (password && !enabled) log.warn?.(`[Admin] ADMIN_PASSWORD ist kürzer als ${ADMIN_PASSWORD_MIN} Zeichen – Admin-Panel bleibt aus.`);
  else if (enabled) log.info?.(`[Admin] Admin-Panel aktiv unter /admin${allowIps.length ? ` (nur ${allowIps.join(', ')})` : ''}`);

  const isHttps = (req) => {
    const origin = req.headers.origin;
    if (typeof origin === 'string' && origin.startsWith('https:')) return true;
    if (req.headers['x-forwarded-proto'] === 'https' || req.headers['cf-visitor']?.includes?.('https')) return true;
    return req.secure === true;
  };

  const audit = (action, target = null, detail = null) => {
    store?.log?.(action, target, detail);
    log.info?.(`[Admin] ${action}${target ? ` ${target}` : ''}${detail ? ` ${JSON.stringify(detail)}` : ''}`);
  };

  const sessionOf = (req) => {
    const token = readCookie(req.headers.cookie, ADMIN_COOKIE);
    if (!token) return null;
    const key = hashSessionToken(token);
    const s = sessions.get(key);
    const t = now();
    if (!s || t - s.created > SESSION_TTL || t - s.seen > SESSION_IDLE) {
      if (s) sessions.delete(key);
      return null;
    }
    s.seen = t;
    return s;
  };

  const sweep = setInterval(() => {
    const t = now();
    for (const [k, s] of sessions) if (t - s.created > SESSION_TTL || t - s.seen > SESSION_IDLE) sessions.delete(k);
  }, 10 * 60e3);
  sweep.unref?.();

  // ---------- Verbindungen, Sperren durchsetzen ----------

  const sockets = () => (io ? [...io.sockets.sockets.values()] : []);

  // Online-Liste: alle Verbindungen mit Name, Konto und Ort im Spiel (Adresse nur als „gleiche Adresse“-Gruppe)
  const onlineList = () => {
    const groups = new Map();
    return sockets().map((s) => {
      const ip = s.data?.ip || '';
      if (!groups.has(ip)) groups.set(ip, groups.size + 1);
      const account = s.data?.accountId ? { id: s.data.accountId, name: s.data.accountName } : null;
      const room = manager.roomOf(s);
      const p = room?.bySocket.get(s.id);
      return {
        socketId: s.id,
        name: p?.name || account?.name || s.data?.guestName || '?',
        account,
        where: manager.statusOf(s),
        room: room?.id || null,
        group: groups.get(ip), // gleiche Nummer = gleiche Adresse (ohne die Adresse zu zeigen)
        since: s.data?.connectedAt || null,
      };
    });
  };

  // Sperre an alle passenden Verbindungen: Meldung schicken und trennen
  const enforce = (ban, ip = null) => {
    let n = 0;
    for (const s of sockets()) {
      const hit = (ban.accountId && s.data?.accountId === ban.accountId) || (ip && s.data?.ip === ip);
      if (!hit) continue;
      s.emit('banned', banInfo(ban));
      manager.leave(s, 'banned');
      setTimeout(() => s.disconnect(true), 50);
      n++;
    }
    return n;
  };

  // ---------- Router ----------

  const router = express.Router();
  const body = express.json({ limit: '4kb', strict: true });

  router.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    if (!enabled) return res.status(404).json({ ok: false, error: 'Not found.' });
    if (allowIps.length && !allowIps.includes(normalizeIp(requestIp(req)))) return res.status(404).json({ ok: false, error: 'Not found.' });
    next();
  });

  const guard = (req, res, next) => {
    if (!originAllowed(req.headers, config.allowedOrigins || [])) return res.status(403).json({ ok: false, error: 'Request from another site rejected.' });
    if (!req.is('application/json')) return res.status(415).json({ ok: false, error: 'Invalid request.' });
    next();
  };

  const auth = (req, res, next) => {
    if (!sessionOf(req)) return res.status(401).json({ ok: false, error: 'Please sign in.', login: true });
    next();
  };

  const needDb = (res) => {
    if (store) return false;
    res.status(503).json({ ok: false, error: 'This needs the database, which is not available.' });
    return true;
  };

  router.get('/me', (req, res) => res.json({ ok: true, signedIn: !!sessionOf(req) }));

  router.post('/login', guard, body, (req, res) => {
    const ipRaw = requestIp(req);
    const ip = ipRaw && !isLoopback(ipRaw) ? ipRaw : 'local';
    const wait = Math.max(perIp.blockedFor(ip), global.blockedFor('all'));
    if (wait) {
      res.setHeader('Retry-After', String(wait));
      return res.status(429).json({ ok: false, error: `Too many failed attempts. Try again in ${Math.ceil(wait / 60)} min.` });
    }
    if (!check(req.body?.password)) {
      perIp.fail(ip);
      global.fail('all');
      log.warn?.(`[Admin] Fehlgeschlagene Anmeldung von ${ipRaw}`);
      return res.status(401).json({ ok: false, error: 'Wrong password.' });
    }
    perIp.reset(ip);
    const token = randomBytes(32).toString('base64url');
    sessions.set(hashSessionToken(token), { created: now(), seen: now() });
    res.setHeader('Set-Cookie', adminCookie(token, { secure: isHttps(req) }));
    audit('login');
    res.json({ ok: true });
  });

  router.post('/logout', guard, body, (req, res) => {
    const token = readCookie(req.headers.cookie, ADMIN_COOKIE);
    if (token) sessions.delete(hashSessionToken(token));
    res.setHeader('Set-Cookie', clearAdminCookie({ secure: isHttps(req) }));
    res.json({ ok: true });
  });

  // Übersicht: Server, Räume, Verbindungen, Event, Hinweis
  router.get('/overview', auth, (req, res) => {
    const mem = process.memoryUsage();
    res.json({
      ok: true,
      status: status.snapshot(),
      memory: { rss: mem.rss, heap: mem.heapUsed },
      node: process.version,
      rooms: manager.adminRooms(),
      online: onlineList(),
      override: manager.eventOverride,
      events: EVENT_IDS.map((id) => ({ id, name: EVENTS[id].name })),
      anticheat: manager.config?.anticheat || 'on',
      db: !!store,
    });
  });

  router.get('/accounts', auth, (req, res) => {
    if (needDb(res)) return;
    const q = cleanText(req.query.q, 32);
    const list = store.searchAccounts(q ? nameKey(q) : '', 30) || [];
    const online = new Set(sockets().map((s) => s.data?.accountId).filter(Boolean));
    res.json({ ok: true, accounts: list.map((a) => ({ ...a, online: online.has(a.id) })) });
  });

  router.get('/reports', auth, (req, res) => {
    if (needDb(res)) return;
    const verdict = ['flagged', 'kicked', 'logged'].includes(req.query.verdict) ? req.query.verdict : null;
    const name = cleanText(req.query.name, 32) || null;
    res.json({
      ok: true,
      reports: store.cheatReports({ verdict, name, limit: 200 }) || [],
      summary: store.cheatSummary(new Date(now() - 7 * 24 * 3600e3).toISOString()) || [],
    });
  });

  router.get('/bans', auth, (req, res) => {
    if (needDb(res)) return;
    res.json({ ok: true, bans: store.bans(200) || [], hours: BAN_HOURS, ipMaxDays: IP_BAN_MAX_DAYS });
  });

  router.post('/bans', auth, guard, body, (req, res) => {
    if (needDb(res)) return;
    const r = sanitizeBanRequest(req.body);
    if (r.error) return res.status(400).json({ ok: false, error: r.error });
    let account = null;
    let ip = null;
    let name = r.name;
    if (r.socketId) {
      const s = io?.sockets.sockets.get(r.socketId);
      if (!s) return res.status(404).json({ ok: false, error: 'This player is no longer online.' });
      if (s.data?.accountId) account = { id: s.data.accountId, name: s.data.accountName };
      name = account?.name || manager.roomOf(s)?.bySocket.get(s.id)?.name || s.data?.guestName || 'Guest';
      if (r.ip) ip = s.data?.ip || null;
      if (!account && !ip) return res.status(400).json({ ok: false, error: 'Guests have no account: tick “Also block their address” to ban a guest.' });
    } else {
      account = store.accountByKey(nameKey(r.name));
      if (!account) return res.status(404).json({ ok: false, error: `No account named “${r.name}”.` });
      name = account.name;
      if (r.ip) {
        // Adresse nur, wenn das Konto gerade verbunden ist
        const s = sockets().find((x) => x.data?.accountId === account.id);
        ip = s?.data?.ip || null;
      }
    }
    if (ip && (isLoopback(ip) || ip === 'unbekannt')) ip = null; // hinter einem Proxy ohne echte Adresse sinnlos
    const ban = store.ban({ accountId: account?.id || null, name, reason: r.reason, hours: r.hours || null, ip });
    if (!ban) return res.status(500).json({ ok: false, error: 'Could not save the ban.' });
    const kicked = enforce(ban, ip);
    audit('ban', name, { id: ban.id, hours: r.hours, reason: r.reason, ip: !!ip, kicked });
    res.json({ ok: true, ban, kicked, ipBlocked: !!ip });
  });

  router.post('/bans/:id/lift', auth, guard, body, (req, res) => {
    if (needDb(res)) return;
    const id = Number.parseInt(req.params.id, 10);
    const ban = Number.isFinite(id) ? store.unban(id) : null;
    if (!ban) return res.status(404).json({ ok: false, error: 'Ban not found or already lifted.' });
    audit('unban', ban.name, { id });
    res.json({ ok: true, ban });
  });

  router.post('/kick', auth, guard, body, (req, res) => {
    const sid = typeof req.body?.socketId === 'string' ? req.body.socketId : '';
    const s = io?.sockets.sockets.get(sid);
    if (!s) return res.status(404).json({ ok: false, error: 'This player is no longer online.' });
    const reason = cleanText(req.body?.reason, 120);
    const name = manager.roomOf(s)?.bySocket.get(sid)?.name || s.data?.accountName || s.data?.guestName;
    const ok = manager.adminKick(sid, reason ? `removed by an admin: ${reason}` : 'removed by an admin');
    if (!ok) return res.status(409).json({ ok: false, error: 'This player is not in a match or lobby.' });
    audit('kick', name, reason ? { reason } : null);
    res.json({ ok: true });
  });

  router.post('/rooms/:id/close', auth, guard, body, (req, res) => {
    const id = String(req.params.id || '').slice(0, 20);
    if (!manager.adminCloseRoom(id, 'closed by an admin')) return res.status(404).json({ ok: false, error: 'Room not found.' });
    audit('closeRoom', id);
    res.json({ ok: true });
  });

  // Event starten ({ id, hours }), stoppen ({ id: 'none', hours }) oder zurück zum Plan ({ id: null })
  router.post('/event', auth, guard, body, (req, res) => {
    const id = req.body?.id;
    if (id === null || id === undefined || id === '') {
      manager.setEventOverride(null);
      store?.setSetting?.('eventOverride', null);
      status.cache = null;
      audit('event', 'schedule');
      io?.emit('eventsChanged');
      return res.json({ ok: true, override: null, schedule: manager.schedule() });
    }
    if (id !== 'none' && !EVENT_IDS.includes(id)) return res.status(400).json({ ok: false, error: 'Unknown event.' });
    const hours = Number(req.body?.hours);
    if (!Number.isFinite(hours) || hours < 0.25 || hours > OVERRIDE_MAX_HOURS) {
      return res.status(400).json({ ok: false, error: `Duration must be between 15 minutes and ${OVERRIDE_MAX_HOURS} hours.` });
    }
    const t = now();
    const override = manager.setEventOverride({ id, from: t, until: t + Math.round(hours * 3600e3) });
    if (!override) return res.status(400).json({ ok: false, error: 'Invalid event.' });
    store?.setSetting?.('eventOverride', override);
    status.cache = null;
    audit('event', id, { hours });
    io?.emit('eventsChanged');
    res.json({ ok: true, override, schedule: manager.schedule() });
  });

  // Hinweis auf Statusseite und im Menü ({ text, level }); leerer Text entfernt ihn
  router.post('/notice', auth, guard, body, (req, res) => {
    const text = cleanText(req.body?.text, NOTICE_MAX);
    const notice = status.setNotice(text ? { text, level: req.body?.level } : null);
    audit('notice', notice ? notice.level : 'cleared', notice ? { text: notice.text } : null);
    io?.emit('serverNotice', notice);
    res.json({ ok: true, notice });
  });

  // Durchsage an alle Verbundenen (Banner für 10 s, im Menü und in Partien)
  router.post('/announce', auth, guard, body, (req, res) => {
    const text = cleanText(req.body?.text, ANNOUNCE_MAX);
    if (text.length < 2) return res.status(400).json({ ok: false, error: 'The message is empty.' });
    io?.emit('announcement', { text, at: now() });
    const reached = io?.engine?.clientsCount ?? 0;
    audit('announce', null, { text, reached });
    res.json({ ok: true, reached });
  });

  router.get('/log', auth, (req, res) => {
    if (needDb(res)) return;
    res.json({ ok: true, log: store.logEntries(200) || [] });
  });

  router.use((err, req, res, next) => {
    if (err?.type === 'entity.parse.failed' || err?.type === 'entity.too.large') return res.status(400).json({ ok: false, error: 'Invalid request.' });
    next(err);
  });

  router.stop = () => {
    clearInterval(sweep);
    perIp.stop();
    global.stop();
  };

  return {
    enabled,
    router,
    enforce,
    // Gesperrt? Für Verbindungsaufbau und Anmeldung. Liefert die Sperre oder null.
    banFor({ accountId = null, ip = null }) {
      if (!store) return null;
      const usableIp = ip && !isLoopback(ip) && ip !== 'unbekannt' ? ip : null;
      return store.activeBan({ accountId, ip: usableIp }) || null;
    },
    stop: () => router.stop(),
  };
}

// Was der gesperrte Browser zu sehen bekommt
export function banInfo(ban) {
  return { reason: ban.reason, until: ban.expiresAt ?? null };
}

// Englischer Satz für Menü und Anmeldung
export function banMessage(ban) {
  const until = ban.expiresAt ? `until ${new Date(ban.expiresAt).toISOString().slice(0, 16).replace('T', ' ')} UTC` : 'permanently';
  return `This account or connection is banned ${until}. Reason: ${ban.reason}`;
}
