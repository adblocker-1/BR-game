// Event-Modi auf dem Server (Regeln in shared/events.js).
// Sniper Showdown und Rocket Mayhem ändern nur Beute und Startwaffe (siehe Room.randomWeapon/startMatch).
// Team Deathmatch: zwei Teams in einer kleinen Arena (feste Zone), Start direkt am Boden ohne Drachen,
// Wiedereinstieg nach TDM.respawn Sekunden mit fester Ausrüstung, kurzer Schutz danach. Sieg mit
// TDM.scoreLimit Ausschaltungen oder nach TDM.timeLimit Sekunden mit mehr Ausschaltungen.
import { TDM } from '../../shared/events.js';
import { BASE_WEAPONS, capAmmo } from '../../shared/weapons.js';
import { vestShield } from '../../shared/gear.js';
import { pointInsideCollider } from '../../shared/world.js';
import { WATER_LEVEL } from '../../shared/constants.js';
import { fireAt } from '../../shared/ruins.js';
import { mulberry32 } from '../../shared/rng.js';
import { BotBrain } from './Bot.js';

// Arena: Mittelpunkt aus dem Startwert (nah an der Kartenmitte, wo am meisten steht), Zone steht still
export function setupTdmArena(room) {
  const rand = mulberry32(room.seed ^ 0x7d3a11);
  const r = TDM.arena[room.map.id] ?? 100;
  const lim = Math.max(0, room.map.half * 0.35);
  const a = rand() * Math.PI * 2;
  const d = Math.sqrt(rand()) * lim;
  const cx = Math.cos(a) * d;
  const cz = Math.sin(a) * d;
  const z = room.zone;
  z.phases = [];
  z.cx = z.from.cx = cx;
  z.cz = z.from.cz = cz;
  z.r = z.from.r = r;
  z.to = { cx, cz, r };
  z.stage = 'final';
  z.timer = 0;
  z.finalDps = TDM.zoneDps;
  z.arena = true;
  // Startpunkte der Teams auf gegenüberliegenden Seiten
  const base = rand() * Math.PI * 2;
  room.tdm = {
    score: [0, 0],
    cx, cz, r,
    bases: [0, 1].map((i) => ({ a: base + i * Math.PI, x: cx + Math.cos(base + i * Math.PI) * r * 0.7, z: cz + Math.sin(base + i * Math.PI) * r * 0.7 })),
    rand,
    spots: [[], []],
  };
  room.tdm.spots = [0, 1].map((i) => spawnSpots(room, room.tdm.bases[i]));
}

// Freie Startplätze rund um den Teamstartpunkt (nicht in Gebäuden, nicht im Wasser oder Feuer)
function spawnSpots(room, base) {
  const w = room.world;
  const T = room.tdm;
  const out = [];
  for (let ring = 0; ring < 8 && out.length < 24; ring++) {
    const R = 3 + ring * 4;
    const n = 6 + ring * 4;
    for (let k = 0; k < n && out.length < 24; k++) {
      const a = (k / n) * Math.PI * 2 + ring * 0.37;
      const x = base.x + Math.cos(a) * R;
      const z = base.z + Math.sin(a) * R;
      if (Math.hypot(x - T.cx, z - T.cz) > T.r - 6) continue;
      if (pointInsideCollider(w, x, z, 0.8)) continue;
      const y = w.heightAt(x, z);
      if (y < WATER_LEVEL + 0.4) continue;
      if (w.fires?.length && fireAt(w, x, y + 1, z, 2)) continue;
      out.push({ x, z });
    }
  }
  if (!out.length) out.push({ x: base.x, z: base.z });
  return out;
}

// Figur an einen Startplatz ihres Teams stellen, Blick zur Arenamitte
export function placeTdmPlayer(room, p) {
  const T = room.tdm;
  const side = (p.team - 1) % 2;
  const spots = T.spots[side];
  // Platz möglichst weit weg von Gegnern
  let best = spots[0];
  let bestD = -1;
  for (let i = 0; i < 6; i++) {
    const s = spots[Math.floor(T.rand() * spots.length)];
    let near = Infinity;
    for (const q of room.players.values()) {
      if (!q.alive || q.team === p.team || q === p) continue;
      near = Math.min(near, Math.hypot(q.x - s.x, q.z - s.z));
    }
    if (near > bestD) {
      bestD = near;
      best = s;
    }
  }
  p.x = best.x + (T.rand() - 0.5) * 1.2;
  p.z = best.z + (T.rand() - 0.5) * 1.2;
  p.y = room.world.heightAt(p.x, p.z);
  p.vx = p.vz = p.vy = 0;
  p.riding = false;
  p.gliding = false;
  p.chute = undefined;
  p.jumpChute = false;
  p.onGround = true;
  p.fallTop = null;
  p.fallDrop = 0;
  p.airJumps = 0;
  p.climbing = false;
  p.sliding = false;
  p.crouching = false;
  p.yaw = Math.atan2(-(T.cx - p.x), -(T.cz - p.z));
  p.pitch = 0;
  p.lastInputAt = 0;
}

// Feste Ausrüstung: zwei Waffen (zufällige Zusammenstellung), Rucksack 3, Weste, ein Verband, eine Sprenggranate
export function giveTdmLoadout(room, p) {
  const set = TDM.loadouts[Math.floor(room.tdm.rand() * TDM.loadouts.length)];
  p.slots = [{ w: 'blade', r: 0, ammo: 0 }, ...Array(p.stats.slots).fill(null)];
  // Rucksack Stufe 3 (ab 1.46.0), damit die Reserve von drei Munitionspaketen Platz hat
  p.bp = 3;
  set.forEach((w, i) => {
    if (i + 1 >= p.slots.length) return;
    p.slots[i + 1] = { w, r: TDM.rarity, ammo: capAmmo(w, BASE_WEAPONS[w].ammoPickup * 3, p.bp) };
  });
  p.active = 1;
  p.vest = 1;
  p.armor = vestShield(1);
  p.helmet = 0;
  p.heals = [1, 0, 0];
  p.heal = null;
  p.gren = [1, 0];
  p.grenHold = 0;
  p.reload = null;
  p.cooldown = 0;
  p.bloom = 0;
}

// Ausgeschieden: Punkt fürs gegnerische Team, Wiedereinstieg vormerken
export function tdmEliminated(room, v) {
  v.deaths = (v.deaths || 0) + 1;
  v.respawnAt = room.time + TDM.respawn;
  const k = v.killer ? room.players.get(v.killer.id) : null;
  if (k && k.team !== v.team) room.tdm.score[(k.team - 1) % 2] += 1;
}

export function respawn(room, p) {
  p.alive = true;
  p.hp = p.maxHp;
  p.downed = false;
  p.killedBy = null;
  p.killer = null;
  p.outCause = null;
  p.respawnAt = 0;
  p.zoneAcc = 0;
  p.fireAcc = 0;
  p.queue.length = 0;
  p.hist = [];
  p.protectUntil = room.time + TDM.protect;
  // Fähigkeiten, Seilrutschen und Funkturm (ab 1.47.0) zurücksetzen
  p.abCd = 0;
  p.veilUntil = 0;
  p.dashT = 0;
  p.zip = 0;
  p.zipCd = 0;
  p.padSafe = false;
  p.recalling = null;
  giveTdmLoadout(room, p);
  placeTdmPlayer(room, p);
  p.justMoved = true; // Anti-Cheat: der Sprung zum Startpunkt ist kein Teleport
  if (p.isBot) p.brain = new BotBrain(room, p, mulberry32(room.seed + p.id * 7919 + Math.round(room.time * 10)));
  if (p.socketId) {
    room.transport.toSocket(p.socketId, 'respawned', { x: p.x, y: p.y, z: p.z, yaw: p.yaw, protect: TDM.protect });
  }
}

// Je Tick: Wiedereinstiege und Ende (Punktgrenze oder Zeit)
export function tickTdm(room) {
  if (room.finale) return;
  for (const p of room.players.values()) {
    if (p.alive || !p.respawnAt || room.time < p.respawnAt) continue;
    // Wer die Partie verlassen hat, kommt nicht zurück
    if (!p.isBot && !p.connected) continue;
    respawn(room, p);
  }
  const [a, b] = room.tdm.score;
  if (a >= TDM.scoreLimit || b >= TDM.scoreLimit || room.time >= TDM.timeLimit) {
    room.finishTdm(a === b ? 0 : a > b ? 1 : 2);
  }
}

// Für den Snapshot: { s: [Punkte Team 1, Team 2], t: Restsekunden }
export function tdmInfo(room) {
  return { s: room.tdm.score.slice(), t: Math.max(0, Math.ceil(TDM.timeLimit - room.time)), g: TDM.scoreLimit };
}
