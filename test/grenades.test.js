// Granaten: Flugphysik (Server und Client gleich), Werfen per Taste halten/loslassen, Sprenggranate mit
// Flächenschaden (Wände, Teams, eigener Schaden), Rauchwolke nimmt Bots die Sicht, Beute, KI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KEY, TICK_DT, KEY_MASK, LOOT_TYPES } from '../shared/constants.js';
import {
  THROW, FRAG, SMOKE, GRENADE_MAX, createGrenade, advanceGrenade, stepGrenade, throwVelocity, throwOrigin,
  predictPath, fragFactor, smokeRadius, smokeBlocks, insideSmoke,
} from '../shared/grenades.js';
import { createWorld, pointInsideCollider, collidersNear, eyeHeight } from '../shared/world.js';
import { sanitizeInput } from '../server/game/validation.js';
import { Room } from '../server/game/Room.js';
import { mulberry32 } from '../shared/rng.js';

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

function startRoom({ map = 'bergtal', players = 8, teamSize = 1, seed = 7, freeze = true } = {}) {
  const transport = fakeTransport();
  const room = new Room({ id: 'G-1', mode: 'single', code: null, maxPlayers: players, lobbyWait: 30, teamSize, transport, db: null, log: silent, seed, map });
  const human = room.addHuman('sock-1', 'Werfer', 'aiko');
  for (let i = 0; i < 4 * 30 && room.state !== 'playing'; i++) room.tick(TICK_DT);
  assert.equal(room.state, 'playing');
  room.zone.update = () => {};
  room.zone.isOutside = () => false;
  for (const p of room.players.values()) {
    p.riding = false;
    p.gliding = false;
    p.onGround = true;
    if (p !== human) {
      if (freeze) p.brain.think = () => ({ k: 0, y: p.yaw, p: 0, w: -1 });
      park(room, p);
    }
  }
  room.sendSnapshot = () => {};
  const tick = room.tick.bind(room);
  room.fxLog = [];
  room.tick = (dt) => {
    room.fx = [];
    tick(dt);
    room.fxLog.push(...room.fx);
  };
  return { room, human, transport };
}

function park(room, p) {
  p.x = (p.id % 2 ? -1 : 1) * (room.world.half - 15);
  p.z = room.world.half - 15 - p.id * 2;
  p.y = room.world.heightAt(p.x, p.z);
}

function openSpot(world, clear = 16) {
  for (let r = 20; r < world.half - 30; r += 6) {
    for (let a = 0; a < 32; a++) {
      const x = Math.cos((a / 32) * Math.PI * 2) * r;
      const z = Math.sin((a / 32) * Math.PI * 2) * r;
      if (pointInsideCollider(world, x, z, clear)) continue;
      const y = world.heightAt(x, z);
      if (y < 0.5) continue;
      if (Math.abs(world.heightAt(x + 12, z) - y) > 0.4 || Math.abs(world.heightAt(x - 12, z) - y) > 0.4
        || Math.abs(world.heightAt(x, z + 12) - y) > 0.4 || Math.abs(world.heightAt(x, z - 12) - y) > 0.4) continue;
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

const seq = { n: 1 };
function send(room, p, k, ticks = 1) {
  for (let i = 0; i < ticks; i++) {
    room.queueInput('sock-1', { s: seq.n++, k, y: p.yaw, p: p.pitch, w: -1 });
    room.tick(TICK_DT);
  }
}

// Ticks vom Loslassen (nach dem Ausholen) bis die Granate die Hand verlässt
const RELEASE_TICKS = Math.ceil(THROW.release * 30) + 1;
// Ticks vom Drücken, bis bei sofortigem Loslassen geworfen wird
const COCK_TICKS = Math.ceil((THROW.cock + THROW.release) * 30) + 1;

// Granatentaste kurz antippen (Blick wie gesetzt): geworfen wird nach dem Ausholen
function throwKey(room, p, key) {
  send(room, p, key, 3);
  send(room, p, 0, COCK_TICKS - 3);
}

function wait(room, p, ticks) {
  send(room, p, 0, ticks);
}

function enemiesOf(room, human) {
  return [...room.players.values()].filter((q) => q !== human && q.team !== human.team);
}

test('Werte und Tasten: zwei neue Tastenbits, Beutearten, Höchstzahlen', () => {
  assert.ok(KEY.FRAG & KEY_MASK);
  assert.ok(KEY.SMOKE & KEY_MASK);
  assert.equal(sanitizeInput({ s: 1, k: KEY.FRAG | KEY.SMOKE, y: 0, p: 0 }).k, KEY.FRAG | KEY.SMOKE);
  assert.ok(LOOT_TYPES.includes('frag') && LOOT_TYPES.includes('smoke'));
  assert.deepEqual(GRENADE_MAX, [FRAG.max, SMOKE.max]);
  assert.equal(fragFactor(0), 1);
  assert.equal(fragFactor(FRAG.core), 1);
  assert.ok(Math.abs(fragFactor(FRAG.radius - 1e-6) - FRAG.edge) < 1e-4);
  assert.equal(fragFactor(FRAG.radius), 0);
  assert.ok(FRAG.damage < 100, 'Volltreffer allein schaltet niemanden mit vollem Leben aus');
});

test('Flugphysik: gleiche Bahn bei beliebiger Bildrate (Client) wie im Servertakt', () => {
  const world = createWorld(7, 'tokio');
  const rand = mulberry32(5);
  for (let i = 0; i < 40; i++) {
    const s = { x: (rand() * 2 - 1) * 200, y: 0, z: (rand() * 2 - 1) * 200 };
    if (pointInsideCollider(world, s.x, s.z, 0.6)) continue;
    s.y = world.heightAt(s.x, s.z);
    const yaw = rand() * Math.PI * 2;
    const o = throwOrigin(world, s, yaw, 1.6);
    const v = throwVelocity(yaw, rand() - 0.3);
    const a = createGrenade(1, 'frag', null, 0, o, v);
    const b = createGrenade(1, 'frag', null, 0, o, v);
    while (a.age < FRAG.fuse) advanceGrenade(world, a, TICK_DT);
    // Gleiche Gesamtzeit, aber in unregelmäßigen Bildern (wie im Browser)
    while (b.clock < a.clock - 1e-9) advanceGrenade(world, b, Math.min(a.clock - b.clock, 0.004 + rand() * 0.03));
    assert.equal(a.x, b.x);
    assert.equal(a.y, b.y);
    assert.equal(a.z, b.z);
  }
});

test('Flugphysik: Wurfweite, Abprall an Wänden, nichts landet in Gebäuden', () => {
  const world = createWorld(7, 'bergtal');
  const o = { x: 0, y: 10, z: 0 };
  const flat = createWorld(3, 'bergtal');
  const s = openSpot(flat);
  const g = createGrenade(1, 'frag', null, 0, throwOrigin(flat, s, 0, 1.6), throwVelocity(0, 0.35));
  while (!g.rest && g.age < 8) advanceGrenade(flat, g, TICK_DT);
  const d = Math.hypot(g.x - s.x, g.z - s.z);
  assert.ok(d > 24 && d < 40, `Wurf mit erhobenem Blick ${d.toFixed(1)} m`);
  assert.ok(g.rest, 'bleibt liegen');
  // Gegen eine Wand: prallt zurück statt durchzufliegen
  for (const map of ['bergtal', 'kirschhof', 'tokio']) {
    const w = createWorld(11, map);
    const rand = mulberry32(9);
    let n = 0;
    for (let i = 0; i < 1500; i++) {
      const x = (rand() * 2 - 1) * w.half * 0.9;
      const z = (rand() * 2 - 1) * w.half * 0.9;
      if (pointInsideCollider(w, x, z, 0.6)) continue;
      const st = { x, y: w.heightAt(x, z), z };
      const yaw = rand() * Math.PI * 2;
      const gr = createGrenade(1, 'frag', null, 0, throwOrigin(w, st, yaw, 1.6), throwVelocity(yaw, rand() * 1.1 - 0.4));
      while (!gr.rest && gr.age < 8) advanceGrenade(w, gr, TICK_DT);
      assert.ok(gr.y >= w.heightAt(gr.x, gr.z) - 0.8, `${map}: nicht unter dem Boden`);
      for (const c of collidersNear(w, gr.x, gr.z, 0.5)) {
        if (c.y0 < w.heightAt(c.x, c.z) - 0.5) continue; // abgesenkte Flächen (Senken, Flussbett)
        if (gr.y + 0.05 < c.y0 || gr.y > c.y0 + c.h - 0.05) continue;
        const inside = c.t === 'b'
          ? Math.abs(gr.x - c.x) < c.hx - 0.05 && Math.abs(gr.z - c.z) < c.hz - 0.05
          : Math.hypot(gr.x - c.x, gr.z - c.z) < c.r - 0.05;
        assert.ok(!inside, `${map}: Granate steckt in ${c.type || c.t}`);
      }
      n++;
    }
    assert.ok(n > 500);
  }
  void o;
  void world;
});

test('Vorschau: Flugbahn endet dort, wo die Granate wirklich liegt', () => {
  const world = createWorld(3, 'kirschhof');
  const s = openSpot(world, 10);
  const o = throwOrigin(world, s, 1, 1.6);
  const v = throwVelocity(1, 0.2);
  const path = predictPath(world, 'smoke', o, v);
  const g = createGrenade(1, 'smoke', null, 0, o, v);
  while (!g.rest && g.age < THROW.maxAge) stepGrenade(world, g, THROW.step), (g.age += THROW.step);
  const n = path.length;
  assert.deepEqual([path[n - 3], path[n - 2], path[n - 1]], [g.x, g.y, g.z]);
});

test('Server: Taste halten und loslassen wirft, Inventar sinkt, Spreng explodiert nach der Zündzeit', () => {
  const { room, human } = startRoom();
  const s = openSpot(room.world);
  place(room, human, s.x, s.z);
  human.gren = [2, 0];
  human.yaw = 0;
  human.pitch = 0.1;
  const [enemy] = enemiesOf(room, human);
  send(room, human, KEY.FRAG, 30);
  assert.equal(human.grenHold, 1, 'hält die Granate bereit');
  assert.equal(room.grenades.length, 0, 'noch nicht geworfen');
  assert.equal(human.gren[0], 2);
  send(room, human, 0, RELEASE_TICKS - 2);
  assert.equal(room.grenades.length, 0, 'Wurfschwung: noch in der Hand');
  send(room, human, 0, 2);
  assert.equal(human.gren[0], 1);
  assert.equal(room.grenades.length, 1);
  const gt = room.fxLog.find((f) => f.k === 'gt');
  assert.ok(gt && gt.n === 0 && gt.s === human.id);
  // Der Client rechnet aus genau diesen Werten dieselbe Bahn
  const sim = createGrenade(gt.i, 'frag', null, 0, { x: gt.x, y: gt.y, z: gt.z }, { vx: gt.d[0], vy: gt.d[1], vz: gt.d[2] });
  // Gegner dorthin stellen, wo die Granate liegen wird
  const path = predictPath(room.world, 'frag', { x: gt.x, y: gt.y, z: gt.z }, { vx: gt.d[0], vy: gt.d[1], vz: gt.d[2] });
  const end = { x: path[path.length - 3], z: path[path.length - 1] };
  place(room, enemy, end.x + 1, end.z);
  enemy.armor = 0;
  enemy.hp = 100;
  const t0 = room.time;
  for (let i = 0; i < 200 && room.grenades.length; i++) {
    wait(room, human, 1);
    advanceGrenade(room.world, sim, TICK_DT);
  }
  const gx = room.fxLog.find((f) => f.k === 'gx');
  assert.ok(gx, 'explodiert');
  assert.ok(Math.abs(room.time - t0 - FRAG.fuse) < 0.1, `nach ${(room.time - t0).toFixed(2)} s`);
  assert.ok(Math.hypot(gx.x - sim.x, gx.z - sim.z) < 0.02, 'Client-Bahn trifft die Explosionsstelle');
  assert.ok(enemy.hp < 100 - FRAG.damage * 0.8 + 1, `Gegner nah dran: ${enemy.hp} LP übrig`);
  assert.ok(human.hp === human.maxHp, 'Werfer weit genug weg');
});

test('Server: früh losgelassen wird erst nach dem Ausholen geworfen', () => {
  const { room, human } = startRoom();
  const s = openSpot(room.world);
  place(room, human, s.x, s.z);
  human.gren = [1, 0];
  human.yaw = 0;
  human.pitch = 0.1;
  send(room, human, KEY.FRAG, 2); // nur angetippt
  const t0 = room.time - 2 * TICK_DT;
  let thrownAt = null;
  for (let i = 0; i < 60 && thrownAt === null; i++) {
    send(room, human, 0, 1);
    if (room.grenades.length) thrownAt = room.time - t0;
  }
  assert.ok(thrownAt !== null, 'geworfen');
  const want = THROW.cock + THROW.release;
  assert.ok(Math.abs(thrownAt - want) <= TICK_DT * 1.5, `Wurf nach ${thrownAt.toFixed(3)} s statt ${want} s`);
  assert.equal(human.grenHold, 0);
});

test('Server: ohne Granate kein Wurf, kein Schuss solange bereitgehalten, Wurfpause', () => {
  const { room, human } = startRoom();
  const s = openSpot(room.world);
  place(room, human, s.x, s.z);
  human.gren = [0, 0];
  throwKey(room, human, KEY.FRAG);
  assert.equal(room.grenades.length, 0);
  human.gren = [3, 0];
  human.slots[1] = { w: 'rifle', r: 0, ammo: 30 };
  human.active = 1;
  send(room, human, KEY.FRAG, 2);
  send(room, human, KEY.FRAG | KEY.FIRE, 5);
  assert.equal(human.slots[1].ammo, 30, 'kein Schuss mit Granate in der Hand');
  send(room, human, KEY.FIRE, 3);
  assert.equal(human.slots[1].ammo, 30, 'kein Schuss beim Ausholen');
  send(room, human, 0, COCK_TICKS);
  assert.equal(room.grenades.length, 1);
  // Gleich noch einmal: Wurfpause
  throwKey(room, human, KEY.FRAG);
  assert.equal(room.grenades.length, 1, 'Wurfpause');
  wait(room, human, Math.ceil(THROW.cooldown * 30));
  throwKey(room, human, KEY.FRAG);
  assert.equal(room.grenades.length, 2);
  assert.equal(human.gren[0], 1);
});

test('Server: Wände schützen, Teammitglieder bleiben heil, eigener Schaden halb', () => {
  const { room, human } = startRoom({ teamSize: 2, players: 8 });
  const s = openSpot(room.world);
  place(room, human, s.x, s.z);
  const mate = [...room.players.values()].find((q) => q !== human && q.team === human.team);
  const [enemy] = enemiesOf(room, human);
  place(room, mate, s.x + 2, s.z);
  place(room, enemy, s.x - 2, s.z);
  for (const q of [human, mate, enemy]) {
    q.armor = 0;
    q.hp = q.maxHp = 300;
  }
  room.splash(human, human.team, s.x, s.y + 0.3, s.z, { radius: FRAG.radius, damage: FRAG.damage, self: FRAG.self, vehicle: FRAG.vehicle, factor: fragFactor }, 'frag');
  assert.equal(mate.hp, 300, 'Teammitglied unverletzt');
  assert.ok(enemy.hp < 300 - 60, `Gegner ${enemy.hp}`);
  assert.ok(Math.abs(300 - human.hp - FRAG.damage * FRAG.self) < 1.5, `selbst ${300 - human.hp}`);
  // Hinter einer dünnen Mauer (Hauswand): kein Schaden, obwohl im Radius
  const wall = room.world.colliders.find((c) => c.t === 'b' && c.h > 2.5 && c.hz < 0.3 && c.hx > 3 && c.y0 <= room.world.heightAt(c.x, c.z) + 0.1
    && !pointInsideCollider(room.world, c.x, c.z + c.hz + 1.2, 0.5) && !pointInsideCollider(room.world, c.x, c.z - c.hz - 1.2, 0.5));
  assert.ok(wall, 'Mauer gefunden');
  enemy.hp = 300;
  place(room, enemy, wall.x, wall.z - wall.hz - 1.2);
  const gy = room.world.heightAt(wall.x, wall.z + wall.hz + 1.2);
  room.splash(human, human.team, wall.x, gy + 0.3, wall.z + wall.hz + 1.2, { radius: FRAG.radius, damage: FRAG.damage, self: FRAG.self, vehicle: FRAG.vehicle, factor: fragFactor }, 'frag');
  assert.equal(enemy.hp, 300, 'Mauer schützt');
});

test('Rauch: Wolke entsteht, wo die Granate liegt, nimmt Bots die Sicht und vergeht wieder', () => {
  const { room, human } = startRoom({ freeze: false });
  const s = openSpot(room.world, 18);
  const [bot] = enemiesOf(room, human);
  place(room, human, s.x, s.z);
  place(room, bot, s.x, s.z - 24);
  bot.slots[1] = { w: 'rifle', r: 0, ammo: 60 };
  human.gren = [0, 2];
  human.hp = 1000; // Bot soll ruhig schießen
  // Sicht ohne Rauch
  assert.equal(bot.brain.pickTarget(), human, 'sieht den Menschen');
  // Rauch genau zwischen beide werfen (Wolke liegt etwa 10–14 m vor dem Menschen)
  human.yaw = 0;
  human.pitch = -0.15;
  for (const q of room.players.values()) if (q !== human && q !== bot) q.brain.think = () => ({ k: 0, y: q.yaw, p: 0, w: -1 });
  bot.brain.think = () => ({ k: 0, y: bot.yaw, p: 0, w: -1 });
  throwKey(room, human, KEY.SMOKE);
  for (let i = 0; i < 150 && !room.smokes.length; i++) wait(room, human, 1);
  assert.equal(room.smokes.length, 1, 'Rauch gezündet');
  const c = room.smokes[0];
  assert.ok(c.z < s.z - 4 && c.z > s.z - 22, `Wolke bei ${(s.z - c.z).toFixed(1)} m`);
  assert.ok(room.fxLog.some((f) => f.k === 'gs'));
  wait(room, human, Math.ceil(SMOKE.grow * 30) + 5);
  bot.brain.target = null;
  assert.equal(bot.brain.pickTarget(), null, 'Bot sieht durch den Rauch niemanden');
  assert.ok(smokeBlocks(room.smokes, room.time, bot.x, bot.y + 1.5, bot.z, human.x, human.y + 1.2, human.z));
  // Nach dem Verfliegen wieder sichtbar
  wait(room, human, Math.ceil(SMOKE.life * 30));
  assert.equal(room.smokes.length, 0);
  assert.equal(bot.brain.pickTarget(), human);
});

test('Rauch: Größe über die Zeit, Sicht ganz nah bleibt, Punkt in der Wolke', () => {
  assert.equal(smokeRadius(0), 0);
  assert.ok(smokeRadius(SMOKE.grow) > SMOKE.radius * 0.95);
  assert.ok(smokeRadius(SMOKE.life - 0.1) < SMOKE.radius * 0.5);
  assert.equal(smokeRadius(SMOKE.life), 0);
  const clouds = [{ x: 0, y: 0, z: 0, t0: 0 }];
  assert.ok(smokeBlocks(clouds, 5, -10, 1.5, 0, 10, 1.5, 0), 'quer durch');
  assert.ok(!smokeBlocks(clouds, 5, -10, 1.5, 9, 10, 1.5, 9), 'daneben vorbei');
  assert.ok(!smokeBlocks(clouds, 5, -10, 30, 0, 10, 30, 0), 'hoch darüber');
  assert.ok(!smokeBlocks(clouds, 5, 0, 1.5, 0, 1, 1.5, 1), 'ganz nah sieht man sich');
  assert.ok(insideSmoke(clouds, 5, 1, 1.5, 1));
  assert.ok(!insideSmoke(clouds, 20, 1, 1.5, 1), 'verflogen');
});

test('Beute: Granaten liegen aus, werden bis zur Höchstzahl aufgesammelt, fallen beim Ausscheiden', () => {
  const { room, human } = startRoom();
  const counts = { frag: 0, smoke: 0 };
  for (const it of room.loot.values()) if (it.t in counts) counts[it.t]++;
  assert.ok(counts.frag > 5 && counts.smoke > 3, JSON.stringify(counts));
  const s = openSpot(room.world);
  place(room, human, s.x, s.z);
  human.gren = [3, 0];
  const it = room.addLoot({ t: 'frag', x: s.x + 0.5, z: s.z });
  assert.equal(it.a, FRAG.pickup);
  wait(room, human, 1);
  assert.equal(human.gren[0], FRAG.max, 'aufgefüllt bis zur Höchstzahl');
  assert.ok(room.loot.has(it.id), 'Rest bleibt liegen');
  assert.equal(it.a, 1);
  // Ausscheiden: Granaten kommen in die Death Box
  const [enemy] = enemiesOf(room, human);
  place(room, enemy, s.x + 30, s.z);
  enemy.gren = [2, 1];
  room.applyDamage(enemy, 999, human, 'rifle', false);
  assert.ok(!enemy.alive);
  const box = [...room.boxes.values()].find((b) => b.owner === enemy.id);
  const dropped = box.items.filter((l) => l.t === 'frag' || l.t === 'smoke');
  assert.deepEqual(dropped.map((l) => [l.t, l.a]).sort(), [['frag', 2], ['smoke', 1]]);
});

test('KI: wirft Sprenggranaten auf Gegner, läuft vor liegenden Granaten weg', () => {
  const { room, human } = startRoom({ freeze: false, players: 4 });
  const s = openSpot(room.world, 20);
  const [bot, ...rest] = enemiesOf(room, human);
  for (const q of rest) q.brain.think = () => ({ k: 0, y: q.yaw, p: 0, w: -1 });
  place(room, human, s.x, s.z);
  place(room, bot, s.x + 18, s.z);
  bot.gren = [4, 0];
  // Mit Munition (sonst sucht die KI erst Beute und läuft je nach Welt weg); beide bleiben auf ihrem Platz
  bot.slots[1] = { w: 'pistol', r: 0, ammo: 999 };
  human.hp = human.maxHp = 5000;
  let thrown = false;
  for (let i = 0; i < 30 * 30 && !thrown; i++) {
    wait(room, human, 1);
    thrown = room.fxLog.some((f) => f.k === 'gt' && f.s === bot.id);
    place(room, human, s.x, s.z);
    place(room, bot, s.x + 18, s.z);
  }
  assert.ok(thrown, 'KI hat geworfen');
  const g = room.grenades.find((x) => x.owner === bot);
  if (g) {
    const path = predictPath(room.world, 'frag', g, g);
    void path;
  }
  // Wegrennen: Granate direkt neben einen Bot legen
  const runner = bot;
  place(room, runner, s.x + 5, s.z + 10);
  runner.brain.target = null;
  runner.brain.pickTarget = () => null;
  room.grenades.length = 0;
  const gr = createGrenade(999, 'frag', human, human.team, { x: runner.x + 1, y: runner.y + 0.1, z: runner.z }, { vx: 0, vy: 0, vz: 0 });
  room.grenades.push(gr);
  const start = { x: runner.x, z: runner.z };
  for (let i = 0; i < 60; i++) wait(room, human, 1);
  const d0 = Math.hypot(start.x - gr.x, start.z - gr.z);
  const d1 = Math.hypot(runner.x - gr.x, runner.z - gr.z);
  assert.ok(d1 > d0 + 3, `weggelaufen von ${d0.toFixed(1)} auf ${d1.toFixed(1)} m`);
  void eyeHeight;
});
