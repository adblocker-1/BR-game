// Konten: Benutzername + Kennwort, Sitzungen per Cookie, Schutz gegen Durchprobieren.
// Kennwörter werden nur als scrypt-Hash gespeichert, Sitzungen nur als SHA-256 des Tokens.
import { scrypt, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { isGenericName } from './game/validation.js';
import { BOT_NAMES } from '../shared/characters.js';

const scryptAsync = promisify(scrypt);

// scrypt-Parameter: N=2^15, r=8, p=1 (32 MiB je Berechnung). Läuft im Thread-Pool von libuv,
// blockiert also die Spielschleife nicht. Die Parameter stehen im Hash, damit man sie später erhöhen kann.
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, keylen: 32 };
const scryptOptions = (N, r, p) => ({ N, r, p, maxmem: 128 * N * r * 2 });

export const NAME_MIN = 3;
export const NAME_MAX = 16;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;
export const SESSION_COOKIE = 'kumo_sid';
export const SESSION_REMEMBER_MS = 30 * 24 * 3600 * 1000; // „Angemeldet bleiben“
export const SESSION_SHORT_MS = 24 * 3600 * 1000; // sonst: bis der Browser schließt, höchstens 1 Tag

const NAME_CHARS = /^[\p{L}\p{N}_.\-]+$/u;
const BOT_KEYS = new Set(BOT_NAMES.map((n) => nameKey(n)));
const RESERVED = new Set(['gast', 'guest', 'admin', 'administrator', 'system', 'server', 'bot', 'niemand', 'moderator']);

/** Vergleichsschlüssel für die Eindeutigkeit: Unicode-normalisiert, ohne Groß/Klein. */
export function nameKey(name) {
  return String(name).normalize('NFKC').toLocaleLowerCase('de-DE');
}

/** Prüft einen gewünschten Benutzernamen. Liefert { name } oder { error }. */
export function checkUsername(raw) {
  if (typeof raw !== 'string') return { error: 'Bitte einen Benutzernamen eingeben.' };
  const name = raw.normalize('NFC').trim();
  if (name.length < NAME_MIN || name.length > NAME_MAX) {
    return { error: `Der Benutzername muss ${NAME_MIN}–${NAME_MAX} Zeichen lang sein.` };
  }
  if (!NAME_CHARS.test(name)) return { error: 'Erlaubt sind nur Buchstaben, Ziffern und _ . -' };
  const key = nameKey(name);
  // Spieler1234 bekommen Gäste; Bot-Namen würden in der Partie verwechselt
  if (isGenericName(name) || /^gast[0-9]*$/.test(key) || RESERVED.has(key) || BOT_KEYS.has(key)) {
    return { error: 'Dieser Name ist reserviert. Bitte einen anderen wählen.' };
  }
  return { name };
}

/** Prüft ein Kennwort (nur Länge; Inhalt ist Sache des Spielers). */
export function checkPassword(raw) {
  if (typeof raw !== 'string' || raw.length < PASSWORD_MIN) {
    return { error: `Das Kennwort muss mindestens ${PASSWORD_MIN} Zeichen lang sein.` };
  }
  if (raw.length > PASSWORD_MAX) return { error: `Das Kennwort darf höchstens ${PASSWORD_MAX} Zeichen lang sein.` };
  return { password: raw };
}

/** scrypt-Hash im Format scrypt$N$r$p$salz$hash (Base64). */
export async function hashPassword(password) {
  const salt = randomBytes(16);
  const { N, r, p, keylen } = SCRYPT;
  const dk = await scryptAsync(password.normalize('NFC'), salt, keylen, scryptOptions(N, r, p));
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64')}$${dk.toString('base64')}`;
}

/** Vergleicht in konstanter Zeit. Unbekanntes Format = falsch. */
export async function verifyPassword(password, stored) {
  const parts = typeof stored === 'string' ? stored.split('$') : [];
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [N, r, p] = parts.slice(1, 4).map(Number);
  if (![N, r, p].every(Number.isInteger) || N > 2 ** 20 || r > 32 || p > 16) return false;
  const salt = Buffer.from(parts[4], 'base64');
  const expected = Buffer.from(parts[5], 'base64');
  if (!expected.length) return false;
  const dk = await scryptAsync(String(password).normalize('NFC'), salt, expected.length, scryptOptions(N, r, p));
  return timingSafeEqual(dk, expected);
}

// Für unbekannte Namen trotzdem rechnen, damit die Antwortzeit nichts verrät
let dummyHash = null;
export async function dummyVerify(password) {
  dummyHash ??= await hashPassword('kein-konto-vorhanden');
  await verifyPassword(password, dummyHash);
  return false;
}

/** Zufälliges Sitzungstoken (256 Bit) für das Cookie. */
export function newSessionToken() {
  return randomBytes(32).toString('base64url');
}

/** In der Datenbank steht nur der Hash des Tokens. */
export function hashSessionToken(token) {
  return typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token)
    ? createHash('sha256').update(token).digest('hex')
    : null;
}

/** Liest ein Cookie aus der Cookie-Kopfzeile. */
export function readCookie(header, name) {
  if (typeof header !== 'string') return null;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim() || null;
  }
  return null;
}

/** Set-Cookie-Wert für die Sitzung. maxAgeMs = null: Sitzungs-Cookie (endet mit dem Browser). */
export function sessionCookie(token, { secure, maxAgeMs }) {
  const attrs = [`${SESSION_COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Strict'];
  if (secure) attrs.push('Secure');
  if (maxAgeMs) attrs.push(`Max-Age=${Math.floor(maxAgeMs / 1000)}`);
  return attrs.join('; ');
}

export function clearSessionCookie({ secure }) {
  const attrs = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Strict', 'Max-Age=0'];
  if (secure) attrs.push('Secure');
  return attrs.join('; ');
}

/**
 * Bremse gegen Durchprobieren: zählt Fehlversuche je Schlüssel (Adresse oder Name) in einem
 * Zeitfenster. Ab `max` Fehlversuchen ist der Schlüssel bis zum Ende des Fensters gesperrt.
 */
export function createAttemptLimiter({ windowMs, max, now = () => Date.now() }) {
  const hits = new Map();
  const entry = (key) => {
    const t = now();
    let h = hits.get(key);
    if (!h || t - h.start >= windowMs) {
      h = { start: t, count: 0 };
      hits.set(key, h);
    }
    return h;
  };
  const sweep = setInterval(() => {
    const t = now();
    for (const [k, h] of hits) if (t - h.start >= windowMs) hits.delete(k);
  }, Math.min(windowMs, 60000));
  sweep.unref?.();
  return {
    /** Sekunden bis zur Freigabe, 0 = frei */
    blockedFor(key) {
      const h = hits.get(key);
      if (!h || now() - h.start >= windowMs || h.count < max) return 0;
      return Math.max(1, Math.ceil((h.start + windowMs - now()) / 1000));
    },
    fail(key) {
      entry(key).count++;
    },
    reset(key) {
      hits.delete(key);
    },
    stop() {
      clearInterval(sweep);
    },
  };
}
