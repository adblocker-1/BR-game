// Lag-Ausgleich: Schüsse werden gegen die Gegnerpositionen geprüft, die der Schütze beim Abdrücken sah.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TICK_DT } from '../shared/constants.js';
import { aimPivot } from '../shared/world.js';
import { Room } from '../server/game/Room.js';
import { sanitizeInput } from '../server/game/validation.js';

const silent = { info() {}, warn() {}, error() {} };

// Partie mit Schütze und Ziel auf einer freien Fläche; das Ziel läuft 0,3 m pro Schritt (9 m/s) seitwärts
function setup(seed) {
  const transport = { toRoom() {}, toSocket() {}, leaveRoom() {} };
  const room = new Room({ id: `L-${seed}`, mode: 'single', code: null, maxPlayers: 2, lobbyWait: 30, transport, db: null, log: silent, seed });
  const a = room.addHuman('s', 'Schuetze', 'aiko');
  for (let i = 0; i < 4 * 30; i++) room.tick(TICK_DT);
  assert.equal(room.state, 'playing');
  const v = [...room.players.values()].find((q) => q !== a);
  // Flache, freie Stelle suchen: Ziel 20 m vor dem Schützen
  const spot = room.world.lootSpots.find((l) => {
    if (l.kind !== 'open') return false;
    const h0 = room.world.heightAt(l.x, l.z);
    for (let d = -3; d <= 23; d += 1) if (Math.abs(room.world.heightAt(l.x + d, l.z - 20) - h0) > 0.3 || Math.abs(room.world.heightAt(l.x, l.z - d) - h0) > 0.3) return false;
    return true;
  });
  assert.ok(spot, 'freie Fläche gefunden');
  for (const p of [a, v]) Object.assign(p, { gliding: false, riding: false, onGround: true, crouching: false, sprinting: false, sliding: false, hist: [] });
  a.x = spot.x;
  a.z = spot.z;
  a.y = room.world.heightAt(a.x, a.z);
  a.slots[1] = { w: 'sniper', r: 3, ammo: 10 };
  a.active = 1;
  v.brain = null;
  v.hp = 100;
  v.armor = 0;
  const path = [];
  for (let i = 0; i < 15; i++) {
    room.time += TICK_DT;
    v.x = spot.x + i * 0.3;
    v.z = spot.z - 20;
    v.y = room.world.heightAt(v.x, v.z);
    path.push({ t: room.time, x: v.x, y: v.y, z: v.z });
    room.recordHistory();
  }
  return { room, a, v, path };
}

// Schütze zielt auf die Körpermitte an einer Position
function aimAt(a, target) {
  for (let i = 0; i < 3; i++) {
    const piv = aimPivot(a, a.yaw);
    const dx = target.x - piv.x;
    const dy = target.y + 1 - piv.y;
    const dz = target.z - piv.z;
    const len = Math.hypot(dx, dy, dz);
    a.yaw = Math.atan2(-dx, -dz);
    a.pitch = Math.asin(dy / len);
  }
}

function shoot(room, a, viewT) {
  a.viewT = viewT;
  a.cooldown = 0;
  room.fx.length = 0;
  room.fire(a);
  return room.fx.find((f) => f.k === 't');
}

test('Lag-Ausgleich: Schuss auf die gesehene (ältere) Position trifft', () => {
  const { room, a, v, path } = setup(11);
  const seen = path[path.length - 7]; // 0,2 s alt
  aimAt(a, seen);
  const t = shoot(room, a, seen.t);
  assert.equal(t.h, 1, 'Treffer');
  assert.ok(v.hp < 100, `Schaden angekommen (hp ${v.hp})`);
});

test('Ohne Ansichtszeit zählt die aktuelle Position (vorher: Schuss ging daneben)', () => {
  const { room, a, v, path } = setup(12);
  aimAt(a, path[path.length - 7]);
  const t = shoot(room, a, null);
  assert.notEqual(t.h, 1, 'kein Treffer auf alter Position ohne Ausgleich');
  assert.equal(v.hp, 100);
  aimAt(a, path[path.length - 1]);
  assert.equal(shoot(room, a, null).h, 1, 'aktuelle Position wird getroffen');
});

test('Lag-Ausgleich ist begrenzt: zu alte Ansichtszeit wird nicht zurückgespult', () => {
  const { room, a, v, path } = setup(13);
  room.time += 1; // Verlauf ist jetzt über 1 s alt
  aimAt(a, path[0]);
  const t = shoot(room, a, path[0].t);
  assert.notEqual(t.h, 1, 'keine Treffer weit in der Vergangenheit');
  assert.equal(v.hp, 100);
});

test('KI-Schützen werden nicht zurückgespult', () => {
  const { room, a, path } = setup(14);
  a.isBot = true;
  aimAt(a, path[path.length - 7]);
  assert.notEqual(shoot(room, a, path[path.length - 7].t).h, 1);
});

test('Validierung: Ansichtszeit wird übernommen, Unsinn verworfen', () => {
  assert.equal(sanitizeInput({ s: 1, k: 0, y: 0, p: 0, w: -1, v: 12.5 }).v, 12.5);
  assert.equal(sanitizeInput({ s: 1, k: 0, y: 0, p: 0, w: -1, v: -3 }).v, null);
  assert.equal(sanitizeInput({ s: 1, k: 0, y: 0, p: 0, w: -1, v: 'x' }).v, null);
  assert.equal(sanitizeInput({ s: 1, k: 0, y: 0, p: 0, w: -1 }).v, null);
});
