// Waffenbalance: jede Waffe hat ihren Entfernungsbereich, Dauerfeuer streut, Klinge durchschlägt Schilde
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WEAPONS, GUN_IDS, falloffFactor, damageAtDistance, addBloom, decayBloom } from '../shared/weapons.js';
import { TICK_DT } from '../shared/constants.js';
import { Room } from '../server/game/Room.js';

const silent = { info() {}, warn() {}, error() {} };

// Erwarteter Körperschaden pro Sekunde bei perfektem Zielen (Streuung vernachlässigt)
const dps = (id, d) => {
  const W = WEAPONS[id];
  return d > W.range ? 0 : (damageAtDistance(W, d) * W.pellets) / W.cooldown;
};
// Zeit bis zum Ausschalten von 100 LP (erster Schuss bei t = 0, alle Treffer am Körper)
const ttk = (id, d) => {
  const W = WEAPONS[id];
  if (d > W.range) return Infinity;
  const perShot = Math.round(damageAtDistance(W, d)) * W.pellets;
  return (Math.ceil(100 / perShot) - 1) * W.cooldown;
};

test('Schadensabfall: voller Schaden nah, linear fallend, nie unter dem Restfaktor', () => {
  for (const id of GUN_IDS) {
    const W = WEAPONS[id];
    let prev = Infinity;
    for (let d = 0; d <= W.range; d += 1) {
      const f = falloffFactor(W, d);
      assert.ok(f <= prev + 1e-9, `${id}: Faktor steigt bei ${d} m`);
      assert.ok(f > 0 && f <= 1, `${id}: Faktor ${f} bei ${d} m`);
      if (W.falloff) assert.ok(f >= W.falloff[2] - 1e-9);
      prev = f;
    }
    assert.equal(falloffFactor(W, 0), 1);
  }
});

test('Keine Waffe ist auf allen Entfernungen die beste', () => {
  const best = (d) => GUN_IDS.reduce((a, id) => (ttk(id, d) < ttk(a, d) ? id : a), GUN_IDS[0]);
  assert.equal(best(4), 'shotgun', 'Schrotflinte gewinnt im Nahkampf');
  assert.equal(best(14), 'smg', 'MP gewinnt auf kurze bis mittlere Distanz');
  assert.equal(best(40), 'rifle', 'Gewehr gewinnt auf mittlere Distanz');
  assert.equal(best(150), 'sniper', 'Präzisionsgewehr gewinnt auf große Distanz');
  // Schrotflinte: ein Schuss aus nächster Nähe schaltet einen ungeschützten Gegner fast aus
  assert.ok(damageAtDistance(WEAPONS.shotgun, 3) * WEAPONS.shotgun.pellets >= 96);
  // Gewehr ist nicht mehr überall überlegen: auf 10 m schwächer als die MP
  assert.ok(dps('rifle', 10) < dps('smg', 10) * 0.9);
});

test('Streuungszuwachs: begrenzt und baut sich ohne Feuer wieder ab', () => {
  const W = WEAPONS.rifle;
  let b = 0;
  for (let i = 0; i < 50; i++) b = decayBloom(W, addBloom(W, b), W.cooldown);
  assert.ok(b > 0 && b <= W.bloomMax, `Dauerfeuer-Streuung ${b}`);
  for (let i = 0; i < 30; i++) b = decayBloom(W, b, TICK_DT);
  assert.ok(b < W.bloomMax * 0.4, 'nach 1 s Pause deutlich geringer');
  assert.equal(addBloom(WEAPONS.sniper, 0), 0, 'Waffen ohne bloom bleiben präzise');
});

test('Server: Dauerfeuer erhöht die Streuung, Waffenwechsel setzt sie zurück', () => {
  const transport = { toRoom() {}, toSocket() {}, leaveRoom() {} };
  const room = new Room({ id: 'W-1', mode: 'single', code: null, maxPlayers: 2, lobbyWait: 30, transport, db: null, log: silent, seed: 3 });
  const p = room.addHuman('s', 'Tester', 'aiko');
  for (let i = 0; i < 4 * 30; i++) room.tick(TICK_DT);
  assert.equal(room.state, 'playing');
  p.slots[1] = { w: 'rifle', ammo: 50 };
  p.slots[2] = { w: 'smg', ammo: 50 };
  p.gliding = false;
  p.riding = false;
  p.onGround = true;
  p.active = 1;
  for (let i = 0; i < 10; i++) {
    p.cooldown = 0;
    room.fire(p);
  }
  assert.ok(p.bloom > WEAPONS.rifle.bloom, `bloom ${p.bloom}`);
  assert.ok(p.bloom <= WEAPONS.rifle.bloomMax);
  room.applyInput(p, { k: 0, y: p.yaw, p: 0, w: 2 }, TICK_DT);
  assert.equal(p.active, 2);
  assert.equal(p.bloom, 0);
});

test('Server: Klinge geht zur Hälfte am Schild vorbei, Schüsse nicht', () => {
  const transport = { toRoom() {}, toSocket() {}, leaveRoom() {} };
  const room = new Room({ id: 'W-2', mode: 'single', code: null, maxPlayers: 2, lobbyWait: 30, transport, db: null, log: silent, seed: 4 });
  const a = room.addHuman('s', 'Angreifer', 'aiko');
  for (let i = 0; i < 4 * 30; i++) room.tick(TICK_DT);
  const v = [...room.players.values()].find((q) => q !== a);
  v.hp = 100;
  v.armor = 50;
  room.applyDamage(v, WEAPONS.blade.damage, a, 'blade', false, WEAPONS.blade.pierce);
  assert.equal(v.hp, 100 - Math.round(34 * 0.5));
  assert.equal(v.armor, 50 - (34 - Math.round(34 * 0.5)));
  v.hp = 100;
  v.armor = 50;
  room.applyDamage(v, 20, a, 'rifle', false);
  assert.equal(v.hp, 100);
  assert.equal(v.armor, 30);
});
