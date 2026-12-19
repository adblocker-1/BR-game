import test from 'node:test';
import assert from 'node:assert/strict';
import { Keybinds, keyName } from '../client/src/keybinds.js';
import { Input } from '../client/src/input.js';
import { KEY } from '../shared/constants.js';

function fakeBrowser(t, stored = {}) {
  const store = { ...stored };
  const globals = {
    window: new EventTarget(),
    document: new EventTarget(),
    localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } },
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

test('Standardbelegung: WASD, Pfeiltasten, Shift links und rechts, Linksklick', (t) => {
  fakeBrowser(t);
  const input = lockedInput();
  for (const code of ['KeyW', 'ArrowLeft', 'ShiftRight', 'Space', 'KeyC']) input.onKey({ code, preventDefault() {} }, true);
  input.press('Mouse0', true, false);
  assert.equal(input.sample(), KEY.FWD | KEY.LEFT | KEY.SPRINT | KEY.JUMP | KEY.CROUCH | KEY.FIRE);
  input.press('Mouse0', false, false);
  assert.equal(input.sample() & KEY.FIRE, 0);
});

test('Umbelegen: neue Taste wirkt, alte nicht mehr, Doppelbelegung wird aufgelöst', (t) => {
  const store = fakeBrowser(t);
  const binds = new Keybinds();
  assert.equal(binds.set('crouch', 0, 'ControlLeft'), null);
  assert.equal(binds.set('jump', 1, 'KeyE'), 'use', 'E wird bei „Aufnehmen“ entfernt');
  assert.equal(binds.get('use', 0), '');
  assert.equal(binds.set('fire', 1, 'Mouse2'), 'aim', 'Rechtsklick wird beim Zielfernrohr entfernt');
  assert.ok(JSON.parse(store['kumo.keys']).crouch.includes('ControlLeft'));

  const input = lockedInput();
  assert.equal(input.binds.get('crouch', 0), 'ControlLeft', 'Belegung wird aus dem Browser geladen');
  input.onKey({ code: 'KeyC', preventDefault() {} }, true);
  assert.equal(input.sample(), 0, 'C ist nicht mehr belegt');
  input.onKey({ code: 'ControlRight', preventDefault() {} }, true);
  input.onKey({ code: 'KeyE', preventDefault() {} }, true);
  input.press('Mouse2', true, false);
  assert.equal(input.sample(), KEY.CROUCH | KEY.JUMP | KEY.FIRE, 'E springt jetzt und nimmt nichts mehr auf');
});

test('Zurücksetzen stellt alles wieder her, kaputte oder reservierte Einträge werden ignoriert', (t) => {
  fakeBrowser(t, { 'kumo.keys': JSON.stringify({ fwd: ['Escape', 'KeyI'], use: 'quatsch' }) });
  const binds = new Keybinds();
  assert.deepEqual(binds.map.fwd, ['', 'KeyI']);
  assert.deepEqual(binds.map.use, ['KeyE', '']);
  assert.equal(binds.isDefault(), false);
  assert.equal(binds.set('jump', 0, 'F5'), null);
  assert.equal(binds.get('jump', 0), 'Space', 'reservierte Taste wird abgelehnt');
  binds.resetAll();
  assert.equal(binds.isDefault(), true);
  assert.equal(binds.moveLabel(), 'WASD');
  assert.equal(keyName('Mouse2'), 'Right click');
  assert.equal(keyName('Digit3'), '3');
});

test('Tabelle und Waffenwahl folgen der Belegung', (t) => {
  fakeBrowser(t);
  const input = lockedInput();
  input.binds.set('scores', 0, 'KeyP');
  input.binds.set('slot2', 0, 'KeyQ');
  let visible = false;
  input.on('tab', (down) => { visible = down; });
  input.onKey({ code: 'KeyP', preventDefault() {} }, true);
  assert.equal(visible, true);
  input.onKey({ code: 'KeyP', preventDefault() {} }, false);
  assert.equal(visible, false);
  input.onKey({ code: 'KeyQ', preventDefault() {} }, true);
  assert.equal(input.takeSlotRequest(0, [1, 1, 1]), 1);
});

test('Zielen: Rechtsklick gedrückt halten, Sicht wird langsamer', (t) => {
  fakeBrowser(t);
  const input = lockedInput();
  assert.equal(input.aiming, false);
  input.press('Mouse2', true, false);
  assert.equal(input.aiming, true);
  assert.equal(input.sample(), KEY.AIM, 'Zielen geht als eigenes Tastenbit an den Server');
  input.press('Mouse2', false, false);
  assert.equal(input.aiming, false);
  input.press('Mouse2', true, false);
  assert.equal(input.aiming, true);
  input.reset();
  assert.equal(input.aiming, false, 'Zurücksetzen (z. B. Fenster verlassen) beendet das Zielen');
});

test('Neue Aktion nach Update: Standardtaste nur, wenn sie nicht schon belegt ist', (t) => {
  fakeBrowser(t, { 'kumo.keys': JSON.stringify({ fire: ['Mouse0', 'Mouse2'] }) });
  const binds = new Keybinds();
  assert.deepEqual(binds.map.aim, ['', ''], 'Rechtsklick bleibt beim Schießen');
  assert.equal(binds.actionFor('Mouse2'), 'fire');
});

test('Markieren (mittlere Maustaste/Z) und Chat (Enter): einmaliges Ereignis, Chatzeile sperrt Spieltasten', (t) => {
  fakeBrowser(t);
  const input = lockedInput();
  const seen = [];
  input.on('ping', () => seen.push('ping'));
  input.on('chat', () => seen.push('chat'));
  input.press('Mouse1', true, false);
  input.press('Mouse1', false, false);
  input.onKey({ code: 'KeyZ', preventDefault() {} }, true);
  input.onKey({ code: 'KeyZ', preventDefault() {} }, true);
  input.onKey({ code: 'KeyZ', repeat: true, preventDefault() {} }, true);
  input.onKey({ code: 'Enter', preventDefault() {} }, true);
  assert.deepEqual(seen, ['ping', 'ping', 'ping', 'chat'], 'gehaltene Taste (repeat) markiert nicht dauernd');
  assert.equal(input.sample(), 0, 'keine Tastenbits für den Server');
  // Alte gespeicherte Belegung ohne die neuen Aktionen: Standardtasten kommen dazu, wenn frei
  input.onKey({ code: 'KeyW', preventDefault() {} }, true);
  input.beginTyping();
  assert.equal(input.sample(), 0, 'Chatzeile offen: gehaltene Tasten sind losgelassen');
  input.onKey({ code: 'KeyW', preventDefault() {} }, true);
  input.press('Mouse0', true, false);
  assert.equal(input.sample(), 0, 'beim Tippen keine Spieltasten');
  input.endTyping();
  input.onKey({ code: 'KeyW', preventDefault() {} }, true);
  assert.equal(input.sample(), KEY.FWD);
});

test('Neue Aktionen in alter Belegung: Standardtasten nur, wenn sie frei sind', (t) => {
  fakeBrowser(t, { 'kumo.keys': JSON.stringify({ reload: ['KeyZ', ''] }) });
  const binds = new Keybinds();
  assert.deepEqual(binds.map.ping, ['Mouse1', ''], 'Z gehört schon dem Nachladen');
  assert.deepEqual(binds.map.chat, ['Enter', '']);
});

// ---------- Controller (1.49.0) ----------
import { PAD_SLOT } from '../client/src/keybinds.js';
import { stickDeadzone, padMoveBits, padLook } from '../client/src/padMath.js';

function fakePad(t, state) {
  const nav = { getGamepads: () => [state.connected === false ? null : { id: 'Test Pad (Vendor: 1)', connected: true, axes: state.axes, buttons: state.buttons.map((v) => ({ value: v, pressed: v > 0.5 })) }] };
  const old = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true });
  t.after(() => Object.defineProperty(globalThis, 'navigator', old));
}

const idle = () => ({ axes: [0, 0, 0, 0], buttons: Array(17).fill(0) });

test('Controller-Standardbelegung: A springt, RT schießt, LT zielt, Knöpfe in der dritten Spalte', (t) => {
  fakeBrowser(t);
  const binds = new Keybinds();
  assert.equal(binds.get('jump', PAD_SLOT), 'Pad0');
  assert.equal(binds.get('fire', PAD_SLOT), 'Pad7');
  assert.equal(binds.actionFor('Pad6'), 'aim');
  assert.equal(keyName('Pad7'), 'RT');
  assert.equal(binds.set('jump', 0, 'Pad3'), null, 'Controller-Knopf nicht in die Tastenspalte');
  assert.equal(binds.get('jump', 0), 'Space');
  assert.equal(binds.set('jump', PAD_SLOT, 'KeyQ'), null, 'Taste nicht in die Controller-Spalte');
  assert.equal(binds.set('jump', PAD_SLOT, 'Pad9'), null, 'Menü-Knopf ist reserviert');
  assert.equal(binds.get('jump', PAD_SLOT), 'Pad0');
});

test('Controller umbelegen: Knopf wandert, wird gespeichert und wieder geladen', (t) => {
  const store = fakeBrowser(t);
  const binds = new Keybinds();
  assert.equal(binds.set('crouch', PAD_SLOT, 'Pad0'), 'jump', 'A wird beim Springen entfernt');
  assert.equal(binds.get('jump', PAD_SLOT), '');
  assert.equal(JSON.parse(store['kumo.pad']).crouch, 'Pad0');
  const again = new Keybinds();
  assert.equal(again.actionFor('Pad0'), 'crouch');
  assert.equal(again.isDefault(), false);
  again.resetAll();
  assert.equal(again.actionFor('Pad0'), 'jump');
});

test('Hinweise zeigen Controller-Knöpfe, sobald der Controller benutzt wird', (t) => {
  fakeBrowser(t);
  const binds = new Keybinds();
  assert.equal(binds.label('use'), 'E');
  binds.setDevice('pad');
  assert.equal(binds.label('use'), 'Y');
  assert.equal(binds.moveLabel(), 'Left stick');
  assert.equal(binds.label('chat'), 'Enter', 'ohne Controller-Knopf: Taste');
});

test('Sticks: Totzone, 8 Richtungen, Umsehen mit Kennlinie', () => {
  assert.deepEqual(stickDeadzone(0.1, -0.05), { x: 0, y: 0 });
  const full = stickDeadzone(0, -1);
  assert.ok(Math.abs(full.y + 1) < 1e-9);
  assert.equal(padMoveBits(0, -0.9), KEY.FWD);
  assert.equal(padMoveBits(0.7, -0.7), KEY.FWD | KEY.RIGHT);
  assert.equal(padMoveBits(-0.9, 0.1), KEY.LEFT);
  assert.equal(padMoveBits(0.1, 0.1), 0);
  const small = padLook(0.3, 0, 1 / 60);
  const big = padLook(1, 0, 1 / 60);
  assert.ok(big.yaw > small.yaw * 8, 'Vollausschlag dreht viel schneller (quadratisch)');
  assert.equal(padLook(0, 0, 1).yaw, 0);
});

test('Controller im Spiel: ohne Maus steuerbar, Sprint per Stickklick, Pause mit Menü-Knopf', (t) => {
  fakeBrowser(t);
  const st = idle();
  fakePad(t, st);
  const input = new Input({});
  input.enabled = true;
  let resumes = 0;
  input.on('pause', () => resumes++);
  st.buttons[9] = 1;
  input.pollPad(1 / 60);
  assert.equal(resumes, 1, 'Menü-Knopf meldet „weiter“');
  st.buttons[9] = 0;
  input.pollPad(1 / 60);
  input.capturePad();
  assert.equal(input.captured, true);
  st.axes = [0, -1, 0, 0];
  st.buttons[7] = 0.8; // RT
  st.buttons[10] = 1; // L3
  input.pollPad(1 / 60);
  assert.equal(input.sample(), KEY.FWD | KEY.FIRE | KEY.SPRINT);
  st.buttons[10] = 0;
  input.pollPad(1 / 60);
  assert.equal(input.sample() & KEY.SPRINT, KEY.SPRINT, 'Sprint bleibt nach dem Loslassen an');
  st.axes = [0, 0, 1, 0];
  st.buttons[7] = 0;
  const yaw0 = input.yaw;
  input.pollPad(0.1);
  assert.ok(input.yaw < yaw0, 'rechter Stick dreht nach rechts');
  assert.equal(input.sample() & KEY.SPRINT, 0, 'Stick los: Sprint aus');
  st.buttons[5] = 1; // RB
  input.pollPad(1 / 60);
  assert.equal(input.takeSlotRequest(1, [1, 1, 1]), 2, 'RB = nächste Waffe');
  st.buttons[9] = 1;
  input.pollPad(1 / 60);
  assert.equal(input.captured, false, 'Menü-Knopf pausiert');
  assert.equal(input.sample(), 0);
});
