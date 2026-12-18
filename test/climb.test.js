// Klettern: Gebäude, Turm und große Gebäude lassen sich erklimmen, Bäume nicht
import test from 'node:test';
import assert from 'node:assert/strict';
import { KEY, TICK_DT } from '../shared/constants.js';
import { createWorld, stepPlayer } from '../shared/world.js';
import { DISTRICTS } from '../shared/districts.js';

const world = createWorld(42);
const at = (x, z) => ({ x, z, y: world.heightAt(x, z), vx: 0, vz: 0, vy: 0, onGround: true, gliding: false });
// Vorwärts in Richtung -z (yaw 0) mit gehaltener Sprungtaste laufen, bis die Figur oben steht oder die Zeit abläuft
function climb(p, ticks = 30 * 8, yaw = 0) {
  let climbed = false;
  const y0 = p.y;
  for (let i = 0; i < ticks; i++) {
    stepPlayer(world, p, KEY.FWD | KEY.JUMP, yaw, TICK_DT);
    climbed ||= !!p.climbing;
    if (climbed && !p.climbing && p.onGround && p.y > y0 + 1) break; // oben angekommen
  }
  return climbed;
}

test('Haus: gegen die Wand laufen klettert hoch und steht danach auf dem Dach', () => {
  const houses = world.decor.filter((d) => d.type === 'house');
  let ok = 0;
  for (const h of houses.slice(0, 6)) {
    const p = at(h.x, h.z + h.hz + 1.2);
    if (Math.abs(p.y - (h.y0 + 0.35)) > 1.2) continue; // Hanglage auslassen
    const climbed = climb(p);
    assert.ok(climbed, 'Klettern hat begonnen');
    assert.ok(p.onGround && Math.abs(p.y - (h.y0 + h.h)) < 0.05, `auf dem Dach (y=${p.y.toFixed(2)}, Dach ${(h.y0 + h.h).toFixed(2)})`);
    assert.ok(!p.climbing);
    ok++;
  }
  assert.ok(ok >= 3, `${ok} Häuser geprüft`);
});

test('Turm: an einem Bein hoch auf die Plattform', () => {
  const t = world.decor.find((d) => d.type === 'tower');
  // vor dem Bein (+1.8, +1.8) stehen und auf es zulaufen
  const p = at(t.x + 1.8, t.z + 1.8 + 1.0);
  climb(p, 30 * 6);
  assert.ok(p.onGround && Math.abs(p.y - (t.y0 + t.deck + 0.3)) < 0.05, `auf der Plattform (y=${p.y.toFixed(2)})`);
});

test('Großes Gebäude: Außenwand hoch aufs Dach, innen bleibt die Decke', () => {
  const site = DISTRICTS[0];
  const p = at(site.x + 9, site.z + 11 + 1.0); // Mitte der Außenwand (bei x = 0 ist der Eingang)
  climb(p);
  assert.ok(p.onGround && p.y > 5, `auf dem Dach (y=${p.y.toFixed(2)})`);
  // innen gegen eine Innenwand: kein Klettern
  const q = at(site.x + 2 + 0.16 + 1.2, site.z + 6.8);
  const climbed = climb(q, 60, Math.PI / 2); // nach −x laufen
  assert.ok(!climbed && q.y < 1, 'Innenwände sind nicht kletterbar');
});

test('Bäume und Felsen sind nicht kletterbar, Sprungtaste loslassen lässt die Wand los', () => {
  const tree = world.decor.find((d) => d.type === 'tree');
  const p = at(tree.x, tree.z + 1.4);
  assert.ok(!climb(p, 60));
  const h = world.decor.find((d) => d.type === 'house');
  const q = at(h.x, h.z + h.hz + 1.2);
  for (let i = 0; i < 20; i++) stepPlayer(world, q, KEY.FWD | KEY.JUMP, 0, TICK_DT);
  assert.ok(q.climbing);
  const y = q.y;
  stepPlayer(world, q, KEY.FWD, 0, TICK_DT);
  assert.ok(!q.climbing, 'losgelassen');
  for (let i = 0; i < 10; i++) stepPlayer(world, q, KEY.FWD, 0, TICK_DT);
  assert.ok(!q.climbing && q.y < y, 'fällt herunter');
});

test('Klettern nur mit gehaltener Sprungtaste; oben springt die gehaltene Taste nicht gleich wieder', () => {
  const h = world.decor.filter((d) => d.type === 'house').find((d) => Math.abs(world.heightAt(d.x, d.z + d.hz + 1.2) - (d.y0 + 0.35)) < 1);
  const p = at(h.x, h.z + h.hz + 1.2);
  const y0 = p.y;
  for (let i = 0; i < 60; i++) stepPlayer(world, p, KEY.FWD, 0, TICK_DT);
  assert.ok(!p.climbing && p.y < y0 + 0.1, 'nur vorwärts gegen die Wand: kein Klettern');
  assert.ok(climb(p), 'mit Sprungtaste klettert man');
  assert.ok(p.onGround && p.climbHold, 'oben angekommen, Taste noch gehalten');
  const top = p.y;
  for (let i = 0; i < 10; i++) stepPlayer(world, p, KEY.JUMP, 0, TICK_DT);
  assert.ok(p.onGround && Math.abs(p.y - top) < 0.05, 'kein Sprung, solange die Taste vom Klettern gehalten ist');
  stepPlayer(world, p, 0, 0, TICK_DT);
  stepPlayer(world, p, KEY.JUMP, 0, TICK_DT);
  assert.ok(!p.onGround && p.vy > 0, 'neu gedrückt springt man');
});
