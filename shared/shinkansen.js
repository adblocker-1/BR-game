// Shinkansen auf der Hochbahn (nur Karten mit Hochbahn, z. B. Tokio):
// Ein paar Mal pro Runde rast ein Hochgeschwindigkeitszug über das östliche Gleis. Wer dort steht, scheidet sofort aus.
// Vorher blinken die Signale und eine Glocke läutet (WARN Sekunden). Der Fahrplan ist deterministisch aus dem Seed:
// Server (Treffer) und Client (Modell, Licht, Ton) rechnen dieselben Zeiten aus der Partiezeit.
import { mulberry32 } from './rng.js';

export const SHINKANSEN = {
  speed: 75, // m/s (270 km/h)
  cars: 8,
  carLen: 25, // m je Wagen (der erste und letzte mit langer Nase)
  half: 1.5, // halbe Breite des Zuges (östliche Kante der abgestellten Züge liegt 1,8 m neben der Gleismitte)
  height: 3.9, // Wagenkasten über der Schiene
  lane: 1.6, // Gleis östlich der Mitte (x = rail.x + lane); auf dem westlichen stehen die abgestellten Züge
  warn: 8, // Sekunden Warnung (Signale, Glocke), bevor die Nase in die Karte fährt
  runOut: 60, // m: so weit vor bzw. hinter dem Kartenrand beginnt und endet die Fahrt
  first: [70, 95], // erste Durchfahrt (s nach Partiestart), wenn alle gelandet sind
  gap: [95, 135], // Abstand zwischen zwei Durchfahrten (s): bei 9 Minuten Tokio 4–5 Züge pro Runde
};
export const SHINKANSEN_LENGTH = SHINKANSEN.cars * SHINKANSEN.carLen;
// Körper der Figur, der vom Zug erfasst wird (seitlich und in Fahrtrichtung, m). Etwas schmaler als der
// Kollisionsradius, damit man auf dem Dach eines abgestellten Zuges neben dem Gleis sicher steht.
const BODY = 0.35;

/**
 * Fahrplan der Partie: Durchfahrten mit Einfahrtszeit t0 (Nase am Startpunkt) und Richtung dir
 * (+1 = von Nord nach Süd, also wachsendes z; -1 umgekehrt). Liefert null für Karten ohne Hochbahn.
 */
export function shinkansenSchedule(seed, world, until = 1800) {
  const rail = world?.city?.rail;
  if (!rail || !world.map?.shinkansen) return null;
  const rand = mulberry32((seed ^ 0x51b4a7e3) >>> 0);
  const S = SHINKANSEN;
  const span = 2 * (world.half + S.runOut) + SHINKANSEN_LENGTH;
  const duration = span / S.speed;
  const passes = [];
  let t = S.first[0] + rand() * (S.first[1] - S.first[0]);
  let dir = rand() < 0.5 ? 1 : -1;
  while (t < until) {
    passes.push({ t0: t, dir });
    t += duration + S.gap[0] + rand() * (S.gap[1] - S.gap[0]);
    dir = -dir; // abwechselnd hin und zurück
  }
  return { x: rail.x + S.lane, y: rail.top, half: world.half, duration, passes };
}

/**
 * Zustand zur Partiezeit t (out wird wiederverwendet):
 * phase 0 = kein Zug, 1 = Warnung (Zug kommt gleich), 2 = Zug fährt.
 * head = z der Zugspitze, tail = z des Zugendes, dir = Fahrtrichtung, left = Sekunden bis zur Einfahrt.
 */
export function shinkansenAt(sched, t, out = {}) {
  out.phase = 0;
  if (!sched) return out;
  const S = SHINKANSEN;
  for (const p of sched.passes) {
    if (t < p.t0 - S.warn) break;
    if (t > p.t0 + sched.duration) continue;
    const start = -p.dir * (sched.half + S.runOut);
    const s = Math.max(0, t - p.t0) * S.speed;
    out.phase = t < p.t0 ? 1 : 2;
    out.dir = p.dir;
    out.left = Math.max(0, p.t0 - t);
    out.head = start + p.dir * s;
    out.tail = out.head - p.dir * SHINKANSEN_LENGTH;
    out.x = sched.x;
    out.y = sched.y;
    out.pass = p;
    return out;
  }
  return out;
}

// Steht eine Figur (Füße bei y) im Gleisbereich des Zuges? (unabhängig davon, ob gerade ein Zug fährt)
export function inShinkansenLane(sched, x, y, margin = 0) {
  if (!sched) return false;
  if (Math.abs(x - sched.x) > SHINKANSEN.half + BODY + margin) return false;
  return y > sched.y - 1.2 && y < sched.y + SHINKANSEN.height + 0.4;
}

// Erwischt der fahrende Zug (Zustand st aus shinkansenAt) eine Figur bei (x, y, z)?
export function shinkansenHits(st, sched, x, y, z) {
  if (st.phase !== 2 || !inShinkansenLane(sched, x, y)) return false;
  const lo = Math.min(st.head, st.tail) - BODY;
  const hi = Math.max(st.head, st.tail) + BODY;
  return z > lo && z < hi;
}
