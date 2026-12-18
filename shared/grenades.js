// Granaten: Sprenggranate (Flächenschaden nach Zündzeit) und Rauchgranate (Wolke, die die Sicht nimmt).
// Server (maßgeblich) und Client (Darstellung, Flugbahn-Vorschau) rechnen mit denselben Funktionen
// in festen Schritten, damit die Granate im Bild genau dort rollt, wo sie auf dem Server liegt.
import { raycastColliders, collidersNear } from './world.js';

export const GRENADE_KINDS = ['frag', 'smoke'];

// Annahmen ohne Playtest:
//   speed/up:   Wurf entlang der Blickrichtung plus etwas Aufwärtsschwung (gut 30 m weit bei leicht erhobenem Blick)
//   gravity:    m/s² (etwas weniger als die Figur, wirkt beim Werfen angenehmer)
//   bounce:     Rückprall am Boden bzw. an Wänden (Anteil der Geschwindigkeit), roll: Abbremsen beim Rollen (m/s²)
//   cooldown:   Sekunden zwischen zwei Würfen
//   cock:       Sekunden ab Tastendruck, bis der Stift gezogen ist und der Arm ausgeholt hat (Felix, 18.12.:
//               früher loslassen wirft erst danach)
//   release:    vom Beginn des Wurfschwungs, bis die Granate die Hand verlässt (Wurfanimation in der Ich-Sicht)
export const THROW = Object.freeze({
  speed: 18,
  up: 3,
  gravity: 16,
  bounce: 0.35,
  wallBounce: 0.45,
  roll: 14,
  radius: 0.1,
  step: 1 / 60,
  cooldown: 0.9,
  cock: 0.6,
  release: 0.1,
  maxAge: 8, // Sicherheitsgrenze (Rauch zündet spätestens dann)
});

//   fuse:    Zündzeit ab dem Wurf
//   radius:  Explosionsradius; im Kern (core) voller Schaden, am Rand edge × Schaden
//   self:    Anteil des Schadens für die werfende Figur selbst (Teammitglieder bleiben heil)
//   vehicle: Schaden an Fahrzeugen im Kern
//   pickup/max: Granaten je Fund bzw. höchstens im Inventar
export const FRAG = Object.freeze({
  fuse: 3,
  radius: 7,
  core: 1.5,
  damage: 90,
  edge: 0.2,
  self: 0.5,
  vehicle: 150,
  pickup: 2,
  max: 4,
});

//   radius:  Wolkenradius (voll entfaltet), grow: Sekunden bis zur vollen Größe, life: Dauer insgesamt,
//   fade:    so lange vor dem Ende schrumpft und verblasst die Wolke, squash: Höhe/Breite der Wolke,
//   lift:    Mitte der Wolke über dem Boden (Anteil des Radius)
export const SMOKE = Object.freeze({
  radius: 6,
  grow: 1.5,
  life: 15,
  fade: 2.5,
  squash: 0.7,
  lift: 0.45,
  pickup: 2,
  max: 3,
  near: 3, // m: so nah sieht man sich auch im Rauch noch (Bots)
});

export const GRENADE_MAX = [FRAG.max, SMOKE.max];
export const GRENADE_PICKUP = [FRAG.pickup, SMOKE.pickup];

// Abwurf: Startpunkt vor der Brust und Geschwindigkeit aus Blickrichtung (yaw, pitch).
// Werte auf Millimeter gerundet: genau diese Zahlen gehen an die Clients, damit beide Seiten gleich rechnen.
export function throwVelocity(yaw, pitch) {
  const cp = Math.cos(pitch);
  const dx = -Math.sin(yaw) * cp;
  const dy = Math.sin(pitch);
  const dz = -Math.cos(yaw) * cp;
  return { vx: r3(dx * THROW.speed), vy: r3(dy * THROW.speed + THROW.up), vz: r3(dz * THROW.speed) };
}

export function throwOrigin(world, s, yaw, eye) {
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const y = s.y + eye - 0.15;
  // Nicht in eine Wand hinein starten: höchstens bis kurz vor das Hindernis
  const t = raycastColliders(world, s.x, y, s.z, fx, 0, fz, 0.6);
  const k = t === Infinity ? 0.45 : Math.max(0, t - 0.25);
  return { x: r3(s.x + fx * k), y: r3(y), z: r3(s.z + fz * k) };
}

const r3 = (v) => Math.round(v * 1000) / 1000;

export function createGrenade(id, kind, owner, team, o, v) {
  return {
    id, kind, owner, team,
    x: o.x, y: o.y, z: o.z, vx: v.vx, vy: v.vy, vz: v.vz,
    age: 0, clock: 0, rest: false, ground: false, bounces: 0, dead: false,
  };
}

// Zeit vergehen lassen: rechnet in festen Schritten (THROW.step), egal wie lang dt ist.
// Liefert die Zahl harter Aufschläge in diesem Aufruf (für das Klackern im Client).
export function advanceGrenade(world, g, dt) {
  g.clock += dt;
  let hits = 0;
  while (g.age + THROW.step * 0.5 <= g.clock) {
    hits += stepGrenade(world, g, THROW.step);
    g.age += THROW.step;
  }
  return hits;
}

// Ein fester Physikschritt: fliegen, an Wänden abprallen, auf dem Boden springen und ausrollen
export function stepGrenade(world, g, h) {
  if (g.rest) return 0;
  let hit = 0;
  const R = THROW.radius;
  g.vy -= THROW.gravity * h;
  // Waagerecht: Wand im Weg? Dann an der passenden Achse abprallen.
  const sx = g.vx * h;
  const sz = g.vz * h;
  const len = Math.hypot(sx, sz);
  if (len > 1e-7) {
    const t = raycastColliders(world, g.x, g.y + R, g.z, sx / len, 0, sz / len, len + R);
    if (t <= len + R) {
      const bx = sx !== 0 && raycastColliders(world, g.x, g.y + R, g.z, Math.sign(sx), 0, 0, Math.abs(sx) + R) !== Infinity;
      const bz = sz !== 0 && raycastColliders(world, g.x, g.y + R, g.z, 0, 0, Math.sign(sz), Math.abs(sz) + R) !== Infinity;
      if (bx || !bz) g.vx = -g.vx * THROW.wallBounce;
      else g.vx *= 0.8;
      if (bz || !bx) g.vz = -g.vz * THROW.wallBounce;
      else g.vz *= 0.8;
      if (len / h > 3) hit++;
    } else {
      g.x += sx;
      g.z += sz;
    }
  }
  const lim = world.half - 1;
  if (g.x < -lim || g.x > lim) { g.x = Math.max(-lim, Math.min(lim, g.x)); g.vx = -g.vx * THROW.wallBounce; }
  if (g.z < -lim || g.z > lim) { g.z = Math.max(-lim, Math.min(lim, g.z)); g.vz = -g.vz * THROW.wallBounce; }
  // Senkrecht: Decke bzw. Boden (Gelände oder Oberseite eines Hindernisses)
  const floor = grenadeFloor(world, g.x, g.z, g.y);
  if (g.vy > 0) {
    const up = g.vy * h;
    const t = raycastColliders(world, g.x, g.y + R, g.z, 0, 1, 0, up + R);
    if (t <= up + R) g.vy = -g.vy * 0.3;
    else g.y += up;
    g.ground = false;
  } else {
    const ny = g.y + g.vy * h;
    if (ny <= floor) {
      g.y = floor;
      if (-g.vy > 3) {
        g.vy = -g.vy * THROW.bounce;
        g.vx *= 0.5;
        g.vz *= 0.5;
        g.ground = false;
        hit++;
      } else {
        g.vy = 0;
        g.ground = true;
      }
    } else {
      g.y = ny;
      g.ground = false;
    }
  }
  if (g.ground) {
    // Ausrollen
    const sp = Math.hypot(g.vx, g.vz);
    const ns = sp - THROW.roll * h;
    if (ns <= 0.15) {
      g.vx = g.vz = 0;
      g.rest = true;
    } else {
      g.vx *= ns / sp;
      g.vz *= ns / sp;
    }
  }
  if (hit) g.bounces += hit;
  return hit;
}

// Boden unter der Granate: Gelände oder Oberseite eines Hindernisses, das nicht höher als die Granate ist
// (anders als bei Figuren ohne Stufenhöhe: eine Granate „steigt“ nicht auf Mauerkronen)
function grenadeFloor(world, x, z, y) {
  let g = world.heightAt(x, z);
  const R = THROW.radius;
  for (const c of collidersNear(world, x, z, R)) {
    const top = c.y0 + c.h;
    if (top > y + 0.02 || top <= g) continue;
    let inside;
    if (c.t === 'b') inside = Math.abs(x - c.x) <= c.hx + R && Math.abs(z - c.z) <= c.hz + R;
    else {
      const dx = x - c.x;
      const dz = z - c.z;
      inside = dx * dx + dz * dz <= (c.r + R) * (c.r + R);
    }
    if (inside) g = top;
  }
  return g;
}

// Zündet die Granate jetzt? Spreng: nach der Zündzeit; Rauch: sobald sie liegt (spätestens nach maxAge)
export function grenadeDue(g) {
  if (g.kind === 'frag') return g.age >= FRAG.fuse;
  return g.rest || g.age >= THROW.maxAge;
}

// Flugbahn für die Vorschau beim Zielen: Punkte (alle n Schritte) bis zur Zündung bzw. zum Liegenbleiben
export function predictPath(world, kind, o, v, out = [], every = 3) {
  const g = createGrenade(0, kind, null, 0, o, v);
  out.length = 0;
  out.push(g.x, g.y, g.z);
  let n = 0;
  const limit = kind === 'frag' ? FRAG.fuse : THROW.maxAge;
  while (g.age < limit && !g.rest) {
    stepGrenade(world, g, THROW.step);
    g.age += THROW.step;
    if (++n % every === 0) out.push(g.x, g.y, g.z);
  }
  out.push(g.x, g.y, g.z);
  return out;
}

// Schadensfaktor nach Abstand zur Explosion (1 im Kern, linear bis edge am Rand, 0 außerhalb)
export function fragFactor(d) {
  if (d >= FRAG.radius) return 0;
  if (d <= FRAG.core) return 1;
  return 1 - (1 - FRAG.edge) * ((d - FRAG.core) / (FRAG.radius - FRAG.core));
}

// ---------- Rauch ----------

// Radius einer Wolke nach age Sekunden (0 = noch nicht da bzw. verflogen)
export function smokeRadius(age) {
  if (age <= 0 || age >= SMOKE.life) return 0;
  const grow = Math.min(1, age / SMOKE.grow);
  const fade = Math.min(1, (SMOKE.life - age) / SMOKE.fade);
  return SMOKE.radius * Math.sqrt(grow) * (0.35 + 0.65 * fade);
}

// Verdeckt eine der Wolken die Strecke a–b? clouds: [{ x, y, z, t0 }], now = aktuelle Zeit.
// Die Wolke ist ein flach gedrücktes Ellipsoid über dem Boden. Ganz nah (SMOKE.near) sieht man sich trotzdem.
export function smokeBlocks(clouds, now, ax, ay, az, bx, by, bz) {
  if (!clouds.length) return false;
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  if (dx * dx + dy * dy + dz * dz < SMOKE.near * SMOKE.near) return false;
  for (const c of clouds) {
    const r = smokeRadius(now - c.t0) * 0.9;
    if (r <= 0.3) continue;
    const cy = c.y + r * SMOKE.lift;
    // In einen Raum strecken, in dem die Wolke eine Kugel ist
    const k = 1 / SMOKE.squash;
    const ox = ax - c.x;
    const oy = (ay - cy) * k;
    const oz = az - c.z;
    const ex = dx;
    const ey = dy * k;
    const ez = dz;
    const ee = ex * ex + ey * ey + ez * ez;
    let t = ee > 1e-9 ? -(ox * ex + oy * ey + oz * ez) / ee : 0;
    t = Math.max(0, Math.min(1, t));
    const px = ox + ex * t;
    const py = oy + ey * t;
    const pz = oz + ez * t;
    if (px * px + py * py + pz * pz < r * r) return true;
  }
  return false;
}

// Liegt (x, y, z) in einer Wolke? (Namensschilder ausblenden)
export function insideSmoke(clouds, now, x, y, z) {
  for (const c of clouds) {
    const r = smokeRadius(now - c.t0) * 0.85;
    if (r <= 0.3) continue;
    const dy = (y - (c.y + r * SMOKE.lift)) / SMOKE.squash;
    const dx = x - c.x;
    const dz = z - c.z;
    if (dx * dx + dy * dy + dz * dz < r * r) return true;
  }
  return false;
}
