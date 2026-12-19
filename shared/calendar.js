// Kalender in deutscher Zeit (Europe/Berlin, mit Sommerzeit): Tages- und Wochengrenzen für Aufgaben und
// das Wochenende der Event-Modi. Gemeinsam für Server (maßgeblich) und Client (Anzeige).

export const TIME_ZONE = 'Europe/Berlin';

let fmt = null;
function formatter() {
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: TIME_ZONE, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', second: 'numeric', weekday: 'short',
    });
  }
  return fmt;
}

const WEEKDAYS = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

// Ortszeit in Berlin: { y, m (1–12), d, h, mi, s, dow (1 = Montag … 7 = Sonntag) }
export function berlinParts(ms) {
  const out = {};
  for (const p of formatter().formatToParts(new Date(ms))) out[p.type] = p.value;
  return {
    y: Number(out.year), m: Number(out.month), d: Number(out.day),
    h: Number(out.hour) % 24, mi: Number(out.minute), s: Number(out.second), dow: WEEKDAYS[out.weekday],
  };
}

// Abstand Berlin – UTC in ms zu einem Zeitpunkt (+1 h im Winter, +2 h im Sommer)
function offsetAt(ms) {
  const p = berlinParts(ms);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(ms / 1000) * 1000;
}

// Berliner Ortszeit → Zeitpunkt (ms). Tag darf überlaufen (d = 32 ist der Erste des Folgemonats).
export function fromBerlin(y, m, d, h = 0, mi = 0) {
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let t = guess - offsetAt(guess);
  t = guess - offsetAt(t);
  return t;
}

const pad = (n) => String(n).padStart(2, '0');

// Tag (Berlin) als Schlüssel 2026-12-19 und Beginn des nächsten Tages
export function dayKey(ms) {
  const p = berlinParts(ms);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
}

export function nextDayStart(ms) {
  const p = berlinParts(ms);
  return fromBerlin(p.y, p.m, p.d + 1);
}

// Montag der Woche (Berlin) als { y, m, d }
export function weekMonday(ms) {
  const p = berlinParts(ms);
  const u = new Date(Date.UTC(p.y, p.m - 1, p.d - (p.dow - 1)));
  return { y: u.getUTCFullYear(), m: u.getUTCMonth() + 1, d: u.getUTCDate() };
}

// Woche als Schlüssel W2026-12-14 (Datum des Montags) und Beginn der nächsten Woche
export function weekKey(ms) {
  const w = weekMonday(ms);
  return `W${w.y}-${pad(w.m)}-${pad(w.d)}`;
}

export function nextWeekStart(ms) {
  const w = weekMonday(ms);
  return fromBerlin(w.y, w.m, w.d + 7);
}

// Wochen seit dem Montag 14.12.2026 (für die Reihenfolge der Event-Modi)
const REFERENCE_MONDAY = Date.UTC(2026, 11, 14);
export function weekIndex(ms) {
  const w = weekMonday(ms);
  return Math.round((Date.UTC(w.y, w.m - 1, w.d) - REFERENCE_MONDAY) / (7 * 86400e3));
}
