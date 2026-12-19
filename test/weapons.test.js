// Waffenbalance: jede Waffe hat ihren Entfernungsbereich, Dauerfeuer streut, Klinge durchschlägt Schilde
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WEAPONS, GUN_IDS, WEAPON_IDS, RARITY_COUNT, weaponStats, clampRarity, falloffFactor, damageAtDistance, addBloom, decayBloom, aimSpreadFactor } from '../shared/weapons.js';
import { TICK_DT, KEY } from '../shared/constants.js';
import { Room } from '../server/game/Room.js';

const silent = { info() {}, warn() {}, error() {} };
// Sofort-Treffer-Waffen (die Panzerfaust verschießt Raketen mit Flächenschaden, eigene Tests in rocket.test.js)
const HITSCAN_IDS = GUN_IDS.filter((id) => !WEAPONS[id].rocket);

// Erwarteter Körperschaden pro Sekunde bei perfektem Zielen (Streuung vernachlässigt)
const dps = (id, d, r = 1) => {
  const W = weaponStats(id, r);
  return d > W.range ? 0 : (damageAtDistance(W, d) * W.pellets) / W.cooldown;
};
// Zeit bis zum Ausschalten von 100 LP (erster Schuss bei t = 0, alle Treffer am Körper)
const ttk = (id, d, r = 1) => {
  const W = typeof id === 'string' ? weaponStats(id, r) : id;
  if (d > W.range) return Infinity;
  const perShot = Math.round(damageAtDistance(W, d)) * W.pellets;
  return (Math.ceil(100 / perShot) - 1) * W.cooldown;
};

test('Schadensabfall: voller Schaden nah, linear fallend, nie unter dem Restfaktor', () => {
  for (const id of GUN_IDS) for (let r = 0; r < RARITY_COUNT; r++) {
    const W = weaponStats(id, r);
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

test('Seltenheit: jede Stufe hat ein eigenes, besseres Schadensmodell', () => {
  for (const id of GUN_IDS) {
    let prev = null;
    for (let r = 0; r < RARITY_COUNT; r++) {
      const W = weaponStats(id, r);
      if (W.rarity !== r) continue; // Waffe gibt es in dieser Stufe nicht
      if (prev) {
        assert.ok(W.damage > prev.damage, `${id}: Schaden steigt von Stufe ${prev.rarity} auf ${r}`);
        assert.ok(W.spread <= prev.spread && W.cooldown <= prev.cooldown && W.range >= prev.range, `${id}: Stufe ${r} nicht schlechter`);
        for (let d = 0; d <= W.range; d += 5) assert.ok(ttk(W, d) <= ttk(prev, d) + 1e-9, `${id} r${r}: langsamer auf ${d} m`);
      }
      prev = W;
    }
  }
  // Nicht vorhandene Stufen werden auf die nächste gültige gezogen
  assert.equal(clampRarity('sniper', 0), 1);
  assert.equal(clampRarity('pistol', 3), 2);
  assert.equal(clampRarity('blade', 3), 0);
  assert.equal(clampRarity('rifle', 'x'), 0);
  // Legendär darf nicht mit einem Körpertreffer aus voller Gesundheit ausschalten
  // (Ausnahme Panzerfaust: Volltreffer im Kern, nur 3–6 Raketen, Schild fängt ihn ab)
  for (const id of HITSCAN_IDS) {
    const W = weaponStats(id, 3);
    assert.ok(W.damage * W.pellets < 130 || W.pellets > 1, `${id}: ${W.damage}`);
    if (W.pellets === 1) assert.ok(W.damage < 100, `${id} legendär: ${W.damage} schaltet mit einem Körpertreffer aus`);
  }
  assert.equal(WEAPON_IDS.length, 11);
  assert.ok(WEAPON_IDS.length <= 16, 'Waffenindex passt in 4 Bit');
});

test('Keine Waffe ist auf allen Entfernungen die beste', () => {
  const best = (d) => HITSCAN_IDS.reduce((a, id) => (ttk(id, d) < ttk(a, d) ? id : a), HITSCAN_IDS[0]);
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
  p.slots[1] = { w: 'rifle', r: 1, ammo: 50 };
  p.slots[2] = { w: 'smg', r: 1, ammo: 50 };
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

test('Server: Beute hat Seltenheiten, gleiche Waffe mit besserer Stufe wird aufgewertet', () => {
  const transport = { toRoom() {}, toSocket() {}, leaveRoom() {} };
  const room = new Room({ id: 'W-3', mode: 'single', code: null, maxPlayers: 2, lobbyWait: 30, transport, db: null, log: silent, seed: 9 });
  const p = room.addHuman('s', 'Sammler', 'aiko');
  for (let i = 0; i < 4 * 30; i++) room.tick(TICK_DT);
  const counts = [0, 0, 0, 0];
  for (const it of room.loot.values()) if (it.t === 'weapon') {
    assert.equal(it.r, clampRarity(it.w, it.r));
    counts[it.r]++;
  }
  assert.ok(counts.every((c) => c > 0), `alle Stufen kommen vor: ${counts}`);
  assert.ok(counts[3] < counts[2] && counts[2] < counts[1], `Legendär am seltensten: ${counts}`);

  p.gliding = false;
  p.riding = false;
  p.slots[1] = { w: 'rifle', r: 0, ammo: 10 };
  const spot = room.world.lootSpots.find((l) => l.kind === 'open') || room.world.lootSpots[0];
  p.x = spot.x;
  p.z = spot.z;
  p.y = room.world.heightAt(p.x, p.z);
  for (const l of [...room.loot.values()]) room.loot.delete(l.id);
  const it = room.addLoot({ t: 'weapon', w: 'rifle', r: 3, x: p.x, z: p.z });
  const found = it.a;
  room.autoPickups();
  assert.ok(!room.loot.has(it.id));
  assert.equal(p.slots[1].r, 3, 'Legendär ersetzt Standard');
  assert.equal(p.slots[1].ammo, 10 + found);
});

test('Zielen: jede Schusswaffe hat ein eigenes Visier und wird beim Zielen präziser', () => {
  for (const id of GUN_IDS) {
    const W = WEAPONS[id];
    assert.ok(W.aim, `${id} hat kein Visier`);
    // Spürbare Vergrößerung: offene Visiere mindestens 1,3-fach, Zielfernrohre mindestens 3-fach
    const min = W.aim.sight === 'scope' ? 3 : 1.3;
    assert.ok(W.aim.zoom >= min && W.aim.zoom <= 8, `${id}: Zoom ${W.aim.zoom}`);
    assert.ok(W.aim.spread < 1 && W.aim.spread >= 0, `${id}: Streuung beim Zielen ${W.aim.spread}`);
    assert.ok(['iron', 'red', 'holo', 'scope', 'rocket'].includes(W.aim.sight), id);
  }
  assert.equal(WEAPONS.blade.aim, undefined, 'Klinge zielt nicht');
  const sniper = WEAPONS.sniper;
  assert.ok(sniper.spread > 0, 'Präzisionsgewehr streut aus der Hüfte');
  assert.equal(aimSpreadFactor(sniper, { aiming: true }), 0, 'im Zielfernrohr exakt');
  assert.equal(aimSpreadFactor(sniper, { aiming: true, sprinting: true }), 1, 'kein Zielen im Sprint');
  assert.equal(aimSpreadFactor(sniper, { aiming: true, sliding: true }), 1, 'kein Zielen im Slide');
  assert.equal(aimSpreadFactor(sniper, { aiming: false }), 1);
  // Vergrößerung passt zur Reichweite: weiter tragende Waffen zoomen stärker
  assert.ok(WEAPONS.sniper.aim.zoom > WEAPONS.dmr.aim.zoom && WEAPONS.dmr.aim.zoom > WEAPONS.rifle.aim.zoom && WEAPONS.rifle.aim.zoom > WEAPONS.shotgun.aim.zoom);
  // Nur das Präzisionsgewehr ist ein Repetierer, und das Durchladen passt in die Pause zwischen zwei Schüssen
  assert.deepEqual(GUN_IDS.filter((id) => WEAPONS[id].bolt), ['sniper']);
  for (let r = 0; r < 4; r++) assert.ok(weaponStats('sniper', r).cooldown > 1.1, 'Repetieren (ca. 1,1 s) passt in den Schusstakt');
});

test('Server: Zielen (Tastenbit) verringert die Streuung der Schüsse', () => {
  const transport = { toRoom() {}, toSocket() {}, leaveRoom() {} };
  const room = new Room({ id: 'W-A', mode: 'single', code: null, maxPlayers: 2, lobbyWait: 30, transport, db: null, log: silent, seed: 5 });
  const p = room.addHuman('s', 'Tester', 'aiko');
  for (let i = 0; i < 4 * 30; i++) room.tick(TICK_DT);
  p.gliding = false;
  p.riding = false;
  // Streuung messen: Abweichung der Schussrichtungen von der Blickrichtung
  const spreadOf = (aiming, id) => {
    p.slots[1] = { w: id, r: 1, ammo: 999 };
    p.active = 1;
    p.aiming = aiming;
    p.sprinting = false;
    p.sliding = false;
    p.onGround = true;
    p.yaw = 0;
    p.pitch = 0;
    let max = 0;
    const orig = room.hitscan;
    room.hitscan = (_p, _piv, dx, dy) => { max = Math.max(max, Math.abs(dx), Math.abs(dy)); };
    for (let i = 0; i < 40; i++) {
      p.cooldown = 0;
      p.bloom = 0;
      p.reload = null; // Streuung messen, nicht nachladen: Magazin jedes Mal voll
      delete p.slots[1].mag;
      room.fire(p);
    }
    room.hitscan = orig;
    return max;
  };
  const hip = spreadOf(false, 'smg');
  const ads = spreadOf(true, 'smg');
  assert.ok(ads < hip * 0.8, `MP: Hüfte ${hip.toFixed(4)}, gezielt ${ads.toFixed(4)}`);
  assert.ok(spreadOf(false, 'sniper') > 0.005, 'Präzisionsgewehr aus der Hüfte ungenau');
  assert.equal(spreadOf(true, 'sniper'), 0, 'Präzisionsgewehr im Zielfernrohr exakt');
  room.applyInput(p, { k: KEY.AIM, y: 0, p: 0, w: 1 }, TICK_DT);
  assert.equal(p.aiming, true, 'Tastenbit kommt beim Server an');
  room.applyInput(p, { k: 0, y: 0, p: 0, w: 1 }, TICK_DT);
  assert.equal(p.aiming, false);
});
