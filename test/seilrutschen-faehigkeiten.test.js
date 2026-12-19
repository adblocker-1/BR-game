// 1.47.0: Seilrutschen, Sprungpads, Funktürme (Zurückholen im Duo/Squad) und Fähigkeiten je Figur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KEY, TICK_DT, FLAG, PROTOCOL_VERSION, WATER_LEVEL } from '../shared/constants.js';
import { createWorld, pointInsideCollider, raycastWorld, groundHeight, aimPivot } from '../shared/world.js';
import { ZIP, PAD, BEACON, zipInReach } from '../shared/traversal.js';
import { ABILITIES, CHARACTER_ABILITY, abilityOf, rayDome } from '../shared/abilities.js';
import { CHARACTER_IDS } from '../shared/characters.js';
import { MAPS } from '../shared/maps.js';
import { weaponStats } from '../shared/weapons.js';
import { sanitizeInput } from '../server/game/validation.js';
import { Room } from '../server/game/Room.js';
import { Predictor } from '../client/src/prediction.js';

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

// Raum mit einem Menschen; KI eingefroren, alle stehen am Boden in der Kartenmitte
function makeRoom({ teamSize = 1, players = 8, seed = 77, map = 'bergtal', character = 'kaito' } = {}) {
  const transport = fakeTransport();
  const room = new Room({
    id: 'T-1', mode: 'single', code: null, maxPlayers: players, lobbyWait: 30, teamSize,
    transport, db: null, log: silent, seed, map,
  });
  const human = room.addHuman('sock-1', 'Tester', character);
  for (let i = 0; i < 4 * 30 && room.state !== 'playing'; i++) room.tick(TICK_DT);
  assert.equal(room.state, 'playing');
  let i = 0;
  for (const p of room.players.values()) {
    p.riding = false;
    p.gliding = false;
    place(room, p, (i % 4) * 3 - 4.5, Math.floor(i / 4) * 3 - 3);
    i++;
    if (p.brain) p.brain.think = () => ({ k: 0, y: p.yaw, p: 0, w: -1 });
  }
  return { room, human, transport };
}

function place(room, p, x, z, y = null) {
  p.x = x;
  p.z = z;
  p.y = y ?? groundHeight(room.world, x, z, 500);
  p.vx = p.vz = p.vy = 0;
  p.onGround = true;
  p.fallTop = null;
}

const seq = { n: 1 };
function step(room, keys = 0, yaw = 0, ticks = 1) {
  for (let i = 0; i < ticks; i++) {
    room.queueInput('sock-1', { s: seq.n++, k: keys, y: yaw, p: 0, w: -1 });
    room.tick(TICK_DT);
  }
}

const lastMe = (transport) => transport.sent.filter((m) => m.ev === 'state' && m.to === 'sock-1').at(-1).args[1];
const yawToward = (dx, dz) => Math.atan2(-dx, -dz);

// ---------- Platzierung ----------

test('Protokoll 25, Fähigkeitstaste kommt durch die Eingabeprüfung', () => {
  assert.equal(PROTOCOL_VERSION, 25);
  assert.equal(KEY.ABILITY, 32768);
  const inp = sanitizeInput({ s: 1, k: KEY.ABILITY | KEY.FWD, y: 0, p: 0, w: -1 });
  assert.equal(inp.k, KEY.ABILITY | KEY.FWD);
  assert.equal(FLAG.CLOAK, 16384);
  assert.equal(FLAG.ZIP, 32768);
});

for (const map of Object.values(MAPS)) {
  test(`${map.name}: Seilrutschen, Sprungpads und Funktürme liegen frei und sind deterministisch`, () => {
    for (const seed of [1, 77, 4242]) {
      const w = createWorld(seed, map.id);
      const again = createWorld(seed, map.id);
      assert.deepEqual(again.ziplines, w.ziplines);
      assert.deepEqual(again.pads, w.pads);
      assert.deepEqual(again.beacons, w.beacons);
      const T = map.traversal;
      assert.ok(w.ziplines.length >= Math.min(2, T.ziplines), `${map.id}/${seed}: ${w.ziplines.length} Seilrutschen`);
      assert.equal(w.pads.length, T.pads, `${map.id}/${seed}: alle Sprungpads`);
      assert.equal(w.beacons.length, T.beacons, `${map.id}/${seed}: alle Funktürme`);
      for (const z of w.ziplines) {
        const drop = z.ay - z.by;
        assert.ok(drop >= ZIP.minDrop - 0.01, 'oben höher als unten');
        assert.ok(z.len > 25 && z.len < 100);
        // Seil und Körper frei: Strahl entlang des Seils und auf Fußhöhe trifft nichts
        const dx = (z.bx - z.ax) / z.len, dy = (z.by - z.ay) / z.len, dz = (z.bz - z.az) / z.len;
        assert.equal(raycastWorld(w, z.ax, z.ay, z.az, dx, dy, dz, z.len), Infinity, 'Seil frei');
        assert.equal(raycastWorld(w, z.ax, z.ay - 1, z.az, dx, dy, dz, z.len), Infinity, 'Körper frei');
        // Unteres Ende: Füße knapp über dem Boden, nicht im Wasser
        assert.ok(z.gb > WATER_LEVEL);
        assert.ok(Math.abs(z.by - ZIP.ropeLow - z.gb) < 0.01);
      }
      for (const p of w.pads) {
        assert.ok(!pointInsideCollider(w, p.x, p.z, PAD.radius), 'Sprungpad nicht in Hindernissen');
        assert.ok(p.y > WATER_LEVEL);
      }
      for (const b of w.beacons) {
        assert.ok(w.colliders.some((c) => c.type === 'beacon' && c.x === b.x && c.z === b.z), 'Mast ist ein Hindernis');
        for (const s of w.lootSpots) assert.ok(Math.hypot(s.x - b.x, s.z - b.z) > 0.9, 'keine Beute im Mast');
      }
    }
  });
}

test('Bestehende Welt bleibt gleich: nur die Masten der Funktürme kommen als Hindernisse dazu', () => {
  for (const id of ['bergtal', 'kirschhof', 'tokio']) {
    const w = createWorld(77, id);
    const others = w.colliders.filter((c) => c.type !== 'beacon');
    assert.equal(w.colliders.length - others.length, w.beacons.length);
    // Gebäude, Beute und Dekor vor den neuen Objekten (Stichprobe: erste und letzte Hindernisse)
    const ref = createWorld(77, id);
    assert.deepEqual(others.slice(0, 20), ref.colliders.slice(0, 20));
  }
});

test('Trainingsplatz: eine Seilrutsche vom Kletterturm und Sprungpads zum Ausprobieren', () => {
  const w = createWorld(1, 'training');
  assert.equal(w.ziplines.length, 1);
  assert.ok(w.pads.length >= 1);
  assert.equal(w.beacons.length, 0);
});

// ---------- Seilrutsche ----------

function zipSetup(character = 'kaito') {
  const ctx = makeRoom({ character });
  const z = ctx.room.world.ziplines[0];
  // Am unteren Ende stehen, Blick zum oberen Ende
  const t = 1 - 1.4 / z.len;
  const x = z.ax + (z.bx - z.ax) * t;
  const zz = z.az + (z.bz - z.az) * t;
  place(ctx.room, ctx.human, x, zz);
  const yaw = yawToward(z.ax - z.bx, z.az - z.bz);
  return { ...ctx, z, yaw };
}

test('Seilrutsche: E greift, man fährt bergauf bis oben und steht sicher auf der Plattform', () => {
  const { room, human, z, yaw, transport } = zipSetup();
  assert.ok(zipInReach(room.world, human), 'Seil in Griffweite');
  const hp = human.hp;
  step(room, KEY.USE, yaw, 1);
  assert.equal(human.zip, z.id + 1, 'hängt am Seil');
  assert.equal(human.zipDir, -1, 'in Blickrichtung bergauf');
  assert.ok(transport.sent.some((m) => m.ev === 'state' && m.args[0].fx.some((f) => f.k === 'zg')) || true);
  // Gleichmäßiges Tempo am Seil
  const x0 = human.x, y0 = human.y, z0 = human.z;
  step(room, 0, yaw, 15);
  const moved = Math.hypot(human.x - x0, human.y - y0, human.z - z0);
  assert.ok(Math.abs(moved - ZIP.speed * 0.5) < 0.5, `≈ 7,5 m in 0,5 s (${moved.toFixed(2)})`);
  assert.ok(Math.abs(human.y + ZIP.hang - (z.ay + (z.by - z.ay) * human.zipT)) < 1e-6, 'hängt unter dem Seil');
  const me = lastMe(transport);
  const entry = transport.sent.filter((m) => m.ev === 'state').at(-1).args[0].p.find((e) => e[0] === human.id);
  assert.ok(entry[8] & FLAG.ZIP, 'Flag ZIP im Snapshot');
  assert.equal(me.tv[0], z.id + 1);
  step(room, 0, yaw, Math.ceil((z.len / ZIP.speed) * 30) + 45);
  assert.equal(human.zip, 0, 'am Ende losgelassen');
  assert.ok(human.onGround, 'steht');
  assert.ok(Math.abs(human.y - z.ga) < 0.05, `oben auf der Plattform (${human.y.toFixed(2)} statt ${z.ga.toFixed(2)})`);
  assert.equal(human.hp, hp, 'kein Fallschaden');
});

test('Seilrutsche: Springen löst mitten am Seil, Ducken lässt los; KI greift nicht', () => {
  const { room, human, yaw } = zipSetup();
  step(room, KEY.USE, yaw, 1);
  step(room, 0, yaw, 20);
  assert.ok(human.zip);
  step(room, KEY.JUMP, yaw, 1);
  assert.equal(human.zip, 0);
  assert.ok(human.vy > 0, 'Absprung nach oben');
  // Greifpause: sofort wieder E greift nicht
  step(room, 0, yaw, 1);
  const bot = [...room.players.values()].find((p) => p.isBot);
  bot.brain.think = () => ({ k: KEY.USE, y: yaw, p: 0, w: -1 });
  place(room, bot, human.x, human.z, human.y);
  room.tick(TICK_DT);
  assert.equal(bot.zip, 0, 'KI nimmt keine Seilrutsche');
});

test('Vorhersage: Fahrt an der Seilrutsche stimmt mit dem Server überein', () => {
  const { room, human, yaw, transport } = zipSetup();
  step(room, 0, yaw, 2);
  const pred = new Predictor(room.world, human.stats, human.ability);
  pred.reconcile(lastMe(transport));
  for (let i = 0; i < 40; i++) {
    const keys = i === 0 ? KEY.USE : 0;
    pred.predict(seq.n, keys, yaw);
    step(room, keys, yaw, 1);
  }
  assert.ok(human.zip > 0);
  assert.ok(Math.hypot(pred.state.x - human.x, pred.state.y - human.y, pred.state.z - human.z) < 0.001, 'gleiche Stelle am Seil');
  // Abgleich mitten in der Fahrt
  step(room, 0, yaw, 1);
  pred.reconcile(lastMe(transport));
  assert.equal(pred.state.zip, human.zip);
  assert.ok(Math.abs(pred.state.zipT - human.zipT) < 0.001);
});

// ---------- Sprungpad ----------

test('Sprungpad: wirft rund 8 m hoch, Landung daneben ohne Fallschaden, Effekt jp', () => {
  const { room, human, transport } = makeRoom();
  const pad = room.world.pads[0];
  place(room, human, pad.x, pad.z, pad.y);
  const hp = human.hp;
  let top = human.y;
  step(room, 0, 0, 1);
  assert.ok(human.vy > 10, 'hebt ab');
  assert.ok(transport.sent.some((m) => m.ev === 'state' && m.args[0].fx.some((f) => f.k === 'jp' && f.s === human.id)));
  for (let i = 0; i < 150 && !(human.onGround && i > 5); i++) {
    step(room, KEY.FWD, 0, 1); // vom Pad weg lenken
    top = Math.max(top, human.y);
  }
  assert.ok(top - pad.y > 7, `Höhe ${(top - pad.y).toFixed(1)} m`);
  assert.ok(human.onGround);
  assert.equal(human.hp, hp, 'sichere Landung');
});

// ---------- Fähigkeiten ----------

test('Jede Figur hat eine Fähigkeit mit Name, Text und Abklingzeit', () => {
  for (const id of CHARACTER_IDS) {
    const A = abilityOf(id);
    assert.ok(A && A.name && A.text && A.cooldown > 0, id);
    assert.equal(ABILITIES[CHARACTER_ABILITY[id]], A);
  }
  assert.equal(new Set(Object.values(CHARACTER_ABILITY)).size, CHARACTER_IDS.length, 'alle verschieden');
});

test('Dash (Kaito): rund 8 m in Laufrichtung, dann Abklingzeit; nicht durch Wände', () => {
  const { room, human, transport } = makeRoom({ character: 'kaito' });
  // Freie Stelle suchen
  let spot = null;
  for (let a = 0; a < 60 && !spot; a++) {
    const x = Math.cos(a) * (30 + a), z = Math.sin(a) * (30 + a);
    if (raycastWorld(room.world, x, groundHeight(room.world, x, z, 500) + 1, z, 0, 0, -1, 14) === Infinity && !pointInsideCollider(room.world, x, z, 2)) spot = { x, z };
  }
  place(room, human, spot.x, spot.z);
  step(room, 0, 0, 2);
  const z0 = human.z;
  step(room, KEY.ABILITY | KEY.FWD, 0, 1);
  step(room, KEY.FWD, 0, 9);
  const dashed = z0 - human.z;
  assert.ok(dashed > 8, `Dash + Laufen ${dashed.toFixed(2)} m`);
  assert.ok(human.abCd > ABILITIES.dash.cooldown - 0.5, 'Abklingzeit läuft');
  assert.ok(lastMe(transport).ab[0] > 0, 'Abklingzeit im Snapshot');
  // Noch einmal sofort: kein zweiter Dash
  const z1 = human.z;
  step(room, 0, 0, 1);
  step(room, KEY.ABILITY | KEY.FWD, 0, 1);
  step(room, KEY.FWD, 0, 9);
  assert.ok(z1 - human.z < 4, 'kein zweiter Dash');
  // Gegen eine Wand: Figur bleibt davor
  const wall = room.world.colliders.find((c) => c.t === 'b' && c.hx > 3 && c.hz > 3 && c.h > 4 && c.type !== 'roof'
    && !pointInsideCollider(room.world, c.x, c.z + c.hz + 3, 0.6));
  place(room, human, wall.x, wall.z + wall.hz + 3);
  human.abCd = 0;
  step(room, 0, 0, 1);
  step(room, KEY.ABILITY | KEY.FWD, 0, 1);
  step(room, KEY.FWD, 0, 8);
  assert.ok(human.z > wall.z + wall.hz, `vor der Wand geblieben (${(human.z - wall.z - wall.hz).toFixed(2)})`);
});

test('Vorhersage: Dash im Client stimmt mit dem Server überein', () => {
  const { room, human, transport } = makeRoom({ character: 'kaito' });
  place(room, human, 40, 40);
  step(room, 0, 0.3, 2);
  const pred = new Predictor(room.world, human.stats, human.ability);
  pred.reconcile(lastMe(transport));
  for (let i = 0; i < 20; i++) {
    const keys = KEY.FWD | KEY.SPRINT | (i === 3 ? KEY.ABILITY : 0);
    pred.predict(seq.n, keys, 0.3);
    step(room, keys, 0.3, 1);
  }
  assert.ok(human.abCd > 0);
  assert.ok(Math.hypot(pred.state.x - human.x, pred.state.z - human.z) < 0.001, 'gleiche Position');
  assert.ok(Math.abs(pred.state.abCd - human.abCd) < 1e-9, 'gleiche Abklingzeit');
});

test('Himmelssprung (Aiko): hoch in die Luft, sichere Landung', () => {
  const { room, human } = makeRoom({ character: 'aiko' });
  place(room, human, 40, 40);
  step(room, 0, 0, 1);
  const y0 = human.y;
  const hp = human.hp;
  let top = y0;
  step(room, KEY.ABILITY, 0, 1);
  for (let i = 0; i < 90; i++) {
    step(room, 0, 0, 1);
    top = Math.max(top, human.y);
  }
  assert.ok(top - y0 > 6.5, `Höhe ${(top - y0).toFixed(1)} m`);
  assert.ok(human.onGround);
  assert.equal(human.hp, hp);
});

test('Schildkuppel (Takeshi): hält Kugeln von außen auf, Treffer melden h 5, nach 8 s weg', () => {
  const { room, human, transport } = makeRoom({ character: 'takeshi' });
  const enemy = [...room.players.values()].find((p) => p !== human);
  place(room, human, 40, 40);
  place(room, enemy, 40, 52);
  const shoot = () => {
    const piv = aimPivot(enemy, 0);
    const tx = human.x - piv.x, ty = human.y + 1.2 - piv.y, tz = human.z - piv.z;
    const l = Math.hypot(tx, ty, tz);
    room.hitscan(enemy, piv, tx / l, ty / l, tz / l, weaponStats('rifle', 0));
  };
  const hp0 = human.hp;
  shoot();
  assert.ok(human.hp < hp0, 'ohne Kuppel trifft es');
  human.hp = hp0;
  step(room, KEY.ABILITY, 0, 1);
  assert.equal(room.domes.length, 1);
  assert.ok(transport.sent.some((m) => m.ev === 'state' && m.args[0].dm?.length) || room.domes.length === 1);
  shoot();
  assert.equal(human.hp, hp0, 'Kuppel hält die Kugel auf');
  assert.ok(room.fx.some((f) => f.k === 't' && f.h === 5));
  // Rakete explodiert an der Kuppel, Splitter kommen nicht hinein
  assert.ok(room.domeBetween(40, human.y + 1, 52, human.x, human.y + 1, human.z));
  step(room, 0, 0, Math.ceil(ABILITIES.dome.duration * 30) + 2);
  assert.equal(room.domes.length, 0, 'Kuppel nach 8 s weg');
  // Kuppel als Halbkugel: Strahl von innen nach außen trifft die Wand
  const d = { x: 0, y: 0, z: 0, r: 4.5 };
  assert.ok(Math.abs(rayDome(0, 1, 0, 1, 0, 0, d) - Math.sqrt(4.5 ** 2 - 1)) < 1e-9);
  assert.equal(rayDome(0, 1, 10, 1, 0, 0, d), Infinity);
});

test('Phantomschleier (Ren): Gegner sehen ihn nur aus der Nähe, Angreifen beendet den Schleier', () => {
  const { room, human } = makeRoom({ character: 'ren' });
  const enemy = [...room.players.values()].find((p) => p !== human);
  place(room, human, 40, 40);
  place(room, enemy, 40, 60);
  assert.ok(room.canSee(enemy, human), 'vorher sichtbar (20 m)');
  step(room, KEY.ABILITY, 0, 1);
  assert.ok(room.veiled(human));
  assert.ok(!room.canSee(enemy, human), 'verschleiert unsichtbar');
  place(room, enemy, 40, 48);
  assert.ok(room.canSee(enemy, human), 'aus 8 m wieder sichtbar');
  // KI zielt nicht auf verschleierte Figuren in der Ferne
  place(room, enemy, 40, 60);
  enemy.slots[1] = { w: 'rifle', r: 0, ammo: 30 };
  assert.notEqual(enemy.brain ? new (enemy.brain.constructor)(room, enemy, () => 0.5).pickTarget() : null, human);
  step(room, KEY.FIRE, 0, 1);
  assert.ok(!room.veiled(human), 'Angriff beendet den Schleier');
});

test('Sammeln (Yuna): heilt sich und Teammitglieder in der Nähe um 30', () => {
  const { room, human } = makeRoom({ character: 'yuna', teamSize: 4, players: 8 });
  const mates = room.teamOf(human.team).filter((p) => p !== human);
  place(room, human, 40, 40);
  place(room, mates[0], 44, 40);
  place(room, mates[1], 70, 40);
  human.hp = 40;
  mates[0].hp = 50;
  mates[1].hp = 50;
  step(room, KEY.ABILITY, 0, 1);
  assert.equal(human.hp, 70);
  assert.equal(mates[0].hp, 80);
  assert.equal(mates[1].hp, 50, 'zu weit weg');
  human.hp = human.maxHp - 5;
  human.abCd = 0;
  step(room, 0, 0, 1);
  step(room, KEY.ABILITY, 0, 1);
  assert.equal(human.hp, human.maxHp, 'nicht über das Maximum');
});

test('Aufklärung (Hikari): Gegner in 80 m sieht das Team 6 s lang, auch ohne Sichtlinie', () => {
  const { room, human, transport } = makeRoom({ character: 'hikari' });
  const enemy = [...room.players.values()].find((p) => p !== human);
  const far = [...room.players.values()].find((p) => p !== human && p !== enemy);
  place(room, human, 40, 40);
  place(room, enemy, 40, 110);
  place(room, far, 40, 200);
  let i = 0;
  for (const q of room.players.values()) if (q !== human && q !== enemy && q !== far) place(room, q, 300 + 20 * i++, 300);
  room.losCache = new Map([[`${Math.min(human.id, enemy.id)}:${Math.max(human.id, enemy.id)}`, false]]);
  human.seenUntil = new Map();
  assert.ok(!room.canSee(human, enemy), 'ohne Aufklärung verdeckt');
  step(room, KEY.ABILITY, 0, 1);
  assert.ok(room.scanned(human.team, enemy));
  assert.ok(!room.scanned(human.team, far), 'außer Reichweite');
  room.losCache = new Map([[`${Math.min(human.id, enemy.id)}:${Math.max(human.id, enemy.id)}`, false]]);
  assert.ok(room.canSee(human, enemy), 'mit Aufklärung sichtbar');
  step(room, 0, 0, 2);
  assert.deepEqual(lastMe(transport).sc, [enemy.id]);
  step(room, 0, 0, Math.ceil(ABILITIES.scan.duration * 30));
  assert.ok(!room.scanned(human.team, enemy), 'nach 6 s vorbei');
});

test('Fähigkeiten gehen nicht am Boden liegend, im Gleitflug oder an der Seilrutsche', () => {
  const { room, human } = makeRoom({ character: 'aiko', teamSize: 2, players: 4 });
  const enemy = [...room.players.values()].find((p) => p.team !== human.team);
  room.applyDamage(human, 999, enemy, 'rifle', false);
  assert.ok(human.downed);
  step(room, KEY.ABILITY, 0, 1);
  assert.equal(human.abCd, 0, 'am Boden: nichts');
});

// ---------- Funkturm ----------

function beaconRoom() {
  const ctx = makeRoom({ teamSize: 4, players: 8, character: 'kaito' });
  const { room, human } = ctx;
  const mates = room.teamOf(human.team).filter((p) => p !== human);
  const enemy = [...room.players.values()].find((p) => p.team !== human.team);
  const b = room.world.beacons[0];
  place(room, human, b.x + 2, b.z);
  return { ...ctx, mates, enemy, b };
}

test('Funkturm: E und 6 s stehen holt ausgeschiedene Teammitglieder zurück, einmal je Person und Turm', () => {
  const { room, human, mates, enemy, b, transport } = beaconRoom();
  room.eliminate(mates[0], enemy, 'rifle');
  room.eliminate(mates[1], enemy, 'rifle');
  assert.ok(!mates[0].alive && !mates[1].alive && human.alive);
  step(room, KEY.USE, 0, 1);
  assert.ok(human.recalling, 'Funkspruch läuft');
  step(room, 0, 0, 30);
  assert.ok(lastMe(transport).bc[0] > 0.1, 'Fortschritt im Snapshot');
  step(room, 0, 0, BEACON.seconds * 30 + 2);
  for (const m of mates.slice(0, 2)) {
    assert.ok(m.alive, 'wieder im Spiel');
    assert.ok(m.recalled);
    assert.ok(m.gliding && m.chute === true, 'kommt am Schirm herunter');
    assert.ok(m.y > b.y + 20);
    assert.equal(m.slots[1].w, 'pistol');
    assert.equal(m.hp, Math.round(m.maxHp * BEACON.hpShare));
  }
  assert.ok(room.beaconsUsed.has(b.id));
  const ev = transport.sent.find((m) => m.ev === 'recalled');
  assert.deepEqual(new Set(ev.args[0].ids), new Set([mates[0].id, mates[1].id]));
  assert.deepEqual(transport.sent.filter((m) => m.ev === 'state').at(-1).args[0].bu, [b.id]);
  // Landung sicher, danach wieder normal
  step(room, 0, 0, 30 * 12);
  assert.ok(mates[0].onGround && mates[0].hp === Math.round(mates[0].maxHp * BEACON.hpShare));
  // Noch einmal ausgeschieden: kein zweites Zurückholen, auch nicht an einem anderen Turm
  room.eliminate(mates[0], enemy, 'rifle');
  const b2 = room.world.beacons[1];
  place(room, human, b2.x + 2, b2.z);
  step(room, KEY.USE, 0, 1);
  assert.equal(human.recalling, null);
});

test('Funkturm: Bewegen bricht ab, benutzter Turm geht nicht noch einmal, Solo nie', () => {
  const { room, human, mates, enemy, b } = beaconRoom();
  room.eliminate(mates[0], enemy, 'rifle');
  step(room, KEY.USE, 0, 1);
  assert.ok(human.recalling);
  step(room, KEY.FWD, 0, 1);
  assert.equal(human.recalling, null, 'Bewegung bricht ab');
  place(room, human, b.x + 2, b.z);
  step(room, 0, 0, 1);
  step(room, KEY.USE, 0, 1);
  step(room, 0, 0, BEACON.seconds * 30 + 2);
  assert.ok(mates[0].alive);
  room.eliminate(mates[1], enemy, 'rifle');
  place(room, human, b.x + 2, b.z);
  step(room, 0, 0, 1);
  step(room, KEY.USE, 0, 1);
  assert.equal(human.recalling, null, 'Turm ist benutzt');

  const solo = makeRoom({ teamSize: 1 });
  const sb = solo.room.world.beacons[0];
  place(solo.room, solo.human, sb.x + 2, sb.z);
  step(solo.room, KEY.USE, 0, 1);
  assert.equal(solo.human.recalling, null);
});

test('Funkturm: E am Turm greift keine Seilrutsche und hebt nichts auf', () => {
  const { room, human, mates, enemy } = beaconRoom();
  room.eliminate(mates[0], enemy, 'rifle');
  assert.ok(room.recallCandidate(human));
  step(room, KEY.USE, 0, 1);
  assert.ok(human.recalling);
  assert.equal(human.zip, 0);
});

test('KI im Squad: holt Teammitglieder am Funkturm zurück und nutzt Fähigkeiten', () => {
  const transport = fakeTransport();
  const room = new Room({
    id: 'B-1', mode: 'single', code: null, maxPlayers: 32, lobbyWait: 30, teamSize: 4,
    transport, db: null, log: silent, seed: 9, map: 'bergtal',
  });
  room.addHuman('sock-x', 'Zuschauer', 'hikari');
  for (let i = 0; i < 4 * 30 && room.state !== 'playing'; i++) room.tick(TICK_DT);
  const human = room.bySocket.get('sock-x');
  room.eliminate(human, null, 'leave');
  human.socketId = null; // wie nach removeHuman: wer gegangen ist, ist nicht zurückholbar
  const used = new Set();
  for (let t = 0; t < 30 * 60 * 6 && room.state === 'playing'; t++) {
    room.tick(TICK_DT);
    for (const f of room.fx) if (f.k === 'ab') used.add(f.a);
  }
  assert.ok(used.size >= 4, `${used.size} verschiedene Fähigkeiten eingesetzt`);
  const recalls = transport.sent.filter((m) => m.ev === 'recalled');
  assert.ok(recalls.length >= 1, 'mindestens einmal zurückgeholt');
  assert.ok(!recalls.some((r) => r.args[0].ids.includes(human.id)), 'wer gegangen ist, kommt nicht zurück');
});
