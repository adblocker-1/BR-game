// Konfiguration über Umgebungsvariablen (mit sinnvollen Standardwerten).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_MAX_PLAYERS, MAX_PLAYERS_LIMIT } from '../shared/constants.js';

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
  maxPlayers: intEnv('MAX_PLAYERS', DEFAULT_MAX_PLAYERS, 2, MAX_PLAYERS_LIMIT),
  lobbyWaitSeconds: intEnv('LOBBY_WAIT_SECONDS', 30, 5, 600),
  maxRooms: intEnv('MAX_ROOMS', 40, 1, 500),
  maxConnectionsPerIp: intEnv('MAX_CONNECTIONS_PER_IP', 8, 1, 1000),
  trustProxy: boolEnv('TRUST_PROXY', false),
};
