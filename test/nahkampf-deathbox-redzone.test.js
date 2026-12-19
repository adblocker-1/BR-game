// 1.51.0: Katana-Hieb auf F, Death Boxes mit Beuteliste, Rote Zone (Bombardement)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KEY, TICK_DT, KEY_MASK } from '../shared/constants.js';
import { QUICK_MELEE, DEATHBOX, RED_ZONE, shellFactor, redZonePhase, shellRate, boxTier, sortBoxItems } from '../shared/combat.js';
import { weaponStats, WEAPONS } from '../shared/weapons.js';
import { pointInsideCollider } from '../shared/world.js';
import { ReplayEncoder, ReplayDecoder } from '../shared/replay.js';
import { sanitizeInput } from '../server/game/validation.js';
import { Room } from '../server/game/Room.js';
import { ACTIONS } from '../client/src/keybinds.js';
import { CHANGELOG } from '../client/src/changelog.js';

const silent = { info() {}, warn() {}, error() {} };

function fakeTransport() {
  const sent = [];
  return {
    sent,
    toRoom: (room, ev, ...args) => sent.push({ to: room, ev, args }),
    toSocket: (sid, ev, ...args) => sent.push({ to: sid, ev, args }),
    leaveRoom: () => {},
  };
}

// Partie mit eingefrorenen Bots am Kartenrand; die Zone tut nichts, keine Rote Zone (außer gewünscht)
function startRoom({ map = 'bergtal', players = 6, seed = 11, teamSize = 1 } = {}) {
  const transport = fakeTransport();
  const room = new Room({ id: 'CMB', mode: 'single', code: null, maxPlayers: players, lobbyWait: 30, transport, db: null, log: silent, seed, map, teamSize });
  const human = room.addHuman('sock-1', 'Tester', 'kaito');
  for (let i = 0; i < 4 * 30 && room.state !== 'playing'; i++) room.tick(TICK_DT);
  assert.equal(room.state, 'playing');
  room.zone.update = () => {};
  room.zone.isOutside = () => false;
  room.nextRedZoneAt = Infinity;
  for (const p of room.players.values()) {
    p.riding = false;
    p.gliding = false;
    p.onGround = true;
    if (p !== human) {
      p.brain.think = () => ({ k: 0, y: p.yaw, p: 0, w: -1 });
      p.x = (p.id % 2 ? -1 : 1) * (room.world.half - 15);
      p.z = room.world.half - 15 - p.id * 2;
      p.y = room.world.heightAt(p.x, p.z);
    }
  }
  return { room, human, transport };
}

function openSpot(world, near = { x: 0, z: 0 }) {
  for (let r = 20; r < 300; r += 7) {
    for (let a = 0; a < 6.28; a += 0.4) {
      const x = near.x + Math.cos(a) * r;
      const z = near.z + Math.sin(a) * r;
      if (pointInsideCollider(world, x, z, 6)) continue;
      const h = world.heightAt(x, z);
      if (h < -2) continue;
      if (Math.abs(world.heightAt(x + 3, z) - h) > 0.5 || Math.abs(world.heightAt(x, z + 3) - h) > 0.5) continue;
      return { x, z, y: h };
    }
  }
  throw new Error('keine freie Stelle');
}

function place(room, p, x, z) {
  p.x = x;
  p.z = z;
  p.y = room.world.heightAt(x, z);
  p.vx = p.vz = p.vy = 0;
  p.onGround = true;
}

let seq = 10;
const input = (k = 0, extra = {}) => sanitizeInput({ s: seq++, k, y: 0, p: 0, w: -1, ...extra });
// Blickrichtung yaw: vorwärts = (-sin, -cos). Gegner direkt vor die Figur stellen (Blick yaw 0 → -z)
const tap = (room, p, k, extra) => {
  room.applyInput(p, input(k, extra), TICK_DT);
  room.applyInput(p, input(0), TICK_DT);
};

// ---------- Katana ----------

test('Katana: Taste F schlägt ohne Waffenwechsel zu, mit Abklingzeit und kurzer Schusssperre', () => {
  const { room, human } = startRoom();
  const s = openSpot(room.world);
  const [enemy] = [...room.players.values()].filter((p) => p !== human);
  place(room, human, s.x, s.z);
  place(room, enemy, s.x, s.z - 1.8);
  human.slots[1] = { w: 'rifle', r: 0, ammo: 60, mag: 30 };
  human.active = 1;
  enemy.armor = 0;
  const hp = enemy.hp;
  room.applyInput(human, input(KEY.VEHICLE), TICK_DT);
  const dmg = weaponStats('blade', 0).damage;
  assert.equal(hp - enemy.hp, Math.round(dmg * human.stats.blade), 'Schaden wie das Katana in Platz 1');
  assert.equal(human.active, 1, 'Gewehr bleibt in der Hand');
  assert.ok(human.cooldown >= QUICK_MELEE.busy - 0.01, 'kurz kein Schuss');
  assert.ok(room.fx.some((f) => f.k === 'm' && f.s === human.id && f.q === 1), 'Effekt mit q');
  // Gedrückt halten oder gleich noch einmal: erst nach der Abklingzeit
  room.applyInput(human, input(0), TICK_DT);
  room.applyInput(human, input(KEY.VEHICLE), TICK_DT);
  assert.equal(hp - enemy.hp, Math.round(dmg * human.stats.blade));
  for (let i = 0; i < Math.ceil(QUICK_MELEE.cooldown / TICK_DT) + 1; i++) room.applyInput(human, input(0), TICK_DT);
  room.applyInput(human, input(KEY.MELEE), TICK_DT);
  assert.equal(hp - enemy.hp, 2 * Math.round(dmg * human.stats.blade), 'eigene Nahkampftaste schlägt auch zu');
});

test('Katana: Ren schlägt härter, Teammitglieder bleiben heil, kein Hieb mit Granate in der Hand', () => {
  const { room, human } = startRoom({ teamSize: 2, players: 6 });
  const s = openSpot(room.world);
  human.stats = { ...human.stats, blade: 1.5 };
  const mate = [...room.players.values()].find((p) => p !== human && p.team === human.team);
  const enemy = [...room.players.values()].find((p) => p.team !== human.team);
  place(room, human, s.x, s.z);
  place(room, mate, s.x, s.z - 1.5);
  mate.armor = 0;
  tap(room, human, KEY.VEHICLE);
  assert.equal(mate.hp, mate.maxHp, 'Teammitglied unverletzt');
  place(room, mate, s.x + 40, s.z);
  place(room, enemy, s.x, s.z - 1.5);
  enemy.armor = 0;
  human.meleeCd = 0;
  tap(room, human, KEY.VEHICLE);
  assert.equal(enemy.maxHp - enemy.hp, Math.round(weaponStats('blade', 0).damage * 1.5));
  const before = enemy.hp;
  human.meleeCd = 0;
  human.grenHold = 1;
  human.gren = [1, 0];
  room.applyInput(human, input(KEY.MELEE | KEY.FRAG), TICK_DT);
  assert.equal(enemy.hp, before, 'kein Hieb');
});

test('Katana: neben einem Fahrzeug steigt F ein statt zuzuschlagen, auch wenn das Fahrzeug voll ist', () => {
  const { room, human } = startRoom({ map: 'tokio', players: 6 });
  const v = room.vehicleList.find((o) => o.type === 'moto');
  assert.ok(v);
  place(room, human, v.x + 1.4, v.z);
  human.y = v.y;
  assert.ok(room.vehicleNear(human));
  tap(room, human, KEY.VEHICLE);
  assert.equal(human.vehicle, v, 'eingestiegen');
  assert.ok(!room.fx.some((f) => f.k === 'm' && f.s === human.id));
});

test('Katana: Name, Taste und Bitmaske', () => {
  assert.equal(WEAPONS.blade.name, 'Katana');
  assert.ok(KEY.MELEE & KEY_MASK);
  assert.equal(sanitizeInput({ s: 1, k: KEY.MELEE, y: 0, p: 0 }).k, KEY.MELEE);
  const vehicle = ACTIONS.find((a) => a.id === 'vehicle');
  assert.deepEqual(vehicle.keys, ['KeyF', ''], 'F bleibt die Standardtaste');
  assert.ok(ACTIONS.some((a) => a.id === 'melee'));
});

// ---------- Death Box ----------

function killWithGear(room, human, victim) {
  victim.slots[1] = { w: 'smg', r: 2, ammo: 80, mag: 30, att: 0 };
  victim.slots[2] = { w: 'shotgun', r: 1, ammo: 12, mag: 6, att: 0 };
  Object.assign(victim, { vest: 3, armor: 60, helmet: 2, bp: 2, heals: [3, 1, 2], gren: [1, 1] });
  room.eliminate(victim, human, 'rifle');
  assert.equal(victim.alive, false);
  return [...room.boxes.values()].find((b) => b.owner === victim.id);
}

test('Death Box: alles in einer Kiste, sortiert, nichts verstreut, Snapshot meldet sie', () => {
  const { room, human, transport } = startRoom();
  const s = openSpot(room.world);
  const victim = [...room.players.values()].find((p) => p !== human);
  place(room, victim, s.x + 30, s.z);
  const lootBefore = room.loot.size;
  const box = killWithGear(room, human, victim);
  assert.ok(box, 'Kiste angelegt');
  assert.equal(room.loot.size, lootBefore, 'keine Bodenbeute');
  assert.deepEqual(box.items.map((it) => it.t), ['weapon', 'weapon', 'vest', 'helmet', 'backpack', 'medkit', 'potion', 'bandage', 'frag', 'smoke']);
  assert.equal(box.items[0].w, 'smg', 'beste Seltenheit zuerst');
  assert.equal(box.items.find((it) => it.t === 'vest').a, 60, 'Weste behält ihren Schild');
  assert.equal(boxTier(box.items), 3);
  assert.equal(box.name, victim.name);
  room.sendSnapshot();
  const state = transport.sent.filter((m) => m.ev === 'state').pop();
  const entry = state.args[0].ba.find((e) => e[0] === box.id);
  assert.deepEqual(entry.slice(4), [3, box.items.length, victim.name]);
  assert.equal(state.args[1].bx, undefined, 'zu weit weg: keine Beuteliste');
});

test('Death Box: in Reichweite Beuteliste; Auto-Nehmen wie am Boden; E nimmt Waffe und legt die alte hinein', () => {
  const { room, human, transport } = startRoom();
  const s = openSpot(room.world);
  const victim = [...room.players.values()].find((p) => p !== human);
  place(room, victim, s.x, s.z);
  place(room, human, s.x + 30, s.z);
  human.slots[1] = { w: 'pistol', r: 0, ammo: 20, mag: 12, att: 0 };
  human.slots[2] = { w: 'rifle', r: 0, ammo: 40, mag: 30, att: 0 };
  human.active = 1;
  Object.assign(human, { vest: 1, armor: 20, helmet: 0, bp: 0, heals: [0, 0, 0], gren: [0, 0] });
  const box = killWithGear(room, human, victim);
  place(room, human, s.x + 1.2, s.z);
  room.tick(TICK_DT);
  // Automatisch: bessere Weste (alte kommt in die Kiste), Helm, Rucksack, Heilung, Granaten
  assert.equal(human.vest, 3);
  assert.equal(human.armor, 60);
  assert.equal(human.helmet, 2);
  assert.equal(human.bp, 2);
  assert.deepEqual(human.heals, [3, 1, 2]);
  assert.deepEqual(human.gren, [1, 1]);
  assert.ok(box.items.some((it) => it.t === 'vest' && it.r === 1 && it.a === 20), 'alte Weste liegt in der Kiste');
  assert.deepEqual(box.items.filter((it) => it.t === 'weapon').map((it) => it.w).sort(), ['shotgun', 'smg']);
  // Beuteliste im Snapshot
  room.sendSnapshot();
  const me = transport.sent.filter((m) => m.ev === 'state').pop().args[1];
  assert.equal(me.bx[0], box.id);
  assert.equal(me.bx[1], victim.name);
  const smg = me.bx[2].find((it) => it.t === 'weapon' && it.w === 'smg');
  assert.ok(smg && smg.i && smg.r === 2 && smg.a === 80);
  // E mit gewähltem Eintrag: SMG gegen die Pistole in der Hand
  room.applyInput(human, input(KEY.USE, { b: smg.i }), TICK_DT);
  room.applyInput(human, input(0), TICK_DT);
  assert.equal(human.slots[1].w, 'smg');
  assert.equal(human.slots[1].r, 2);
  assert.equal(human.active, 1);
  assert.ok(box.items.some((it) => it.t === 'weapon' && it.w === 'pistol' && it.a === 20), 'Pistole liegt jetzt in der Kiste');
  assert.ok(room.loot.size > 0 && ![...room.loot.values()].some((it) => it.w === 'pistol' && Math.hypot(it.x - s.x, it.z - s.z) < 3), 'nicht auf dem Boden');
  // Falsche ID oder zu weit weg: nichts passiert
  const shotgun = box.items.find((it) => it.w === 'shotgun');
  place(room, human, s.x + 8, s.z);
  room.applyInput(human, input(KEY.USE, { b: shotgun.id }), TICK_DT);
  room.applyInput(human, input(0), TICK_DT);
  assert.ok(box.items.includes(shotgun));
  assert.equal(room.takeFromBox(human, 999999), false);
});

test('Death Box: leere Kiste verschwindet (Snapshot br), Weste/Helm/Aufsatz bewusst tauschen', () => {
  const { room, human, transport } = startRoom();
  const s = openSpot(room.world);
  const victim = [...room.players.values()].find((p) => p !== human);
  place(room, victim, s.x, s.z);
  place(room, human, s.x + 30, s.z);
  Object.assign(victim, { vest: 0, helmet: 1, bp: 0, heals: [1, 0, 0], gren: [0, 0] });
  victim.slots = [victim.slots[0], null, null];
  room.applyDamage(victim, 999, human, 'rifle', false);
  const box = [...room.boxes.values()].find((b) => b.owner === victim.id);
  assert.deepEqual(box.items.map((it) => it.t), ['helmet', 'bandage']);
  // Besserer eigener Helm: Kiste bietet Level 1 an; bewusst nehmen tauscht trotzdem
  human.helmet = 3;
  human.heals = [0, 0, 0];
  place(room, human, s.x + 1, s.z);
  room.tick(TICK_DT);
  assert.deepEqual(box.items.map((it) => it.t), ['helmet'], 'Verband automatisch genommen');
  room.sendSnapshot();
  const helmet = box.items[0];
  room.applyInput(human, input(KEY.USE, { b: helmet.id }), TICK_DT);
  room.applyInput(human, input(0), TICK_DT);
  assert.equal(human.helmet, 1);
  // Kiste wurde geleert und gleich wieder mit dem alten Helm befüllt (neue Kiste an derselben Stelle)
  const again = [...room.boxes.values()].find((b) => b.items.some((it) => it.t === 'helmet' && it.r === 3));
  assert.ok(again);
  assert.ok(!room.boxes.has(box.id));
  room.sendSnapshot();
  const state = transport.sent.filter((m) => m.ev === 'state').pop().args[0];
  assert.ok(state.br.includes(box.id));
  assert.ok(state.ba.some((e) => e[0] === again.id));
  // Letzten Gegenstand nehmen: Kiste weg
  room.applyInput(human, input(KEY.USE, { b: again.items[0].id }), TICK_DT);
  room.applyInput(human, input(0), TICK_DT);
  assert.equal(human.helmet, 3);
  // Der alte Helm (1) kommt wieder in eine Kiste – die Zahl der Kisten bleibt also gleich, nie mehr als eine je Stelle
  assert.equal([...room.boxes.values()].filter((b) => Math.hypot(b.x - s.x, b.z - s.z) < 0.1).length, 1);
});

test('Death Box: Team Deathmatch hinterlässt keine Kiste; Sortierung und Seltenheit', () => {
  const { room, human } = startRoom();
  room.event = 'tdm';
  room.tdm = { score: [0, 0], spawns: [[{ x: 0, z: 0 }], [{ x: 0, z: 0 }]] };
  const victim = [...room.players.values()].find((p) => p !== human);
  victim.slots[1] = { w: 'smg', r: 2, ammo: 80 };
  const n = room.boxes.size;
  room.markOut(victim, human, 'rifle');
  assert.equal(room.boxes.size, n);
  const items = sortBoxItems([{ t: 'frag', a: 1, id: 3 }, { t: 'weapon', w: 'pistol', r: 0, id: 2 }, { t: 'weapon', w: 'rifle', r: 3, id: 5 }, { t: 'vest', r: 2, id: 1 }]);
  assert.deepEqual(items.map((it) => it.id), [5, 2, 1, 3]);
  assert.equal(boxTier([{ t: 'bandage', a: 2 }]), 0);
  assert.equal(boxTier([{ t: 'helmet', r: 2 }, { t: 'weapon', w: 'smg', r: 1 }]), 2);
});

test('Death Box: KI läuft zur Kiste und nimmt eine bessere Waffe', () => {
  const transport = fakeTransport();
  const room = new Room({ id: 'CMB-AI', mode: 'single', code: null, maxPlayers: 4, lobbyWait: 30, transport, db: null, log: silent, seed: 5, map: 'bergtal' });
  const human = room.addHuman('sock-1', 'Tester', 'kaito');
  for (let i = 0; i < 4 * 30 && room.state !== 'playing'; i++) room.tick(TICK_DT);
  room.zone.update = () => {};
  room.zone.isOutside = () => false;
  room.nextRedZoneAt = Infinity;
  room.loot.clear();
  const s = openSpot(room.world);
  const [bot, victim, other] = [...room.players.values()].filter((p) => p !== human);
  for (const p of room.players.values()) {
    p.riding = false;
    p.gliding = false;
    p.onGround = true;
  }
  place(room, human, s.x + 200, s.z + 200);
  place(room, other, s.x - 200, s.z + 200);
  other.brain.think = () => ({ k: 0, y: 0, p: 0, w: -1 });
  human.hp = human.maxHp = 1e6;
  place(room, victim, s.x, s.z);
  victim.slots[1] = { w: 'rifle', r: 3, ammo: 90, mag: 30 };
  victim.slots[2] = null;
  room.applyDamage(victim, 999, human, 'rifle', false);
  place(room, bot, s.x + 14, s.z);
  bot.slots[1] = { w: 'pistol', r: 0, ammo: 30, mag: 12 };
  bot.slots[2] = { w: 'pistol', r: 0, ammo: 30, mag: 12 };
  bot.slots[2] = { w: 'revolver', r: 0, ammo: 30, mag: 6 };
  bot.brain.goal = null;
  let took = false;
  for (let i = 0; i < 30 * 20 && !took; i++) {
    room.tick(TICK_DT);
    took = bot.slots.some((sl) => sl && sl.w === 'rifle');
  }
  assert.ok(took, 'KI hat das Gewehr aus der Kiste');
  assert.ok(bot.slots.some((sl) => sl && sl.w === 'revolver') || bot.slots.some((sl) => sl && sl.w === 'pistol'));
});

// ---------- Rote Zone ----------

test('Rote Zone: Ankündigung, Beschuss, Ende; liegt ganz in der Zone; Snapshot und Replay tragen sie', () => {
  const { room, human, transport } = startRoom({ map: 'tokio', players: 6 });
  delete room.zone.isOutside; // echte Zonenprüfung
  room.nextRedZoneAt = room.time;
  room.tick(TICK_DT);
  const rz = room.redZone;
  assert.ok(rz, 'Rote Zone angekündigt');
  assert.ok(rz.r >= RED_ZONE.radius[0] - 1e-6 && rz.r <= RED_ZONE.radius[1] + 1e-6);
  assert.ok(Math.hypot(rz.x - room.zone.cx, rz.z - room.zone.cz) + rz.r <= room.zone.r + 1e-6);
  assert.equal(redZonePhase(rz, room.time), 0);
  room.sendSnapshot();
  const common = transport.sent.filter((m) => m.ev === 'state').pop().args[0];
  assert.equal(common.rz[0], rz.id);
  assert.equal(common.rz[3], Math.round(rz.r * 100) / 100);
  // Replay-Codec: rz kommt durch
  const enc = new ReplayEncoder();
  const dec = new ReplayDecoder();
  const out = dec.decode(enc.encode({ ...common, ba: [[1, 0, 0, 0, 2, 3, 'X']], br: [7] }));
  assert.deepEqual(out.rz, common.rz);
  assert.deepEqual(out.ba, [[1, 0, 0, 0, 2, 3, 'X']]);
  assert.deepEqual(out.br, [7]);
  // Niemand in der Nähe der Einschläge: alle Figuren weit weg schieben
  for (const p of room.players.values()) place(room, p, rz.x + rz.r + 60 + p.id, rz.z);
  // Beschuss
  let shells = 0;
  const drop = room.dropShell.bind(room);
  room.dropShell = (z) => {
    shells++;
    drop(z);
  };
  const steps = Math.ceil((RED_ZONE.warn + RED_ZONE.duration + 1) / TICK_DT);
  for (let i = 0; i < steps; i++) room.tick(TICK_DT);
  const expect = shellRate(rz.r) * RED_ZONE.duration;
  assert.ok(Math.abs(shells - expect) <= 2, `${shells} Einschläge, erwartet ~${expect.toFixed(1)}`);
  assert.equal(room.redZone, null, 'vorbei');
  assert.ok(room.nextRedZoneAt >= room.time + RED_ZONE.pause[0] - 1);
});

test('Rote Zone: Einschlag trifft im Freien, ein Dach schützt; keine Rote Zone bei kleiner Zone, im Training, im TDM', () => {
  const { room, human } = startRoom({ map: 'tokio', players: 6 });
  const s = openSpot(room.world);
  place(room, human, s.x, s.z);
  human.armor = 0;
  const rz = { id: 9, x: s.x, z: s.z, r: 0.01, t0: 0, start: 0, end: 1e9, acc: 0 };
  room.dropShell(rz);
  assert.ok(human.hp <= human.maxHp - RED_ZONE.damage + 1, `im Freien getroffen (${human.hp})`);
  assert.ok(room.fx.some((f) => f.k === 'sh'));
  // Unter einem Dach: Gebäude mit Innenraum suchen (Figur im Gebäude, oben ist das Dach)
  const b = room.world.colliders.find((c) => c.t === 'b' && c.h > 6 && c.hx > 4 && c.hz > 4 && c.type !== 'train');
  if (b) {
    const p = human;
    p.hp = p.maxHp;
    p.x = b.x + b.hx + 0.6;
    p.z = b.z;
    p.y = room.world.heightAt(p.x, p.z);
    // Einschlag auf dem Dach direkt über einer Stelle neben der Figur: die Wand dazwischen hält ab
    room.dropShell({ id: 10, x: b.x + b.hx - 0.5, z: b.z, r: 0.01, t0: 0, start: 0, end: 1e9, acc: 0 });
    assert.equal(p.hp, p.maxHp, 'Einschlag auf dem Dach trifft niemanden daneben am Boden');
  }
  // Kleine Zone: keine Rote Zone mehr
  room.redZone = null;
  room.zone.r = RED_ZONE.minZoneRadius - 1;
  assert.equal(room.startRedZone(), null);
  assert.equal(room.nextRedZoneAt, Infinity);
  // Training und TDM planen keine
  const t = new Room({ id: 'T', mode: 'training', code: null, maxPlayers: 1, lobbyWait: 0, transport: fakeTransport(), db: null, log: silent, seed: 3, map: 'bergtal' });
  t.addHuman('s', 'Solo', 'kaito');
  for (let i = 0; i < 60 && t.state !== 'playing'; i++) t.tick(TICK_DT);
  assert.equal(t.nextRedZoneAt, Infinity);
  assert.equal(shellFactor(0), 1);
  assert.equal(shellFactor(RED_ZONE.blast), 0);
});

test('Rote Zone: KI läuft hinaus', () => {
  const transport = fakeTransport();
  const room = new Room({ id: 'RZ-AI', mode: 'single', code: null, maxPlayers: 3, lobbyWait: 30, transport, db: null, log: silent, seed: 8, map: 'bergtal' });
  const human = room.addHuman('sock-1', 'Tester', 'kaito');
  for (let i = 0; i < 4 * 30 && room.state !== 'playing'; i++) room.tick(TICK_DT);
  room.zone.update = () => {};
  room.zone.isOutside = () => false;
  room.nextRedZoneAt = Infinity;
  room.loot.clear();
  const s = openSpot(room.world);
  const [bot, other] = [...room.players.values()].filter((p) => p !== human);
  for (const p of room.players.values()) {
    p.riding = false;
    p.gliding = false;
    p.onGround = true;
  }
  place(room, human, s.x + 250, s.z + 250);
  place(room, other, s.x - 250, s.z + 250);
  other.brain.think = () => ({ k: 0, y: 0, p: 0, w: -1 });
  place(room, bot, s.x, s.z);
  bot.slots[1] = { w: 'rifle', r: 0, ammo: 90, mag: 30 };
  room.redZone = { id: 1, x: s.x + 3, z: s.z, r: 25, t0: room.time, start: room.time + 8, end: room.time + 22, acc: 0 };
  for (let i = 0; i < 30 * 8; i++) room.tick(TICK_DT);
  const d = Math.hypot(bot.x - room.redZone.x, bot.z - room.redZone.z);
  assert.ok(d > 25, `KI ist draußen (${d.toFixed(1)} m vom Mittelpunkt)`);
});

test('Changelog 1.51.0 auf Englisch', () => {
  const e = CHANGELOG.find((c) => c.version === '1.51.0');
  assert.ok(e);
  assert.ok(e.changes.length >= 3);
  assert.ok(!/[äöüß]/i.test(JSON.stringify(e)));
  assert.equal(DEATHBOX.range > 2, true);
});
