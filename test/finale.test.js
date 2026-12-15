// Siegeszeitlupe: Nach dem letzten Ausscheiden läuft die Partie verlangsamt weiter,
// die siegreiche Figur bleibt steuerbar, danach kommt matchEnd.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KEY, TICK_DT, FINALE_SECONDS, FINALE_TIME_SCALE } from '../shared/constants.js';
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

// Raum mit einem Menschen und KI, Mensch steht schon am Boden
function startedRoom(seed = 7) {
  const transport = fakeTransport();
  const recorded = [];
  const room = new Room({
    id: 'F-1', mode: 'single', code: null, maxPlayers: 6, lobbyWait: 30,
    transport, db: { recordMatch: (m) => recorded.push(m) }, log: silent, seed,
  });
  const human = room.addHuman('sock-1', 'Tester', 'aiko');
  for (let i = 0; i < 4 * 30 && room.state !== 'playing'; i++) room.tick(TICK_DT);
  assert.equal(room.state, 'playing');
  // Vom Drachen direkt auf den Boden in der Kartenmitte setzen
  for (const p of room.players.values()) {
    p.riding = false;
    p.gliding = false;
  }
  human.x = 0;
  human.z = 0;
  human.y = room.world.heightAt(0, 0) + 0.05;
  human.vx = human.vz = human.vy = 0;
  human.onGround = true;
  return { room, human, transport, recorded };
}

function walk(room, human, seq, ticks) {
  for (let i = 0; i < ticks; i++) {
    room.queueInput('sock-1', { s: seq.n++, k: KEY.FWD, y: 0, p: 0, w: -1 });
    room.tick(TICK_DT);
  }
}

test('Letzter Gegner raus: Zeitlupe, Steuerung bleibt aktiv, danach matchEnd', () => {
  const { room, human, transport, recorded } = startedRoom();
  const seq = { n: 0 };
  // Normales Tempo messen
  walk(room, human, seq, 30);
  const z0 = human.z;
  walk(room, human, seq, 30);
  const normal = Math.abs(human.z - z0);
  assert.ok(normal > 1, `läuft normal (${normal.toFixed(2)} m/s)`);

  for (const p of room.players.values()) if (p !== human) room.eliminate(p, human, 'pistol');
  room.queueInput('sock-1', { s: seq.n++, k: KEY.FWD, y: 0, p: 0, w: -1 });
  room.tick(TICK_DT);

  const finale = transport.sent.find((m) => m.ev === 'finale');
  assert.ok(finale, 'finale gesendet');
  assert.equal(finale.args[0].winner.id, human.id);
  assert.equal(finale.args[0].scale, FINALE_TIME_SCALE);
  assert.equal(room.state, 'playing', 'Partie läuft in Zeitlupe weiter');
  assert.ok(!transport.sent.some((m) => m.ev === 'matchEnd'), 'noch kein matchEnd');

  // In der Zeitlupe weiter laufen: bewegt sich, aber langsamer
  const z1 = human.z;
  walk(room, human, seq, 30);
  const slow = Math.abs(human.z - z1);
  assert.ok(slow > 0.1, `bewegt sich weiter (${slow.toFixed(2)} m/s)`);
  assert.ok(slow < normal * 0.5, `langsamer als normal (${slow.toFixed(2)} statt ${normal.toFixed(2)})`);

  // Zonenschaden zählt in der Zeitlupe nicht
  human.x = 5000;
  walk(room, human, seq, 5);
  assert.ok(human.alive, 'Sieger bleibt am Leben');

  walk(room, human, seq, Math.ceil(FINALE_SECONDS * 30));
  assert.equal(room.state, 'ended');
  const end = transport.sent.find((m) => m.ev === 'matchEnd');
  assert.ok(end, 'matchEnd nach der Zeitlupe');
  assert.equal(end.args[0].winner.id, human.id);
  assert.equal(recorded.length, 1, 'Partie einmal gespeichert');
});

test('Sieger verlässt die Partie in der Zeitlupe: Sieg zählt trotzdem', () => {
  const { room, human, transport, recorded } = startedRoom(11);
  for (const p of room.players.values()) if (p !== human) room.eliminate(p, human, 'pistol');
  room.tick(TICK_DT);
  assert.ok(room.finale);
  room.removeHuman('sock-1', 'disconnect');
  const end = transport.sent.find((m) => m.ev === 'matchEnd');
  assert.ok(end, 'matchEnd beim Verlassen');
  assert.equal(end.args[0].winner.id, human.id);
  assert.equal(recorded.length, 1);
  assert.ok(human.alive);
});

test('Vorhersage nutzt in der Zeitlupe dieselbe Schrittweite wie der Server', () => {
  const { room, human } = startedRoom(5);
  const pred = new Predictor(room.world, human.stats);
  pred.reconcile({ x: human.x, y: human.y, z: human.z, vx: 0, vz: 0, vy: 0, g: 1, gl: 0, s: 0 });
  pred.timeScale = FINALE_TIME_SCALE;
  for (let i = 1; i <= 15; i++) pred.predict(i, KEY.FWD, 0);
  const fast = new Predictor(room.world, human.stats);
  fast.reconcile({ x: human.x, y: human.y, z: human.z, vx: 0, vz: 0, vy: 0, g: 1, gl: 0, s: 0 });
  for (let i = 1; i <= 15; i++) fast.predict(i, KEY.FWD, 0);
  const dSlow = Math.abs(pred.state.z - human.z);
  const dFast = Math.abs(fast.state.z - human.z);
  assert.ok(dSlow > 0 && dSlow < dFast * 0.5, `Zeitlupe ${dSlow.toFixed(2)} m, normal ${dFast.toFixed(2)} m`);
});
