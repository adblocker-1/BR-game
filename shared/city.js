// Stadtkarte „Tokio“: Straßenraster mit Hochhäusern, große Kreuzung, Fernsehturm, Schreinpark,
// Fluss mit Brücken und eine Hochbahn. Straßen, Fluss und Wahrzeichen liegen fest (man lernt die Stadt),
// Gebäudehöhen, Farben, Autos und Beute folgen dem Seed. Wird von Server und Client identisch erzeugt.
import { mulberry32, randRange, randInt, pick } from './rng.js';
import { WATER_LEVEL } from './constants.js';
import { initRuins, planFissures, crackHeight, noteTower, ruinTowers, finishRuins, maybeBurnHouse } from './ruins.js';

export const BLOCK = 64; // Abstand der Straßenachsen
export const STREET_LINES = Array.from({ length: 15 }, (_, i) => (i - 7) * BLOCK); // -448 … 448
export const AVENUE_WIDTH = 20;
export const STREET_WIDTH = 11;
export const SIDEWALK = 3;
export const isAvenue = (v) => Math.round(v / BLOCK) % 3 === 0;
export const streetWidth = (v) => (isAvenue(v) ? AVENUE_WIDTH : STREET_WIDTH);

// Fluss: schlängelt sich von West nach Ost durch die Stadt (knietief, mit flachen Böschungen)
export const RIVER = { z: 176, amp: 22, freq: 0.0095, phase: 0.6, half: 13, bank: 6, depth: 3.8, clear: 24 };
export function riverZ(x) {
  return RIVER.z + RIVER.amp * Math.sin(x * RIVER.freq + RIVER.phase);
}

// Wahrzeichen (fest)
export const CROSSING = { x: 0, z: 0 };
export const TV_TOWER = { x: -160, z: -224, deck: 24, legs: 9.6, deckHalf: 9 };
export const PARK = { x0: 200, x1: 376, z0: -440, z1: -264 }; // Schreinpark über 3 × 3 Blöcke
export const SHRINE = { x: 288, z: -330 };
export const RAIL = { x: 128, deck: 8, half: 4.5, top: 8.6 }; // Hochbahn entlang x = 128 (Nord–Süd)

const BUILDING_STYLES = ['glass', 'concrete', 'tile', 'brick', 'office'];
const BUILDING_COLORS = {
  glass: ['#7fa8c9', '#6d93b8', '#9bbfd6', '#5f86a8'],
  concrete: ['#d9d3c7', '#c9c2b4', '#e6e0d2', '#bdb6aa'],
  tile: ['#f1ece2', '#e8dccb', '#f4e3d0', '#dfe6ea'],
  brick: ['#b86b52', '#a65d4a', '#c47f62', '#9b5a48'],
  office: ['#8d96a3', '#a3a9b3', '#7e8794', '#b3b7bf'],
};
const SIGN_COLORS = ['#ff4f6d', '#ffd23f', '#3fd0ff', '#7dff6a', '#ff8c3a', '#c86bff', '#ff5fd2'];
const CAR_COLORS = ['#f4f1ea', '#2b2f36', '#c7342f', '#3a6fb0', '#e8c547', '#9aa3ad', '#2f7a55', '#f08a24'];
const WALL_COLORS = ['#fff4e0', '#f6e7d8', '#e8f1f2', '#fdebd3'];
const ROOF_COLORS = ['#d94f5c', '#3a7ca5', '#5c946e', '#8a5cc2', '#e07a3f'];

function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

const FLOOR_START = WATER_LEVEL - 0.05;

// Gelände der Stadt: eben, nur der Fluss liegt tiefer (gleiche Formel im Shader, siehe worldMesh.js)
// Aufgerissener Boden (Risse, Krater) kommt aus shared/ruins.js dazu; cityRiverHeight ist das Gelände ohne Risse.
export function cityHeight(world, x, z) {
  return world.crackGrid ? cityRiverHeight(x, z) + crackHeight(world, x, z) : cityRiverHeight(x, z);
}

export function cityRiverHeight(x, z) {
  const d = Math.abs(z - riverZ(x));
  if (d >= RIVER.half + RIVER.bank) return 0;
  let v = -RIVER.depth * (1 - smoothstep(RIVER.half, RIVER.half + RIVER.bank, d));
  if (v < FLOOR_START) v = FLOOR_START - 0.45 * (1 - Math.exp((v - FLOOR_START) * 1.5));
  return v;
}

export const CITY_TERRAIN_GLSL = `
  float terrainH(vec2 p) {
    float zc = ${RIVER.z.toFixed(1)} + ${RIVER.amp.toFixed(1)} * sin(p.x * ${RIVER.freq} + ${RIVER.phase});
    float d = abs(p.y - zc);
    float v = -${RIVER.depth.toFixed(2)} * (1.0 - smoothstep(${RIVER.half.toFixed(1)}, ${(RIVER.half + RIVER.bank).toFixed(1)}, d));
    float f = ${FLOOR_START.toFixed(3)};
    if (v < f) v = f - 0.45 * (1.0 - exp((v - f) * 1.5));
    return v;
  }
`;

// Abstand eines Rechtecks zum Flusslauf (grob, an fünf Stellen abgetastet)
function nearRiver(x0, x1, z0, z1, margin) {
  for (let i = 0; i <= 4; i++) {
    const zc = riverZ(x0 + ((x1 - x0) * i) / 4);
    if (zc > z0 - margin && zc < z1 + margin) return true;
  }
  return false;
}

const inPark = (x, z, m = 0) => x > PARK.x0 - m && x < PARK.x1 + m && z > PARK.z0 - m && z < PARK.z1 + m;
const nearRail = (x0, x1, m = 0) => x1 > RAIL.x - RAIL.half - m && x0 < RAIL.x + RAIL.half + m;

// Grenzen der Baublöcke entlang einer Achse (zwischen den Straßen, ohne Gehweg)
function blockSpans(half) {
  const spans = [];
  const edges = [-half + 3, ...STREET_LINES, half - 3];
  for (let i = 0; i < edges.length - 1; i++) {
    const a = edges[i], b = edges[i + 1];
    const lo = i === 0 ? a : a + streetWidth(a) / 2 + SIDEWALK;
    const hi = i === edges.length - 2 ? b : b - streetWidth(b) / 2 - SIDEWALK;
    if (hi - lo > 10) spans.push([lo, hi]);
  }
  return spans;
}

// Länge in Teilstücke mit Gassen dazwischen teilen
function splitSpan(rand, lo, hi, minLot) {
  const len = hi - lo;
  const max = Math.max(1, Math.floor((len + 4) / (minLot + 4)));
  const n = Math.min(max, randInt(rand, 1, 3));
  const gap = n > 1 ? randRange(rand, 3.5, 5) : 0;
  const lot = (len - gap * (n - 1)) / n;
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = lo + i * (lot + gap);
    out.push([a, a + lot]);
  }
  return out;
}

export function buildCity(placer, rand) {
  const { world, occupy, isFree, addBox, addCyl } = placer;
  const H = world.half;
  const loot = (x, z, kind) => world.lootSpots.push({ x, z, kind });
  world.city = { lines: STREET_LINES, park: PARK, rail: RAIL, tower: TV_TOWER, crossing: CROSSING };

  // Verwüstung: zuerst die Risse im Boden (Autos, Bäume und Brücken weichen ihnen aus)
  initRuins(world);
  planFissures(placer, { lines: STREET_LINES, streetWidth, sidewalk: SIDEWALK, riverZ, riverClear: RIVER.half + RIVER.bank + 10, rail: RAIL, park: PARK });

  // Hochbahn: Fahrbahn auf Stützen, seitliche Brüstung, zwei abgestellte Züge (Deckung oben)
  {
    const { x, deck, half, top } = RAIL;
    for (let z = -H + 16; z < H - 16; z += 32) {
      world.colliders.push({ t: 'b', x, z, hx: half, hz: 16, h: top - deck, y0: deck, type: 'roof' });
      for (const s of [-1, 1]) world.colliders.push({ t: 'b', x: x + s * (half - 0.2), z, hx: 0.2, hz: 16, h: 1.0, y0: top, type: 'rail' });
    }
    world.decor.push({ type: 'railway', x, z: 0, len: H * 2 - 6, y0: deck, top, half });
    for (let z = -H + 24; z < H - 20; z += 32) {
      // Stützen neben der Fahrbahn (kletterbar bis aufs Gleis), Kreuzungen bleiben frei
      if (STREET_LINES.some((l) => Math.abs(l - z) < 9)) continue;
      for (const s of [-1, 1]) {
        const c = { t: 'b', x: x + s * (half + 0.45), z, hx: 0.45, hz: 0.7, h: top, y0: -0.4, type: 'pillar', climbTop: top };
        world.colliders.push(c);
      }
      world.decor.push({ type: 'pillar', x, z, top, half });
    }
    for (const [zc, len, color] of [[-300, 44, '#e9eef2'], [250, 36, '#f2d35b']]) {
      addTrain(world, x - 1.6, zc, len, top, color);
    }
    world.hotspots.push({ x, z: -300, label: 'Hochbahn', kind: 'rail' });
  }

  // Fernsehturm: rot-weißes Stahlgerüst, Aussichtsplattform in 24 m Höhe (über die Beine erreichbar)
  {
    const { x, z, deck, legs, deckHalf } = TV_TOWER;
    occupy(x, z, 16);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      world.colliders.push({ t: 'c', x: x + sx * legs, z: z + sz * legs, r: 0.7, h: deck + 1, y0: -0.3, climbTop: deck + 0.6 });
      loot(x + sx * 5, z + sz * 5, 'tower');
    }
    world.colliders.push({ t: 'b', x, z, hx: deckHalf, hz: deckHalf, h: 0.6, y0: deck, type: 'roof' });
    // Geländer mit Lücken an den Ecken: dort kommt man von den Beinen auf die Plattform
    const rail = deckHalf - 2.4;
    for (const s of [-1, 1]) {
      world.colliders.push({ t: 'b', x: x + s * (deckHalf - 0.15), z, hx: 0.15, hz: rail, h: 1.1, y0: deck + 0.6, type: 'rail' });
      world.colliders.push({ t: 'b', x, z: z + s * (deckHalf - 0.15), hx: rail, hz: 0.15, h: 1.1, y0: deck + 0.6, type: 'rail' });
    }
    world.decor.push({ type: 'tvtower', x, z, y0: 0, deck, legs, deckHalf, broken: Boolean(world.ruins) });
    for (const [u, v] of [[-3, 0], [3, 1.5]]) addBox(x + u, z + v, 0.65, 0.65, 1.3, { type: 'crate' });
    loot(x, z, 'center');
    world.hotspots.push({ x, z, label: 'Fernsehturm', kind: 'tower' });
  }

  // Große Kreuzung in der Mitte: Fußgängerfeld, Leuchtwände an den Ecken, Beute auf dem Platz
  {
    const { x, z } = CROSSING;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.3;
      loot(x + Math.cos(a) * 7, z + Math.sin(a) * 7, 'center');
    }
    // Absperrgitter und Kisten als Deckung auf dem Platz
    for (const [u, v, along] of [[-6, -2, true], [6, 2, true], [2, -6, false], [-2, 6, false]]) {
      addBox(x + u, z + v, along ? 2.2 : 0.35, along ? 0.35 : 2.2, 1.05, { type: 'barrier', alongX: along });
    }
    world.hotspots.push({ x, z, label: 'Große Kreuzung', kind: 'crossing' });
  }

  // Schreinpark: Wald, Tor, Schreinhalle, Laternen, Kiespfad
  {
    const { x, z } = SHRINE;
    world.decor.push({ type: 'park', ...PARK });
    // großes Tor am Parkeingang (Süden), Weg zur Halle
    const gz = PARK.z1 - 6;
    world.decor.push({ type: 'gate', x, z: gz, y0: -0.3, big: true });
    addCyl(x - 3.4, gz, 0.45, 6.5);
    addCyl(x + 3.4, gz, 0.45, 6.5);
    occupy(x, gz, 6);
    addBox(x, z, 9, 6.5, 6.2, { type: 'house', wall: '#f6e7d8', roof: '#3a4a5c', door: 2, hall: true });
    occupy(x, z, 14);
    loot(x, z + 8.5, 'shrine');
    loot(x - 10, z, 'shrine');
    loot(x + 10, z, 'shrine');
    for (let i = 0; i < 6; i++) {
      const lz = gz - 8 - i * 7;
      if (lz < z + 9) break;
      for (const s of [-1, 1]) {
        addCyl(x + s * 3.2, lz, 0.4, 1.6, { type: 'lantern' });
        occupy(x + s * 3.2, lz, 1.2);
      }
    }
    for (const [u, v] of [[-30, -40], [34, 20], [-38, 35], [40, -42]]) {
      addBox(x + u, z + v, 0.9, 0.7, 1.7, { type: 'shrine', facing: 0 });
      occupy(x + u, z + v, 3.2);
      loot(x + u + 1.9, z + v, 'shrine');
    }
    const trees = mulberry32(world.seed ^ 0x9a4c);
    for (let i = 0; i < 260; i++) {
      const tx = randRange(trees, PARK.x0 + 3, PARK.x1 - 3);
      const tz = randRange(trees, PARK.z0 + 3, PARK.z1 - 3);
      if (Math.abs(tx - x) < 6 && tz > z) continue; // Weg zur Halle frei
      if (!isFree(tx, tz, 2.4)) continue;
      occupy(tx, tz, 2.4);
      addCyl(tx, tz, 0.45, 7, { type: 'tree', kind: trees() < 0.3 ? 'cherry' : 'pine', scale: randRange(trees, 0.95, 1.35), rot: trees() * Math.PI * 2 });
    }
    for (let i = 0; i < 18; i++) loot(randRange(trees, PARK.x0 + 6, PARK.x1 - 6), randRange(trees, PARK.z0 + 6, PARK.z1 - 6), 'open');
    world.hotspots.push({ x, z, label: 'Schreinpark', kind: 'park' });
  }

  // Brücken über den Fluss an jeder Straße, Uferpromenade mit Bäumen
  for (const lx of STREET_LINES) {
    if (Math.abs(lx - RAIL.x) < 1) continue;
    const w = streetWidth(lx) / 2;
    const zc = riverZ(lx);
    const span = RIVER.half + RIVER.bank + 1;
    world.colliders.push({ t: 'b', x: lx, z: zc, hx: w, hz: span, h: 0.75, y0: -0.75, type: 'roof' });
    for (const s of [-1, 1]) world.colliders.push({ t: 'b', x: lx + s * (w - 0.25), z: zc, hx: 0.25, hz: span, h: 1.75, y0: -0.75, type: 'rail' });
    world.decor.push({ type: 'bridge', x: lx, z: zc, hx: w, hz: span });
  }
  {
    const trees = mulberry32(world.seed ^ 0x51f3);
    for (let x = -H + 10; x < H - 10; x += 14) {
      if (STREET_LINES.some((l) => Math.abs(l - x) < streetWidth(l) / 2 + 2)) continue;
      for (const s of [-1, 1]) {
        const tz = riverZ(x) + s * (RIVER.half + RIVER.bank + 4);
        if (!isFree(x, tz, 2)) continue;
        occupy(x, tz, 2);
        addCyl(x, tz, 0.45, 7, { type: 'tree', kind: 'cherry', scale: randRange(trees, 0.85, 1.1), rot: trees() * 6.28 });
        if (trees() < 0.25) loot(x + 3, tz, 'open');
      }
    }
  }

  // Baublöcke
  const spans = blockSpans(H);
  for (const [x0, x1] of spans) {
    for (const [z0, z1] of spans) {
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      if (inPark(cx, cz, 4)) continue;
      if (Math.hypot(cx - TV_TOWER.x, cz - TV_TOWER.z) < 10) continue;
      if (world.districts.some((d) => Math.abs(d.x - cx) < 10 && Math.abs(d.z - cz) < 10)) {
        // Rund um die großen Gebäude: kleiner Vorplatz mit Bäumen und Kisten
        decorateForecourt(placer, rand, x0, x1, z0, z1);
        continue;
      }
      const d = Math.hypot(cx, cz);
      const downtown = Math.max(Math.exp(-((d / 230) ** 2)), 0.8 * Math.exp(-((Math.hypot(cx - 160, cz - 96) / 150) ** 2)));
      const oldTown = !downtown || (d > 280 && rand() < 0.42);
      if (oldTown && downtown < 0.25) placeOldTown(placer, rand, x0, x1, z0, z1);
      else placeBlock(placer, rand, x0, x1, z0, z1, downtown);
    }
  }

  // Hochhäuser: einige lehnen schief am Nachbarn, andere sind eingestürzt
  ruinTowers(placer);

  // Straßen: parkende Autos, Bäume an den Alleen, Getränkeautomaten
  placeStreetLife(placer, rand);

  // Brandspuren, Autowracks, Feuer
  finishRuins(placer);
}

function addTrain(world, x, zc, len, top, color) {
  const cars = Math.round(len / 18);
  const carLen = len / cars;
  for (let i = 0; i < cars; i++) {
    const z = zc - len / 2 + carLen * (i + 0.5);
    world.colliders.push({ t: 'b', x, z, hx: 1.4, hz: carLen / 2 - 0.4, h: 3.2, y0: top, type: 'train' });
    world.decor.push({ type: 'train', x, z, hx: 1.4, hz: carLen / 2 - 0.4, h: 3.2, y0: top, color, first: i === 0, last: i === cars - 1 });
  }
}

// Ein Häuserblock aus mehreren Gebäuden mit Gassen dazwischen
function placeBlock(placer, rand, x0, x1, z0, z1, downtown) {
  const { world, addBox, occupy } = placer;
  const xs = splitSpan(rand, x0, x1, 12);
  const zs = splitSpan(rand, z0, z1, 12);
  for (const [a0, a1] of xs) {
    for (const [b0, b1] of zs) {
      if (nearRiver(a0, a1, b0, b1, RIVER.clear)) continue;
      if (nearRail(a0, a1, 1.5)) continue;
      const cx = (a0 + a1) / 2, cz = (b0 + b1) / 2;
      const hx = (a1 - a0) / 2 - 0.5, hz = (b1 - b0) / 2 - 0.5;
      if (rand() < 0.1) {
        // Parkplatz mit Autos und Beute
        for (let k = 0; k < 2; k++) {
          const along = hx > hz;
          const px = cx + (along ? (k - 0.5) * hx : randRange(rand, -hx / 2, hx / 2));
          const pz = cz + (along ? randRange(rand, -hz / 2, hz / 2) : (k - 0.5) * hz);
          addBox(px, pz, along ? 0.95 : 2.1, along ? 2.1 : 0.95, 1.45, { type: 'car', color: pick(rand, CAR_COLORS), alongX: !along });
        }
        world.lootSpots.push({ x: cx, z: cz, kind: 'open' }, { x: cx + hx * 0.6, z: cz - hz * 0.6, kind: 'crate' });
        continue;
      }
      const style = pick(rand, BUILDING_STYLES);
      const tall = downtown > 0.25;
      let h = tall ? randRange(rand, 14, 18) + downtown * randRange(rand, 18, 46) : randRange(rand, 8, 16);
      if (Math.min(hx, hz) < 7) h = Math.min(h, 22);
      h = Math.round(h / 3.5) * 3.5 + 1;
      occupy(cx, cz, Math.min(hx, hz));
      const extra = {
        type: 'building', style, color: pick(rand, BUILDING_COLORS[style]),
        sign: rand() < (tall ? 0.6 : 0.4) ? pick(rand, SIGN_COLORS) : null,
        signSide: randInt(rand, 0, 3), roofKit: randInt(rand, 0, 3), screen: downtown > 0.75 && rand() < 0.5,
      };
      const c = addBox(cx, cz, hx, hz, h, extra);
      const rec = noteTower(world, c, world.decor[world.decor.length - 1]);
      // Beute vor dem Eingang (Gehweg) und in der Gasse
      const side = randInt(rand, 0, 3);
      const off = [[hx + 1.6, 0], [-hx - 1.6, 0], [0, hz + 1.6], [0, -hz - 1.6]][side];
      world.lootSpots.push({ x: cx + off[0], z: cz + off[1], kind: 'house' });
      if (rand() < 0.55) world.lootSpots.push({ x: cx - off[0] * 0.9 + randRange(rand, -2, 2), z: cz - off[1] * 0.9 + randRange(rand, -2, 2), kind: 'crate' });
      // Getränkeautomat an der Hauswand
      if (rand() < 0.35) {
        const vs = randInt(rand, 0, 3);
        const u = randRange(rand, -0.6, 0.6);
        const [vx, vz, alongX] = [[cx + hx + 0.4, cz + u * hz, false], [cx - hx - 0.4, cz + u * hz, false], [cx + u * hx, cz + hz + 0.4, true], [cx + u * hx, cz - hz - 0.4, true]][vs];
        rec.vend = addBox(vx, vz, alongX ? 0.5 : 0.4, alongX ? 0.4 : 0.5, 1.9, { type: 'vending', color: pick(rand, ['#e8443a', '#2f7ad6', '#f2f2f2', '#2fae6a']), facing: vs });
        rec.vendDecor = world.decor[world.decor.length - 1];
      }
    }
  }
}

// Altstadt: niedrige Holzhäuser mit Ziegeldach, enge Gassen, Bäume
function placeOldTown(placer, rand, x0, x1, z0, z1) {
  const { world, isFree, occupy, addBox, addCyl } = placer;
  const n = randInt(rand, 5, 8);
  for (let i = 0; i < n; i++) {
    for (let t = 0; t < 12; t++) {
      const hx = randRange(rand, 3, 4.8);
      const hz = randRange(rand, 3, 4.5);
      const x = randRange(rand, x0 + hx, x1 - hx);
      const z = randRange(rand, z0 + hz, z1 - hz);
      const r = Math.hypot(hx, hz) + 1.6;
      if (nearRiver(x - hx, x + hx, z - hz, z + hz, RIVER.clear) || nearRail(x - hx, x + hx, 1.5)) continue;
      if (!isFree(x, z, r)) continue;
      occupy(x, z, r);
      const house = addBox(x, z, hx, hz, randRange(rand, 4.5, 6.5), {
        type: 'house', wall: pick(rand, WALL_COLORS), roof: pick(rand, ROOF_COLORS), door: randInt(rand, 0, 3),
      });
      maybeBurnHouse(world, house, world.decor[world.decor.length - 1]);
      world.lootSpots.push({ x: x + hx + 1.5, z, kind: 'house' });
      if (rand() < 0.5) world.lootSpots.push({ x, z: z - hz - 1.5, kind: 'house' });
      break;
    }
  }
  for (let i = 0; i < 3; i++) {
    const x = randRange(rand, x0 + 2, x1 - 2), z = randRange(rand, z0 + 2, z1 - 2);
    if (!isFree(x, z, 2.2) || nearRiver(x, x, z, z, RIVER.clear - 4)) continue;
    occupy(x, z, 2.2);
    addCyl(x, z, 0.45, 7, { type: 'tree', kind: rand() < 0.6 ? 'cherry' : 'pine', scale: randRange(rand, 0.8, 1.1), rot: rand() * 6.28 });
  }
  const x = randRange(rand, x0 + 3, x1 - 3), z = randRange(rand, z0 + 3, z1 - 3);
  if (isFree(x, z, 3) && !nearRiver(x, x, z, z, RIVER.clear)) {
    occupy(x, z, 3);
    for (let k = 0; k < 3; k++) addBox(x + (k % 2) * 1.45 - 0.7, z + Math.floor(k / 2) * 1.45, 0.65, 0.65, 1.3, { type: 'crate' });
    world.lootSpots.push({ x: x + 2.4, z, kind: 'crate' });
  }
}

function decorateForecourt(placer, rand, x0, x1, z0, z1) {
  const { world, isFree, occupy, addCyl } = placer;
  for (const [x, z] of [[x0 + 3, z0 + 3], [x1 - 3, z0 + 3], [x0 + 3, z1 - 3], [x1 - 3, z1 - 3]]) {
    if (!isFree(x, z, 2)) continue;
    occupy(x, z, 2);
    addCyl(x, z, 0.45, 7, { type: 'tree', kind: 'cherry', scale: 1, rot: rand() * 6.28 });
    world.lootSpots.push({ x: x + (x < (x0 + x1) / 2 ? 2.5 : -2.5), z, kind: 'open' });
  }
}

function placeStreetLife(placer, rand) {
  const { world, isFree, occupy, addBox, addCyl } = placer;
  const H = world.half;
  for (const line of STREET_LINES) {
    const w = streetWidth(line) / 2;
    for (const axis of [0, 1]) {
      // axis 0: Straße entlang z bei x = line; axis 1: entlang x bei z = line
      for (let t = -H + 12; t < H - 12; t += 9) {
        if (STREET_LINES.some((l) => Math.abs(l - t) < streetWidth(l) / 2 + 5)) continue; // Kreuzungen frei
        const along = axis === 0 ? [line, t] : [t, line];
        if (nearRiver(along[0] - 3, along[0] + 3, along[1] - 3, along[1] + 3, RIVER.half + RIVER.bank + 3)) continue;
        if (axis === 0 && Math.abs(line - RAIL.x) < 1) continue;
        if (inPark(along[0], along[1], 2)) continue;
        // Parkende Autos am Fahrbahnrand
        // verwüstet: doppelt so viele (liegengebliebene) Autos
        if (rand() < (world.ruins ? 0.24 : 0.16)) {
          const s = rand() < 0.5 ? -1 : 1;
          const off = w - 1.4;
          const x = axis === 0 ? line + s * off : t;
          const z = axis === 0 ? t : line + s * off;
          if (isFree(x, z, 2.2)) {
            occupy(x, z, 2.2);
            addBox(x, z, axis === 0 ? 0.95 : 2.1, axis === 0 ? 2.1 : 0.95, 1.45, { type: 'car', color: pick(rand, CAR_COLORS), alongX: axis === 1 });
            if (rand() < 0.3) world.lootSpots.push({ x: axis === 0 ? x - s * 2 : x, z: axis === 0 ? z : z - s * 2, kind: 'crate' });
          }
        }
        // Straßenbäume an den Alleen (Gehweg)
        if (isAvenue(line) && Math.round(t) % 18 === 0) {
          for (const s of [-1, 1]) {
            const off = w + 1.4;
            const x = axis === 0 ? line + s * off : t;
            const z = axis === 0 ? t : line + s * off;
            if (!isFree(x, z, 1.2) || nearRail(x - 1, x + 1, 2)) continue;
            occupy(x, z, 1.2);
            addCyl(x, z, 0.35, 7, { type: 'tree', kind: rand() < 0.5 ? 'cherry' : 'pine', scale: 0.8, rot: rand() * 6.28 });
          }
        }
      }
    }
  }
}
