// Event-Modi am Wochenende (1.48.0): Sniper Showdown, Rocket Mayhem und Team Deathmatch.
// Jedes Wochenende (Freitag 18:00 bis Sonntag 24:00, deutsche Zeit) gibt es einen Modus im öffentlichen
// Matchmaking und im Einzelspieler, der Reihe nach. Private Lobbys können jeden Modus jederzeit spielen.
import { berlinParts, fromBerlin, weekMonday, weekIndex } from './calendar.js';

export const EVENTS = Object.freeze({
  snipers: {
    id: 'snipers',
    name: 'Sniper Showdown',
    short: 'Snipers only',
    desc: 'Only sniper rifles and marksman rifles drop. Everyone lands with a sniper rifle.',
    weapons: ['sniper', 'dmr'],
    teams: true, // Solo, Duo und Squad wie gewohnt
  },
  rockets: {
    id: 'rockets',
    name: 'Rocket Mayhem',
    short: 'Rocket launchers only',
    desc: 'Only Phoenix rocket launchers drop. Everyone lands with one, ammo boxes hold rockets.',
    weapons: ['rocket'],
    teams: true,
  },
  tdm: {
    id: 'tdm',
    name: 'Team Deathmatch',
    short: '8 vs 8 with respawns',
    desc: 'Two teams of 8 in a small arena. You respawn after 5 seconds. First team to 40 eliminations wins.',
    weapons: null,
    teams: false, // immer zwei Teams zu TDM.teamSize
  },
});

export const EVENT_IDS = Object.freeze(Object.keys(EVENTS));
// Reihenfolge der Wochenenden (ab dem Wochenende 18.–20.12.2026)
export const EVENT_ROTATION = Object.freeze(['snipers', 'rockets', 'tdm']);
// Wochenende: Freitag 18:00 bis Montag 00:00 (Berlin)
export const WEEKEND_START = { dow: 5, h: 18 };

// Team Deathmatch
export const TDM = Object.freeze({
  teamSize: 8,
  teams: 2,
  scoreLimit: 40, // Ausschaltungen für den Sieg
  timeLimit: 480, // Sekunden; danach gewinnt das Team mit mehr Ausschaltungen (gleich = unentschieden)
  respawn: 5, // Sekunden bis zum Wiedereinstieg
  protect: 2, // Sekunden ohne Schaden nach dem Wiedereinstieg
  zoneDps: 12, // Schaden je Sekunde außerhalb der Arena
  arena: { bergtal: 105, kirschhof: 80, tokio: 105 }, // Radius der Arena je Karte
  // Ausrüstung beim (Wieder-)Einstieg: zwei Waffen (Seltenheit selten), Weste Stufe 1, ein Verband, eine Sprenggranate
  loadouts: [['rifle', 'smg'], ['dmr', 'shotgun'], ['lmg', 'pistol'], ['autoshotgun', 'revolver']],
  rarity: 1,
});

export function sanitizeEvent(raw) {
  return typeof raw === 'string' && EVENT_IDS.includes(raw) ? raw : null;
}

export function eventById(id) {
  return EVENTS[id] || null;
}

// Modus eines Wochenendes (Woche mit Montag als Start)
export function eventOfWeek(ms) {
  const i = weekIndex(ms);
  return EVENT_ROTATION[((i % EVENT_ROTATION.length) + EVENT_ROTATION.length) % EVENT_ROTATION.length];
}

// Beginn und Ende des Wochenendes der Woche, in der ms liegt
function weekendOf(ms) {
  const w = weekMonday(ms);
  const start = fromBerlin(w.y, w.m, w.d + WEEKEND_START.dow - 1, WEEKEND_START.h);
  const end = fromBerlin(w.y, w.m, w.d + 7);
  return { id: eventOfWeek(ms), start, end };
}

// Laufendes und nächstes Event: { current: { id, start, end } | null, next: { id, start, end } }
export function eventSchedule(ms = Date.now()) {
  const wk = weekendOf(ms);
  if (ms >= wk.start && ms < wk.end) {
    return { current: wk, next: weekendOf(wk.end + 3600e3) };
  }
  return { current: null, next: ms < wk.start ? wk : weekendOf(wk.end + 3600e3) };
}

// Ist dieses Event gerade im öffentlichen Matchmaking spielbar?
export function eventLive(id, ms = Date.now()) {
  return !!id && eventSchedule(ms).current?.id === id;
}

// „Fri 18:00“ in deutscher Zeit (für Hinweise im Menü)
export function eventTimeLabel(ms) {
  const p = berlinParts(ms);
  const days = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  return `${days[p.dow]} ${String(p.h).padStart(2, '0')}:${String(p.mi).padStart(2, '0')}`;
}

// Waffe für Bodenbeute und Versorgungskisten in einem Event (null = normale Beute)
export function eventWeapon(id, rand, rich) {
  const ev = EVENTS[id];
  if (!ev?.weapons) return null;
  if (id === 'rockets') return { w: 'rocket', r: 3 };
  const w = ev.weapons.length > 1 && rand() < 0.35 ? ev.weapons[1] : ev.weapons[0];
  // Seltenheit: wie Bodenbeute, an besonderen Orten besser
  const x = rand();
  const r = rich ? (x < 0.25 ? 0 : x < 0.6 ? 1 : x < 0.87 ? 2 : 3) : (x < 0.5 ? 0 : x < 0.8 ? 1 : x < 0.96 ? 2 : 3);
  return { w, r };
}

// Startwaffe aller Figuren in einem Event (im zweiten Feld, wie die Pistole auf schnellen Karten)
export function eventStartWeapon(id) {
  if (id === 'snipers') return { w: 'sniper', r: 0 };
  if (id === 'rockets') return { w: 'rocket', r: 3 };
  return null;
}

// Rocket Mayhem: Munitionskisten enthalten Raketen
export const EVENT_BOX_ROCKETS = 2;

// ---------- Manuell gestartete oder gestoppte Events (Admin-Panel, 1.54.0) ----------
// override = { id: 'snipers'|'rockets'|'tdm'|'none', from, until } (ms). 'none' = kein Event, auch nicht das geplante.
export const OVERRIDE_MAX_HOURS = 72;

export function sanitizeOverride(raw, ms = Date.now()) {
  if (!raw || typeof raw !== 'object') return null;
  const id = raw.id === 'none' ? 'none' : sanitizeEvent(raw.id);
  const from = Number(raw.from);
  const until = Number(raw.until);
  if (!id || !Number.isFinite(from) || !Number.isFinite(until) || until <= from) return null;
  if (until <= ms) return null; // abgelaufen
  if (until - from > OVERRIDE_MAX_HOURS * 3600e3) return null;
  return { id, from, until };
}

// Wie eventSchedule, aber mit einem aktiven Override. current.forced = true markiert ein Admin-Event.
export function scheduleWithOverride(ms = Date.now(), override = null) {
  const o = sanitizeOverride(override, ms);
  if (!o || ms < o.from) return eventSchedule(ms);
  // Was nach dem Override kommt: der Rest des geplanten Wochenendes oder das nächste
  const after = eventSchedule(o.until);
  const next = after.current ? { ...after.current, start: o.until } : after.next;
  if (o.id === 'none') return { current: null, next, stopped: { until: o.until } };
  return { current: { id: o.id, start: o.from, end: o.until, forced: true }, next };
}

export function eventLiveWith(id, ms, override) {
  return !!id && scheduleWithOverride(ms, override).current?.id === id;
}
