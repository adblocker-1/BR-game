// HTTP-Schnittstelle für Konten: /api/auth/register, /login, /logout, /me
import express from 'express';
import {
  checkUsername, checkPassword, nameKey, hashPassword, verifyPassword, dummyVerify,
  newSessionToken, hashSessionToken, readCookie, sessionCookie, clearSessionCookie,
  createAttemptLimiter, SESSION_COOKIE, SESSION_REMEMBER_MS, SESSION_SHORT_MS,
} from './auth.js';
import { originAllowed, isLoopback } from './security.js';

const FIFTEEN_MIN = 15 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

// Gleichzeitige scrypt-Berechnungen begrenzen (je 32 MiB Speicher)
const MAX_HASHING = 6;

function minutes(seconds) {
  const m = Math.ceil(seconds / 60);
  return m <= 1 ? 'a minute' : `${m} minutes`;
}

/**
 * @param {object} o
 * @param {object} o.db           Datenbank aus openDatabase()
 * @param {Function} o.requestIp  Client-Adresse einer Anfrage
 * @param {string[]} [o.allowedOrigins]
 * @param {object} [o.log]
 * @param {object} [o.limits]     zum Testen: { loginIp, loginName, registerIp }
 * @param {Function} [o.banFor]   ({ accountId, ip }) => Sperre oder null (Admin-Panel, 1.54.0)
 * @param {Function} [o.banMessage] Sperre => Text
 */
export function createAuthRouter({ db, requestIp, allowedOrigins = [], log = console, limits = {}, banFor = () => null, banMessage = () => 'You are banned.' }) {
  const router = express.Router();
  const loginIp = createAttemptLimiter({ windowMs: FIFTEEN_MIN, max: limits.loginIp ?? 20 });
  const loginName = createAttemptLimiter({ windowMs: FIFTEEN_MIN, max: limits.loginName ?? 8 });
  const registerIp = createAttemptLimiter({ windowMs: HOUR, max: limits.registerIp ?? 10 });
  let hashing = 0;
  // Ohne echte Besucheradresse (Proxy ohne TRUST_PROXY: alle kommen von 127.0.0.1) würde eine
  // Adresssperre alle Spieler treffen. Dann greift nur die Sperre je Benutzername.
  const ipKey = (req) => {
    const ip = requestIp(req);
    return ip && !isLoopback(ip) && ip !== 'unbekannt' ? ip : null;
  };

  const isHttps = (req) => {
    // Was der Browser sieht, steht im Origin (hinter Cloudflare/nginx kommt die Anfrage per HTTP an)
    const origin = req.headers.origin;
    if (typeof origin === 'string' && origin.startsWith('https:')) return true;
    return req.secure === true;
  };

  // Nur JSON von der eigenen Seite (Schutz gegen Formular-Angriffe fremder Seiten)
  const guard = (req, res, next) => {
    if (!originAllowed(req.headers, allowedOrigins)) {
      res.status(403).json({ ok: false, error: 'Request from another site rejected.' });
      return;
    }
    if (!req.is('application/json')) {
      res.status(415).json({ ok: false, error: 'Invalid request.' });
      return;
    }
    next();
  };

  const body = express.json({ limit: '2kb', strict: true });

  const busy = (res) => {
    if (hashing < MAX_HASHING) return false;
    res.status(503).json({ ok: false, error: 'The server is busy right now. Please try again in a moment.' });
    return true;
  };

  const startSession = (req, res, account, remember) => {
    const token = newSessionToken();
    const ttl = remember ? SESSION_REMEMBER_MS : SESSION_SHORT_MS;
    if (!db.createSession(hashSessionToken(token), account.id, Date.now() + ttl)) return false;
    res.setHeader('Set-Cookie', sessionCookie(token, { secure: isHttps(req), maxAgeMs: remember ? ttl : null }));
    return true;
  };

  const unavailable = (res) => res.status(503).json({ ok: false, error: 'Accounts are unavailable right now (database). You can play as a guest.' });

  router.get('/me', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const account = db.sessionAccount(hashSessionToken(readCookie(req.headers.cookie, SESSION_COOKIE)));
    res.json({ ok: true, available: db.available, account: account ? { name: account.name } : null });
  });

  router.post('/register', guard, body, async (req, res) => {
    if (!db.available) return unavailable(res);
    const ip = ipKey(req);
    const wait = ip ? registerIp.blockedFor(ip) : 0;
    if (wait) {
      res.status(429).json({ ok: false, error: `Too many new accounts from your address. Please try again in ${minutes(wait)}.` });
      return;
    }
    // Gesperrte Adresse: keine neuen Konten
    const ipBan = banFor({ ip: requestIp(req) });
    if (ipBan) return res.status(403).json({ ok: false, banned: true, error: banMessage(ipBan) });
    const u = checkUsername(req.body?.name);
    if (u.error) return res.status(400).json({ ok: false, field: 'name', error: u.error });
    const p = checkPassword(req.body?.password);
    if (p.error) return res.status(400).json({ ok: false, field: 'password', error: p.error });
    const key = nameKey(u.name);
    if (db.accountByName(key)) {
      if (ip) registerIp.fail(ip);
      return res.status(409).json({ ok: false, field: 'name', error: 'This name is already taken.' });
    }
    if (busy(res)) return;
    hashing++;
    let passHash;
    try {
      passHash = await hashPassword(p.password);
    } finally {
      hashing--;
    }
    if (ip) registerIp.fail(ip); // jede Anlage zählt mit
    const account = db.createAccount(u.name, key, passHash);
    if (account.error === 'taken') return res.status(409).json({ ok: false, field: 'name', error: 'This name is already taken.' });
    if (account.error) return unavailable(res);
    log.info?.(`[Konto] neu: ${account.name}`);
    if (!startSession(req, res, account, req.body?.remember !== false)) return unavailable(res);
    res.status(201).json({ ok: true, account: { name: account.name } });
  });

  router.post('/login', guard, body, async (req, res) => {
    if (!db.available) return unavailable(res);
    const ip = ipKey(req);
    const rawName = typeof req.body?.name === 'string' ? req.body.name.normalize('NFC').trim().slice(0, 32) : '';
    const password = typeof req.body?.password === 'string' ? req.body.password.slice(0, 256) : '';
    if (!rawName || !password) return res.status(400).json({ ok: false, error: 'Please enter username and password.' });
    const key = nameKey(rawName);
    const wait = Math.max(ip ? loginIp.blockedFor(ip) : 0, loginName.blockedFor(key));
    if (wait) {
      res.setHeader('Retry-After', String(wait));
      res.status(429).json({ ok: false, error: `Too many failed attempts. Please try again in ${minutes(wait)}.` });
      return;
    }
    if (busy(res)) return;
    const account = db.accountByName(key);
    hashing++;
    let good;
    try {
      good = account ? await verifyPassword(password, account.passHash) : await dummyVerify(password);
    } finally {
      hashing--;
    }
    if (!good) {
      if (ip) loginIp.fail(ip);
      loginName.fail(key);
      res.status(401).json({ ok: false, error: 'Wrong username or password.' });
      return;
    }
    loginName.reset(key);
    const ban = banFor({ accountId: account.id, ip: requestIp(req) });
    if (ban) return res.status(403).json({ ok: false, banned: true, error: banMessage(ban) });
    db.touchLogin(account.id);
    if (!startSession(req, res, account, req.body?.remember !== false)) return unavailable(res);
    res.json({ ok: true, account: { name: account.name } });
  });

  router.post('/logout', guard, body, (req, res) => {
    db.deleteSession(hashSessionToken(readCookie(req.headers.cookie, SESSION_COOKIE)));
    res.setHeader('Set-Cookie', clearSessionCookie({ secure: isHttps(req) }));
    res.json({ ok: true });
  });

  // Kaputtes oder zu großes JSON: 400 statt Serverfehler
  router.use((err, req, res, next) => {
    if (err?.type === 'entity.parse.failed' || err?.type === 'entity.too.large') {
      res.status(400).json({ ok: false, error: 'Invalid request.' });
      return;
    }
    next(err);
  });

  router.stop = () => {
    loginIp.stop();
    loginName.stop();
    registerIp.stop();
  };
  return router;
}
