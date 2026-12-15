// Tastatur, Maus und Pointer Lock; auf Handy und Tablet die Touch-Steuerung.
import { KEY, MAX_PITCH } from '../../shared/constants.js';
import { TouchControls, detectTouch } from './touch.js';

const TOUCH_PREFS = ['auto', 'on', 'off'];

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.mouseDown = false;
    this.locked = false;
    this.yaw = 0;
    this.pitch = -0.1;
    this.sensitivity = Number(localStorage.getItem('kumo.sens')) || 1;
    this.useLatch = false;
    this.fireLatch = false; // kurzer Klick zwischen zwei Eingabepaketen soll trotzdem schießen
    this.slotRequest = -1;
    this.wheel = 0;
    this.enabled = false;
    this.listeners = { lockchange: [], tab: [], click: [], mute: [] };
    this.touch = null;
    const pref = localStorage.getItem('kumo.touch');
    this.touchPref = TOUCH_PREFS.includes(pref) ? pref : 'auto';
    this.applyTouchMode();

    window.addEventListener('keydown', (e) => this.onKey(e, true));
    window.addEventListener('keyup', (e) => this.onKey(e, false));
    window.addEventListener('blur', () => this.reset());
    document.addEventListener('mousemove', (e) => {
      if (!this.locked || this.touchMode) return;
      const s = 0.0022 * this.sensitivity;
      this.yaw -= e.movementX * s;
      this.pitch -= e.movementY * s;
      this.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.pitch));
    });
    document.addEventListener('mousedown', (e) => {
      // Touch-Geräte senden nach jedem Tippen zusätzlich Mausereignisse
      if (!this.locked || this.touchMode) return;
      if (e.button === 0) {
        this.mouseDown = true;
        this.fireLatch = true;
      }
      this.emit('click', e);
    });
    document.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDown = false;
    });
    document.addEventListener('wheel', (e) => {
      if (!this.locked || this.touchMode) return;
      this.wheel += Math.sign(e.deltaY);
    }, { passive: true });
    document.addEventListener('pointerlockchange', () => {
      if (this.touchMode) return;
      this.locked = document.pointerLockElement === this.canvas;
      if (!this.locked) this.reset();
      this.emit('lockchange', this.locked);
    });
    document.addEventListener('pointerlockerror', () => this.emit('lockchange', false));
  }

  // Touch-Steuerung an oder aus (Einstellung: automatisch, immer, nie)
  applyTouchMode() {
    this.touchMode = this.touchPref === 'on' || (this.touchPref === 'auto' && detectTouch());
    document.body?.classList.toggle('touch', this.touchMode);
    const root = this.touchMode && !this.touch && document.getElementById?.('touch-ui');
    if (root) this.touch = new TouchControls(this, root);
    if (this.locked) this.exitLock();
  }

  setTouchPref(pref) {
    if (!TOUCH_PREFS.includes(pref)) return;
    this.touchPref = pref;
    localStorage.setItem('kumo.touch', pref);
    this.applyTouchMode();
  }

  // Kurze Vibration als Rückmeldung (nur Touch-Geräte, die es unterstützen)
  vibrate(ms) {
    if (this.touchMode && this.locked && navigator.vibrate) navigator.vibrate(ms);
  }

  reset() {
    this.touch?.reset();
    this.keys.clear();
    this.mouseDown = false;
    this.useLatch = false;
    this.slotRequest = -1;
    this.wheel = 0;
    this.emit('tab', false);
  }

  on(ev, fn) {
    this.listeners[ev].push(fn);
  }

  emit(ev, arg) {
    for (const fn of this.listeners[ev]) fn(arg);
  }

  setSensitivity(v) {
    this.sensitivity = v;
    localStorage.setItem('kumo.sens', String(v));
  }

  async requestLock() {
    if (this.touchMode) {
      // Kein Pointer Lock auf Touch-Geräten: Vollbild und Querformat versuchen, Fehler still ignorieren
      const el = document.documentElement;
      try {
        if (!document.fullscreenElement && el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
        await screen.orientation?.lock?.('landscape');
      } catch { /* z. B. iPhone: kein Vollbild-API */ }
      this.locked = true;
      this.emit('lockchange', true);
      return true;
    }
    try {
      const r = this.canvas.requestPointerLock();
      if (r && typeof r.then === 'function') await r;
      return true;
    } catch {
      return false;
    }
  }

  exitLock() {
    this.reset();
    if (this.touchMode) {
      if (this.locked) {
        this.locked = false;
        this.emit('lockchange', false);
      }
      return;
    }
    if (document.pointerLockElement) document.exitPointerLock();
  }

  onKey(e, down) {
    if (!this.enabled || !this.locked) return;
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    const code = e.code;
    if (code === 'Tab') {
      e.preventDefault();
      this.emit('tab', down);
      return;
    }
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) e.preventDefault();
    if (down) {
      if (code === 'KeyE' && !e.repeat) this.useLatch = true;
      if (code === 'Digit1') this.slotRequest = 0;
      if (code === 'Digit2') this.slotRequest = 1;
      if (code === 'Digit3') this.slotRequest = 2;
      if (code === 'KeyM' && !e.repeat) this.emit('mute');
      this.keys.add(code);
    } else {
      this.keys.delete(code);
    }
  }

  // Tastenbits für das nächste Eingabepaket
  sample() {
    if (!this.locked) {
      this.useLatch = false;
      this.fireLatch = false;
      return 0;
    }
    const k = this.keys;
    let bits = 0;
    if (k.has('KeyW') || k.has('ArrowUp')) bits |= KEY.FWD;
    if (k.has('KeyS') || k.has('ArrowDown')) bits |= KEY.BACK;
    if (k.has('KeyA') || k.has('ArrowLeft')) bits |= KEY.LEFT;
    if (k.has('KeyD') || k.has('ArrowRight')) bits |= KEY.RIGHT;
    if (k.has('Space')) bits |= KEY.JUMP;
    if (k.has('ShiftLeft') || k.has('ShiftRight')) bits |= KEY.SPRINT;
    if (k.has('KeyC')) bits |= KEY.CROUCH; // Ducken (im Sprint: Slide); Strg wäre mit W = Tab schließen
    if (this.mouseDown || this.fireLatch) bits |= KEY.FIRE;
    this.fireLatch = false;
    if (this.touchMode && this.touch) bits |= this.touch.bits();
    if (this.useLatch) {
      bits |= KEY.USE;
      this.useLatch = false;
    }
    return bits;
  }

  takeSlotRequest(currentSlot, slots) {
    let req = this.slotRequest;
    this.slotRequest = -1;
    if (this.wheel !== 0 && slots) {
      const dir = this.wheel > 0 ? 1 : -1;
      this.wheel = 0;
      let s = currentSlot;
      for (let i = 0; i < 3; i++) {
        s = (s + dir + 3) % 3;
        if (slots[s]) {
          req = s;
          break;
        }
      }
    }
    return req;
  }
}
