// Klettern: beide Hände an der Wand, also keine Waffe. Kein Schuss, kein Nachladen, keine Granate, kein Zielen;
// nach dem Klettern ist die Hand nach CLIMB_REGRIP wieder an der Waffe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KEY, TICK_DT, CLIMB_REGRIP } from '../shared/constants.js';
import { Room } from '../server/game/Room.js';

const silent = { info() {}, warn() {}, error() {} };
const transport = { toRoom() {}, toSocket() {}, leaveRoom() {} };

function setup() {
  const room = new Room({ id: 'K-1', mode: 'single', code: null, maxPlayers: 4, lobbyWait: 30, teamSize: 1, transport, db: null, log: silent, seed: 42, map: 'bergtal' });
  const human = room.addHuman('sock-1', 'Kletterer', 'aiko');
  for (let i = 0; i < 4 * 30 && room.state !== 'playing'; i++) room.tick(TICK_DT);
  assert.equal(room.state, 'playing');
  const w = room.world;
  const house = w.decor.filter((d) => d.type === 'house').find((h) => Math.abs(w.heightAt(h.x, h.z + h.hz + 1.2) - (h.y0 + 0.35)) < 1);
  Object.assign(human, { riding: false, gliding: false, onGround: true, vx: 0, vy: 0, vz: 0, x: house.x, z: house.z + house.hz + 1.2 });
  human.y = w.heightAt(human.x, human.z);
  human.slots[0] = { w: 'rifle', r: 0, ammo: 90, mag: 10 };
  human.active = 0;
  human.gren = [2, 2];
  return { room, human, house };
}

const step = (room, p, k) => room.applyInput(p, { k, y: 0, p: 0, w: -1 }, TICK_DT);

test('Klettern: kein Schuss, kein Nachladen, keine Granate, kein Zielen', () => {
  const { room, human } = setup();
  let climbed = 0;
  let magBefore = null;
  for (let i = 0; i < 30 * 6 && !(climbed && !human.climbing); i++) {
    // Granaten- und Nachladetaste nur mitten im Klettern (oben angekommen würden sie sofort greifen)
    const keys = KEY.FWD | KEY.JUMP | KEY.FIRE | KEY.AIM | (climbed > 8 && climbed < 14 && i % 2 ? KEY.RELOAD : 0) | (climbed > 3 && climbed < 8 ? KEY.FRAG : 0);
    const magPrev = human.slots[0].mag;
    step(room, human, keys);
    if (!human.climbing) continue;
    climbed++;
    magBefore ??= magPrev; // vor dem Klettern darf noch geschossen werden
    assert.equal(human.slots[0].mag, magBefore, 'kein Schuss beim Klettern');
    assert.equal(human.reload, null, 'kein Nachladen beim Klettern');
    assert.equal(human.grenHold, 0, 'keine Granate beim Klettern');
    assert.equal(human.aiming, false, 'kein Zielen beim Klettern');
    assert.ok(human.cooldown >= CLIMB_REGRIP - 1e-9);
  }
  assert.ok(climbed > 10, `geklettert (${climbed} Schritte)`);
  assert.ok(!human.climbing, 'oben angekommen');
  // Oben: erst nach CLIMB_REGRIP wieder schießen
  const mag = human.slots[0].mag;
  let ticks = 0;
  while (human.slots[0].mag === mag && ticks < 60) {
    step(room, human, KEY.FIRE);
    ticks++;
  }
  assert.ok(human.slots[0].mag < mag, 'danach schießt die Waffe wieder');
  assert.ok(Math.abs(ticks * TICK_DT - CLIMB_REGRIP) <= 2 * TICK_DT, `Hand nach ${(ticks * TICK_DT).toFixed(2)} s wieder an der Waffe`);
});

test('Klettern bricht laufendes Nachladen ab', () => {
  const { room, human } = setup();
  human.slots[0].mag = 3;
  // Zurücktreten, Nachladen beginnen, dann zur Wand laufen
  human.z += 1.5;
  step(room, human, KEY.RELOAD);
  assert.ok(human.reload, 'Nachladen läuft');
  let stopped = false;
  for (let i = 0; i < 30 * 3; i++) {
    step(room, human, KEY.FWD | KEY.JUMP);
    if (human.climbing) { stopped = human.reload === null; break; }
  }
  assert.ok(stopped, 'Nachladen beim Klettern abgebrochen');
});
