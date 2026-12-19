// Rucksack in Stufen und Waffenaufsätze (1.46.0): gemeinsame Werte, Server (Aufnehmen, Tauschen, Ablegen,
// Nachladen, Schalldämpfer, Snapshot), KI und Trainingsplatz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KEY, TICK_DT, LOOT_TYPES, PROTOCOL_VERSION } from '../shared/constants.js';
import { HEALS, BACKPACK_AMMO, healMax } from '../shared/gear.js';
import {
  ATTACH_IDS, ATTACHMENTS, attachList, attachAt, attachFits, withAttach, cleanAttach, suppressed, attachKind,
} from '../shared/attachments.js';
import { BASE_WEAPONS, GUN_IDS, weaponStats, magSize, maxAmmo, capAmmo, magOf, canReload, reloadCount } from '../shared/weapons.js';
import { pointInsideCollider } from '../shared/world.js';
import { sanitizeInput } from '../server/game/validation.js';
import { Room, serializeLoot } from '../server/game/Room.js';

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

// Partie mit eingefrorenen Bots am Kartenrand; die Zone tut nichts
function startRoom({ map = 'bergtal', players = 6, seed = 11 } = {}) {
  const transport = fakeTransport();
  const room = new Room({ id: 'BAG', mode: 'single', code: null, maxPlayers: players, lobbyWait: 30, transport, db: null, log: silent, seed, map });
  const human = room.addHuman('sock-1', 'Tester', 'kaito');
  for (let i = 0; i < 4 * 30 && room.state !== 'playing'; i++) room.tick(TICK_DT);
  assert.equal(room.state, 'playing');
  room.zone.update = () => {};
  room.zone.isOutside = () => false;
  for (const p of room.players.values()) {
    p.riding = false;
    p.gliding = false;
    p.onGround = true;
    if (p !== human) {
      p.brain.think = () => ({ k: 0, y: p.yaw, p: 0, w: -1 });
      p.x = (p.id % 2 ? -1 : 1) * (room.world.half - 15);
      p.z = room.world.half - 15 - p.id * 2;
      p.y = room.world.heightAt(p.x, p.z);
    }
  }
  const spot = openSpot(room.world);
  place(room, human, spot.x, spot.z);
  for (const id of [...room.loot.keys()]) room.removeLoot(id);
  room.lootAdded.length = 0;
  room.lootRemoved.length = 0;
  return { room, human, transport };
}

function openSpot(world) {
  for (let r = 20; r < 300; r += 7) {
    for (let a = 0; a < 6.28; a += 0.4) {
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (pointInsideCollider(world, x, z, 4)) continue;
      const h = world.heightAt(x, z);
      if (h < -2) continue;
      if (Math.abs(world.heightAt(x + 3, z) - h) > 0.5 || Math.abs(world.heightAt(x, z + 3) - h) > 0.5) continue;
      return { x, z };
    }
  }
  throw new Error('keine freie Stelle');
}

function place(room, p, x, z) {
  p.x = x;
  p.z = z;
  p.y = room.world.heightAt(x, z);
  p.vx = p.vz = p.vy = 0;
  p.onGround = true;
}

let seq = 10;
const input = (k = 0, extra = {}) => sanitizeInput({ s: seq++, k, y: 0, p: 0, w: -1, ...extra });
const lootOf = (room, t) => [...room.loot.values()].filter((it) => it.t === t);

test('Werte: Aufsätze als Bitfeld, passen nur an bestimmte Waffen', () => {
  assert.ok(PROTOCOL_VERSION >= 24);
  assert.ok(LOOT_TYPES.includes('backpack') && LOOT_TYPES.includes('attach'));
  assert.deepEqual([...ATTACH_IDS], ['', 'reddot', 'holo', 'scope4', 'suppressor', 'extmag']);
  for (const id of ATTACH_IDS.slice(1)) {
    const A = ATTACHMENTS[id];
    assert.ok(A.name && A.fits.length > 0, id);
    for (const w of A.fits) assert.equal(BASE_WEAPONS[w].type, 'gun', `${id} passt an ${w}`);
    assert.ok(!A.fits.includes('rocket') && !A.fits.includes('blade'), `${id}: nicht an Klinge/Panzerfaust`);
    assert.equal(attachKind(id), ATTACH_IDS.indexOf(id));
  }
  // Ein Platz je Art: neues Visier ersetzt das alte, Schalldämpfer und Magazin bleiben
  let m = withAttach(0, 'reddot');
  m = withAttach(m, 'suppressor');
  m = withAttach(m, 'extmag');
  assert.deepEqual(attachList(m), ['reddot', 'suppressor', 'extmag']);
  m = withAttach(m, 'scope4');
  assert.deepEqual(attachList(m), ['scope4', 'suppressor', 'extmag']);
  assert.equal(attachAt(m, 'sight'), 'scope4');
  assert.ok(suppressed(m));
  // Was nicht passt, fällt weg
  assert.deepEqual(attachList(cleanAttach('rifle', m)), ['scope4', 'suppressor', 'extmag']);
  assert.deepEqual(attachList(cleanAttach('shotgun', m)), []);
  assert.deepEqual(attachList(cleanAttach('pistol', withAttach(withAttach(0, 'reddot'), 'suppressor'))), ['reddot', 'suppressor']);
  assert.ok(attachFits('reddot', 'pistol') && !attachFits('reddot', 'sniper') && !attachFits('scope4', 'smg'));
});

test('Werte: Visier ändert Zoom und beruhigt das Zielen, Magazin wird größer, Schaden bleibt', () => {
  for (const w of GUN_IDS) {
    const base = weaponStats(w, 1);
    for (const id of ATTACH_IDS.slice(1)) {
      if (!attachFits(id, w)) continue;
      const W = weaponStats(w, 1, withAttach(0, id));
      const A = ATTACHMENTS[id];
      assert.equal(W.damage, base.damage, `${w}+${id}: Schaden`);
      assert.equal(W.cooldown, base.cooldown, `${w}+${id}: Feuerrate`);
      assert.equal(W.spread, base.spread, `${w}+${id}: Hüftstreuung`);
      if (A.slot === 'sight') {
        assert.equal(W.aim.zoom, A.zoom);
        assert.equal(W.aim.sight, A.sight);
        assert.ok(W.aim.spread < base.aim.spread, `${w}+${id}: ruhiger beim Zielen`);
        assert.ok(!(A.sight === base.aim.sight && A.zoom === base.aim.zoom), `${w}+${id}: bringt etwas`);
      }
      if (A.slot === 'mag') assert.ok(W.mag > base.mag, `${w}+${id}: mehr Schuss`);
      if (A.slot === 'muzzle') assert.equal(W.suppressed, true);
    }
  }
  assert.equal(magSize('rifle', withAttach(0, 'extmag')), 40);
  assert.equal(magSize('lmg', withAttach(0, 'extmag')), 60);
  assert.equal(magSize('rifle', 0), 30);
  // Nicht passende Aufsätze werden bei den Werten ignoriert
  assert.equal(weaponStats('shotgun', 0, withAttach(0, 'extmag')).mag, 6);
  assert.equal(weaponStats('rifle', 0, withAttach(0, 'scope4')).aim.sight, 'scope');
  assert.ok(Object.isFrozen(weaponStats('rifle', 2, 11)));
  // Nachladen mit erweitertem Magazin
  const ext = withAttach(0, 'extmag');
  assert.equal(magOf({ w: 'rifle', r: 0, ammo: 100, att: ext }), 40);
  assert.ok(canReload('rifle', 30, 100, ext));
  assert.ok(!canReload('rifle', 30, 100, 0));
  assert.equal(reloadCount('rifle', 12, 100, ext), 28);
});

test('Werte: Rucksack bestimmt Reserve und Heil-Items', () => {
  assert.deepEqual([...BACKPACK_AMMO], [1, 1.5, 2, 3]);
  for (const w of GUN_IDS) {
    let prev = 0;
    for (let bp = 0; bp <= 3; bp++) {
      const m = maxAmmo(w, bp);
      assert.ok(m > prev, `${w}: Stufe ${bp} trägt mehr`);
      assert.ok(m >= BASE_WEAPONS[w].mag + Math.min(BASE_WEAPONS[w].ammoPickup, 3) - 1, `${w}: ein Fund passt ohne Rucksack`);
      prev = m;
    }
  }
  assert.equal(maxAmmo('rifle', 0), 30 + 75);
  assert.equal(maxAmmo('rifle', 2), 30 + 150);
  assert.equal(maxAmmo('rifle', 3, withAttach(0, 'extmag')), 40 + 225, 'erweitertes Magazin zählt dazu');
  assert.deepEqual([0, 1, 2, 3].map((t) => maxAmmo('rocket', t)), [3, 4, 5, 6]);
  assert.equal(capAmmo('rifle', 999, 1), 30 + 113);
  assert.deepEqual([0, 1, 2].map((i) => healMax(i, 0)), [5, 2, 2]);
  assert.deepEqual([0, 1, 2].map((i) => healMax(i, 1)), [8, 3, 4], 'Stufe 1 = alte Grenzen');
  assert.deepEqual([0, 1, 2].map((i) => healMax(i, 3)), [12, 5, 8]);
  assert.equal(healMax(0, 9), 12, 'Stufe wird begrenzt');
  for (const k of Object.keys(HEALS)) assert.ok(HEALS[k].max[0] >= HEALS[k].pickup, k);
});

test('Server: besserer Rucksack wird angezogen, der alte fällt hin, schlechtere bleiben liegen', () => {
  const { room, human } = startRoom();
  assert.equal(human.bp, 0);
  const a = room.addLoot({ t: 'backpack', r: 2, x: human.x, z: human.z });
  room.autoPickups();
  assert.equal(human.bp, 2);
  assert.ok(!room.loot.has(a.id));
  assert.ok(room.fx.some((f) => f.k === 'eq' && f.s === human.id && f.t === 2 && f.r === 2));
  const worse = room.addLoot({ t: 'backpack', r: 1, x: human.x, z: human.z });
  room.autoPickups();
  assert.equal(human.bp, 2);
  assert.ok(room.loot.has(worse.id), 'schlechterer Rucksack bleibt liegen');
  room.removeLoot(worse.id);
  room.addLoot({ t: 'backpack', r: 3, x: human.x, z: human.z });
  room.autoPickups();
  assert.equal(human.bp, 3);
  const dropped = lootOf(room, 'backpack');
  assert.equal(dropped.length, 1);
  assert.equal(dropped[0].r, 2, 'alter Rucksack liegt hinter der Figur');
  const ser = serializeLoot(dropped[0]);
  assert.equal(ser.t, 'backpack');
  assert.equal(ser.r, 2);
});

test('Server: Munition und Heilung nur so viel, wie der Rucksack fasst; der Rest bleibt liegen', () => {
  const { room, human } = startRoom();
  human.slots[1] = { w: 'rifle', r: 0, ammo: 60, mag: 30 };
  // Munitionskiste: Gewehr bekommt höchstens bis 105 (ohne Rucksack)
  const box = room.addLoot({ t: 'ammo', x: human.x, z: human.z });
  room.autoPickups();
  assert.equal(human.slots[1].ammo, 98);
  assert.ok(!room.loot.has(box.id));
  const box2 = room.addLoot({ t: 'ammo', x: human.x, z: human.z });
  room.autoPickups();
  assert.equal(human.slots[1].ammo, maxAmmo('rifle', 0));
  assert.ok(!room.loot.has(box2.id), 'Kiste genommen, solange noch etwas fehlt');
  const box3 = room.addLoot({ t: 'ammo', x: human.x, z: human.z });
  room.autoPickups();
  assert.ok(room.loot.has(box3.id), 'volle Reserve: Kiste bleibt liegen');
  room.removeLoot(box3.id);
  // Gleiche Waffe am Boden: nur der Teil, der passt; der Rest bleibt in der Waffe am Boden
  human.slots[1].ammo = 80;
  const gun = room.addLoot({ t: 'weapon', w: 'rifle', r: 0, a: 75, x: human.x, z: human.z });
  room.autoPickups();
  assert.equal(human.slots[1].ammo, 105);
  assert.ok(room.loot.has(gun.id));
  assert.equal(room.loot.get(gun.id).a, 50);
  // Mit größerem Rucksack passt der Rest
  human.bp = 2;
  room.autoPickups();
  assert.equal(human.slots[1].ammo, 155);
  assert.ok(!room.loot.has(gun.id));
  // Neue Waffe: Munition begrenzt
  human.bp = 0;
  human.slots[2] = null;
  room.addLoot({ t: 'weapon', w: 'smg', r: 0, a: 500, x: human.x, z: human.z });
  room.autoPickups();
  assert.equal(human.slots[2].ammo, maxAmmo('smg', 0));
  // Heil-Items: ohne Rucksack 5 Verbände
  room.addLoot({ t: 'bandage', a: 8, x: human.x, z: human.z });
  room.autoPickups();
  assert.equal(human.heals[0], 5);
  const rest = lootOf(room, 'bandage')[0];
  assert.equal(rest.a, 3, 'Rest bleibt liegen');
  human.bp = 1;
  room.autoPickups();
  assert.equal(human.heals[0], 8);
  assert.ok(!room.loot.has(rest.id));
});

test('Server: Aufsätze kommen von selbst an eine passende Waffe mit freiem Platz, gehaltene zuerst', () => {
  const { room, human } = startRoom();
  human.slots[1] = { w: 'smg', r: 0, ammo: 60, mag: 30 };
  human.slots[2] = { w: 'rifle', r: 0, ammo: 60, mag: 30 };
  human.active = 2;
  const ext = room.addLoot({ t: 'attach', r: attachKind('extmag'), x: human.x, z: human.z });
  room.autoPickups();
  assert.ok(!room.loot.has(ext.id));
  assert.deepEqual(attachList(human.slots[2].att), ['extmag'], 'gehaltene Waffe zuerst');
  assert.equal(human.slots[1].att | 0, 0);
  assert.ok(room.fx.some((f) => f.k === 'at' && f.s === human.id && f.n === attachKind('extmag')));
  room.addLoot({ t: 'attach', r: attachKind('extmag'), x: human.x, z: human.z });
  room.autoPickups();
  assert.deepEqual(attachList(human.slots[1].att), ['extmag'], 'zweites Magazin an die andere Waffe');
  // Passt an keine Waffe: bleibt liegen
  const scope = room.addLoot({ t: 'attach', r: attachKind('reddot'), x: human.x, z: human.z });
  room.autoPickups();
  assert.ok(room.loot.has(scope.id));
  room.removeLoot(scope.id);
  // Holo passt nur an die MP
  room.addLoot({ t: 'attach', r: attachKind('holo'), x: human.x, z: human.z });
  room.addLoot({ t: 'attach', r: attachKind('scope4'), x: human.x, z: human.z });
  room.addLoot({ t: 'attach', r: attachKind('suppressor'), x: human.x, z: human.z });
  room.autoPickups();
  room.autoPickups();
  assert.deepEqual(attachList(human.slots[1].att), ['holo', 'extmag'], 'MP: Holo');
  // Zielfernrohr und Schalldämpfer an das gehaltene Gewehr
  assert.deepEqual(attachList(human.slots[2].att), ['scope4', 'suppressor', 'extmag']);
  assert.equal(lootOf(room, 'attach').length, 0);
});

test('Server: Taste E tauscht einen Aufsatz an die gehaltene Waffe, der alte fällt hin', () => {
  const { room, human } = startRoom();
  human.slots[1] = { w: 'shotgun', r: 0, ammo: 20, mag: 6, att: withAttach(0, 'reddot') };
  human.active = 1;
  const holo = room.addLoot({ t: 'attach', r: attachKind('holo'), x: human.x, z: human.z });
  room.autoPickups();
  assert.ok(room.loot.has(holo.id), 'Platz belegt: nicht von selbst');
  room.applyInput(human, input(KEY.USE), TICK_DT);
  room.applyInput(human, input(0), TICK_DT);
  assert.equal(attachAt(human.slots[1].att, 'sight'), 'holo');
  assert.ok(!room.loot.has(holo.id));
  const old = lootOf(room, 'attach');
  assert.equal(old.length, 1);
  assert.equal(ATTACH_IDS[old[0].r], 'reddot', 'Rotpunkt liegt jetzt am Boden');
  // Noch einmal E: wieder zurück
  room.applyInput(human, input(KEY.USE), TICK_DT);
  room.applyInput(human, input(0), TICK_DT);
  assert.equal(attachAt(human.slots[1].att, 'sight'), 'reddot');
  // Passt nicht an die gehaltene Waffe: E nimmt sie nicht
  for (const it of lootOf(room, 'attach')) room.removeLoot(it.id);
  const sup = room.addLoot({ t: 'attach', r: attachKind('suppressor'), x: human.x, z: human.z });
  room.applyInput(human, input(KEY.USE), TICK_DT);
  room.applyInput(human, input(0), TICK_DT);
  assert.ok(room.loot.has(sup.id));
});

test('Server: Aufsätze bleiben an der Waffe (Tausch, Ausscheiden), Rucksack fällt beim Ausscheiden', () => {
  const { room, human } = startRoom();
  const att = withAttach(withAttach(withAttach(0, 'scope4'), 'suppressor'), 'extmag');
  human.slots[1] = { w: 'rifle', r: 2, ammo: 100, mag: 40, att };
  human.slots[2] = { w: 'smg', r: 0, ammo: 50, mag: 30 };
  human.slots[3] = { w: 'pistol', r: 0, ammo: 20, mag: 12 };
  human.active = 1;
  human.bp = 2;
  // Waffe am Boden mit Aufsätzen aufnehmen: tauscht die gehaltene, beide behalten ihre Aufsätze
  room.addLoot({ t: 'weapon', w: 'lmg', r: 1, a: 90, m: withAttach(0, 'scope4'), x: human.x, z: human.z });
  room.applyInput(human, input(KEY.USE), TICK_DT);
  room.applyInput(human, input(0), TICK_DT);
  assert.equal(human.slots[1].w, 'lmg');
  assert.equal(attachAt(human.slots[1].att, 'sight'), 'scope4');
  const rifle = lootOf(room, 'weapon').find((it) => it.w === 'rifle');
  assert.ok(rifle, 'Gewehr liegt am Boden');
  assert.equal(rifle.m, att);
  assert.equal(serializeLoot(rifle).m, att);
  // Nicht passende Aufsätze an einer Waffe am Boden werden entfernt
  const odd = room.addLoot({ t: 'weapon', w: 'shotgun', r: 0, m: att, x: human.x + 50, z: human.z });
  assert.equal(odd.m, 0);
  // Ausscheiden: Waffen mit Aufsätzen und Rucksack kommen in die Death Box
  for (const id of [...room.loot.keys()]) room.removeLoot(id);
  const enemy = [...room.players.values()].find((p) => p !== human);
  room.applyDamage(human, 5000, enemy, 'rifle', false);
  assert.equal(human.alive, false);
  const box = [...room.boxes.values()].find((b) => b.owner === human.id);
  const lmg = box.items.find((it) => it.t === 'weapon' && it.w === 'lmg');
  assert.equal(attachAt(lmg.m, 'sight'), 'scope4');
  const bag = box.items.filter((it) => it.t === 'backpack');
  assert.equal(bag.length, 1);
  assert.equal(bag[0].r, 2);
  assert.equal(human.bp, 0);
});

test('Server: erweitertes Magazin lädt mehr nach, Schalldämpfer-Schuss ist leise (q), Snapshot trägt alles', () => {
  const { room, human, transport } = startRoom();
  const att = withAttach(withAttach(0, 'extmag'), 'suppressor');
  human.slots[1] = { w: 'rifle', r: 0, ammo: 100, mag: 0, att };
  human.active = 1;
  human.bp = 1;
  room.applyInput(human, input(KEY.RELOAD), TICK_DT);
  assert.ok(human.reload);
  assert.equal(human.reload.n, 40, 'leeres erweitertes Magazin: 40 Schuss');
  for (let i = 0; i < 4 * 30 && human.reload; i++) room.applyInput(human, input(0), TICK_DT);
  assert.equal(human.slots[1].mag, 40);
  room.fx = [];
  human.cooldown = 0;
  room.applyInput(human, input(KEY.FIRE), TICK_DT);
  const shot = room.fx.find((f) => f.k === 't' && f.s === human.id);
  assert.ok(shot, 'Schuss');
  assert.equal(shot.q, 1, 'Schalldämpfer');
  assert.equal(human.slots[1].mag, 39);
  // Ohne Schalldämpfer kein q
  human.slots[1].att = withAttach(0, 'extmag');
  room.fx = [];
  human.cooldown = 0;
  room.applyInput(human, input(0), TICK_DT);
  room.applyInput(human, input(KEY.FIRE), TICK_DT);
  const loud = room.fx.find((f) => f.k === 't' && f.s === human.id);
  assert.ok(loud && loud.q === undefined);
  transport.sent.length = 0;
  room.sendSnapshot();
  const msg = transport.sent.find((m) => m.ev === 'state' && m.to === 'sock-1');
  const me = msg.args[1];
  assert.equal(me.eq[2], 1, 'Rucksackstufe');
  assert.equal(me.sl[1][4], withAttach(0, 'extmag'), 'Aufsätze der Waffe');
  assert.equal(me.sl[1][3], 38);
  const entry = msg.args[0].p.find((e) => e[0] === human.id);
  assert.equal(entry[14], withAttach(0, 'extmag'), 'Aufsätze der gehaltenen Waffe für andere');
  assert.equal(entry[15], 1, 'Rucksack für andere');
});

test('Server: Bodenbeute enthält Rucksäcke und Aufsätze, Versorgungskiste einen großen Rucksack', () => {
  const transport = fakeTransport();
  const room = new Room({ id: 'BAG2', mode: 'single', code: null, maxPlayers: 50, lobbyWait: 30, transport, db: null, log: silent, seed: 5, map: 'bergtal' });
  room.addHuman('s', 'X', 'aiko');
  for (let i = 0; i < 4 * 30 && room.state !== 'playing'; i++) room.tick(TICK_DT);
  const bags = lootOf(room, 'backpack');
  const atts = lootOf(room, 'attach');
  assert.ok(bags.length > 5, `Rucksäcke: ${bags.length}`);
  assert.ok(atts.length > 5, `Aufsätze: ${atts.length}`);
  assert.ok(bags.every((b) => b.r >= 1 && b.r <= 3));
  for (let k = 1; k < ATTACH_IDS.length; k++) assert.ok(atts.some((a) => a.r === k), `Art ${ATTACH_IDS[k]} kommt vor`);
  for (const id of [...room.loot.keys()]) room.removeLoot(id);
  room.airdropRand = () => 0.99; // keine Panzerfaust
  room.openAirdrop({ x: 0, z: 0, y: 0, state: 1 });
  const items = [...room.loot.values()];
  assert.ok(items.some((it) => it.t === 'backpack' && it.r === 3));
  const w = items.find((it) => it.t === 'weapon');
  for (const id of ATTACH_IDS.slice(1)) {
    if (attachFits(id, w.w) && ATTACHMENTS[id].slot !== 'sight') assert.ok(attachList(w.m).includes(id), `${w.w}: ${id}`);
  }
});

test('KI: holt bessere Rucksäcke und passende Aufsätze', () => {
  const { room } = startRoom({ players: 4 });
  const bot = [...room.players.values()].find((p) => p.isBot);
  delete bot.brain.think;
  bot.slots[1] = { w: 'rifle', r: 1, ammo: 200, mag: 30 };
  bot.heals = [8, 3, 4];
  bot.vest = 3;
  bot.helmet = 3;
  bot.gren = [3, 2];
  const spot = openSpot(room.world);
  place(room, bot, spot.x + 30, spot.z);
  const bag = room.addLoot({ t: 'backpack', r: 2, x: bot.x + 8, z: bot.z });
  assert.ok(bot.brain.planLoot());
  assert.equal(bot.brain.goalItem, bag, 'Rucksack ist das Ziel');
  room.removeLoot(bag.id);
  const sc = room.addLoot({ t: 'attach', r: attachKind('scope4'), x: bot.x + 6, z: bot.z });
  room.addLoot({ t: 'attach', r: attachKind('reddot'), x: bot.x + 3, z: bot.z }); // passt nicht ans Gewehr
  assert.ok(bot.brain.planLoot());
  assert.equal(bot.brain.goalItem, sc, 'nur passende Aufsätze');
});
