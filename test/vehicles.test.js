// Fahrzeuge: Verteilung je Karte, Fahrphysik, Ein- und Aussteigen, Schaden, Zerstörung, Vorhersage, KI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KEY, TICK_DT, FLAG, PLAYER_RADIUS } from '../shared/constants.js';
import { createWorld, pointInsideCollider, aimPivot, hasLineOfSight } from '../shared/world.js';
import {
  VEHICLES, ENTER_RANGE, createVehicle, stepVehicle, vehicleDistance, pushOutOfVehicles, rayVehicle, crashDamage, runOverDamage,
} from '../shared/vehicles.js';
import { MAPS } from '../shared/maps.js';
import { Room } from '../server/game/Room.js';
import { Predictor } from '../client/src/prediction.js';
import { sanitizeInput } from '../server/game/validation.js';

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

// Raum auf einer Karte starten, alle Figuren vom Drachen holen. Der Mensch steht neben dem ersten Fahrzeug.
function startedRoom(map, seed = 5, maxPlayers = 6) {
  const transport = fakeTransport();
  const room = new Room({ id: `V-${map}`, mode: 'single', code: null, maxPlayers, lobbyWait: 30, transport, db: null, log: silent, seed, map });
  const human = room.addHuman('sock-1', 'Fahrer', 'aiko');
  for (let i = 0; i < 4 * 30 && room.state !== 'playing'; i++) room.tick(TICK_DT);
  assert.equal(room.state, 'playing');
  for (const p of room.players.values()) {
    p.riding = false;
    p.gliding = false;
    p.onGround = true;
    // KI weit weg parken, damit sie die Messungen nicht stört
    if (p !== human) {
      p.x = (p.id % 2 ? -1 : 1) * (room.world.half - 20);
      p.z = room.world.half - 20 - p.id;
      p.y = room.world.heightAt(p.x, p.z);
    }
  }
  return { room, human, transport };
}

function standBeside(room, human, v) {
  const fx = -Math.sin(v.h);
  const fz = -Math.cos(v.h);
  // links neben der Fahrertür
  const side = VEHICLES[v.type].width / 2 + 0.8;
  human.x = v.x + fz * side;
  human.z = v.z - fx * side;
  human.y = room.world.heightAt(human.x, human.z);
  human.vx = human.vz = human.vy = 0;
  human.onGround = true;
}

// Schützen im Abstand d mit freier Sicht auf den Punkt aufstellen
function placeShooter(room, p, x, y, z, d) {
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    p.x = x + Math.cos(a) * d;
    p.z = z + Math.sin(a) * d;
    p.y = room.world.heightAt(p.x, p.z);
    aimAt(p, x, y, z);
    const piv = aimPivot(p, p.yaw);
    if (!pointInsideCollider(room.world, p.x, p.z, 0.6) && hasLineOfSight(room.world, piv.x, piv.y, piv.z, x, y, z)) return;
  }
  throw new Error('kein freies Schussfeld');
}

// Schütze genau auf einen Punkt ausrichten (Schusslinie läuft durch den Schulter-Drehpunkt)
function aimAt(p, x, y, z) {
  for (let i = 0; i < 4; i++) {
    const piv = aimPivot(p, p.yaw);
    p.yaw = Math.atan2(-(x - piv.x), -(z - piv.z));
    p.pitch = Math.atan2(y - piv.y, Math.hypot(x - piv.x, z - piv.z));
  }
}

function send(room, seq, k, ticks = 1, yaw = 0) {
  for (let i = 0; i < ticks; i++) {
    room.queueInput('sock-1', { s: seq.n++, k, y: yaw, p: 0, w: -1 });
    room.tick(TICK_DT);
  }
}

// Fahrzeug weit weg von allem anderen auf freier Fläche (für reine Physiktests)
function openWorldSpot(world, type) {
  for (let r = 40; r < world.half - 40; r += 7) {
    for (let a = 0; a < 24; a++) {
      const x = Math.cos(a / 24 * Math.PI * 2) * r;
      const z = Math.sin(a / 24 * Math.PI * 2) * r;
      if (pointInsideCollider(world, x, z, 14)) continue;
      const y = world.heightAt(x, z);
      if (y < -2) continue;
      // eben genug, damit der Hang die Messung nicht verfälscht
      if (Math.abs(world.heightAt(x + 10, z) - world.heightAt(x - 10, z)) > 1 || Math.abs(world.heightAt(x, z + 10) - world.heightAt(x, z - 10)) > 1) continue;
      return { x, z, y };
    }
  }
  throw new Error('kein freier Platz');
}

test('Fahrzeuge je Karte: Tokio Autos und Motorräder, Bergtal nur Motorräder, Kirschhof keine', () => {
  for (const seed of [1, 2, 3]) {
    const tokio = startedRoom('tokio', seed).room;
    const types = [...tokio.vehicles.values()].map((v) => v.type);
    assert.equal(types.filter((t) => t === 'car').length, MAPS.tokio.vehicles.car, `Tokio Autos (Seed ${seed})`);
    assert.equal(types.filter((t) => t === 'moto').length, MAPS.tokio.vehicles.moto, `Tokio Motorräder (Seed ${seed})`);
    const berg = startedRoom('bergtal', seed).room;
    assert.ok(berg.vehicles.size >= MAPS.bergtal.vehicles.moto - 1, `Bergtal hat Motorräder (${berg.vehicles.size})`);
    assert.ok([...berg.vehicles.values()].every((v) => v.type === 'moto'), 'Bergtal: nur Motorräder');
    assert.equal(startedRoom('kirschhof', seed).room.vehicles.size, 0, 'Kirschhof: keine Fahrzeuge');
    // Alle stehen frei: nicht in Hindernissen, nicht im Wasser
    for (const room of [tokio, berg]) {
      for (const v of room.vehicles.values()) {
        assert.ok(!pointInsideCollider(room.world, v.x, v.z, VEHICLES[v.type].width / 2), `${room.map.id}: Fahrzeug ${v.id} steht nicht in einem Hindernis`);
        assert.ok(v.y > -2.6, `${room.map.id}: Fahrzeug ${v.id} steht nicht im Wasser`);
      }
    }
  }
});

test('Fahrzeugstart ändert die Welt und die Beute nicht', () => {
  // Bergtal muss für feste Seeds gleich bleiben (Karte, Beute)
  const a = startedRoom('bergtal', 9).room;
  const world = createWorld(9);
  assert.equal(a.world.colliders.length, world.colliders.length);
  assert.equal(a.world.lootSpots.length, world.lootSpots.length);
});

test('Physik: Gas beschleunigt bis zur Höchstgeschwindigkeit, Lenken dreht, Bremsen stoppt', () => {
  const world = createWorld(3, 'bergtal');
  for (const type of ['car', 'moto']) {
    const spot = openWorldSpot(world, type);
    const v = createVehicle(1, type, spot.x, spot.y, spot.z, 0);
    for (let i = 0; i < 30; i++) stepVehicle(world, v, KEY.FWD, TICK_DT);
    assert.ok(v.speed > 5, `${type} fährt an (${v.speed.toFixed(1)} m/s)`);
    for (let i = 0; i < 600; i++) stepVehicle(world, v, KEY.FWD, TICK_DT);
    assert.ok(v.speed <= VEHICLES[type].maxSpeed + 0.01, `${type} höchstens Höchsttempo (${v.speed.toFixed(1)})`);
    const v2 = createVehicle(2, type, spot.x, spot.y, spot.z, 0);
    for (let i = 0; i < 30; i++) stepVehicle(world, v2, KEY.FWD, TICK_DT);
    const h0 = v2.h;
    for (let i = 0; i < 15; i++) stepVehicle(world, v2, KEY.FWD | KEY.LEFT, TICK_DT);
    const turned = Math.atan2(Math.sin(v2.h - h0), Math.cos(v2.h - h0));
    assert.ok(turned > 0.2, `${type} lenkt nach links (${turned.toFixed(2)} rad)`);
    for (let i = 0; i < 60; i++) stepVehicle(world, v2, KEY.BACK, TICK_DT);
    assert.ok(v2.speed <= 0, `${type} bremst bis zum Stand`);
    // Im Stand lenkt nichts
    const v3 = createVehicle(3, type, spot.x, spot.y, spot.z, 1);
    for (let i = 0; i < 20; i++) stepVehicle(world, v3, KEY.LEFT, TICK_DT);
    assert.ok(Math.abs(v3.h - 1) < 0.02, `${type} lenkt im Stand nicht (${v3.h})`);
  }
});

test('Physik: Fahrzeuge fahren nicht durch Gebäude, Aufprall wird gemeldet', () => {
  const world = createWorld(4, 'tokio');
  // Von der Straße aus in Gebäude hineinfahren (mehrere Gebäude, beide Fahrzeugarten)
  const buildings = world.decor.filter((c) => c.type === 'building' && c.hx > 6).slice(0, 12);
  assert.ok(buildings.length >= 6, 'Gebäude gefunden');
  for (const b of buildings) {
    for (const type of ['car', 'moto']) {
      const v = createVehicle(1, type, b.x, 0, b.z + b.hz + 2.5, 0); // fährt nach −z auf die Wand zu
      let crash = 0;
      let inside = false;
      for (let i = 0; i < 90; i++) {
        stepVehicle(world, v, KEY.FWD, TICK_DT);
        crash = Math.max(crash, v.crash);
        if (Math.abs(v.x - b.x) < b.hx && Math.abs(v.z - b.z) < b.hz) inside = true;
      }
      assert.ok(!inside, `${type} fährt nicht ins Gebäude`);
      assert.ok(crash > 0, `${type}: Aufprall gemeldet`);
    }
  }
});

test('Physik: dünne Brückengeländer halten auch bei Vollgas', () => {
  const world = createWorld(4, 'tokio');
  const rails = world.colliders.filter((c) => c.type === 'rail' && c.y0 < 0 && c.hx < 0.3);
  assert.ok(rails.length > 4, 'Brückengeländer gefunden');
  for (const rail of rails.slice(0, 6)) {
    for (const type of ['car', 'moto']) {
      for (const dir of [1, -1]) {
        // Auf der Brücke quer auf das Geländer zu (Richtung ±x), mit Höchsttempo
        const v = createVehicle(1, type, rail.x - dir * 3, 0, rail.z, dir > 0 ? -Math.PI / 2 + Math.PI * 2 : Math.PI / 2);
        v.speed = VEHICLES[type].maxSpeed;
        for (let i = 0; i < 20; i++) stepVehicle(world, v, KEY.FWD, TICK_DT);
        assert.ok(dir * (rail.x - v.x) > 0, `${type} bleibt diesseits des Geländers (${(v.x - rail.x).toFixed(2)})`);
      }
    }
  }
});

test('Physik: Kartenrand hält Fahrzeuge auf', () => {
  const world = createWorld(5, 'bergtal');
  const v = createVehicle(1, 'moto', 0, world.heightAt(0, world.half - 30), world.half - 30, Math.PI); // fährt nach +z
  for (let i = 0; i < 400; i++) stepVehicle(world, v, KEY.FWD, TICK_DT);
  assert.ok(v.z < world.half, `innerhalb (${v.z.toFixed(1)})`);
});

test('Physik: identische Eingaben ergeben identische Fahrt (Server und Vorhersage)', () => {
  const w1 = createWorld(6, 'tokio');
  const w2 = createWorld(6, 'tokio');
  const a = createVehicle(1, 'car', 0, 0, 20, 0.3);
  const b = createVehicle(1, 'car', 0, 0, 20, 0.3);
  const keys = [KEY.FWD, KEY.FWD | KEY.LEFT, KEY.FWD | KEY.RIGHT, KEY.BACK, KEY.JUMP | KEY.FWD | KEY.LEFT, 0];
  for (let i = 0; i < 400; i++) {
    const k = keys[Math.floor(i / 23) % keys.length];
    stepVehicle(w1, a, k, TICK_DT);
    stepVehicle(w2, b, k, TICK_DT);
  }
  assert.deepEqual([a.x, a.y, a.z, a.h, a.speed], [b.x, b.y, b.z, b.h, b.speed]);
});

test('Figuren werden aus Fahrzeugen herausgeschoben', () => {
  const v = createVehicle(1, 'car', 10, 0, 10, 0);
  const s = { x: 10.2, y: 0, z: 10.4 };
  assert.ok(pushOutOfVehicles(s, [v]));
  assert.ok(vehicleDistance(v, s.x, s.z) >= PLAYER_RADIUS - 1e-6, 'steht außerhalb');
  // Über dem Dach: nicht schieben
  const top = { x: 10, y: 2.0, z: 10 }; // Jeep: 2 m hoch
  assert.ok(!pushOutOfVehicles(top, [v]));
});

test('Strahltest trifft die gedrehte Karosserie', () => {
  const v = createVehicle(1, 'car', 0, 0, 0, Math.PI / 2); // längs der x-Achse
  // Von der Seite (entlang z): Breite 2 m (Jeep) → Treffer bei ~ 10 − 1
  const t = rayVehicle(v, 0, 0.8, 10, 0, 0, -1);
  assert.ok(Math.abs(t - (10 - 1)) < 1e-6, `Seite (${t})`);
  // Von vorn (entlang x): Länge 4,4 m
  const t2 = rayVehicle(v, -10, 0.8, 0, 1, 0, 0);
  assert.ok(Math.abs(t2 - (10 - 2.2)) < 1e-6, `Front (${t2})`);
  // Darüber vorbei
  assert.equal(rayVehicle(v, -10, 3, 0, 1, 0, 0), Infinity);
});

test('Schadensformeln: langsam kein Schaden, schnell viel', () => {
  assert.equal(crashDamage('car', 5), 0);
  assert.ok(crashDamage('car', 26) > 100);
  assert.equal(runOverDamage('car', 3), 0);
  assert.ok(runOverDamage('car', 26) >= 100, 'Auto mit Vollgas ist tödlich ohne Schild');
  assert.ok(runOverDamage('moto', 30) < runOverDamage('car', 30));
});

test('Eingabe: Fahrzeugtaste kommt durch die Prüfung', () => {
  const inp = sanitizeInput({ s: 1, k: KEY.VEHICLE | KEY.FWD, y: 0, p: 0, w: -1 });
  assert.equal(inp.k, KEY.VEHICLE | KEY.FWD);
});

test('Einsteigen, Fahren, Aussteigen (Server)', () => {
  const { room, human, transport } = startedRoom('tokio', 11);
  const v = [...room.vehicles.values()].find((o) => o.type === 'car');
  standBeside(room, human, v);
  const seq = { n: 1 };
  // Zu weit weg: nichts passiert
  const far = { x: human.x, z: human.z };
  human.x += 10;
  send(room, seq, KEY.VEHICLE);
  assert.equal(human.vehicle, null, 'zu weit weg');
  send(room, seq, 0);
  human.x = far.x;
  human.z = far.z;
  assert.ok(vehicleDistance(v, human.x, human.z) <= ENTER_RANGE);
  send(room, seq, KEY.VEHICLE);
  assert.equal(human.vehicle, v, 'eingestiegen');
  assert.equal(v.driver, human);
  // Taste gehalten: steigt nicht sofort wieder aus
  send(room, seq, KEY.VEHICLE, 5);
  assert.equal(human.vehicle, v);
  // Snapshot enthält Fahrzustand und Flag
  transport.sent.length = 0;
  send(room, seq, KEY.FWD, 2);
  const st = transport.sent.filter((m) => m.ev === 'state').pop();
  assert.ok(st, 'Snapshot gesendet');
  const [common, me] = st.args;
  assert.equal(me.dv[0], v.id);
  const entry = common.p.find((e) => e[0] === human.id);
  assert.ok(entry[8] & FLAG.DRIVE, 'Flag „fährt“');
  assert.ok(common.v.some((e) => e[0] === v.id && e[7] === human.id), 'Fahrzeugliste mit Fahrer');
  // Fahren
  const x0 = v.x;
  const z0 = v.z;
  send(room, seq, KEY.FWD, 60);
  const moved = Math.hypot(v.x - x0, v.z - z0);
  assert.ok(moved > 8, `fährt (${moved.toFixed(1)} m)`);
  assert.equal(human.x, v.x);
  assert.equal(human.z, v.z);
  // Im Auto: nicht schießen, nichts aufnehmen
  const ammo = human.slots.map((sl) => sl?.ammo);
  send(room, seq, KEY.FIRE | KEY.USE, 3);
  assert.deepEqual(human.slots.map((sl) => sl?.ammo), ammo);
  // Aussteigen
  send(room, seq, 0, 1);
  send(room, seq, KEY.VEHICLE);
  assert.equal(human.vehicle, null, 'ausgestiegen');
  assert.equal(v.driver, null);
  assert.ok(vehicleDistance(v, human.x, human.z) >= PLAYER_RADIUS - 0.01, 'steht neben dem Fahrzeug');
  // Das Fahrzeug rollt aus und bleibt stehen
  for (let i = 0; i < 30 * 20; i++) room.tick(TICK_DT);
  assert.equal(v.speed, 0, 'rollt aus');
});

test('Überfahren: Schaden nach Tempo, Fahrer bekommt den Abschuss', () => {
  const { room, human } = startedRoom('tokio', 12);
  const v = [...room.vehicles.values()].find((o) => o.type === 'car');
  standBeside(room, human, v);
  const seq = { n: 1 };
  send(room, seq, KEY.VEHICLE);
  assert.equal(human.vehicle, v);
  // Opfer vor das Auto stellen, Auto auf Tempo bringen
  const victim = [...room.players.values()].find((p) => p.isBot);
  victim.brain = { think: () => ({ k: 0, y: 0, p: 0, w: -1 }), onDamaged() {}, onDismount() {} };
  v.speed = 22;
  const fx = -Math.sin(v.h);
  const fz = -Math.cos(v.h);
  victim.x = v.x + fx * 5;
  victim.z = v.z + fz * 5;
  victim.y = v.y;
  victim.armor = 0;
  const hp = victim.hp;
  send(room, seq, KEY.FWD, 10);
  assert.ok(victim.hp < hp || !victim.alive, `Opfer getroffen (${hp} → ${victim.hp})`);
  if (!victim.alive) assert.equal(human.kills, 1, 'Abschuss zählt für den Fahrer');
  // Kein Mehrfachtreffer im selben Moment: höchstens ein Treffer pro Sekunde
  assert.ok(hp - Math.max(0, victim.hp) <= runOverDamage('car', 26), 'nur ein Treffer');
});

test('Beschuss beschädigt das Fahrzeug, zerstört explodiert es und wirft den Fahrer heraus', () => {
  const { room, human, transport } = startedRoom('tokio', 13);
  const v = [...room.vehicles.values()].find((o) => o.type === 'car');
  standBeside(room, human, v);
  const seq = { n: 1 };
  send(room, seq, KEY.VEHICLE);
  assert.equal(human.vehicle, v);
  // Schütze: KI mit Gewehr, zielt aufs Auto
  const shooter = [...room.players.values()].find((p) => p.isBot);
  placeShooter(room, shooter, v.x, v.y + 0.8, v.z, 12);
  shooter.slots[1] = { w: 'rifle', r: 0, ammo: 500 };
  shooter.active = 1;
  aimAt(shooter, v.x, v.y + 0.8, v.z);
  const hp0 = v.hp;
  shooter.cooldown = 0;
  room.fire(shooter);
  assert.ok(v.hp < hp0, `Karosserie getroffen (${hp0} → ${v.hp})`);
  assert.equal(human.hp, human.maxHp, 'Fahrer im Auto bleibt unverletzt');
  // Rest-LP abziehen: Explosion
  human.armor = 0;
  transport.sent.length = 0;
  room.damageVehicle(v, v.hp + 10, shooter, 'rifle');
  assert.ok(v.dead, 'zerstört');
  assert.ok(!room.vehicles.has(v.id), 'Wrack entfernt');
  assert.equal(human.vehicle, null, 'Fahrer herausgeschleudert');
  assert.ok(human.hp < human.maxHp, `Fahrer bekommt Explosionsschaden (${human.hp})`);
  assert.ok(room.fx.some((f) => f.k === 'vx' && f.v === v.id), 'Explosionseffekt');
  // Weitere Eingaben laufen normal zu Fuß weiter
  send(room, seq, KEY.FWD, 5);
  assert.ok(human.alive);
});

test('Motorrad: Fahrer bleibt treffbar, Fahrer scheidet aus → Motorrad frei', () => {
  const { room, human } = startedRoom('bergtal', 14);
  const v = [...room.vehicles.values()][0];
  assert.equal(v.type, 'moto');
  standBeside(room, human, v);
  const seq = { n: 1 };
  send(room, seq, KEY.VEHICLE);
  assert.equal(human.vehicle, v);
  const shooter = [...room.players.values()].find((p) => p.isBot);
  placeShooter(room, shooter, human.x, human.y + 1.5, human.z, 8);
  shooter.slots[1] = { w: 'rifle', r: 0, ammo: 500 };
  shooter.active = 1;
  aimAt(shooter, human.x, human.y + 1.5, human.z);
  const hp0 = human.hp;
  human.armor = 0;
  room.fire(shooter);
  assert.ok(human.hp < hp0, `Fahrer getroffen (${hp0} → ${human.hp})`);
  room.applyDamage(human, 500, shooter, 'rifle', false);
  assert.ok(!human.alive);
  assert.equal(v.driver, null, 'Motorrad wieder frei');
  assert.equal(human.vehicle, null);
});

test('Harte Kollision beschädigt das Fahrzeug, Zusammenstoß zweier Fahrzeuge schiebt sie auseinander', () => {
  const { room } = startedRoom('tokio', 15);
  const [a, b] = [...room.vehicles.values()];
  // Frontal aufeinander zu
  b.x = a.x;
  b.z = a.z - 9;
  b.y = a.y;
  b.h = Math.PI; // fährt nach +z
  a.h = 0; // fährt nach −z
  a.speed = 15;
  b.speed = 15;
  a.awake = b.awake = true;
  const ha = a.hp;
  const hb = b.hp;
  for (let i = 0; i < 20; i++) room.tick(TICK_DT);
  assert.ok(a.hp < ha && b.hp < hb, `beide beschädigt (${ha}→${a.hp}, ${hb}→${b.hp})`);
  const gap = Math.hypot(a.x - b.x, a.z - b.z);
  assert.ok(gap >= VEHICLES.car.length - 0.6, `nicht ineinander (${gap.toFixed(2)} m)`);
});

test('Vorhersage: Fahren im Client stimmt mit dem Server überein', () => {
  const { room, human, transport } = startedRoom('tokio', 16);
  const v = [...room.vehicles.values()].find((o) => o.type === 'car');
  standBeside(room, human, v);
  const seq = { n: 1 };
  send(room, seq, KEY.VEHICLE);
  assert.equal(human.vehicle, v);
  const pred = new Predictor(room.world, human.stats);
  const lastMe = () => transport.sent.filter((m) => m.ev === 'state').pop().args[1];
  pred.reconcile(lastMe());
  // Fahrzeugliste wie im Client setzen (für das Schieben zu Fuß)
  const keys = [KEY.FWD, KEY.FWD | KEY.LEFT, KEY.FWD, KEY.FWD | KEY.RIGHT, KEY.BACK];
  let maxErr = 0;
  for (let i = 0; i < 120; i++) {
    const k = keys[Math.floor(i / 20) % keys.length];
    const s = seq.n++;
    pred.predict(s, k, 0);
    room.queueInput('sock-1', { s, k, y: 0, p: 0, w: -1 });
    room.tick(TICK_DT);
    if (i % 2 === 1) {
      const me = lastMe();
      // Vorhersage vor dem Abgleich mit dem Server vergleichen (alle Eingaben bestätigt)
      maxErr = Math.max(maxErr, Math.hypot(pred.state.x - me.x, pred.state.z - me.z));
      pred.reconcile(me);
    }
  }
  assert.ok(pred.state.drive, 'Vorhersage weiß, dass gefahren wird');
  assert.ok(maxErr < 0.05, `Abweichung klein (${maxErr.toFixed(3)} m)`);
});

test('KI: ganze Partien mit Fahrzeugen laufen ohne Fehler (Tokio 100, Bergtal 50)', () => {
  for (const [map, n] of [['tokio', 100], ['bergtal', 50]]) {
    const errors = [];
    const log = { info() {}, warn() {}, error: (m) => errors.push(m) };
    const transport = fakeTransport();
    const room = new Room({ id: `KI-${map}`, mode: 'single', code: null, maxPlayers: n, lobbyWait: 30, transport, db: null, log, seed: 21, map });
    room.addHuman('sock-1', 'Zuschauer', 'aiko');
    let ticks = 0;
    // Mensch steigt in ein Fahrzeug und fährt im Kreis (wenn er eins erreicht), sonst steht er
    while (room.state === 'lobby' || room.state === 'countdown') room.tick(TICK_DT);
    const human = room.bySocket.get('sock-1');
    let seq = 1;
    for (; ticks < 30 * 60 * 3 && room.state === 'playing'; ticks++) {
      // Nach dem Absprung zu einem Fahrzeug teleportieren und einsteigen
      if (human.alive && !human.riding && !human.gliding && !human.vehicle && room.vehicles.size && ticks % 300 === 0) {
        const v = [...room.vehicles.values()].find((o) => !o.driver);
        if (v) standBeside(room, human, v);
        room.queueInput('sock-1', { s: seq++, k: KEY.VEHICLE, y: 0, p: 0, w: -1 });
      } else {
        const k = human.vehicle ? (KEY.FWD | ((ticks >> 5) % 2 ? KEY.LEFT : 0)) : KEY.JUMP;
        room.queueInput('sock-1', { s: seq++, k, y: 0, p: 0, w: -1 });
      }
      room.tick(TICK_DT);
      for (const p of room.players.values()) {
        if (!p.alive) continue;
        assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z), `${map}: Position endlich`);
      }
      for (const v of room.vehicles.values()) {
        assert.ok(Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z) && Number.isFinite(v.speed), `${map}: Fahrzeug endlich`);
        if (v.driver) assert.ok(v.driver.alive && v.driver.vehicle === v, `${map}: Fahrer passt`);
      }
    }
    assert.deepEqual(errors, [], `${map}: keine KI-Fehler`);
    // Bots steigen nie ein
    for (const p of room.players.values()) if (p.isBot) assert.equal(p.vehicle, null);
  }
});
