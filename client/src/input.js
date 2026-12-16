// Tastatur, Maus und Pointer Lock; auf Handy und Tablet die Touch-Steuerung.
import { KEY, MAX_PITCH } from '../../shared/constants.js';
import { TouchControls, detectTouch } from './touch.js';
import { Keybinds } from './keybinds.js';

const TOUCH_PREFS = ['auto', 'on', 'off'];

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.binds = new Keybinds();
    this.locked = false;
    this.yaw = 0;
    this.pitch = -0.1;
    this.sensitivity = Number(localStorage.getItem('kumo.sens')) || 1;
    this.useLatch = false;
    this.vehicleLatch = false; // Ein-/Aussteigen: ein Tastendruck = ein Eingabepaket mit KEY.VEHICLE
    this.lastLookAt = 0; // Zeitpunkt der letzten Kamerabewegung (Fahrzeugkamera folgt sonst von selbst)
    this.fireLatch = false; // kurzer Klick zwischen zwei Eingabepaketen soll trotzdem schießen
    this.jumpLatch = false; // ebenso ein kurzer Sprungtipp (wichtig für den Doppelsprung)
    this.slotRequest = -1;
    this.wheel = 0;
    this.aimToggle = false; // Zielfernrohr per Touch-Knopf (an/aus statt halten)
    this.lookScale = 1; // im Zielfernrohr langsamer umsehen, passend zur Vergrößerung
    this.enabled = false;
    this.listeners = { lockchange: [], tab: [], click: [], mute: [], view: [] };
    this.touch = null;
    const pref = localStorage.getItem('kumo.touch');
    this.touchPref = TOUCH_PREFS.includes(pref) ? pref : 'auto';
    this.applyTouchMode();

    window.addEventListener('keydown', (e) => this.onKey(e, true));
    window.addEventListener('keyup', (e) => this.onKey(e, false));
    window.addEventListener('blur', () => this.reset());
    document.addEventListener('mousemove', (e) => {
      if (!this.locked || this.touchMode) return;
      const s = 0.0022 * this.sensitivity * this.lookScale;
      if (e.movementX || e.movementY) this.lastLookAt = performance.now();
      this.yaw -= e.movementX * s;
      this.pitch -= e.movementY * s;
      this.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.pitch));
    });
    document.addEventListener('mousedown', (e) => {
      // Touch-Geräte senden nach jedem Tippen zusätzlich Mausereignisse
      if (!this.locked || this.touchMode) return;
      this.press(`Mouse${e.button}`, true, false);
      this.emit('click', e);
    });
    document.addEventListener('mouseup', (e) => {
      this.press(`Mouse${e.button}`, false, false);
    });
    // Rechtsklick soll im Spiel kein Kontextmenü öffnen (z. B. wenn er belegt ist)
    canvas.addEventListener?.('contextmenu', (e) => e.preventDefault());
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
    this.useLatch = false;
    this.vehicleLatch = false;
    this.fireLatch = false;
    this.jumpLatch = false;
    this.aimToggle = false;
    this.slotRequest = -1;
    this.wheel = 0;
    this.emit('tab', false);
  }

  // Feuern gedrückt? (Setzen auf false lässt alle Maustasten los, z. B. beim Ausscheiden)
  get mouseDown() {
    return this.binds.held('fire', this.keys);
  }

  set mouseDown(v) {
    if (v) return;
    this.fireLatch = false;
    for (const c of [...this.keys]) if (c.startsWith('Mouse')) this.keys.delete(c);
  }

  // Zielfernrohr gewünscht? (Taste gehalten oder Touch-Knopf eingeschaltet)
  get aiming() {
    return this.locked && (this.aimToggle || this.binds.held('aim', this.keys));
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
    // Tab, Leertaste, Pfeiltasten usw. sollen die Seite nicht scrollen oder den Fokus wechseln
    if (this.binds.actionFor(code) || ['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) e.preventDefault();
    this.press(code, down, e.repeat);
  }

  // Gemeinsamer Weg für Tasten und Maustasten (Code z. B. „KeyW“ oder „Mouse0“)
  press(code, down, repeat) {
    const action = this.binds.actionFor(code);
    if (down) {
      if (action === 'scores' && !repeat) this.emit('tab', true);
      if (action === 'use' && !repeat) this.useLatch = true;
      if (action === 'vehicle' && !repeat) this.vehicleLatch = true;
      if (action === 'fire' && !repeat) this.fireLatch = true;
      if (action === 'jump' && !repeat) this.jumpLatch = true;
      if (action === 'slot1') this.slotRequest = 0;
      if (action === 'slot2') this.slotRequest = 1;
      if (action === 'slot3') this.slotRequest = 2;
      if (action === 'slot4') this.slotRequest = 3;
      if (action === 'mute' && !repeat) this.emit('mute');
      if (action === 'view' && !repeat) this.emit('view');
      this.keys.add(code);
    } else {
      if (action === 'scores' && this.keys.has(code)) this.emit('tab', false);
      this.keys.delete(code);
    }
  }

  // Tastenbits für das nächste Eingabepaket
  sample() {
    if (!this.locked) {
      this.useLatch = false;
      this.vehicleLatch = false;
      this.fireLatch = false;
      this.jumpLatch = false;
      return 0;
    }
    const k = this.keys;
    const b = this.binds;
    let bits = 0;
    if (b.held('fwd', k)) bits |= KEY.FWD;
    if (b.held('back', k)) bits |= KEY.BACK;
    if (b.held('left', k)) bits |= KEY.LEFT;
    if (b.held('right', k)) bits |= KEY.RIGHT;
    if (b.held('jump', k) || this.jumpLatch) bits |= KEY.JUMP;
    this.jumpLatch = false;
    if (b.held('sprint', k)) bits |= KEY.SPRINT;
    if (b.held('crouch', k)) bits |= KEY.CROUCH; // Ducken (im Sprint: Slide)
    if (b.held('fire', k) || this.fireLatch) bits |= KEY.FIRE;
    if (this.aiming) bits |= KEY.AIM; // Server: weniger Streuung beim Zielen
    this.fireLatch = false;
    if (this.touchMode && this.touch) bits |= this.touch.bits();
    if (this.useLatch) {
      bits |= KEY.USE;
      this.useLatch = false;
    }
    if (this.vehicleLatch) {
      bits |= KEY.VEHICLE;
      this.vehicleLatch = false;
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
      const n = slots.length;
      for (let i = 0; i < n; i++) {
        s = (s + dir + n) % n;
        if (slots[s]) {
          req = s;
          break;
        }
      }
    }
    return req;
  }
}
