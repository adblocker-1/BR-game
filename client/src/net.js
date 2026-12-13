// Socket.IO-Verbindung. Ohne URL verbindet sich der Client mit dem Server, der die Seite ausgeliefert hat
// (in der Produktion derselbe Node-Server; in der Entwicklung leitet Vite /socket.io weiter).
import { io } from 'socket.io-client';
import { PROTOCOL_VERSION } from '../../shared/constants.js';

export class Net {
  constructor() {
    this.socket = io({ transports: ['websocket', 'polling'], reconnectionDelayMax: 4000 });
    this.handlers = new Map();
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
    return new Promise((resolve) => {
      if (!this.socket.connected) {
        resolve({ ok: false, error: 'Keine Verbindung zum Server. Läuft der Server und ist die Adresse richtig?' });
        return;
      }
      const timer = setTimeout(() => resolve({ ok: false, error: 'Zeitüberschreitung beim Beitreten.' }), 6000);
      this.socket.emit('join', { ...payload, protocol: PROTOCOL_VERSION }, (res) => {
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

  sendInput(input) {
    if (this.socket.connected) this.socket.volatile.emit('input', input);
  }
}
