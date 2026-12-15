import test from 'node:test';
import assert from 'node:assert/strict';
import { zoneGuide } from '../client/src/ui.js';
import { Input } from '../client/src/input.js';

const zone = { st: 'wait', cx: 0, cz: 0, r: 30, tx: 10, tz: 0, tr: 5, dps: 4 };

test('Pfeil folgt der Kamera und zeigt den Abstand zum Zielring', () => {
  const pos = { x: 0, z: 0 };
  const guide = zoneGuide(zone, pos, 0, false);
  assert.equal(guide.angle, Math.PI / 2);
  assert.match(guide.text, /^5 m/);
  assert.equal(zoneGuide(zone, pos, -Math.PI / 2, false).angle, 0);
  assert.equal(zoneGuide(zone, { x: 5, z: 0 }, 0, false).angle, undefined);
});

test('Außerhalb zählt der aktuelle Ring, nach Schluss entfällt der Pfeil', () => {
  const pos = { x: 0, z: 40 };
  const guide = zoneGuide(zone, pos, 0, true);
  assert.equal(guide.angle, 0);
  assert.match(guide.text, /^10 m .*4 LP/);
  assert.equal(zoneGuide({ ...zone, tr: 0 }, pos, 0, false).angle, undefined);
  assert.equal(zoneGuide({ ...zone, st: 'final', r: 0 }, pos, 0, true).angle, undefined);
  assert.equal(zoneGuide(zone, null, 0, true).text, '');
});

test('Fokusverlust setzt gehaltene Tasten, Einzelaktionen und Tabelle zurück', (t) => {
  const win = new EventTarget();
  const doc = new EventTarget();
  for (const [name, value] of Object.entries({ window: win, document: doc, localStorage: { getItem: () => null } })) {
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => delete globalThis[name]);
  }
  const input = new Input({});
  input.enabled = true;
  let visible = false;
  input.on('tab', down => { visible = down; });
  for (const target of [win, doc]) {
    doc.pointerLockElement = input.canvas;
    doc.dispatchEvent(new Event('pointerlockchange'));
    for (const code of ['KeyW', 'KeyE', 'Digit2', 'Tab']) {
      input.onKey({ code, preventDefault() {} }, true);
    }
    assert.equal(visible, true);
    input.wheel = 1;
    input.mouseDown = true;
    if (target === win) win.dispatchEvent(new Event('blur'));
    else {
      doc.pointerLockElement = null;
      doc.dispatchEvent(new Event('pointerlockchange'));
      input.onKey({ code: 'Digit3' }, true);
    }
    assert.equal(visible, false);
    assert.equal(input.takeSlotRequest(0, [1, 1, 1]), -1);
    assert.equal(input.sample(), 0);
  }
});

test('Touch-Joystick ergibt dieselben Tastenbits wie WASD und Shift', async () => {
  const { stickBits } = await import('../client/src/touch.js');
  const { KEY } = await import('../shared/constants.js');
  assert.equal(stickBits(0.05, -0.1), 0, 'Totzone');
  assert.equal(stickBits(0, -0.5), KEY.FWD);
  assert.equal(stickBits(0, 0.5), KEY.BACK);
  assert.equal(stickBits(-0.6, 0), KEY.LEFT);
  assert.equal(stickBits(0.4, -0.4), KEY.FWD | KEY.RIGHT, 'diagonal');
  assert.equal(stickBits(0, -1), KEY.FWD | KEY.SPRINT, 'ganz nach vorn = sprinten');
  assert.equal(stickBits(0, -1, true), KEY.FWD, 'im Gleitflug kein automatisches Sinken');
  assert.equal(stickBits(1, 0), KEY.RIGHT, 'seitlich ganz ausgelenkt sprintet nicht');
});
