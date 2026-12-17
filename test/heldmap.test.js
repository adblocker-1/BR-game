// Große Karte auf M (1.31.0): Taste, Eingabe bei offener Karte, Planquadrate und Zonentext
import test from 'node:test';
import assert from 'node:assert/strict';
import { Keybinds, ACTIONS } from '../client/src/keybinds.js';
import { Input } from '../client/src/input.js';
import { KEY } from '../shared/constants.js';
import { gridCell, zoneLines, fmtTime } from '../client/src/bigmap.js';

function fakeBrowser(t, stored = {}) {
  const store = { ...stored };
  const globals = {
    window: new EventTarget(),
    document: new EventTarget(),
    localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
  };
  for (const [name, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => delete globalThis[name]);
  }
  return store;
}

function lockedInput() {
  const input = new Input({});
  input.enabled = true;
  document.pointerLockElement = input.canvas;
  document.dispatchEvent(new Event('pointerlockchange'));
  return input;
}

test('M öffnet die große Karte, eine Stumm-Taste gibt es nicht mehr', (t) => {
  fakeBrowser(t);
  assert.ok(!ACTIONS.some((a) => a.id === 'mute'));
  const input = lockedInput();
  assert.equal(input.binds.actionFor('KeyM'), 'map');
  let n = 0;
  input.on('map', () => n++);
  input.onKey({ code: 'KeyM', preventDefault() {} }, true);
  input.onKey({ code: 'KeyM', preventDefault() {}, repeat: true }, true);
  assert.equal(n, 1);
});

test('Alte gespeicherte Belegung mit Stumm-Taste: M wird zur Kartentaste', (t) => {
  const old = Object.fromEntries(ACTIONS.map((a) => [a.id, [...a.keys]]));
  delete old.map;
  old.mute = ['KeyM', ''];
  fakeBrowser(t, { 'kumo.keys': JSON.stringify(old) });
  const binds = new Keybinds();
  assert.equal(binds.get('map'), 'KeyM');
  assert.equal(binds.actionFor('KeyM'), 'map');
});

test('Offene Karte: Klick schießt nicht, sondern klappt sie zu; Zielen ist aus', (t) => {
  fakeBrowser(t);
  const input = lockedInput();
  let closed = 0;
  input.on('map', () => closed++);
  input.mapOpen = true;
  input.press('Mouse0', true, false);
  assert.equal(closed, 1);
  assert.equal(input.sample() & KEY.FIRE, 0);
  input.press('Mouse2', true, false);
  assert.equal(closed, 2);
  assert.equal(input.aiming, false);
  // Laufen geht weiter
  input.onKey({ code: 'KeyW', preventDefault() {} }, true);
  assert.equal(input.sample() & KEY.FWD, KEY.FWD);
  input.mapOpen = false;
  input.press('Mouse0', true, false);
  assert.equal(input.sample() & KEY.FIRE, KEY.FIRE);
});

test('Planquadrate A1 bis H8 und Zonentext', () => {
  assert.equal(gridCell(-450, -450, 450), 'A1');
  assert.equal(gridCell(449, 449, 450), 'H8');
  assert.equal(gridCell(0, 0, 450), 'E5');
  assert.equal(gridCell(-1, -1, 450), 'D4');
  assert.equal(gridCell(9999, -9999, 450), 'H1');
  assert.equal(fmtTime(65.2), '1:06');
  assert.deepEqual(zoneLines({ st: 'wait', ph: 2, n: 6, t: 30 }), ['Zone 2/6', 'schrumpft in 0:30']);
  assert.deepEqual(zoneLines({ st: 'final' }), ['Zone', 'geschlossen']);
});
