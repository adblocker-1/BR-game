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
  }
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
  const d = {
    type: 'ruin', x: cx, z: cz, hx, hz, h: c.h, y0: c.y0, origH, style: b.style, color: b.color,
    fall, tiers, mainTier, spire, walls, seed: Math.floor(rr() * 1e9),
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
  if (ctx) {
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
  // Beute nicht ins Feuer legen
  world.lootSpots = world.lootSpots.filter((s) => !world.fires.some((f) => Math.hypot(s.x - f.x, s.z - f.z) < f.r + 1.2));
}

// Steht der Punkt im Feuer? (für Server-Schaden und KI)
export function fireAt(world, x, y, z, pad = 0) {
  for (const f of world.fires || []) {
    const dx = x - f.x, dz = z - f.z, r = f.r + pad;
    if (dx * dx + dz * dz < r * r && y > f.y - 1.2 && y < f.y + FIRE.height) return f;
  }
  return null;
}
