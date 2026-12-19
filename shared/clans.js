// Clans (1.53.0): Kürzel (Tag), Name, Rollen, Punkte für die Clan-Rangliste. Gemeinsam für Server und Client.

export const CLAN_TAG_MIN = 2;
export const CLAN_TAG_MAX = 5;
export const CLAN_NAME_MIN = 3;
export const CLAN_NAME_MAX = 24;
export const CLAN_MAX_MEMBERS = 30;
export const CLAN_INVITE_DAYS = 7; // offene Einladungen verfallen danach
export const CLAN_INVITES_MAX = 20; // offene Einladungen je Clan
export const CLAN_CHAT_HISTORY = 50; // so viele Nachrichten zeigt der Clan-Chat beim Öffnen

// Rollen: Gründung (eine Person), Offiziere (dürfen einladen und Mitglieder entfernen), Mitglieder
export const CLAN_ROLES = ['owner', 'officer', 'member'];
export const ROLE_NAMES = { owner: 'Leader', officer: 'Officer', member: 'Member' };

// Kürzel, die nach Personal oder KI aussehen
const RESERVED_TAGS = new Set(['AI', 'BOT', 'BOTS', 'GM', 'ADMIN', 'MOD', 'MODS', 'DEV', 'STAFF', 'SYS']);

/** Kürzel säubern: nur A–Z und 0–9, 2–5 Zeichen, groß. null bei ungültigem Kürzel. */
export function sanitizeClanTag(raw) {
  if (typeof raw !== 'string') return null;
  const tag = raw.trim().toUpperCase();
  if (tag.length < CLAN_TAG_MIN || tag.length > CLAN_TAG_MAX) return null;
  if (!/^[A-Z0-9]+$/.test(tag)) return null;
  return tag;
}

export function reservedTag(tag) {
  return RESERVED_TAGS.has(tag);
}

/** Name säubern: Buchstaben (auch Umlaute), Ziffern, Leerzeichen, Bindestrich, Punkt, Apostroph. */
export function sanitizeClanName(raw) {
  if (typeof raw !== 'string') return null;
  const name = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (name.length < CLAN_NAME_MIN || name.length > CLAN_NAME_MAX) return null;
  if (!/^[\p{L}\p{N}][\p{L}\p{N} .'\-]*$/u.test(name)) return null;
  return name;
}

export const canInvite = (role) => role === 'owner' || role === 'officer';
// Entfernen: Leitung alle, Offiziere nur einfache Mitglieder
export const canKick = (actor, target) => (actor === 'owner' && target !== 'owner') || (actor === 'officer' && target === 'member');
export const canPromote = (actor) => actor === 'owner';

/**
 * Clan-Punkte einer Person für eine Partie (Clan-Rangliste). place/total sind Platz und Zahl der Teams
 * (Solo: Personen). Sieg 20, Top 10 % 10, Top 25 % 6, obere Hälfte 3, sonst 1; dazu 2 je Ausschaltung (höchstens 20).
 */
export function clanPoints({ place, total, kills }) {
  const n = Math.max(1, total | 0);
  const pl = Math.max(1, Math.min(n, place | 0 || n));
  let pts;
  if (pl === 1) pts = 20;
  else if (pl <= Math.max(2, Math.ceil(n * 0.1))) pts = 10;
  else if (pl <= Math.ceil(n * 0.25)) pts = 6;
  else if (pl <= Math.ceil(n * 0.5)) pts = 3;
  else pts = 1;
  return pts + Math.min(20, 2 * Math.max(0, kills | 0));
}

/** Anzeigename mit Kürzel, z. B. „[KUMO] Felix“ */
export function withTag(name, tag) {
  return tag ? `[${tag}] ${name}` : name;
}
