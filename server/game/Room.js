// Ein Raum = eine Partie. Der Raum simuliert serverseitig maßgeblich:
// Bewegung, Treffer, Lebenspunkte, Beute, Zone, Ausscheiden und Sieg.
import {
  TICK_DT, FINALE_SECONDS, FINALE_TIME_SCALE, SNAPSHOT_EVERY_TICKS, KEY, FLAG, MAX_ARMOR, PLAYER_HEIGHT,
  PICKUP_RANGE, HEADSHOT_HEIGHT,
  DOWN_HP, DOWN_BLEED, REVIVE_SECONDS, REVIVE_RANGE, REVIVE_HP, CLIMB_REGRIP,
} from '../../shared/constants.js';
import { sanitizeTeamSize, teamForIndex, teamPlayerCount } from '../../shared/teams.js';
import {
  arrangeTeams, sanitizeChat, TokenBucket, CHAT_BURST, CHAT_REFILL, PING_KINDS, PING_RANGE, PING_BURST, PING_REFILL, PING_SECONDS,
} from '../../shared/social.js';
import { sanitizeMap } from './validation.js';
import { sanitizeView } from '../../shared/view.js';
import { CHARACTER_IDS, BOT_NAMES, characterStats } from '../../shared/characters.js';
import { DEFAULT_CHARACTER_SKIN, DEFAULT_WEAPON_SKIN, randomBotSkins } from '../../shared/skins.js';
import { matchXp, levelFromXp } from '../../shared/progression.js';
import { WEAPON_IDS, weaponIndex, weaponStats, clampRarity, BASE_WEAPONS, damageAtDistance, addBloom, decayBloom, spreadFactor, aimSpreadFactor, ammoFromBox, capAmmo, magOf, canReload, reloadCount, reloadTime, RARITY_MOD } from '../../shared/weapons.js';
import { ATTACH_IDS, ATTACHMENTS, attachByKind, attachFits, attachAt, attachList, withAttach, cleanAttach, attachKind } from '../../shared/attachments.js';
import { ROCKET, createRocket, rocketStep, rocketWorldHit, rocketAdvance, impactPoint, splashFactor } from '../../shared/rocket.js';
import {
  GRENADE_KINDS, GRENADE_MAX, GRENADE_PICKUP, THROW, FRAG, SMOKE,
  createGrenade, advanceGrenade, grenadeDue, throwOrigin, throwVelocity, fragFactor,
} from '../../shared/grenades.js';
import { mulberry32, pick, pickWeighted, randRange } from '../../shared/rng.js';
import {
  createWorld, stepPlayer, aimPivot, aimDirection, raycastWorld, rayCylinder,
  hasLineOfSight, reachableLoot, bodyHeight, eyeHeight, fallDamage,
  addCollider, breakBreakable, pointInsideCollider, groundHeight,
} from '../../shared/world.js';
import {
  GEAR_TIERS, vestShield, helmetFactor, vestBetter, HEAL_KINDS, HEALS, healStats, healUseful, applyHeal, healMax,
  AIRDROP, airdropCount, airdropLandTime, AIRDROP_WEAPONS, AIRDROP_ROCKET_CHANCE,
  BREAK_MELEE_FACTOR, BREAK_SPLASH_FACTOR, BREAK_VEHICLE_SPEED,
} from '../../shared/gear.js';
import { createDragonRoute, dragonAt, dragonYaw } from '../../shared/dragon.js';
import { Zone } from './Zone.js';
import { getMap } from '../../shared/maps.js';
import { BotBrain } from './Bot.js';
import { addTrainingTargets, placeTrainingPlayers, spawnTrainingRacks, tickTraining, trainingDepleted, trainingHurt } from './training.js';
import { matchConditions, sightFactor } from '../../shared/conditions.js';
import { FIRE, fireAt } from '../../shared/ruins.js';
import { shinkansenSchedule, shinkansenAt, shinkansenHits } from '../../shared/shinkansen.js';
import { ABILITIES, ABILITY_IDS, CHARACTER_ABILITY, rayDome } from '../../shared/abilities.js';
import { BEACON, beaconInReach } from '../../shared/traversal.js';
import { TDM, sanitizeEvent, eventWeapon, eventStartWeapon, EVENT_BOX_ROCKETS } from '../../shared/events.js';
import { setupTdmArena, placeTdmPlayer, giveTdmLoadout, tdmEliminated, tickTdm, tdmInfo } from './events.js';
import { AntiCheat } from './anticheat.js';
import { RECORDED_EVENTS } from '../replays.js';
import { QUICK_MELEE, DEATHBOX, RED_ZONE, sortBoxItems, boxTier, shellFactor, redZoneRand, redZonePhase, shellRate, pointInCircle } from '../../shared/combat.js';

const FIRE_CHUNK = 3;
import {
  VEHICLE_KINDS, ENTER_RANGE, EXPLOSION_RADIUS, EXPLOSION_DAMAGE, RUNOVER_MIN_SPEED,
  vehicleStats, createVehicle, stepVehicle, vehicleDistance, vehicleLocal, pushOutOfVehicles, rayVehicle,
  exitSpot, crashDamage, runOverDamage, placeVehicles, seatPosition, leanOutSpot, LEAN_OUT_SECONDS, hasCabin,
} from '../../shared/vehicles.js';
import { STREET_LINES, streetWidth, RAIL, PARK, RIVER, riverZ } from '../../shared/city.js';

const MAX_QUEUE = 12;
// Private Lobbys (mit Code) starten erst, wenn die gastgebende Person es will. Bleibt eine so lange liegen, wird sie geschlossen.
export const PRIVATE_LOBBY_SECONDS = 30 * 60;
const MAX_TOKENS = 5;
const IDLE_AFTER = 0.3; // Sekunden ohne Eingabe -> Server simuliert Leerlauf (Schwerkraft/Gleiten)
const END_SCREEN_SECONDS = 12;
const DISMOUNT_SPREAD = 7; // m: Absprungpunkte nebeneinander, damit niemand ineinander startet
const HIT_RADIUS = 0.55;
// Lag-Ausgleich: Treffer werden gegen die Positionen geprüft, die der Schütze beim Abdrücken sah
// (Client zeigt Gegner um INTERP_DELAY plus Laufzeit verzögert). Höchstens so weit zurück:
const MAX_REWIND = 0.4; // Sekunden
// Ausgeschiedene stehen noch so lange im Snapshot (der Client zeigt sie 6 s lang liegend),
// danach nur noch in der Übersicht "r". Spart bei 100 Teilnehmern den Großteil der Snapshot-Größe.
export const OUT_VISIBLE_SECONDS = 8;
const HISTORY_LEN = 16; // Positionsverlauf je Spieler (30 Hz => gut 0,5 s)
// Sichtbarkeit in Snapshots (SEC-003)
const VIS_NEAR = 22; // Meter: immer übertragen (verhindert Aufpoppen an Ecken)
const VIS_FAR = 260; // Meter: darüber nie (Reichweite des Präzisionsgewehrs)
const VIS_MEMORY = 0.6; // Sekunden: nach Sichtverlust noch übertragen

// Tasten, die ein laufendes Wiederbeleben abbrechen (bewegen, springen, schießen, einsteigen)
const REVIVE_CANCEL_KEYS = KEY.FWD | KEY.BACK | KEY.LEFT | KEY.RIGHT | KEY.JUMP | KEY.FIRE | KEY.VEHICLE | KEY.FRAG | KEY.SMOKE | KEY.ABILITY;
// Granatentasten je Art (Index wie GRENADE_KINDS)
const GRENADE_KEYS = [KEY.FRAG, KEY.SMOKE];

const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;
// Absprungschutz: wer vom Drachen abspringt, ist bis zur Landung nicht treffbar und nimmt keinen Zonen-
// oder Feuerschaden. Der Fallschirm im Spiel (jumpChute) schützt nicht.
const dropShielded = (p) => p.gliding && !p.jumpChute;

// Seltenheit der Bodenbeute: Standard, Selten, Episch, Legendär
const RARITY_WEIGHTS = [[0, 52], [1, 30], [2, 14], [3, 4]];
const RARITY_WEIGHTS_RICH = [[0, 25], [1, 35], [2, 27], [3, 13]];
// Panzerfaust als Bodenbeute (Gewicht neben den anderen Waffen, Summe ≈ 100 bzw. 110; Annahme)
const ROCKET_WEIGHT = 0.8;
const ROCKET_WEIGHT_RICH = 3;
// Bodenbeute je Fundort: Waffe, Munition, Westen, Helme, Heil-Items, Granaten (Annahme)
const LOOT_WEIGHTS = [
  ['weapon', 42], ['ammo', 24], ['vest', 9], ['helmet', 8], ['bandage', 12], ['medkit', 5], ['potion', 9],
  ['frag', 14], ['smoke', 9], ['backpack', 7], ['attach', 13],
];
// Rucksäcke am Boden (Stufe) und Waffenaufsätze (Art, Index in ATTACH_IDS; 1.46.0, Annahme)
const BACKPACK_WEIGHTS = [[1, 55], [2, 32], [3, 13]];
const BACKPACK_WEIGHTS_RICH = [[1, 28], [2, 45], [3, 27]];
const ATTACH_WEIGHTS = [[1, 22], [2, 20], [3, 12], [4, 18], [5, 28]];
// Stufe von Westen und Helmen am Boden (besondere Orte liefern Besseres)
const TIER_WEIGHTS = [[1, 58], [2, 31], [3, 11]];
const TIER_WEIGHTS_RICH = [[1, 30], [2, 44], [3, 26]];
// Tasten, die das Benutzen eines Heil-Items abbrechen (Laufen geht)
const HEAL_CANCEL_KEYS = KEY.SPRINT | KEY.FIRE | KEY.AIM | KEY.RELOAD | KEY.FRAG | KEY.SMOKE | KEY.VEHICLE;

export class Room {
  /**
   * @param {object} opts
   * @param {string} opts.id
   * @param {'single'|'multi'|'training'} opts.mode
   * @param {string|null} opts.code  Raumcode für private Lobbys (nur Mehrspieler)
   * @param {number} opts.maxPlayers
   * @param {number} opts.lobbyWait Sekunden Wartezeit in öffentlichen Lobbys
   * @param {object} opts.transport { toRoom(id, ev, ...args), toSocket(sid, ev, ...args), leaveRoom(sid, id) }
   * @param {object} opts.db
   * @param {object} opts.log
   * @param {number} [opts.seed]
   * @param {string} [opts.map] Karten-ID aus shared/maps.js (Standard: Bergtal)
   * @param {boolean} [opts.fillBots]
   * @param {number} [opts.teamSize] 1 = Solo, 2 = Duo, 4 = Squad
   * @param {string} [opts.view] immer 'first' (nur Ich-Perspektive, seit 1.35.0)
   * @param {() => number} [opts.now] Uhr für die Flutbegrenzung von Chat und Markierungen (Tests)
   * @param {string|null} [opts.event] Event-Modus aus shared/events.js (snipers, rockets, tdm) oder null
   * @param {'on'|'log'|'off'} [opts.anticheat] Anti-Cheat (Standard 'on'; Trainingsplatz immer aus)
   * @param {import('../replays.js').ReplayStore} [opts.replays] Aufnahme der Partie (nicht auf dem Trainingsplatz)
   */
  constructor(opts) {
    this.id = opts.id;
    this.mode = opts.mode;
    this.replays = opts.replays || null;
    this.recorder = null; // laufende Replay-Aufnahme
    this.code = opts.code || null;
    this.maxPlayers = opts.maxPlayers;
    this.lobbyWait = opts.lobbyWait;
    // Ereignisse an den ganzen Raum (Killfeed, Zeitlupe, Ergebnis) kommen auch in die Replay-Aufnahme
    const base = opts.transport;
    this.transport = {
      ...base,
      toRoom: (id, ev, ...args) => {
        if (this.recorder && RECORDED_EVENTS.has(ev)) this.recorder.event(ev, this.time, args[0]);
        return base.toRoom(id, ev, ...args);
      },
    };
    this.db = opts.db;
    this.log = opts.log || console;
    this.fillBots = opts.fillBots !== false;
    // Event-Modus (shared/events.js). Team Deathmatch: immer zwei Teams zu TDM.teamSize
    this.event = sanitizeEvent(opts.event);
    this.teamSize = this.event === 'tdm' ? TDM.teamSize : sanitizeTeamSize(opts.teamSize ?? 1);
    this.tdm = null; // Team Deathmatch: Punkte, Arena, Startplätze (server/game/events.js)
    this.view = sanitizeView(opts.view);
    // Ranked: nur angemeldete Spieler, Einsatz beim Start und Punkte nach der Partie (shared/ranked.js)
    this.ranked = !!opts.ranked;
    this.teams = new Map(); // Team-Nummer -> Mitglieder (ab Partiestart)
    this.teamCount = 0;
    this.seed = (opts.seed ?? Math.floor(Math.random() * 2 ** 31)) >>> 0;
    this.map = getMap(opts.map);
    this.rand = mulberry32(this.seed ^ 0x5bd1e995);
    // Tageszeit und Wetter der Partie (fest aus dem Seed, shared/conditions.js); die KI sieht nachts und
    // im Nebel weniger weit
    this.conditions = matchConditions(this.seed, this.map.id);
    this.sight = sightFactor(this.conditions);

    this.state = 'lobby';
    this.players = new Map();
    this.bySocket = new Map();
    this.nextId = 1;
    this.hostId = null;
    this.lobbyTimer = this.lobbyWait;
    this.countdown = 0;
    this.endTimer = 0;
    this.time = 0;
    this.tickCount = 0;
    this.world = null;
    this.zone = null;
    this.loot = new Map();
    this.nextLootId = 1;
    this.fx = [];
    this.airdrops = []; // Versorgungskisten dieser Partie
    this.nextAirdropAt = Infinity;
    this.airdropsLeft = 0;
    this.brokenNow = []; // seit dem letzten Snapshot zerstörte Holzteile (IDs)
    this.rockets = []; // fliegende Raketen der Panzerfaust
    this.nextRocketId = 1;
    this.grenades = []; // geworfene Granaten (fliegen, rollen oder liegen bis zur Zündung)
    this.smokes = []; // Rauchwolken { id, x, y, z, t0 }
    this.nextGrenadeId = 1;
    this.lootAdded = [];
    this.lootRemoved = [];
    // Death Boxes (1.51.0): Kisten ausgeschiedener Figuren mit ihrer ganzen Beute
    this.boxes = new Map();
    this.nextBoxId = 1;
    this.boxesAdded = []; // seit dem letzten Snapshot neue oder geänderte Kisten (serialisiert)
    this.boxesRemoved = []; // seit dem letzten Snapshot leere (entfernte) Kisten
    // Rote Zone (1.51.0): { id, x, z, r, t0, start, end, acc } oder null
    this.redZone = null;
    this.nextRedZoneAt = Infinity;
    this.redZoneCount = 0;
    this.diedThisTick = [];
    this.losCache = new Map();
    this.lobbyDirty = true;
    this.createdAt = Date.now();
    this.startedAt = null;
    this.winner = null;
    this.finale = null; // { winner, left }: Siegeszeitlupe läuft
    this.vehicles = new Map(); // Fahrzeuge der Partie (shared/vehicles.js)
    this.vehicleList = []; // dieselben als Array (für die Schiebetests der Figuren)
    this.shinkansen = null; // Fahrplan des Zuges auf der Hochbahn (nur Tokio)
    this.train = { phase: 0 }; // Zustand des Zuges in diesem Tick (shinkansenAt)
    this.lobbyAge = 0; // Sekunden in der Lobby (private Lobbys schließen nach PRIVATE_LOBBY_SECONDS)
    this.now = opts.now || (() => Date.now());
    this.nextMarkId = 1;
    this.teamPings = new Map(); // Team -> zuletzt markierter Ort { x, z, until } (für die KI im Team)
    // Fähigkeiten (1.47.0): Schildkuppeln { id, x, y, z, r, until, team } und Aufklärung { team, until, ids }
    this.domes = [];
    this.nextDomeId = 1;
    this.scans = [];
    this.beaconsUsed = new Set(); // benutzte Funktürme (IDs aus world.beacons)
    // Anti-Cheat (server/game/anticheat.js). Auf dem Trainingsplatz aus (Zielfiguren stehen still).
    this.anticheat = new AntiCheat({
      mode: this.mode === 'training' ? 'off' : opts.anticheat || 'on',
      log: this.log,
      roomId: this.id,
      kick: (p, reason) => this.pendingKicks.push({ p, reason }),
      report: (p, r) => this.db?.anticheatReport?.({
        roomId: this.id, map: this.map.id, mode: this.mode, accountId: p.account?.id || null, name: p.name, ...r,
      }),
    });
    this.pendingKicks = []; // Rauswürfe erst zwischen zwei Schritten ausführen (nicht mitten im Schuss)
  }

  // Private Lobby: Code-Raum im Mehrspieler. Startet nur auf Wunsch der gastgebenden Person (oder wenn voll).
  get isPrivate() {
    return this.mode === 'multi' && !!this.code;
  }

  // ---------- Verwaltung ----------

  get humans() {
    return [...this.players.values()].filter((p) => !p.isBot);
  }

  get connectedHumans() {
    return [...this.players.values()].filter((p) => !p.isBot && p.connected);
  }

  // Können n Menschen (gemeinsam eine Party mit Schlüssel party, sonst allein) noch beitreten?
  // Duo/Squad: Die Party muss geschlossen in ein Team passen.
  canJoin(n = 1, party = null) {
    if (this.state !== 'lobby' && this.state !== 'countdown') return false;
    const humans = this.humans;
    if (humans.length + n > this.maxPlayers) return false;
    if (this.teamSize <= 1 || n <= 0) return true;
    const list = [...humans, ...Array.from({ length: n }, () => ({ party: n > 1 ? party ?? '__group' : null }))];
    return arrangeTeams(list, this.teamSize, this.maxPlayers / this.teamSize) !== null;
  }

  // Team-Nummern der Menschen in Beitrittsreihenfolge (Partys zusammen, siehe arrangeTeams)
  humanTeams(humans = this.humans) {
    return arrangeTeams(humans, this.teamSize, Math.max(1, Math.floor(this.maxPlayers / this.teamSize)))
      || humans.map((_, i) => teamForIndex(i, this.teamSize));
  }

  createPlayer({ name, character, isBot, socketId }) {
    const id = this.nextId++;
    const stats = characterStats(character);
    const p = {
      id, name, character, isBot, socketId: socketId || null, connected: !isBot,
      x: 0, y: 0, z: 0, vx: 0, vz: 0, vy: 0, onGround: false, gliding: false, moving: false, sprinting: false,
      jumpHeld: false, airJumps: 0, fallTop: null, fallDrop: 0,
      yaw: 0, pitch: 0, hp: stats.hp, maxHp: stats.hp, armor: 0, alive: true, stats,
      slots: emptySlots(stats), active: 0, cooldown: 0, bloom: 0,
      // Granaten [Spreng, Rauch], bereitgehaltene Art (0 = keine, 1 = Spreng, 2 = Rauch), Wurfpause
      gren: [0, 0], grenHold: 0, grenHoldT: 0, grenLet: 0, throwCd: 0, reload: null,
      // Ausrüstung: Weste und Helm (Stufe 0–3), Heil-Items [Verband, Medikit, Schildtrank], laufende Heilung
      vest: 0, helmet: 0, heals: [0, 0, 0], heal: null,
      bp: 0, // Rucksack (Stufe 0–3): wie viel Munition und Heilung man tragen kann
      queue: [], tokens: 3, lastSeq: -1, lastQueuedSeq: -1, lastInputAt: 0, prevKeys: 0,
      kills: 0, damage: 0, place: 0, killedBy: null, zoneAcc: 0, fireAcc: 0, brain: null,
      hist: [], viewT: null, vehicle: null, seat: 0, leanUntil: 0,
      // Team (beim Partiestart vergeben; bis dahin eigenes Team), Niederschlagen und Wiederbeleben
      team: id, downed: false, downedBy: null, downCause: null, reviving: null, reviveT: 0, revivedBy: null,
      // Statistik und Fortschritt (Kopftreffer, Wiederbelebungen, weitester Abschuss, Abschüsse je Waffe)
      headshots: 0, revives: 0, longestKill: 0, weaponKills: {}, killer: null,
      skins: { character: DEFAULT_CHARACTER_SKIN, weapon: DEFAULT_WEAPON_SKIN }, level: 0,
      // Fähigkeit der Figur (shared/abilities.js), Seilrutsche/Sprungpad (shared/traversal.js), Funkturm
      ability: CHARACTER_ABILITY[character] || null, abCd: 0, abHeld: false, dashT: 0, dashX: 0, dashZ: 0, veilUntil: 0,
      useHeld: false, zip: 0, zipT: 0, zipDir: 0, zipCd: 0, padSafe: false,
      recalling: null, recalled: false,
    };
    this.players.set(id, p);
    return p;
  }

  uniqueName(name) {
    const names = new Set([...this.players.values()].map((p) => p.name.toLowerCase()));
    if (!names.has(name.toLowerCase())) return name;
    for (let i = 2; i < 100; i++) {
      const candidate = `${name.slice(0, 13)}(${i})`;
      if (!names.has(candidate.toLowerCase())) return candidate;
    }
    return `${name.slice(0, 10)}${Math.floor(Math.random() * 999)}`;
  }

  // account = { id, name } bei angemeldeten Spielern (Rangliste), sonst null (Gast)
  // account = { id, name } bei angemeldeten Spielern (Rangliste), sonst null (Gast)
  // party = Schlüssel der Party (gleiche Schlüssel kommen ins selbe Team), null = allein
  // loadout = { level, skins } aus der Datenbank (nur Konten; geprüft in server/progress.js)
  addHuman(socketId, name, character, account = null, party = null, loadout = null) {
    const p = this.createPlayer({ name: this.uniqueName(name), character, isBot: false, socketId });
    p.account = account;
    p.party = party;
    if (loadout?.skins) p.skins = { ...loadout.skins };
    p.level = loadout?.level || 0;
    this.bySocket.set(socketId, p);
    if (this.hostId === null) this.hostId = p.id;
    this.lobbyDirty = true;
    if (this.mode === 'training') {
      this.beginCountdown(1);
    } else if (this.mode === 'single') {
      this.beginCountdown(3);
    } else if (this.humans.length >= this.maxPlayers && this.state === 'lobby') {
      this.beginCountdown(5);
    }
    return p;
  }

  removeHuman(socketId, reason = 'leave') {
    const p = this.bySocket.get(socketId);
    if (!p) return;
    this.bySocket.delete(socketId);
    p.connected = false;
    p.socketId = null;
    if (this.state === 'lobby' || this.state === 'countdown') {
      this.players.delete(p.id);
      if (this.hostId === p.id) {
        const next = this.humans[0];
        this.hostId = next ? next.id : null;
      }
      this.lobbyDirty = true;
    } else if (this.state === 'playing' && p.alive) {
      // Wer in der Siegeszeitlupe geht, hat trotzdem gewonnen: Partie sofort beenden
      if (this.finale) this.endMatch(this.finale.winner);
      else this.eliminate(p, null, reason === 'disconnect' ? 'disconnect' : 'leave');
    }
    if (this.connectedHumans.length === 0 && this.state !== 'closed') {
      this.close(`no connected players left (${reason})`);
    }
  }

  startNow(socketId) {
    const p = this.bySocket.get(socketId);
    if (!p || p.id !== this.hostId) return false;
    if (this.state !== 'lobby') return false;
    this.beginCountdown(3);
    return true;
  }

  beginCountdown(seconds) {
    if (this.state !== 'lobby') return;
    this.state = 'countdown';
    this.countdown = seconds;
    this.lobbyDirty = true;
  }

  close(reason) {
    if (this.state === 'closed') return;
    this.state = 'closed';
    this.log.info?.(`[Raum ${this.id}] geschlossen: ${reason}`);
    // Partie ohne Ende (alle gegangen): Aufnahme verwerfen
    if (this.recorder) {
      this.recorder.abort();
      this.recorder = null;
    }
    for (const p of this.players.values()) {
      if (p.socketId) {
        this.transport.toSocket(p.socketId, 'roomClosed', { reason });
        this.transport.leaveRoom(p.socketId, this.id);
      }
    }
    this.bySocket.clear();
  }

  lobbyInfo() {
    const humans = this.humans;
    const teams = this.humanTeams(humans);
    // Partys in der Lobby durchnummerieren (gleiche Nummer = gleiche Party, 0 = allein)
    const parties = new Map();
    for (const p of humans) if (p.party != null && !parties.has(p.party)) parties.set(p.party, parties.size + 1);
    const partyIndex = (p) => (p.party != null && humans.filter((q) => q.party === p.party).length > 1 ? parties.get(p.party) : 0);
    return {
      room: this.id,
      code: this.code,
      mode: this.mode,
      map: this.map.id,
      team: this.teamSize,
      view: this.view,
      ranked: this.ranked,
      event: this.event,
      state: this.state,
      countdown: Math.ceil(this.countdown),
      lobbyTimer: Math.ceil(Math.max(0, this.lobbyTimer)),
      private: this.isPrivate,
      hostId: this.hostId,
      max: this.maxPlayers,
      humans: humans.length,
      bots: this.fillBots ? Math.max(0, this.maxPlayers - humans.length) : 0,
      // Menschen bilden in Beitrittsreihenfolge die ersten Teams (Partys zusammen), KI füllt den Rest
      players: humans.map((p, i) => ({ id: p.id, name: p.name, character: p.character, team: teams[i], party: partyIndex(p), lvl: p.level || 0 })),
    };
  }

  // Private Lobby: Karte und Modus ändern (nur die gastgebende Person, nur vor dem Start)
  configure(socketId, opts) {
    const p = this.bySocket.get(socketId);
    if (!p || p.id !== this.hostId) return { ok: false, error: 'Only the host can change the match.' };
    if (!this.isPrivate || this.state !== 'lobby') return { ok: false, error: 'The match can no longer be changed.' };
    const data = opts && typeof opts === 'object' ? opts : {};
    const map = getMap(sanitizeMap(data.map));
    // Event-Modus: private Lobbys können jeden Modus jederzeit spielen (fehlt das Feld, bleibt er)
    const event = 'event' in data ? sanitizeEvent(data.event) : this.event;
    const team = event === 'tdm' ? TDM.teamSize : sanitizeTeamSize(data.team);
    const max = event === 'tdm' ? TDM.teamSize * TDM.teams : teamPlayerCount(map.maxPlayers, team);
    const humans = this.humans;
    if (humans.length > max) return { ok: false, error: `${map.name} has room for ${max} players in this mode.` };
    if (team > 1 && !arrangeTeams(humans, team, max / team)) return { ok: false, error: 'A party in this lobby is too big for this mode.' };
    this.map = map;
    this.event = event;
    this.teamSize = team;
    this.maxPlayers = max;
    this.lobbyDirty = true;
    return { ok: true };
  }

  // ---------- Chat und Markierungen ----------

  // Chat: in der Lobby an alle, in der Partie ans eigene Team (Solo und nach dem Ende an alle)
  chat(socketId, raw) {
    const p = this.bySocket.get(socketId);
    if (!p) return false;
    const text = sanitizeChat(raw);
    if (!text) return false;
    p.chatBucket ??= new TokenBucket(CHAT_BURST, CHAT_REFILL, this.now);
    if (!p.chatBucket.take()) {
      this.transport.toSocket(socketId, 'chat', { ch: 'sys', text: 'You are sending messages too fast.' });
      return false;
    }
    let ch = 'all';
    if (this.state === 'lobby' || this.state === 'countdown') ch = 'lobby';
    else if (this.state === 'playing' && this.teamSize > 1) ch = 'team';
    const msg = { ch, id: p.id, name: p.name, text };
    for (const q of this.connectedHumans) {
      if (ch === 'team' && q.team !== p.team) continue;
      this.transport.toSocket(q.socketId, 'chat', msg);
    }
    return true;
  }

  // Markierung (Ping) ans eigene Team: { k: Art, t: Ziel-ID (Gegner, Beute, Fahrzeug), x, y, z: Ort }.
  // Gegner, Beute und Fahrzeuge nimmt der Server an ihrer echten Stelle, nur der Ort kommt vom Client.
  mark(socketId, raw) {
    const p = this.bySocket.get(socketId);
    if (!p || this.state !== 'playing' || !p.alive || this.teamSize <= 1) return null;
    const data = raw && typeof raw === 'object' ? raw : {};
    const k = PING_KINDS.includes(data.k) ? data.k : null;
    if (!k) return null;
    const target = Number.isInteger(data.t) ? data.t : 0;
    let x;
    let y;
    let z;
    if (k === 'enemy') {
      const t = this.players.get(target);
      if (!t || !t.alive || t.team === p.team) return null;
      ({ x, y, z } = t);
      y += 1;
    } else if (k === 'loot') {
      const it = this.loot.get(target);
      if (!it) return null;
      ({ x, y, z } = it);
    } else if (k === 'vehicle') {
      const v = this.vehicles.get(target);
      if (!v || v.dead) return null;
      ({ x, y, z } = v);
    } else {
      const half = this.map.half * 1.2;
      const ok = (n, lim) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= lim;
      if (!ok(data.x, half) || !ok(data.z, half) || !ok(data.y, 600)) return null;
      ({ x, y, z } = data);
    }
    if (Math.hypot(x - p.x, z - p.z) > PING_RANGE + 30) return null;
    p.markBucket ??= new TokenBucket(PING_BURST, PING_REFILL, this.now);
    if (!p.markBucket.take()) return null;
    const msg = { m: this.nextMarkId++, k, by: p.id, t: k === 'go' ? 0 : target, x: r2(x), y: r2(y), z: r2(z) };
    // KI im Team läuft zu einem markierten Ort (Bot.js planFollow)
    if (k === 'go') this.teamPings.set(p.team, { x, z, until: this.time + PING_SECONDS.go });
    for (const q of this.connectedHumans) {
      if (q !== p && q.team === p.team) this.transport.toSocket(q.socketId, 'mark', msg);
    }
    return msg;
  }

  // ---------- Eingaben ----------

  queueInput(socketId, input) {
    const p = this.bySocket.get(socketId);
    if (!p) return;
    if (input.s <= p.lastQueuedSeq) return; // Duplikate/alte Pakete verwerfen
    p.lastQueuedSeq = input.s;
    p.lastInputAt = this.time;
    if (this.state !== 'playing' || !p.alive) {
      p.lastSeq = input.s;
      return;
    }
    this.anticheat.onInput(p, this.time);
    p.queue.push(input);
    if (p.queue.length > MAX_QUEUE) {
      const dropped = p.queue.shift();
      p.lastSeq = dropped.s;
    }
  }

  // ---------- Hauptschleife ----------

  tick(dt = TICK_DT) {
    this.tickCount++;
    if (this.pendingKicks.length) this.runKicks();
    switch (this.state) {
      case 'lobby':
        this.lobbyAge += dt;
        if (this.isPrivate) {
          // Private Lobby: kein Startzähler, die gastgebende Person startet
          if (this.lobbyAge > PRIVATE_LOBBY_SECONDS) {
            this.close('the private lobby was open for too long');
            break;
          }
        } else if (this.mode === 'multi' && this.humans.length > 0) {
          this.lobbyTimer -= dt;
          if (this.lobbyTimer <= 0) this.beginCountdown(3);
        }
        this.broadcastLobby();
        break;
      case 'countdown':
        this.countdown -= dt;
        if (this.countdown <= 0) this.startMatch();
        else this.broadcastLobby();
        break;
      case 'playing':
        this.tickPlaying(dt);
        break;
      case 'ended':
        this.endTimer -= dt;
        if (this.endTimer <= 0) this.close('match over');
        break;
      default:
        break;
    }
  }

  // Vom Anti-Cheat gemeldete Personen aus der Partie nehmen (sie scheiden aus, Partie zählt für sie nicht)
  runKicks() {
    const list = this.pendingKicks;
    this.pendingKicks = [];
    for (const { p, reason } of list) {
      const sid = p.socketId;
      if (!sid || this.bySocket.get(sid) !== p) continue;
      this.transport.toSocket(sid, 'roomClosed', { reason: `removed by the anti-cheat: ${reason}`, cheat: true });
      this.transport.leaveRoom?.(sid, this.id);
      this.removeHuman(sid, 'cheat');
      if (this.state === 'closed') return;
    }
  }

  broadcastLobby() {
    if (this.lobbyDirty || this.tickCount % 15 === 0) {
      this.lobbyDirty = false;
      this.transport.toRoom(this.id, 'lobby', this.lobbyInfo());
    }
  }

  startMatch() {
    this.world = createWorld(this.seed, this.map.id);
    this.zone = new Zone(mulberry32(this.seed ^ 0x2545f491), this.map.zone.phases, this.map.zone.move, this.map);
    this.time = 0;
    this.startedAt = new Date();

    // Mit KI-Gegnern auffüllen
    if (this.fillBots) {
      const used = new Set([...this.players.values()].map((p) => p.name));
      const names = BOT_NAMES.filter((n) => !used.has(n));
      while (this.players.size < this.maxPlayers) {
        const name = names.length ? names.splice(Math.floor(this.rand() * names.length), 1)[0] : `Bot${this.nextId}`;
        const bot = this.createPlayer({ name, character: pick(this.rand, CHARACTER_IDS), isBot: true });
        // Skins der KI unabhängig vom Startwert der Partie (der Ablauf der Partie bleibt gleich)
        bot.skins = randomBotSkins(Math.random);
        bot.brain = new BotBrain(this, bot, mulberry32(this.seed + bot.id * 7919));
      }
    }

    // Trainingsplatz: Zielfiguren statt KI, kein Drache, alle stehen gleich am Startpunkt (server/game/training.js)
    const training = this.mode === 'training';
    if (training) addTrainingTargets(this);
    // Team Deathmatch: kein Drache, Start am Boden in der Arena mit fester Ausrüstung (server/game/events.js)
    const tdm = this.event === 'tdm';

    this.assignTeams();

    // Alle starten auf dem Drachen, der in gerader Linie über die Karte fliegt (Leertaste: abspringen)
    this.dragon = training || tdm ? null : createDragonRoute(mulberry32(this.seed ^ 0x6d2b79f5), this.map.half, this.map.dragon?.offset);
    this.shinkansen = training ? null : shinkansenSchedule(this.seed, this.world);
    // Schnelle Karten: alle starten mit einer Pistole im zweiten Feld; Sniper Showdown und Rocket Mayhem
    // mit der Waffe des Events
    const evStart = eventStartWeapon(this.event);
    const startWeapon = evStart ? evStart.w : this.map.fast?.startWeapon;
    const startRarity = evStart ? evStart.r : 0;
    const seat = training || tdm ? null : dragonAt(this.dragon, 0);
    if (training) placeTrainingPlayers(this);
    else if (tdm) {
      setupTdmArena(this);
      for (const p of this.players.values()) {
        giveTdmLoadout(this, p);
        placeTdmPlayer(this, p);
        p.protectUntil = TDM.protect;
      }
    } else for (const p of this.players.values()) {
      p.x = seat.x;
      p.y = seat.y;
      p.z = seat.z;
      p.vx = p.vz = p.vy = 0;
      p.riding = true;
      p.gliding = true; // wie im Gleitflug: nicht treffbar, keine Beute, kein Zonenschaden
      p.jumpChute = false;
      p.onGround = false;
      p.yaw = dragonYaw(this.dragon);
      p.lastInputAt = 0;
      if (startWeapon && !p.slots[1]) p.slots[1] = { w: startWeapon, r: startRarity, ammo: BASE_WEAPONS[startWeapon].ammoPickup };
    }

    this.rockets = [];
    this.rocketsSpawned = 0;
    this.grenades = [];
    this.smokes = [];
    this.domes = [];
    this.scans = [];
    this.beaconsUsed = new Set();
    if (training) spawnTrainingRacks(this);
    else this.spawnLoot();
    this.spawnVehicles();
    this.airdrops = [];
    this.airdropsLeft = training || tdm ? 0 : airdropCount(this.map); // Trainingsplatz und TDM: keine Versorgungskisten
    this.nextAirdropAt = this.map.fast ? AIRDROP.firstFast : AIRDROP.first;
    this.airdropRand = mulberry32(this.seed ^ 0xa1d409);
    this.boxes = new Map();
    this.boxesAdded = [];
    this.boxesRemoved = [];
    // Rote Zone: nicht auf dem Trainingsplatz und nicht im Team Deathmatch
    this.redZone = null;
    this.redZoneCount = 0;
    this.redZoneRand = redZoneRand(this.seed);
    this.nextRedZoneAt = training || tdm ? Infinity : RED_ZONE.first * (this.map.fast ? 0.6 : 1) + this.redZoneRand() * 20;
    this.state = 'playing';

    // Ranked: Einsatz sofort zahlen (shared/ranked.js); wer jetzt geht, hat ihn verloren
    if (this.ranked) {
      for (const p of this.players.values()) {
        if (p.isBot || !p.account) continue;
        try {
          p.stake = this.db?.rankedStake?.(p.account.id) || null;
        } catch (err) {
          this.log.error?.(`[Raum ${this.id}] Ranked-Einsatz fehlgeschlagen: ${err.message}`);
          p.stake = null;
        }
      }
    }

    const roster = [...this.players.values()].map((p) => ({
      id: p.id, name: p.name, character: p.character, bot: p.isBot, team: p.team,
      skin: [p.skins.character, p.skins.weapon], lvl: p.level || 0,
    }));
    const loot = [...this.loot.values()].map(serializeLoot);
    const humanCount = this.humans.length;
    const start = {
      seed: this.seed,
      map: this.map.id,
      room: this.id,
      mode: this.mode,
      players: roster,
      loot,
      zone: this.zone.serialize(),
      dragon: this.dragon,
      vehicles: [...this.vehicles.values()].map((v) => serializeVehicle(v)),
      humans: humanCount,
      max: this.maxPlayers,
      team: this.teamSize,
      teams: this.teamCount,
      view: this.view,
      cond: this.conditions,
      ranked: this.ranked,
      event: this.event,
      tdm: this.tdm ? tdmInfo(this) : null,
    };
    // Replay: ganze Partie aufnehmen (nicht auf dem Trainingsplatz)
    if (this.replays && !training && humanCount > 0) {
      this.recorder = this.replays.start({ ...start, you: 0, stake: null });
      if (this.recorder) start.replay = this.recorder.id;
    }
    for (const p of this.players.values()) {
      if (!p.socketId) continue;
      this.transport.toSocket(p.socketId, 'matchStart', {
        ...start,
        you: p.id,
        yaw: tdm ? r3(p.yaw) : undefined, // Team Deathmatch: Blick zur Arenamitte
        stake: p.stake ? { entry: p.stake.entry, before: p.stake.before, after: p.stake.after, season: p.stake.season } : null,
      });
    }
    this.log.info?.(`[Raum ${this.id}] Partie gestartet: ${humanCount} Mensch(en), ${this.players.size - humanCount} KI`);
  }

  // Teams bilden: zuerst die Menschen in Beitrittsreihenfolge (Partys zusammen), dann füllt die KI die
  // freien Plätze von vorn auf (Solo: jeder für sich)
  assignTeams() {
    this.teams = new Map();
    const all = [...this.players.values()];
    const humans = all.filter((p) => !p.isBot);
    const size = this.teamSize;
    const teamCount = Math.max(1, Math.ceil(all.length / size));
    const arranged = arrangeTeams(humans, size, teamCount) || humans.map((_, i) => teamForIndex(i, size));
    const used = new Map();
    humans.forEach((p, i) => {
      p.team = arranged[i];
      used.set(p.team, (used.get(p.team) || 0) + 1);
    });
    let t = 1;
    for (const p of all) {
      if (!p.isBot) continue;
      while ((used.get(t) || 0) >= size) t++;
      p.team = t;
      used.set(t, (used.get(t) || 0) + 1);
    }
    for (const p of [...all].sort((a, b) => a.team - b.team)) {
      if (!this.teams.has(p.team)) this.teams.set(p.team, []);
      this.teams.get(p.team).push(p);
    }
    this.teamCount = this.teams.size;
  }

  // Mitglieder eines Teams (vor dem Partiestart: Spieler mit dieser Nummer)
  teamOf(team) {
    return this.teams.get(team) || [...this.players.values()].filter((p) => p.team === team);
  }

  // Teams mit mindestens einer lebenden Figur
  aliveTeamCount() {
    const alive = new Set();
    for (const p of this.players.values()) if (p.alive) alive.add(p.team);
    return alive.size;
  }

  // Erste stehende Figur des Teams, Menschen zuerst (KI im Team folgt ihr)
  teamLeader(team) {
    let best = null;
    for (const m of this.teamOf(team)) {
      if (!m.alive || m.downed) continue;
      if (!best || (!m.isBot && best.isBot)) best = m;
    }
    return best;
  }

  spawnLoot() {
    const chance = { district: 1, center: 1, tower: 1, shrine: 0.9, house: 0.85, crate: 0.8, well: 0.6, open: 0.45 };
    let weapons = 0;
    const fast = this.map.fast;
    for (const spot of this.world.lootSpots) {
      if (this.rand() > (chance[spot.kind] ?? 0.5) * (fast?.lootChance ?? 1)) continue;
      const type = pickWeighted(this.rand, LOOT_WEIGHTS);
      if (type === 'weapon') {
        weapons++;
        const rich = spot.kind === 'center' || spot.kind === 'tower' || (fast?.richLoot && this.rand() < 0.5);
        this.addLoot({ t: 'weapon', ...this.randomWeapon(rich), x: spot.x, y: spot.y, z: spot.z }, false);
      } else if (type === 'vest' || type === 'helmet') {
        const rich = spot.kind === 'center' || spot.kind === 'tower' || (fast?.richLoot && this.rand() < 0.5);
        this.addLoot({ t: type, r: pickWeighted(this.rand, rich ? TIER_WEIGHTS_RICH : TIER_WEIGHTS), x: spot.x, z: spot.z }, false);
      } else if (type === 'backpack') {
        const rich = spot.kind === 'center' || spot.kind === 'tower' || (fast?.richLoot && this.rand() < 0.5);
        this.addLoot({ t: type, r: pickWeighted(this.rand, rich ? BACKPACK_WEIGHTS_RICH : BACKPACK_WEIGHTS), x: spot.x, y: spot.y, z: spot.z }, false);
      } else if (type === 'attach') {
        this.addLoot({ t: type, r: pickWeighted(this.rand, ATTACH_WEIGHTS), x: spot.x, y: spot.y, z: spot.z }, false);
      } else {
        this.addLoot({ t: type, x: spot.x, y: spot.y, z: spot.z }, false);
      }
    }
    // Mindestens zwei Waffen pro Teilnehmer garantieren
    const spots = this.world.lootSpots;
    while (weapons < this.players.size * 2 && spots.length) {
      const s = spots[Math.floor(this.rand() * spots.length)];
      this.addLoot({ t: 'weapon', ...this.randomWeapon(false), x: s.x + randRange(this.rand, -0.8, 0.8), y: s.y, z: s.z + randRange(this.rand, -0.8, 0.8) }, false);
      weapons++;
    }
  }

  // Fahrzeuge der Karte aufstellen (eigener Zufallsstrom: Welt und Beute bleiben für jeden Seed gleich)
  spawnVehicles() {
    this.vehicles.clear();
    const counts = this.map.vehicles;
    if (!counts) {
      this.vehicleList = [];
      return;
    }
    const rand = mulberry32(this.seed ^ 0x7e41c1e5);
    const streets = this.map.kind === 'city' ? {
      lines: STREET_LINES,
      width: streetWidth,
      // Hochbahnstraße (Stützen auf der Fahrbahn) auslassen
      skipLine: (line, axis) => axis === 0 && Math.abs(line - RAIL.x) < 1,
      // Nicht auf Brücken, nicht im Schreinpark
      skipPoint: (x, z) => Math.abs(z - riverZ(x)) < RIVER.half + RIVER.bank + 6
        || (x > PARK.x0 - 4 && x < PARK.x1 + 4 && z > PARK.z0 - 4 && z < PARK.z1 + 4),
    } : null;
    let id = 1;
    for (const spot of placeVehicles(this.world, rand, counts, streets)) {
      const v = createVehicle(id++, spot.type, spot.x, spot.y, spot.z, spot.h);
      this.vehicles.set(v.id, v);
    }
    this.vehicleList = [...this.vehicles.values()];
  }

  // Waffentyp und Seltenheit getrennt würfeln; besondere Orte (Zentrum, Türme) liefern Besseres.
  // Die Panzerfaust (nur legendär) ist selten: kleines Gewicht und höchstens rocketLimit() Stück je Partie.
  randomWeapon(rich) {
    // Sniper Showdown und Rocket Mayhem: nur die Waffen des Events
    const ev = eventWeapon(this.event, this.rand, rich);
    if (ev) return { w: ev.w, r: clampRarity(ev.w, ev.r) };
    const rocketOk = (this.rocketsSpawned || 0) < this.rocketLimit();
    let w = pickWeighted(this.rand, rich
      ? [['rifle', 18], ['dmr', 12], ['sniper', 10], ['lmg', 10], ['shotgun', 12], ['autoshotgun', 10], ['smg', 12], ['revolver', 10], ['pistol', 6], ['rocket', ROCKET_WEIGHT_RICH]]
      : [['pistol', 20], ['revolver', 12], ['smg', 16], ['shotgun', 14], ['autoshotgun', 7], ['rifle', 13], ['lmg', 6], ['dmr', 7], ['sniper', 5], ['rocket', ROCKET_WEIGHT]]);
    if (w === 'rocket') {
      if (rocketOk) {
        this.rocketsSpawned = (this.rocketsSpawned || 0) + 1;
        return { w, r: 3 };
      }
      w = rich ? 'rifle' : 'pistol'; // Grenze erreicht: stattdessen eine gewöhnliche Waffe
    }
    const r = pickWeighted(this.rand, rich ? RARITY_WEIGHTS_RICH : RARITY_WEIGHTS);
    return { w, r: clampRarity(w, r) };
  }

  // Höchstzahl Panzerfäuste als Bodenbeute je Partie (Annahme): Kirschhof 2, Bergtal 3, Tokio 6
  rocketLimit() {
    return Math.max(1, Math.round(this.players.size / 16));
  }

  addLoot(item, announce = true) {
    const id = this.nextLootId++;
    // Immer dieselbe Objektform mit Kommazahl-Feldern: autoPickups läuft je Tick über alle Beute,
    // wechselnde Formen (ganze/gebrochene Höhen, fehlende Felder) bremsen es sonst stark aus.
    // m: Aufsätze einer Waffe (Bitfeld, shared/attachments.js)
    const it = { id, t: item.t, w: null, r: 0, a: 0, m: 0, x: 0.5, y: 0.5, z: 0.5 };
    it.x = item.x;
    it.z = item.z;
    if (it.t === 'weapon') {
      it.w = item.w;
      it.r = clampRarity(item.w, item.r);
      it.a = typeof item.a === 'number' ? item.a : BASE_WEAPONS[item.w].ammoPickup;
      it.m = cleanAttach(item.w, item.m | 0);
    } else if (it.t === 'backpack') {
      it.r = Math.max(1, Math.min(GEAR_TIERS, item.r | 0));
    } else if (it.t === 'attach') {
      it.r = Math.max(1, Math.min(ATTACH_IDS.length - 1, item.r | 0));
    } else if (it.t === 'frag' || it.t === 'smoke') {
      it.a = typeof item.a === 'number' ? item.a : GRENADE_PICKUP[GRENADE_KINDS.indexOf(it.t)];
    } else if (it.t === 'vest' || it.t === 'helmet') {
      it.r = Math.max(1, Math.min(GEAR_TIERS, item.r | 0));
      // Weste: gespeicherter Schild (neue Westen sind voll, abgelegte behalten ihren Rest)
      if (it.t === 'vest') it.a = typeof item.a === 'number' ? Math.max(0, Math.min(vestShield(it.r), Math.ceil(item.a))) : vestShield(it.r);
    } else if (HEALS[it.t]) {
      it.a = typeof item.a === 'number' ? item.a : HEALS[it.t].pickup;
    }
    it.y = typeof item.y === 'number' ? item.y : this.world.heightAt(it.x, it.z);
    this.loot.set(id, it);
    if (announce) this.lootAdded.push(serializeLoot(it));
    return it;
  }

  removeLoot(id) {
    if (this.loot.delete(id)) this.lootRemoved.push(id);
  }

  // Abgelegte Weste bzw. abgelegter Helm fällt hinter die Figur
  dropGear(p, t, r, shield) {
    const a = p.yaw + Math.PI + (t === 'vest' ? 0.5 : -0.5);
    this.addLoot({ t, r, a: shield, x: p.x - Math.sin(a) * 0.9, z: p.z - Math.cos(a) * 0.9 });
  }

  // Schrittweite der Physik: in der Siegeszeitlupe verlangsamt. Die Partiezeit (this.time)
  // läuft weiter in Echtzeit, damit Snapshots, Lag-Ausgleich und Drachenroute stimmen.
  get simScale() {
    return this.finale ? FINALE_TIME_SCALE : 1;
  }

  tickPlaying(dt) {
    this.time += dt;
    this.diedThisTick.length = 0;
    const sdt = dt * this.simScale;

    for (const p of this.players.values()) {
      if (!p.alive) continue;
      if (p.isBot) {
        if (!p.brain) continue; // Zielfiguren auf dem Trainingsplatz (bewegt in tickTraining)
        let input;
        try {
          input = p.brain.think(sdt);
        } catch (err) {
          this.log.error?.(`[Raum ${this.id}] KI-Fehler: ${err.message}`);
          input = { k: 0, y: p.yaw, p: 0, w: -1 };
        }
        this.applyInput(p, input, sdt);
      } else {
        this.processHuman(p, sdt);
        if (p.alive) this.anticheat.onMove(p, sdt, !!(p.riding || p.vehicle || p.gliding || p.justMoved));
        p.justMoved = false;
      }
    }

    if (this.state !== 'playing') return;

    if (this.vehicles.size) this.updateVehicles(sdt);
    if (this.state !== 'playing') return;
    if (this.rockets.length) this.updateRockets(sdt);
    if (this.state !== 'playing') return;
    if (this.grenades.length) this.updateGrenades(sdt);
    if (this.state !== 'playing') return;
    if (this.smokes.length) this.smokes = this.smokes.filter((c) => this.time - c.t0 < SMOKE.life);
    if (this.domes.length) this.domes = this.domes.filter((d) => d.until > this.time);
    if (this.scans.length) this.scans = this.scans.filter((c) => c.until > this.time);
    if (this.teamSize > 1) this.updateTeams(sdt);
    if (this.state !== 'playing') return;
    if (this.teamSize > 1) this.updateRecalls(sdt);

    if (this.mode === 'training') tickTraining(this, sdt);
    this.recordHistory();
    this.zone.update(sdt);
    const dps = this.zone.dps;
    for (const p of this.players.values()) {
      if (!p.alive || dropShielded(p) || this.finale) continue;
      if (this.zone.isOutside(p.x, p.z)) {
        p.zoneAcc += dps * dt;
        if (p.zoneAcc >= 1) {
          const dmg = Math.floor(p.zoneAcc);
          p.zoneAcc -= dmg;
          p.hp -= dmg;
          if (p.hp <= 0) this.hpDepleted(p, null, 'zone');
        }
      } else {
        p.zoneAcc = 0;
      }
    }
    this.updateAirdrops();
    this.updateRedZone(dt);
    if (this.state !== 'playing') return;
    if (this.world.fires?.length) this.tickFires(dt);
    if (this.shinkansen) this.tickShinkansen();
    if (this.state !== 'playing') return;

    this.autoPickups();
    if (this.finale) {
      this.finale.left -= dt;
      if (this.finale.left <= 0) {
        this.endMatch(this.finale.winner);
        return;
      }
    } else if (this.event === 'tdm') tickTdm(this);
    else if (this.mode !== 'training') this.checkEnd();

    if (this.state === 'playing' && this.tickCount % SNAPSHOT_EVERY_TICKS === 0) this.sendSnapshot();
  }

  processHuman(p, dt) {
    p.tokens = Math.min(p.tokens + 1, MAX_TOKENS);
    let processed = 0;
    while (p.queue.length && p.tokens >= 1 && p.alive) {
      const inp = p.queue.shift();
      p.tokens -= 1;
      this.anticheat.onLook(p, inp.y, inp.p, this.time);
      this.applyInput(p, inp, TICK_DT * this.simScale);
      p.lastSeq = inp.s;
      processed++;
    }
    if (!processed && p.alive && this.time - p.lastInputAt > IDLE_AFTER) {
      // Keine Eingaben (Lag/Tab im Hintergrund): Physik trotzdem weiterlaufen lassen. Eine bereitgehaltene
      // Granate bleibt in der Hand (sonst würde eine Verzögerung sie ungewollt werfen).
      this.applyInput(p, { k: p.prevKeys & (KEY.FRAG | KEY.SMOKE), y: p.yaw, p: p.pitch, w: -1 }, dt);
    }
  }

  applyInput(p, inp, dt) {
    p.yaw = inp.y;
    p.viewT = typeof inp.v === 'number' ? inp.v : null;
    p.pitch = inp.p;
    if (p.riding) {
      this.ride(p, inp);
      return;
    }
    // Neu gedrückte Tasten (Aufnehmen, Ein- und Aussteigen reagieren nur auf den Tastendruck)
    const edge = inp.k & ~p.prevKeys;
    p.prevKeys = inp.k;
    p.aiming = (inp.k & KEY.AIM) !== 0 && !p.downed;
    p.throwCd = Math.max(0, p.throwCd - dt);
    if (p.downed || p.vehicle) p.grenHold = p.grenLet = 0; // bereitgehaltene Granate wird wieder eingesteckt
    if (p.downed) {
      if (p.reload) this.stopReload(p);
      if (p.heal) this.stopHeal(p);
      // Niedergeschlagen: nur kriechen (stepPlayer begrenzt die Tasten), kein Kampf, keine Beute, kein Fahrzeug
      stepPlayer(this.world, p, inp.k, inp.y, dt);
      if (this.vehicleList.length) pushOutOfVehicles(p, this.vehicleList);
      if (p.fallDrop > 0) this.applyFallDamage(p, p.fallDrop);
      return;
    }
    let switched = false;
    if (inp.w >= 0 && inp.w < p.slots.length && p.slots[inp.w] && inp.w !== p.active) {
      p.active = inp.w;
      p.bloom = 0;
      switched = true;
    }
    if (p.heal || inp.h) this.updateHeal(p, inp, dt, switched);
    if (p.vehicle) {
      if (p.abCd > 0) p.abCd = Math.max(0, p.abCd - dt); // Abklingzeit läuft auch im Fahrzeug weiter
      if (p.seat === 0) this.drive(p, inp.k, edge, dt);
      else this.passenger(p, inp.k, edge, dt);
      return;
    }
    // Wiederbeleben läuft, solange man stehen bleibt; Bewegen, Schießen oder erneutes Drücken bricht ab
    let useTaken = false;
    if (p.reviving && ((inp.k & REVIVE_CANCEL_KEYS) || (edge & KEY.USE))) {
      useTaken = (edge & KEY.USE) !== 0;
      this.cancelRevive(p);
    }
    // Funkturm: ebenso stehen bleiben
    if (p.recalling && ((inp.k & REVIVE_CANCEL_KEYS) || (edge & KEY.USE))) {
      useTaken = (edge & KEY.USE) !== 0;
      this.cancelRecall(p);
    }
    if ((edge & KEY.VEHICLE) && this.tryEnterVehicle(p)) return;
    // F ohne Fahrzeug in Reichweite (oder eigene Nahkampftaste): Katana-Hieb ohne Waffenwechsel
    // (direkt neben einem Fahrzeug, das voll ist, schlägt F nicht zu)
    const meleeAsked = (edge & KEY.MELEE) !== 0 || ((edge & KEY.VEHICLE) !== 0 && !this.vehicleNear(p));
    const airJumps = p.airJumps;
    // E bei einer niedergeschlagenen Person aus dem Team oder am Funkturm greift keine Seilrutsche
    const useOther = (edge & KEY.USE) && !useTaken && !p.gliding && (this.reviveTargetFor(p) || this.recallCandidate(p));
    stepPlayer(this.world, p, useOther ? inp.k & ~KEY.USE : inp.k, inp.y, dt);
    if (this.vehicleList.length) pushOutOfVehicles(p, this.vehicleList);
    if (p.airJumps > airJumps) this.fx.push({ k: 'dj', s: p.id });
    if (p.padUsed) this.fx.push({ k: 'jp', s: p.id });
    if (p.zipGrab) {
      useTaken = true; // E hat die Seilrutsche gegriffen, nicht aufgehoben
      this.fx.push({ k: 'zg', s: p.id });
    }
    if (p.abUsed) this.useAbility(p);
    if (p.fallDrop > 0) this.applyFallDamage(p, p.fallDrop);
    if (!p.alive) return;
    p.cooldown = Math.max(0, p.cooldown - dt);
    const held = p.slots[p.active];
    if (p.bloom) p.bloom = held ? decayBloom(weaponStats(held.w, held.r), p.bloom, dt) : 0;
    if (p.climbing) {
      // Klettern: beide Hände an der Wand. Kein Schuss, kein Zielen, kein Nachladen, keine Granate; nach dem
      // Klettern braucht die Hand CLIMB_REGRIP Sekunden zurück an die Waffe.
      p.aiming = false;
      p.grenHold = p.grenLet = 0;
      if (p.reload) this.stopReload(p);
      p.cooldown = Math.max(p.cooldown, CLIMB_REGRIP);
      return;
    }
    if ((edge & KEY.USE) && !p.gliding && !p.zip && !useTaken && !this.tryStartRevive(p) && !this.tryStartRecall(p) && !this.tryOpenAirdrop(p)
      && !(inp.b && this.takeFromBox(p, inp.b))) this.tryPickupWeapon(p);
    p.meleeCd = Math.max(0, (p.meleeCd || 0) - dt);
    if (meleeAsked && !p.gliding && !p.zip && !p.reviving && !p.grenHold && !p.heal && p.meleeCd <= 0) this.quickMelee(p);
    this.handleThrow(p, inp.k, dt);
    this.updateReload(p, dt);
    if ((edge & KEY.RELOAD) && !p.reviving) this.startReload(p);
    if ((inp.k & KEY.FIRE) && !p.gliding && !p.reviving && !p.grenHold && p.cooldown <= 0) this.fire(p);
  }

  // ---------- Heil-Items ----------

  // Heil-Item benutzen (Eingabe h = Index + 1): Es wirkt nach HEALS[…].time Sekunden. Laufen geht; Sprinten,
  // Schießen, Zielen, Nachladen, Granate, Waffenwechsel, Fahrzeug und dieselbe Taste noch einmal brechen ab.
  updateHeal(p, inp, dt, switched) {
    const want = inp.h ? inp.h - 1 : -1;
    if (p.heal) {
      const again = want === p.heal.i;
      if (again || switched || (inp.k & HEAL_CANCEL_KEYS) || !this.canHeal(p) || p.heals[p.heal.i] <= 0) {
        this.stopHeal(p);
        if (again) return;
      } else if (want >= 0) {
        this.stopHeal(p); // anderes Item gewählt: von vorn beginnen
      }
    }
    if (!p.heal && want >= 0) this.startHeal(p, want);
    const H = p.heal;
    if (!H) return;
    H.t += dt;
    if (H.t + 1e-6 < H.time) return;
    p.heals[H.i] -= 1;
    applyHeal(H.i, p);
    p.heal = null;
    this.fx.push({ k: 'hl', s: p.id, n: H.i, e: 1 });
  }

  canHeal(p) {
    return p.alive && !p.downed && !p.gliding && !p.riding && !p.climbing && !p.reviving && !(p.vehicle && p.seat === 0);
  }

  startHeal(p, i) {
    if (i < 0 || i >= HEAL_KINDS.length || p.heals[i] <= 0 || !this.canHeal(p) || !healUseful(i, p)) return false;
    if (p.reload) this.stopReload(p);
    p.grenHold = p.grenLet = 0;
    p.heal = { i, t: 0, time: healStats(i).time };
    this.fx.push({ k: 'hl', s: p.id, n: i, e: 0 });
    return true;
  }

  stopHeal(p) {
    if (!p.heal) return;
    this.fx.push({ k: 'hl', s: p.id, n: p.heal.i, e: 2 });
    p.heal = null;
  }

  // ---------- Nachladen ----------

  // Nachladen beginnen (Taste R oder Schuss mit leerem Magazin). Nicht im Gleitflug, am Steuer, niedergeschlagen
  // oder mit bereitgehaltener Granate.
  startReload(p) {
    const slot = p.slots[p.active];
    if (!slot || p.reload || p.gliding || p.downed || p.grenHold || (p.vehicle && p.seat === 0)) return false;
    const W = weaponStats(slot.w, slot.r, slot.att);
    if (W.type !== 'gun') return false;
    const mag = magOf(slot);
    if (!canReload(slot.w, mag, slot.ammo, slot.att)) return false;
    const n = reloadCount(slot.w, mag, slot.ammo, slot.att);
    const empty = mag === 0;
    const k = RARITY_MOD.reload[W.rarity];
    const shell = W.reloadStyle === 'shell';
    p.reload = {
      slot: p.active, t: 0, time: reloadTime(W, empty, n), n, empty, mag0: mag, shell,
      // Schrotflinte: Patrone i liegt im Rohr bei intro + (i + 0,7) · per (wie die Animation in reload.js)
      intro: shell ? 0.6 * W.reloadStart * k : 0, per: shell ? W.reload * k : 0,
    };
    p.bloom = 0;
    this.fx.push({ k: 'rd', s: p.id, e: empty ? 1 : 0, n });
    return true;
  }

  stopReload(p) {
    if (!p.reload) return;
    p.reload = null;
    this.fx.push({ k: 'rc', s: p.id });
  }

  // Läuft jeden Schritt: bricht ab bei Waffenwechsel, Gleitflug, Niederschlag, Steuer oder Granate;
  // am Ende ist das Magazin voll (Schrotflinte: Patrone für Patrone)
  updateReload(p, dt) {
    const R = p.reload;
    if (!R) return;
    const slot = p.slots[R.slot];
    if (!slot || p.active !== R.slot || p.downed || p.gliding || p.grenHold || (p.vehicle && p.seat === 0)) {
      this.stopReload(p);
      return;
    }
    R.t += dt;
    if (R.shell) {
      const loaded = Math.max(0, Math.min(R.n, Math.floor((R.t - R.intro) / R.per + 0.3)));
      slot.mag = Math.min(slot.ammo, R.mag0 + loaded);
    }
    if (R.t >= R.time - 1e-6) {
      slot.mag = Math.min(slot.ammo, R.mag0 + R.n);
      p.reload = null;
    }
  }

  // ---------- Granaten ----------

  // Granatentaste gedrückt halten = Granate bereithalten (der Client zeigt die Flugbahn), loslassen = werfen.
  // Erst wird der Stift gezogen und ausgeholt (THROW.cock): Wer früher loslässt, wirft danach. Die Granate
  // verlässt die Hand THROW.release nach Beginn des Wurfschwungs (passend zur Animation in der Ich-Sicht).
  // Solange eine Granate bereitgehalten wird, schießt man nicht.
  handleThrow(p, keys, dt) {
    if (p.grenHold) {
      const k = p.grenHold - 1;
      p.grenHoldT += dt;
      if (!p.grenLet) {
        if (keys & GRENADE_KEYS[k]) return;
        p.grenLet = Math.max(THROW.cock, p.grenHoldT) + THROW.release; // losgelassen: Wurfzeitpunkt
      }
      if (p.grenHoldT + 1e-6 < p.grenLet) return;
      p.grenHold = 0;
      p.grenLet = 0;
      if (!p.gliding && !p.reviving && p.gren[k] > 0) this.throwGrenade(p, k);
      return;
    }
    if (p.gliding || p.reviving || p.throwCd > 0) return;
    for (let k = 0; k < GRENADE_KEYS.length; k++) {
      if ((keys & GRENADE_KEYS[k]) && p.gren[k] > 0) {
        p.grenHold = k + 1;
        p.grenHoldT = 0;
        p.grenLet = 0;
        return;
      }
    }
  }

  throwGrenade(p, k) {
    p.veilUntil = 0;
    p.gren[k] -= 1;
    p.throwCd = THROW.cooldown;
    p.cooldown = Math.max(p.cooldown, 0.35); // kurz nach dem Wurf nicht schießen (Hand ist noch nicht an der Waffe)
    const o = throwOrigin(this.world, p, p.yaw, eyeHeight(p));
    const v = throwVelocity(p.yaw, p.pitch);
    const g = createGrenade(this.nextGrenadeId++, GRENADE_KINDS[k], p, p.team, o, v);
    this.grenades.push(g);
    // Clients rechnen die Flugbahn aus genau diesen Werten selbst nach (shared/grenades.js)
    this.fx.push({ k: 'gt', i: g.id, s: p.id, n: k, x: o.x, y: o.y, z: o.z, d: [v.vx, v.vy, v.vz] });
  }

  updateGrenades(dt) {
    for (const g of this.grenades) {
      advanceGrenade(this.world, g, dt);
      if (!grenadeDue(g)) continue;
      g.dead = true;
      if (g.kind === 'frag') {
        this.fx.push({ k: 'gx', i: g.id, s: g.owner.id, x: r2(g.x), y: r2(g.y), z: r2(g.z) });
        this.splash(g.owner, g.team, g.x, g.y + 0.3, g.z, {
          radius: FRAG.radius, damage: FRAG.damage, self: FRAG.self, vehicle: FRAG.vehicle, factor: fragFactor,
        }, 'frag');
        if (this.state !== 'playing') return;
      } else {
        this.smokes.push({ id: g.id, x: g.x, y: g.y, z: g.z, t0: this.time });
        this.fx.push({ k: 'gs', i: g.id, s: g.owner.id, x: r2(g.x), y: r2(g.y), z: r2(g.z) });
      }
    }
    this.grenades = this.grenades.filter((g) => !g.dead);
  }

  // ---------- Teams: Niederschlagen und Wiederbeleben ----------

  // Lebenspunkte aufgebraucht: im Team erst niederschlagen, sonst (oder schon am Boden) ausscheiden
  hpDepleted(v, attacker, cause) {
    if (!v.alive) return;
    if (this.mode === 'training' && trainingDepleted(this, v, attacker, cause)) return;
    if (v.downed) {
      // Am Boden erledigt: Die Eliminierung zählt für den Angreifer, sonst für den, der niedergeschlagen hat
      this.eliminate(v, attacker || v.downedBy, attacker ? cause : v.downCause || cause);
      return;
    }
    if (this.canKnock(v)) this.knockDown(v, attacker, cause);
    else this.eliminate(v, attacker, cause);
  }

  // Niederschlagen geht nur, solange noch jemand aus dem Team steht (sonst scheidet man direkt aus)
  canKnock(v) {
    if (this.teamSize <= 1 || this.finale || this.event === 'tdm') return false;
    return this.teamOf(v.team).some((m) => m !== v && m.alive && !m.downed);
  }

  knockDown(v, attacker, cause) {
    v.downed = true;
    v.hp = DOWN_HP;
    v.zoneAcc = 0;
    v.downedBy = attacker && attacker !== v ? attacker : null;
    v.downCause = cause;
    this.cancelRevive(v);
    this.cancelRecall(v);
    v.zip = 0;
    v.dashT = 0;
    v.veilUntil = 0;
    if (v.vehicle) this.exitVehicle(v);
    v.sliding = false;
    v.slideT = 0;
    v.climbing = false;
    v.crouching = true;
    v.sprinting = false;
    v.bloom = 0;
    this.fx.push({ k: 'dn', s: v.id, a: v.downedBy ? v.downedBy.id : 0 });
    this.transport.toRoom(this.id, 'feed', {
      victim: v.name,
      victimId: v.id,
      killer: v.downedBy ? v.downedBy.name : null,
      killerId: v.downedBy ? v.downedBy.id : 0,
      cause,
      down: 1,
      alive: this.alivePlayerCount(),
      teams: this.aliveTeamCount(),
    });
    v.brain?.onDowned?.();
  }

  alivePlayerCount() {
    let n = 0;
    for (const p of this.players.values()) if (p.alive) n++;
    return n;
  }

  // Wiederbeleben beginnen: niedergeschlagene Person aus dem eigenen Team in Reichweite (die nächste)
  tryStartRevive(p) {
    const best = this.reviveTargetFor(p);
    if (!best) return false;
    p.reviving = best;
    p.reviveT = 0;
    best.revivedBy = p;
    this.fx.push({ k: 'rs', s: p.id, v: best.id });
    return true;
  }

  // Wen p jetzt wiederbeleben könnte (oder null)
  reviveTargetFor(p) {
    if (this.teamSize <= 1 || !p.alive || p.downed || p.vehicle || p.gliding || p.riding || p.reviving || this.finale) return null;
    let best = null;
    let bestD = REVIVE_RANGE;
    for (const m of this.teamOf(p.team)) {
      if (m === p || !m.alive || !m.downed || (m.revivedBy && m.revivedBy !== p) || Math.abs(m.y - p.y) > 1.6) continue;
      const d = Math.hypot(m.x - p.x, m.z - p.z);
      if (d <= bestD) {
        bestD = d;
        best = m;
      }
    }
    return best;
  }

  cancelRevive(p) {
    const t = p.reviving;
    if (t && t.revivedBy === p) t.revivedBy = null;
    p.reviving = null;
    p.reviveT = 0;
  }

  // Läuft das Wiederbeleben noch? (beide im Spiel, nah genug, Helfer steht und sitzt nicht im Fahrzeug)
  reviveValid(p, t) {
    if (!p.alive || p.downed || p.vehicle || p.gliding || !t.alive || !t.downed || t.team !== p.team) return false;
    return Math.hypot(t.x - p.x, t.z - p.z) <= REVIVE_RANGE + 0.6 && Math.abs(t.y - p.y) <= 1.8;
  }

  // Je Schritt: Wiederbeleben fortsetzen, Niedergeschlagene verlieren Lebenspunkte (nicht während sie Hilfe bekommen)
  updateTeams(dt) {
    for (const p of this.players.values()) {
      if (!p.reviving) continue;
      const t = p.reviving;
      if (!this.reviveValid(p, t)) {
        this.cancelRevive(p);
        continue;
      }
      t.revivedBy = p;
      p.reviveT += dt;
      if (p.reviveT >= REVIVE_SECONDS) {
        this.cancelRevive(p);
        t.downed = false;
        t.hp = REVIVE_HP;
        t.downedBy = null;
        t.downCause = null;
        this.fx.push({ k: 'rv', s: t.id, a: p.id });
        p.revives += 1;
        t.brain?.onRevived?.();
      }
    }
    if (this.finale) return;
    for (const p of [...this.players.values()]) {
      if (!p.alive || !p.downed) continue;
      if (p.revivedBy && p.revivedBy.reviving === p) continue;
      p.hp -= DOWN_BLEED * dt;
      if (p.hp <= 0) this.hpDepleted(p, null, 'bleed');
      if (this.state !== 'playing') return;
    }
  }

  // ---------- Fähigkeiten (1.47.0, shared/abilities.js) ----------

  // stepPlayer hat die Fähigkeit ausgelöst (Abklingzeit, Dash und Himmelssprung schon erledigt): Wirkung
  useAbility(p) {
    const A = ABILITIES[p.ability];
    if (!A) return;
    const fx = { k: 'ab', s: p.id, a: ABILITY_IDS.indexOf(A.id) };
    if (A.id === 'veil') {
      p.veilUntil = this.time + A.duration;
    } else if (A.id === 'dome') {
      const d = { id: this.nextDomeId++, x: p.x, y: p.y, z: p.z, r: A.radius, until: this.time + A.duration, team: p.team };
      this.domes.push(d);
      fx.d = d.id;
    } else if (A.id === 'rally') {
      // Sich selbst und stehende Teammitglieder in der Nähe heilen (nicht über die Höchstwerte)
      let n = 0;
      for (const m of this.teamOf(p.team)) {
        if (!m.alive || m.downed) continue;
        if (m !== p && (Math.hypot(m.x - p.x, m.z - p.z) > A.radius || Math.abs(m.y - p.y) > 4)) continue;
        const before = m.hp;
        m.hp = Math.min(m.maxHp, m.hp + A.heal);
        if (m.hp > before) {
          n++;
          this.fx.push({ k: 'ah', s: m.id });
        }
      }
      fx.n = n;
    } else if (A.id === 'scan') {
      // Gegner in der Nähe für das ganze Team sichtbar machen (auch durch Wände, Schleier ausgenommen)
      const ids = new Set();
      for (const q of this.players.values()) {
        if (!q.alive || q.team === p.team || q.riding || dropShielded(q)) continue;
        if (Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) <= A.radius) ids.add(q.id);
      }
      this.scans.push({ team: p.team, until: this.time + A.duration, ids });
      fx.n = ids.size;
    }
    this.fx.push(fx);
  }

  veiled(p) {
    return p.veilUntil > this.time && p.alive;
  }

  // Sieht das Team `team` die Figur gerade durch eine Aufklärung? (nicht, solange sie verschleiert ist)
  scanned(team, q) {
    if (this.veiled(q)) return false;
    for (const c of this.scans) if (c.team === team && c.ids.has(q.id)) return true;
    return false;
  }

  scannedIds(team) {
    const out = [];
    for (const c of this.scans) {
      if (c.team !== team) continue;
      for (const id of c.ids) {
        const q = this.players.get(id);
        if (q && q.alive && !this.veiled(q) && !out.includes(id)) out.push(id);
      }
    }
    return out;
  }

  // Liegt eine Kuppelwand zwischen zwei Punkten? (Explosion draußen, Figur drinnen oder umgekehrt)
  domeBetween(ax, ay, az, bx, by, bz) {
    if (!this.domes.length) return false;
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-6) return false;
    for (const d of this.domes) {
      if (rayDome(ax, ay, az, dx / len, dy / len, dz / len, d) < len) return true;
    }
    return false;
  }

  // ---------- Funkturm: ausgeschiedene Teammitglieder zurückholen (1.47.0, shared/traversal.js) ----------

  // Kann m zurückgeholt werden? Ausgeschieden, noch nie zurückgeholt, noch verbunden (bzw. KI)
  recallable(m) {
    return !m.alive && !m.recalled && (m.isBot ? !!m.brain : !!m.socketId);
  }

  recallableMates(p) {
    return this.teamOf(p.team).filter((m) => m !== p && this.recallable(m));
  }

  // Funkturm in Reichweite, an dem p jetzt jemanden zurückholen könnte (oder null)
  recallCandidate(p) {
    if (this.teamSize <= 1 || !p.alive || p.downed || p.vehicle || p.gliding || p.riding || p.reviving || p.recalling || this.finale) return null;
    const b = beaconInReach(this.world, p, this.beaconsUsed);
    return b && this.recallableMates(p).length ? b : null;
  }

  tryStartRecall(p) {
    const b = this.recallCandidate(p);
    if (!b) return false;
    p.recalling = { b, t: 0 };
    this.fx.push({ k: 'bs', s: p.id, b: b.id });
    return true;
  }

  cancelRecall(p) {
    if (!p.recalling) return;
    p.recalling = null;
  }

  updateRecalls(dt) {
    for (const p of this.players.values()) {
      const r = p.recalling;
      if (!r) continue;
      const b = r.b;
      const valid = p.alive && !p.downed && !p.vehicle && !p.gliding && !this.finale && !this.beaconsUsed.has(b.id)
        && Math.hypot(p.x - b.x, p.z - b.z) <= BEACON.range + 0.6 && Math.abs(p.y - b.y) <= 2.6;
      const mates = valid ? this.recallableMates(p) : [];
      if (!mates.length) {
        this.cancelRecall(p);
        continue;
      }
      r.t += dt;
      if (r.t < BEACON.seconds) continue;
      p.recalling = null;
      this.beaconsUsed.add(b.id);
      mates.forEach((m, i) => this.recallPlayer(m, b, i, mates.length));
      this.fx.push({ k: 'bd', s: p.id, b: b.id });
      this.transport.toRoom(this.id, 'recalled', {
        ids: mates.map((m) => m.id), names: mates.map((m) => m.name), by: p.name, byId: p.id, team: p.team, beacon: b.id,
      });
      if (this.state !== 'playing') return;
    }
  }

  // Zurück ins Spiel: am Schirm über dem Turm (Absprungschutz bis zur Landung), mit Pistole, ohne Ausrüstung
  recallPlayer(m, b, i, n) {
    const a = (i / Math.max(1, n)) * Math.PI * 2 + 0.7;
    m.alive = true;
    m.downed = false;
    m.downedBy = null;
    m.downCause = null;
    m.revivedBy = null;
    m.hp = Math.round(m.maxHp * BEACON.hpShare);
    m.armor = 0;
    m.x = b.x + Math.cos(a) * 4;
    m.z = b.z + Math.sin(a) * 4;
    m.y = b.y + BEACON.drop;
    m.vx = m.vy = m.vz = 0;
    m.riding = false;
    m.gliding = true;
    m.chute = true;
    m.jumpChute = false;
    m.onGround = false;
    m.fallTop = null;
    m.airJumps = 0;
    m.climbing = m.crouching = m.sliding = false;
    m.climbSpent = false;
    m.zip = 0;
    m.dashT = 0;
    m.padSafe = false;
    m.veilUntil = 0;
    m.abCd = 0;
    m.slots = emptySlots(m.stats);
    m.slots[1] = { w: 'pistol', r: 0, ammo: BASE_WEAPONS.pistol.ammoPickup };
    m.active = 1;
    m.cooldown = 0;
    m.bloom = 0;
    m.reload = null;
    m.heal = null;
    m.grenHold = m.grenLet = 0;
    m.killedBy = null;
    m.killer = null;
    m.outCause = null;
    m.outAt = undefined;
    m.place = 0;
    m.zoneAcc = 0;
    m.recalled = true;
    m.queue.length = 0;
    m.tokens = 3;
    m.prevKeys = 0;
    m.lastInputAt = this.time;
    m.hist = [];
    m.brain?.onRecalled?.();
  }

  // ---------- Fahrzeuge ----------

  // Fahrer am Steuer: Fahrphysik mit den Tasten des Spielers (je Eingabe ein Schritt, wie die Vorhersage)
  drive(p, keys, edge, dt) {
    const v = p.vehicle;
    p.cooldown = Math.max(0, p.cooldown - dt);
    p.bloom = 0;
    p.aiming = false;
    if (p.reload) this.stopReload(p);
    if (edge & KEY.VEHICLE) {
      this.exitVehicle(p);
      return;
    }
    if ((edge & KEY.SEAT) && this.switchSeat(p)) return;
    stepVehicle(this.world, v, keys, dt);
    this.noteVehicleBreaks(v);
    this.seatAll(v);
    if (v.crash > 0) this.vehicleImpact(v, v.crash, null, v.harm);
  }

  // Mitfahrer: kann nicht lenken, aber zielen und schießen (keine Klinge), Platz wechseln und aussteigen.
  // Im Auto lehnt er sich dabei aus dem Fenster und ist für LEAN_OUT_SECONDS treffbar.
  passenger(p, keys, edge, dt) {
    const v = p.vehicle;
    p.cooldown = Math.max(0, p.cooldown - dt);
    const held = p.slots[p.active];
    if (p.bloom) p.bloom = held ? decayBloom(weaponStats(held.w, held.r), p.bloom, dt) : 0;
    if (edge & KEY.VEHICLE) {
      this.exitVehicle(p);
      return;
    }
    if ((edge & KEY.SEAT) && this.switchSeat(p)) return;
    this.seatOccupant(p, v);
    const gun = held && BASE_WEAPONS[held.w].type !== 'melee';
    if (!gun) p.aiming = false;
    const firing = (keys & KEY.FIRE) !== 0 && gun;
    if (hasCabin(v.type) && (p.aiming || firing)) p.leanUntil = this.time + LEAN_OUT_SECONDS;
    this.updateReload(p, dt);
    if (edge & KEY.RELOAD) this.startReload(p);
    if (firing && p.cooldown <= 0) this.fire(p);
  }

  // Alle Insassen auf ihre Plätze setzen (nach jeder Bewegung des Fahrzeugs)
  seatAll(v) {
    for (const q of v.seats) if (q) this.seatOccupant(q, v);
  }

  // Figur sitzt im Fahrzeug: Position (ihr Sitzplatz) und Tempo folgen dem Fahrzeug
  seatOccupant(p, v) {
    const at = p.seat ? seatPosition(v, p.seat) : v;
    p.justMoved = true;
    p.x = at.x;
    p.y = v.y;
    p.z = at.z;
    p.vx = v.vx;
    p.vz = v.vz;
    p.vy = v.vy;
    p.onGround = true;
    p.gliding = false;
    p.chute = undefined;
    p.jumpChute = false;
    p.climbing = false;
    p.climbSpent = false;
    p.crouching = false;
    p.crouchHeld = false;
    p.sliding = false;
    p.slideT = 0;
    p.sprinting = false;
    p.moving = Math.abs(v.speed) > 0.3;
    p.jumpHeld = false;
    p.airJumps = 0;
    p.fallTop = null;
    p.fallDrop = 0;
  }

  // Wer darf zusteigen: leeres Fahrzeug jeder, sonst nur das Team der Insassen
  canBoard(p, v) {
    if (v.dead || !v.seats.includes(null)) return false;
    return v.seats.every((q) => !q || q.team === p.team);
  }

  // Einsteigen in das nächste Fahrzeug mit freiem Platz: ans Steuer, wenn es frei ist, sonst auf den
  // nächstgelegenen freien Platz
  // Steht ein (nicht zerstörtes) Fahrzeug in Einstiegsreichweite?
  vehicleNear(p) {
    for (const v of this.vehicleList) {
      if (!v.dead && Math.abs(v.y - p.y) <= 1.8 && vehicleDistance(v, p.x, p.z) <= ENTER_RANGE) return true;
    }
    return false;
  }

  tryEnterVehicle(p) {
    if (!p.alive || p.downed || p.gliding || p.riding || p.climbing || p.vehicle || this.finale) return false;
    let best = null;
    let bestD = ENTER_RANGE;
    for (const v of this.vehicleList) {
      if (!this.canBoard(p, v) || Math.abs(v.y - p.y) > 1.8) continue;
      const d = vehicleDistance(v, p.x, p.z);
      if (d <= bestD) {
        bestD = d;
        best = v;
      }
    }
    if (!best) return false;
    let seat = 0;
    if (best.seats[0]) {
      let bestS = Infinity;
      for (let i = 1; i < best.seats.length; i++) {
        if (best.seats[i]) continue;
        const sp = seatPosition(best, i);
        const d = Math.hypot(sp.x - p.x, sp.z - p.z);
        if (d < bestS) {
          bestS = d;
          seat = i;
        }
      }
    }
    this.takeSeat(p, best, seat);
    best.awake = true;
    this.cancelRevive(p);
    this.fx.push({ k: 've', s: p.id, v: best.id, t: best.type, x: r2(best.x), z: r2(best.z) });
    return true;
  }

  takeSeat(p, v, seat) {
    v.seats[seat] = p;
    if (seat === 0) v.driver = p;
    p.vehicle = v;
    p.seat = seat;
    p.leanUntil = 0;
    this.seatOccupant(p, v);
  }

  // Platz räumen (Aussteigen, Ausscheiden, Platzwechsel). Ohne Fahrer rollt das Fahrzeug aus.
  leaveSeat(p) {
    const v = p.vehicle;
    if (!v) return null;
    if (v.seats[p.seat] === p) v.seats[p.seat] = null;
    if (v.driver === p) v.driver = null;
    v.awake = true;
    p.vehicle = null;
    p.seat = 0;
    p.leanUntil = 0;
    return v;
  }

  // Auf den nächsten freien Platz wechseln (reihum; Platz 0 = ans Steuer)
  switchSeat(p) {
    const v = p.vehicle;
    const n = v.seats.length;
    for (let k = 1; k < n; k++) {
      const i = (p.seat + k) % n;
      if (v.seats[i]) continue;
      const from = p.seat;
      this.leaveSeat(p);
      this.takeSeat(p, v, i);
      this.fx.push({ k: 'vs', s: p.id, v: v.id, f: from, i });
      return true;
    }
    return false;
  }

  // Aussteigen neben dem eigenen Platz; ein Teil des Fahrtempos bleibt erhalten
  exitVehicle(p) {
    const seat = p.seat;
    const v = this.leaveSeat(p);
    if (!v) return;
    const S = vehicleStats(v.type).seats[seat];
    const spot = exitSpot(this.world, v, this.vehicleList, S ? S.b : -1);
    p.justMoved = true;
    p.x = spot.x;
    p.y = spot.y;
    p.z = spot.z;
    p.vx = v.vx * 0.5;
    p.vz = v.vz * 0.5;
    p.vy = 0;
    p.onGround = spot.y <= v.y + 0.01;
    p.fallTop = null;
    this.fx.push({ k: 'vo', s: p.id, v: v.id, t: v.type, x: r2(v.x), z: r2(v.z) });
  }

  // Ist eine Figur im Auto gerade aus dem Fenster gelehnt (treffbar)?
  leaningOut(q) {
    return !!q.vehicle && hasCabin(q.vehicle.type) && q.seat > 0 && q.leanUntil > this.time;
  }

  // Im Auto geschützt (Kugeln, Klinge und Explosionen treffen die Karosserie)
  shielded(q) {
    return !!q.vehicle && hasCabin(q.vehicle.type) && !this.leaningOut(q);
  }

  // Fahrzeuge ohne Fahrer rollen aus, danach Zusammenstöße mit Fahrzeugen und Figuren
  updateVehicles(dt) {
    for (const v of this.vehicleList) {
      if (v.dead || v.driver) continue;
      if (!v.awake && v.onGround && v.speed === 0) {
        this.seatAll(v);
        continue;
      }
      stepVehicle(this.world, v, 0, dt);
      this.noteVehicleBreaks(v);
      if (v.crash > 0) this.vehicleImpact(v, v.crash, null, v.harm);
      if (v.onGround && Math.abs(v.speed) < 0.05) {
        v.speed = 0;
        v.vx = v.vz = 0;
        v.awake = false;
      }
    }
    this.vehicleCollisions();
    this.runOvers();
    // Insassen nach dem Zusammenstoß wieder auf ihre Plätze setzen
    for (const v of this.vehicleList) if (!v.dead) this.seatAll(v);
  }

  // Fahrzeug gegen Fahrzeug: auseinanderschieben, bei Tempo beide beschädigen
  vehicleCollisions() {
    const list = this.vehicleList;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (a.dead) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (b.dead || (!a.speed && !b.speed)) continue;
        const A = vehicleStats(a.type);
        const B = vehicleStats(b.type);
        const reach = (A.length + B.length) / 2 + 0.2;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        if (dx * dx + dz * dz > reach * reach || Math.abs(a.y - b.y) > 1.5) continue;
        // Je zwei Kreise vorn und hinten
        let px = 0;
        let pz = 0;
        for (const ca of circles(a, A)) {
          for (const cb of circles(b, B)) {
            const ex = cb.x - ca.x;
            const ez = cb.z - ca.z;
            const min = ca.r + cb.r;
            const d2 = ex * ex + ez * ez;
            if (d2 >= min * min) continue;
            const d = Math.sqrt(d2) || 1e-4;
            const k = min - d;
            px += (d2 > 1e-8 ? ex / d : 1) * k;
            pz += (d2 > 1e-8 ? ez / d : 0) * k;
          }
        }
        const pl = Math.hypot(px, pz);
        if (pl < 1e-6) continue;
        const nx = px / pl;
        const nz = pz / pl;
        const wa = B.mass / (A.mass + B.mass);
        a.x -= px * wa;
        a.z -= pz * wa;
        b.x += px * (1 - wa);
        b.z += pz * (1 - wa);
        a.awake = b.awake = true;
        // Annäherungstempo entlang der Verbindungslinie
        const closing = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
        if (closing > 0) {
          a.speed *= 0.55;
          b.speed *= 0.55;
          a.vx = -Math.sin(a.h) * a.speed;
          a.vz = -Math.cos(a.h) * a.speed;
          b.vx = -Math.sin(b.h) * b.speed;
          b.vz = -Math.cos(b.h) * b.speed;
          if (closing > 4) {
            this.vehicleImpact(a, closing, b.driver);
            this.vehicleImpact(b, closing, a.driver);
          }
        }
      }
    }
  }

  // Fahrende Fahrzeuge treffen Figuren: Schaden nach Tempo, die Figur wird weggestoßen
  runOvers() {
    for (const v of this.vehicleList) {
      if (v.dead || Math.abs(v.speed) <= RUNOVER_MIN_SPEED) continue;
      const T = vehicleStats(v.type);
      const reach = T.length / 2 + 1.5;
      for (const q of this.players.values()) {
        if (!q.alive || q.vehicle || dropShielded(q) || q.riding) continue;
        const dx = q.x - v.x;
        const dz = q.z - v.z;
        if (dx * dx + dz * dz > reach * reach) continue;
        if (q.y >= v.y + T.height || q.y + bodyHeight(q) <= v.y) continue;
        const { a, b, fx, fz } = vehicleLocal(v, q.x, q.z);
        if (Math.abs(a) > T.length / 2 + 0.65 || Math.abs(b) > T.width / 2 + 0.65) continue;
        v.hitAt ??= new Map();
        if ((v.hitAt.get(q.id) ?? -1) > this.time) continue;
        v.hitAt.set(q.id, this.time + 1);
        const dmg = runOverDamage(v.type, v.speed);
        // Wegstoßen: in Fahrtrichtung und zur Seite, leicht in die Luft
        const side = b < 0 ? -1 : 1;
        const push = Math.min(14, Math.abs(v.speed) * 0.7);
        q.vx = fx * Math.sign(v.speed) * push - fz * side * 3;
        q.vz = fz * Math.sign(v.speed) * push + fx * side * 3;
        q.vy = 5;
        q.onGround = false;
        q.climbing = false;
        q.sliding = false;
        pushOutOfVehicles(q, [v]);
        v.speed *= v.type === 'moto' ? 0.7 : 0.85;
        v.vx = -Math.sin(v.h) * v.speed;
        v.vz = -Math.cos(v.h) * v.speed;
        this.fx.push({ k: 'vc', v: v.id, i: r2(Math.abs(v.speed) * 0.5), x: r2(q.x), z: r2(q.z) });
        if (dmg > 0) this.applyDamage(q, dmg, v.driver && v.driver !== q ? v.driver : null, v.type, false);
      }
    }
  }

  // Aufprall (Wand, Boden, anderes Fahrzeug): Karosserieschaden, bei harten Stößen auch für die Insassen
  // (im Auto gedämpft, siehe applyDamage). harm = Anteil mit Schaden (niedrige Hindernisse und kleine
  // Sprünge sind nur zu hören, siehe stepVehicle)
  vehicleImpact(v, impact, other = null, harm = impact) {
    if (v.dead) return;
    if (impact > 4) this.fx.push({ k: 'vc', v: v.id, i: r2(impact), x: r2(v.x), z: r2(v.z) });
    const dmg = crashDamage(v.type, harm);
    if (dmg > 0) this.damageVehicle(v, dmg, other, 'crash');
    if (!v.dead && harm > 11) {
      for (const rider of [...v.seats]) {
        if (rider && rider.alive) this.applyDamage(rider, (harm - 11) * 3, other && other !== rider ? other : null, 'crash', false);
      }
    }
  }

  damageVehicle(v, amount, attacker, cause) {
    if (v.dead || this.state !== 'playing' || this.finale) return;
    v.hp -= Math.max(1, Math.round(amount));
    if (attacker) v.lastAttacker = attacker;
    if (v.hp <= 0) this.explodeVehicle(v, cause);
  }

  // Zerstört: Explosion mit Flächenschaden, Fahrer wird herausgeschleudert, Wrack verschwindet
  explodeVehicle(v) {
    if (v.dead) return;
    v.dead = true;
    v.hp = 0;
    for (const rider of [...v.seats]) if (rider) this.exitVehicle(rider);
    this.vehicles.delete(v.id);
    this.vehicleList = this.vehicleList.filter((o) => o !== v);
    const cy = v.y + 0.8;
    this.fx.push({ k: 'vx', v: v.id, t: v.type, x: r2(v.x), y: r2(v.y), z: r2(v.z) });
    const attacker = v.lastAttacker || null;
    for (const q of [...this.players.values()]) {
      if (!q.alive || dropShielded(q) || q.riding) continue;
      const d = Math.hypot(q.x - v.x, q.y + 0.9 - cy, q.z - v.z);
      if (d >= EXPLOSION_RADIUS) continue;
      const dmg = EXPLOSION_DAMAGE * (1 - d / EXPLOSION_RADIUS);
      if (dmg >= 1) this.applyDamage(q, dmg, attacker && attacker !== q ? attacker : null, 'explosion', false);
    }
    // Nahe Fahrzeuge werden mitbeschädigt (Kettenreaktion möglich, jedes Fahrzeug explodiert nur einmal)
    for (const o of [...this.vehicleList]) {
      if (o.dead) continue;
      const d = Math.hypot(o.x - v.x, o.z - v.z);
      if (d < EXPLOSION_RADIUS) this.damageVehicle(o, 160 * (1 - d / EXPLOSION_RADIUS), attacker, 'explosion');
    }
    this.splashWood(v.x, cy, v.z, EXPLOSION_RADIUS, EXPLOSION_DAMAGE, (d) => 1 - d / EXPLOSION_RADIUS);
  }

  // Auf dem Drachen: Position folgt der Route; Leertaste springt ab (sobald über der Karte),
  // am Ende der Route springen alle automatisch.
  ride(p, inp) {
    const d = this.dragon;
    dragonAt(d, this.time, p);
    p.vx = p.vz = p.vy = 0;
    p.prevKeys = inp.k;
    if (((inp.k & KEY.JUMP) && this.time >= d.open) || this.time >= d.forced) this.dismount(p);
  }

  dismount(p) {
    const d = this.dragon;
    const side = (((p.id * 0.6180339) % 1) - 0.5) * 2 * DISMOUNT_SPREAD;
    p.x += -d.dz * side;
    p.z += d.dx * side;
    p.y = d.y - 3;
    // Ein Teil des Flugtempos bleibt erhalten; erst freier Fall, der Schirm öffnet später (stepPlayer)
    p.vx = d.dx * d.speed * 0.45;
    p.vz = d.dz * d.speed * 0.45;
    p.vy = 0;
    p.riding = false;
    p.gliding = true;
    p.chute = false;
    p.jumpChute = false;
    p.jumpHeld = true; // die Absprungtaste öffnet den Schirm nicht gleich mit
    p.onGround = false;
    p.brain?.onDismount();
    this.fx.push({ k: 'j', s: p.id });
  }

  // ---------- Kampf ----------

  fire(p) {
    p.veilUntil = 0; // Angreifen beendet den Phantomschleier
    p.protectUntil = 0; // Wer schießt, verliert den Schutz nach dem Wiedereinstieg
    const slot = p.slots[p.active];
    if (!slot) {
      p.active = 0;
      return;
    }
    const W = weaponStats(slot.w, slot.r, slot.att);
    if (W.type === 'melee') {
      p.cooldown = W.cooldown;
      p.meleeCd = Math.max(p.meleeCd || 0, W.cooldown);
      this.melee(p, W);
      return;
    }
    if (slot.ammo <= 0) {
      p.cooldown = 0.25;
      return;
    }
    const mag = magOf(slot);
    if (p.reload) {
      // Schrotflinte: Schießen bricht das Einlegen ab, sobald eine Patrone drin ist; sonst wird erst fertig geladen
      if (!p.reload.shell || mag <= 0) return;
      this.stopReload(p);
    }
    if (mag <= 0) {
      // Magazin leer: automatisch nachladen
      if (!this.startReload(p)) p.cooldown = 0.25;
      return;
    }
    slot.ammo -= 1;
    slot.mag = mag - 1;
    p.cooldown = W.cooldown;
    const piv = aimPivot(p, p.yaw);
    const base = aimDirection(p.yaw, p.pitch);
    // Zielen verringert Grund- und Dauerfeuerstreuung (Faktor je Waffe)
    const s = (W.spread * p.stats.spread * spreadFactor(p) + (p.bloom || 0)) * aimSpreadFactor(W, p);
    p.bloom = addBloom(W, p.bloom || 0);
    if (W.rocket) {
      let dx = base.x + (this.rand() - 0.5) * 2 * s;
      let dy = base.y + (this.rand() - 0.5) * 2 * s;
      let dz = base.z + (this.rand() - 0.5) * 2 * s;
      const len = Math.hypot(dx, dy, dz);
      this.launchRocket(p, W, piv, dx / len, dy / len, dz / len);
      return;
    }
    // Anti-Cheat: Trefferquote nur bei Einzelgeschossen (Schrot trifft aus der Nähe ohnehin fast immer)
    const track = !p.isBot && W.pellets === 1 && this.anticheat.enabled;
    if (track) this.anticheat.beginShot(p, piv, base, this.enemiesOf(p));
    p.acTrack = track;
    for (let i = 0; i < W.pellets; i++) {
      let dx = base.x + (this.rand() - 0.5) * 2 * s;
      let dy = base.y + (this.rand() - 0.5) * 2 * s;
      let dz = base.z + (this.rand() - 0.5) * 2 * s;
      const len = Math.hypot(dx, dy, dz);
      dx /= len; dy /= len; dz /= len;
      this.hitscan(p, piv, dx, dy, dz, W);
    }
    p.acTrack = false;
    if (track) this.anticheat.endShot(p);
  }

  // Lebende Gegner (andere Teams) einer Figur
  enemiesOf(p) {
    const out = [];
    for (const q of this.players.values()) if (q !== p && q.alive && q.team !== p.team) out.push(q);
    return out;
  }

  // ---------- Panzerfaust: Raketen ----------

  launchRocket(p, W, piv, dx, dy, dz) {
    const r = createRocket(this.nextRocketId++, p, p.team, piv.x, piv.y, piv.z, dx, dy, dz, W.range);
    r.damage = W.damage;
    this.rockets.push(r);
    // Der Client rechnet die Flugbahn aus Start und Richtung selbst nach (shared/rocket.js)
    this.fx.push({ k: 'rl', s: p.id, i: r.id, x: r2(r.x), y: r2(r.y), z: r2(r.z), d: [r3(dx), r3(dy), r3(dz)] });
  }

  // Raketen fliegen in Schritten; Aufschlag an Gelände, Hindernis, Figur oder Fahrzeug, sonst Ende der Reichweite
  updateRockets(dt) {
    for (const r of this.rockets) {
      if (r.dead) continue;
      const seg = rocketStep(r, dt);
      let best = rocketWorldHit(this.world, r, seg);
      for (const q of this.players.values()) {
        // Wie Kugeln: nicht der Schütze, nicht das eigene Team, nicht beim Absprung, nicht im Auto (das Auto wird getroffen)
        if (q === r.owner || !q.alive || dropShielded(q) || q.riding || q.team === r.team) continue;
        if (this.shielded(q)) continue;
        const c = this.hitShape(q, null);
        const t = rayCylinder(r.x, r.y, r.z, seg.dx, seg.dy, seg.dz, c.x, c.z, ROCKET.hitRadius, c.y0, c.y1);
        if (t < best) best = t;
      }
      for (const v of this.vehicleList) {
        if (v.dead || v === r.owner.vehicle) continue;
        const t = rayVehicle(v, r.x, r.y, r.z, seg.dx, seg.dy, seg.dz);
        if (t < best) best = t;
      }
      for (const d of this.domes) {
        const t = rayDome(r.x, r.y, r.z, seg.dx, seg.dy, seg.dz, d);
        if (t < best) best = t;
      }
      if (best <= seg.len) {
        const at = impactPoint(r, seg, best);
        this.explodeRocket(r, at.x, at.y, at.z);
      } else {
        rocketAdvance(r, seg, dt);
        const lim = this.world.half + 40;
        if (r.age >= r.life || Math.abs(r.x) > lim || Math.abs(r.z) > lim) this.explodeRocket(r, r.x, r.y, r.z);
      }
      if (this.state !== 'playing') break;
    }
    this.rockets = this.rockets.filter((r) => !r.dead);
  }

  // Flächenschaden: voller Schaden im Kern, nach außen weniger; Wände schützen (Sichtlinie zur Explosion).
  // Kein Eigenbeschuss: das eigene Team bleibt unverletzt (applyDamage), der Schütze selbst bekommt ROCKET.self.
  explodeRocket(r, x, y, z) {
    if (r.dead) return;
    r.dead = true;
    this.fx.push({ k: 'rx', i: r.id, s: r.owner.id, x: r2(x), y: r2(y), z: r2(z) });
    this.splash(r.owner, r.team, x, y, z, {
      radius: ROCKET.radius, damage: r.damage, self: ROCKET.self, vehicle: ROCKET.vehicle, factor: splashFactor,
    }, 'rocket');
  }

  // Flächenschaden (Rakete, Sprenggranate): voller Schaden im Kern, nach außen weniger (B.factor);
  // Wände schützen (Sichtlinie zur Explosion). Das eigene Team bleibt unverletzt (applyDamage),
  // die auslösende Figur selbst bekommt B.self × Schaden.
  splash(attacker, team, x, y, z, B, cause) {
    const R = B.radius;
    for (const q of [...this.players.values()]) {
      if (!q.alive || dropShielded(q) || q.riding) continue;
      if (q !== attacker && q.team === team) continue;
      const h = bodyHeight(q);
      // Abstand zum nächsten Punkt der Figur (senkrechte Achse von Fuß bis Kopf)
      const cy = Math.max(q.y, Math.min(q.y + h, y));
      const d = Math.hypot(q.x - x, cy - y, q.z - z);
      if (d >= R) continue;
      const open = hasLineOfSight(this.world, x, y, z, q.x, q.y + h * 0.5, q.z)
        || hasLineOfSight(this.world, x, y, z, q.x, q.y + h * 0.9, q.z);
      if (!open || this.domeBetween(x, y, z, q.x, q.y + h * 0.5, q.z)) continue;
      let dmg = B.damage * B.factor(d);
      if (q === attacker) dmg *= B.self;
      if (dmg >= 1) this.applyDamage(q, dmg, q === attacker ? null : attacker, cause, false);
      if (this.state !== 'playing') return;
    }
    for (const v of [...this.vehicleList]) {
      if (v.dead) continue;
      // Fahrzeuge des eigenen Teams bleiben heil (sonst würde die Explosion das Team mittelbar treffen)
      if (v.seats.some((q) => q && q !== attacker && q.team === team)) continue;
      const T = vehicleStats(v.type);
      const d = Math.max(0, Math.hypot(v.x - x, v.y + T.height * 0.5 - y, v.z - z) - Math.min(T.width, T.length) / 2);
      const k = B.factor(d);
      if (k > 0) this.damageVehicle(v, B.vehicle * k, attacker, cause);
      if (this.state !== 'playing') return;
    }
    this.splashWood(x, y, z, R, B.damage, B.factor);
  }

  // ---------- Versorgungskisten (Airdrops) ----------

  // Alle AIRDROP.every Sekunden schwebt eine Kiste am Fallschirm in die nächste Zone. Rotes Rauchsignal am
  // Landepunkt ab der Ankündigung (Client). Gelandet ist sie ein Hindernis; Taste E öffnet sie.
  updateAirdrops() {
    if (this.airdropsLeft > 0 && this.time >= this.nextAirdropAt && !this.finale) this.spawnAirdrop();
    for (const d of this.airdrops) {
      if (d.state !== 0 || this.time < d.land) continue;
      d.state = 1;
      const H = AIRDROP.half;
      d.c = addCollider(this.world, { t: 'b', x: d.x, z: d.z, hx: H, hz: H, h: AIRDROP.boxHeight + 0.35, y0: d.y - 0.35, type: 'crate' });
    }
  }

  spawnAirdrop() {
    const spot = this.airdropSpot();
    if (!spot) {
      this.nextAirdropAt = this.time + 3; // kein freier Platz gefunden: gleich noch einmal versuchen
      return null;
    }
    this.airdropsLeft--;
    this.nextAirdropAt = this.time + (this.map.fast ? AIRDROP.everyFast : AIRDROP.every);
    const d = { id: this.airdrops.length + 1, x: spot.x, y: spot.y, z: spot.z, t0: this.time, land: airdropLandTime(this.time), state: 0, openT: 0, c: null };
    this.airdrops.push(d);
    this.log.info?.(`[Raum ${this.id}] Versorgungskiste ${d.id} bei ${Math.round(d.x)}/${Math.round(d.z)}`);
    return d;
  }

  // Freie, ebene Stelle im Kreis der nächsten Zone (nicht im Wasser, nicht unter Dächern oder Brücken)
  airdropSpot() {
    const rand = this.airdropRand;
    const to = this.zone.to || { cx: 0, cz: 0, r: this.world.half };
    const lim = this.world.half - 12;
    for (let i = 0; i < 80; i++) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * Math.max(10, to.r * (i < 50 ? 0.7 : 1));
      const x = Math.max(-lim, Math.min(lim, to.cx + Math.cos(a) * r));
      const z = Math.max(-lim, Math.min(lim, to.cz + Math.sin(a) * r));
      const y = this.world.heightAt(x, z);
      if (y < -2.6 || pointInsideCollider(this.world, x, z, 2.2)) continue;
      // Nichts über der Stelle (Hochbahn, Brücke, Turm): von oben fällt der Strahl bis auf den Boden
      if (groundHeight(this.world, x, z, 400) > y + 0.3) continue;
      if (!hasLineOfSight(this.world, x, y + 1.5, z, x, y + 60, z)) continue;
      if (this.airdrops.some((o) => Math.hypot(o.x - x, o.z - z) < 40)) continue;
      return { x, y, z };
    }
    return null;
  }

  // Taste E neben einer gelandeten Kiste: Inhalt fällt im Kreis um die Kiste
  tryOpenAirdrop(p) {
    const reach = AIRDROP.openRange + AIRDROP.half;
    const d = this.airdrops.find((o) => o.state === 1 && Math.hypot(o.x - p.x, o.z - p.z) <= reach && Math.abs(p.y - o.y) < 2.6);
    if (!d) return false;
    this.openAirdrop(d);
    return true;
  }

  openAirdrop(d) {
    d.state = 2;
    d.openT = this.time;
    const rand = this.airdropRand;
    const evw = eventWeapon(this.event, rand, true);
    const w = evw ? evw.w : pickWeighted(rand, AIRDROP_WEAPONS);
    const items = [
      { t: 'weapon', w, r: clampRarity(w, 3), m: bestAttachments(w) },
      { t: 'vest', r: 3 },
      { t: 'helmet', r: 3 },
      { t: 'backpack', r: 3 },
      { t: 'medkit', a: 1 },
      { t: 'potion', a: 2 },
    ];
    if (rand() < AIRDROP_ROCKET_CHANCE && (!this.event || this.event === 'rockets')) items.splice(1, 0, { t: 'weapon', w: 'rocket', r: 3 });
    const R = AIRDROP.half + 1.1;
    items.forEach((it, i) => {
      const a = (i / items.length) * Math.PI * 2 + 0.4;
      this.addLoot({ ...it, x: d.x + Math.cos(a) * R, z: d.z + Math.sin(a) * R });
    });
  }

  // ---------- Rote Zone (Bombardement) ----------

  // Ankündigen, Beschuss, nächste planen. Gebiet: in der aktuellen Zone, meist dort, wo gerade jemand ist.
  updateRedZone(dt) {
    if (this.finale) return;
    const rz = this.redZone;
    if (rz) {
      const phase = redZonePhase(rz, this.time);
      if (phase === 1) {
        rz.acc += shellRate(rz.r) * dt;
        while (rz.acc >= 1 && this.state === 'playing') {
          rz.acc -= 1;
          this.dropShell(rz);
        }
      } else if (phase === 2) {
        this.redZone = null;
        const [a, b] = RED_ZONE.pause;
        this.nextRedZoneAt = this.time + a + this.redZoneRand() * (b - a);
      }
      return;
    }
    if (this.time < this.nextRedZoneAt) return;
    this.startRedZone();
  }

  startRedZone() {
    const zone = this.zone;
    if (!zone || zone.stage === 'move' || zone.stage === 'final' || zone.r < RED_ZONE.minZoneRadius) {
      this.nextRedZoneAt = Infinity; // Zone schon klein: keine Rote Zone mehr
      return null;
    }
    const rand = this.redZoneRand;
    const [r0, r1] = RED_ZONE.radius;
    const r = Math.min(r0 + rand() * (r1 - r0), zone.r * 0.4);
    // Mittelpunkt: meist bei einer zufälligen lebenden Figur am Boden (sonst zufällig), immer ganz in der Zone
    const ground = [...this.players.values()].filter((p) => p.alive && !p.gliding && !p.riding);
    let c = null;
    for (let i = 0; i < 12 && !c; i++) {
      let q;
      if (ground.length && rand() < 0.7) {
        const p = ground[Math.floor(rand() * ground.length)];
        q = pointInCircle(rand, p.x, p.z, r * 0.7);
      } else q = pointInCircle(rand, zone.cx, zone.cz, Math.max(0, zone.r - r));
      if (Math.hypot(q.x - zone.cx, q.z - zone.cz) + r <= zone.r) c = q;
    }
    if (!c) c = { x: zone.cx, z: zone.cz };
    const lim = this.world.half - 4;
    c.x = Math.max(-lim, Math.min(lim, c.x));
    c.z = Math.max(-lim, Math.min(lim, c.z));
    this.redZoneCount++;
    this.redZone = {
      id: this.redZoneCount, x: c.x, z: c.z, r, t0: this.time,
      start: this.time + RED_ZONE.warn, end: this.time + RED_ZONE.warn + RED_ZONE.duration, acc: 0,
    };
    this.log.info?.(`[Raum ${this.id}] Rote Zone ${this.redZoneCount} bei ${Math.round(c.x)}/${Math.round(c.z)} (r ${Math.round(r)})`);
    return this.redZone;
  }

  // Ein Einschlag an zufälliger Stelle: auf dem obersten Dach bzw. dem Boden, Flächenschaden wie eine Rakete
  dropShell(rz) {
    const q = pointInCircle(this.redZoneRand, rz.x, rz.z, rz.r);
    const lim = this.world.half - 1;
    const x = Math.max(-lim, Math.min(lim, q.x));
    const z = Math.max(-lim, Math.min(lim, q.z));
    const y = Math.max(this.world.heightAt(x, z), groundHeight(this.world, x, z, 400)) + 0.2;
    this.fx.push({ k: 'sh', x: r2(x), y: r2(y), z: r2(z) });
    this.splash(null, -1, x, y, z, {
      radius: RED_ZONE.blast, damage: RED_ZONE.damage, self: 1, vehicle: RED_ZONE.vehicle, factor: shellFactor,
    }, 'redzone');
  }

  serializeRedZone() {
    const rz = this.redZone;
    if (!rz) return null;
    // [ID, x, z, Radius, Ankündigung, Beginn des Beschusses, Ende]
    return [rz.id, r2(rz.x), r2(rz.z), r2(rz.r), r2(rz.t0), r2(rz.start), r2(rz.end)];
  }

  // ---------- Zerstörbare Holzdeckung ----------

  damageBreakable(id, amount) {
    const b = this.world.breakables[id];
    if (!b || b.broken || !(amount > 0)) return;
    b.hp -= amount;
    if (b.hp <= 0 && breakBreakable(this.world, id)) this.brokenNow.push(id);
  }

  // Explosion: Holzteile im Umkreis (Abstand zur nächsten Stelle des Teils) nehmen Flächenschaden
  splashWood(x, y, z, R, damage, factor) {
    for (const b of this.world.breakables) {
      if (b.broken) continue;
      const px = Math.max(b.x - b.hx, Math.min(b.x + b.hx, x));
      const pz = Math.max(b.z - b.hz, Math.min(b.z + b.hz, z));
      const py = Math.max(b.y0, Math.min(b.y0 + b.h, y));
      const d = Math.hypot(px - x, py - y, pz - z);
      if (d >= R) continue;
      this.damageBreakable(b.id, damage * factor(d) * BREAK_SPLASH_FACTOR);
    }
  }

  // Fahrzeug ist durch Holzteile gebrochen (shared/vehicles.js stepVehicle)
  noteVehicleBreaks(v) {
    if (!v.broke?.length) return;
    for (const id of v.broke) this.brokenNow.push(id);
    v.broke.length = 0;
  }

  // ---------- Lag-Ausgleich ----------

  // Nach jedem Schritt: Position aller Lebenden mit Serverzeit merken (dieselbe Zeit wie im Snapshot)
  recordHistory() {
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      const h = p.hist;
      const e = h.length >= HISTORY_LEN ? h.shift() : {};
      e.t = this.time;
      e.x = p.x;
      e.y = p.y;
      e.z = p.z;
      e.crouching = p.crouching;
      e.downed = p.downed;
      e.gliding = dropShielded(p) || !!p.riding; // nicht treffbar
      h.push(e);
    }
  }

  // Zeitpunkt, gegen den die Schüsse des Spielers geprüft werden (null = aktueller Stand).
  // KI sieht immer den aktuellen Stand; Menschen ihre interpolierte Ansicht, begrenzt auf MAX_REWIND.
  rewindTime(p) {
    if (p.isBot || p.viewT === null) return null;
    const t = Math.min(this.time, Math.max(this.time - MAX_REWIND, p.viewT));
    return t >= this.time - 1e-6 ? null : t;
  }

  // Position eines Spielers zur Zeit t (zwischen zwei gemerkten Schritten interpoliert)
  stateAt(q, t) {
    const h = q.hist;
    if (t === null || !h.length || t >= h[h.length - 1].t) return q;
    if (t <= h[0].t) return h[0];
    for (let i = h.length - 1; i > 0; i--) {
      const a = h[i - 1];
      if (a.t > t) continue;
      const b = h[i];
      const k = b.t > a.t ? (t - a.t) / (b.t - a.t) : 1;
      return {
        x: a.x + (b.x - a.x) * k,
        y: a.y + (b.y - a.y) * k,
        z: a.z + (b.z - a.z) * k,
        crouching: k < 0.5 ? a.crouching : b.crouching,
        downed: k < 0.5 ? a.downed : b.downed,
        gliding: k < 0.5 ? a.gliding : b.gliding,
      };
    }
    return h[0];
  }

  // Trefferzylinder einer Figur: s = zurückgespulter Zustand (null = aktuell). Aus dem Autofenster
  // gelehnt zählt nur der Oberkörper vor dem Fenster (die Karosserie schützt den Rest).
  // h = volle Figurenhöhe für die Kopftreffer-Grenze (Kopf = oberes Stück von y1 - h bis y1).
  hitShape(q, s) {
    if (this.leaningOut(q)) {
      const o = leanOutSpot(q.vehicle, q.seat);
      return { x: o.x, z: o.z, y0: o.y0, y1: o.y1, h: PLAYER_HEIGHT };
    }
    const at = s || q;
    const h = bodyHeight(at);
    return { x: at.x, z: at.z, y0: at.y, y1: at.y + h, h };
  }

  hitscan(p, piv, dx, dy, dz, W) {
    const worldT = raycastWorld(this.world, piv.x, piv.y, piv.z, dx, dy, dz, W.range);
    const hitC = this.world.rayHit;
    const wood = hitC && hitC.brk !== undefined ? hitC : null; // zerstörbare Holzdeckung
    let best = worldT === Infinity ? W.range : worldT;
    let victim = null;
    let victimY = 0;
    let victimHeight = PLAYER_HEIGHT;
    const rewind = this.rewindTime(p);
    for (const q of this.players.values()) {
      if (q === p || !q.alive || dropShielded(q)) continue; // Absprungschutz (Schirm im Spiel schützt nicht)
      if (q.team === p.team) continue; // Kugeln fliegen durch das eigene Team (kein Eigenbeschuss)
      if (this.shielded(q)) continue; // im Auto schützt die Karosserie (sie wird getroffen), außer aus dem Fenster gelehnt
      const s = this.stateAt(q, rewind);
      if (s === q ? dropShielded(q) : s.gliding) continue;
      const c = this.hitShape(q, s);
      const t = rayCylinder(piv.x, piv.y, piv.z, dx, dy, dz, c.x, c.z, HIT_RADIUS, c.y0, c.y1);
      if (t < best) {
        best = t;
        victim = q;
        victimY = c.y1 - c.h;
        victimHeight = c.h;
      }
    }
    // Fahrzeuge halten Kugeln auf und nehmen Schaden (aktuelle Position, Fahrzeuge sind groß)
    let car = null;
    for (const v of this.vehicleList) {
      if (v.dead || v === p.vehicle) continue;
      const t = rayVehicle(v, piv.x, piv.y, piv.z, dx, dy, dz);
      if (t < best) {
        best = t;
        car = v;
        victim = null;
      }
    }
    // Schildkuppeln halten jede Kugel auf (von außen und von innen)
    let dome = null;
    for (const d of this.domes) {
      const t = rayDome(piv.x, piv.y, piv.z, dx, dy, dz, d);
      if (t < best) {
        best = t;
        dome = d;
        victim = null;
        car = null;
      }
    }
    const ex = piv.x + dx * best;
    const ey = piv.y + dy * best;
    const ez = piv.z + dz * best;
    const woodHit = !victim && !car && !dome && wood && best === worldT;
    const shot = { k: 't', s: p.id, w: weaponIndex(W.id), r: W.rarity, b: [r2(ex), r2(ey), r2(ez)], h: victim ? 1 : car ? 3 : dome ? 5 : woodHit ? 4 : worldT !== Infinity ? 2 : 0 };
    // Schalldämpfer: leiser Schuss, ohne Mündungsfeuer und Leuchtspur
    if (W.suppressed) shot.q = 1;
    this.fx.push(shot);
    if (dome) return;
    if (woodHit) {
      this.damageBreakable(wood.brk, damageAtDistance(W, best));
      return;
    }
    if (car) {
      const dmg = Math.max(1, Math.round(damageAtDistance(W, best)));
      this.fx.push({ k: 'vd', v: car.id, a: p.id, d: dmg, x: r2(ex), y: r2(ey), z: r2(ez) });
      this.damageVehicle(car, dmg, p, W.id);
      return;
    }
    if (victim) {
      // Kopftreffer: oberer Teil der Figur (geduckt entsprechend tiefer)
      const head = ey - victimY >= HEADSHOT_HEIGHT * victimHeight / PLAYER_HEIGHT;
      // Kopftreffer-Attribut verstärkt nur den Bonus über 1 hinaus
      const hs = head ? 1 + (W.headshot - 1) * p.stats.headshot : 1;
      if (p.acTrack) this.anticheat.onHit(p, best, head, this.time);
      this.applyDamage(victim, damageAtDistance(W, best) * hs, p, W.id, head);
    }
  }

  // Taste F: Katana-Hieb mit jeder Waffe in der Hand (die Waffe geht kurz nach unten, Nachladen bricht ab)
  quickMelee(p) {
    p.veilUntil = 0;
    p.protectUntil = 0;
    if (p.reload) this.stopReload(p);
    p.meleeCd = QUICK_MELEE.cooldown;
    p.cooldown = Math.max(p.cooldown, QUICK_MELEE.busy);
    p.bloom = 0;
    this.melee(p, weaponStats('blade', 0), true);
  }

  melee(p, W, quick = false) {
    this.fx.push(quick ? { k: 'm', s: p.id, q: 1 } : { k: 'm', s: p.id });
    const fx = -Math.sin(p.yaw);
    const fz = -Math.cos(p.yaw);
    const minDot = Math.cos(W.arc);
    let best = null;
    let bestD = Infinity;
    const rewind = this.rewindTime(p);
    for (const q of this.players.values()) {
      if (q === p || !q.alive || dropShielded(q) || q.team === p.team || this.shielded(q)) continue;
      const s = this.stateAt(q, rewind);
      const dx = s.x - p.x;
      const dz = s.z - p.z;
      if (Math.abs(s.y - p.y) > PLAYER_HEIGHT) continue;
      const d = Math.hypot(dx, dz);
      if (d > W.range + 0.5) continue;
      if (d > 0.6 && (dx * fx + dz * fz) / d < minDot) continue;
      if (!hasLineOfSight(this.world, p.x, p.y + 1.2, p.z, s.x, s.y + 1.2, s.z)) continue;
      if (d < bestD) {
        bestD = d;
        best = q;
      }
    }
    if (best) {
      this.applyDamage(best, W.damage * p.stats.blade, p, W.id, false, W.pierce || 0);
      return;
    }
    // Keine Figur getroffen: Holzteil in Reichweite vor der Klinge?
    const eye = eyeHeight(p);
    const t = raycastWorld(this.world, p.x, p.y + eye * 0.75, p.z, fx, 0, fz, W.range + 0.3);
    const c = this.world.rayHit;
    if (t !== Infinity && c && c.brk !== undefined) {
      this.fx.push({ k: 'wh', i: c.brk, x: r2(p.x + fx * t), y: r2(p.y + eye * 0.75), z: r2(p.z + fz * t) });
      this.damageBreakable(c.brk, W.damage * p.stats.blade * BREAK_MELEE_FACTOR);
    }
  }

  applyDamage(v, rawAmount, attacker, weaponId, head, pierce = 0) {
    if (!v.alive || this.state !== 'playing') return;
    // Kein Eigenbeschuss: Das eigene Team (auch Explosionen und Anfahren) verletzt nicht
    if (attacker && attacker !== v && attacker.team === v.team) return;
    // Team Deathmatch: kurzer Schutz nach dem (Wieder-)Einstieg
    if (v.protectUntil && this.time < v.protectUntil) return;
    // Insassen: die Karosserie dämpft jeden Schaden (Motorrad 100 %, Sportwagen 75 %, Jeep 50 %)
    if (v.vehicle) rawAmount *= vehicleStats(v.vehicle.type).occupant ?? 1;
    // Helm: Kopftreffer richten weniger Schaden an (Stufe 1–3: 20/30/40 %)
    if (head && v.helmet) rawAmount *= helmetFactor(v.helmet);
    const amount = Math.max(1, Math.round(rawAmount));
    // pierce: dieser Anteil geht am Schild vorbei direkt auf die Lebenspunkte
    const direct = Math.round(amount * pierce);
    let rest = amount - direct;
    if (v.armor > 0 && !v.downed) {
      const absorbed = Math.min(v.armor, rest);
      v.armor -= absorbed;
      rest -= absorbed;
    }
    v.hp -= rest + direct;
    if (attacker) attacker.damage += amount;
    if (attacker && head && attacker !== v) attacker.headshots += 1;
    this.fx.push({ k: 'h', v: v.id, a: attacker ? attacker.id : 0, d: amount, hs: head ? 1 : 0 });
    if (v.brain && attacker) v.brain.onDamaged(attacker);
    if (this.mode === 'training') trainingHurt(v, this.time);
    if (v.hp <= 0) this.hpDepleted(v, attacker, weaponId);
  }

  // Brandstellen (verwüstetes Tokio): wer drinsteht, verliert FIRE.dps Lebenspunkte je Sekunde,
  // in Schüben von FIRE_CHUNK; die Hälfte geht am Schild vorbei.
  tickFires(dt) {
    if (this.finale) return;
    for (const p of this.players.values()) {
      if (!p.alive || dropShielded(p)) continue;
      if (!fireAt(this.world, p.x, p.y, p.z)) {
        p.fireAcc = 0;
        continue;
      }
      p.fireAcc += FIRE.dps * dt;
      if (p.fireAcc >= FIRE_CHUNK) {
        p.fireAcc -= FIRE_CHUNK;
        this.applyDamage(p, FIRE_CHUNK, null, 'fire', false, 0.5);
        if (this.state !== 'playing') return;
      }
    }
  }

  // Shinkansen: Wer auf dem Gleis steht, wenn der Zug kommt, scheidet sofort aus (auch im Team ohne Niederschlagen)
  tickShinkansen() {
    const st = shinkansenAt(this.shinkansen, this.time, this.train);
    if (st.phase !== 2 || this.finale) return;
    for (const p of this.players.values()) {
      if (!p.alive || p.riding) continue;
      if (!shinkansenHits(st, this.shinkansen, p.x, p.y, p.z)) continue;
      this.eliminate(p, null, 'train');
      if (this.state !== 'playing') return;
    }
  }

  // Harte Landung: Schaden geht am Schild vorbei (Gleiten landet immer sicher, siehe stepPlayer)
  applyFallDamage(p, drop) {
    if (this.finale || this.state !== 'playing') return;
    const dmg = fallDamage(drop, p.stats);
    if (dmg > 0) this.applyDamage(p, dmg, null, 'fall', false, 1);
  }

  // Ausscheiden. Steht danach niemand mehr aus dem Team, scheiden die Niedergeschlagenen mit aus
  // und das Team bekommt seine Platzierung (Solo: jede Figur ist ein eigenes Team).
  eliminate(v, killer, cause) {
    if (!v.alive || this.finale) return;
    if (this.event === 'tdm') {
      this.markOut(v, killer, cause);
      tdmEliminated(this, v);
      if (v.socketId) {
        this.transport.toSocket(v.socketId, 'eliminated', {
          place: 0, by: v.killedBy, cause: v.outCause, killer: v.killer, t: r3(this.time), kills: v.kills, damage: v.damage,
          total: 2, team: this.teamSize, respawn: TDM.respawn,
        });
      }
      return;
    }
    const fallen = [v];
    this.markOut(v, killer, cause);
    const team = this.teamOf(v.team);
    const rest = team.filter((m) => m.alive);
    if (rest.length && rest.every((m) => m.downed)) {
      for (const m of rest) {
        this.markOut(m, m.downedBy, m.downCause || 'bleed');
        fallen.push(m);
      }
    }
    const out = !team.some((m) => m.alive);
    let place = 0;
    if (out) {
      place = this.aliveTeamCount() + 1;
      for (const m of team) m.place = place;
    }
    for (const m of team) {
      if (!m.socketId) continue;
      if (fallen.includes(m)) {
        this.transport.toSocket(m.socketId, 'eliminated', {
          place, // 0: Das Team spielt noch (Platz folgt mit "teamOut")
          by: m.killedBy,
          cause: m.outCause,
          killer: m.killer, // Killcam: Werte der Person, die ausgeschaltet hat (oder null)
          t: r3(this.time), // Partiezeit des Ausscheidens (Killcam spielt die Sekunden davor ab)
          kills: m.kills,
          damage: m.damage,
          total: this.teamCount || this.players.size,
          team: this.teamSize,
        });
      } else if (out) {
        // Früher ausgeschiedene Teammitglieder erfahren die Platzierung des Teams
        this.transport.toSocket(m.socketId, 'teamOut', { place, total: this.teamCount || this.players.size });
      }
    }
  }

  // Eine Figur als ausgeschieden markieren: Waffen fallen lassen, Killfeed
  markOut(v, killer, cause) {
    v.alive = false;
    v.outAt = this.time;
    v.hp = 0;
    v.downed = false;
    v.queue.length = 0;
    this.cancelRevive(v);
    this.cancelRecall(v);
    v.zip = 0;
    v.dashT = 0;
    v.veilUntil = 0;
    if (v.revivedBy) {
      this.cancelRevive(v.revivedBy);
      v.revivedBy = null;
    }
    // Insasse scheidet aus: Platz wird frei, ohne Fahrer rollt das Fahrzeug weiter
    if (v.vehicle) this.leaveSeat(v);
    if (killer && (killer === v || killer.team === v.team)) killer = null;
    const alive = this.alivePlayerCount();
    if (killer) {
      killer.kills += 1;
      killer.weaponKills[cause] = (killer.weaponKills[cause] || 0) + 1;
      // Weitester Abschuss: nur Schusswaffen und Klinge (keine Explosionen, kein Anfahren)
      if (BASE_WEAPONS[cause]) killer.longestKill = Math.max(killer.longestKill, Math.hypot(killer.x - v.x, killer.z - v.z));
      // Für die Killcam: Zustand der Person, die ausgeschaltet hat
      v.killer = {
        id: killer.id, name: killer.name, character: killer.character, bot: killer.isBot,
        hp: Math.max(0, Math.ceil(killer.hp)), maxHp: killer.maxHp, armor: Math.ceil(killer.armor),
        weapon: cause, dist: Math.round(Math.hypot(killer.x - v.x, killer.y - v.y, killer.z - v.z)),
        lvl: killer.level || 0, skin: [killer.skins.character, killer.skins.weapon],
      };
    } else v.killer = null;
    v.killedBy = killer ? killer.name : null;
    v.outCause = cause;
    this.diedThisTick.push(v);

    // Death Box: alles, was die Figur dabeihatte, kommt in eine Kiste an ihrer Stelle
    // (Team Deathmatch: nichts, alle steigen mit fester Ausrüstung wieder ein)
    const drops = this.event !== 'tdm';
    const items = [];
    if (drops) {
      for (const slot of v.slots) {
        if (!slot || slot.w === 'blade') continue;
        items.push({ t: 'weapon', w: slot.w, r: slot.r, m: slot.att | 0, a: Math.max(slot.ammo, Math.ceil(BASE_WEAPONS[slot.w].ammoPickup / 3)) });
      }
      // Ausrüstung: Weste (mit Rest-Schild), Helm, Rucksack, alle Heil-Items und Granaten; wer keine Heilung hatte,
      // hinterlässt manchmal zwei Verbände
      if (v.vest) items.push({ t: 'vest', r: v.vest, a: Math.max(0, v.armor) });
      if (v.helmet) items.push({ t: 'helmet', r: v.helmet });
      if (v.bp) items.push({ t: 'backpack', r: v.bp });
      let heals = 0;
      for (let k = 0; k < HEAL_KINDS.length; k++) {
        if (v.heals[k] <= 0) continue;
        items.push({ t: HEAL_KINDS[k], a: v.heals[k] });
        heals++;
      }
      if (!heals && this.rand() < 0.5) items.push({ t: 'bandage', a: 2 });
      for (let k = 0; k < GRENADE_KINDS.length; k++) if (v.gren[k] > 0) items.push({ t: GRENADE_KINDS[k], a: v.gren[k] });
      if (items.length) this.addBox(v, items);
    }
    v.vest = v.helmet = v.bp = 0;
    v.armor = 0;
    v.heals = [0, 0, 0];
    v.heal = null;
    v.gren = [0, 0];
    v.grenHold = 0;
    v.slots = emptySlots(v.stats);
    v.active = 0;

    this.transport.toRoom(this.id, 'feed', {
      victim: v.name,
      victimId: v.id,
      killer: killer ? killer.name : null,
      killerId: killer ? killer.id : 0,
      cause, // Waffen-ID oder zone/bleed/disconnect/leave
      alive,
      teams: this.aliveTeamCount(),
    });
  }

  autoPickups() {
    const R2 = PICKUP_RANGE * PICKUP_RANGE;
    const B2 = DEATHBOX.range * DEATHBOX.range;
    for (const p of this.players.values()) {
      if (!p.alive || p.gliding || p.vehicle || p.downed) continue;
      for (const it of this.loot.values()) {
        const dx = it.x - p.x;
        const dz = it.z - p.z;
        if (dx * dx + dz * dz > R2 || !reachableLoot(this.world,p,it)) continue;
        this.autoTake(p, it, null);
      }
      // Death Boxes: wie Beute am Boden wird Munition, Heilung, Granaten, bessere Ausrüstung und passende
      // Aufsätze von selbst genommen; Waffen nimmt man mit E aus der Beuteliste (KI: die besten von selbst)
      if (!this.boxes.size) continue;
      for (const b of [...this.boxes.values()]) {
        if (!this.boxes.has(b.id)) continue;
        const dx = b.x - p.x;
        const dz = b.z - p.z;
        if (dx * dx + dz * dz > B2 || Math.abs(b.y - p.y) > DEATHBOX.height) continue;
        for (const it of [...b.items]) {
          if (!this.boxes.has(b.id)) break;
          this.autoTake(p, it, b);
        }
        if (p.isBot && this.boxes.has(b.id)) this.botLootBox(p, b);
      }
    }
  }

  // Ein Gegenstand am Boden (box = null) oder in einer Death Box: nehmen, was ohne Tastendruck geht
  autoTake(p, it, box) {
    const before = it.a;
    this.autoTakeItem(p, it, box);
    if (box && it.a !== before && this.boxes.has(box.id)) this.boxChanged(box);
  }

  autoTakeItem(p, it, box) {
    if (it.t === 'weapon') {
      const same = p.slots.find((s) => s && s.w === it.w);
      if (same) {
        // Gleiche Waffe: Munition übernehmen (so viel der Rucksack fasst; der Rest bleibt liegen), bessere
        // Seltenheit ersetzt die schlechtere. Aufsätze der Beute füllen freie Plätze, der Rest fällt daneben.
        const room = capAmmo(same.w, same.ammo + it.a, p.bp, same.att) - same.ammo;
        if (room <= 0 && it.r <= same.r) return;
        same.ammo += Math.max(0, room);
        it.a -= Math.max(0, room);
        if (it.r > same.r || it.a <= 0) {
          if (it.r > same.r) same.r = it.r;
          this.mergeAttachments(same, it.m, it, box);
          this.lootGone(it, box);
        }
      } else {
        const empty = p.slots.indexOf(null, 1);
        if (empty > 0) {
          p.slots[empty] = this.slotFromLoot(p, it);
          if (p.active === 0) p.active = empty;
          this.lootGone(it, box);
        }
      }
    } else if (it.t === 'ammo') {
      let any = false;
      for (const s of p.slots) {
        // Panzerfaust: keine Raketen aus Munitionskisten (außer in Rocket Mayhem)
        const n = s ? (s.w === 'rocket' && this.event === 'rockets' ? EVENT_BOX_ROCKETS : ammoFromBox(s.w)) : 0;
        // Nur Waffen, deren Reserve noch nicht voll ist (sonst bleibt die Kiste liegen)
        if (n > 0 && capAmmo(s.w, s.ammo + n, p.bp, s.att) > s.ammo) {
          s.ammo = capAmmo(s.w, s.ammo + n, p.bp, s.att);
          any = true;
        }
      }
      if (any) this.lootGone(it, box);
    } else if (it.t === 'vest') {
      // Bessere Weste anziehen (sie bringt ihren Schild mit); gleiche Stufe mit mehr Schild wird getauscht
      if (!vestBetter(p.vest, p.armor, it.r, it.a)) return;
      const old = p.vest;
      const oldShield = p.armor;
      p.vest = it.r;
      p.armor = Math.min(vestShield(p.vest), it.a);
      this.lootGone(it, box);
      if (old) this.gearBack(p, box, 'vest', old, oldShield);
      this.fx.push({ k: 'eq', s: p.id, t: 0, r: p.vest });
    } else if (it.t === 'helmet') {
      if (it.r <= p.helmet) return;
      const old = p.helmet;
      p.helmet = it.r;
      this.lootGone(it, box);
      if (old) this.gearBack(p, box, 'helmet', old, 0);
      this.fx.push({ k: 'eq', s: p.id, t: 1, r: p.helmet });
    } else if (HEALS[it.t]) {
      // Heil-Items in den Rucksack, so viele Platz haben; der Rest bleibt liegen
      const k = HEAL_KINDS.indexOf(it.t);
      const take = Math.min(healMax(k, p.bp) - p.heals[k], it.a);
      if (take > 0) {
        p.heals[k] += take;
        it.a -= take;
        if (it.a <= 0) this.lootGone(it, box);
      }
    } else if (it.t === 'backpack') {
      // Besserer Rucksack: anziehen, der alte fällt hinter die Figur (Inhalt bleibt, er passt in den neuen)
      if (it.r <= p.bp) return;
      const old = p.bp;
      p.bp = it.r;
      this.lootGone(it, box);
      if (old) this.gearBack(p, box, 'backpack', old, 0);
      this.fx.push({ k: 'eq', s: p.id, t: 2, r: p.bp });
    } else if (it.t === 'attach') {
      // Aufsatz an eine passende Waffe mit freiem Platz (gehaltene zuerst); sonst bleibt er liegen
      const s = this.attachTarget(p, ATTACH_IDS[it.r]);
      if (!s) return;
      s.att = withAttach(s.att | 0, ATTACH_IDS[it.r]);
      this.lootGone(it, box);
      this.fx.push({ k: 'at', s: p.id, n: it.r, w: weaponIndex(s.w) });
    } else if (it.t === 'frag' || it.t === 'smoke') {
      // Granaten: so viele mitnehmen, wie Platz ist; der Rest bleibt liegen
      const k = it.t === 'frag' ? 0 : 1;
      const take = Math.min(GRENADE_MAX[k] - p.gren[k], it.a);
      if (take > 0) {
        p.gren[k] += take;
        it.a -= take;
        if (it.a <= 0) this.lootGone(it, box);
      }
    }
  }

  // ---------- Death Boxes ----------

  // Kiste einer ausgeschiedenen Figur v mit den Gegenständen items (Formen wie bei addLoot, ohne Ort)
  addBox(v, items) {
    const y = v.onGround || v.downed ? v.y : groundHeight(this.world, v.x, v.z, v.y + 0.5);
    const b = { id: this.nextBoxId++, x: v.x, y, z: v.z, name: v.name, owner: v.id, t0: this.time, items: [], dirty: true };
    this.boxes.set(b.id, b);
    for (const item of items) this.boxAdd(b, item);
    if (!b.items.length) {
      this.boxes.delete(b.id);
      return null;
    }
    return b;
  }

  // Gegenstand in die Kiste legen (gleiche Form und eigene ID wie Beute am Boden; ID-Raum der Beute)
  boxAdd(b, item) {
    if (b.items.length >= DEATHBOX.maxItems) return null;
    const it = { id: this.nextLootId++, t: item.t, w: null, r: 0, a: 0, m: 0, x: b.x, y: b.y, z: b.z };
    if (it.t === 'weapon') {
      it.w = item.w;
      it.r = clampRarity(item.w, item.r);
      it.a = typeof item.a === 'number' ? item.a : BASE_WEAPONS[item.w].ammoPickup;
      it.m = cleanAttach(item.w, item.m | 0);
    } else if (it.t === 'backpack' || it.t === 'helmet') {
      it.r = Math.max(1, Math.min(GEAR_TIERS, item.r | 0));
    } else if (it.t === 'vest') {
      it.r = Math.max(1, Math.min(GEAR_TIERS, item.r | 0));
      it.a = typeof item.a === 'number' ? Math.max(0, Math.min(vestShield(it.r), Math.ceil(item.a))) : vestShield(it.r);
    } else if (it.t === 'attach') {
      it.r = Math.max(1, Math.min(ATTACH_IDS.length - 1, item.r | 0));
    } else {
      it.a = Math.max(1, item.a | 0);
    }
    b.items.push(it);
    sortBoxItems(b.items);
    this.boxChanged(b);
    return it;
  }

  boxChanged(b) {
    if (b.dirty) return;
    b.dirty = true;
  }

  // Gegenstand ist weg: vom Boden oder aus der Kiste. Leere Kisten verschwinden.
  lootGone(it, box) {
    if (!box) {
      this.removeLoot(it.id);
      return;
    }
    const i = box.items.indexOf(it);
    if (i >= 0) box.items.splice(i, 1);
    if (!box.items.length) {
      this.boxes.delete(box.id);
      this.boxesRemoved.push(box.id);
      return;
    }
    this.boxChanged(box);
  }

  // Abgelegte Weste, Helm oder Rucksack: in die Kiste, aus der der neue kam, sonst hinter die Figur
  gearBack(p, box, t, r, shield) {
    if (box && this.boxes.has(box.id)) this.boxAdd(box, { t, r, a: shield });
    else if (box) this.addLoot({ t, r, a: shield, x: box.x + 0.6, z: box.z + 0.6 });
    else this.dropGear(p, t, r, shield);
  }

  // Nächste Kiste in Reichweite (für Beuteliste und E)
  boxNear(p) {
    if (!this.boxes.size || !p.alive || p.gliding || p.vehicle || p.downed || p.riding) return null;
    let best = null;
    let bestD = DEATHBOX.range * DEATHBOX.range;
    for (const b of this.boxes.values()) {
      const dx = b.x - p.x;
      const dz = b.z - p.z;
      const d = dx * dx + dz * dz;
      if (d <= bestD && Math.abs(b.y - p.y) <= DEATHBOX.height) {
        bestD = d;
        best = b;
      }
    }
    return best;
  }

  // Taste E mit einem gewählten Eintrag der Beuteliste (Eingabe b = ID des Gegenstands). true = erledigt
  takeFromBox(p, itemId) {
    let box = null;
    let it = null;
    for (const b of this.boxes.values()) {
      const found = b.items.find((x) => x.id === itemId);
      if (found) {
        box = b;
        it = found;
        break;
      }
    }
    if (!box) return false;
    const dx = box.x - p.x;
    const dz = box.z - p.z;
    if (dx * dx + dz * dz > (DEATHBOX.range + 0.4) ** 2 || Math.abs(box.y - p.y) > DEATHBOX.height) return false;
    this.takeBoxItem(p, box, it);
    return true;
  }

  // Gegenstand bewusst nehmen: Waffe in einen freien Platz oder gegen die gehaltene tauschen (die alte kommt in
  // die Kiste), Ausrüstung anziehen (die alte kommt in die Kiste), Aufsatz an die gehaltene Waffe, sonst so viel
  // wie Platz ist
  takeBoxItem(p, box, it) {
    if (it.t === 'weapon') {
      const same = p.slots.findIndex((s) => s && s.w === it.w);
      if (same >= 0) {
        const s = p.slots[same];
        const room = capAmmo(s.w, s.ammo + it.a, p.bp, s.att) - s.ammo;
        if (it.r > s.r) {
          // Bessere Seltenheit derselben Waffe: tauschen, die schlechtere kommt in die Kiste
          const old = { t: 'weapon', w: s.w, r: s.r, m: s.att | 0, a: s.ammo };
          p.slots[same] = this.slotFromLoot(p, it);
          p.active = same;
          this.lootGone(it, box);
          this.boxAddOrDrop(p, box, old);
        } else if (room > 0) {
          s.ammo += room;
          it.a -= room;
          if (it.a <= 0) this.lootGone(it, box);
          else this.boxChanged(box);
          p.active = same;
        }
        return;
      }
      const free = p.slots.indexOf(null, 1);
      const target = free > 0 ? free : p.active >= 1 ? p.active : 1;
      const old = p.slots[target];
      p.slots[target] = this.slotFromLoot(p, it);
      p.active = target;
      p.bloom = 0;
      if (p.reload) this.stopReload(p);
      this.lootGone(it, box);
      if (old) this.boxAddOrDrop(p, box, { t: 'weapon', w: old.w, r: old.r, m: old.att | 0, a: old.ammo });
      return;
    }
    if (it.t === 'vest' || it.t === 'helmet' || it.t === 'backpack') {
      const cur = it.t === 'vest' ? p.vest : it.t === 'helmet' ? p.helmet : p.bp;
      const shield = p.armor;
      if (it.t === 'vest') {
        p.vest = it.r;
        p.armor = Math.min(vestShield(p.vest), it.a);
      } else if (it.t === 'helmet') p.helmet = it.r;
      else p.bp = it.r;
      this.lootGone(it, box);
      if (cur) this.boxAddOrDrop(p, box, { t: it.t, r: cur, a: it.t === 'vest' ? shield : 0 });
      this.fx.push({ k: 'eq', s: p.id, t: it.t === 'vest' ? 0 : it.t === 'helmet' ? 1 : 2, r: it.r });
      return;
    }
    if (it.t === 'attach') {
      const s = p.slots[p.active];
      const id = ATTACH_IDS[it.r];
      const target = s && attachFits(id, s.w) ? s : this.attachTarget(p, id) || p.slots.find((x) => x && attachFits(id, x.w));
      if (!target) return;
      const old = attachAt(target.att | 0, ATTACHMENTS[id].slot);
      if (old === id) return;
      target.att = withAttach(target.att | 0, id);
      magOf(target);
      this.lootGone(it, box);
      if (old) this.boxAddOrDrop(p, box, { t: 'attach', r: attachKind(old) });
      this.fx.push({ k: 'at', s: p.id, n: it.r, w: weaponIndex(target.w) });
      return;
    }
    this.autoTake(p, it, box);
  }

  boxAddOrDrop(p, box, item) {
    if (this.boxes.has(box.id) && this.boxAdd(box, item)) return;
    // Kiste war leer (und ist verschwunden): neue Kiste an derselben Stelle
    const nb = { id: this.nextBoxId++, x: box.x, y: box.y, z: box.z, name: box.name, owner: box.owner, t0: this.time, items: [], dirty: true };
    this.boxes.set(nb.id, nb);
    this.boxAdd(nb, item);
  }

  // KI an einer Kiste: bessere Waffen als die schlechteste eigene von selbst tauschen
  botLootBox(p, b) {
    const guns = p.slots.filter((s) => s && BASE_WEAPONS[s.w].type === 'gun');
    if (guns.length < p.slots.length - 1) return; // freie Plätze füllt autoTake schon
    const worth = (w, r) => BASE_WEAPONS[w].tier + (r || 0) * 0.8;
    let worst = -1;
    let worstV = Infinity;
    for (let i = 1; i < p.slots.length; i++) {
      const s = p.slots[i];
      if (!s) continue;
      const v = worth(s.w, s.r) + (s.ammo > 0 ? 0 : -3);
      if (v < worstV) {
        worstV = v;
        worst = i;
      }
    }
    if (worst < 0) return;
    let pickIt = null;
    let pickV = worstV + 0.5;
    for (const it of b.items) {
      if (it.t !== 'weapon' || it.a <= 0 || p.slots.some((s) => s && s.w === it.w)) continue;
      const v = worth(it.w, it.r);
      if (v > pickV) {
        pickV = v;
        pickIt = it;
      }
    }
    if (!pickIt) return;
    p.active = worst;
    this.takeBoxItem(p, b, pickIt);
  }

  // Waffenplatz aus einer Waffe am Boden (Munition nach Rucksack begrenzt, Aufsätze kommen mit)
  slotFromLoot(p, it) {
    const att = cleanAttach(it.w, it.m | 0);
    return { w: it.w, r: it.r, ammo: capAmmo(it.w, it.a, p.bp, att), att };
  }

  // Aufsätze m (Bitfeld) an die Waffe slot: freie Plätze füllen, belegte Plätze bleiben; was nicht passt oder
  // keinen Platz hat, fällt als eigene Beute neben at
  mergeAttachments(slot, m, at, box = null) {
    for (const id of attachList(m | 0)) {
      if (attachFits(id, slot.w) && !attachAt(slot.att | 0, ATTACHMENTS[id].slot)) slot.att = withAttach(slot.att | 0, id);
      else if (box) this.boxAdd(box, { t: 'attach', r: attachKind(id) });
      else this.addLoot({ t: 'attach', r: attachKind(id), x: at.x + (this.rand() - 0.5), z: at.z + (this.rand() - 0.5) });
    }
  }

  // Waffe für einen Aufsatz beim automatischen Aufnehmen: passend und Platz frei, gehaltene Waffe zuerst
  attachTarget(p, id) {
    const A = ATTACHMENTS[id];
    if (!A) return null;
    const order = [p.slots[p.active], ...p.slots];
    for (const s of order) {
      if (s && attachFits(id, s.w) && !attachAt(s.att | 0, A.slot)) return s;
    }
    return null;
  }

  // Taste E bei einem Aufsatz: an die gehaltene Waffe tauschen (der alte fällt auf den Boden). true = getauscht
  swapAttachment(p, it) {
    const s = p.slots[p.active];
    const id = ATTACH_IDS[it.r];
    if (!s || !attachFits(id, s.w)) return false;
    const old = attachAt(s.att | 0, ATTACHMENTS[id].slot);
    if (old === id) return false;
    s.att = withAttach(s.att | 0, id);
    magOf(s); // kleineres Magazin: überzählige Schuss bleiben in der Reserve
    this.removeLoot(it.id);
    if (old) this.addLoot({ t: 'attach', r: attachKind(old), x: p.x + Math.sin(p.yaw) * 0.6, z: p.z + Math.cos(p.yaw) * 0.6 });
    this.fx.push({ k: 'at', s: p.id, n: it.r, w: weaponIndex(s.w) });
    return true;
  }

  tryPickupWeapon(p) {
    const R2 = PICKUP_RANGE * PICKUP_RANGE;
    let best = null;
    let bestD = Infinity;
    for (const it of this.loot.values()) {
      if (it.t !== 'weapon' && !(it.t === 'attach' && p.slots[p.active] && attachFits(ATTACH_IDS[it.r], p.slots[p.active].w))) continue;
      const dx = it.x - p.x;
      const dz = it.z - p.z;
      const d = dx * dx + dz * dz;
      if (d <= R2 && d < bestD && reachableLoot(this.world,p,it)) {
        bestD = d;
        best = it;
      }
    }
    if (!best) return;
    if (best.t === 'attach') {
      this.swapAttachment(p, best);
      return;
    }
    const same = p.slots.findIndex((s) => s && s.w === best.w);
    if (same >= 0) {
      const s = p.slots[same];
      s.ammo = Math.max(s.ammo, capAmmo(best.w, s.ammo + best.a, p.bp, s.att));
      if (best.r > s.r) s.r = best.r;
      p.active = same;
      this.mergeAttachments(s, best.m, best);
      this.removeLoot(best.id);
      return;
    }
    const free = p.slots.indexOf(null, 1);
    const target = free > 0 ? free : p.active >= 1 ? p.active : 1;
    const old = p.slots[target];
    p.slots[target] = this.slotFromLoot(p, best);
    p.active = target;
    this.removeLoot(best.id);
    if (old) this.addLoot({ t: 'weapon', w: old.w, r: old.r, m: old.att | 0, a: old.ammo, x: p.x + Math.sin(p.yaw) * 0.8, z: p.z + Math.cos(p.yaw) * 0.8 });
  }

  // ---------- Matchende ----------

  checkEnd() {
    if (this.state !== 'playing' || this.finale) return;
    const teams = new Set();
    for (const p of this.players.values()) if (p.alive) teams.add(p.team);
    if (teams.size > 1) return;
    if (teams.size === 1 && FINALE_SECONDS > 0) {
      this.startFinale(this.teamRepresentative([...teams][0]));
      return;
    }
    let winner = teams.size === 1 ? this.teamRepresentative([...teams][0]) : null;
    if (!winner && this.diedThisTick.length) {
      // Alle gleichzeitig ausgeschieden: das Team der zuletzt ausgeschiedenen Figur gewinnt
      winner = this.teamRepresentative(this.diedThisTick[this.diedThisTick.length - 1].team);
    }
    this.endMatch(winner);
  }

  // Team Deathmatch vorbei: team = Siegerteam (1 oder 2) oder 0 bei Gleichstand. Platz 1 = Siegerteam, sonst 2.
  // Mit Sieger folgt die Siegeszeitlupe, bei Gleichstand endet die Partie sofort.
  finishTdm(team) {
    if (this.state !== 'playing' || this.finale) return;
    for (const p of this.players.values()) p.place = team && p.team === team ? 1 : 2;
    if (!team) {
      this.endMatch(null);
      return;
    }
    const winner = this.teamRepresentative(team);
    if (FINALE_SECONDS > 0) this.startFinale(winner);
    else this.endMatch(winner);
  }

  // Wer das Siegerteam im Siegesbild vertritt: stehend vor niedergeschlagen vor ausgeschieden, Menschen zuerst, dann Eliminierungen
  teamRepresentative(team) {
    const score = (m) => (m.alive ? (m.downed ? 2 : 4) : 0) + (m.isBot ? 0 : 1);
    let best = null;
    for (const m of this.teamOf(team)) {
      if (!best || score(m) > score(best) || (score(m) === score(best) && m.kills > best.kills)) best = m;
    }
    return best;
  }

  teamIds(team) {
    return this.teamOf(team).map((m) => m.id);
  }

  // Siegeszeitlupe: Alles läuft verlangsamt weiter, die siegreiche Figur bleibt steuerbar,
  // es scheidet niemand mehr aus. Niedergeschlagene im Siegerteam stehen wieder auf. Nach FINALE_SECONDS folgt endMatch().
  startFinale(winner) {
    this.finale = { winner, left: FINALE_SECONDS };
    for (const m of this.teamOf(winner.team)) {
      m.place = 1;
      this.cancelRevive(m);
      if (m.alive && m.downed) {
        m.downed = false;
        m.revivedBy = null;
        m.hp = Math.max(m.hp, REVIVE_HP);
      }
    }
    this.transport.toRoom(this.id, 'finale', {
      winner: { id: winner.id, name: winner.name, character: winner.character, bot: winner.isBot },
      team: this.teamIds(winner.team),
      seconds: FINALE_SECONDS,
      scale: FINALE_TIME_SCALE,
    });
  }

  endMatch(winner) {
    if (this.state !== 'playing') return;
    this.finale = null;
    this.sendSnapshot();
    this.state = 'ended';
    this.endTimer = END_SCREEN_SECONDS;
    this.winner = winner;
    const winnerTeam = winner ? this.teamIds(winner.team) : [];
    for (const id of winnerTeam) this.players.get(id).place = 1;
    const standings = [...this.players.values()]
      .map((p) => ({
        id: p.id, name: p.name, character: p.character, bot: p.isBot, team: p.team,
        place: p.place || 1, kills: p.kills, damage: Math.round(p.damage),
      }))
      .sort((a, b) => a.place - b.place || b.kills - a.kills);
    const duration = Math.round(this.time);
    this.transport.toRoom(this.id, 'matchEnd', {
      winner: winner ? { id: winner.id, name: winner.name, character: winner.character, bot: winner.isBot } : null,
      winnerTeam,
      team: this.teamSize,
      teams: this.teamCount || this.players.size,
      standings,
      duration,
      event: this.event,
      tdm: this.tdm ? tdmInfo(this) : null,
      closesIn: END_SCREEN_SECONDS,
      replay: this.recorder ? this.recorder.id : null,
    });
    this.log.info?.(`[Raum ${this.id}] Partie beendet. Sieger: ${winner ? winner.name : '–'} (${duration}s)`);
    let saved = null;
    try {
      saved = this.db?.recordMatch({
        roomId: this.id,
        mode: this.mode,
        seed: this.seed,
        map: this.map.id,
        ranked: this.ranked,
        event: this.event,
        teamSize: this.teamSize,
        teamCount: this.teamCount || this.players.size,
        startedAt: this.startedAt ? this.startedAt.toISOString() : new Date().toISOString(),
        endedAt: new Date().toISOString(),
        duration,
        winner: winner ? winner.name : null,
        winnerIsBot: winner ? winner.isBot : false,
        participants: standings.map((s) => {
          const p = this.players.get(s.id);
          // Vom Anti-Cheat markiert: Partie zählt nicht (keine Rangliste, XP, Ranked, Aufgaben)
          const account = p?.cheatFlagged ? null : p?.account || null;
          return {
            ...s, isBot: s.bot, accountId: account?.id || null, accountName: account?.name || null, cheatFlagged: !!p?.cheatFlagged,
            headshots: p?.headshots || 0, revives: p?.revives || 0, longestKill: p?.longestKill || 0,
            weaponKills: p?.weaponKills || {}, seconds: this.survivalSeconds(p), stake: p?.stake || null,
            deaths: p?.deaths || 0,
          };
        }),
      });
    } catch (err) {
      this.log.error?.(`[Raum ${this.id}] Speichern der Partie fehlgeschlagen: ${err.message}`);
    }
    this.sendProgress(saved?.awards || null);
    this.finishReplay(winner, standings, duration);
  }

  // Aufnahme abschließen und eintragen (Konten der Beteiligten, damit sie ihre Replays wiederfinden)
  finishReplay(winner, standings, duration) {
    const rec = this.recorder;
    if (!rec) return;
    this.recorder = null;
    const accounts = [];
    for (const s of standings) {
      const p = this.players.get(s.id);
      if (p?.account && !p.isBot) accounts.push({ accountId: p.account.id, name: p.account.name, place: s.place, kills: s.kills });
    }
    rec.finish({ duration, winner: winner ? winner.name : null }, (bytes) => {
      try {
        this.replays.saved({
          id: rec.id, createdAt: new Date().toISOString(), map: this.map.id, mode: this.mode, teamSize: this.teamSize,
          duration, participants: standings.length, winner: winner ? winner.name : null, bytes, accounts,
        });
        this.log.info?.(`[Raum ${this.id}] Replay ${rec.id} gespeichert (${Math.round(bytes / 1024)} KB)`);
      } catch (err) {
        this.log.error?.(`[Raum ${this.id}] Replay konnte nicht eingetragen werden: ${err.message}`);
      }
    });
  }

  // Wie lange eine Figur in der Partie war (Sekunden; Gewinner bis zum Ende)
  survivalSeconds(p) {
    if (!p) return 0;
    return Math.max(0, Math.round(p.alive || p.place === 1 ? this.time : p.outAt ?? this.time));
  }

  // Nach der Partie: Jede Person erfährt ihre XP, Level, neue Erfolge und Skins sowie die Ranked-Wertung.
  // Gäste bekommen nur die Vorschau, was sie mit einem Konto verdient hätten.
  sendProgress(awards) {
    const total = this.teamCount || this.players.size;
    for (const p of this.players.values()) {
      if (p.isBot || !p.socketId) continue;
      if (p.cheatFlagged) {
        this.transport.toSocket(p.socketId, 'progress', { xp: 0, guest: !p.account, saved: false, achievements: [], skins: [], ranked: null, level: null, flagged: true });
        continue;
      }
      const award = p.account ? awards?.[p.account.id] : null;
      if (award) {
        this.transport.toSocket(p.socketId, 'progress', { ...award, ranked: award.ranked, guest: false });
        continue;
      }
      const xp = matchXp({ place: p.place || 1, total, kills: p.kills, damage: p.damage, revives: p.revives, seconds: this.survivalSeconds(p), ranked: false, event: this.event, won: p.place === 1 });
      // Konto, aber nichts gespeichert (Datenbank fehlt): nur die XP der Partie zeigen
      this.transport.toSocket(p.socketId, 'progress', {
        xp, guest: !p.account, saved: false, achievements: [], skins: [], ranked: null,
        level: p.account ? null : levelFromXp(0),
      });
    }
  }

  // ---------- Netzwerk ----------

  /**
   * Sichtbarkeit für die Übertragung (Schutz gegen "Wallhacks", SEC-003): Ein lebender Spieler
   * bekommt einen Gegner nur, wenn dieser nah ist, gleitet, ausgeschieden ist oder in Sichtlinie
   * steht. Einmal gesehene Gegner bleiben kurz sichtbar, damit sie hinter dünner Deckung nicht flackern.
   * Zuschauer (ausgeschiedene Spieler) sehen alle.
   */
  canSee(viewer, target) {
    if (viewer === target || !viewer.alive || !target.alive || dropShielded(target)) return true;
    if (viewer.team === target.team) return true; // Das eigene Team sieht man immer (Markierungen, Minikarte)
    const dx = target.x - viewer.x;
    const dz = target.z - viewer.z;
    const d2 = dx * dx + dz * dz;
    // Phantomschleier: Gegner sehen die Figur erst aus der Nähe; Aufklärung zeigt Gegner dem ganzen Team
    if (this.veiled(target) && d2 > ABILITIES.veil.reveal ** 2) return false;
    if (this.scans.length && this.scanned(viewer.team, target)) return true;
    if (d2 <= VIS_NEAR * VIS_NEAR) return true;
    if (d2 > VIS_FAR * VIS_FAR) return false;
    const key = viewer.id < target.id ? `${viewer.id}:${target.id}` : `${target.id}:${viewer.id}`;
    let los = this.losCache.get(key);
    if (los === undefined) {
      // Kopf und Körpermitte beider Figuren (geduckt tiefer, so wirkt Deckung hinter halbhohen Hindernissen)
      const ey = viewer.y + eyeHeight(viewer);
      const th = bodyHeight(target);
      los = hasLineOfSight(this.world, viewer.x, ey, viewer.z, target.x, target.y + th * 0.86, target.z)
        || hasLineOfSight(this.world, viewer.x, ey, viewer.z, target.x, target.y + th * 0.5, target.z)
        || hasLineOfSight(this.world, viewer.x, viewer.y + bodyHeight(viewer) * 0.5, viewer.z, target.x, target.y + th * 0.86, target.z);
      this.losCache.set(key, los);
    }
    const memory = viewer.seenUntil || (viewer.seenUntil = new Map());
    if (los) {
      memory.set(target.id, this.time + VIS_MEMORY);
      return true;
    }
    return (memory.get(target.id) || 0) > this.time;
  }

  // Replay: ein Bild mit allem (wie Zuschauer ohne Sichtprüfung), gleiche Felder wie 'state'
  recordFrame(entries, roster, zone, alive, aliveTeams, vehicleEntries, airdrops, extra = {}) {
    const players = [];
    for (const p of this.players.values()) {
      if (!p.alive && this.time - p.outAt > OUT_VISIBLE_SECONDS) continue;
      players.push(entries.get(p.id));
    }
    const common = {
      t: r3(this.time), a: alive, ta: aliveTeams, z: zone, p: players, r: roster, fx: this.fx,
      la: this.lootAdded, lr: this.lootRemoved, v: vehicleEntries.map(([, e]) => e),
    };
    if (airdrops.length) common.ad = airdrops;
    if (this.brokenNow.length) common.bk = this.brokenNow;
    if (extra.ba?.length) common.ba = extra.ba;
    if (extra.br?.length) common.br = extra.br;
    if (extra.rz) common.rz = extra.rz;
    delete extra.ba;
    delete extra.br;
    delete extra.rz;
    Object.assign(common, extra);
    for (const [k, v] of Object.entries(this.snapshotExtras?.() || {})) common[k] = v;
    try {
      this.recorder.frame(common);
    } catch (err) {
      this.log.error?.(`[Raum ${this.id}] Replay-Bild fehlgeschlagen: ${err.message}`);
      this.recorder.abort();
      this.recorder = null;
    }
  }

  sendSnapshot() {
    const entries = new Map();
    const roster = [];
    let alive = 0;
    for (const p of this.players.values()) {
      if (p.alive) alive++;
      let flags = 0;
      if (p.alive) flags |= FLAG.ALIVE;
      if (p.gliding) flags |= FLAG.GLIDING;
      if (p.onGround) flags |= FLAG.GROUND;
      if (p.sprinting) flags |= FLAG.SPRINT;
      if (p.isBot) flags |= FLAG.BOT;
      if (p.crouching) flags |= FLAG.CROUCH;
      if (p.sliding) flags |= FLAG.SLIDE;
      if (p.riding) flags |= FLAG.RIDING;
      if (p.climbing) flags |= FLAG.CLIMB;
      if (p.vehicle) flags |= FLAG.DRIVE;
      if (this.leaningOut(p)) flags |= FLAG.LEAN;
      if (p.downed) flags |= FLAG.DOWN;
      if (p.reviving) flags |= FLAG.REVIVE;
      if (p.gliding && p.chute === false && !p.riding) flags |= FLAG.FREEFALL;
      if (this.veiled(p)) flags |= FLAG.CLOAK;
      if (p.zip) flags |= FLAG.ZIP;
      const slot = p.slots[p.active];
      entries.set(p.id, [p.id, r2(p.x), r2(p.y), r2(p.z), r3(p.yaw), r3(p.pitch), Math.max(0, Math.ceil(p.hp)), Math.ceil(p.armor), flags, weaponIndex(slot ? slot.w : 'blade'), p.kills, slot ? slot.r : 0, p.vest * 4 + p.helmet, p.heal ? p.heal.i + 1 : 0, slot ? slot.att | 0 : 0, p.bp]);
      // Für alle Spieler: nur Status und Eliminierungen (für Übersicht und Killfeed), keine Position
      roster.push([p.id, p.alive ? 1 : 0, p.kills]);
    }
    const zone = this.zone.serialize();
    const aliveTeams = this.teamSize > 1 ? this.aliveTeamCount() : alive;
    const vehicleEntries = this.vehicleList.map((v) => [v, serializeVehicleState(v)]);
    const airdrops = this.airdrops.map(serializeAirdrop);
    // Kuppel: [ID, x, y, z, Radius, Restzeit]
    const domes = this.domes.map((d) => [d.id, r2(d.x), r2(d.y), r2(d.z), d.r, r2(d.until - this.time)]);
    const tdmState = this.tdm ? tdmInfo(this) : null;
    // Death Boxes: neue oder geänderte [ID, x, y, z, Seltenheit, Anzahl, Name], entfernte IDs; Rote Zone
    const boxesAdded = [];
    for (const b of this.boxes.values()) {
      if (!b.dirty) continue;
      b.dirty = false;
      boxesAdded.push([b.id, r2(b.x), r2(b.y), r2(b.z), boxTier(b.items), b.items.length, b.name]);
    }
    const boxesRemoved = this.boxesRemoved;
    const redZone = this.serializeRedZone();
    if (this.recorder) {
      // Replay: Kuppeln, benutzte Funktürme und Team-Deathmatch-Stand gehören zur Gott-Sicht dazu
      const extra = {};
      if (domes.length) extra.dm = domes;
      if (this.beaconsUsed.size) extra.bu = [...this.beaconsUsed];
      if (tdmState) extra.ev = tdmState;
      if (boxesAdded.length) extra.ba = boxesAdded;
      if (boxesRemoved.length) extra.br = boxesRemoved;
      if (redZone) extra.rz = redZone;
      this.recordFrame(entries, roster, zone, alive, aliveTeams, vehicleEntries, airdrops, extra);
    }
    this.losCache = new Map();
    for (const viewer of this.players.values()) {
      if (!viewer.socketId) continue;
      const visible = new Set();
      const players = [];
      for (const target of this.players.values()) {
        if (!target.alive && target !== viewer && this.time - target.outAt > OUT_VISIBLE_SECONDS) continue;
        if (this.canSee(viewer, target)) {
          visible.add(target.id);
          players.push(entries.get(target.id));
        }
      }
      // Fahrzeuge: stehende bis zur Sichtweite, besetzte nur, wenn man den Fahrer sehen darf
      const vehicles = [];
      for (const [v, entry] of vehicleEntries) {
        // Besetzt: sichtbar, wenn man selbst drin sitzt oder einen der Insassen sehen darf
        const aboard = v.seats.some((q) => q);
        if (viewer.vehicle === v || (withinRange(viewer, v, VIS_FAR) && (!aboard || v.seats.some((q) => q && visible.has(q.id))))) vehicles.push(entry);
      }
      // Effekte nur, wenn der Verursacher bzw. das Ziel sichtbar ist (oder man selbst beteiligt ist)
      const fx = this.fx.filter((f) => {
        if (f.k === 'h') return f.v === viewer.id || f.a === viewer.id || visible.has(f.v);
        if (f.k === 'vd') return f.a === viewer.id || withinRange(viewer, f, VIS_FAR);
        if (f.k === 'vc' || f.k === 'vx' || f.k === 'rx' || f.k === 'gt' || f.k === 'gx' || f.k === 'gs' || f.k === 'wh' || f.k === 'sh') return withinRange(viewer, f, VIS_FAR);
        if (f.k === 'rl') return f.s === viewer.id || visible.has(f.s) || withinRange(viewer, f, VIS_FAR);
        return f.s === viewer.id || visible.has(f.s);
      });
      const common = { t: r3(this.time), a: alive, ta: aliveTeams, z: zone, p: players, r: roster, fx, la: this.lootAdded, lr: this.lootRemoved, v: vehicles };
      // Versorgungskisten (für alle sichtbar, höchstens 4) und seit dem letzten Snapshot zerstörte Holzteile
      if (airdrops.length) common.ad = airdrops;
      if (tdmState) common.ev = tdmState;
      if (this.brokenNow.length) common.bk = this.brokenNow;
      // Schildkuppeln in Sichtweite und benutzte Funktürme
      if (domes.length) common.dm = domes.filter((d) => withinRange(viewer, { x: d[1], z: d[3] }, VIS_FAR));
      if (this.beaconsUsed.size) common.bu = [...this.beaconsUsed];
      if (boxesAdded.length) common.ba = boxesAdded;
      if (boxesRemoved.length) common.br = boxesRemoved;
      if (redZone) common.rz = redZone;
      const me = {
        s: viewer.lastSeq,
        x: r3(viewer.x), y: r3(viewer.y), z: r3(viewer.z), vx: r3(viewer.vx), vz: r3(viewer.vz), vy: r3(viewer.vy),
        g: viewer.onGround ? 1 : 0,
        gl: viewer.gliding ? (viewer.chute === false ? 2 : 1) : 0, // 2 = freier Fall (Schirm noch zu)
        // Für den Abgleich der Vorhersage: [Ducktaste gehalten, geduckt, rutscht, Slidezeit, Abklingzeit, klettert, Sprungtaste gehalten, Luftsprünge]
        // Index 8: niedergeschlagen (kriecht)
        mv: [viewer.crouchHeld ? 1 : 0, viewer.crouching ? 1 : 0, viewer.sliding ? 1 : 0, r3(viewer.slideT || 0), r3(viewer.slideCd || 0), viewer.climbing ? 1 : 0, viewer.jumpHeld ? 1 : 0, viewer.airJumps || 0, viewer.downed ? 1 : 0, viewer.climbSpent ? 1 : 0, r3(viewer.climbBase || 0), viewer.climbHold ? 1 : 0],
        // Wiederbeleben: [Fortschritt 0–1, ID der anderen Person, 1 = ich helfe / 2 = mir wird geholfen] oder 0
        rv: reviveInfo(viewer),
        rd: viewer.riding ? 1 : 0,
        // Eigenes Fahrzeug für die Vorhersage: [ID, Typ, x, y, z, Richtung, Tempo, vy, am Boden]
        dv: viewer.vehicle && viewer.seat === 0 ? serializeDrive(viewer.vehicle) : null,
        // Als Mitfahrer: [Fahrzeug-ID, Platz]
        vs: viewer.vehicle && viewer.seat > 0 ? [viewer.vehicle.id, viewer.seat] : 0,
        // Waffen: [Index, alle Schuss, Seltenheit, davon im Magazin]
        // Index 4: Aufsätze (Bitfeld, shared/attachments.js)
        sl: viewer.slots.map((sl) => (sl ? [WEAPON_IDS.indexOf(sl.w), sl.ammo, sl.r, magOf(sl), sl.att | 0] : null)),
        // Nachladen: [vergangene Zeit, Dauer] oder 0
        rl: viewer.reload ? [r2(viewer.reload.t), r2(viewer.reload.time)] : 0,
        ac: viewer.active,
        gr: [viewer.gren[0], viewer.gren[1]], // Granaten [Spreng, Rauch]
        eq: [viewer.vest, viewer.helmet, viewer.bp], // Weste, Helm und Rucksack (Stufe 0–3)
        hi: viewer.heals.slice(), // Heil-Items [Verband, Medikit, Schildtrank]
        hl: viewer.heal ? [viewer.heal.i, r2(viewer.heal.t), viewer.heal.time] : 0, // laufende Heilung
        gh: viewer.grenHold,
        hp: Math.max(0, Math.ceil(viewer.hp)),
        ar: Math.ceil(viewer.armor),
        k: viewer.kills,
        cd: r2(viewer.cooldown),
        out: this.zone.isOutside(viewer.x, viewer.z) ? 1 : 0,
        // Seilrutsche, Sprungpad und Dash für die Vorhersage:
        // [Seil (ID + 1, 0 = keins), Stelle am Seil, Richtung, Greifpause, sichere Landung, E gehalten, Dash-Zeit, Dash x, Dash z, Fähigkeitstaste gehalten]
        tv: [viewer.zip || 0, r3(viewer.zipT || 0), viewer.zipDir || 0, r3(viewer.zipCd || 0), viewer.padSafe ? 1 : 0, viewer.useHeld ? 1 : 0, r3(viewer.dashT || 0), r2(viewer.dashX || 0), r2(viewer.dashZ || 0), viewer.abHeld ? 1 : 0],
        // Fähigkeit: [Abklingzeit, Restdauer der Wirkung (Schleier)]
        ab: [r2(viewer.abCd || 0), this.veiled(viewer) ? r2(viewer.veilUntil - this.time) : 0],
        // Funkturm: [Fortschritt 0–1, Turm-ID] oder 0
        bc: viewer.recalling ? [r2(viewer.recalling.t / BEACON.seconds), viewer.recalling.b.id] : 0,
      };
      // Aufklärung: Gegner, die das eigene Team gerade sieht (Markierung durch Wände)
      const sc = this.scans.length ? this.scannedIds(viewer.team) : null;
      if (sc?.length) me.sc = sc;
      // Death Box in Reichweite: [Kisten-ID, Name, Beuteliste (Einträge wie Beute am Boden, ohne Ort)]
      const box = this.boxNear(viewer);
      if (box) me.bx = [box.id, box.name, box.items.map(serializeBoxItem)];
      this.transport.toSocket(viewer.socketId, 'state', common, me);
    }
    this.fx = [];
    this.lootAdded = [];
    this.lootRemoved = [];
    this.brokenNow = [];
    this.boxesRemoved = [];
  }
}

function serializeBoxItem(it) {
  const o = { i: it.id, t: it.t };
  if (it.t === 'weapon') {
    o.w = it.w;
    o.r = it.r;
    o.a = it.a;
    if (it.m) o.m = it.m;
  } else if (it.t === 'backpack' || it.t === 'attach' || it.t === 'helmet') o.r = it.r;
  else if (it.t === 'vest') {
    o.r = it.r;
    o.a = it.a;
  } else o.a = it.a;
  return o;
}

// Versorgungskiste im Snapshot: [ID, x, y (Boden), z, Startzeit, Zustand 0 fällt/1 gelandet/2 offen, Öffnungszeit]
function serializeAirdrop(d) {
  return [d.id, r2(d.x), r2(d.y), r2(d.z), r3(d.t0), d.state, d.openT ? r2(d.openT) : 0];
}

function reviveInfo(p) {
  if (p.reviving) return [r2(p.reviveT / REVIVE_SECONDS), p.reviving.id, 1];
  const by = p.revivedBy;
  if (p.downed && by && by.reviving === p) return [r2(by.reviveT / REVIVE_SECONDS), by.id, 2];
  return 0;
}

function withinRange(a, b, range) {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return dx * dx + dz * dz <= range * range;
}

// Fahrzeug als Kreise vorn und hinten (für Zusammenstöße zweier Fahrzeuge)
function circles(v, T) {
  const r = T.width / 2;
  const off = Math.max(0, T.length / 2 - r);
  const fx = -Math.sin(v.h);
  const fz = -Math.cos(v.h);
  return off > 0
    ? [{ x: v.x + fx * off, z: v.z + fz * off, r }, { x: v.x - fx * off, z: v.z - fz * off, r }]
    : [{ x: v.x, z: v.z, r }];
}

// Fahrzeug beim Partiestart (vollständig)
export function serializeVehicle(v) {
  return { i: v.id, t: v.type, x: r2(v.x), y: r2(v.y), z: r2(v.z), h: r3(v.h), hp: Math.max(0, Math.ceil(v.hp)), mhp: v.maxHp };
}

// Fahrzeug im Snapshot: [ID, Typ (Index), x, y, z, Richtung, LP, Fahrer-ID (0 = leer), Tempo, Lenkung,
//   Insassen je Platz (IDs, 0 = frei; Platz 0 = Fahrer), am Boden (1/0)]
function serializeVehicleState(v) {
  return [v.id, VEHICLE_KINDS.indexOf(v.type), r2(v.x), r2(v.y), r2(v.z), r3(v.h), Math.max(0, Math.ceil(v.hp)), v.driver ? v.driver.id : 0, r2(v.speed), v.steer || 0, v.seats.map((q) => (q ? q.id : 0)), v.onGround ? 1 : 0];
}

function serializeDrive(v) {
  return [v.id, VEHICLE_KINDS.indexOf(v.type), r3(v.x), r3(v.y), r3(v.z), r3(v.h), r3(v.speed), r3(v.vy), v.onGround ? 1 : 0];
}

// Feld 0: Katana, danach so viele Waffenplätze, wie die Figur tragen kann
// Alle passenden Aufsätze (Versorgungskiste): bestes Visier (das letzte passende in ATTACH_IDS), Schalldämpfer, Magazin
function bestAttachments(w) {
  let m = 0;
  for (const id of ATTACH_IDS) if (id && attachFits(id, w)) m = withAttach(m, id);
  return m;
}

function emptySlots(stats) {
  return [{ w: 'blade', r: 0, ammo: 0 }, ...Array(stats.slots).fill(null)];
}

export function serializeLoot(it) {
  const o = { i: it.id, t: it.t, x: r2(it.x), y: r2(it.y), z: r2(it.z) };
  if (it.t === 'weapon') {
    o.w = it.w;
    o.r = it.r;
    o.a = it.a;
    if (it.m) o.m = it.m;
  } else if (it.t === 'backpack' || it.t === 'attach') {
    o.r = it.r;
  } else if (it.t === 'vest' || it.t === 'helmet') {
    o.r = it.r;
    if (it.t === 'vest') o.a = it.a;
  } else if (it.a) o.a = it.a;
  return o;
}

