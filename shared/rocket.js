// Raketen der Panzerfaust: Flugbahn und Flächenschaden. Server (maßgeblich) und Client (Darstellung)
// rechnen mit denselben Funktionen, damit die Rakete im Bild dort fliegt, wo sie auf dem Server ist.
import { raycastWorld } from './world.js';

// Annahmen ohne Playtest:
//   speed:    Fluggeschwindigkeit in m/s (Ausweichen auf Distanz möglich, auf kurze Distanz kaum)
//   gravity:  leichtes Absinken in m/s² (das Visier zeigt Marken für 50 und 100 m)
//   radius:   Explosionsradius in Metern; im Kern (core) voller Schaden, am Rand edge × Schaden
//   self:     Anteil des Schadens, den die eigene Explosion dem Schützen zufügt
//   vehicle:  Schaden an Fahrzeugen im Kern (Auto 420 LP, Motorrad 200 LP)
//   hitRadius: Trefferradius um eine Figur (etwas großzügiger als bei Kugeln)
export const ROCKET = Object.freeze({
  speed: 60,
  gravity: 4,
  radius: 5,
  core: 1,
  edge: 0.25,
  self: 0.5,
  vehicle: 300,
  hitRadius: 0.75,
  backoff: 0.25, // Explosion etwas vor der getroffenen Fläche (sonst verdeckt die Wand die Sichtprüfung)
});

// Rakete starten: Lebensdauer ergibt sich aus der Reichweite der Waffe
export function createRocket(id, owner, team, x, y, z, dx, dy, dz, range) {
  return {
    id, owner, team, x, y, z,
    vx: dx * ROCKET.speed, vy: dy * ROCKET.speed, vz: dz * ROCKET.speed,
    age: 0, life: range / ROCKET.speed, dead: false,
  };
}

// Strecke eines Flugschritts: Richtung (normiert) und Länge. Ändert die Geschwindigkeit (Schwerkraft).
export function rocketStep(r, dt) {
  r.vy -= ROCKET.gravity * dt;
  const sx = r.vx * dt;
  const sy = r.vy * dt;
  const sz = r.vz * dt;
  const len = Math.hypot(sx, sy, sz) || 1e-6;
  return { dx: sx / len, dy: sy / len, dz: sz / len, len };
}

// Abstand bis zur ersten Wand / zum Boden entlang des Schritts (Infinity = frei)
export function rocketWorldHit(world, r, seg) {
  return raycastWorld(world, r.x, r.y, r.z, seg.dx, seg.dy, seg.dz, seg.len);
}

// Freier Flugschritt: ganze Strecke zurücklegen, Alter erhöhen
export function rocketAdvance(r, seg, dt) {
  r.x += seg.dx * seg.len;
  r.y += seg.dy * seg.len;
  r.z += seg.dz * seg.len;
  r.age += dt;
}

// Explosionspunkt bei einem Aufschlag nach t Metern: etwas vor der Fläche
export function impactPoint(r, seg, t) {
  const k = Math.max(0, t - ROCKET.backoff);
  return { x: r.x + seg.dx * k, y: r.y + seg.dy * k, z: r.z + seg.dz * k };
}

// Schadensfaktor nach Abstand zum Explosionspunkt (1 im Kern, linear bis edge am Rand, 0 außerhalb)
export function splashFactor(d) {
  if (d >= ROCKET.radius) return 0;
  if (d <= ROCKET.core) return 1;
  return 1 - (1 - ROCKET.edge) * ((d - ROCKET.core) / (ROCKET.radius - ROCKET.core));
}

// Absinken der Rakete nach einer Entfernung (für die Visiermarken): Winkel unter der Visierlinie
export function dropAngle(distance) {
  const t = distance / ROCKET.speed;
  return Math.atan2(0.5 * ROCKET.gravity * t * t, distance);
}
