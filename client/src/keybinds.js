// Anpassbare Tastenbelegung für Maus und Tastatur, gespeichert im Browser (localStorage).
// Jede Aktion hat zwei Felder (Haupt- und Zweittaste). Codes sind KeyboardEvent.code-Werte
// oder „Mouse0“…„Mouse4“ für Maustasten.

const STORAGE = 'kumo.keys';

export const ACTIONS = [
  { id: 'fwd', label: 'Vorwärts', keys: ['KeyW', 'ArrowUp'] },
  { id: 'back', label: 'Rückwärts', keys: ['KeyS', 'ArrowDown'] },
  { id: 'left', label: 'Links', keys: ['KeyA', 'ArrowLeft'] },
  { id: 'right', label: 'Rechts', keys: ['KeyD', 'ArrowRight'] },
  { id: 'jump', label: 'Springen / Doppelsprung / Abspringen', keys: ['Space', ''] },
  { id: 'sprint', label: 'Sprinten / Sinken', keys: ['ShiftLeft', ''] },
  { id: 'crouch', label: 'Ducken / Slide', keys: ['KeyC', ''] },
  { id: 'fire', label: 'Angreifen / Schießen', keys: ['Mouse0', ''] },
  { id: 'aim', label: 'Zielen / Zielfernrohr (halten)', keys: ['Mouse2', ''] },
  { id: 'reload', label: 'Nachladen', keys: ['KeyR', ''] },
  { id: 'use', label: 'Aufnehmen / Tauschen', keys: ['KeyE', ''] },
  { id: 'vehicle', label: 'Einsteigen / Aussteigen (Fahrzeug)', keys: ['KeyF', ''] },
  { id: 'seat', label: 'Platz wechseln (Fahrzeug)', keys: ['KeyX', ''] },
  { id: 'frag', label: 'Sprenggranate (halten = zielen, loslassen = werfen)', keys: ['KeyG', ''] },
  { id: 'smoke', label: 'Rauchgranate (halten = zielen, loslassen = werfen)', keys: ['KeyH', ''] },
  { id: 'slot1', label: 'Nahkampf (Feld 1)', keys: ['Digit1', ''] },
  { id: 'slot2', label: 'Waffe 2', keys: ['Digit2', ''] },
  { id: 'slot3', label: 'Waffe 3', keys: ['Digit3', ''] },
  { id: 'slot4', label: 'Waffe 4 (nur Yuna)', keys: ['Digit4', ''] },
  { id: 'scores', label: 'Teilnehmerübersicht', keys: ['Tab', ''] },
  { id: 'map', label: 'Große Karte', keys: ['KeyM', ''] },
];

// Tasten, die der Browser selbst braucht und die nicht belegt werden können
export const RESERVED = new Set(['Escape', 'F5', 'F11', 'F12', 'MetaLeft', 'MetaRight']);

const NAMES = {
  Space: 'Leertaste', ShiftLeft: 'Shift', ShiftRight: 'Shift rechts', ControlLeft: 'Strg', ControlRight: 'Strg rechts',
  AltLeft: 'Alt', AltRight: 'Alt Gr', Tab: 'Tab', Enter: 'Enter', Backspace: '⌫', CapsLock: 'Feststell',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  Mouse0: 'Linksklick', Mouse1: 'Mittelklick', Mouse2: 'Rechtsklick', Mouse3: 'Maus 4', Mouse4: 'Maus 5',
  Backquote: '^', Minus: 'ß', Equal: '´', BracketLeft: 'Ü', BracketRight: '+', Semicolon: 'Ö', Quote: 'Ä',
  Backslash: '#', IntlBackslash: '<', Comma: ',', Period: '.', Slash: '-', Insert: 'Einfg', Delete: 'Entf',
  Home: 'Pos1', End: 'Ende', PageUp: 'Bild ↑', PageDown: 'Bild ↓',
};

// Tastaturlayout des Rechners (z. B. QWERTZ: KeyY = „Z“), wenn der Browser es verrät
let layout = null;
navigator.keyboard?.getLayoutMap?.().then((m) => { layout = m; }).catch(() => {});

export function keyName(code) {
  if (!code) return '–';
  if (NAMES[code]) return NAMES[code];
  const fromLayout = layout?.get(code);
  if (fromLayout && fromLayout.trim()) return fromLayout.toUpperCase();
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num ${code.slice(6)}`;
  return code;
}

function defaults() {
  return Object.fromEntries(ACTIONS.map((a) => [a.id, [...a.keys]]));
}

export class Keybinds {
  constructor() {
    this.map = defaults();
    this.listeners = [];
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE) || 'null');
      if (saved && typeof saved === 'object') {
        for (const a of ACTIONS) {
          const v = saved[a.id];
          if (Array.isArray(v)) this.map[a.id] = [0, 1].map((i) => (typeof v[i] === 'string' && !RESERVED.has(v[i]) ? v[i] : ''));
        }
        // Neue Aktion (nach dem Speichern dazugekommen): Standardtaste nur nehmen, wenn sie noch frei ist
        for (const a of ACTIONS) {
          if (Array.isArray(saved[a.id])) continue;
          const used = new Set(ACTIONS.filter((o) => o !== a).flatMap((o) => this.map[o.id]));
          this.map[a.id] = this.map[a.id].map((c) => (c && used.has(c) ? '' : c));
        }
      }
    } catch { /* kaputter Eintrag: Standard verwenden */ }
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
    return this.map[action]?.[slot] || '';
  }

  // Taste setzen; war sie schon einer anderen Aktion zugeordnet, wird sie dort entfernt.
  // Gibt die Aktion zurück, der die Taste weggenommen wurde (oder null).
  set(action, slot, code) {
    if (!this.map[action] || RESERVED.has(code)) return null;
    let taken = null;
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
    this.save();
    return taken;
  }

  resetAll() {
    this.map = defaults();
    this.save();
  }

  isDefault() {
    return ACTIONS.every((a) => a.keys.every((k, i) => this.map[a.id][i] === k));
  }

  save() {
    localStorage.setItem(STORAGE, JSON.stringify(this.map));
    this.rebuild();
    for (const fn of this.listeners) fn();
  }

  onChange(fn) {
    this.listeners.push(fn);
  }

  // Anzeigename der Haupttaste (oder der Zweittaste, falls die Haupttaste leer ist)
  label(action) {
    const [a, b] = this.map[action] || [];
    return keyName(a || b);
  }

  // Bewegungstasten kompakt, z. B. „WASD“ oder „W A S D“ bei langen Namen
  moveLabel() {
    const names = ['fwd', 'left', 'back', 'right'].map((id) => this.label(id));
    return names.every((n) => n.length === 1) ? names.join('') : names.join(' ');
  }
}

// ---------- Einstellungsdialog ----------

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// Tabelle mit allen Aktionen: Feld anklicken, dann Taste oder Maustaste drücken.
export function mountKeybindEditor(binds, { table, reset, note, dialog }) {
  let capture = null; // { action, slot, button }

  const render = () => {
    table.innerHTML = ACTIONS.map((a) => `<tr><th scope="row">${esc(a.label)}</th>${[0, 1].map((i) => {
      const code = binds.get(a.id, i);
      return `<td><button type="button" class="bind${code ? '' : ' empty'}" data-action="${a.id}" data-slot="${i}" aria-label="${esc(a.label)}, ${i ? 'Zweittaste' : 'Taste'}: ${esc(code ? keyName(code) : 'keine')}">${esc(code ? keyName(code) : '–')}</button></td>`;
    }).join('')}</tr>`).join('');
    reset.disabled = binds.isDefault();
  };

  const say = (text) => { note.textContent = text; };

  const stop = () => {
    if (!capture) return;
    capture = null;
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('mousedown', onMouse, true);
    render();
  };

  const assign = (code) => {
    const { action, slot } = capture;
    const taken = binds.set(action, slot, code);
    const label = ACTIONS.find((a) => a.id === action).label;
    if (!code) say(`${label}: Taste entfernt.`);
    else if (taken) say(`${keyName(code)} gehört jetzt zu „${label}“ und wurde bei „${ACTIONS.find((a) => a.id === taken).label}“ entfernt.`);
    else if (code.startsWith('Control')) say(`${label}: ${keyName(code)}. Achtung: Strg+W schließt im Browser den Tab.`);
    else say(`${label}: ${keyName(code)}.`);
    stop();
  };

  function onKey(e) {
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat) return;
    if (e.code === 'Escape') { say('Abgebrochen.'); stop(); return; }
    if (e.code === 'Delete' || e.code === 'Backspace') { assign(''); return; }
    if (RESERVED.has(e.code)) { say(`${keyName(e.code)} ist für den Browser reserviert.`); return; }
    assign(e.code);
  }

  function onMouse(e) {
    // Klick auf ein anderes Feld oder außerhalb der Tabelle mit links = Abbruch bzw. neues Feld
    if (e.button === 0 && !e.target.closest?.('button.bind.listening')) { stop(); return; }
    e.preventDefault();
    e.stopPropagation();
    assign(`Mouse${e.button}`);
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
    now.textContent = 'Drücken …';
    now.focus();
    say('Neue Taste oder Maustaste drücken (Linksklick: Feld noch einmal anklicken) · Entf löscht · Esc bricht ab');
    // Erst ab dem nächsten Ereignis lauschen, sonst zählt der aktuelle Klick mit
    setTimeout(() => {
      if (!capture) return;
      window.addEventListener('keydown', onKey, true);
      window.addEventListener('mousedown', onMouse, true);
    });
  });
  table.addEventListener('contextmenu', (e) => e.preventDefault());
  // Esc während der Eingabe soll nicht den Dialog schließen
  dialog?.addEventListener('cancel', (e) => { if (capture) e.preventDefault(); });
  dialog?.addEventListener('close', () => { stop(); say(''); });

  reset.addEventListener('click', () => {
    stop();
    binds.resetAll();
    say('Standardbelegung wiederhergestellt.');
  });

  binds.onChange(render);
  render();
}

// Alle Hinweise mit data-key="aktion" (bzw. "move" für die Laufrichtungen) aktualisieren
export function refreshKeyHints(binds, root = document) {
  for (const el of root.querySelectorAll('[data-key]')) {
    el.textContent = el.dataset.key === 'move' ? binds.moveLabel() : binds.label(el.dataset.key);
  }
}
