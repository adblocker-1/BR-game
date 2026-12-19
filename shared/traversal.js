// Seilrutschen, Sprungpads und Funktürme (1.47.0).
//
// Alle drei werden beim Erzeugen der Welt aus dem Seed platziert (eigener Zufallsstrom, nach allen anderen
// Objekten), Server und Client haben also dieselben. Bestehende Gebäude, Beute und Fahrzeuge eines Seeds
// bleiben dadurch unverändert; neu sind nur die Masten der Funktürme als Hindernisse.
//
// Seilrutsche: gerades Seil zwischen einem hohen Punkt (Turmplattform, Hügel, Hochhausdach) und dem Boden.
//   Taste E in Griffweite: man hängt am Seil und rutscht mit ZIP.speed in Blickrichtung (in beide Richtungen).
//   Sprungtaste springt ab, Ducken lässt los, am Ende lässt man von selbst los.
// Sprungpad: Scheibe am Boden, wirft die Figur PAD.speed nach oben (≈ 8 m); die Landung ist sicher.
// Funkturm: Ausgeschiedene Teammitglieder (Duo/Squad) können einmal pro Partie zurückgeholt werden: am Turm
//   E drücken und BEACON.seconds stehen bleiben. Jeder Turm funktioniert einmal.
import { mulberry32 } from './rng.js';
import { WATER_LEVEL, KEY } from './constants.js';
import { raycastWorld, pointInsideCollider, addCollider, collidersNear } from './world.js';

export const ZIP = Object.freeze({
  speed: 15, // m/s am Seil (bergauf wie bergab)
  hang: 2.1, // m vom Seil bis zu den Füßen
  grab: 1.7, // m Griffweite (Hand bis Seil)
  ropeLow: 2.6, // m Seilhöhe am Boden-Ende (Füße 0,5 m über dem Boden)
  ropeHigh: 3.0, // m Seilhöhe über der Plattform am oberen Ende
  margin: 0.8, // m vor dem Mast lässt man los
  cooldown: 0.4, // s nach dem Loslassen, bevor man wieder greifen kann
  jump: 6, // m/s nach oben beim Abspringen
  exit: 0.5, // Anteil des Tempos, der am Seilende erhalten bleibt
  minDrop: 6, // m Höhenunterschied mindestens
  slope: [0.1, 0.5], // Steigung (Höhe / Strecke)
});

export const PAD = Object.freeze({
  radius: 1.3, // m
  speed: 19, // m/s nach oben (≈ 8,2 m)
  push: 7, // m/s Mindesttempo in Laufrichtung, wenn man sich bewegt
});

export const BEACON = Object.freeze({
  seconds: 6, // so lange am Turm stehen bleiben
  range: 3.2, // m vom Mast
  height: 13, // m Masthöhe
  drop: 45, // m über dem Turm kommen die Zurückgeholten am Schirm herunter
  hpShare: 0.6, // Anteil der Lebenspunkte nach dem Zurückholen
});

// Mengen je Karte stehen in shared/maps.js (traversal); fehlen sie, gibt es nichts davon
const NONE = Object.freeze({ ziplines: 0, pads: 0, beacons: 0 });

export function placeTraversal(world) {
  world.ziplines = [];
  world.pads = [];
  world.beacons = [];
  const cfg = world.map.traversal || NONE;
  const rand = mulberry32((world.seed ^ 0x21b5e7) >>> 0);
  const used = []; // belegte Kreise { x, z, r }
  const freeOf = (x, z, r) => used.every((o) => Math.hypot(x - o.x, z - o.z) >= r + o.r);
  if (world.map.range) placeRange(world);
  else {
    placeBeacons(world, rand, cfg.beacons, used, freeOf);
    placeZiplines(world, rand, cfg.ziplines, used, freeOf);
    placePads(world, rand, cfg.pads, used, freeOf);
  }
  return world;
}

// Freier, trockener, ebener Boden ohne Dach darüber
function openGround(world, x, z, r, sky) {
  const H = world.half - 12;
  if (Math.abs(x) > H || Math.abs(z) > H) return null;
  if (pointInsideCollider(world, x, z, r)) return null;
  let lo = Infinity;
  let hi = -Infinity;
  for (const [ox, oz] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) {
    const h = world.heightAt(x + ox, z + oz);
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  if (lo < WATER_LEVEL + 0.3 || hi - lo > 0.6) return null;
  const y = world.heightAt(x, z);
  // Nichts über dem Platz (Hochbahn, Brücke, Dach)
  for (const c of collidersNear(world, x, z, r + 0.5)) {
    if (c.y0 <= y + 0.3) continue;
    if (c.y0 > y + sky) continue;
    const inside = c.t === 'b'
      ? Math.abs(x - c.x) <= c.hx + r && Math.abs(z - c.z) <= c.hz + r
      : Math.hypot(x - c.x, z - c.z) <= c.r + r;
    if (inside) return null;
  }
  return y;
}

function placeBeacons(world, rand, count, used, freeOf) {
  if (!count) return;
  const H = world.half - 30;
  const spacing = (world.half * 2) / Math.sqrt(count) * 0.62;
  for (let tries = 0; world.beacons.length < count && tries < count * 80; tries++) {
    const x = (rand() * 2 - 1) * H;
    const z = (rand() * 2 - 1) * H;
    if (world.beacons.some((o) => Math.hypot(x - o.x, z - o.z) < spacing)) continue;
    const y = openGround(world, x, z, 2.5, BEACON.height + 2);
    if (y === null) continue;
    const b = { id: world.beacons.length, x, z, y };
    world.beacons.push(b);
    used.push({ x, z, r: 12 });
    // Mast samt Schaltkasten als Hindernis (nicht kletterbar), Sockel und Funkkasten zeigt der Client
    addCollider(world, { t: 'c', x, z, r: 0.95, h: BEACON.height + 0.3, y0: y - 0.3, type: 'beacon' });
  }
}

// Hohe Startpunkte: Turmplattformen und Hügelkuppen (Tal), Hochhausdächer (Stadt)
function highAnchors(world, rand) {
  const out = [];
  for (const d of world.decor) {
    if (d.type === 'tower') out.push({ x: d.x, z: d.z, y: d.y0 + d.deck + 0.3, half: 2.3, kind: 'tower' });
    else if (d.type === 'lighthouse') out.push({ x: d.x, z: d.z, y: d.y0 + d.deck + 0.3, half: d.gallery, kind: 'lighthouse' });
    else if (d.type === 'building' && d.h >= 10 && Math.min(d.hx, d.hz) >= 5) out.push({ x: d.x, z: d.z, y: d.y0 + d.h, hx: d.hx, hz: d.hz, kind: 'roof' });
  }
  if (world.map.kind !== 'city') {
    // Hügelkuppen: Rasterpunkte, die höher liegen als ihre Umgebung
    const step = 24;
    const H = world.half - 40;
    for (let x = -H; x <= H; x += step) {
      for (let z = -H; z <= H; z += step) {
        const px = x + (rand() - 0.5) * step * 0.6;
        const pz = z + (rand() - 0.5) * step * 0.6;
        const h = world.heightAt(px, pz);
        if (h < 5) continue;
        let top = true;
        for (let a = 0; a < 8 && top; a++) {
          const ang = (a / 8) * Math.PI * 2;
          if (world.heightAt(px + Math.cos(ang) * 14, pz + Math.sin(ang) * 14) > h) top = false;
        }
        if (top && openGround(world, px, pz, 1.5, 8) !== null) out.push({ x: px, z: pz, y: h, kind: 'hill' });
      }
    }
  }
  // Reihenfolge mischen (Fisher-Yates mit dem Seed)
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Seil frei? (Seil, Körpermitte und Füße entlang der ganzen Strecke, Körper etwas breiter)
function ropeClear(world, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dy, dz);
  const ux = dx / len, uy = dy / len, uz = dz / len;
  const sx = -uz, sz = ux; // seitlich (waagrecht)
  const lines = [[0.25, 0], [-1.0, 0.45], [-1.0, -0.45], [-ZIP.hang + 0.15, 0]];
  for (const [oy, os] of lines) {
    const t = raycastWorld(world, a.x + sx * os, a.y + oy, a.z + sz * os, ux, uy, uz, len);
    if (t !== Infinity) return false;
  }
  return true;
}

function placeZiplines(world, rand, count, used, freeOf) {
  if (!count) return;
  const anchors = highAnchors(world, rand);
  const spacing = world.map.kind === 'city' ? 55 : world.half < 250 ? 45 : 70;
  for (const A of anchors) {
    if (world.ziplines.length >= count) break;
    if (!freeOf(A.x, A.z, spacing / 2)) continue;
    for (let k = 0; k < 40; k++) {
      const ang = rand() * Math.PI * 2;
      const dist = 28 + rand() * 52;
      const ux = Math.cos(ang), uz = Math.sin(ang);
      // Mast oben: an der Kante der Plattform bzw. des Dachs in Richtung des unteren Endes
      let ax = A.x, az = A.z;
      if (A.kind === 'tower' || A.kind === 'lighthouse') {
        // Leuchtturm: Mast am Rand der Galerie, außerhalb des Laternenraums
        const o = A.kind === 'lighthouse' ? 2.4 : 1.2;
        ax += ux * o;
        az += uz * o;
      } else if (A.kind === 'roof') {
        const e = Math.min((A.hx - 1) / Math.max(1e-6, Math.abs(ux)), (A.hz - 1) / Math.max(1e-6, Math.abs(uz)));
        ax += ux * e;
        az += uz * e;
      }
      const bx = ax + ux * dist;
      const bz = az + uz * dist;
      const by = openGround(world, bx, bz, 1.8, 6);
      if (by === null) continue;
      const drop = A.y - by;
      const slope = drop / dist;
      if (drop < ZIP.minDrop || slope < ZIP.slope[0] || slope > ZIP.slope[1]) continue;
      if (!freeOf(bx, bz, 14)) continue;
      const a = { x: ax, y: A.y + ZIP.ropeHigh, z: az };
      const b = { x: bx, y: by + ZIP.ropeLow, z: bz };
      if (!ropeClear(world, a, b)) continue;
      addZipline(world, a, b, A.y, by, A.kind);
      used.push({ x: (ax + bx) / 2, z: (az + bz) / 2, r: spacing / 2 }, { x: bx, z: bz, r: 8 });
      break;
    }
  }
}

function addZipline(world, a, b, groundA, groundB, kind) {
  const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  world.ziplines.push({
    id: world.ziplines.length,
    ax: a.x, ay: a.y, az: a.z, bx: b.x, by: b.y, bz: b.z, len,
    ga: groundA, gb: groundB, // Boden unter den Masten (Darstellung)
    kind,
  });
}

function placePads(world, rand, count, used, freeOf) {
  if (!count) return;
  const H = world.half - 25;
  for (let tries = 0; world.pads.length < count && tries < count * 80; tries++) {
    // Bevorzugt neben hohen Dingen (Türme, Gebäude, Hügel), damit der Sprung etwas bringt
    let x, z;
    const d = world.decor[Math.floor(rand() * world.decor.length)];
    if (d && (d.type === 'tower' || d.type === 'building' || d.type === 'house') && rand() < 0.7) {
      const ang = rand() * Math.PI * 2;
      const r = (d.hx ? Math.max(d.hx, d.hz) : 3) + 4 + rand() * 5;
      x = d.x + Math.cos(ang) * r;
      z = d.z + Math.sin(ang) * r;
    } else {
      x = (rand() * 2 - 1) * H;
      z = (rand() * 2 - 1) * H;
    }
    if (!freeOf(x, z, 26)) continue;
    if (world.lootSpots.some((s) => Math.abs(s.x - x) < 2.5 && Math.abs(s.z - z) < 2.5)) continue;
    const y = openGround(world, x, z, PAD.radius + 0.6, 14);
    if (y === null) continue;
    world.pads.push({ id: world.pads.length, x, z, y });
    used.push({ x, z, r: 4 });
  }
}

// Trainingsplatz: eine Seilrutsche vom Kletterturm und zwei Sprungpads daneben zum Ausprobieren
function placeRange(world) {
  const t = world.decor.find((d) => d.type === 'tower');
  if (!t) return;
  const top = t.y0 + t.deck + 0.3;
  for (let i = 0; i < 32; i++) {
    const ang = Math.PI / 2 + (i % 16) * (Math.PI / 8) * (i % 2 ? -1 : 1) / 2;
    const dist = i < 16 ? 44 : 36;
    const dx = Math.cos(ang), dz = Math.sin(ang);
    const ax = t.x + dx * 1.2, az = t.z + dz * 1.2;
    const bx = ax + dx * dist, bz = az + dz * dist;
    const by = openGround(world, bx, bz, 1.8, 6);
    if (by === null) continue;
    const a = { x: ax, y: top + ZIP.ropeHigh, z: az };
    const b = { x: bx, y: by + ZIP.ropeLow, z: bz };
    if (!ropeClear(world, a, b)) continue;
    addZipline(world, a, b, top, by, 'tower');
    break;
  }
  for (const [dx, dz] of [[-8, -6], [-8, 8], [8, 10], [-12, 0]]) {
    if (world.pads.length >= 2) break;
    const x = t.x + dx, z = t.z + dz;
    const y = openGround(world, x, z, PAD.radius + 0.6, 14);
    if (y === null) continue;
    world.pads.push({ id: world.pads.length, x, z, y });
  }
}

// ---------- Bewegung (stepPlayer) ----------

// Punkt des Seils bei t (0 = oben, 1 = unten)
export function zipPoint(z, t, out = {}) {
  out.x = z.ax + (z.bx - z.ax) * t;
  out.y = z.ay + (z.by - z.ay) * t;
  out.z = z.az + (z.bz - z.az) * t;
  return out;
}

// Erreichbare Seilrutsche: Hand (Figur + ZIP.hang) nah genug am Seil. Liefert { zip, t } oder null.
export function zipInReach(world, s) {
  const list = world.ziplines;
  if (!list || !list.length) return null;
  const hx = s.x, hy = s.y + ZIP.hang - 0.1, hz = s.z;
  let best = null;
  let bestD = ZIP.grab;
  for (const z of list) {
    const dx = z.bx - z.ax, dy = z.by - z.ay, dz = z.bz - z.az;
    const L2 = z.len * z.len;
    const m = ZIP.margin / z.len;
    let t = ((hx - z.ax) * dx + (hy - z.ay) * dy + (hz - z.az) * dz) / L2;
    t = Math.max(m, Math.min(1 - m, t));
    const d = Math.hypot(z.ax + dx * t - hx, z.ay + dy * t - hy, z.az + dz * t - hz);
    if (d < bestD) {
      bestD = d;
      best = { zip: z, t };
    }
  }
  return best;
}

// Am Seil festhalten: Richtung nach Blick (seitlich oder am Ende: bergab bzw. vom Ende weg)
export function grabZip(world, s, yaw) {
  const hit = zipInReach(world, s);
  if (!hit) return false;
  const z = hit.zip;
  const hx = z.bx - z.ax, hz = z.bz - z.az;
  const hl = Math.hypot(hx, hz) || 1;
  const dot = (-Math.sin(yaw) * hx - Math.cos(yaw) * hz) / hl;
  let dir = Math.abs(dot) > 0.2 ? Math.sign(dot) : 1; // seitlich: bergab (Seil fällt von a nach b)
  const m = ZIP.margin / z.len;
  if (dir > 0 && hit.t >= 1 - m - 1e-6) dir = -1;
  if (dir < 0 && hit.t <= m + 1e-6) dir = 1;
  s.zip = z.id + 1;
  s.zipT = hit.t;
  s.zipDir = dir;
  return true;
}

const P = {};
// Ein Schritt am Seil. Liefert true, solange man noch hängt.
export function stepZip(world, s, keys, jumpEdge, dt) {
  const z = world.ziplines?.[s.zip - 1];
  if (!z) {
    s.zip = 0;
    return false;
  }
  const m = ZIP.margin / z.len;
  s.zipT += (s.zipDir * ZIP.speed * dt) / z.len;
  const end = s.zipT <= m || s.zipT >= 1 - m;
  s.zipT = Math.max(m, Math.min(1 - m, s.zipT));
  zipPoint(z, s.zipT, P);
  s.x = P.x;
  s.y = P.y - ZIP.hang;
  s.z = P.z;
  const k = (s.zipDir * ZIP.speed) / z.len;
  s.vx = (z.bx - z.ax) * k;
  s.vy = (z.by - z.ay) * k;
  s.vz = (z.bz - z.az) * k;
  s.onGround = false;
  s.gliding = false;
  s.climbing = false;
  s.crouching = false;
  s.sliding = false;
  s.fallTop = null;
  s.airJumps = 0;
  s.padSafe = false;
  s.moving = true;
  s.sprinting = false;
  if (end || jumpEdge || (keys & KEY.CROUCH)) {
    // Loslassen: am Ende mit halbem Tempo weiter, beim Absprung ein kleiner Satz nach oben
    s.zip = 0;
    s.zipCd = ZIP.cooldown;
    const keep = jumpEdge ? 0.8 : ZIP.exit;
    s.vx *= keep;
    s.vz *= keep;
    s.vy = jumpEdge ? ZIP.jump : Math.min(0, s.vy);
    return false;
  }
  return true;
}

// Sprungpad unter der Figur (steht darauf)
export function padUnder(world, s) {
  const list = world.pads;
  if (!list || !list.length) return null;
  for (const p of list) {
    if (Math.abs(s.y - p.y) > 0.6) continue;
    const dx = s.x - p.x, dz = s.z - p.z;
    if (dx * dx + dz * dz <= PAD.radius * PAD.radius) return p;
  }
  return null;
}

// Nächster Funkturm in Reichweite (ungenutzt), sonst null
export function beaconInReach(world, s, usedSet) {
  for (const b of world.beacons || []) {
    if (usedSet?.has(b.id)) continue;
    if (Math.hypot(s.x - b.x, s.z - b.z) <= BEACON.range && Math.abs(s.y - b.y) <= 2.5) return b;
  }
  return null;
}
