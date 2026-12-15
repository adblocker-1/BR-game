// Gemeinsame Konstanten für Server und Client.
// Änderungen hier wirken auf Simulation (Server) und Vorhersage (Client) gleichermaßen.

export const GAME_NAME = 'Kumo Royale';
export const PROTOCOL_VERSION = 4; // 4: große Karte (900 m), bis 32 Teilnehmer

// Simulation
export const TICK_RATE = 30; // Server-Simulationsschritte pro Sekunde
export const TICK_DT = 1 / TICK_RATE;
export const SNAPSHOT_EVERY_TICKS = 2; // => 15 Zustands-Snapshots pro Sekunde

// Arena
export const ARENA_HALF = 450; // Arena reicht von -450 bis +450 (X und Z), 900 × 900 m
export const WATER_LEVEL = -3.0; // flache Teiche in Senken (nur knöcheltief, leichtes Abbremsen)
export const DEFAULT_MAX_PLAYERS = 24;
export const MAX_PLAYERS_LIMIT = 32;

// Spielfigur
export const PLAYER_RADIUS = 0.5;
export const PLAYER_HEIGHT = 1.8;
export const EYE_HEIGHT = 1.6;
export const SHOULDER_OFFSET = 0.55; // Kamera/Zielursprung liegt leicht rechts der Figur
export const STEP_HEIGHT = 0.4;
export const MAX_HP = 100;
export const MAX_ARMOR = 100;
export const WALK_SPEED = 6;
export const SPRINT_SPEED = 9.5;
export const AIR_ACCELERATION = 12; // m/s² während eines Sprungs
export const JUMP_SPEED = 8;
export const GRAVITY = 22;
export const GLIDE_FALL_SPEED = 7;
export const GLIDE_SPEED = 14;
export const DROP_HEIGHT = 65;
export const PICKUP_RANGE = 2.6;
export const HEADSHOT_HEIGHT = 1.45; // Treffer oberhalb dieser Höhe (über den Füßen) zählen als Kopftreffer

// Tastenbits der Eingabe
export const KEY = Object.freeze({
  FWD: 1,
  BACK: 2,
  LEFT: 4,
  RIGHT: 8,
  JUMP: 16,
  SPRINT: 32,
  FIRE: 64,
  USE: 128,
});
export const KEY_MASK = 255;

export const MAX_PITCH = 1.3;

// Spielerflags in Snapshots
export const FLAG = Object.freeze({
  ALIVE: 1,
  GLIDING: 2,
  GROUND: 4,
  SPRINT: 8,
  BOT: 16,
});

// Zonenphasen: Wartezeit, Schrumpfdauer, Zielradius, Schaden pro Sekunde außerhalb
export const ZONE_START_RADIUS = Math.ceil(ARENA_HALF * Math.SQRT2);
export const ZONE_PHASES = [
  { wait: 95, shrink: 65, radius: 380, dps: 2 },
  { wait: 70, shrink: 50, radius: 275, dps: 3 },
  { wait: 55, shrink: 45, radius: 180, dps: 4 },
  { wait: 42, shrink: 38, radius: 100, dps: 6 },
  { wait: 30, shrink: 28, radius: 45, dps: 8 },
  { wait: 20, shrink: 22, radius: 15, dps: 12 },
  { wait: 12, shrink: 15, radius: 0, dps: 15 },
];
export const ZONE_FINAL_DPS = 20;

export const LOOT_TYPES = Object.freeze(['weapon', 'ammo', 'medkit', 'armor']);
export const MEDKIT_HEAL = 40;
export const ARMOR_PICKUP = 50;
