// Socket.IO-Verbindung. Ohne URL verbindet sich der Client mit dem Server, der die Seite ausgeliefert hat
// (in der Produktion derselbe Node-Server; in der Entwicklung leitet Vite /socket.io weiter).
import { io } from 'socket.io-client';
import { KEY, PROTOCOL_VERSION } from '../../shared/constants.js';

export class Net {
  constructor() {
    this.socket = io({ transports: ['websocket', 'polling'], reconnectionDelayMax: 4000 });
    this.handlers = new Map();
    this.batcher = new InputBatcher();
    this.socket.onAny((ev, ...args) => {
      const list = this.handlers.get(ev);
      if (list) for (const fn of list) fn(...args);
    });
    for (const ev of ['connect', 'disconnect', 'connect_error']) {
      this.socket.on(ev, (...args) => {
        const list = this.handlers.get(ev);
        if (list) for (const fn of list) fn(...args);
      });
    }
  }

  get connected() {
    return this.socket.connected;
  }

  on(ev, fn) {
    if (!this.handlers.has(ev)) this.handlers.set(ev, []);
    this.handlers.get(ev).push(fn);
  }

  join(payload) {
    this.batcher.reset(); // keine Eingaben der letzten Partie in die neue tragen
    return new Promise((resolve) => {
      if (!this.socket.connected) {
        resolve({ ok: false, error: 'Keine Verbindung zum Server. Läuft der Server und ist die Adresse richtig?' });
        return;
      }
      const timer = setTimeout(() => resolve({ ok: false, error: 'Zeitüberschreitung beim Beitreten.' }), 6000);
      this.socket.emit('join', { ...payload, key: deviceKey(), protocol: PROTOCOL_VERSION }, (res) => {
        clearTimeout(timer);
        resolve(res || { ok: false, error: 'Leere Antwort vom Server.' });
      });
    });
  }

  startNow() {
    this.socket.emit('startNow', () => {});
  }

  leave() {
    this.socket.emit('leave');
  }

  // Eingabe vormerken. Gesendet wird gesammelt mit flushInputs() (einmal pro Bild).
  sendInput(input) {
    this.batcher.add(input);
  }

  // Alle Eingaben dieses Bilds in einer Nachricht senden. Früher ging jede Eingabe einzeln als
  // "volatile" raus: Kamen zwei im selben Bild (unter 30 FPS oder nach einem Hänger), verwarf
  // Socket.IO die zweite, weil die Verbindung bis zum nächsten Tick als belegt gilt.
  flushInputs() {
    const out = this.batcher.take();
    if (!out || !this.socket.connected) return;
    // Mit Schuss: zuverlässig. Sonst darf die Nachricht bei Stau entfallen, die nächste
    // wiederholt die letzten Eingaben (der Server verwirft Doppelte anhand der Nummer).
    if (out.reliable) this.socket.emit('inputs', out.list);
    else this.socket.volatile.emit('inputs', out.list);
  }

  // Ping messen: Der Server bestätigt sofort, die Antwortzeit ist die Rundlaufzeit.
  ping() {
    return new Promise((resolve) => {
      if (!this.socket.connected) {
        resolve(null);
        return;
      }
      const t0 = performance.now();
      const timer = setTimeout(() => resolve(null), 5000);
      this.socket.emit('netPing', () => {
        clearTimeout(timer);
        resolve(performance.now() - t0);
      });
    });
  }
}

// Sammelt Eingaben bis zum Senden. Jede Nachricht enthält die neuen Eingaben und zur Sicherheit
// die letzten bereits gesendeten noch einmal (falls eine Nachricht bei Stau verworfen wurde).
export const INPUT_REPEAT = 3;
export const INPUT_BATCH_MAX = 10;

export class InputBatcher {
  constructor() {
    this.fresh = [];
    this.recent = [];
  }

  add(input) {
    this.fresh.push(input);
  }

  take() {
    if (!this.fresh.length) return null;
    const reliable = this.fresh.some((i) => i.k & KEY.FIRE);
    let list = [...this.recent, ...this.fresh];
    if (list.length > INPUT_BATCH_MAX) list = list.slice(-INPUT_BATCH_MAX);
    this.recent = list.slice(-INPUT_REPEAT);
    this.fresh = [];
    return { list, reliable };
  }

  reset() {
    this.fresh = [];
    this.recent = [];
  }
}

// Zufälliger Geräteschlüssel: bindet den gewählten Spielernamen an diesen Browser (Ranglistenschutz).
function deviceKey() {
  let key = localStorage.getItem('kumo.key');
  if (!/^[a-f0-9]{32,64}$/.test(key || '')) {
    const bytes = new Uint8Array(20);
    crypto.getRandomValues(bytes);
    key = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem('kumo.key', key);
  }
  return key;
}
