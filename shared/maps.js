// Karten: Größe, Zonenablauf, Teilnehmerzahl und Aufbau je Karte.
// Server und Client erzeugen aus Karte + Seed dieselbe Welt (shared/world.js).
import { DISTRICTS } from './districts.js';
import { ZONE_PHASES, ZONE_MOVE } from './constants.js';

// Hotspot-Arten des Tals (Reihenfolge = Verteilung auf dem Ring)
const VALLEY_HOTSPOTS = [
  { kind: 'fort', label: 'Castle Ruin' }, { kind: 'market', label: 'Market' }, { kind: 'quarry', label: 'Quarry' },
  { kind: 'camp', label: 'Camp' }, { kind: 'fort', label: 'North Watch' }, { kind: 'market', label: 'Bazaar' },
  { kind: 'quarry', label: 'Mine' }, { kind: 'camp', label: 'Rest Stop' },
];

export const MAPS = {
  // Das bisherige große Tal (unverändert)
  bergtal: {
    id: 'bergtal',
    name: 'Mountain Valley',
    tagline: 'Wide valley · 900 m · 8 minutes',
    preview: 'bergtal.png',
    kind: 'valley',
    half: 450,
    singlePlayers: 50,
    maxPlayers: 50,
    districts: DISTRICTS,
    zone: { phases: ZONE_PHASES, move: ZONE_MOVE, finalDps: 20 },
    dragon: { offset: 160 },
    // Fahrzeuge: im Tal nur Motorräder (neben Dörfern, Brunnen und Schreinen)
    vehicles: { moto: 14 },
    // Zerstörbare Holzdeckung (1.42.0): Reihen aus Lattenzäunen, Bretterwände
    breakables: { fences: 55, planks: 40 },
    // Seilrutschen, Sprungpads, Funktürme (1.47.0, shared/traversal.js)
    traversal: { ziplines: 9, pads: 12, beacons: 6 },
    valley: {
      villageRings: [0.2, 0.42, 0.64, 0.86],
      villageCounts: [4, 7, 10, 13],
      crates: 260, walls: 240, rocks: 280, trees: 940, openLoot: 280, flowers: 1600,
      towers: 12, shrines: 28, carts: 48, hills: 16, coverNests: 70,
      hotspots: VALLEY_HOTSPOTS,
      hillStart: 140, hillFull: 300,
    },
  },

  // Kleine Karte für schnelle Runden: 380 × 380 m, 16 Teilnehmende, Zone in gut drei Minuten zu,
  // alle starten mit einer Pistole, mehr und bessere Beute auf engem Raum.
  kirschhof: {
    id: 'kirschhof',
    name: 'Cherry Grove',
    tagline: 'Quick round · 380 m · 3 minutes',
    preview: 'kirschhof.webp',
    kind: 'valley',
    half: 190,
    singlePlayers: 32,
    maxPlayers: 32,
    districts: [
      { x: 0, z: -58, name: 'Cherry Hall', label: 'Hall', color: '#b0486a', style: 'atelier' },
    ],
    zone: {
      phases: [
        { wait: 25, shrink: 20, radius: 150, dps: 3 },
        { wait: 20, shrink: 16, radius: 98, dps: 5 },
        { wait: 15, shrink: 13, radius: 56, dps: 8 },
        { wait: 11, shrink: 10, radius: 26, dps: 11 },
        { wait: 8, shrink: 8, radius: 11, dps: 14 },
      ],
      move: { time: 40, hop: 6, speed: 2.6, dps: 16 },
      finalDps: 22,
    },
    dragon: { offset: 60 },
    vehicles: null, // keine Fahrzeuge auf der kleinen Karte
    fast: { startWeapon: 'pistol', richLoot: true, lootChance: 1.25 },
    breakables: { fences: 16, planks: 14 },
    traversal: { ziplines: 4, pads: 6, beacons: 3 },
    valley: {
      villageRings: [0.42, 0.82],
      villageCounts: [3, 6],
      crates: 80, walls: 55, rocks: 45, trees: 150, openLoot: 120, flowers: 380,
      towers: 4, shrines: 8, carts: 12, hills: 4, coverNests: 30,
      hotspots: [
        { kind: 'fort', label: 'Castle Ruin' }, { kind: 'market', label: 'Market' },
        { kind: 'quarry', label: 'Quarry' }, { kind: 'camp', label: 'Camp' },
      ],
      hillStart: 70, hillFull: 160,
    },
  },

  // Große Stadtkarte nach dem Vorbild Tokio: Straßenraster mit Hochhäusern, Kreuzung,
  // Fernsehturm, Schreinpark, Fluss mit Brücken und Hochbahn. 1000 × 1000 m.
  tokio: {
    id: 'tokio',
    name: 'Tokyo',
    tagline: 'Big city · 1000 m · 9 minutes',
    preview: 'tokio.webp',
    kind: 'city',
    half: 500,
    singlePlayers: 100,
    maxPlayers: 100,
    districts: [
      { x: 160, z: 96, name: 'Central Station', label: 'Station', color: '#3a6c8c', style: 'school' },
      { x: -224, z: 96, name: 'Sakura Department Store', label: 'Store', color: '#b0486a', style: 'atelier' },
      { x: 96, z: -288, name: 'City Library', label: 'Library', color: '#3c4a86', style: 'archive' },
      { x: -352, z: -96, name: 'City Hall', label: 'City Hall', color: '#6b5a2e', style: 'school' },
      { x: 352, z: 352, name: 'Harbor Market', label: 'Harbor', color: '#2f6b55', style: 'atelier' },
    ],
    zone: {
      phases: [
        { wait: 75, shrink: 55, radius: 430, dps: 2 },
        { wait: 55, shrink: 45, radius: 310, dps: 3 },
        { wait: 40, shrink: 35, radius: 200, dps: 5 },
        { wait: 30, shrink: 28, radius: 110, dps: 7 },
        { wait: 20, shrink: 20, radius: 55, dps: 9 },
        { wait: 14, shrink: 16, radius: 26, dps: 12 },
      ],
      move: ZONE_MOVE,
      finalDps: 20,
    },
    dragon: { offset: 180 },
    // Fahrzeuge: Autos und Motorräder auf den Straßen
    vehicles: { car: 11, sport: 5, moto: 14 },
    // Zerstörbare Holzdeckung (1.42.0): Bauzäune auf den Straßen, Holzzäune im Schreinpark
    breakables: { barriers: 70, fences: 10 },
    traversal: { ziplines: 14, pads: 16, beacons: 8 },
    // Shinkansen rast ein paar Mal pro Runde über die Hochbahn (shared/shinkansen.js)
    shinkansen: true,
  },

  // Verschneite Insel (1.52.0): Tal-Aufbau mit Inselküste (Gelände fällt zum Meer ab), immer Schnee,
  // nur Nadelbäume, Leuchttürme an der Küste. 700 × 700 m, 60 Teilnehmende, gut 7 Minuten.
  schneeinsel: {
    id: 'schneeinsel',
    name: 'Snow Island',
    tagline: 'Frozen island · 700 m · 7 minutes',
    preview: 'schneeinsel.webp',
    kind: 'valley',
    half: 350,
    singlePlayers: 60,
    maxPlayers: 60,
    snowy: true,
    // Küstenlinie: mittlerer Radius r, Breite des Strandabfalls shore (siehe shared/world.js -> islandRadius)
    island: { r: 300, shore: 38 },
    lighthouses: 3,
    districts: [
      { x: 0, z: -98, name: 'Polar Station', label: 'Station', color: '#3a6c8c', style: 'school' },
      { x: -142, z: 86, name: 'Frost Lodge', label: 'Lodge', color: '#874033', style: 'atelier' },
      { x: 146, z: 78, name: 'Ice Archive', label: 'Archive', color: '#3c4a86', style: 'archive' },
    ],
    zone: {
      phases: [
        { wait: 60, shrink: 45, radius: 290, dps: 2 },
        { wait: 45, shrink: 36, radius: 205, dps: 3 },
        { wait: 34, shrink: 30, radius: 130, dps: 5 },
        { wait: 25, shrink: 24, radius: 72, dps: 7 },
        { wait: 18, shrink: 18, radius: 36, dps: 9 },
        { wait: 12, shrink: 14, radius: 17, dps: 12 },
      ],
      move: { time: 60, hop: 7, speed: 3, dps: 15 },
      finalDps: 20,
    },
    dragon: { offset: 130 },
    // Jeeps und Motorräder bei Hütten, Brunnen und Schreinen
    vehicles: { car: 7, moto: 10 },
    breakables: { fences: 36, planks: 30 },
    traversal: { ziplines: 8, pads: 10, beacons: 5 },
    valley: {
      villageRings: [0.24, 0.46, 0.66],
      villageCounts: [4, 7, 9],
      crates: 190, walls: 160, rocks: 230, trees: 620, openLoot: 200, flowers: 0,
      towers: 9, shrines: 18, carts: 30, hills: 14, coverNests: 50,
      hotspots: [
        { kind: 'fort', label: 'Ice Fort' }, { kind: 'market', label: 'Fish Market' }, { kind: 'quarry', label: 'Glacier Quarry' },
        { kind: 'camp', label: 'Hunters Camp' }, { kind: 'fort', label: 'Frost Keep' }, { kind: 'camp', label: 'Sled Camp' },
      ],
      hillStart: 110, hillFull: 230,
    },
  },
};

export const MAP_IDS = Object.keys(MAPS);
export const DEFAULT_MAP = 'bergtal';

// Trainingsplatz (eigener Spielmodus, nicht in der Kartenwahl und nicht im Matchmaking): flache Schießbahn
// mit Zielen bis 150 m, Waffenständer, Deckung und Kletterturm, ringsum Wiese mit Bäumen (shared/training.js).
// Keine Zone, kein Drache, keine Fahrzeuge.
export const TRAINING_MAP = {
  id: 'training',
  name: 'Training Ground',
  tagline: 'Shooting range · all weapons',
  kind: 'valley',
  range: true,
  half: 150,
  singlePlayers: 1,
  maxPlayers: 1,
  districts: [],
  // Zone deckt die ganze Karte ab und zieht sich nie zusammen
  zone: { phases: [], move: { time: 0, hop: 1, speed: 0, dps: 0 }, finalDps: 0 },
  dragon: null,
  vehicles: null,
  valley: {
    villageRings: [], villageCounts: [],
    crates: 0, walls: 0, rocks: 26, trees: 170, openLoot: 0, flowers: 420,
    towers: 0, shrines: 0, carts: 0, hills: 3, coverNests: 0,
    hotspots: [],
    hillStart: 95, hillFull: 145,
  },
};

export function getMap(id) {
  if (id === 'training') return TRAINING_MAP;
  return MAPS[id] || MAPS[DEFAULT_MAP];
}

// Radius, bei dem die Zone die ganze Karte abdeckt
export function zoneStartRadius(map) {
  return Math.ceil(map.half * Math.SQRT2);
}
