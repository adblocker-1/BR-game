// Magazine und Nachladen: Magazinstand, Taste R, automatisch bei leerem Magazin, Abbruch, Schrotflinte einzeln,
// Snapshot, Werte je Waffe und die KI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KEY, TICK_DT } from '../shared/constants.js';
import { Room } from '../server/game/Room.js';
import { BASE_WEAPONS, GUN_IDS, weaponStats, reloadTime, magOf, canReload, reloadCount } from '../shared/weapons.js';

const silent = { info() {}, warn() {}, error() {} };

function fakeTransport() {
  const sent = [];
  return { sent, toRoom: (room, ev, ...args) => sent.push({ to: room, ev, args }), toSocket: (sid, ev, ...args) => sent.push({ to: sid, ev, args }), leaveRoom: () => {} };
}

// Ein Mensch, KI eingefroren, alle am Boden
function reloadRoom() {
  const transport = fakeTransport();
  const room = new Room({ id: 'R-1', mode: 'single', code: null, maxPlayers: 4, lobbyWait: 30, teamSize: 1, transport, db: { recordMatch() {} }, log: silent, seed: 5, map: 'kirschhof' });
  const human = room.addHuman('sock-1', 'Tester', 'aiko');
  for (let i = 0; i < 4 * 30 && room.state !== 'playing'; i++) room.tick(TICK_DT);
  assert.equal(room.state, 'playing');
  let i = 0;
  for (const p of room.players.values()) {
    p.riding = false;
    p.gliding = false;
    p.x = (i++) * 40 - 60;
    p.z = 30;
    p.y = room.world.heightAt(p.x, p.z) + 0.02;
    p.vx = p.vz = p.vy = 0;
    p.onGround = true;
    if (p.brain) p.brain.think = () => ({ k: 0, y: p.yaw, p: 0, w: -1 });
  }
  human.yaw = Math.PI / 2; // nicht auf die anderen zielen
  human.pitch = 0.5; // in den Himmel
  return { room, human, transport };
}

const seq = { n: 1 };
function step(room, keys = 0, ticks = 1, w = -1) {
  const p = [...room.players.values()].find((q) => !q.isBot);
  for (let i = 0; i < ticks; i++) {
    room.queueInput('sock-1', { s: seq.n++, k: keys, y: p.yaw, p: p.pitch, w });
    room.tick(TICK_DT);
  }
}

test('Werte: jede Schusswaffe hat Magazin und Nachladezeiten, leer dauert nie kürzer', () => {
  for (const id of GUN_IDS) {
    const W = weaponStats(id, BASE_WEAPONS[id].minR);
    assert.ok(Number.isInteger(W.mag) && W.mag >= 1, `${id}: Magazin`);
    assert.ok(reloadTime(W, true) >= reloadTime(W, false), `${id}: leer ≥ nicht leer`);
    assert.ok(reloadTime(W, false) > 0.5 && reloadTime(W, true) < 5, `${id}: Zeit im Rahmen`);
  }
  assert.equal(BASE_WEAPONS.rifle.mag, 30);
  assert.equal(BASE_WEAPONS.rocket.mag, 1);
  // Seltenheit lädt schneller
  assert.ok(reloadTime(weaponStats('rifle', 3), true) < reloadTime(weaponStats('rifle', 0), true));
  // Schrotflinte: je Patrone
  const S = weaponStats('shotgun', 0);
  assert.ok(Math.abs(reloadTime(S, false, 2) - (0.45 + 2 * 0.5)) < 1e-6);
  assert.ok(Math.abs(reloadTime(S, true, 6) - (0.45 + 6 * 0.5 + 0.45)) < 1e-6);
});

test('Hilfen: Magazin ohne Angabe gilt als voll, Nachladen nur mit Reserve', () => {
  assert.equal(magOf({ w: 'rifle', r: 0, ammo: 75 }), 30);
  assert.equal(magOf({ w: 'rifle', r: 0, ammo: 12 }), 12);
  assert.equal(magOf({ w: 'blade', r: 0, ammo: 0 }), 0);
  assert.equal(canReload('rifle', 30, 75), false, 'voll');
  assert.equal(canReload('rifle', 12, 12), false, 'keine Reserve');
  assert.equal(canReload('rifle', 12, 40), true);
  assert.equal(reloadCount('rifle', 12, 40), 18);
  assert.equal(reloadCount('rifle', 12, 20), 8, 'nur so viel, wie da ist');
});

test('Schießen leert das Magazin, dann lädt die Waffe automatisch nach und schießt erst danach weiter', () => {
  const { room, human, transport } = reloadRoom();
  human.slots[1] = { w: 'pistol', r: 0, ammo: 20 };
  human.active = 1;
  step(room, 0, 2, 1);
  let shots = 0;
  const count = () => { shots = 20 - human.slots[1].ammo; };
  // Dauerfeuer: 12 Schuss, dann nachladen
  for (let i = 0; i < 120 && !human.reload; i++) step(room, KEY.FIRE);
  count();
  assert.equal(shots, 12, 'ein Magazin');
  assert.equal(human.slots[1].mag, 0);
  assert.ok(human.reload, 'lädt automatisch nach');
  assert.equal(human.reload.empty, true);
  const rd = transport.sent.filter((m) => m.ev === 'state').flatMap((m) => m.args[0].fx).find((f) => f.k === 'rd' && f.s === human.id);
  assert.ok(rd && rd.e === 1, 'Ereignis für die Animation');
  // Während des Nachladens kein Schuss
  const T = reloadTime(weaponStats('pistol', 0), true);
  step(room, KEY.FIRE, Math.floor(T / TICK_DT) - 2);
  count();
  assert.equal(shots, 12, 'kein Schuss beim Nachladen');
  step(room, 0, 4);
  assert.equal(human.reload, null, 'fertig');
  assert.equal(human.slots[1].mag, 8, 'Rest der Munition im Magazin');
  assert.equal(human.slots[1].ammo, 8);
  step(room, KEY.FIRE, 1);
  count();
  assert.equal(shots, 13, 'schießt wieder');
});

test('Taste R: halb leeres Magazin nachladen, voll oder ohne Reserve passiert nichts', () => {
  const { room, human, transport } = reloadRoom();
  human.slots[1] = { w: 'rifle', r: 0, ammo: 50 };
  human.active = 1;
  step(room, KEY.RELOAD, 1, 1);
  assert.equal(human.reload, null, 'Magazin voll');
  human.slots[1].mag = 10;
  step(room, 0, 1);
  step(room, KEY.RELOAD, 1);
  assert.ok(human.reload && !human.reload.empty);
  const T = reloadTime(weaponStats('rifle', 0), false);
  assert.ok(Math.abs(human.reload.time - T) < 1e-6);
  step(room, KEY.RELOAD, Math.ceil(T / TICK_DT) + 1); // gehalten: zählt nur einmal
  assert.equal(human.reload, null);
  assert.equal(human.slots[1].mag, 30);
  assert.equal(human.slots[1].ammo, 50, 'Nachladen verbraucht keine Munition');
  const snap = transport.sent.filter((m) => m.ev === 'state' && m.to === 'sock-1').at(-1).args[1];
  assert.deepEqual(snap.sl[1], [4, 50, 0, 30, 0], 'Snapshot: [Waffe, alle Schuss, Seltenheit, Magazin, Aufsätze]');
  assert.equal(snap.rl, 0);
  human.slots[1] = { w: 'rifle', r: 0, ammo: 12, mag: 12 };
  step(room, 0, 1);
  step(room, KEY.RELOAD, 1);
  assert.equal(human.reload, null, 'keine Reserve');
});

test('Waffenwechsel bricht das Nachladen ab, das Magazin bleibt wie es war', () => {
  const { room, human, transport } = reloadRoom();
  human.slots[1] = { w: 'rifle', r: 0, ammo: 50, mag: 5 };
  human.slots[2] = { w: 'smg', r: 0, ammo: 60 };
  human.active = 1;
  step(room, 0, 1, 1);
  step(room, KEY.RELOAD, 1);
  assert.ok(human.reload);
  step(room, 0, 20);
  step(room, 0, 1, 2);
  assert.equal(human.reload, null);
  assert.equal(human.slots[1].mag, 5);
  const rc = transport.sent.filter((m) => m.ev === 'state').flatMap((m) => m.args[0].fx).find((f) => f.k === 'rc' && f.s === human.id);
  assert.ok(rc, 'Abbruch wird gemeldet');
});

test('Schrotflinte: Patronen einzeln, Schießen bricht ab und nutzt die schon geladenen', () => {
  const { room, human } = reloadRoom();
  human.slots[1] = { w: 'shotgun', r: 0, ammo: 20, mag: 0 };
  human.active = 1;
  step(room, 0, 1, 1);
  step(room, KEY.RELOAD, 1);
  const R = human.reload;
  assert.ok(R && R.shell && R.n === 6);
  // Nach Ansetzen + 2 Patronen: zwei im Rohr
  step(room, 0, Math.ceil((R.intro + 2 * R.per) / TICK_DT));
  assert.equal(human.slots[1].mag, 2);
  step(room, KEY.FIRE, 1);
  assert.equal(human.reload, null, 'abgebrochen');
  assert.equal(human.slots[1].mag, 1, 'eine Patrone verschossen');
  assert.equal(human.slots[1].ammo, 19);
});

test('Panzerfaust: eine Rakete, dann nachladen', () => {
  const { room, human } = reloadRoom();
  human.slots[1] = { w: 'rocket', r: 3, ammo: 3 };
  human.active = 1;
  step(room, 0, 1, 1);
  step(room, KEY.FIRE, 1);
  assert.equal(human.slots[1].ammo, 2);
  assert.equal(human.slots[1].mag, 0);
  human.cooldown = 0;
  step(room, KEY.FIRE, 1);
  assert.ok(human.reload, 'Schuss mit leerem Rohr lädt nach');
  assert.equal(human.slots[1].ammo, 2);
  step(room, 0, Math.ceil(human.reload.time / TICK_DT) + 1);
  assert.equal(human.slots[1].mag, 1);
});

test('KI: lädt ohne Gegner in Sicht ein halb leeres Magazin nach', () => {
  const { room } = reloadRoom();
  const bot = [...room.players.values()].find((p) => p.isBot);
  delete bot.brain.think;
  bot.slots[1] = { w: 'rifle', r: 0, ammo: 60, mag: 8 };
  bot.active = 1;
  bot.brain.target = null;
  const input = bot.brain.toInput(TICK_DT, { keys: 0, x: 0, z: 0, sprint: false, combat: false, fire: false });
  const input2 = bot.brain.toInput(TICK_DT, { keys: 0, x: 0, z: 0, sprint: false, combat: false, fire: false });
  assert.ok(((input.k | input2.k) & KEY.RELOAD) !== 0, 'drückt R');
  room.applyInput(bot, input.k & KEY.RELOAD ? input : input2, TICK_DT);
  assert.ok(bot.reload, 'Server startet das Nachladen');
});
