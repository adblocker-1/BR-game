// Anpassbare Tastenbelegung für Maus, Tastatur und Controller, gespeichert im Browser (localStorage).
// Jede Aktion hat zwei Felder für Tastatur/Maus (Haupt- und Zweittaste) und ein Feld für den Controller.
// Codes sind KeyboardEvent.code-Werte, „Mouse0“…„Mouse4“ für Maustasten und „Pad0“…„Pad16“ für die Knöpfe
// eines Controllers in der Standardbelegung der Gamepad-API (A, B, X, Y, LB, RB, LT, RT, …).

const STORAGE = 'kumo.keys';
const PAD_STORAGE = 'kumo.pad';
// Feldnummer des Controllers in get/set (0 und 1 sind Tastatur/Maus)
export const PAD_SLOT = 2;

export const ACTIONS = [
  { id: 'fwd', label: 'Forward', keys: ['KeyW', 'ArrowUp'] },
  { id: 'back', label: 'Backward', keys: ['KeyS', 'ArrowDown'] },
  { id: 'left', label: 'Left', keys: ['KeyA', 'ArrowLeft'] },
  { id: 'right', label: 'Right', keys: ['KeyD', 'ArrowRight'] },
  { id: 'jump', label: 'Jump / Double jump / Bail out', keys: ['Space', ''], pad: 'Pad0' },
  { id: 'sprint', label: 'Sprint / Dive', keys: ['ShiftLeft', ''], pad: 'Pad10' },
  { id: 'crouch', label: 'Crouch / Slide', keys: ['KeyC', ''], pad: 'Pad1' },
  { id: 'fire', label: 'Attack / Shoot', keys: ['Mouse0', ''], pad: 'Pad7' },
  { id: 'aim', label: 'Aim / Scope (hold)', keys: ['Mouse2', ''], pad: 'Pad6' },
  { id: 'reload', label: 'Reload', keys: ['KeyR', ''], pad: 'Pad2' },
  { id: 'use', label: 'Pick up / Swap / Zipline / Radio tower', keys: ['KeyE', ''], pad: 'Pad3' },
  { id: 'ability', label: 'Character ability', keys: ['KeyV', ''], pad: 'Pad4' },
  { id: 'vehicle', label: 'Katana strike / Enter / Exit (vehicle)', keys: ['KeyF', ''], pad: 'Pad13' },
  { id: 'melee', label: 'Katana strike only (optional extra key)', keys: ['', ''], pad: '' },
  { id: 'seat', label: 'Switch seat (vehicle)', keys: ['KeyX', ''] },
  { id: 'frag', label: 'Frag grenade (hold = aim, release = throw)', keys: ['KeyG', ''], pad: 'Pad14' },
  { id: 'smoke', label: 'Smoke grenade (hold = aim, release = throw)', keys: ['KeyH', ''], pad: 'Pad15' },
  { id: 'heal', label: 'Heal (best item)', keys: ['KeyQ', ''], pad: 'Pad12' },
  { id: 'bandage', label: 'Use bandage', keys: ['Digit5', ''] },
  { id: 'medkit', label: 'Use medkit', keys: ['Digit6', ''] },
  { id: 'potion', label: 'Use shield potion', keys: ['Digit7', ''] },
  { id: 'slot1', label: 'Melee (slot 1)', keys: ['Digit1', ''] },
  { id: 'slot2', label: 'Weapon 2', keys: ['Digit2', ''] },
  { id: 'slot3', label: 'Weapon 3', keys: ['Digit3', ''] },
  { id: 'slot4', label: 'Weapon 4 (Yuna only)', keys: ['Digit4', ''] },
  { id: 'prevWeapon', label: 'Previous weapon (also mouse wheel)', keys: ['', ''], pad: '' },
  { id: 'nextWeapon', label: 'Next weapon (also mouse wheel)', keys: ['', ''], pad: 'Pad5' },
  { id: 'scores', label: 'Player list', keys: ['Tab', ''] },
  { id: 'map', label: 'Big map', keys: ['KeyM', ''], pad: 'Pad8' },
  { id: 'ping', label: 'Mark enemy, loot or place (ping)', keys: ['Mouse1', 'KeyZ'], pad: 'Pad11' },
  { id: 'chat', label: 'Chat (team, lobby)', keys: ['Enter', ''] },
];

// Tasten, die der Browser selbst braucht und die nicht belegt werden können.
// Pad9 (Menü/Start) hält das Spiel an und gibt die Steuerung frei, Pad16 (Home) gehört dem System.
export const RESERVED = new Set(['Escape', 'F5', 'F11', 'F12', 'MetaLeft', 'MetaRight', 'Pad9', 'Pad16']);

const NAMES = {
  Space: 'Space', ShiftLeft: 'Shift', ShiftRight: 'Right Shift', ControlLeft: 'Ctrl', ControlRight: 'Right Ctrl',
  AltLeft: 'Alt', AltRight: 'Alt Gr', Tab: 'Tab', Enter: 'Enter', Backspace: '⌫', CapsLock: 'Caps Lock',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  Mouse0: 'Left click', Mouse1: 'Middle click', Mouse2: 'Right click', Mouse3: 'Mouse 4', Mouse4: 'Mouse 5',
  Insert: 'Ins', Delete: 'Del', Home: 'Home', End: 'End', PageUp: 'Page ↑', PageDown: 'Page ↓',
};
// Controller-Knöpfe in der Standardbelegung (Xbox-Namen; PlayStation: A = ✕, B = ○, X = □, Y = △)
export const PAD_NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'L3', 'R3', 'D-pad ↑', 'D-pad ↓', 'D-pad ←', 'D-pad →', 'Home'];
// Satzzeichen-Tasten: zuerst das echte Tastaturlayout (z. B. QWERTZ: Minus = „ß“), sonst US-Belegung
const PUNCT = {
  Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'",
  Backslash: '\\', IntlBackslash: '<', Comma: ',', Period: '.', Slash: '/',
};

// Tastaturlayout des Rechners (z. B. QWERTZ: KeyY = „Z“), wenn der Browser es verrät
let layout = null;
globalThis.navigator?.keyboard?.getLayoutMap?.().then((m) => { layout = m; }).catch(() => {});

export const isPadCode = (code) => typeof code === 'string' && /^Pad([0-9]|1[0-6])$/.test(code);

export function keyName(code) {
  if (!code) return '–';
  if (NAMES[code]) return NAMES[code];
  if (isPadCode(code)) return PAD_NAMES[Number(code.slice(3))];
  const fromLayout = layout?.get(code);
  if (fromLayout && fromLayout.trim()) return fromLayout.toUpperCase();
  if (PUNCT[code]) return PUNCT[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num ${code.slice(6)}`;
  return code;
}

function defaults() {
  return Object.fromEntries(ACTIONS.map((a) => [a.id, [...a.keys]]));
}

function padDefaults() {
  return Object.fromEntries(ACTIONS.map((a) => [a.id, a.pad || '']));
}

function readJson(key) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || 'null');
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null; // kaputter Eintrag: Standard verwenden
  }
}

export class Keybinds {
  constructor() {
    this.map = defaults();
    this.pad = padDefaults(); // Aktion -> Controller-Knopf („Pad0“ …) oder ''
    this.listeners = [];
    // Zuletzt benutztes Gerät: 'kbm' (Tastatur/Maus) oder 'pad'. Danach richten sich die Tastenhinweise.
    this.device = 'kbm';
    const saved = readJson(STORAGE);
    if (saved) {
      for (const a of ACTIONS) {
        const v = saved[a.id];
        if (Array.isArray(v)) this.map[a.id] = [0, 1].map((i) => (typeof v[i] === 'string' && !RESERVED.has(v[i]) && !isPadCode(v[i]) ? v[i] : ''));
      }
      // Neue Aktion (nach dem Speichern dazugekommen): Standardtaste nur nehmen, wenn sie noch frei ist
      for (const a of ACTIONS) {
        if (Array.isArray(saved[a.id])) continue;
        const used = new Set(ACTIONS.filter((o) => o !== a).flatMap((o) => this.map[o.id]));
        this.map[a.id] = this.map[a.id].map((c) => (c && used.has(c) ? '' : c));
      }
    }
    const savedPad = readJson(PAD_STORAGE);
    if (savedPad) {
      for (const a of ACTIONS) {
        const v = savedPad[a.id];
        if (typeof v === 'string') this.pad[a.id] = isPadCode(v) && !RESERVED.has(v) ? v : '';
      }
      // Doppelte Knöpfe (von Hand bearbeitet) und neue Aktionen mit schon vergebenem Standardknopf aufräumen
      const seen = new Set();
      for (const a of ACTIONS) if (typeof savedPad[a.id] === 'string' && this.pad[a.id]) {
        if (seen.has(this.pad[a.id])) this.pad[a.id] = '';
        else seen.add(this.pad[a.id]);
      }
      for (const a of ACTIONS) {
        if (typeof savedPad[a.id] === 'string') continue;
        if (seen.has(this.pad[a.id])) this.pad[a.id] = '';
      }
    }
    this.rebuild();
  }

  // Code → Aktionen (eine Taste gehört höchstens einer Aktion, Shift links/rechts zählen zusammen)
  rebuild() {
    this.byCode = new Map();
    for (const [id, codes] of Object.entries(this.map)) {
      for (const c of codes) {
        if (!c) continue;
        this.byCode.set(c, id);
        const twin = c.replace(/Left$/, 'Right');
        if (/^(Shift|Control|Alt)Left$/.test(c) && !this.byCode.has(twin)) this.byCode.set(twin, id);
      }
    }
    for (const [id, c] of Object.entries(this.pad)) if (c) this.byCode.set(c, id);
  }

  actionFor(code) {
    return this.byCode.get(code) || null;
  }

  // Ist die Aktion gerade gedrückt? (pressed = Menge gedrückter Codes)
  held(action, pressed) {
    for (const c of pressed) if (this.byCode.get(c) === action) return true;
    return false;
  }

  get(action, slot = 0) {
    if (slot === PAD_SLOT) return this.pad[action] || '';
    return this.map[action]?.[slot] || '';
  }

  // Taste setzen; war sie schon einer anderen Aktion zugeordnet, wird sie dort entfernt.
  // Feld PAD_SLOT nimmt nur Controller-Knöpfe, die Felder 0 und 1 keine.
  // Gibt die Aktion zurück, der die Taste weggenommen wurde (oder null).
  set(action, slot, code) {
    if (!this.map[action] || RESERVED.has(code)) return null;
    const pad = slot === PAD_SLOT;
    if (code && pad !== isPadCode(code)) return null;
    let taken = null;
    if (code && pad) {
      for (const [id, c] of Object.entries(this.pad)) {
        if (c === code && id !== action) {
          this.pad[id] = '';
          taken = id;
        }
      }
      this.pad[action] = code;
    } else if (pad) {
      this.pad[action] = '';
    } else {
      if (code) {
        for (const [id, codes] of Object.entries(this.map)) {
          codes.forEach((c, i) => {
            if (c === code && !(id === action && i === slot)) {
              codes[i] = '';
              if (id !== action) taken = id;
            }
          });
        }
      }
      this.map[action][slot] = code;
    }
    this.save();
    return taken;
  }

  resetAll() {
    this.map = defaults();
    this.pad = padDefaults();
    this.save();
  }

  isDefault() {
    return ACTIONS.every((a) => a.keys.every((k, i) => this.map[a.id][i] === k) && (a.pad || '') === this.pad[a.id]);
  }

  save() {
    localStorage.setItem(STORAGE, JSON.stringify(this.map));
    localStorage.setItem(PAD_STORAGE, JSON.stringify(this.pad));
    this.rebuild();
    for (const fn of this.listeners) fn();
  }

  // Gerät wechseln (Tastenhinweise zeigen dann Controller-Knöpfe bzw. Tasten)
  setDevice(device) {
    if (device === this.device) return;
    this.device = device;
    for (const fn of this.listeners) fn();
  }

  onChange(fn) {
    this.listeners.push(fn);
  }

  // Anzeigename der Haupttaste (oder der Zweittaste, falls die Haupttaste leer ist); mit Controller dessen Knopf
  label(action) {
    if (this.device === 'pad') {
      if (action === 'move') return 'Left stick';
      if (this.pad[action]) return keyName(this.pad[action]);
    }
    const [a, b] = this.map[action] || [];
    return keyName(a || b);
  }

  // Bewegungstasten kompakt, z. B. „WASD“ oder „W A S D“ bei langen Namen
  moveLabel() {
    if (this.device === 'pad') return 'Left stick';
    const names = ['fwd', 'left', 'back', 'right'].map((id) => this.label(id));
    return names.every((n) => n.length === 1) ? names.join('') : names.join(' ');
  }
}

// ---------- Einstellungsdialog ----------

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// Gedrückte Controller-Knöpfe aller angeschlossenen Controller (für die Eingabe im Einstellungsdialog)
export function pressedPadCodes() {
  const out = new Set();
  const pads = globalThis.navigator?.getGamepads?.() || [];
  for (const gp of pads) {
    if (!gp || !gp.connected) continue;
    gp.buttons.forEach((b, i) => { if (i <= 16 && (b.pressed || b.value > 0.5)) out.add(`Pad${i}`); });
  }
  return out;
}

const SLOT_NAMES = ['key', 'secondary key', 'controller button'];

// Tabelle mit allen Aktionen: Feld anklicken, dann Taste, Maustaste oder Controller-Knopf drücken.
export function mountKeybindEditor(binds, { table, reset, note, dialog }) {
  let capture = null; // { action, slot, button }
  let padTimer = 0;
  let padHeld = new Set(); // beim Start schon gedrückte Knöpfe zählen erst nach dem Loslassen

  const render = () => {
    if (capture) return;
    table.innerHTML = `<thead><tr><th></th><th scope="col">Key</th><th scope="col">2nd key</th><th scope="col">Controller</th></tr></thead><tbody>${ACTIONS.map((a) => `<tr><th scope="row">${esc(a.label)}</th>${[0, 1, PAD_SLOT].map((i) => {
      const code = binds.get(a.id, i);
      return `<td><button type="button" class="bind${code ? '' : ' empty'}${i === PAD_SLOT ? ' pad' : ''}" data-action="${a.id}" data-slot="${i}" aria-label="${esc(a.label)}, ${SLOT_NAMES[i]}: ${esc(code ? keyName(code) : 'none')}">${esc(code ? keyName(code) : '–')}</button></td>`;
    }).join('')}</tr>`).join('')}</tbody>`;
    reset.disabled = binds.isDefault();
  };

  const say = (text) => { note.textContent = text; };

  const stop = () => {
    if (!capture) return;
    capture = null;
    cancelAnimationFrame(padTimer);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('mousedown', onMouse, true);
    render();
  };

  const assign = (code) => {
    const { action, slot } = capture;
    const taken = binds.set(action, slot, code);
    const label = ACTIONS.find((a) => a.id === action).label;
    if (!code) say(`${label}: ${slot === PAD_SLOT ? 'button' : 'key'} removed.`);
    else if (taken) say(`${keyName(code)} now belongs to “${label}” and was removed from “${ACTIONS.find((a) => a.id === taken).label}”.`);
    else if (code.startsWith('Control')) say(`${label}: ${keyName(code)}. Careful: Ctrl+W closes the browser tab.`);
    else say(`${label}: ${keyName(code)}.`);
    stop();
  };

  function onKey(e) {
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat) return;
    if (e.code === 'Escape') { say('Cancelled.'); stop(); return; }
    if (e.code === 'Delete' || e.code === 'Backspace') { assign(''); return; }
    if (capture.slot === PAD_SLOT) { say('Press a button on your controller · Del clears · Esc cancels'); return; }
    if (RESERVED.has(e.code)) { say(`${keyName(e.code)} is reserved by the browser.`); return; }
    assign(e.code);
  }

  function onMouse(e) {
    // Klick auf ein anderes Feld oder außerhalb der Tabelle mit links = Abbruch bzw. neues Feld
    if (e.button === 0 && !e.target.closest?.('button.bind.listening')) { stop(); return; }
    e.preventDefault();
    e.stopPropagation();
    if (capture.slot === PAD_SLOT) return;
    assign(`Mouse${e.button}`);
  }

  // Controller-Knöpfe gibt es nur per Abfrage (keine Ereignisse): jedes Bild nachsehen
  function pollPad() {
    if (!capture) return;
    const now = pressedPadCodes();
    for (const c of padHeld) if (!now.has(c)) padHeld.delete(c);
    for (const c of now) {
      if (padHeld.has(c)) continue;
      if (c === 'Pad9' || c === 'Pad16') { say(`${keyName(c)} is reserved (pause / system).`); padHeld.add(c); continue; }
      if (capture.slot === PAD_SLOT) { assign(c); return; }
      padHeld.add(c);
    }
    padTimer = requestAnimationFrame(pollPad);
  }

  table.addEventListener('click', (e) => {
    const btn = e.target.closest('button.bind');
    if (!btn) return;
    const again = capture && capture.button === btn;
    stop();
    if (again) return;
    capture = { action: btn.dataset.action, slot: Number(btn.dataset.slot) };
    // Nach render() neu suchen, damit das Feld markiert bleibt
    const now = table.querySelector(`button[data-action="${capture.action}"][data-slot="${capture.slot}"]`);
    capture.button = now;
    now.classList.add('listening');
    now.textContent = 'Press …';
    now.focus();
    if (capture.slot === PAD_SLOT) {
      const connected = [...(globalThis.navigator?.getGamepads?.() || [])].some((g) => g && g.connected);
      say(connected ? 'Press a button on your controller · Del clears · Esc cancels' : 'No controller found: connect one and press any button on it · Esc cancels');
    } else {
      say('Press a new key or mouse button (left click: click the field again) · Del clears · Esc cancels');
    }
    padHeld = pressedPadCodes(); // z. B. A, mit dem das Feld per Controller gewählt wurde
    // Erst ab dem nächsten Ereignis lauschen, sonst zählt der aktuelle Klick mit
    setTimeout(() => {
      if (!capture) return;
      window.addEventListener('keydown', onKey, true);
      window.addEventListener('mousedown', onMouse, true);
      padTimer = requestAnimationFrame(pollPad);
    });
  });
  table.addEventListener('contextmenu', (e) => e.preventDefault());
  // Esc während der Eingabe soll nicht den Dialog schließen
  dialog?.addEventListener('cancel', (e) => { if (capture) e.preventDefault(); });
  dialog?.addEventListener('close', () => { stop(); say(''); });

  reset.addEventListener('click', () => {
    stop();
    binds.resetAll();
    say('Default bindings restored.');
  });

  binds.onChange(render);
  render();
  return { get capturing() { return !!capture; } };
}

// Alle Hinweise mit data-key="aktion" (bzw. "move" für die Laufrichtungen) aktualisieren
export function refreshKeyHints(binds, root = document) {
  for (const el of root.querySelectorAll('[data-key]')) {
    el.textContent = el.dataset.key === 'move' ? binds.moveLabel() : binds.label(el.dataset.key);
  }
}
