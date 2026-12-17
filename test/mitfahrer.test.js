// Mitfahrer (1.25.0): Sitzplätze, Platzwechsel, Schießen aus dem Fahrzeug, Treffbarkeit im Auto,
// KI-Teammitglieder steigen ein, Snapshot und Vorhersage. Dazu die Sprungphysik über Kuppen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KEY, TICK_DT, FLAG, PLAYER_RADIUS, KEY_MASK } from '../shared/constants.js';
import { aimPivot, pointInsideCollider } from '../shared/world.js';
import {
  VEHICLES, createVehicle, stepVehicle, seatPosition, leanOutSpot, seatCount, vehicleDistance, LEAN_OUT_SECONDS,
} from '../shared/vehicles.js';
import { Room } from '../server/game/Room.js';
import { Predictor } from '../client/src/prediction.js';
import { sanitizeInput } from '../server/game/validation.js';
import { ACTIONS } from '../client/src/keybinds.js';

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

// Raum mit Teams; die KI ist eingefroren (eigene Eingaben über script), weit weg geparkt
function teamRoom({ map = 'tokio', teamSize = 4, seed = 21 } = {}) {
  const transport = fakeTransport();
  const room = new Room({ id: `M-${map}`, mode: 'single', code: null, maxPlayers: 8, lobbyWait: 30, teamSize, transport, db: null, log: silent, seed, map });
  const human = room.addHuman('sock-1', 'Fahrerin', 'aiko');
  for (let i = 0; i < 4 * 30 && room.state !== 'playing'; i++) room.tick(TICK_DT);
  assert.equal(room.state, 'playing');
  const script = new Map(); // Spieler-ID → Eingabe für den nächsten Schritt
  for (const p of room.players.values()) {
    p.riding = false;
    p.gliding = false;
    p.onGround = true;
    if (p !== human) {
      p.x = (p.id % 2 ? -1 : 1) * (room.world.half - 20);
      p.z = room.world.half - 20 - p.id * 0.5;
      p.y = room.world.heightAt(p.x, p.z);
    }
    if (p.brain) p.brain.think = () => script.get(p.id) || { k: 0, y: p.yaw, p: p.pitch, w: -1 };
  }
  const mates = [...room.players.values()].filter((p) => p !== human && p.team === human.team);
  const enemies = [...room.players.values()].filter((p) => p.team !== human.team);
  return { room, human, transport, script, mates, enemies };
}

// Figur links neben das Fahrzeug stellen (an die Fahrertür bzw. neben den Sitz)
function beside(room, p, v, seat = 0, side = -1) {
  const S = VEHICLES[v.type].seats[seat];
  const fx = -Math.sin(v.h);
  const fz = -Math.cos(v.h);
  const b = side * (VEHICLES[v.type].width / 2 + 0.7);
  p.x = v.x + fx * S.a - fz * b;
  p.z = v.z + fz * S.a + fx * b;
  p.y = v.y;
  p.vx = p.vz = p.vy = 0;
  p.onGround = true;
}

const seq = { n: 1 };
function send(room, k, ticks = 1, yaw = 0, pitch = 0) {
  for (let i = 0; i < ticks; i++) {
    room.queueInput('sock-1', { s: seq.n++, k, y: yaw, p: pitch, w: -1 });
    room.tick(TICK_DT);
  }
}
// Eine Taste einmal drücken (Flanke) und wieder loslassen
function tap(room, k) {
  send(room, k);
  send(room, 0);
}
function botTap(room, script, p, k, yaw = p.yaw, pitch = 0) {
  script.set(p.id, { k, y: yaw, p: pitch, w: -1 });
  room.tick(TICK_DT);
  script.set(p.id, { k: 0, y: yaw, p: pitch, w: -1 });
  room.tick(TICK_DT);
}

function freeCar(room) {
  // Auto auf freier, ebener Straße (genug Platz rundherum zum Aussteigen)
  for (const v of room.vehicleList) {
    if (v.type !== 'car') continue;
    if (pointInsideCollider(room.world, v.x, v.z, 4)) continue;
    return v;
  }
  return room.vehicleList.find((v) => v.type === 'car');
}

function aimFrom(p, x, y, z) {
  for (let i = 0; i < 4; i++) {
    const piv = aimPivot(p, p.yaw);
    p.yaw = Math.atan2(-(x - piv.x), -(z - piv.z));
    p.pitch = Math.atan2(y - piv.y, Math.hypot(x - piv.x, z - piv.z));
  }
}

test('Sitzplätze: Motorrad 2, Auto 4; neue Taste „Platz wechseln“ kommt durch die Prüfung', () => {
  assert.equal(seatCount('moto'), 2);
  assert.equal(seatCount('car'), 4);
  assert.equal(createVehicle(1, 'car', 0, 0, 0, 0).seats.length, 4);
  assert.ok(KEY.SEAT & KEY_MASK);
  assert.equal(sanitizeInput({ s: 1, k: KEY.SEAT, y: 0, p: 0 }).k & KEY.SEAT, KEY.SEAT);
  const a = ACTIONS.find((x) => x.id === 'seat');
  assert.ok(a, 'Tastenbelegung hat „Platz wechseln“');
  assert.equal(a.keys[0], 'KeyX');
  // Keine Doppelbelegung der Standardtasten
  const used = ACTIONS.flatMap((x) => x.keys).filter(Boolean);
  assert.equal(new Set(used).size, used.length);
  // Sitzplätze liegen innerhalb der Karosserie, alle verschieden
  for (const type of ['car', 'moto']) {
    const v = createVehicle(1, type, 10, 0, 20, 1.1);
    const pts = VEHICLES[type].seats.map((_, i) => seatPosition(v, i));
    for (const p of pts) assert.equal(vehicleDistance(v, p.x, p.z), 0, `${type}: Platz im Fahrzeug`);
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) assert.ok(Math.hypot(pts[i].x - pts[j].x, pts[i].z - pts[j].z) > 0.35);
  }
});

test('Einsteigen: Fahrer zuerst, Team auf freie Plätze, Gegner nicht; Platz wechseln und aussteigen', () => {
  const { room, human, script, mates, enemies, transport } = teamRoom();
  const v = freeCar(room);
  beside(room, human, v);
  tap(room, KEY.VEHICLE);
  assert.equal(human.vehicle, v);
  assert.equal(human.seat, 0, 'ans Steuer');
  assert.equal(v.driver, human);

  // Teammitglied rechts hinten: kommt auf den nächstgelegenen freien Platz (hinten rechts = 3)
  const [m1, m2, m3] = mates;
  beside(room, m1, v, 3, 1);
  botTap(room, script, m1, KEY.VEHICLE);
  assert.equal(m1.vehicle, v);
  assert.equal(m1.seat, 3);
  const sp = seatPosition(v, 3);
  assert.ok(Math.hypot(m1.x - sp.x, m1.z - sp.z) < 1e-6, 'sitzt auf seinem Platz');

  // Gegner darf nicht in ein Auto mit fremdem Team
  const enemy = enemies[0];
  beside(room, enemy, v, 1, 1);
  botTap(room, script, enemy, KEY.VEHICLE);
  assert.equal(enemy.vehicle, null, 'Gegner steigt nicht zu');

  // Zwei weitere Teammitglieder: das Auto wird voll
  beside(room, m2, v, 1, 1);
  botTap(room, script, m2, KEY.VEHICLE);
  beside(room, m3, v, 2, -1);
  botTap(room, script, m3, KEY.VEHICLE);
  assert.deepEqual(v.seats.map((q) => q && q.id), [human.id, m2.id, m3.id, m1.id]);
  assert.equal(m2.seat, 1);
  assert.equal(m3.seat, 2);

  // Snapshot: Insassen je Platz, eigener Platz, Flag
  transport.sent.length = 0;
  send(room, 0, 2);
  const st = transport.sent.filter((m) => m.ev === 'state').pop();
  const entry = st.args[0].v.find((e) => e[0] === v.id);
  assert.deepEqual(entry[10], [human.id, m2.id, m3.id, m1.id]);
  assert.equal(entry[7], human.id);
  assert.equal(st.args[1].dv[0], v.id, 'Fahrer bekommt den Fahrzustand');
  assert.equal(st.args[1].vs, 0);

  // Voll: Platz wechseln geht nicht
  tap(room, KEY.SEAT);
  assert.equal(human.seat, 0);

  // Mitfahrer steigt aus → auf seiner Seite (rechts), Platz wird frei
  botTap(room, script, m1, KEY.VEHICLE);
  assert.equal(m1.vehicle, null);
  assert.equal(v.seats[3], null);
  const fx = -Math.sin(v.h);
  const fz = -Math.cos(v.h);
  const b = (m1.x - v.x) * -fz + (m1.z - v.z) * fx;
  assert.ok(b > 0, `rechts ausgestiegen (b = ${b.toFixed(2)})`);
  assert.ok(vehicleDistance(v, m1.x, m1.z) >= PLAYER_RADIUS - 0.01);

  // Fahrerin wechselt auf den freien Platz: das Steuer wird frei, das Auto rollt aus
  send(room, KEY.FWD, 45);
  assert.ok(v.speed > 5);
  tap(room, KEY.SEAT);
  assert.equal(human.seat, 3);
  assert.equal(v.driver, null);
  assert.equal(v.seats[0], null);
  transport.sent.length = 0;
  send(room, 0, 2);
  const st2 = transport.sent.filter((m) => m.ev === 'state').pop();
  assert.equal(st2.args[1].dv, null);
  assert.deepEqual(st2.args[1].vs, [v.id, 3]);
  // Gas als Mitfahrer bewegt nichts mehr: das Auto rollt aus
  send(room, KEY.FWD, 30 * 15);
  assert.equal(v.speed, 0, 'rollt ohne Fahrer aus');
  // Weiter reihum: Platz 0 (Steuer) ist frei
  tap(room, KEY.SEAT);
  assert.equal(human.seat, 0);
  assert.equal(v.driver, human);
});

test('Mitfahrer schießen (keine Klinge), Fahrer nicht; im Auto nur aus dem Fenster gelehnt treffbar', () => {
  const { room, human, script, mates, enemies } = teamRoom();
  const v = freeCar(room);
  const mate = mates[0];
  beside(room, mate, v);
  botTap(room, script, mate, KEY.VEHICLE);
  assert.equal(mate.seat, 0, 'Teammitglied fährt');
  beside(room, human, v, 1, 1);
  tap(room, KEY.VEHICLE);
  assert.equal(human.seat, 1, 'Mensch ist Beifahrer');
  const enemy = enemies[0];
  // Gegner 12 m rechts neben dem Auto
  const fx = -Math.sin(v.h);
  const fz = -Math.cos(v.h);
  enemy.x = v.x - fz * 12;
  enemy.z = v.z + fx * 12;
  enemy.y = room.world.heightAt(enemy.x, enemy.z);
  enemy.hp = enemy.maxHp;
  enemy.armor = 0;
  // Mit der Klinge: kein Angriff aus dem Auto
  human.active = 0;
  const hp0 = enemy.hp;
  const yaw = Math.atan2(-(enemy.x - human.x), -(enemy.z - human.z));
  send(room, KEY.FIRE, 10, yaw);
  assert.equal(enemy.hp, hp0, 'Klinge geht nicht');
  assert.ok(human.leanUntil <= room.time, 'mit der Klinge lehnt man sich nicht hinaus');
  send(room, 0, 2, yaw);
  // Mit Gewehr: trifft
  human.slots[1] = { w: 'rifle', r: 0, ammo: 300 };
  human.active = 1;
  // Vom Zielpunkt (Schulter) aus zielen, nicht von der Figurenmitte: sonst geht der Schuss je nach
  // Streuung knapp vorbei
  aimFrom(human, enemy.x, enemy.y + 1.2, enemy.z);
  const pitch = human.pitch;
  const aimYaw = human.yaw;
  send(room, KEY.FIRE | KEY.AIM, 15, aimYaw, pitch);
  assert.ok(enemy.hp < hp0, `Gegner getroffen (${hp0} → ${enemy.hp})`);
  assert.ok(room.leaningOut(human), 'lehnt aus dem Fenster');
  // Fahrer kann nicht schießen
  mate.slots[1] = { w: 'rifle', r: 0, ammo: 300 };
  mate.active = 1;
  const ammo = mate.slots[1].ammo;
  script.set(mate.id, { k: KEY.FIRE, y: yaw, p: pitch, w: -1 });
  send(room, KEY.AIM, 10, yaw, pitch);
  assert.equal(mate.slots[1].ammo, ammo, 'Fahrer schießt nicht');
  script.set(mate.id, { k: 0, y: yaw, p: 0, w: -1 });

  // Gegner schießt auf den hinausgelehnten Beifahrer: trifft die Figur, nicht das Auto
  enemy.slots[1] = { w: 'rifle', r: 0, ammo: 300 };
  enemy.active = 1;
  human.armor = 0;
  human.hp = human.maxHp;
  const o = leanOutSpot(v, 1);
  aimFrom(enemy, o.x, o.y0 + 0.4, o.z);
  const carHp = v.hp;
  room.fire(enemy);
  assert.ok(human.hp < human.maxHp, 'hinausgelehnt treffbar');
  assert.equal(v.hp, carHp, 'Kugel bleibt in der Figur');
  // Nach LEAN_OUT_SECONDS ohne Zielen/Schießen: wieder geschützt, das Auto fängt die Kugel
  send(room, 0, Math.ceil(LEAN_OUT_SECONDS * 30) + 3, yaw);
  assert.ok(!room.leaningOut(human));
  const hp1 = human.hp;
  room.fire(enemy);
  assert.equal(human.hp, hp1, 'geschützt');
  assert.ok(v.hp < carHp, 'Karosserie getroffen');
  // Flag im Snapshot
  send(room, KEY.AIM, 2, yaw);
  const st = room.transport.sent.filter((m) => m.ev === 'state').pop();
  const me = st.args[0].p.find((e) => e[0] === human.id);
  assert.ok(me[8] & FLAG.LEAN, 'Flag „lehnt hinaus“');
  assert.ok(me[8] & FLAG.DRIVE);
});

test('Motorrad: höchstens zwei, Sozius ist treffbar; Explosion wirft alle heraus; Ausscheiden macht den Platz frei', () => {
  const { room, human, script, mates, enemies } = teamRoom({ map: 'bergtal', teamSize: 2 });
  const v = room.vehicleList.find((o) => o.type === 'moto');
  const mate = mates[0];
  beside(room, mate, v);
  botTap(room, script, mate, KEY.VEHICLE);
  beside(room, human, v, 1, -1);
  tap(room, KEY.VEHICLE);
  assert.equal(human.vehicle, v);
  assert.equal(human.seat, 1);
  // Moto: dritter kommt nicht mehr drauf
  const m2 = enemies[0];
  beside(room, m2, v, 1, 1);
  botTap(room, script, m2, KEY.VEHICLE);
  assert.equal(m2.vehicle, null);
  // Sozius ist auch ohne Schießen treffbar
  const enemy = enemies[1];
  enemy.x = v.x + 10;
  enemy.z = v.z;
  enemy.y = room.world.heightAt(enemy.x, enemy.z);
  enemy.slots[1] = { w: 'rifle', r: 0, ammo: 300 };
  enemy.active = 1;
  human.armor = 0;
  aimFrom(enemy, human.x, human.y + 1.3, human.z);
  room.fire(enemy);
  assert.ok(human.hp < human.maxHp, 'Sozius getroffen');
  // Explosion: beide fliegen heraus
  room.damageVehicle(v, 10000, enemy, 'rifle');
  assert.ok(v.dead);
  assert.equal(human.vehicle, null);
  assert.equal(mate.vehicle, null);
  // Ausscheiden: Platz frei
  const v2 = room.vehicleList.find((o) => o.type === 'moto' && !o.dead);
  beside(room, human, v2);
  human.hp = human.maxHp;
  tap(room, KEY.VEHICLE);
  assert.equal(human.vehicle, v2);
  beside(room, mate, v2, 1, 1);
  mate.hp = mate.maxHp;
  botTap(room, script, mate, KEY.VEHICLE);
  assert.equal(mate.seat, 1);
  room.applyDamage(mate, 5000, enemy, 'rifle', false); // niedergeschlagen (Duo): steigt aus
  assert.equal(mate.vehicle, null);
  assert.equal(v2.seats[1], null);
  assert.equal(v2.driver, human);
});

test('KI im Team steigt bei der Fahrerin ein, schießt mit und steigt mit ihr aus', () => {
  const transport = fakeTransport();
  const room = new Room({ id: 'M-bots', mode: 'single', code: null, maxPlayers: 8, lobbyWait: 30, teamSize: 4, transport, db: null, log: silent, seed: 33, map: 'tokio' });
  const human = room.addHuman('sock-1', 'Fahrerin', 'aiko');
  for (let i = 0; i < 4 * 30 && room.state !== 'playing'; i++) room.tick(TICK_DT);
  const v = freeCar(room);
  const mates = [...room.players.values()].filter((p) => p !== human && p.team === human.team);
  // Alle landen; Gegner weit weg und eingefroren, die Teammitglieder 8–14 m neben dem Auto
  for (const p of room.players.values()) {
    p.riding = false;
    p.gliding = false;
    p.onGround = true;
    if (p.team !== human.team) {
      p.x = (p.id % 2 ? -1 : 1) * (room.world.half - 20);
      p.z = room.world.half - 20 - p.id * 0.5;
      p.y = room.world.heightAt(p.x, p.z);
      p.brain.think = () => ({ k: 0, y: p.yaw, p: 0, w: -1 });
    }
  }
  mates.forEach((m, i) => {
    beside(room, m, v, 0, -1);
    m.x += (i + 1) * 3;
    m.y = room.world.heightAt(m.x, m.z);
    m.slots[1] = { w: 'rifle', r: 0, ammo: 300 };
  });
  beside(room, human, v);
  tap(room, KEY.VEHICLE);
  assert.equal(human.seat, 0);
  for (let i = 0; i < 30 * 12 && v.seats.some((q) => !q); i++) send(room, 0);
  assert.deepEqual(v.seats.map((q) => q && q.team === human.team), [true, true, true, true], 'alle drei KI-Mitglieder sitzen drin');
  // Losfahren: alle sitzen weiter auf ihren Plätzen
  send(room, KEY.FWD, 60);
  for (const m of mates) {
    assert.equal(m.vehicle, v);
    const sp = seatPosition(v, m.seat);
    assert.ok(Math.hypot(m.x - sp.x, m.z - sp.z) < 1e-6);
  }
  // Gegner taucht auf: die KI schießt aus dem Auto
  const enemy = [...room.players.values()].find((p) => p.team !== human.team);
  const fx = -Math.sin(v.h);
  const fz = -Math.cos(v.h);
  send(room, KEY.BACK, 60);
  enemy.x = v.x - fz * 14;
  enemy.z = v.z + fx * 14;
  enemy.y = room.world.heightAt(enemy.x, enemy.z);
  enemy.hp = enemy.maxHp;
  enemy.armor = 0;
  const shots = () => mates.reduce((a, m) => a + (300 - (m.slots[1]?.ammo ?? 300)), 0);
  for (let i = 0; i < 30 * 6 && enemy.alive && shots() === 0; i++) send(room, 0);
  assert.ok(shots() > 0, 'KI-Mitfahrer schießen');
  // Fahrerin steigt aus: die KI auch
  tap(room, KEY.VEHICLE);
  assert.equal(human.vehicle, null);
  for (let i = 0; i < 30 * 2; i++) send(room, 0);
  assert.ok(mates.every((m) => m.vehicle === null), 'KI steigt mit aus');
  assert.ok(v.seats.every((q) => q === null));
});

test('Vorhersage: als Mitfahrer keine eigene Physik, Platzwechsel ohne Gleiten', () => {
  const P = new Predictor({ heightAt: () => 0, half: 500, grid: new Map(), _query: [], _stamp: 0 });
  const me = { s: 1, x: 3, y: 0, z: 4, vx: 0, vz: 0, vy: 0, g: 1, gl: 0, mv: [0, 0, 0, 0, 0, 0, 0, 0, 0], rd: 0, dv: null, vs: [7, 2] };
  P.reconcile(me);
  assert.deepEqual(P.state.passenger, { id: 7, seat: 2 });
  P.predict(2, KEY.FWD | KEY.JUMP, 0);
  assert.equal(P.state.x, 3);
  assert.equal(P.state.y, 0);
  P.reconcile({ ...me, s: 2, x: 5, vs: [7, 3] });
  assert.equal(P.smooth.x, 0, 'Platzwechsel springt sofort');
  P.reconcile({ ...me, s: 3, x: 6, vs: 0 });
  assert.equal(P.state.passenger, null);
});

// Synthetische Welt ohne Hindernisse mit einem Höhenprofil entlang −z (Fahrtrichtung bei h = 0)
function profileWorld(f) {
  return { heightAt: (x, z) => f(-z), half: 2000, grid: new Map(), _query: [], _stamp: 0 };
}

test('Sprungphysik: über eine Kuppe hebt das Fahrzeug bei Tempo ab, langsam bleibt es am Boden', () => {
  // 40 m Rampe mit 25 % Steigung, danach geht es mit 25 % wieder bergab
  const world = profileWorld((d) => (d < 60 ? Math.max(0, d - 20) * 0.25 : Math.max(0, 10 - (d - 60) * 0.25)));
  const run = (type, speed) => {
    const v = createVehicle(1, type, 0, 0, 0, 0);
    v.speed = speed;
    let air = 0;
    let top = 0;
    let crash = 0;
    for (let i = 0; i < 30 * 8; i++) {
      stepVehicle(world, v, speed > 15 ? KEY.FWD : 0, TICK_DT);
      if (!v.onGround) {
        air++;
        top = Math.max(top, v.y - world.heightAt(v.x, v.z));
      }
      crash = Math.max(crash, v.crash);
      if (v.speed < 0.5) break;
    }
    return { air: air / 30, top, crash };
  };
  for (const type of ['car', 'moto', 'sport']) {
    const fast = run(type, VEHICLES[type].maxSpeed);
    assert.ok(fast.air > 0.4, `${type}: fliegt ${fast.air.toFixed(2)} s`);
    assert.ok(fast.top > 0.6, `${type}: ${fast.top.toFixed(2)} m über dem Boden`);
    const slow = run(type, 6);
    assert.ok(slow.air < 0.05, `${type}: langsam am Boden (${slow.air.toFixed(2)} s in der Luft)`);
  }
});

test('Sprungphysik: ebene Fahrt, Rampe hoch und Senke bleiben am Boden; harte Landung macht Schaden', () => {
  // Wellen mit großem Radius: bei Vollgas nie in der Luft
  const gentle = profileWorld((d) => Math.sin(d / 40) * 2);
  const v = createVehicle(1, 'car', 0, 0, 0, 0);
  v.y = gentle.heightAt(0, 0);
  let air = 0;
  for (let i = 0; i < 30 * 10; i++) {
    stepVehicle(gentle, v, KEY.FWD, TICK_DT);
    if (!v.onGround) air++;
  }
  assert.equal(air, 0, 'sanfte Wellen: immer am Boden');
  // Kante: 6 m tiefer Absatz auf ebenen Boden → Landung mit Aufprall
  const cliff = profileWorld((d) => (d < 30 ? 6 : 0));
  const c = createVehicle(2, 'moto', 0, 6, 0, 0);
  c.speed = 20;
  let crash = 0;
  let landed = false;
  for (let i = 0; i < 30 * 4; i++) {
    stepVehicle(cliff, c, KEY.FWD, TICK_DT);
    crash = Math.max(crash, c.crash);
    if (c.y < 0.01 && c.onGround) landed = true;
  }
  assert.ok(landed, 'gelandet');
  assert.ok(crash > 0, `harte Landung meldet Aufprall (${crash.toFixed(1)})`);
  // In der Luft keine Lenkung
  const j = createVehicle(3, 'car', 0, 6, 0, 0);
  j.speed = 20;
  for (let i = 0; i < 90 && j.onGround; i++) stepVehicle(cliff, j, KEY.FWD, TICK_DT);
  assert.equal(j.onGround, false);
  const h0 = j.h;
  stepVehicle(cliff, j, KEY.FWD | KEY.LEFT, TICK_DT);
  assert.equal(j.h, h0, 'in der Luft lenkt nichts');
});

test('Panzerfaust aus dem Auto: die Rakete fliegt aus dem eigenen Auto heraus und beschädigt es nicht', () => {
  const { room, human, script, mates } = teamRoom();
  const v = freeCar(room);
  const mate = mates[0];
  beside(room, mate, v);
  botTap(room, script, mate, KEY.VEHICLE);
  beside(room, human, v, 1, 1);
  tap(room, KEY.VEHICLE);
  assert.equal(human.seat, 1);
  human.slots[1] = { w: 'rocket', r: 3, ammo: 2 };
  human.active = 1;
  room.fx = [];
  const seen = [];
  const yaw = v.h - Math.PI / 2; // nach rechts aus dem Fenster
  send(room, KEY.FIRE, 1, yaw, 0.05);
  for (let i = 0; i < 30 * 4; i++) {
    seen.push(...room.fx);
    send(room, 0, 1, yaw);
  }
  const launch = seen.find((f) => f.k === 'rl');
  assert.ok(launch || human.slots[1].ammo === 1, 'Rakete abgefeuert');
  assert.equal(human.slots[1].ammo, 1);
  const boom = seen.find((f) => f.k === 'rx');
  if (boom) assert.ok(Math.hypot(boom.x - v.x, boom.z - v.z) > 4, `Explosion weit genug weg (${Math.hypot(boom.x - v.x, boom.z - v.z).toFixed(1)} m)`);
  assert.equal(v.hp, v.maxHp, 'eigenes Auto heil');
  assert.equal(human.hp, human.maxHp, 'Schütze unverletzt');
});

test('Sportwagen: 2 Plätze; Tempo Motorrad < Jeep < Sportwagen; Haltbarkeit Jeep > Sportwagen > Motorrad', () => {
  const { car, moto, sport } = VEHICLES;
  assert.equal(seatCount('sport'), 2);
  assert.ok(moto.maxSpeed < car.maxSpeed && car.maxSpeed < sport.maxSpeed, 'Höchsttempo');
  assert.ok(car.hp > sport.hp && sport.hp > moto.hp, 'Lebenspunkte der Fahrzeuge');
  // Insassen: Motorrad voller Schaden, Sportwagen weniger, Jeep am wenigsten
  assert.ok(moto.occupant === 1 && sport.occupant < 1 && car.occupant < sport.occupant, 'Schutz der Insassen');
  // Tokio stellt Sportwagen auf, Bergtal nur Motorräder
  const { room } = teamRoom();
  const kinds = new Set(room.vehicleList.map((v) => v.type));
  assert.ok(kinds.has('sport') && kinds.has('car') && kinds.has('moto'), [...kinds].join(','));
});

test('Sportwagen: Beifahrer schießt aus dem Fenster; Schaden an Insassen je Fahrzeug gedämpft', () => {
  const { room, human, mates, enemies, script } = teamRoom();
  const v = room.vehicleList.find((o) => o.type === 'sport' && !pointInsideCollider(room.world, o.x, o.z, 4))
    || room.vehicleList.find((o) => o.type === 'sport');
  beside(room, human, v);
  tap(room, KEY.VEHICLE);
  assert.equal(human.vehicle, v, 'Fahrerin sitzt im Sportwagen');
  const mate = mates[0];
  beside(room, mate, v, 1, 1);
  botTap(room, script, mate, KEY.VEHICLE);
  assert.equal(mate.vehicle, v, 'Beifahrer steigt ein');
  assert.equal(mate.seat, 1);
  // Voll: ein drittes Teammitglied passt nicht mehr hinein
  beside(room, mates[1], v, 1, 1);
  botTap(room, script, mates[1], KEY.VEHICLE);
  assert.equal(mates[1].vehicle, null, 'nur 2 Plätze');
  assert.ok(room.shielded(mate), 'sitzend durch die Karosserie geschützt');
  mate.leanUntil = room.time + LEAN_OUT_SECONDS;
  assert.ok(room.leaningOut(mate) && !room.shielded(mate), 'aus dem Fenster gelehnt treffbar');
  const spot = leanOutSpot(v, 1);
  assert.ok(spot.y1 - v.y < 1.6, 'Trefferzone passt zum flachen Wagen');
  // Gleicher Treffer: Motorrad 100 %, Sportwagen 75 %, Jeep 50 %
  const enemy = enemies[0];
  const hit = (type) => {
    mate.vehicle = { type };
    mate.hp = mate.maxHp = 100;
    mate.armor = 0;
    room.applyDamage(mate, 40, enemy, 'rifle', false);
    return 100 - mate.hp;
  };
  const lost = { moto: hit('moto'), sport: hit('sport'), car: hit('car') };
  mate.vehicle = v;
  assert.deepEqual(lost, { moto: 40, sport: 30, car: 20 });
});
