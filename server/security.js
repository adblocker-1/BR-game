// Sicherheitsbausteine des Servers (bewusst ohne Abhängigkeiten, damit sie einzeln testbar sind).
import { createHash } from 'node:crypto';

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1', 'localhost']);

/** Normalisiert IPv4-in-IPv6-Adressen ("::ffff:1.2.3.4" -> "1.2.3.4"). */
export function normalizeIp(addr) {
  if (typeof addr !== 'string') return '';
  const a = addr.trim();
  return a.startsWith('::ffff:') ? a.slice(7) : a;
}

export function isLoopback(addr) {
  return LOOPBACK.has(addr) || LOOPBACK.has(normalizeIp(addr));
}

/**
 * Ermittelt die echte Client-Adresse.
 *
 * Ohne Proxy (trustProxy=false) zählt nur die Adresse der TCP-Verbindung.
 * Mit Proxy werden Kopfzeilen NUR ausgewertet, wenn die Verbindung tatsächlich vom Proxy kommt
 * (Loopback oder eine Adresse aus trustedProxies). Dann zählt der LETZTE Eintrag von
 * X-Forwarded-For – den hängt der Proxy selbst an. Frühere Einträge stammen vom Client und
 * sind frei fälschbar (genau das war die Lücke SEC-001).
 */
export function resolveClientIp(peerAddress, headers, { trustProxy = false, trustedProxies = [] } = {}) {
  const peer = normalizeIp(peerAddress) || 'unbekannt';
  if (!trustProxy) return peer;
  const fromProxy = isLoopback(peer) || trustedProxies.map(normalizeIp).includes(peer);
  if (!fromProxy) return peer;
  const fwd = headers?.['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    const parts = fwd.split(',').map((s) => normalizeIp(s)).filter(Boolean);
    if (parts.length) return parts[parts.length - 1];
  }
  const real = headers?.['x-real-ip'];
  if (typeof real === 'string' && real.trim()) return normalizeIp(real);
  return peer;
}

function hostnameOf(value) {
  if (typeof value !== 'string' || !value) return '';
  try {
    return new URL(value.includes('://') ? value : `http://${value}`).hostname.toLowerCase();
  } catch {
    return '';
  }
}

/**
 * Erlaubt WebSocket-/Polling-Verbindungen nur von der eigenen Seite (gleicher Hostname wie im
 * Host-Kopf) oder aus einer ausdrücklich erlaubten Liste. Anfragen ohne Origin (z. B. Kommandozeilen-
 * werkzeuge wie der Smoke-Test) werden zugelassen: Browser senden Origin bei Cross-Site-Anfragen immer.
 * Der Port wird bewusst nicht verglichen, damit der Vite-Entwicklungsserver (Port 5173) funktioniert.
 */
export function originAllowed(headers, allowedOrigins = []) {
  const origin = headers?.origin;
  if (!origin) return true;
  const originHost = hostnameOf(origin);
  if (!originHost) return false;
  if (allowedOrigins.some((o) => hostnameOf(o) === originHost)) return true;
  const host = hostnameOf(headers?.['x-forwarded-host'] || headers?.host);
  return !!host && originHost === host;
}

// Worker, der die realistischen Texturen (KTX2) entpackt (client/public/basis/ktx2-worker.js)
export const KTX2_WORKER = '/basis/ktx2-worker.js';

/** Sicherheits-Kopfzeilen für alle HTTP-Antworten (Content Security Policy u. a.). */
export function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    // wasm-unsafe-eval: nur WebAssembly übersetzen (Basis-Decoder für KTX2-Texturen), kein eval()
    // Nur der Decoder-Worker darf zusätzlich new Function nutzen (sein WebAssembly-Bindecode braucht das)
    req.path === KTX2_WORKER ? "script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'" : "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self' ws: wss:",
    "media-src 'self' data: blob:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'",
  ].join('; '));
  next();
}

/**
 * Einfaches Ratenlimit pro Adresse (gleitendes Fenster, im Speicher).
 * getIp liefert die Client-Adresse der Anfrage.
 */
export function createRateLimiter({ windowMs = 10000, max = 40, getIp }) {
  const hits = new Map();
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [ip, h] of hits) if (now - h.start > windowMs) hits.delete(ip);
  }, windowMs);
  sweep.unref?.();
  const middleware = (req, res, next) => {
    const ip = getIp(req);
    const now = Date.now();
    let h = hits.get(ip);
    if (!h || now - h.start > windowMs) {
      h = { start: now, count: 0 };
      hits.set(ip, h);
    }
    h.count++;
    if (h.count > max) {
      res.setHeader('Retry-After', String(Math.ceil((h.start + windowMs - now) / 1000)));
      res.status(429).json({ ok: false, error: 'Zu viele Anfragen – bitte kurz warten.' });
      return;
    }
    next();
  };
  middleware.stop = () => clearInterval(sweep);
  return middleware;
}

/**
 * Geräteschlüssel: zufälliger Wert, den der Browser einmal erzeugt und lokal speichert.
 * Er bindet einen Spielernamen an ein Gerät, damit niemand unter fremdem Namen
 * Ranglistenpunkte sammelt (SEC-004). Gespeichert wird nur sein Hash.
 */
export function sanitizeDeviceKey(raw) {
  return typeof raw === 'string' && /^[a-f0-9]{32,64}$/.test(raw) ? raw : null;
}

export function hashDeviceKey(key) {
  return key ? createHash('sha256').update(`kumo-royale:${key}`).digest('hex') : null;
}
