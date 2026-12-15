// Ein Raum = eine Partie. Der Raum simuliert serverseitig maßgeblich:
// Bewegung, Treffer, Lebenspunkte, Beute, Zone, Ausscheiden und Sieg.
import {
  TICK_DT, FINALE_SECONDS, FINALE_TIME_SCALE, SNAPSHOT_EVERY_TICKS, KEY, FLAG, MAX_ARMOR, PLAYER_HEIGHT,
  PICKUP_RANGE, HEADSHOT_HEIGHT, MEDKIT_HEAL, ARMOR_PICKUP,
} from '../../shared/constants.js';
import { CHARACTER_IDS, BOT_NAMES, characterStats } from '../../shared/characters.js';
import { WEAPON_IDS, weaponIndex, weaponStats, clampRarity, BASE_WEAPONS, damageAtDistance, addBloom, decayBloom, spreadFactor } from '../../shared/weapons.js';
import { mulberry32, pick, pickWeighted, randRange } from '../../shared/rng.js';
import {
  createWorld, stepPlayer, aimPivot, aimDirection, raycastWorld, rayCylinder,
  hasLineOfSight, reachableLoot, bodyHeight, eyeHeight, fallDamage,
} from '../../shared/world.js';
import { createDragonRoute, dragonAt, dragonYaw } from '../../shared/dragon.js';
import { Zone } from './Zone.js';
import { getMap } from '../../shared/maps.js';
import { BotBrain } from './Bot.js';

const MAX_QUEUE = 12;
const MAX_TOKENS = 5;
const IDLE_AFTER = 0.3; // Sekunden ohne Eingabe -> Server simuliert Leerlauf (Schwerkraft/Gleiten)
const END_SCREEN_SECONDS = 12;
const DISMOUNT_SPREAD = 7; // m: Absprungpunkte nebeneinander, damit niemand ineinander startet
const HIT_RADIUS = 0.55;
// Lag-Ausgleich: Treffer werden gegen die Positionen geprüft, die der Schütze beim Abdrücken sah
// (Client zeigt Gegner um INTERP_DELAY plus Laufzeit verzögert). Höchstens so weit zurück:
const MAX_REWIND = 0.4; // Sekunden
const HISTORY_LEN = 16; // Positionsverlauf je Spieler (30 Hz => gut 0,5 s)
// Sichtbarkeit in Snapshots (SEC-003)
const VIS_NEAR = 22; // Meter: immer übertragen (verhindert Aufpoppen an Ecken)
const VIS_FAR = 260; // Meter: darüber nie (Reichweite des Präzisionsgewehrs)
const VIS_MEMORY = 0.6; // Sekunden: nach Sichtverlust noch übertragen

const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;

// Seltenheit der Bodenbeute: Standard, Selten, Episch, Legendär
const RARITY_WEIGHTS = [[0, 52], [1, 30], [2, 14], [3, 4]];
const RARITY_WEIGHTS_RICH = [[0, 25], [1, 35], [2, 27], [3, 13]];

export class Room {
  /**
   * @param {object} opts
   * @param {string} opts.id
   * @param {'single'|'multi'} opts.mode
   * @param {string|null} opts.code  Raumcode für private Lobbys (nur Mehrspieler)
   * @param {number} opts.maxPlayers
   * @param {number} opts.lobbyWait Sekunden Wartezeit in öffentlichen Lobbys
   * @param {object} opts.transport { toRoom(id, ev, ...args), toSocket(sid, ev, ...args), leaveRoom(sid, id) }
   * @param {object} opts.db
   * @param {object} opts.log
   * @param {number} [opts.seed]
   * @param {string} [opts.map] Karten-ID aus shared/maps.js (Standard: Bergtal)
   * @param {boolean} [opts.fillBots]
   */
  constructor(opts) {
    this.id = opts.id;
    this.mode = opts.mode;
    this.code = opts.code || null;
    this.maxPlayers = opts.maxPlayers;
    this.lobbyWait = opts.lobbyWait;
    this.transport = opts.transport;
    this.db = opts.db;
    this.log = opts.log || console;
    this.fillBots = opts.fillBots !== false;
    this.seed = (opts.seed ?? Math.floor(Math.random() * 2 ** 31)) >>> 0;
    this.map = getMap(opts.map);
    this.rand = mulberry32(this.seed ^ 0x5bd1e995);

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
    this.lootAdded = [];
    this.lootRemoved = [];
    this.diedThisTick = [];
    this.losCache = new Map();
    this.lobbyDirty = true;
    this.createdAt = Date.now();
    this.startedAt = null;
    this.winner = null;
    this.finale = null; // { winner, left }: Siegeszeitlupe läuft
  }

  // ---------- Verwaltung ----------

  get humans() {
    return [...this.players.values()].filter((p) => !p.isBot);
  }

  get connectedHumans() {
    return [...this.players.values()].filter((p) => !p.isBot && p.connected);
  }

  canJoin() {
    return (this.state === 'lobby' || this.state === 'countdown') && this.humans.length < this.maxPlayers;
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
      queue: [], tokens: 3, lastSeq: -1, lastQueuedSeq: -1, lastInputAt: 0, prevKeys: 0,
      kills: 0, damage: 0, place: 0, killedBy: null, zoneAcc: 0, brain: null,
      hist: [], viewT: null,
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

  addHuman(socketId, name, character, keyHash = null) {
    const p = this.createPlayer({ name: this.uniqueName(name), character, isBot: false, socketId });
    p.keyHash = keyHash;
    this.bySocket.set(socketId, p);
    if (this.hostId === null) this.hostId = p.id;
    this.lobbyDirty = true;
    if (this.mode === 'single') {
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
      this.close(`keine verbundenen Spieler mehr (${reason})`);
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
    return {
      room: this.id,
      code: this.code,
      mode: this.mode,
      map: this.map.id,
      state: this.state,
      countdown: Math.ceil(this.countdown),
      lobbyTimer: Math.ceil(Math.max(0, this.lobbyTimer)),
      hostId: this.hostId,
      max: this.maxPlayers,
      humans: humans.length,
      bots: this.fillBots ? Math.max(0, this.maxPlayers - humans.length) : 0,
      players: humans.map((p) => ({ id: p.id, name: p.name, character: p.character })),
    };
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
    p.queue.push(input);
    if (p.queue.length > MAX_QUEUE) {
      const dropped = p.queue.shift();
      p.lastSeq = dropped.s;
    }
  }

  // ---------- Hauptschleife ----------

  tick(dt = TICK_DT) {
    this.tickCount++;
    switch (this.state) {
      case 'lobby':
        if (this.mode === 'multi' && this.humans.length > 0) {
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
        if (this.endTimer <= 0) this.close('Partie beendet');
        break;
      default:
        break;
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
        bot.brain = new BotBrain(this, bot, mulberry32(this.seed + bot.id * 7919));
      }
    }

    // Alle starten auf dem Drachen, der in gerader Linie über die Karte fliegt (Leertaste: abspringen)
    this.dragon = createDragonRoute(mulberry32(this.seed ^ 0x6d2b79f5), this.map.half, this.map.dragon?.offset);
    // Schnelle Karten: alle starten mit einer Pistole im zweiten Feld
    const startWeapon = this.map.fast?.startWeapon;
    const seat = dragonAt(this.dragon, 0);
    for (const p of this.players.values()) {
      p.x = seat.x;
      p.y = seat.y;
      p.z = seat.z;
      p.vx = p.vz = p.vy = 0;
      p.riding = true;
      p.gliding = true; // wie im Gleitflug: nicht treffbar, keine Beute, kein Zonenschaden
      p.onGround = false;
      p.yaw = dragonYaw(this.dragon);
      p.lastInputAt = 0;
      if (startWeapon && !p.slots[1]) p.slots[1] = { w: startWeapon, r: 0, ammo: BASE_WEAPONS[startWeapon].ammoPickup };
    }

    this.spawnLoot();
    this.state = 'playing';

    const roster = [...this.players.values()].map((p) => ({ id: p.id, name: p.name, character: p.character, bot: p.isBot }));
    const loot = [...this.loot.values()].map(serializeLoot);
    const humanCount = this.humans.length;
    for (const p of this.players.values()) {
      if (!p.socketId) continue;
      this.transport.toSocket(p.socketId, 'matchStart', {
        seed: this.seed,
        map: this.map.id,
        room: this.id,
        mode: this.mode,
        you: p.id,
        players: roster,
        loot,
        zone: this.zone.serialize(),
        dragon: this.dragon,
        humans: humanCount,
        max: this.maxPlayers,
      });
    }
    this.log.info?.(`[Raum ${this.id}] Partie gestartet: ${humanCount} Mensch(en), ${this.players.size - humanCount} KI`);
  }

  spawnLoot() {
    const chance = { district: 1, center: 1, tower: 1, shrine: 0.9, house: 0.85, crate: 0.8, well: 0.6, open: 0.45 };
    let weapons = 0;
    const fast = this.map.fast;
    for (const spot of this.world.lootSpots) {
      if (this.rand() > (chance[spot.kind] ?? 0.5) * (fast?.lootChance ?? 1)) continue;
      const type = pickWeighted(this.rand, [['weapon', 42], ['ammo', 24], ['medkit', 18], ['armor', 16]]);
      if (type === 'weapon') {
        weapons++;
        const rich = spot.kind === 'center' || spot.kind === 'tower' || (fast?.richLoot && this.rand() < 0.5);
        this.addLoot({ t: 'weapon', ...this.randomWeapon(rich), x: spot.x, y: spot.y, z: spot.z }, false);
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

  // Waffentyp und Seltenheit getrennt würfeln; besondere Orte (Zentrum, Türme) liefern Besseres.
  randomWeapon(rich) {
    const w = pickWeighted(this.rand, rich
      ? [['rifle', 18], ['dmr', 12], ['sniper', 10], ['lmg', 10], ['shotgun', 12], ['autoshotgun', 10], ['smg', 12], ['revolver', 10], ['pistol', 6]]
      : [['pistol', 20], ['revolver', 12], ['smg', 16], ['shotgun', 14], ['autoshotgun', 7], ['rifle', 13], ['lmg', 6], ['dmr', 7], ['sniper', 5]]);
    const r = pickWeighted(this.rand, rich ? RARITY_WEIGHTS_RICH : RARITY_WEIGHTS);
    return { w, r: clampRarity(w, r) };
  }

  addLoot(item, announce = true) {
    const id = this.nextLootId++;
    const it = { id, ...item };
    if (it.t === 'weapon') {
      it.r = clampRarity(it.w, it.r);
      if (typeof it.a !== 'number') it.a = BASE_WEAPONS[it.w].ammoPickup;
    }
    it.y = this.world.heightAt(it.x, it.z);
    this.loot.set(id, it);
    if (announce) this.lootAdded.push(serializeLoot(it));
    return it;
  }

  removeLoot(id) {
    if (this.loot.delete(id)) this.lootRemoved.push(id);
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
      }
    }

    if (this.state !== 'playing') return;

    this.recordHistory();
    this.zone.update(sdt);
    const dps = this.zone.dps;
    for (const p of this.players.values()) {
      if (!p.alive || p.gliding || this.finale) continue;
      if (this.zone.isOutside(p.x, p.z)) {
        p.zoneAcc += dps * dt;
        if (p.zoneAcc >= 1) {
          const dmg = Math.floor(p.zoneAcc);
          p.zoneAcc -= dmg;
          p.hp -= dmg;
          if (p.hp <= 0) this.eliminate(p, null, 'zone');
        }
      } else {
        p.zoneAcc = 0;
      }
    }

    this.autoPickups();
    if (this.finale) {
      this.finale.left -= dt;
      if (this.finale.left <= 0) {
        this.endMatch(this.finale.winner);
        return;
      }
    } else this.checkEnd();

    if (this.state === 'playing' && this.tickCount % SNAPSHOT_EVERY_TICKS === 0) this.sendSnapshot();
  }

  processHuman(p, dt) {
    p.tokens = Math.min(p.tokens + 1, MAX_TOKENS);
    let processed = 0;
    while (p.queue.length && p.tokens >= 1 && p.alive) {
      const inp = p.queue.shift();
      p.tokens -= 1;
      this.applyInput(p, inp, TICK_DT * this.simScale);
      p.lastSeq = inp.s;
      processed++;
    }
    if (!processed && p.alive && this.time - p.lastInputAt > IDLE_AFTER) {
      // Keine Eingaben (Lag/Tab im Hintergrund): Physik trotzdem weiterlaufen lassen
      this.applyInput(p, { k: 0, y: p.yaw, p: p.pitch, w: -1 }, dt);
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
    if (inp.w >= 0 && inp.w < p.slots.length && p.slots[inp.w] && inp.w !== p.active) {
      p.active = inp.w;
      p.bloom = 0;
    }
    const airJumps = p.airJumps;
    stepPlayer(this.world, p, inp.k, inp.y, dt);
    if (p.airJumps > airJumps) this.fx.push({ k: 'dj', s: p.id });
    if (p.fallDrop > 0) this.applyFallDamage(p, p.fallDrop);
    if (!p.alive) return;
    p.cooldown = Math.max(0, p.cooldown - dt);
    const held = p.slots[p.active];
    if (p.bloom) p.bloom = held ? decayBloom(weaponStats(held.w, held.r), p.bloom, dt) : 0;
    const useEdge = (inp.k & KEY.USE) && !(p.prevKeys & KEY.USE);
    p.prevKeys = inp.k;
    if (useEdge && !p.gliding) this.tryPickupWeapon(p);
    if ((inp.k & KEY.FIRE) && !p.gliding && p.cooldown <= 0) this.fire(p);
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
    // Ein Teil des Flugtempos bleibt erhalten, dann bremst der Gleitschirm auf Gleittempo
    p.vx = d.dx * d.speed * 0.45;
    p.vz = d.dz * d.speed * 0.45;
    p.vy = 0;
    p.riding = false;
    p.gliding = true;
    p.onGround = false;
    p.brain?.onDismount();
    this.fx.push({ k: 'j', s: p.id });
  }

  // ---------- Kampf ----------

  fire(p) {
    const slot = p.slots[p.active];
    if (!slot) {
      p.active = 0;
      return;
    }
    const W = weaponStats(slot.w, slot.r);
    if (W.type === 'melee') {
      p.cooldown = W.cooldown;
      this.melee(p, W);
      return;
    }
    if (slot.ammo <= 0) {
      p.cooldown = 0.25;
      return;
    }
    slot.ammo -= 1;
    p.cooldown = W.cooldown;
    const piv = aimPivot(p, p.yaw);
    const base = aimDirection(p.yaw, p.pitch);
    const s = W.spread * p.stats.spread * spreadFactor(p) + (p.bloom || 0);
    p.bloom = addBloom(W, p.bloom || 0);
    for (let i = 0; i < W.pellets; i++) {
      let dx = base.x + (this.rand() - 0.5) * 2 * s;
      let dy = base.y + (this.rand() - 0.5) * 2 * s;
      let dz = base.z + (this.rand() - 0.5) * 2 * s;
      const len = Math.hypot(dx, dy, dz);
      dx /= len; dy /= len; dz /= len;
      this.hitscan(p, piv, dx, dy, dz, W);
    }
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
      e.gliding = p.gliding || !!p.riding;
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
        gliding: k < 0.5 ? a.gliding : b.gliding,
      };
    }
    return h[0];
  }

  hitscan(p, piv, dx, dy, dz, W) {
    const worldT = raycastWorld(this.world, piv.x, piv.y, piv.z, dx, dy, dz, W.range);
    let best = worldT === Infinity ? W.range : worldT;
    let victim = null;
    let victimY = 0;
    let victimHeight = PLAYER_HEIGHT;
    const rewind = this.rewindTime(p);
    for (const q of this.players.values()) {
      if (q === p || !q.alive || q.gliding) continue; // Absprungschutz: Gleitende sind nicht treffbar
      const s = this.stateAt(q, rewind);
      if (s.gliding) continue;
      const height = bodyHeight(s);
      const t = rayCylinder(piv.x, piv.y, piv.z, dx, dy, dz, s.x, s.z, HIT_RADIUS, s.y, s.y + height);
      if (t < best) {
        best = t;
        victim = q;
        victimY = s.y;
        victimHeight = height;
      }
    }
    const ex = piv.x + dx * best;
    const ey = piv.y + dy * best;
    const ez = piv.z + dz * best;
    this.fx.push({ k: 't', s: p.id, w: weaponIndex(W.id), r: W.rarity, b: [r2(ex), r2(ey), r2(ez)], h: victim ? 1 : worldT !== Infinity ? 2 : 0 });
    if (victim) {
      // Kopftreffer: oberer Teil der Figur (geduckt entsprechend tiefer)
      const head = ey - victimY >= HEADSHOT_HEIGHT * victimHeight / PLAYER_HEIGHT;
      // Kopftreffer-Attribut verstärkt nur den Bonus über 1 hinaus
      const hs = head ? 1 + (W.headshot - 1) * p.stats.headshot : 1;
      this.applyDamage(victim, damageAtDistance(W, best) * hs, p, W.id, head);
    }
  }

  melee(p, W) {
    this.fx.push({ k: 'm', s: p.id });
    const fx = -Math.sin(p.yaw);
    const fz = -Math.cos(p.yaw);
    const minDot = Math.cos(W.arc);
    let best = null;
    let bestD = Infinity;
    const rewind = this.rewindTime(p);
    for (const q of this.players.values()) {
      if (q === p || !q.alive || q.gliding) continue;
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
    if (best) this.applyDamage(best, W.damage * p.stats.blade, p, W.id, false, W.pierce || 0);
  }

  applyDamage(v, rawAmount, attacker, weaponId, head, pierce = 0) {
    if (!v.alive || this.state !== 'playing') return;
    const amount = Math.max(1, Math.round(rawAmount));
    // pierce: dieser Anteil geht am Schild vorbei direkt auf die Lebenspunkte
    const direct = Math.round(amount * pierce);
    let rest = amount - direct;
    if (v.armor > 0) {
      const absorbed = Math.min(v.armor, rest);
      v.armor -= absorbed;
      rest -= absorbed;
    }
    v.hp -= rest + direct;
    if (attacker) attacker.damage += amount;
    this.fx.push({ k: 'h', v: v.id, a: attacker ? attacker.id : 0, d: amount, hs: head ? 1 : 0 });
    if (v.brain && attacker) v.brain.onDamaged(attacker);
    if (v.hp <= 0) this.eliminate(v, attacker, weaponId);
  }

  // Harte Landung: Schaden geht am Schild vorbei (Gleiten landet immer sicher, siehe stepPlayer)
  applyFallDamage(p, drop) {
    if (this.finale || this.state !== 'playing') return;
    const dmg = fallDamage(drop, p.stats);
    if (dmg > 0) this.applyDamage(p, dmg, null, 'fall', false, 1);
  }

  eliminate(v, killer, cause) {
    if (!v.alive || this.finale) return;
    v.alive = false;
    v.hp = 0;
    v.queue.length = 0;
    let alive = 0;
    for (const p of this.players.values()) if (p.alive) alive++;
    v.place = alive + 1;
    if (killer && killer !== v) killer.kills += 1;
    v.killedBy = killer ? killer.name : null;
    this.diedThisTick.push(v);

    // Waffen fallen lassen
    let i = 0;
    for (const slot of v.slots) {
      if (!slot || slot.w === 'blade') continue;
      const a = (i++ / 2) * Math.PI + this.rand();
      this.addLoot({ t: 'weapon', w: slot.w, r: slot.r, a: Math.max(slot.ammo, Math.ceil(BASE_WEAPONS[slot.w].ammoPickup / 3)), x: v.x + Math.cos(a) * 1.2, z: v.z + Math.sin(a) * 1.2 });
    }
    if (this.rand() < 0.5) this.addLoot({ t: 'medkit', x: v.x, z: v.z });
    v.slots = emptySlots(v.stats);
    v.active = 0;

    const feed = {
      victim: v.name,
      victimId: v.id,
      killer: killer ? killer.name : null,
      killerId: killer ? killer.id : 0,
      cause, // Waffen-ID oder zone/disconnect/leave
      alive,
    };
    this.transport.toRoom(this.id, 'feed', feed);
    if (v.socketId) {
      this.transport.toSocket(v.socketId, 'eliminated', {
        place: v.place,
        by: killer ? killer.name : null,
        cause,
        kills: v.kills,
        damage: v.damage,
        total: this.players.size,
      });
    }
  }

  autoPickups() {
    const R2 = PICKUP_RANGE * PICKUP_RANGE;
    for (const p of this.players.values()) {
      if (!p.alive || p.gliding) continue;
      for (const it of this.loot.values()) {
        const dx = it.x - p.x;
        const dz = it.z - p.z;
        if (dx * dx + dz * dz > R2 || !reachableLoot(this.world,p,it)) continue;
        if (it.t === 'weapon') {
          const same = p.slots.find((s) => s && s.w === it.w);
          if (same) {
            // Gleiche Waffe: Munition übernehmen, bessere Seltenheit ersetzt die schlechtere
            same.ammo += it.a;
            if (it.r > same.r) same.r = it.r;
            this.removeLoot(it.id);
          } else {
            const empty = p.slots.indexOf(null, 1);
            if (empty > 0) {
              p.slots[empty] = { w: it.w, r: it.r, ammo: it.a };
              if (p.active === 0) p.active = empty;
              this.removeLoot(it.id);
            }
          }
        } else if (it.t === 'ammo') {
          let any = false;
          for (const s of p.slots) {
            if (s && BASE_WEAPONS[s.w].type === 'gun') {
              s.ammo += Math.ceil(BASE_WEAPONS[s.w].ammoPickup * 0.5);
              any = true;
            }
          }
          if (any) this.removeLoot(it.id);
        } else if (it.t === 'medkit') {
          if (p.hp < p.maxHp) {
            p.hp = Math.min(p.maxHp, p.hp + MEDKIT_HEAL);
            this.removeLoot(it.id);
          }
        } else if (it.t === 'armor') {
          if (p.armor < MAX_ARMOR) {
            p.armor = Math.min(MAX_ARMOR, p.armor + ARMOR_PICKUP);
            this.removeLoot(it.id);
          }
        }
      }
    }
  }

  tryPickupWeapon(p) {
    const R2 = PICKUP_RANGE * PICKUP_RANGE;
    let best = null;
    let bestD = Infinity;
    for (const it of this.loot.values()) {
      if (it.t !== 'weapon') continue;
      const dx = it.x - p.x;
      const dz = it.z - p.z;
      const d = dx * dx + dz * dz;
      if (d <= R2 && d < bestD && reachableLoot(this.world,p,it)) {
        bestD = d;
        best = it;
      }
    }
    if (!best) return;
    const same = p.slots.findIndex((s) => s && s.w === best.w);
    if (same >= 0) {
      p.slots[same].ammo += best.a;
      if (best.r > p.slots[same].r) p.slots[same].r = best.r;
      p.active = same;
      this.removeLoot(best.id);
      return;
    }
    const free = p.slots.indexOf(null, 1);
    const target = free > 0 ? free : p.active >= 1 ? p.active : 1;
    const old = p.slots[target];
    p.slots[target] = { w: best.w, r: best.r, ammo: best.a };
    p.active = target;
    this.removeLoot(best.id);
    if (old) this.addLoot({ t: 'weapon', w: old.w, r: old.r, a: old.ammo, x: p.x + Math.sin(p.yaw) * 0.8, z: p.z + Math.cos(p.yaw) * 0.8 });
  }

  // ---------- Matchende ----------

  checkEnd() {
    if (this.state !== 'playing' || this.finale) return;
    const alive = [...this.players.values()].filter((p) => p.alive);
    if (alive.length > 1) return;
    if (alive.length === 1 && FINALE_SECONDS > 0) {
      this.startFinale(alive[0]);
      return;
    }
    let winner = alive[0] || null;
    if (!winner && this.diedThisTick.length) {
      // Alle gleichzeitig ausgeschieden: der zuletzt ausgeschiedene gewinnt
      winner = this.diedThisTick[this.diedThisTick.length - 1];
    }
    this.endMatch(winner);
  }

  // Siegeszeitlupe: Alles läuft verlangsamt weiter, die siegreiche Figur bleibt steuerbar,
  // es scheidet niemand mehr aus. Nach FINALE_SECONDS folgt endMatch().
  startFinale(winner) {
    this.finale = { winner, left: FINALE_SECONDS };
    winner.place = 1;
    this.transport.toRoom(this.id, 'finale', {
      winner: { id: winner.id, name: winner.name, character: winner.character, bot: winner.isBot },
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
    if (winner) winner.place = 1;
    const standings = [...this.players.values()]
      .map((p) => ({
        id: p.id, name: p.name, character: p.character, bot: p.isBot,
        place: p.place || 1, kills: p.kills, damage: Math.round(p.damage),
      }))
      .sort((a, b) => a.place - b.place || b.kills - a.kills);
    const duration = Math.round(this.time);
    this.transport.toRoom(this.id, 'matchEnd', {
      winner: winner ? { id: winner.id, name: winner.name, character: winner.character, bot: winner.isBot } : null,
      standings,
      duration,
      closesIn: END_SCREEN_SECONDS,
    });
    this.log.info?.(`[Raum ${this.id}] Partie beendet. Sieger: ${winner ? winner.name : '–'} (${duration}s)`);
    try {
      this.db?.recordMatch({
        roomId: this.id,
        mode: this.mode,
        seed: this.seed,
        startedAt: this.startedAt ? this.startedAt.toISOString() : new Date().toISOString(),
        endedAt: new Date().toISOString(),
        duration,
        winner: winner ? winner.name : null,
        winnerIsBot: winner ? winner.isBot : false,
        participants: standings.map((s) => ({ ...s, isBot: s.bot, keyHash: this.players.get(s.id)?.keyHash || null })),
      });
    } catch (err) {
      this.log.error?.(`[Raum ${this.id}] Speichern der Partie fehlgeschlagen: ${err.message}`);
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
    if (viewer === target || !viewer.alive || !target.alive || target.gliding) return true;
    const dx = target.x - viewer.x;
    const dz = target.z - viewer.z;
    const d2 = dx * dx + dz * dz;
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
      const slot = p.slots[p.active];
      entries.set(p.id, [p.id, r2(p.x), r2(p.y), r2(p.z), r3(p.yaw), r3(p.pitch), Math.max(0, Math.ceil(p.hp)), Math.ceil(p.armor), flags, weaponIndex(slot ? slot.w : 'blade'), p.kills, slot ? slot.r : 0]);
      // Für alle Spieler: nur Status und Eliminierungen (für Übersicht und Killfeed), keine Position
      roster.push([p.id, p.alive ? 1 : 0, p.kills]);
    }
    const zone = this.zone.serialize();
    this.losCache = new Map();
    for (const viewer of this.players.values()) {
      if (!viewer.socketId) continue;
      const visible = new Set();
      const players = [];
      for (const target of this.players.values()) {
        if (this.canSee(viewer, target)) {
          visible.add(target.id);
          players.push(entries.get(target.id));
        }
      }
      // Effekte nur, wenn der Verursacher bzw. das Ziel sichtbar ist (oder man selbst beteiligt ist)
      const fx = this.fx.filter((f) => {
        if (f.k === 'h') return f.v === viewer.id || f.a === viewer.id || visible.has(f.v);
        return f.s === viewer.id || visible.has(f.s);
      });
      const common = { t: r3(this.time), a: alive, z: zone, p: players, r: roster, fx, la: this.lootAdded, lr: this.lootRemoved };
      const me = {
        s: viewer.lastSeq,
        x: r3(viewer.x), y: r3(viewer.y), z: r3(viewer.z), vx: r3(viewer.vx), vz: r3(viewer.vz), vy: r3(viewer.vy),
        g: viewer.onGround ? 1 : 0,
        gl: viewer.gliding ? 1 : 0,
        // Für den Abgleich der Vorhersage: [Ducktaste gehalten, geduckt, rutscht, Slidezeit, Abklingzeit, klettert, Sprungtaste gehalten, Luftsprünge]
        mv: [viewer.crouchHeld ? 1 : 0, viewer.crouching ? 1 : 0, viewer.sliding ? 1 : 0, r3(viewer.slideT || 0), r3(viewer.slideCd || 0), viewer.climbing ? 1 : 0, viewer.jumpHeld ? 1 : 0, viewer.airJumps || 0],
        rd: viewer.riding ? 1 : 0,
        sl: viewer.slots.map((sl) => (sl ? [WEAPON_IDS.indexOf(sl.w), sl.ammo, sl.r] : null)),
        ac: viewer.active,
        hp: Math.max(0, Math.ceil(viewer.hp)),
        ar: Math.ceil(viewer.armor),
        k: viewer.kills,
        cd: r2(viewer.cooldown),
        out: this.zone.isOutside(viewer.x, viewer.z) ? 1 : 0,
      };
      this.transport.toSocket(viewer.socketId, 'state', common, me);
    }
    this.fx = [];
    this.lootAdded = [];
    this.lootRemoved = [];
  }
}

// Feld 0: Energieklinge, danach so viele Waffenplätze, wie die Figur tragen kann
function emptySlots(stats) {
  return [{ w: 'blade', r: 0, ammo: 0 }, ...Array(stats.slots).fill(null)];
}

export function serializeLoot(it) {
  const o = { i: it.id, t: it.t, x: r2(it.x), y: r2(it.y), z: r2(it.z) };
  if (it.t === 'weapon') {
    o.w = it.w;
    o.r = it.r;
    o.a = it.a;
  }
  return o;
}

