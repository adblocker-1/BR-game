// Teams für Solo, Duo und Squad (gemeinsam für Server und Client).
import { TEAM_SIZES, TEAM_MODE_NAMES } from './constants.js';

// Ungültige Werte ergeben Solo
export function sanitizeTeamSize(raw) {
  const n = typeof raw === 'string' ? Number(raw) : raw;
  return TEAM_SIZES.includes(n) ? n : 1;
}

export function teamModeName(size) {
  return TEAM_MODE_NAMES[sanitizeTeamSize(size)];
}

// Teilnehmerzahl einer Partie: nur volle Teams (Bergtal im Squad: 12 × 4 = 48 statt 50)
export function teamPlayerCount(maxPlayers, size) {
  const s = sanitizeTeamSize(size);
  return Math.max(s, Math.floor(maxPlayers / s) * s);
}

// Team-Nummer (ab 1) für den i-ten Teilnehmer in Beitrittsreihenfolge (Menschen zuerst, dann KI)
export function teamForIndex(index, size) {
  return Math.floor(index / sanitizeTeamSize(size)) + 1;
}
