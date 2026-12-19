// Konfiguration über Umgebungsvariablen (mit sinnvollen Standardwerten).
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function intEnv(name, def, min, max) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return def;
  const v = Number.parseInt(raw, 10);
  if (!Number.isFinite(v)) {
    console.warn(`[Konfiguration] ${name}="${raw}" ist keine Zahl – verwende ${def}.`);
    return def;
  }
  return Math.max(min, Math.min(max, v));
}

function listEnv(name) {
  const raw = process.env[name];
  return raw ? raw.split(',').map((s) => s.trim()).filter(Boolean) : [];
}

function boolEnv(name, def) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return def;
  return ['1', 'true', 'yes', 'ja', 'on'].includes(raw.toLowerCase());
}

export const config = {
  root: ROOT,
  // Port, auf dem HTTP und WebSocket laufen
  port: intEnv('PORT', 3000, 1, 65535),
  // 0.0.0.0 = auf allen Netzwerkschnittstellen erreichbar (nötig für Zugriff von anderen Geräten).
  // Hinter einem Reverse-Proxy auf demselben Host kann 127.0.0.1 verwendet werden.
  host: process.env.HOST || '0.0.0.0',
  dbPath: path.resolve(ROOT, process.env.DB_PATH || 'data/kumo-royale.db'),
  distDir: path.resolve(ROOT, 'dist'),
  // Betreiberangaben für Impressum und Datenschutz (nicht im Repository). Standard: impressum.json neben der Datenbank.
  legalInfoPath: process.env.LEGAL_INFO
    ? path.resolve(ROOT, process.env.LEGAL_INFO)
    : path.join(path.dirname(path.resolve(ROOT, process.env.DB_PATH || 'data/kumo-royale.db')), 'impressum.json'),
  // Betreiberangaben für Impressum und Datenschutz (nicht im Repository). Standard: neben der Datenbank.
  lobbyWaitSeconds: intEnv('LOBBY_WAIT_SECONDS', 30, 5, 600),
  maxRooms: intEnv('MAX_ROOMS', 40, 1, 500),
  maxConnectionsPerIp: intEnv('MAX_CONNECTIONS_PER_IP', 8, 1, 1000),
  // Räume, die eine einzelne Adresse gleichzeitig erzeugen darf (Schutz gegen das Belegen aller Räume)
  maxRoomsPerIp: intEnv('MAX_ROOMS_PER_IP', 3, 1, 500),
  // Hinter einem Reverse-Proxy (Nginx) auf 1 setzen: dann gilt die vom Proxy gemeldete Client-Adresse.
  // Kopfzeilen werden nur ausgewertet, wenn die Verbindung von 127.0.0.1/::1 oder aus TRUSTED_PROXIES kommt.
  trustProxy: boolEnv('TRUST_PROXY', false),
  trustedProxies: listEnv('TRUSTED_PROXIES'),
  // Kopfzeile mit der echten Besucheradresse, z. B. CF-Connecting-IP hinter Cloudflare (nur mit TRUST_PROXY=1)
  realIpHeader: (process.env.REAL_IP_HEADER || '').trim(),
  // Zusätzliche erlaubte Herkunftsseiten für Socket.IO (Standard: nur die eigene Seite)
  allowedOrigins: listEnv('ALLOWED_ORIGINS'),
  // Anti-Cheat: on = Partie zählt nicht bzw. Rauswurf, log = nur protokollieren, off = aus
  anticheat: ['on', 'log', 'off'].includes((process.env.ANTICHEAT || '').trim().toLowerCase()) ? process.env.ANTICHEAT.trim().toLowerCase() : 'on',
  // Replays: Ordner (Standard: replays/ neben der Datenbank), Aufbewahrung in Tagen, höchstens so viele bzw. so viel Platz
  replayDir: process.env.REPLAY_DIR
    ? path.resolve(ROOT, process.env.REPLAY_DIR)
    : path.join(path.dirname(path.resolve(ROOT, process.env.DB_PATH || 'data/kumo-royale.db')), 'replays'),
  replayDays: intEnv('REPLAY_DAYS', 14, 0, 365),
  replayMax: intEnv('REPLAY_MAX', 500, 0, 100000),
  replayMaxMb: intEnv('REPLAY_MAX_MB', 2000, 10, 1000000),
  // Admin-Panel unter /admin (1.54.0): aus, solange ADMIN_PASSWORD fehlt oder kürzer als 12 Zeichen ist.
  // ADMIN_IPS: optional nur diese Adressen (kommagetrennt), alle anderen sehen nichts.
  adminPassword: process.env.ADMIN_PASSWORD || '',
  adminIps: listEnv('ADMIN_IPS'),
  // Region dieses Servers und optional alle Regionen für die Auswahl im Menü (siehe shared/regions.js)
  region: (process.env.REGION || 'eu').trim().toLowerCase(),
  regionName: (process.env.REGION_NAME || '').trim(),
  regions: process.env.REGIONS || '',
};
