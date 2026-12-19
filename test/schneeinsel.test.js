// Schneeinsel (1.52.0): Insel mit Küste, immer Schnee, nur Kiefern, Leuchttürme, Zone über Land.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAPS, getMap } from '../shared/maps.js';
import { createWorld, islandRadius, ISLAND_SEA, TERRAIN_SLOPE_LIMIT, LIGHTHOUSE, pointInsideCollider, raycastWorld, raycastWorldBrute } from '../shared/world.js';
import { WATER_LEVEL, TICK_DT, CLIMB_MAX_HEIGHT } from '../shared/constants.js';
import { matchConditions } from '../shared/conditions.js';
import { placeVehicles } from '../shared/vehicles.js';
import { mulberry32 } from '../shared/rng.js';
import { Zone } from '../server/game/Zone.js';
import { Room } from '../server/game/Room.js';
import { TDM } from '../shared/events.js';
import { ACHIEVEMENTS } from '../shared/progression.js';

const silent = { info() {}, warn() {}, error() {} };
const transport = { toRoom() {}, toSocket() {}, leaveRoom() {} };
const MAP = MAPS.schneeinsel;

test('Schneeinsel: Kartenwerte (700 m, 60 Teilnehmende, Fahrzeuge, Seilrutschen, Schnee)', () => {
  assert.equal(getMap('schneeinsel'), MAP);
  assert.equal(MAP.half * 2, 700);
  assert.equal(MAP.singlePlayers, 60);
  assert.equal(MAP.maxPlayers, 60);
  assert.ok(MAP.snowy && MAP.island);
  assert.ok(MAP.vehicles.car > 0 && MAP.vehicles.moto > 0);
  assert.ok(MAP.traversal.ziplines > 0 && MAP.traversal.pads > 0 && MAP.traversal.beacons > 0);
  assert.ok(TDM.arena.schneeinsel > 0, 'Team Deathmatch hat eine Arena');
  const zoneTime = MAP.zone.phases.reduce((n, p) => n + p.wait + p.shrink, 0) + MAP.zone.move.time;
  assert.ok(zoneTime > 6 * 60 && zoneTime < 8 * 60, `Zone ${zoneTime} s`);
  const globe = ACHIEVEMENTS.find((a) => a.id === 'globetrotter');
  assert.ok(!globe.check({ mapWins: { bergtal: 1, kirschhof: 1, tokio: 1 } }), 'Globetrotter braucht auch die Schneeinsel');
});

for (const seed of [1, 42, 6789]) {
  test(`Schneeinsel ${seed}: Küste fällt ins Meer ab, Mitte und Gebäude liegen trocken`, () => {
    const w = createWorld(seed, 'schneeinsel');
    assert.ok(w.island);
    // Jenseits der Küstenlinie ist überall Wasser, weit drinnen Land
    let sea = 0, land = 0;
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      const ux = Math.cos(a), uz = Math.sin(a);
      const R = islandRadius(w, ux, uz);
      if (w.heightAt(ux * (R + 2), uz * (R + 2)) < WATER_LEVEL) sea++;
      if (w.heightAt(ux * (R - w.island.shore - 25), uz * (R - w.island.shore - 25)) > WATER_LEVEL) land++;
    }
    assert.equal(sea, 72, 'Meer hinter der Küste');
    assert.ok(land >= 66, `Land innerhalb der Küste (${land}/72)`);
    assert.ok(ISLAND_SEA < WATER_LEVEL);
    assert.ok(w.heightAt(0, 0) > WATER_LEVEL);
    for (const d of MAP.districts) assert.ok(w.heightAt(d.x, d.z) > WATER_LEVEL + 0.5, d.name);
    for (const h of w.hotspots) assert.ok(w.heightAt(h.x, h.z) > WATER_LEVEL + 0.25, h.label);
    // Mindestens die Hälfte der Karte ist Land
    const r = mulberry32(seed);
    let dry = 0;
    for (let i = 0; i < 4000; i++) if (w.heightAt((r() - 0.5) * 2 * w.half, (r() - 0.5) * 2 * w.half) > WATER_LEVEL) dry++;
    assert.ok(dry / 4000 > 0.5 && dry / 4000 < 0.8, `Landanteil ${(dry / 40).toFixed(0)} %`);
  });

  test(`Schneeinsel ${seed}: Steigung bleibt unter der Grenze des Geländestrahls`, () => {
    const w = createWorld(seed, 'schneeinsel');
    const r = mulberry32(seed ^ 99);
    let steepest = 0;
    for (let i = 0; i < 20000; i++) {
      const x = (r() - 0.5) * 2 * w.half;
      const z = (r() - 0.5) * 2 * w.half;
      const a = r() * Math.PI * 2;
      const d = 0.05;
      steepest = Math.max(steepest, Math.abs(w.heightAt(x + Math.cos(a) * d, z + Math.sin(a) * d) - w.heightAt(x, z)) / d);
    }
    assert.ok(steepest < TERRAIN_SLOPE_LIMIT * 0.8, `Steigung ${steepest.toFixed(2)}`);
    // Schnelle Strahlen treffen dasselbe wie der langsame Vergleich (flach über die Küste)
    for (let i = 0; i < 300; i++) {
      const ox = (r() - 0.5) * 2 * w.half, oz = (r() - 0.5) * 2 * w.half;
      const oy = w.heightAt(ox, oz) + 1.6;
      const a = r() * Math.PI * 2;
      const dy = (r() - 0.6) * 0.2;
      const n = Math.hypot(1, dy);
      const fast = raycastWorld(w, ox, oy, oz, Math.cos(a) / n, dy / n, Math.sin(a) / n, 200);
      const slow = raycastWorldBrute(w, ox, oy, oz, Math.cos(a) / n, dy / n, Math.sin(a) / n, 200);
      assert.ok(Math.abs(Math.min(fast, 999) - Math.min(slow, 999)) < 0.6, `Strahl ${i}: ${fast} vs ${slow}`);
    }
  });

  test(`Schneeinsel ${seed}: nur Kiefern, Leuchttürme an der Küste mit begehbarer Galerie`, () => {
    const w = createWorld(seed, 'schneeinsel');
    const trees = w.decor.filter((d) => d.type === 'tree');
    assert.ok(trees.length > 400);
    assert.ok(trees.every((t) => t.kind === 'pine'), 'keine Kirschbäume im Schnee');
    assert.ok(!w.decor.some((d) => d.type === 'flower'));
    const lights = w.decor.filter((d) => d.type === 'lighthouse');
    assert.equal(lights.length, MAP.lighthouses);
    for (const L of lights) {
      const R = islandRadius(w, L.x, L.z);
      assert.ok(Math.hypot(L.x, L.z) > R - w.island.shore - 70, 'nah an der Küste');
      assert.ok(w.heightAt(L.x, L.z) > WATER_LEVEL);
      assert.ok(L.deck <= CLIMB_MAX_HEIGHT, 'bis zur Galerie kletterbar');
      // Galerie: oben steht man auf dem Kollider (Kante an der Galerie, nicht im Laternenraum)
      const edge = LIGHTHOUSE.gallery - 0.4;
      assert.ok(edge > LIGHTHOUSE.radius, 'Galerie ragt über den Turm hinaus');
      const top = raycastWorld(w, L.x + edge, L.y0 + L.deck + 5, L.z, 0, -1, 0, 10);
      assert.ok(Math.abs(L.y0 + L.deck + 5 - top - (L.y0 + L.deck + 0.3)) < 0.05, 'Galerie trägt');
    }
    // Beute liegt frei und auf trockenem Boden
    for (const s of w.lootSpots) {
      assert.ok(s.y > WATER_LEVEL);
      assert.ok(!pointInsideCollider(w, s.x, s.z, 0.5));
    }
    assert.ok(w.lootSpots.length > MAP.singlePlayers * 6);
  });
}

test('Schneeinsel: Seilrutschen starten auch an Leuchttürmen, Fahrzeuge stehen an Land', () => {
  let fromLight = 0;
  for (const seed of [1, 2, 3, 4, 5, 6, 42, 6789]) {
    const w = createWorld(seed, 'schneeinsel');
    assert.ok(w.ziplines.length >= 4, `Seed ${seed}: ${w.ziplines.length} Seilrutschen`);
    fromLight += w.ziplines.filter((z) => z.kind === 'lighthouse').length;
    const cars = placeVehicles(w, mulberry32(seed), MAP.vehicles, null);
    assert.equal(cars.length, MAP.vehicles.car + MAP.vehicles.moto);
    for (const c of cars) assert.ok(c.y > WATER_LEVEL + 0.4);
  }
  assert.ok(fromLight > 0, 'mindestens eine Seilrutsche vom Leuchtturm');
});

test('Schneeinsel: Zone schließt sich über Land, nicht draußen im Meer', () => {
  const zoneTime = MAP.zone.phases.reduce((n, p) => n + p.wait + p.shrink, 0) + MAP.zone.move.time;
  for (let seed = 1; seed <= 30; seed++) {
    const z = new Zone(mulberry32(seed), MAP.zone.phases, MAP.zone.move, MAP);
    for (let t = 0; t < zoneTime + 5; t += 0.5) {
      z.update(0.5);
      if (z.stage !== 'wait' || z.phase > 0) assert.ok(Math.hypot(z.to.cx, z.to.cz) <= MAP.island.r * 0.78 + 1e-6);
    }
    assert.ok(Math.hypot(z.cx, z.cz) < MAP.island.r * 0.78, `Seed ${seed}: Endzone bei ${Math.hypot(z.cx, z.cz).toFixed(0)} m`);
  }
});

test('Schneeinsel: Wetter ohne Regen und Sturm; andere Karten unverändert', () => {
  const seen = new Set();
  for (let s = 0; s < 400; s++) {
    const c = matchConditions(s * 7919 + 13, 'schneeinsel');
    seen.add(c.weather);
    // gleiche Tageszeit wie auf jeder anderen Karte (eigener Zufallsstrom, erster Wurf)
    assert.equal(c.time, matchConditions(s * 7919 + 13, 'bergtal').time);
  }
  assert.ok(!seen.has('rain') && !seen.has('storm'));
  assert.ok(seen.has('snow') && seen.has('clear') && seen.has('fog'));
});

test('Schneeinsel: Partie mit 60 Teilnehmenden läuft bis zum Ende, Ticks bleiben schnell', () => {
  const room = new Room({ id: 'SI', mode: 'single', maxPlayers: MAP.maxPlayers, lobbyWait: 0, seed: 3, map: 'schneeinsel', transport, log: silent });
  room.addHuman('observer', 'Probe', 'ren');
  for (let i = 0; i < 200 && room.state !== 'playing'; i++) room.tick(TICK_DT);
  assert.equal(room.state, 'playing');
  assert.equal(room.players.size, 60);
  assert.ok(room.vehicles.size > 0);
  const limit = MAP.zone.phases.reduce((n, p) => n + p.wait + p.shrink, 0) + MAP.zone.move.time + 60;
  let worst = 0, total = 0, n = 0;
  for (let i = 0; i < limit / TICK_DT && room.state !== 'ended'; i++) {
    const t = performance.now();
    room.tick(TICK_DT);
    const ms = performance.now() - t;
    total += ms;
    n++;
    if (i > 200) worst = Math.max(worst, ms);
  }
  assert.equal(room.state, 'ended');
  assert.ok(total / n < 4, `Tick im Schnitt ${(total / n).toFixed(2)} ms`);
});
