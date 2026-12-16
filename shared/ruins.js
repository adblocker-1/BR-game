// Verwüstetes Tokio: eingestürzte Hochhäuser mit Schuttbergen, Hochhäuser, die schief auf dem
// Nachbarn lehnen, aufgerissener Boden (Risse und Krater in Straßen und auf Plätzen) und Brände.
// Alles folgt dem Seed über einen eigenen Zufallsgenerator (der Grundriss der Stadt bleibt gleich)
// und wird von Server und Client identisch erzeugt. Kollision nur mit achsparallelen Boxen:
// schiefe Hochhäuser bestehen aus übereinanderliegenden Scheiben, Schuttberge aus Stufen.
import { mulberry32, randRange, randInt, pick } from './rng.js';

export const RUIN = {
  collapse: 0.55, // Anteil der hohen Gebäude, die eingestürzt sind
  collapseMinH: 15,
  lean: 0.7, // Chance je hohem Gebäude (die höchsten zuerst), schief zu lehnen, wenn ein Nachbar passt
  leanMax: 13, // höchstens so viele schiefe Hochhäuser
  leanMinH: 20,
  leanMaxAngle: 0.5, // rad (≈ 29°)
  leanMinAngle: 0.17,
  slice: 3, // Höhe der Kollisionsscheiben eines schiefen Hochhauses
  burnt: 0.85, // Anteil der stehenden Gebäude mit Brandspuren
  windowFires: 0.2, // Anteil der ausgebrannten Häuser, in deren Erdgeschoss es noch brennt
  fissures: 90,
  craters: 14,
  gasFires: 0.3, // Anteil der Risse mit Gasbrand
  rubbleFires: 0.4, // Anteil der Schuttberge, in denen es brennt
  carFires: 0.14, // Anteil der Autowracks, die brennen
  flipped: 0.18, // Anteil der Autowracks, die auf dem Dach liegen
  houseRuins: 0.45, // Anteil der Altstadthäuser, die abgebrannt sind
  houseFires: 0.22,
  debris: 90, // Schutthaufen auf Straßen und Gehwegen
  debrisFires: 0.12,
  sections: 0.6, // Anteil der hohen Einstürze mit abgebrochenem Turmstück quer über der Straße
  buses: 14, // ausgebrannte Busse auf den Alleen
  helis: 4, // abgestürzte Hubschrauber auf Dächern
  upperFires: 0.25, // Anteil der ausgebrannten Häuser mit Flammen in oberen Stockwerken
  sheared: 0.6, // Anteil der übrigen hohen Häuser, denen die obersten Stockwerke abgerissen sind
  shearedMinH: 18,
  roofFires: 0.3, // Anteil der abgerissenen Dächer, auf denen es brennt
};

// Feuer: Schaden je Sekunde, wenn man drinsteht (Server: Room.tickFires)
export const FIRE = { dps: 12, height: 2.6 };

const CELL = 16;
const key = (cx, cz) => cx * 4096 + cz;

export function initRuins(world) {
  world.cracks = [];
  world.crackGrid = new Map();
  world.fires = [];
  world.ruinRand = mulberry32((world.seed ^ 0xd15a57e2) >>> 0);
}

function addCrack(world, ax, az, bx, bz, w, d) {
  const s = { ax, az, bx, bz, w, d };
  world.cracks.push(s);
  const x0 = Math.floor((Math.min(ax, bx) - w + 2048) / CELL), x1 = Math.floor((Math.max(ax, bx) + w + 2048) / CELL);
  const z0 = Math.floor((Math.min(az, bz) - w + 2048) / CELL), z1 = Math.floor((Math.max(az, bz) + w + 2048) / CELL);
  for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
    const k = key(cx, cz);
    let list = world.crackGrid.get(k);
    if (!list) world.crackGrid.set(k, (list = []));
    list.push(s);
  }
  return s;
}

// Tiefe des aufgerissenen Bodens an (x, z) (≤ 0). Profil (1 - s²)^1.5: weicher Rand, steilste Stelle
// depth·1,5/w (bleibt durch d ≤ 0,8·w unter TERRAIN_SLOPE_LIMIT).
export function crackHeight(world, x, z) {
  const list = world.crackGrid?.get(key(Math.floor((x + 2048) / CELL), Math.floor((z + 2048) / CELL)));
  if (!list) return 0;
  let v = 0;
  for (const s of list) {
    const ex = s.bx - s.ax, ez = s.bz - s.az;
    const l2 = ex * ex + ez * ez;
    let t = l2 > 0 ? ((x - s.ax) * ex + (z - s.az) * ez) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = x - (s.ax + ex * t), dz = z - (s.az + ez * t);
    const q = (dx * dx + dz * dz) / (s.w * s.w);
    if (q >= 1) continue;
    const h = -s.d * (1 - q) * Math.sqrt(1 - q);
    if (h < v) v = h;
  }
  return v;
}

// ---------- Risse und Krater (vor allem anderen geplant, damit Autos und Bäume ausweichen) ----------

export function planFissures(placer, ctx) {
  const { world, occupy } = placer;
  const rr = world.ruinRand;
  const { lines, streetWidth, sidewalk, riverZ, riverClear, rail, park } = ctx;
  const H = world.half;
  const inStreet = (x, z) => {
    if (Math.abs(x) > H - 14 || Math.abs(z) > H - 14) return false;
    if (Math.abs(z - riverZ(x)) < riverClear) return false;
    if (Math.abs(x - rail.x) < rail.half + 4) return false;
    if (x > park.x0 - 4 && x < park.x1 + 4 && z > park.z0 - 4 && z < park.z1 + 4) return false;
    if (Math.abs(x) < 16 && Math.abs(z) < 16) return false; // große Kreuzung bleibt heil
    return lines.some((l) => Math.abs(x - l) < streetWidth(l) / 2 + sidewalk - 0.8 || Math.abs(z - l) < streetWidth(l) / 2 + sidewalk - 0.8);
  };
  world._ruinCtx = ctx;
  const fissures = [];
  for (let i = 0, tries = 0; i < RUIN.fissures && tries < 600; tries++) {
    const line = pick(rr, lines);
    const axis = rr() < 0.5 ? 0 : 1;
    const t = randRange(rr, -H + 24, H - 24);
    const off = randRange(rr, -0.3, 0.3) * streetWidth(line);
    let x = axis === 0 ? line + off : t;
    let z = axis === 0 ? t : line + off;
    if (!inStreet(x, z)) continue;
    // meist quer über die Fahrbahn, manchmal längs
    let ang = (axis === 0 ? 0 : Math.PI / 2) + (rr() < 0.3 ? Math.PI / 2 : 0) + randRange(rr, -0.7, 0.7);
    const w = randRange(rr, 1.5, 2.6);
    const d = Math.min(0.75 * w, randRange(rr, 1.0, 1.7));
    const segs = randInt(rr, 3, 6);
    const pts = [[x, z]];
    for (let k = 0; k < segs; k++) {
      ang += randRange(rr, -0.6, 0.6);
      const len = randRange(rr, 3.5, 6.5);
      const nx = x + Math.cos(ang) * len, nz = z + Math.sin(ang) * len;
      if (!inStreet(nx, nz)) break;
      pts.push([nx, nz]);
      x = nx; z = nz;
    }
    if (pts.length < 3) continue;
    for (let k = 0; k < pts.length - 1; k++) {
      // Enden schmaler und flacher, damit der Riss ausläuft
      const edge = k === 0 || k === pts.length - 2 ? 0.7 : 1;
      addCrack(world, pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1], w * edge, d * edge);
    }
    for (const [px, pz] of pts) occupy(px, pz, w + 0.8);
    fissures.push({ pts, w, d });
    i++;
  }
  // Krater auf Kreuzungen (nicht auf der großen Kreuzung)
  const craters = [];
  for (let i = 0, tries = 0; i < RUIN.craters && tries < 200; tries++) {
    const x = pick(rr, lines) + randRange(rr, -5, 5), z = pick(rr, lines) + randRange(rr, -5, 5);
    const r = randRange(rr, 6.5, 9.5);
    if (!inStreet(x, z) || Math.hypot(x, z) < 40) continue;
    if (Math.abs(z - riverZ(x)) < riverClear + r) continue;
    if (craters.some((c) => Math.hypot(c.x - x, c.z - z) < 120)) continue;
    addCrack(world, x, z, x, z, r, Math.min(2.3, 0.3 * r));
    occupy(x, z, r + 1);
    craters.push({ x, z, r });
    i++;
  }
  world.decor.push({ type: 'cracks', fissures, craters });
  world.ruins = { fissures, craters, collapsed: [], leaning: [] };
  // Gasbrände in einigen Rissen
  for (const f of fissures) {
    if (rr() > RUIN.gasFires) continue;
    const [px, pz] = f.pts[Math.floor(f.pts.length / 2)];
    world.fires.push({ x: px, z: pz, y: crackHeight(world, px, pz), r: 2.0, kind: 'gas' });
  }
}

// ---------- Hochhäuser: schief oder eingestürzt ----------

// Jedes Hochhaus wird in placeBlock gemerkt (Kollider, Dekoration, Getränkeautomat davor)
export function noteTower(world, collider, decor) {
  const rec = { c: collider, d: decor, vend: null, vendDecor: null };
  (world._towers ||= []).push(rec);
  return rec;
}

const removeFrom = (list, item) => {
  const i = list.indexOf(item);
  if (i >= 0) list.splice(i, 1);
};

// Erst lehnen sich einige Hochhäuser über die Straße an ein Gegenüber, dann stürzen von den übrigen hohen
// Häusern einige ein (Stumpf, stehengebliebene Ecke, Schuttberg).
export function ruinTowers(placer) {
  const { world } = placer;
  const towers = world._towers || [];
  delete world._towers;
  const used = leanTowers(placer, towers);
  const rr = world.ruinRand;
  for (const T of towers) {
    if (used.has(T) || T.d.h < RUIN.collapseMinH || rr() > RUIN.collapse) continue;
    removeFrom(world.colliders, T.c);
    removeFrom(world.decor, T.d);
    if (T.vend) { removeFrom(world.colliders, T.vend); removeFrom(world.decor, T.vendDecor); }
    collapse(placer, T.d);
    T.gone = true;
  }
  // Den übrigen hohen Häusern fehlen oft die oberen Stockwerke: zackige Abbruchkante mit Stützenresten
  for (const T of towers) {
    if (T.gone || used.has(T) || T.d.h < RUIN.shearedMinH || rr() > RUIN.sheared) continue;
    shear(world, T);
  }
}

function shear(world, T) {
  const rr = world.ruinRand;
  const { c, d } = T;
  const floors = Math.max(4, Math.round((d.h * randRange(rr, 0.5, 0.78)) / 3.5));
  const h = floors * 3.5 + 1.35;
  if (h >= d.h - 3) return;
  c.h = d.h = h;
  const top = d.y0 + h;
  // Stützen- und Wandreste an den Ecken und Kanten (mit Kollision), dazwischen Trümmer
  const stubs = [];
  const n = randInt(rr, 3, 5);
  for (let i = 0; i < n; i++) {
    const edge = randInt(rr, 0, 3);
    const along = randRange(rr, -0.85, 0.85);
    const sx = edge < 2 ? (edge === 0 ? 1 : -1) * (d.hx - 0.6) : along * d.hx;
    const sz = edge >= 2 ? (edge === 2 ? 1 : -1) * (d.hz - 0.6) : along * d.hz;
    const long = randRange(rr, 1.2, 3.5);
    const shx = edge < 2 ? 0.5 : long, shz = edge < 2 ? long : 0.5;
    const sh = randRange(rr, 1.2, 4.5);
    const sc = { t: 'b', x: d.x + sx, z: d.z + sz, hx: shx, hz: shz, h: sh, y0: top, type: 'ruin' };
    world.colliders.push(sc);
    stubs.push({ x: sc.x, z: sc.z, hx: shx, hz: shz, h: sh });
  }
  d.sheared = { stubs, seed: Math.floor(rr() * 1e9) };
  d.sign = d.sign && rr() < 0.5 ? d.sign : null;
  d.screen = false;
  d.roofKit = 0;
  d.burnt = true;
  if (rr() < RUIN.roofFires) world.fires.push({ x: d.x + randRange(rr, -0.4, 0.4) * d.hx, z: d.z + randRange(rr, -0.4, 0.4) * d.hz, y: top, r: 2.6, kind: 'roof' });
}

function collapse(placer, b) {
  const { world, addBox, occupy } = placer;
  const rr = world.ruinRand;
  const { x: cx, z: cz, hx, hz } = b;
  const origH = b.h;
  // Stumpf: ein bis drei Geschosse
  const stump = Math.round(randRange(rr, 4.5, 11.5) / 3.5) * 3.5 + 1;
  const c = addBox(cx, cz, hx, hz, stump, null);
  c.type = 'ruin';
  const top = c.y0 + c.h;
  // Fallrichtung: der Schutt liegt vor allem auf dieser Seite (nicht unter die Hochbahn)
  let fall = randInt(rr, 0, 3);
  const rail = world._ruinCtx?.rail;
  if (rail && fall < 2 && Math.abs(cx + (fall === 0 ? 1 : -1) * (hx + 6) - rail.x) < rail.half + 8) fall = 1 - fall;
  const fdx = [1, -1, 0, 0][fall], fdz = [0, 0, 1, -1][fall];
  const tiers = [];
  const tier = (x, z, thx, thz, h) => {
    const t = addBox(x, z, thx, thz, h, null);
    t.type = 'rubble';
    occupy(x, z, Math.max(thx, thz));
    tiers.push({ x, z, hx: thx, hz: thz, h: t.h, y0: t.y0 });
    return t;
  };
  let mainTier = 0;
  for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const main = sx === fdx && sz === fdz;
    const along = sx !== 0 ? hz : hx;
    if (main) {
      // großer Schuttberg auf der Fallseite: drei Stufen, zum Gebäude hin höher
      const depth = randRange(rr, 6.5, 8);
      mainTier = tiers.length;
      const h1 = randRange(rr, 1.6, 2.2);
      const bx = cx + sx * (hx + depth / 2), bz = cz + sz * (hz + depth / 2);
      tier(bx, bz, sx ? depth / 2 : along + 1, sz ? depth / 2 : along + 1, h1);
      const d2 = depth * 0.6, h2 = h1 + randRange(rr, 1.3, 1.9);
      tier(cx + sx * (hx + d2 / 2), cz + sz * (hz + d2 / 2), sx ? d2 / 2 : along * 0.8, sz ? d2 / 2 : along * 0.8, h2);
      const d3 = depth * 0.3, h3 = Math.min(top - c.y0 - 0.4, h2 + randRange(rr, 1.2, 1.8));
      tier(cx + sx * (hx + d3 / 2), cz + sz * (hz + d3 / 2), sx ? d3 / 2 : along * 0.5, sz ? d3 / 2 : along * 0.5, h3);
    } else {
      const depth = randRange(rr, 1.8, 3.0);
      const ext = depth * 0.6;
      tier(cx + sx * (hx + depth / 2), cz + sz * (hz + depth / 2), sx ? depth / 2 : along + ext, sz ? depth / 2 : along + ext, randRange(rr, 0.9, 1.5));
    }
  }
  // Stehengebliebene Ecke (L aus zwei Wandstücken), von weitem gut zu sehen
  let spire = null;
  if (origH >= 28 && rr() < 0.65) {
    const ex = rr() < 0.5 ? -1 : 1, ez = rr() < 0.5 ? -1 : 1;
    // nicht die Ecke auf der Fallseite
    const kx = fdx === ex ? -ex : ex, kz = fdz === ez ? -ez : ez;
    const lx = Math.min(hx * 2 - 1, randRange(rr, 6, 10)), lz = Math.min(hz * 2 - 1, randRange(rr, 6, 10));
    const full = Math.round(origH * randRange(rr, 0.5, 0.8) / 3.5) * 3.5 + c.y0;
    const t = 0.5;
    // Wand für Wand in Fensterachsen, zur offenen Seite hin abgebrochen (jede Achse eigene Kollisionsbox)
    const bays = [];
    for (const dir of ['x', 'z']) {
      const len = dir === 'x' ? lx : lz;
      const n = Math.max(1, Math.round(len / 3));
      const bw = len / n;
      let h = full;
      for (let i = 0; i < n; i++) {
        if (i > 0) h -= randRange(rr, 0.2, 2.4) * 3.5;
        if (h - top < 2) break;
        const o = (i + 0.5) * bw;
        const bx = dir === 'x' ? cx + kx * (hx - o) : cx + kx * (hx - t);
        const bz = dir === 'x' ? cz + kz * (hz - t) : cz + kz * (hz - o);
        const box = { t: 'b', x: bx, z: bz, hx: dir === 'x' ? bw / 2 : t, hz: dir === 'x' ? t : bw / 2, h: h - top, y0: top, type: 'ruin' };
        world.colliders.push(box);
        bays.push({ x: bx, z: bz, hx: box.hx, hz: box.hz, top: h });
      }
    }
    if (bays.length) spire = { kx, kz, bays, top: full };
  }
  // Abgebrochene Außenwände rund um den Stumpf (in Doppelachsen, unterschiedlich hoch, mit Kollision)
  const walls = [];
  for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const len = sx ? hz * 2 : hx * 2;
    const n = Math.max(1, Math.round(len / 6));
    const bw = len / n;
    let prev = 0;
    for (let i = 0; i < n; i++) {
      const e = rr() < 0.35 ? 0 : Math.min(5.5, prev * 0.4 + randRange(rr, 0.3, 4.5));
      prev = e;
      if (e < 1) continue;
      const o = -len / 2 + bw * (i + 0.5);
      const box = { t: 'b', x: sx ? cx + sx * (hx - 0.3) : cx + o, z: sz ? cz + sz * (hz - 0.3) : cz + o, hx: sx ? 0.3 : bw / 2, hz: sx ? bw / 2 : 0.3, h: e, y0: top, type: 'ruin' };
      world.colliders.push(box);
      walls.push({ x: box.x, z: box.z, hx: box.hx, hz: box.hz, top: top + e });
    }
  }
  // Abgebrochenes Turmstück: liegt quer über Schutt und Straße (zum Gebäude hin auf dem Schutt aufliegend)
  let section = null;
  const ctx = world._ruinCtx;
  if (origH >= 28 && rr() < RUIN.sections && ctx) {
    const along = fdx ? hz : hx;
    const Ls = Math.min(22, Math.max(12, origH * 0.45));
    const ws = Math.min(along * 1.6, 12);
    const T = randRange(rr, 5.5, 7.5);
    const hNear = tiers[mainTier].h + 0.6;
    const shift = randRange(rr, -0.25, 0.25) * along;
    const nx = cx + fdx * (hx + 0.5) + (fdz ? shift : 0), nz = cz + fdz * (hz + 0.5) + (fdx ? shift : 0);
    const fx = nx + fdx * Ls, fz = nz + fdz * Ls;
    const okRail = !fdx || Math.min(Math.abs(nx - ctx.rail.x), Math.abs(fx - ctx.rail.x), Math.abs((nx + fx) / 2 - ctx.rail.x)) > ctx.rail.half + ws / 2 + 3;
    const okRiver = [0, 0.5, 1].every((t) => Math.abs(nz + (fz - nz) * t - ctx.riverZ(nx + (fx - nx) * t)) > ctx.riverClear - 4 + ws / 2);
    const okSpots = Math.hypot(fx, fz) > 26 && Math.hypot(fx - world.city.tower.x, fz - world.city.tower.z) > 24
      && !world.districts.some((ds) => Math.hypot(ds.x - fx, ds.z - fz) < 30)
      && Math.abs(fx) < world.half - 8 && Math.abs(fz) < world.half - 8;
    if (okRail && okRiver && okSpots) {
      const n = 4;
      for (let i = 0; i < n; i++) {
        const t0 = i / n, t1 = (i + 1) / n;
        const bottom = hNear * (1 - (t0 + t1) / 2);
        const sx = nx + fdx * Ls * (t0 + t1) / 2, sz = nz + fdz * Ls * (t0 + t1) / 2;
        const seg = { t: 'b', x: sx, z: sz, hx: fdx ? Ls / n / 2 : ws / 2, hz: fdz ? Ls / n / 2 : ws / 2, h: bottom + T + 0.35, y0: c.y0, type: 'ruin' };
        world.colliders.push(seg);
        occupy(sx, sz, Math.max(seg.hx, seg.hz));
      }
      section = { nx, nz, Ls, ws, T, hNear, y0: c.y0 + 0.35 };
      if (rr() < 0.5) world.fires.push({ x: (nx + fx) / 2, z: (nz + fz) / 2, y: c.y0 + 0.35 + hNear / 2 + T, r: 2.4, kind: 'section' });
    }
  }
  const d = {
    type: 'ruin', x: cx, z: cz, hx, hz, h: c.h, y0: c.y0, origH, style: b.style, color: b.color,
    fall, tiers, mainTier, spire, walls, section, seed: Math.floor(rr() * 1e9),
  };
  world.decor.push(d);
  world.ruins.collapsed.push(d);
  // Beute vor den Schuttberg legen
  const out = 9.5;
  world.lootSpots.push({ x: cx + fdx * (hx + out), z: cz + fdz * (hz + out), kind: 'crate' });
  // Brand im Schutt (auf der Fallseite, auf der untersten Stufe)
  if (rr() < RUIN.rubbleFires) {
    const t0 = tiers[mainTier];
    const along = randRange(rr, -0.6, 0.6);
    const fx = t0.x + fdx * t0.hx * 0.45 + (fdx ? 0 : along * t0.hx);
    const fz = t0.z + fdz * t0.hz * 0.45 + (fdz ? 0 : along * t0.hz);
    world.fires.push({ x: fx, z: fz, y: t0.y0 + t0.h, r: 2.2, kind: 'rubble' });
  }
}

// Schnitt eines konvexen Polygons (u, y) mit der Waagerechten y: [uMin, uMax] oder null
function sliceAt(poly, y) {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [ua, ya] = poly[i], [ub, yb] = poly[(i + 1) % poly.length];
    if ((ya - y) * (yb - y) > 0 || ya === yb) continue;
    const u = ua + ((y - ya) / (yb - ya)) * (ub - ua);
    if (u < lo) lo = u;
    if (u > hi) hi = u;
  }
  return lo <= hi ? [lo, hi] : null;
}

function leanTowers(placer, towers) {
  const { world } = placer;
  const rr = world.ruinRand;
  const used = new Set();
  // die höchsten zuerst: sie lehnen sich über die Straße an ein Gegenüber
  const order = towers.filter((t) => t.d.h >= RUIN.leanMinH).sort((p, q) => q.d.h - p.d.h);
  let count = 0;
  for (const A of order) {
    if (count >= RUIN.leanMax) break;
    if (used.has(A) || rr() > RUIN.lean) continue;
    let best = null;
    for (const B of towers) {
      if (B === A || used.has(B)) continue;
      const a = A.c, b = B.c;
      const yB = b.y0 + b.h;
      if (yB < 8) continue;
      for (const axis of ['x', 'z']) {
        const o = axis === 'x' ? 'z' : 'x';
        const ha = axis === 'x' ? 'hx' : 'hz', ho = axis === 'x' ? 'hz' : 'hx';
        const overlap = Math.min(a[o] + a[ho], b[o] + b[ho]) - Math.max(a[o] - a[ho], b[o] - b[ho]);
        if (overlap < a[ho] * 2 * 0.55) continue;
        const s = Math.sign(b[axis] - a[axis]);
        const gap = s * (b[axis] - a[axis]) - a[ha] - b[ha];
        if (gap < 3 || gap > 26) continue;
        const W = a[ha] * 2;
        const L = a.h;
        const hB = yB - a.y0;
        // Winkel per Halbierung (beide Funktionen steigen mit dem Winkel):
        // a) niedriger Nachbar: die Vorderkante liegt auf seiner Dachkante auf
        // b) hoher Nachbar: die obere Vorderecke lehnt an seiner Fassade
        const roof = (ang) => W * Math.cos(ang) + (hB + W * Math.sin(ang)) * Math.tan(ang) - (W + gap);
        const wall = (ang) => W * Math.cos(ang) + L * Math.sin(ang) - (W + gap);
        const solve = (f) => {
          let lo = 0, hi = RUIN.leanMaxAngle;
          if (f(hi) < 0) return null;
          for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (f(m) < 0) lo = m; else hi = m; }
          return hi;
        };
        let ang = solve(roof);
        // Auf dem Dach: die Vorderkante muss über die Dachkante hinausreichen
        if (ang !== null && (hB + W * Math.sin(ang)) / Math.cos(ang) > L - 3) ang = null;
        if (ang === null) {
          ang = solve(wall);
          // An der Fassade: die Ecke muss unterhalb seines Dachs anliegen
          if (ang !== null && L * Math.cos(ang) - W * Math.sin(ang) > hB - 1.5) ang = null;
        }
        if (ang === null || ang < RUIN.leanMinAngle) continue;
        // über eine Straße (breite Lücke) bevorzugt, dann der steilere Winkel
        const score = (gap > 9 ? 1 : 0) + ang;
        if (!best || score > best.score) best = { B, axis, s, ang, W, score };
      }
    }
    if (!best) continue;
    used.add(A);
    used.add(best.B);
    applyLean(world, A, best);
    count++;
  }
  return used;
}

function applyLean(world, A, { B, axis, s, ang, W }) {
  const c = A.c, d = A.d;
  const ha = axis === 'x' ? 'hx' : 'hz';
  const L = c.h; // Länge entlang der Gebäudeachse
  // Drehpunkt: hintere Unterkante (die Vorderkante sackt in den Boden)
  const pivot = c[axis] - s * c[ha];
  const cos = Math.cos(ang), sin = Math.sin(ang);
  // Polygon in (u, y) relativ zum Drehpunkt, u in Kipprichtung
  const poly = [[0, 0], [W * cos, -W * sin], [W * cos + L * sin, -W * sin + L * cos], [L * sin, L * cos]];
  // Kollider ersetzen: waagerechte Scheiben
  removeFrom(world.colliders, c);
  const top = L * cos;
  for (let ya = 0; ya < top - 0.3; ya += RUIN.slice) {
    const yb = Math.min(top, ya + RUIN.slice);
    const span = sliceAt(poly, Math.min((ya + yb) / 2, top - 0.05));
    if (!span) continue;
    const u0 = pivot + s * span[0], u1 = pivot + s * span[1];
    const box = { t: 'b', x: c.x, z: c.z, hx: c.hx, hz: c.hz, h: yb - ya, y0: c.y0 + ya, type: 'lean' };
    box[axis] = (u0 + u1) / 2;
    box[ha] = Math.abs(u1 - u0) / 2;
    world.colliders.push(box);
  }
  d.lean = { axis, s, ang, pivot, py: c.y0 };
  world.ruins.leaning.push({ d, onto: B.d });
  // Schutt am Fuß auf der abgesackten Seite
  const rr = world.ruinRand;
  const fx = axis === 'x' ? c.x + s * (c.hx + 1.4) : c.x;
  const fz = axis === 'z' ? c.z + s * (c.hz + 1.4) : c.z;
  const along = axis === 'x' ? c.hz : c.hx;
  const t = { t: 'b', x: fx, z: fz, hx: axis === 'x' ? 1.4 : along, hz: axis === 'z' ? 1.4 : along, h: randRange(rr, 1.0, 1.5), y0: c.y0, type: 'rubble' };
  world.colliders.push(t);
  d.leanRubble = { x: t.x, z: t.z, hx: t.hx, hz: t.hz, h: t.h, y0: t.y0 };
}

// ---------- Brandspuren, Wracks, Feuer ----------

// Abgebranntes Altstadthaus: nur noch Mauerstümpfe und verkohlte Balken (in placeOldTown aufgerufen)
export function maybeBurnHouse(world, collider, decor) {
  const rr = world.ruinRand;
  if (!rr || rr() > RUIN.houseRuins) return;
  const h = randRange(rr, 1.6, 2.8);
  collider.h = h + 0.35;
  decor.type = 'houseRuin';
  decor.origH = decor.h;
  decor.h = collider.h;
  decor.seed = Math.floor(rr() * 1e9);
  if (rr() < RUIN.houseFires) world.fires.push({ x: decor.x, z: decor.z, y: collider.y0 + collider.h, r: Math.min(2.2, Math.min(decor.hx, decor.hz) - 0.4), kind: 'house' });
}

export function finishRuins(placer) {
  const { world, isFree, occupy } = placer;
  const rr = world.ruinRand;
  const ctx = world._ruinCtx;
  if (!ctx) return;
  for (const d of world.decor) {
    if (d.type === 'building' && !d.lean && rr() < RUIN.burnt) d.burnt = true;
    if (d.type === 'car') {
      // Alle Autos sind Wracks: ausgebrannt, manche auf dem Dach, einige brennen noch
      d.wreck = true;
      d.flip = rr() < RUIN.flipped;
      d.turn = randRange(rr, -0.12, 0.12);
      if (rr() < RUIN.carFires) world.fires.push({ x: d.x, z: d.z, y: d.y0 + 0.35, r: 2.3, kind: 'car' });
    }
  }
  // Schutthaufen auf Straßen und Gehwegen (heruntergefallene Fassadenteile)
  {
    const H = world.half;
    for (let i = 0, tries = 0; i < RUIN.debris && tries < 1500; tries++) {
      const line = pick(rr, ctx.lines);
      const axis = rr() < 0.5 ? 0 : 1;
      const t = randRange(rr, -H + 20, H - 20);
      const off = randRange(rr, -0.5, 0.5) * (ctx.streetWidth(line) + ctx.sidewalk * 2);
      const x = axis === 0 ? line + off : t, z = axis === 0 ? t : line + off;
      const hx = randRange(rr, 1.0, 2.2), hz = randRange(rr, 1.0, 2.2);
      if (Math.abs(z - ctx.riverZ(x)) < ctx.riverClear + 2) continue;
      if (Math.abs(x - ctx.rail.x) < ctx.rail.half + 3) continue;
      if (Math.hypot(x, z) < 18) continue;
      if (x > ctx.park.x0 - 4 && x < ctx.park.x1 + 4 && z > ctx.park.z0 - 4 && z < ctx.park.z1 + 4) continue;
      if (!isFree(x, z, Math.max(hx, hz) + 1)) continue;
      occupy(x, z, Math.max(hx, hz) + 1);
      const h = randRange(rr, 0.7, 1.3);
      const y0 = world.heightAt(x, z) - 0.35;
      world.colliders.push({ t: 'b', x, z, hx, hz, h: h + 0.35, y0, type: 'rubble' });
      world.decor.push({ type: 'debris', x, z, hx, hz, h: h + 0.35, y0, seed: Math.floor(rr() * 1e9) });
      if (rr() < RUIN.debrisFires) world.fires.push({ x, z, y: y0 + h + 0.35, r: Math.min(1.8, Math.max(hx, hz)), kind: 'debris' });
      i++;
    }
  }
  // Ausgebrannte Busse längs auf den Alleen, manche quer gestellt
  {
    const H = world.half;
    const avenues = ctx.lines.filter((l) => ctx.streetWidth(l) > 15);
    for (let i = 0, tries = 0; i < RUIN.buses && tries < 600; tries++) {
      const line = pick(rr, avenues);
      const axis = rr() < 0.5 ? 0 : 1;
      const t = randRange(rr, -H + 30, H - 30);
      const off = randRange(rr, -0.3, 0.3) * ctx.streetWidth(line);
      const x = axis === 0 ? line + off : t, z = axis === 0 ? t : line + off;
      const across = rr() < 0.25; // quer über die Fahrbahn gerutscht
      const alongX = (axis === 1) !== across;
      const hx = alongX ? 5.6 : 1.35, hz = alongX ? 1.35 : 5.6;
      if (Math.abs(z - ctx.riverZ(x)) < ctx.riverClear + 6 || Math.abs(x - ctx.rail.x) < ctx.rail.half + 8 || Math.hypot(x, z) < 20) continue;
      if (!isFree(x, z, 6.2)) continue;
      occupy(x, z, 6.2);
      const y0 = world.heightAt(x, z) - 0.35;
      const side = rr() < 0.3; // auf die Seite gekippt (niedriger, breiter wirkt er nicht)
      const h = side ? 2.75 : 3.3;
      world.colliders.push({ t: 'b', x, z, hx, hz, h: h + 0.35, y0, type: 'bus' });
      world.decor.push({ type: 'bus', x, z, hx, hz, h: h + 0.35, y0, alongX, side, color: pick(rr, ['#d9a62e', '#3f8f5a', '#c8442f', '#e8e2d2']), seed: Math.floor(rr() * 1e9) });
      if (rr() < 0.35) world.fires.push({ x, z, y: y0 + h + 0.35, r: 2.6, kind: 'bus' });
      i++;
    }
  }
  // Abgestürzte Hubschrauber auf Dächern (mittelhohe Häuser, mit Feuer)
  {
    const roofs = world.decor.filter((d) => d.type === 'building' && !d.lean && d.h < 30 && d.hx > 6 && d.hz > 6);
    for (let i = 0; i < RUIN.helis && roofs.length; i++) {
      const d = roofs.splice(Math.floor(rr() * roofs.length), 1)[0];
      const top = d.y0 + d.h;
      const hx = Math.min(d.hx - 1, 4.5), hz = 1.4;
      const c = { t: 'b', x: d.x, z: d.z, hx, hz, h: 2.4, y0: top, type: 'heli' };
      world.colliders.push(c);
      world.decor.push({ type: 'heli', x: d.x, z: d.z, y0: top, h: 2.4, hx, hz, yaw: rr() * 0.4 - 0.2, roll: randRange(rr, 0.25, 0.5) * (rr() < 0.5 ? -1 : 1), seed: Math.floor(rr() * 1e9) });
      world.fires.push({ x: d.x + hx * 0.6, z: d.z, y: top, r: 2.4, kind: 'heli' });
      d.burnt = true;
    }
  }
  // Brennende Erdgeschosse (nur Darstellung: Flammen aus den Ladenfenstern, die Wand trennt)
  world.windowFires = [];
  for (const d of world.decor) {
    if (d.type !== 'building' || !d.burnt || d.lean || rr() > RUIN.windowFires) continue;
    const side = randInt(rr, 0, 3);
    const u = randRange(rr, -0.6, 0.6);
    const x = side < 2 ? d.x + (side === 0 ? 1 : -1) * (d.hx + 0.1) : d.x + u * d.hx;
    const z = side < 2 ? d.z + u * d.hz : d.z + (side === 2 ? 1 : -1) * (d.hz + 0.1);
    world.windowFires.push({ x, z, y: d.y0 + 0.35 + 1.4, side });
  }
  // Flammen aus Fenstern in oberen Stockwerken (nur Darstellung, von weitem sichtbar)
  for (const d of world.decor) {
    if (d.type !== 'building' || !d.burnt || d.lean || d.h < 12 || rr() > RUIN.upperFires) continue;
    const n = randInt(rr, 1, 3);
    for (let k = 0; k < n; k++) {
      const side = randInt(rr, 0, 3);
      const u = randRange(rr, -0.7, 0.7);
      const floor = randInt(rr, 2, Math.max(2, Math.floor((d.h - 2) / 3.5) - 1));
      const x = side < 2 ? d.x + (side === 0 ? 1 : -1) * (d.hx + 0.1) : d.x + u * d.hx;
      const z = side < 2 ? d.z + u * d.hz : d.z + (side === 2 ? 1 : -1) * (d.hz + 0.1);
      world.windowFires.push({ x, z, y: d.y0 + 0.35 + floor * 3.5 + 0.6, side, upper: true });
    }
  }
  // Beute nicht ins Feuer legen
  world.lootSpots = world.lootSpots.filter((s) => !world.fires.some((f) => Math.hypot(s.x - f.x, s.z - f.z) < f.r + 1.2));
  buildFireGrid(world);
}

// Raster der Brandstellen (16-m-Zellen), damit die Abfrage je Spieler nur wenige Feuer prüft.
// Jedes Feuer steht in allen Zellen, die sein Kreis plus FIRE_PAD berührt.
const FIRE_PAD = 4;
function buildFireGrid(world) {
  const grid = new Map();
  for (const f of world.fires) {
    const r = f.r + FIRE_PAD;
    for (let cx = Math.floor((f.x - r) / CELL); cx <= Math.floor((f.x + r) / CELL); cx++) {
      for (let cz = Math.floor((f.z - r) / CELL); cz <= Math.floor((f.z + r) / CELL); cz++) {
        const k = cx * 4096 + cz;
        let list = grid.get(k);
        if (!list) grid.set(k, (list = []));
        list.push(f);
      }
    }
  }
  world.fireGrid = grid;
}

// Steht der Punkt im Feuer? (für Server-Schaden und KI). pad höchstens FIRE_PAD.
export function fireAt(world, x, y, z, pad = 0) {
  const list = world.fireGrid ? world.fireGrid.get(Math.floor(x / CELL) * 4096 + Math.floor(z / CELL)) : world.fires;
  if (!list) return null;
  for (const f of list) {
    const dx = x - f.x, dz = z - f.z, r = f.r + Math.min(pad, FIRE_PAD);
    if (dx * dx + dz * dz < r * r && y > f.y - 1.2 && y < f.y + FIRE.height) return f;
  }
  return null;
}
