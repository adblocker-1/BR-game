// Panzerfaust: Beute (nur legendär, selten), Raketenflug, Flächenschaden, Wände, Teams, Fahrzeuge, Munition, KI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KEY, TICK_DT } from '../shared/constants.js';
import { WEAPONS, WEAPON_IDS, weaponStats, clampRarity, ammoFromBox, capAmmo } from '../shared/weapons.js';
import { ROCKET, createRocket, rocketStep, rocketAdvance, splashFactor, dropAngle } from '../shared/rocket.js';
import { aimPivot, pointInsideCollider, hasLineOfSight } from '../shared/world.js';
import { createVehicle } from '../shared/vehicles.js';
import { Room } from '../server/game/Room.js';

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

// Raum starten, alle vom Drachen holen, KI einfrieren und weit weg parken
function rocketRoom({ map = 'bergtal', players = 8, teamSize = 1, seed = 7 } = {}) {
  const transport = fakeTransport();
  const room = new Room({ id: 'R-1', mode: 'single', code: null, maxPlayers: players, lobbyWait: 30, teamSize, transport, db: null, log: silent, seed, map });
  const human = room.addHuman('sock-1', 'Schütze', 'aiko');
  for (let i = 0; i < 4 * 30 && room.state !== 'playing'; i++) room.tick(TICK_DT);
  assert.equal(room.state, 'playing');
  room.zone.update = () => {}; // Zone soll die Messungen nicht stören
  room.zone.isOutside = () => false;
  for (const p of room.players.values()) {
    p.riding = false;
    p.gliding = false;
    p.onGround = true;
    if (p !== human) {
      p.brain.think = () => ({ k: 0, y: p.yaw, p: 0, w: -1 });
      park(room, p);
    }
  }
  return { room, human, transport };
}

function park(room, p) {
  p.x = (p.id % 2 ? -1 : 1) * (room.world.half - 15);
  p.z = room.world.half - 15 - p.id * 2;
  p.y = room.world.heightAt(p.x, p.z);
}

// Ebene, freie Fläche (für Schussfelder)
function openSpot(world, clear = 16) {
  for (let r = 20; r < world.half - 30; r += 6) {
    for (let a = 0; a < 32; a++) {
      const x = Math.cos((a / 32) * Math.PI * 2) * r;
      const z = Math.sin((a / 32) * Math.PI * 2) * r;
      if (pointInsideCollider(world, x, z, clear)) continue;
      const y = world.heightAt(x, z);
      if (y < 0.5) continue;
      if (Math.abs(world.heightAt(x + 12, z) - y) > 0.6 || Math.abs(world.heightAt(x - 12, z) - y) > 0.6
        || Math.abs(world.heightAt(x, z + 12) - y) > 0.6 || Math.abs(world.heightAt(x, z - 12) - y) > 0.6) continue;
      return { x, y, z };
    }
  }
  throw new Error('kein freier Platz');
}

function place(room, p, x, z) {
  p.x = x;
  p.z = z;
  p.y = room.world.heightAt(x, z);
  p.vx = p.vy = p.vz = 0;
  p.onGround = true;
  p.hist = [];
}

function aimAt(p, x, y, z) {
  for (let i = 0; i < 4; i++) {
    const piv = aimPivot(p, p.yaw);
    p.yaw = Math.atan2(-(x - piv.x), -(z - piv.z));
    p.pitch = Math.atan2(y - piv.y, Math.hypot(x - piv.x, z - piv.z));
  }
}

const seq = { n: 1 };
function send(room, p, k, ticks = 1) {
  for (let i = 0; i < ticks; i++) {
    room.queueInput('sock-1', { s: seq.n++, k, y: p.yaw, p: p.pitch, w: -1 });
    room.tick(TICK_DT);
  }
}

function giveRocket(p, ammo = 3) {
  p.slots[1] = { w: 'rocket', r: 3, ammo };
  p.active = 1;
  p.cooldown = 0;
}

// Einen Schuss abgeben und warten, bis alle Raketen explodiert sind. Liefert die gesammelten Effekte.
function fireAndWait(room, p, maxTicks = 150) {
  // Magazin der Panzerfaust fasst eine Rakete: zwischen zwei Testschüssen gilt sie als nachgeladen
  const slot = p.slots[p.active];
  if (slot) delete slot.mag;
  p.reload = null;
  const fx = [];
  const grab = () => fx.push(...room.fx);
  room.queueInput('sock-1', { s: seq.n++, k: KEY.FIRE, y: p.yaw, p: p.pitch, w: -1 });
  room.tick(TICK_DT);
  grab();
  for (let i = 0; i < maxTicks && room.rockets.length; i++) {
    room.queueInput('sock-1', { s: seq.n++, k: 0, y: p.yaw, p: p.pitch, w: -1 });
    room.tick(TICK_DT);
    grab();
  }
  return fx;
}

// room.fx wird erst beim Snapshot geleert: Snapshots im Test abschalten und selbst leeren
function manualFx(room) {
  room.sendSnapshot = () => {};
  const tick = room.tick.bind(room);
  room.tick = (dt) => {
    room.fx = [];
    tick(dt);
  };
}

function enemiesOf(room, human) {
  return [...room.players.values()].filter((p) => p !== human && p.team !== human.team);
}

test('Werte: nur legendär, Rakete statt Sofort-Treffer, wenig Munition, eigenes Visier', () => {
  const W = WEAPONS.rocket;
  assert.ok(W.rocket);
  assert.equal(W.type, 'gun');
  assert.equal(W.rarity, 3);
  for (let r = 0; r < 4; r++) assert.equal(clampRarity('rocket', r), 3, 'nur Legendär');
  assert.equal(W.aim.sight, 'rocket');
  assert.equal(W.ammoPickup, 3);
  assert.equal(ammoFromBox('rocket'), 0, 'Munitionskisten füllen keine Raketen');
  assert.equal(ammoFromBox('rifle'), Math.ceil(WEAPONS.rifle.ammoPickup / 2), 'andere Waffen wie bisher');
  assert.equal(capAmmo('rocket', 9), 3, 'ohne Rucksack 3 Raketen');
  assert.equal(capAmmo('rocket', 9, 3), 6, 'großer Rucksack: 6');
  assert.equal(capAmmo('rifle', 900, 3), 30 + 75 * 3, 'Gewehr: Magazin + 3 Fundmengen');
  assert.equal(WEAPON_IDS.indexOf('rocket'), 10, 'neue Waffe hinten angehängt');
  // Flächenschaden: voll im Kern, fällt zum Rand, außerhalb nichts
  assert.equal(splashFactor(0), 1);
  assert.equal(splashFactor(ROCKET.core), 1);
  assert.ok(Math.abs(splashFactor(ROCKET.radius - 1e-6) - ROCKET.edge) < 1e-4);
  assert.equal(splashFactor(ROCKET.radius), 0);
  for (let d = 0; d < ROCKET.radius; d += 0.25) assert.ok(splashFactor(d + 0.25) <= splashFactor(d));
  // Visiermarken: Rakete sinkt mit der Entfernung stärker ab
  assert.ok(dropAngle(100) > dropAngle(50) && dropAngle(50) > 0);
});

test('Flugbahn: Tempo, Schwerkraft, Lebensdauer aus der Reichweite (Client und Server rechnen gleich)', () => {
  const W = weaponStats('rocket', 3);
  const a = createRocket(1, null, 1, 0, 10, 0, 0, 0, -1, W.range);
  const b = createRocket(1, null, 1, 0, 10, 0, 0, 0, -1, W.range);
  for (let i = 0; i < 30; i++) {
    rocketAdvance(a, rocketStep(a, TICK_DT), TICK_DT);
    rocketAdvance(b, rocketStep(b, TICK_DT), TICK_DT);
  }
  assert.deepEqual(a, b);
  assert.ok(Math.abs(a.z + ROCKET.speed) < 0.5, `nach 1 s ${a.z.toFixed(2)} m weit`);
  assert.ok(a.y < 10 - 1.5 && a.y > 10 - 2.5, `sinkt um ${(10 - a.y).toFixed(2)} m`);
  assert.ok(Math.abs(a.life - W.range / ROCKET.speed) < 1e-9);
});

test('Beute: Panzerfaust ist selten, immer legendär, höchstens die Kartengrenze je Partie', () => {
  let total = 0;
  let matches = 0;
  for (const [map, players, limit] of [['kirschhof', 32, 2], ['bergtal', 50, 3], ['tokio', 100, 6]]) {
    for (let seed = 1; seed <= 6; seed++) {
      const room = new Room({ id: 'L', mode: 'single', code: null, maxPlayers: players, lobbyWait: 30, transport: fakeTransport(), db: null, log: silent, seed, map });
      room.addHuman('s', 'Tester', 'aiko');
      for (let i = 0; i < 4 * 30 && room.state !== 'playing'; i++) room.tick(TICK_DT);
      assert.equal(room.rocketLimit(), limit, map);
      const rockets = [...room.loot.values()].filter((it) => it.t === 'weapon' && it.w === 'rocket');
      const weapons = [...room.loot.values()].filter((it) => it.t === 'weapon').length;
      assert.ok(rockets.length <= limit, `${map} Seed ${seed}: ${rockets.length} Panzerfäuste`);
      for (const it of rockets) {
        assert.equal(it.r, 3);
        assert.equal(it.a, 3);
      }
      assert.ok(rockets.length < weapons * 0.05, 'weniger als 5 % der Waffen');
      total += rockets.length;
      if (rockets.length) matches++;
      room.stop?.();
    }
  }
  assert.ok(total > 0, 'kommt überhaupt vor');
  assert.ok(matches >= 6, `in ${matches} von 18 Partien`);
});

test('Server: Rakete fliegt sichtbar, explodiert am Gegner, voller Schaden im Kern, Munition sinkt', () => {
  const { room, human } = rocketRoom();
  manualFx(room);
  const spot = openSpot(room.world);
  const [enemy] = enemiesOf(room, human);
  place(room, human, spot.x, spot.z + 15);
  place(room, enemy, spot.x, spot.z);
  enemy.armor = 0;
  enemy.hp = 500;
  enemy.maxHp = 500;
  giveRocket(human, 3);
  aimAt(human, enemy.x, enemy.y + 1, enemy.z);
  room.queueInput('sock-1', { s: seq.n++, k: KEY.FIRE, y: human.yaw, p: human.pitch, w: -1 });
  room.tick(TICK_DT);
  assert.equal(human.slots[1].ammo, 2);
  assert.equal(room.rockets.length, 1, 'Rakete fliegt');
  const launch = room.fx.find((f) => f.k === 'rl');
  assert.ok(launch && launch.s === human.id && launch.d.length === 3);
  assert.equal(enemy.hp, 500, 'kein Sofort-Treffer');
  const fx = [];
  for (let i = 0; i < 30 && room.rockets.length; i++) {
    room.queueInput('sock-1', { s: seq.n++, k: 0, y: human.yaw, p: human.pitch, w: -1 });
    room.tick(TICK_DT);
    fx.push(...room.fx);
  }
  assert.equal(room.rockets.length, 0);
  const boom = fx.find((f) => f.k === 'rx');
  assert.ok(boom && boom.i === launch.i);
  assert.ok(Math.hypot(boom.x - enemy.x, boom.z - enemy.z) < 1.2, 'explodiert am Gegner');
  assert.equal(500 - enemy.hp, 120, `Volltreffer ${500 - enemy.hp}`);
  assert.equal(human.hp, human.maxHp, 'Schütze 15 m entfernt bleibt heil');
});

test('Server: Flächenschaden fällt nach außen ab, Wände schützen, Schild fängt ab', () => {
  const { room, human } = rocketRoom({ players: 10 });
  manualFx(room);
  const spot = openSpot(room.world);
  const [a, b, c] = enemiesOf(room, human);
  place(room, human, spot.x, spot.z + 18);
  // Rakete schlägt am Boden vor a ein; b steht 3 m daneben, c 6 m (außerhalb)
  place(room, a, spot.x, spot.z);
  place(room, b, spot.x + 3, spot.z);
  place(room, c, spot.x - 6.5, spot.z);
  for (const p of [a, b, c]) {
    p.hp = 500;
    p.maxHp = 500;
    p.armor = 0;
  }
  a.armor = 100;
  giveRocket(human);
  aimAt(human, a.x, a.y + 0.6, a.z);
  fireAndWait(room, human);
  assert.equal(a.armor, 0, 'Schild nimmt den Schaden zuerst');
  assert.equal(500 - a.hp, 20, `Kern: 120 - 100 Schild = 20, war ${500 - a.hp}`);
  const lostB = 500 - b.hp;
  assert.ok(lostB > 30 && lostB < 120, `3 m daneben ${lostB}`);
  assert.equal(c.hp, 500, 'außerhalb des Radius nichts');

  // Dünne Wand zwischen Explosion und Figur: geschützt, obwohl im Radius; ohne Wand getroffen
  const walls = room.world.colliders.filter((k) => k.t === 'b' && k.hx < 0.6 && k.hz > 2.5 && k.h > 2.5);
  let done = false;
  for (const wall of walls) {
    for (const side of [1, -1]) {
      const hitX = wall.x + side * wall.hx;
      const ground = room.world.heightAt(hitX + side * 0.5, wall.z);
      if (Math.abs(ground - wall.y0) > 0.3) continue;
      place(room, human, hitX + side * 12, wall.z);
      if (pointInsideCollider(room.world, human.x, human.z, 0.8)) continue;
      const aimY = wall.y0 + 1.0;
      aimAt(human, hitX, aimY, wall.z);
      const piv = aimPivot(human, human.yaw);
      // Freie Schusslinie bis knapp vor die Wand?
      const k = 1 - 0.3 / Math.hypot(hitX - piv.x, aimY - piv.y);
      if (!hasLineOfSight(room.world, piv.x, piv.y, piv.z, piv.x + (hitX - piv.x) * k, piv.y + (aimY - piv.y) * k, piv.z + (wall.z - piv.z) * k)) continue;
      // b direkt hinter der Wand (1,2 m), c gleich weit vor der Wand
      place(room, b, wall.x - side * (wall.hx + 1.2), wall.z);
      place(room, c, hitX + side * 1.2, wall.z + 1.5);
      b.hp = c.hp = 500;
      b.armor = c.armor = 0;
      giveRocket(human);
      const fx = fireAndWait(room, human);
      const boom = fx.find((f) => f.k === 'rx');
      assert.ok(boom && Math.abs(boom.x - hitX) < 0.6, 'Einschlag an der Wand');
      assert.ok(Math.hypot(boom.x - b.x, boom.z - b.z) < ROCKET.radius, 'Figur hinter der Wand wäre im Radius');
      assert.equal(b.hp, 500, 'hinter der Wand geschützt');
      assert.ok(c.hp < 500, 'vor der Wand getroffen');
      done = true;
      break;
    }
    if (done) break;
  }
  assert.ok(done, 'passende Wand gefunden');
});

test('Teams: Rakete fliegt durch das eigene Team, Explosion verletzt es nicht, der Schütze bekommt die Hälfte', () => {
  const { room, human } = rocketRoom({ map: 'kirschhof', players: 8, teamSize: 4 });
  manualFx(room);
  const spot = openSpot(room.world, 12);
  const mates = [...room.players.values()].filter((p) => p !== human && p.team === human.team);
  const [enemy] = enemiesOf(room, human);
  assert.equal(mates.length, 3);
  place(room, human, spot.x, spot.z + 14);
  place(room, mates[0], spot.x, spot.z + 7); // steht in der Schusslinie
  place(room, mates[1], spot.x + 1.5, spot.z + 0.5); // steht neben dem Ziel
  place(room, enemy, spot.x, spot.z);
  for (const p of [mates[0], mates[1], enemy]) {
    p.armor = 0;
    p.hp = p.maxHp;
  }
  enemy.hp = enemy.maxHp = 500;
  giveRocket(human);
  aimAt(human, enemy.x, enemy.y + 1, enemy.z);
  const fx = fireAndWait(room, human);
  const boom = fx.find((f) => f.k === 'rx');
  assert.ok(Math.hypot(boom.x - enemy.x, boom.z - enemy.z) < 1.2, 'fliegt durch das Teammitglied hindurch bis zum Gegner');
  assert.equal(mates[0].hp, mates[0].maxHp);
  assert.equal(mates[1].hp, mates[1].maxHp, 'Teammitglied neben der Explosion bleibt heil');
  assert.ok(enemy.hp < 500);

  // Eigene Explosion: halber Schaden, ohne Schützen als „Gegner“
  place(room, human, spot.x, spot.z + 3);
  human.hp = human.maxHp;
  human.armor = 0;
  const kills = human.kills;
  giveRocket(human);
  aimAt(human, spot.x, room.world.heightAt(spot.x, spot.z + 1.2), spot.z + 1.2);
  fireAndWait(room, human);
  const lost = human.maxHp - human.hp;
  assert.ok(lost > 15 && lost <= 60, `eigene Rakete ${lost}`);
  assert.equal(human.kills, kills);
});

test('Ausscheiden durch die eigene Rakete: Grund „rocket“, kein Gegner', () => {
  const { room, human, transport } = rocketRoom();
  manualFx(room);
  const spot = openSpot(room.world);
  place(room, human, spot.x, spot.z);
  human.hp = 10;
  human.armor = 0;
  giveRocket(human);
  aimAt(human, spot.x, room.world.heightAt(spot.x, spot.z - 2), spot.z - 2);
  fireAndWait(room, human);
  assert.equal(human.alive, false);
  const el = transport.sent.find((m) => m.ev === 'eliminated');
  assert.ok(el);
  assert.equal(el.args[0].cause, 'rocket');
  assert.equal(el.args[0].by, null);
});

test('Fahrzeuge: Motorrad nach einem Volltreffer zerstört, Jeep nach zwei, Insassen im Jeep gedämpft', () => {
  const { room, human } = rocketRoom();
  manualFx(room);
  const spot = openSpot(room.world, 18);
  place(room, human, spot.x, spot.z + 20);
  const moto = createVehicle(900, 'moto', spot.x, spot.y, spot.z, 0);
  room.vehicles.set(moto.id, moto);
  room.vehicleList = [...room.vehicles.values()];
  giveRocket(human, 6);
  aimAt(human, moto.x, moto.y + 0.5, moto.z);
  let fx = fireAndWait(room, human);
  assert.ok(fx.some((f) => f.k === 'vx' && f.v === 900), 'Motorrad explodiert');

  const car = createVehicle(901, 'car', spot.x, spot.y, spot.z, Math.PI / 2);
  room.vehicles.set(car.id, car);
  room.vehicleList = [...room.vehicles.values()];
  const [enemy] = enemiesOf(room, human);
  enemy.hp = enemy.maxHp;
  enemy.armor = 0;
  car.driver = enemy;
  car.seats[0] = enemy;
  enemy.vehicle = car;
  enemy.x = car.x;
  enemy.z = car.z;
  enemy.y = car.y;
  human.cooldown = 0;
  aimAt(human, car.x, car.y + 0.8, car.z);
  fx = fireAndWait(room, human);
  assert.ok(!car.dead, 'Auto übersteht eine Rakete');
  assert.ok(car.hp < car.maxHp - 200, `Auto ${car.hp} LP`);
  // Die Karosserie dämpft: im Jeep kommt höchstens die Hälfte des Flächenschadens an
  const lost = enemy.maxHp - enemy.hp;
  // (ungedämpft wäre der Fahrer tot: der Treffer macht mehr Schaden, als er Lebenspunkte hat)
  assert.ok(lost > 0 && enemy.alive, `Fahrer im Jeep gedämpft (${lost} LP)`);
  human.cooldown = 0;
  send(room, human, 0, 60);
  aimAt(human, car.x, car.y + 0.8, car.z);
  fx = fireAndWait(room, human);
  assert.ok(car.dead, 'zweite Rakete zerstört das Auto');
  assert.ok(fx.some((f) => f.k === 'vx' && f.v === 901));
  assert.ok(enemy.hp < enemy.maxHp, 'Explosion des Autos trifft den Fahrer');
});

test('Teams: Fahrzeug eines Teammitglieds nimmt keinen Schaden', () => {
  const { room, human } = rocketRoom({ map: 'bergtal', players: 8, teamSize: 2 });
  manualFx(room);
  const spot = openSpot(room.world, 18);
  const mate = [...room.players.values()].find((p) => p !== human && p.team === human.team);
  place(room, human, spot.x, spot.z + 20);
  const car = createVehicle(950, 'car', spot.x, spot.y, spot.z, 0);
  room.vehicles.set(car.id, car);
  room.vehicleList = [...room.vehicles.values()];
  car.driver = mate;
  car.seats[0] = mate;
  mate.vehicle = car;
  mate.x = car.x;
  mate.z = car.z;
  giveRocket(human);
  aimAt(human, car.x, car.y + 0.8, car.z);
  const fx = fireAndWait(room, human);
  assert.ok(fx.some((f) => f.k === 'rx'), 'Rakete explodiert am Auto');
  assert.equal(car.hp, car.maxHp);
});

test('Munition: Kisten füllen keine Raketen, höchstens 6, gleiche Waffe legt Raketen dazu', () => {
  const { room, human } = rocketRoom();
  const spot = openSpot(room.world);
  place(room, human, spot.x, spot.z);
  human.bp = 3; // großer Rucksack: bis zu 6 Raketen
  human.slots[1] = { w: 'rocket', r: 3, ammo: 1 };
  const box = room.addLoot({ t: 'ammo', x: human.x, z: human.z });
  send(room, human, 0, 2);
  assert.equal(human.slots[1].ammo, 1, 'keine Raketen aus der Kiste');
  assert.ok(room.loot.has(box.id), 'Kiste bleibt liegen, wenn nur die Panzerfaust Munition braucht');
  room.removeLoot(box.id);
  room.addLoot({ t: 'weapon', w: 'rocket', r: 3, a: 3, x: human.x, z: human.z });
  send(room, human, 0, 2);
  assert.equal(human.slots[1].ammo, 4);
  const extra = room.addLoot({ t: 'weapon', w: 'rocket', r: 3, a: 3, x: human.x, z: human.z });
  send(room, human, 0, 2);
  assert.equal(human.slots[1].ammo, 6, 'Obergrenze');
  // Bei voller Panzerfaust bleibt weitere Beute liegen
  const more = room.addLoot({ t: 'weapon', w: 'rocket', r: 3, a: 3, x: human.x, z: human.z });
  send(room, human, 0, 2);
  assert.ok(room.loot.has(more.id) || !room.loot.has(extra.id));
  assert.equal(human.slots[1].ammo, 6);
  // Leer: kein Schuss
  human.slots[1].ammo = 0;
  human.active = 1;
  human.cooldown = 0;
  send(room, human, KEY.FIRE, 1);
  assert.equal(room.rockets.length, 0);
});

test('KI: nutzt die Panzerfaust auf mittlere Distanz und trifft, aus der Nähe nicht', () => {
  let hits = 0;
  let shots = 0;
  for (const seed of [3, 4, 5]) {
    const { room, human } = rocketRoom({ seed });
    manualFx(room);
    const spot = openSpot(room.world);
    const bot = enemiesOf(room, human)[0];
    delete bot.brain.think; // KI wieder denken lassen (Prototyp-Methode)
    place(room, bot, spot.x, spot.z + 22);
    place(room, human, spot.x, spot.z);
    human.hp = human.maxHp = 2000;
    bot.slots[1] = { w: 'rocket', r: 3, ammo: 6 };
    bot.slots[2] = null;
    bot.active = 1;
    const before = human.hp;
    for (let i = 0; i < 30 * 6; i++) {
      room.queueInput('sock-1', { s: seq.n++, k: 0, y: 0, p: 0, w: -1 });
      room.tick(TICK_DT);
      shots += room.fx.filter((f) => f.k === 'rl' && f.s === bot.id).length;
    }
    if (human.hp < before) hits++;
    assert.ok(bot.alive);
  }
  assert.ok(shots >= 3, `KI schießt (${shots} Raketen)`);
  assert.ok(hits >= 2, `KI trifft in ${hits} von 3 Partien`);

  // Aus der Nähe: keine Rakete (eigener Schaden), stattdessen Waffenwechsel
  const { room, human } = rocketRoom({ seed: 9 });
  manualFx(room);
  const spot = openSpot(room.world);
  const bot = enemiesOf(room, human)[0];
  delete bot.brain.think;
  place(room, bot, spot.x, spot.z + 4);
  place(room, human, spot.x, spot.z);
  human.hp = human.maxHp = 2000;
  bot.slots[1] = { w: 'rocket', r: 3, ammo: 6 };
  bot.slots[2] = { w: 'smg', r: 1, ammo: 200 };
  bot.active = 1;
  let close = 0;
  for (let i = 0; i < 30 * 3; i++) {
    room.queueInput('sock-1', { s: seq.n++, k: 0, y: 0, p: 0, w: -1 });
    room.tick(TICK_DT);
    if (Math.hypot(bot.x - human.x, bot.z - human.z) < 6) close += room.fx.filter((f) => f.k === 'rl' && f.s === bot.id).length;
  }
  assert.equal(close, 0, 'keine Rakete aus nächster Nähe');
  assert.equal(bot.active, 2, 'wechselt zur MP');
});

test('Snapshots: Raketen-Effekte erreichen Zuschauer in Reichweite', () => {
  const { room, human, transport } = rocketRoom();
  const spot = openSpot(room.world);
  const [enemy] = enemiesOf(room, human);
  place(room, human, spot.x, spot.z + 15);
  place(room, enemy, spot.x, spot.z);
  enemy.hp = enemy.maxHp = 500;
  giveRocket(human);
  aimAt(human, enemy.x, enemy.y + 1, enemy.z);
  send(room, human, KEY.FIRE, 1);
  send(room, human, 0, 30);
  const states = transport.sent.filter((m) => m.ev === 'state' && m.to === 'sock-1');
  const fx = states.flatMap((m) => m.args[0].fx);
  assert.ok(fx.some((f) => f.k === 'rl' && f.s === human.id));
  assert.ok(fx.some((f) => f.k === 'rx'));
  assert.ok(fx.some((f) => f.k === 'h' && f.v === enemy.id && f.a === human.id));
});
