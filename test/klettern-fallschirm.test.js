// Klettergrenze, Fallschirm im Spiel, Bots ohne Sturztod, Fahrzeuge ohne Schaden an niedrigen Hindernissen (1.28.0)
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KEY, TICK_DT, CLIMB_MAX_HEIGHT, CHUTE_MIN_HEIGHT, PLAYER_HEIGHT,
} from '../shared/constants.js';
import { createWorld, stepPlayer, buildGrid, aimPivot, hasLineOfSight, pointInsideCollider } from '../shared/world.js';
import { createVehicle, stepVehicle, crashDamage, SOFT_OBSTACLE_HEIGHT, LAND_SAFE_DROP } from '../shared/vehicles.js';
import { Room } from '../server/game/Room.js';
import { getMap } from '../shared/maps.js';

const silent = { info() {}, warn() {}, error() {} };
const transport = { toRoom() {}, toSocket() {}, leaveRoom() {} };

// Flache Testwelt (Boden 0) mit eigenen Kisten
function flatWorld(boxes) {
  const w = createWorld(1, 'bergtal');
  w.heightAt = () => 0;
  w.colliders = boxes.map(([x, z, hx, hz, h, y0 = 0]) => ({ t: 'b', x, z, hx, hz, h, y0 }));
  w.fires = [];
  buildGrid(w);
  return w;
}
const person = (x, y, z) => ({ x, y, z, vx: 0, vz: 0, vy: 0, onGround: y === 0, gliding: false });

// Vorwärts (yaw 0 = Richtung −z) gegen die Wand laufen
function runAt(w, p, ticks, keys = KEY.FWD | KEY.JUMP) {
  let top = p.y, climbed = false, spent = false, drop = 0;
  for (let i = 0; i < ticks; i++) {
    stepPlayer(w, p, keys, 0, TICK_DT);
    top = Math.max(top, p.y);
    climbed ||= !!p.climbing;
    spent ||= !!p.climbSpent;
    drop = Math.max(drop, p.fallDrop);
  }
  return { top, climbed, spent, drop };
}

test('Klettern: Wand bis 9 m geht ganz hoch, höhere Wand nur bis zur Grenze, dann rutscht man herunter', () => {
  // 8,5 m hohe Wand: oben ankommen
  const low = flatWorld([[0, -5, 6, 4, 8.5]]);
  const a = person(0, 0, 0);
  runAt(low, a, 30 * 3 + 12); // hoch und ein Stück aufs Dach
  assert.ok(a.onGround && Math.abs(a.y - 8.5) < 0.05, `oben auf 8,5 m (y=${a.y.toFixed(2)})`);

  // 20 m hohe Wand: höchstens bis zur Grenze, danach unten ohne Schaden
  const high = flatWorld([[0, -5, 6, 4, 20]]);
  const b = person(0, 0, 0);
  let top = 0, spent = false, drop = 0, i = 0;
  // vorwärts und Sprungtaste gedrückt halten: hoch bis zur Grenze, dann herunterrutschen, bis man wieder steht
  for (; i < 30 * 12 && !(spent && b.onGround); i++) {
    stepPlayer(high, b, KEY.FWD | KEY.JUMP, 0, TICK_DT);
    top = Math.max(top, b.y);
    spent ||= !!b.climbSpent;
    drop = Math.max(drop, b.fallDrop);
  }
  assert.ok(spent, 'Grenze erreicht');
  assert.ok(top <= CLIMB_MAX_HEIGHT + 0.1 && top > CLIMB_MAX_HEIGHT - 1, `höchster Punkt ${top.toFixed(2)} m`);
  assert.ok(b.onGround && b.y < 0.05, `wieder unten (y=${b.y.toFixed(2)})`);
  assert.equal(drop, 0, 'kein Fallschaden beim Herunterrutschen');
  assert.ok(i / 30 < 7, `nach ${(i / 30).toFixed(1)} s unten`);
  // unten angekommen darf man es erneut versuchen
  const again = runAt(high, b, 30);
  assert.ok(again.climbed, 'nach der Landung wieder kletterbar');
});

test('Klettern: Grenze zählt ab dem Boden, ein Sprung an die Wand bringt nicht höher', () => {
  const high = flatWorld([[0, -5, 6, 4, 20]]);
  const p = person(0, 0, -0.2);
  const r = runAt(high, p, 30 * 10);
  // noch einmal (nach dem Herunterrutschen wieder am Boden)
  const s = runAt(high, p, 30 * 10);
  assert.ok(Math.max(r.top, s.top) <= CLIMB_MAX_HEIGHT + 0.1, `höchstens ${Math.max(r.top, s.top).toFixed(2)} m`);
});

test('Klettern: losgelassen nach der Grenze fällt man, kann aber erst nach der Landung wieder greifen', () => {
  const high = flatWorld([[0, -5, 6, 4, 20]]);
  const p = person(0, 0, 0);
  for (let i = 0; i < 30 * 6 && !p.climbSpent; i++) stepPlayer(high, p, KEY.FWD | KEY.JUMP, 0, TICK_DT);
  assert.ok(p.climbSpent && p.climbing);
  stepPlayer(high, p, 0, 0, TICK_DT); // loslassen
  assert.ok(!p.climbing);
  for (let i = 0; i < 4; i++) stepPlayer(high, p, KEY.FWD | KEY.JUMP, 0, TICK_DT);
  assert.ok(!p.climbing || p.vy < 0, 'kein neues Hochklettern in der Luft');
  for (let i = 0; i < 30 * 4 && !p.onGround; i++) stepPlayer(high, p, KEY.FWD | KEY.JUMP, 0, TICK_DT);
  assert.ok(p.onGround || p.climbing);
  assert.ok(!p.climbSpent || p.climbing, 'Kraft nach der Landung zurück');
});

test('Fallschirm im Spiel: nach dem Doppelsprung öffnet die Sprungtaste den Schirm, Landung ohne Schaden', () => {
  // Plattform 20 m hoch, man läuft über die Kante
  const w = flatWorld([[0, 0, 3, 3, 20]]);
  const p = { ...person(0, 20, 2.5), onGround: true };
  for (let i = 0; i < 20; i++) stepPlayer(w, p, KEY.BACK, 0, TICK_DT); // nach +z von der Kante
  assert.ok(!p.onGround, 'in der Luft');
  const tap = () => {
    stepPlayer(w, p, KEY.JUMP, 0, TICK_DT);
    stepPlayer(w, p, 0, 0, TICK_DT);
  };
  tap();
  assert.equal(p.airJumps, 1, 'erster Druck ist der Doppelsprung');
  assert.ok(!p.gliding);
  tap();
  assert.ok(p.gliding && p.chute === true && p.jumpChute, 'zweiter Druck öffnet den Schirm');
  let drop = 0;
  for (let i = 0; i < 30 * 10 && !p.onGround; i++) {
    stepPlayer(w, p, 0, 0, TICK_DT);
    drop = Math.max(drop, p.fallDrop);
  }
  assert.ok(p.onGround && !p.gliding && !p.jumpChute, 'gelandet, Schirm weg');
  assert.equal(drop, 0, 'kein Fallschaden');
});

test('Fallschirm im Spiel: unter doppelter Figurenhöhe geht der Schirm nicht auf', () => {
  assert.equal(CHUTE_MIN_HEIGHT, 2 * PLAYER_HEIGHT);
  const w = flatWorld([]);
  const p = person(0, 0, 0);
  stepPlayer(w, p, KEY.JUMP, 0, TICK_DT); // Sprung vom Boden (ca. 1,3 m)
  let opened = false;
  for (let i = 0; i < 60 && !(p.onGround && i > 2); i++) {
    stepPlayer(w, p, i % 2 ? KEY.JUMP : 0, 0, TICK_DT); // Doppelsprung und weiter drücken
    opened ||= !!p.gliding;
  }
  assert.ok(!opened, 'zu niedrig für den Schirm');
  // knapp darüber: aus 5 m fallen lassen, Doppelsprung schon verbraucht
  const q = { ...person(0, 5, 0), onGround: false, airJumps: 1, jumpHeld: false };
  stepPlayer(w, q, KEY.JUMP, 0, TICK_DT);
  assert.ok(q.gliding && q.jumpChute, 'ab 3,6 m geht er auf');
});

// Raum starten, alle vom Drachen holen, KI weit weg parken
function startedRoom(map, seed = 5, maxPlayers = 4) {
  const room = new Room({ id: `K-${map}`, mode: 'single', maxPlayers, lobbyWait: 30, seed, map, transport, log: silent });
  const human = room.addHuman('sock-1', 'Probe', 'ren');
  for (let i = 0; i < 4 * 30 && room.state !== 'playing'; i++) room.tick(TICK_DT);
  assert.equal(room.state, 'playing');
  for (const p of room.players.values()) {
    Object.assign(p, { riding: false, gliding: false, onGround: true, vx: 0, vy: 0, vz: 0 });
    if (p !== human) {
      p.x = (p.id % 2 ? -1 : 1) * (room.world.half - 20);
      p.z = room.world.half - 20 - p.id;
      p.y = room.world.heightAt(p.x, p.z);
    }
  }
  return { room, human };
}

function aimAt(p, x, y, z) {
  for (let i = 0; i < 4; i++) {
    const piv = aimPivot(p, p.yaw);
    p.yaw = Math.atan2(-(x - piv.x), -(z - piv.z));
    p.pitch = Math.atan2(y - piv.y, Math.hypot(x - piv.x, z - piv.z));
  }
}

test('Server: mit dem Schirm im Spiel ist man treffbar, beim Absprung vom Drachen nicht', () => {
  const { room, human } = startedRoom('bergtal', 7);
  const shooter = [...room.players.values()].find((p) => p.isBot);
  // freie Stelle: Opfer 6 m in der Luft, Schütze 10 m daneben
  let spot = null;
  for (let r = 20; r < 200 && !spot; r += 5) {
    for (let a = 0; a < 16 && !spot; a++) {
      const x = Math.cos(a / 16 * Math.PI * 2) * r, z = Math.sin(a / 16 * Math.PI * 2) * r;
      const sx = x + 10;
      if (pointInsideCollider(room.world, x, z, 2) || pointInsideCollider(room.world, sx, z, 2)) continue;
      const y = room.world.heightAt(x, z) + 6;
      shooter.x = sx; shooter.z = z; shooter.y = room.world.heightAt(sx, z);
      aimAt(shooter, x, y + 0.9, z);
      const piv = aimPivot(shooter, shooter.yaw);
      if (hasLineOfSight(room.world, piv.x, piv.y, piv.z, x, y + 0.9, z)) spot = { x, y, z };
    }
  }
  assert.ok(spot, 'freies Schussfeld');
  Object.assign(human, { x: spot.x, y: spot.y, z: spot.z, onGround: false, gliding: true, chute: true, armor: 0 });
  shooter.slots[1] = { w: 'rifle', r: 0, ammo: 500 };
  shooter.active = 1;
  shooter.bloom = 0;
  human.jumpChute = false; // Absprung: geschützt
  let hp0 = human.hp;
  room.fire(shooter);
  assert.equal(human.hp, hp0, 'beim Absprung nicht treffbar');
  human.jumpChute = true; // Schirm im Spiel: treffbar
  shooter.cooldown = 0;
  room.fire(shooter);
  assert.ok(human.hp < hp0, `getroffen (${hp0} → ${human.hp})`);
});

test('KI: Bots fangen Stürze mit Doppelsprung und Schirm ab', () => {
  const { room } = startedRoom('bergtal', 8);
  const bot = [...room.players.values()].find((p) => p.isBot);
  // Die übrigen KI stehen still: hier geht es nur um den Sturz (sonst trifft je nach Zufall ein Schuss den Schirm)
  for (const q of room.players.values()) if (q.isBot && q !== bot) q.brain.think = () => ({ k: 0, y: q.yaw, p: 0, w: -1 });
  const g = room.world.heightAt(bot.x, bot.z);
  Object.assign(bot, { y: g + 25, onGround: false, vy: 0, fallTop: g + 25, airJumps: 0, jumpHeld: false });
  const hp0 = bot.hp;
  let chute = false;
  for (let i = 0; i < 30 * 8 && !bot.onGround; i++) {
    room.tick(TICK_DT);
    chute ||= !!bot.jumpChute;
  }
  assert.ok(chute, 'Schirm geöffnet');
  assert.ok(bot.onGround && bot.alive && bot.hp === hp0, `ohne Fallschaden gelandet (${hp0} → ${bot.hp})`);
});

test('KI: in Tokio stirbt kein Bot mehr an Fallschaden', () => {
  const map = getMap('tokio');
  const room = new Room({ id: 'kt', mode: 'single', maxPlayers: 40, lobbyWait: 0, seed: 2, map: 'tokio', transport, log: silent });
  room.addHuman('observer', 'Probe', 'ren');
  const causes = {};
  const markOut = room.markOut.bind(room);
  room.markOut = (v, k, c) => { causes[c] = (causes[c] || 0) + 1; markOut(v, k, c); };
  const limit = map.zone.phases.reduce((n, p) => n + p.wait + p.shrink, 0) + map.zone.move.time + 60;
  for (let i = 0; i < limit / TICK_DT && room.state !== 'ended'; i++) room.tick(TICK_DT);
  assert.equal(room.state, 'ended');
  assert.ok(!causes.fall, `Sturztode: ${causes.fall || 0} (${JSON.stringify(causes)})`);
});

// ---------- Fahrzeuge ----------

function drive(w, v, ticks, keys = KEY.FWD) {
  let harm = 0, crash = 0;
  for (let i = 0; i < ticks; i++) {
    stepVehicle(w, v, keys, TICK_DT);
    harm = Math.max(harm, v.harm);
    crash = Math.max(crash, v.crash);
  }
  return { harm, crash };
}

test('Fahrzeuge: Vollgas gegen niedrige Hindernisse (Schutt, Wrack, Mauer) macht keinen Schaden', () => {
  for (const h of [0.9, 1.5, SOFT_OBSTACLE_HEIGHT]) {
    for (const type of ['car', 'sport', 'moto']) {
      const w = flatWorld([[0, -60, 3, 1, h]]);
      const v = createVehicle(1, type, 0, 0, 0, 0);
      v.speed = 25;
      const r = drive(w, v, 30 * 4);
      assert.ok(r.crash > 7, `${type} prallt gegen ${h} m (hörbar, ${r.crash.toFixed(1)})`);
      assert.equal(crashDamage(type, r.harm), 0, `${type}: kein Schaden an ${h} m`);
      assert.ok(v.z > -60, 'fährt nicht hindurch');
    }
  }
});

test('Fahrzeuge: Hauswand bei hohem Tempo macht weiter Schaden', () => {
  const w = flatWorld([[0, -60, 6, 3, 6]]);
  const v = createVehicle(1, 'car', 0, 0, 0, 0);
  v.speed = 25;
  const r = drive(w, v, 30 * 4);
  assert.ok(crashDamage('car', r.harm) > 50, `Schaden ${crashDamage('car', r.harm)}`);
});

test('Fahrzeuge: Hüpfer über Bordstein und Kante auf ansteigenden Boden kosten nichts, hohe Stürze schon', () => {
  // Kante 0,4 m, dahinter steigt das Gelände steil an (wie ein Kraterrand)
  const w = flatWorld([[0, -20, 6, 6, 0.4]]);
  w.heightAt = (x, z) => (z < -26.5 ? Math.min(6, (-26.5 - z) * 0.8) : 0);
  const v = createVehicle(1, 'sport', 0, 0, 0, 0);
  v.speed = 36;
  let air = false, harm = 0;
  for (let i = 0; i < 30 * 2; i++) {
    stepVehicle(w, v, KEY.FWD, TICK_DT);
    air ||= !v.onGround;
    harm = Math.max(harm, v.harm);
  }
  assert.ok(air, 'kurz in der Luft');
  assert.equal(harm, 0, 'kein Schaden');
  // Sturz aus großer Höhe
  for (const [drop, hurt] of [[LAND_SAFE_DROP - 1, false], [LAND_SAFE_DROP + 6, true]]) {
    const ww = flatWorld([]);
    const f = createVehicle(1, 'car', 0, drop, 0, 0);
    f.onGround = false;
    const r = drive(ww, f, 30 * 3, 0);
    assert.equal(crashDamage('car', r.harm) > 0, hurt, `Sturz aus ${drop} m`);
  }
});
