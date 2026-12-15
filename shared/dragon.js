// Drachenflug zum Partiestart: Ein Drache trägt alle Teilnehmenden in gerader Linie über die Karte.
// Wer die Leertaste drückt, springt ab und gleitet; am Ende der Route wirft der Drache alle Übrigen ab.
// Die Route ist deterministisch aus dem Seed; Server und Client berechnen die Position aus der Partiezeit.
import {
  ARENA_HALF, DRAGON_HEIGHT, DRAGON_SPEED, DRAGON_LEAD_IN, DRAGON_OPEN_AFTER, DRAGON_FORCE_BEFORE,
} from './constants.js';

const ROUTE_OFFSET = 160; // höchstens so weit (m) verläuft die Route neben der Kartenmitte
const EXIT_TAIL = 220; // so weit fliegt der Drache nach dem Kartenrand noch sichtbar weiter

/**
 * @param {() => number} rand
 * @returns {{x0:number,z0:number,dx:number,dz:number,y:number,speed:number,sStart:number,
 *            open:number,forced:number,end:number}} Zeiten in Sekunden seit Partiestart
 */
export function createDragonRoute(rand, half = ARENA_HALF, routeOffset = ROUTE_OFFSET) {
  const angle = rand() * Math.PI * 2;
  const dx = Math.sin(angle);
  const dz = Math.cos(angle);
  const offset = (rand() * 2 - 1) * routeOffset;
  const x0 = -dz * offset;
  const z0 = dx * offset;
  // Ein- und Austritt der Geraden x0 + dx*s, z0 + dz*s aus dem Quadrat [-half, half]²
  let enter = -Infinity;
  let exit = Infinity;
  for (const [p, d] of [[x0, dx], [z0, dz]]) {
    if (Math.abs(d) < 1e-9) continue;
    const a = (-half - p) / d;
    const b = (half - p) / d;
    enter = Math.max(enter, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
  }
  const sStart = enter - DRAGON_LEAD_IN;
  const at = (s) => (s - sStart) / DRAGON_SPEED;
  return {
    x0, z0, dx, dz, y: DRAGON_HEIGHT, speed: DRAGON_SPEED, sStart,
    open: at(enter + DRAGON_OPEN_AFTER),
    forced: at(exit - DRAGON_FORCE_BEFORE),
    end: at(exit + EXIT_TAIL),
  };
}

// Position des Drachen (Sattel) zur Partiezeit t
export function dragonAt(route, t, out = {}) {
  const s = route.sStart + route.speed * t;
  out.x = route.x0 + route.dx * s;
  out.z = route.z0 + route.dz * s;
  out.y = route.y;
  return out;
}

// Blickrichtung entlang der Flugrichtung (gleiche Konvention wie die Spieler: vorwärts = (-sin, -cos))
export function dragonYaw(route) {
  return Math.atan2(-route.dx, -route.dz);
}
