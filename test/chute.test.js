// Absprung: freier Fall, dann Fallschirm (shared/world.js stepPlayer, Room.dismount, Bot.airborne, Vorhersage)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  KEY, TICK_DT, FLAG, FREEFALL_SPEED, FREEFALL_DIVE_SPEED, CHUTE_AUTO_HEIGHT, CHUTE_BRAKE, GLIDE_FALL_SPEED,
} from '../shared/constants.js';
import { stepPlayer, groundHeight, createWorld } from '../shared/world.js';
import { Room } from '../server/game/Room.js';
import { Predictor } from '../client/src/prediction.js';

function flat(height = 0) {
  return { heightAt: () => height, grid: new Map(), _stamp: 0, _query: [] };
}
// Wie nach Room.dismount: 89 m hoch, freier Fall, Absprungtaste noch gehalten
const jumper = (y = 89) => ({ x: 0, y, z: 0, vx: 0, vz: -11.7, vy: 0, onGround: false, gliding: true, chute: false, jumpHeld: true });

// Bis zur Landung fliegen; keys(p, i) liefert die Tasten je Schritt
function fly(world, p, keys = () => KEY.FWD) {
  const log = { t: 0, openY: null, maxDrop: 0, maxBrake: 0 };
  for (let i = 0; i < 60 * 40 && !p.onGround; i++) {
    const vy = p.vy;
    const was = p.chute;
    stepPlayer(world, p, keys(p, i), 0, TICK_DT);
    log.t += TICK_DT;
    if (was === false && p.chute === true) log.openY = p.y;
    if (p.gliding && p.chute !== false) log.maxBrake = Math.max(log.maxBrake, p.vy - vy);
    log.maxDrop = Math.max(log.maxDrop, p.fallDrop);
  }
  return log;
}

test('Freier Fall: schnell nach unten, Schirm öffnet automatisch 20 m über dem Boden, sichere Landung', () => {
  const p = jumper();
  let fastest = 0;
  const log = fly(flat(), p, (q) => { fastest = Math.min(fastest, q.vy); return KEY.FWD; });
  assert.ok(p.onGround && !p.gliding, 'gelandet');
  assert.ok(Math.abs(fastest + FREEFALL_SPEED) < 1e-6, `Endgeschwindigkeit ${fastest}`);
  assert.ok(log.openY <= CHUTE_AUTO_HEIGHT && log.openY > CHUTE_AUTO_HEIGHT - 1.5, `geöffnet bei ${log.openY}`);
  assert.equal(log.maxDrop, 0, 'kein Fallschaden');
  assert.ok(log.t < 8 && -p.z < 90, `${log.t.toFixed(1)} s, ${(-p.z).toFixed(0)} m`);
  assert.ok(p.vy === 0 && p.chute === undefined);
});

test('Gehaltene Absprungtaste öffnet nicht, ein neuer Druck öffnet sofort; offen fliegt man weiter, aber langsamer', () => {
  const held = jumper();
  for (let i = 0; i < 60; i++) stepPlayer(flat(), held, KEY.FWD | KEY.JUMP, 0, TICK_DT);
  assert.equal(held.chute, false, 'gehalten bleibt der Schirm zu');

  const free = jumper();
  const freeLog = fly(flat(), free);
  const open = jumper();
  const openLog = fly(flat(), open, (q, i) => KEY.FWD | (i === 3 ? KEY.JUMP : 0));
  assert.ok(openLog.openY > 85, 'gleich nach dem Absprung geöffnet');
  assert.ok(-open.z > 2.5 * -free.z, `Strecke offen ${(-open.z).toFixed(0)} m, frei ${(-free.z).toFixed(0)} m`);
  assert.ok(openLog.t > 2 * freeLog.t, `Flugzeit offen ${openLog.t.toFixed(1)} s, frei ${freeLog.t.toFixed(1)} s`);
  assert.equal(openLog.maxDrop, 0);
  // Ein zweiter Druck schließt den Schirm nicht wieder
  const again = jumper();
  stepPlayer(flat(), again, 0, 0, TICK_DT);
  stepPlayer(flat(), again, KEY.JUMP, 0, TICK_DT);
  stepPlayer(flat(), again, 0, 0, TICK_DT);
  stepPlayer(flat(), again, KEY.JUMP, 0, TICK_DT);
  assert.equal(again.chute, true);
});

test('Sturzflug (Sprint) fällt schneller, das Öffnen bremst ohne Ruck ab', () => {
  const p = jumper(200);
  for (let i = 0; i < 90; i++) stepPlayer(flat(), p, KEY.FWD | KEY.SPRINT, 0, TICK_DT);
  assert.ok(Math.abs(p.vy + FREEFALL_DIVE_SPEED) < 1e-6, `Sturzflug ${p.vy}`);
  const log = fly(flat(), p, () => KEY.FWD);
  assert.ok(log.maxBrake <= CHUTE_BRAKE * TICK_DT + 1e-9, `größter Bremsschritt ${log.maxBrake}`);
  assert.equal(log.maxDrop, 0);
  // Nach dem Abbremsen sinkt man gleichmäßig
  const q = jumper(60);
  stepPlayer(flat(), q, 0, 0, TICK_DT);
  stepPlayer(flat(), q, KEY.JUMP, 0, TICK_DT);
  for (let i = 0; i < 60; i++) stepPlayer(flat(), q, 0, 0, TICK_DT);
  assert.ok(Math.abs(q.vy + GLIDE_FALL_SPEED) < 1e-6, `Sinken ${q.vy}`);
});

test('Automatisch öffnen zählt ab dem Boden darunter (auch über Dächern und Hügeln)', () => {
  const hill = jumper(140);
  const log = fly(flat(60), hill);
  assert.ok(log.openY - 60 <= CHUTE_AUTO_HEIGHT && log.openY - 60 > CHUTE_AUTO_HEIGHT - 1.5, `über dem Hügel bei ${log.openY}`);
  // Echte Karte (Tokio): über einem Hochhaus öffnet der Schirm über dem Dach, gelandet wird sicher
  const world = createWorld(7, 'tokio');
  const top = (c) => c.y0 + c.h;
  const tall = world.colliders.filter((c) => c.t === 'b' && !c.type && top(c) > 25 && Math.min(c.hx, c.hz) > 4).sort((a, b) => top(b) - top(a))[0];
  assert.ok(tall, 'Hochhaus gefunden');
  const p = { ...jumper(top(tall) + 60), x: tall.x, z: tall.z, vx: 0, vz: 0 };
  const ground = groundHeight(world, p.x, p.z, p.y);
  assert.ok(ground > 25, `Dachhöhe ${ground}`);
  const roof = fly(world, p, () => 0);
  assert.ok(roof.openY - ground <= CHUTE_AUTO_HEIGHT && roof.openY - ground > CHUTE_AUTO_HEIGHT - 1.5, `Dach ${ground.toFixed(1)}, geöffnet bei ${roof.openY.toFixed(1)}`);
  assert.ok(p.onGround && roof.maxDrop === 0);
});

const silent = { info() {}, warn() {}, error() {} };
function startRoom(seed, size = 12) {
  const sent = [];
  const transport = {
    toRoom: (room, ev, ...args) => sent.push({ to: room, ev, args }),
    toSocket: (sid, ev, ...args) => sent.push({ to: sid, ev, args }),
    leaveRoom: () => {},
  };
  const room = new Room({ id: 'F', mode: 'single', code: null, maxPlayers: size, lobbyWait: 30, transport, db: null, log: silent, seed });
  const human = room.addHuman('sock', 'Tester', 'yuna');
  for (let i = 0; i < 4 * 30; i++) room.tick(TICK_DT);
  return { room, human, sent };
}

test('Partie: nach dem Absprung freier Fall im Snapshot, Leertaste öffnet, alle (auch die KI) landen ohne Schaden', () => {
  const { room, human, sent } = startRoom(31);
  let seq = 0;
  const input = (k) => {
    room.queueInput('sock', { s: ++seq, k, y: 0, p: 0, w: -1 });
    room.tick(TICK_DT);
  };
  while (room.time < room.dragon.open + 0.5) input(0);
  // Absprung mit gehaltener Leertaste: der Schirm bleibt zu
  for (let i = 0; i < 20; i++) input(KEY.JUMP);
  assert.ok(!human.riding && human.gliding && human.chute === false, 'freier Fall');
  room.sendSnapshot?.();
  const state = sent.filter((m) => m.ev === 'state' && m.to === 'sock').pop();
  assert.ok(state, 'Snapshot');
  const [common, me] = state.args;
  assert.equal(me.gl, 2);
  const mine = common.p.find((e) => e[0] === human.id);
  assert.ok(mine[8] & FLAG.FREEFALL && mine[8] & FLAG.GLIDING);
  // Loslassen, neu drücken: Schirm offen
  input(0);
  input(KEY.JUMP);
  assert.equal(human.chute, true);
  const hp = human.hp;
  for (let i = 0; i < 30 * 40 && !human.onGround; i++) input(KEY.FWD);
  assert.ok(human.onGround && !human.gliding && human.hp === hp, 'sicher gelandet');
  // KI: einige öffnen früh (weites Ziel), alle landen ohne Fallschaden
  const bots = [...room.players.values()].filter((p) => p.isBot);
  const hpBefore = new Map(bots.map((b) => [b.id, b.hp]));
  const openedHigh = new Set();
  while (room.time < room.dragon.forced + 40 && room.state === 'playing') {
    for (const b of bots) if (b.gliding && !b.riding && b.chute === true && b.y - groundHeight(room.world, b.x, b.z, b.y) > CHUTE_AUTO_HEIGHT + 5) openedHigh.add(b.id);
    input(0);
    if (bots.every((b) => !b.alive || (!b.riding && !b.gliding))) break;
  }
  assert.ok(bots.every((b) => !b.riding && !b.gliding), 'alle KI gelandet');
  assert.ok(openedHigh.size > 0, 'mindestens eine KI öffnet den Schirm selbst');
  for (const b of bots) if (b.alive && b.onGround) assert.ok(b.hp >= hpBefore.get(b.id) - 1e-9 || b.lastDamageCause !== 'fall');
});

test('Vorhersage: gl = 2 heißt freier Fall, die Sprungtaste öffnet den Schirm sofort', () => {
  const world = createWorld(1234);
  const pr = new Predictor(world);
  const base = { x: 0, y: 80, z: 0, vx: 0, vz: -10, vy: -22, g: 0, gl: 2, s: 0, rd: 0, mv: [0, 0, 0, 0, 0, 0, 1, 0, 0] };
  pr.reconcile(base);
  assert.equal(pr.state.chute, false);
  pr.predict(1, 0, 0);
  pr.predict(2, KEY.JUMP, 0);
  assert.equal(pr.state.chute, true);
  // Bestätigt der Server den offenen Schirm (gl = 1), bleibt er offen
  pr.reconcile({ ...base, gl: 1, s: 2, vy: -20 });
  assert.notEqual(pr.state.chute, false);
  pr.predict(3, 0, 0);
  assert.ok(pr.state.vy > -20, 'bremst ab');
});
