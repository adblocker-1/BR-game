// Tastatur, Maus, Pointer Lock und Controller (Gamepad-API).
import { KEY, MAX_PITCH } from '../../shared/constants.js';
import { Keybinds, isPadCode } from './keybinds.js';
import { padLook, padMoveBits, stickDeadzone, PAD_TRIGGER_ON } from './padMath.js';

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
    this.meleeLatch = false; // Katana-Hieb (eigene Taste): ebenso ein Eingabepaket mit KEY.MELEE
    this.seatLatch = false; // Platz im Fahrzeug wechseln: ein Tastendruck = ein Eingabepaket mit KEY.SEAT
    this.reloadLatch = false; // Nachladen: ebenso ein Eingabepaket mit KEY.RELOAD
    this.lastLookAt = 0; // Zeitpunkt der letzten Kamerabewegung (Fahrzeugkamera folgt sonst von selbst)
    this.fireLatch = false; // kurzer Klick zwischen zwei Eingabepaketen soll trotzdem schießen
    this.jumpLatch = false; // ebenso ein kurzer Sprungtipp (wichtig für den Doppelsprung)
    this.abilityLatch = false; // Fähigkeit: ein kurzer Druck kommt sicher beim Server an
    this.fragLatch = false; // kurzer Druck auf die Granatentaste wirft trotzdem
    this.smokeLatch = false;
    this.slotRequest = -1;
    this.healRequest = -1; // Heil-Item (Taste Q, 5, 6, 7), siehe takeHealRequest
    this.wheel = 0;
    this.lookScale = 1; // im Zielfernrohr langsamer umsehen, passend zur Vergrößerung
    this.enabled = false;
    this.mapOpen = false; // große Karte offen: kein Schießen und Zielen, Klick klappt sie zu
    this.typing = false; // Chatzeile offen: keine Spieltasten
    this.listeners = { lockchange: [], tab: [], click: [], map: [], ping: [], chat: [], pause: [] };
    // Controller: Steuerung ohne Pointer Lock (padCaptured), Sticks, Empfindlichkeit, Vibration
    this.padCaptured = false;
    this.padDown = new Set(); // gerade gedrückte Controller-Knöpfe („Pad0“ …)
    this.padMove = { x: 0, y: 0 }; // linker Stick nach Totzone
    this.padSprint = false; // Sprint per Klick auf den linken Stick (bleibt an, bis der Stick losgelassen wird)
    this.padSens = Number(localStorage.getItem('kumo.padSens')) || 1;
    this.padInvert = localStorage.getItem('kumo.padInvert') === 'on';
    this.padVibrate = localStorage.getItem('kumo.padVibrate') !== 'off';
    this.padId = '';

    window.addEventListener('keydown', (e) => {
      this.binds.setDevice('kbm');
      this.onKey(e, true);
    });
    window.addEventListener('keyup', (e) => this.onKey(e, false));
    window.addEventListener('blur', () => this.reset());
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      const s = 0.0022 * this.sensitivity * this.lookScale;
      if (e.movementX || e.movementY) {
        this.lastLookAt = performance.now();
        if (Math.abs(e.movementX) + Math.abs(e.movementY) > 2) this.binds.setDevice('kbm');
      }
      this.yaw -= e.movementX * s;
      this.pitch -= e.movementY * s;
      this.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.pitch));
    });
    document.addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      this.binds.setDevice('kbm');
      this.press(`Mouse${e.button}`, true, false);
      this.emit('click', e);
    });
    document.addEventListener('mouseup', (e) => {
      this.press(`Mouse${e.button}`, false, false);
    });
    // Rechtsklick soll im Spiel kein Kontextmenü öffnen (z. B. wenn er belegt ist)
    canvas.addEventListener?.('contextmenu', (e) => e.preventDefault());
    document.addEventListener('wheel', (e) => {
      if (!this.locked) return;
      this.wheel += Math.sign(e.deltaY);
    }, { passive: true });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas;
      if (this.locked) this.padCaptured = false; // Maus übernimmt, Controller bleibt trotzdem nutzbar
      if (!this.captured) this.reset();
      this.emit('lockchange', this.captured);
    });
    document.addEventListener('pointerlockerror', () => this.emit('lockchange', false));
  }

  // Steuert man gerade das Spiel? (Maus eingefangen oder Controller aktiv)
  get captured() {
    return this.locked || this.padCaptured;
  }

  reset() {
    this.keys.clear();
    this.padSprint = false;
    this.typing = false;
    this.useLatch = false;
    this.vehicleLatch = false;
    this.meleeLatch = false;
    this.seatLatch = false;
    this.reloadLatch = false;
    this.fireLatch = false;
    this.jumpLatch = false;
    this.fragLatch = false;
    this.smokeLatch = false;
    this.slotRequest = -1;
    this.healRequest = -1;
    this.wheel = 0;
    this.emit('tab', false);
  }

  // Chatzeile öffnen: gehaltene Tasten loslassen (ihr Loslassen käme sonst nie an), bis endTyping keine Spieltasten
  beginTyping() {
    this.keys.clear();
    this.fireLatch = false;
    this.jumpLatch = false;
    this.fragLatch = false;
    this.smokeLatch = false;
    this.emit('tab', false);
    this.typing = true;
  }

  endTyping() {
    this.typing = false;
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

  // Zielfernrohr gewünscht? (Taste gehalten)
  get aiming() {
    return this.captured && !this.mapOpen && this.binds.held('aim', this.keys);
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
    try {
      const r = this.canvas.requestPointerLock();
      if (r && typeof r.then === 'function') await r;
      return true;
    } catch {
      return false;
    }
  }

  exitLock() {
    const was = this.padCaptured;
    this.padCaptured = false;
    this.reset();
    if (document.pointerLockElement) document.exitPointerLock();
    else if (was) this.emit('lockchange', false);
  }

  // Controller übernimmt die Steuerung (ohne Maus): Start-Knopf oder A auf dem Pausenbild
  capturePad() {
    if (this.padCaptured || !this.enabled) return;
    this.padCaptured = true;
    this.emit('lockchange', true);
  }

  // Pause per Controller: Steuerung freigeben (wie Esc mit der Maus)
  releasePad() {
    if (!this.captured) return;
    this.exitLock();
  }

  setPadSensitivity(v) {
    this.padSens = v;
    localStorage.setItem('kumo.padSens', String(v));
  }

  setPadInvert(on) {
    this.padInvert = !!on;
    localStorage.setItem('kumo.padInvert', on ? 'on' : 'off');
  }

  setPadVibrate(on) {
    this.padVibrate = !!on;
    localStorage.setItem('kumo.padVibrate', on ? 'on' : 'off');
  }

  // Erster angeschlossener Controller (bevorzugt der zuletzt benutzte)
  findPad() {
    const pads = globalThis.navigator?.getGamepads?.() || [];
    let first = null;
    for (const gp of pads) {
      if (!gp || !gp.connected) continue;
      if (gp.id === this.padId) return gp;
      first ??= gp;
    }
    return first;
  }

  // Controller abfragen (jedes Bild, solange das Spiel läuft): Knöpfe wie Tasten, linker Stick = Laufen,
  // rechter Stick = Umsehen. dt in Sekunden (Echtzeit).
  pollPad(dt) {
    const gp = this.findPad();
    if (!gp) {
      if (this.padDown.size) for (const c of this.padDown) this.press(c, false, false);
      this.padDown = new Set();
      this.padMove = { x: 0, y: 0 };
      return;
    }
    const now = new Set();
    gp.buttons.forEach((b, i) => {
      if (i > 16) return;
      const value = typeof b === 'number' ? b : b.value;
      const on = (typeof b === 'object' && b.pressed && i !== 6 && i !== 7) || value > (i === 6 || i === 7 ? PAD_TRIGGER_ON : 0.5);
      if (on) now.add(`Pad${i}`);
    });
    const ax = gp.axes || [];
    const left = stickDeadzone(ax[0] || 0, ax[1] || 0);
    const right = stickDeadzone(ax[2] || 0, ax[3] || 0);
    const busy = now.size > 0 || left.x || left.y || right.x || right.y;
    if (busy) {
      this.padId = gp.id;
      this.binds.setDevice('pad');
    }
    const fresh = [...now].filter((c) => !this.padDown.has(c));
    // Start/Menü: Pause bzw. weiter
    if (fresh.includes('Pad9')) {
      if (this.captured) this.releasePad();
      else this.emit('pause', 'resume');
    }
    if (!this.enabled || !this.captured) {
      // Pausiert oder im Menü: Knöpfe gehören der Menüsteuerung, nicht dem Spiel
      for (const c of this.padDown) if (this.keys.has(c)) this.press(c, false, false);
      this.padDown = now;
      this.padMove = { x: 0, y: 0 };
      return;
    }
    for (const c of fresh) if (c !== 'Pad9') this.press(c, true, false);
    for (const c of this.padDown) if (!now.has(c)) this.press(c, false, false);
    this.padDown = now;
    this.padMove = left;
    if (Math.hypot(left.x, left.y) < 0.3) this.padSprint = false;
    if (right.x || right.y) {
      const look = padLook(right.x, right.y, dt, this.padSens * this.lookScale);
      this.yaw -= look.yaw;
      this.pitch -= look.pitch * (this.padInvert ? -1 : 1);
      this.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.pitch));
      this.lastLookAt = performance.now();
    }
  }

  // Kurzes Rütteln (Schuss, Treffer), wenn der Controller es kann und es nicht abgeschaltet ist
  rumble(strong, weak, ms) {
    if (!this.padVibrate || this.binds.device !== 'pad') return;
    const act = this.findPad()?.vibrationActuator;
    try {
      act?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak })?.catch?.(() => {});
    } catch { /* Controller ohne Vibration */ }
  }

  onKey(e, down) {
    if (!this.enabled || !this.captured) return;
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    const code = e.code;
    // Tab, Leertaste, Pfeiltasten usw. sollen die Seite nicht scrollen oder den Fokus wechseln
    if (this.binds.actionFor(code) || ['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) e.preventDefault();
    this.press(code, down, e.repeat);
  }

  // Gemeinsamer Weg für Tasten und Maustasten (Code z. B. „KeyW“ oder „Mouse0“)
  press(code, down, repeat) {
    if (this.typing) return;
    const action = this.binds.actionFor(code);
    // Markieren und Chat lösen nur ein Ereignis aus, sie sind keine gehaltenen Tasten für den Server
    if (action === 'ping' || action === 'chat') {
      if (down && !repeat && !this.mapOpen) this.emit(action);
      return;
    }
    // Offene Karte: Schießen oder Zielen klappt sie zu, der Klick selbst löst keinen Schuss aus
    if (down && this.mapOpen && (action === 'fire' || action === 'aim')) {
      if (!repeat) this.emit('map');
      return;
    }
    if (down) {
      // Controller: Schießen oder Springen wechselt beim Zuschauen die Figur bzw. überspringt die Killcam (wie ein Klick)
      if (!repeat && isPadCode(code) && (action === 'fire' || action === 'jump')) this.emit('click', null);
      if (action === 'scores' && !repeat) this.emit('tab', true);
      if (action === 'use' && !repeat) this.useLatch = true;
      if (action === 'vehicle' && !repeat) this.vehicleLatch = true;
      if (action === 'melee' && !repeat) this.meleeLatch = true;
      if (action === 'seat' && !repeat) this.seatLatch = true;
      if (action === 'reload' && !repeat) this.reloadLatch = true;
      if (action === 'fire' && !repeat) this.fireLatch = true;
      if (action === 'jump' && !repeat) this.jumpLatch = true;
      if (action === 'ability' && !repeat) this.abilityLatch = true;
      // Granate: auch ein ganz kurzer Tastendruck kommt als „halten, dann loslassen“ beim Server an
      if (action === 'frag' && !repeat) this.fragLatch = true;
      if (action === 'smoke' && !repeat) this.smokeLatch = true;
      // Heil-Items: -2 = automatisch wählen (Q), sonst Index (Verband, Medikit, Schildtrank)
      if (!repeat && action === 'heal') this.healRequest = -2;
      if (!repeat && action === 'bandage') this.healRequest = 0;
      if (!repeat && action === 'medkit') this.healRequest = 1;
      if (!repeat && action === 'potion') this.healRequest = 2;
      if (action === 'slot1') this.slotRequest = 0;
      if (action === 'slot2') this.slotRequest = 1;
      if (action === 'slot3') this.slotRequest = 2;
      if (action === 'slot4') this.slotRequest = 3;
      if (action === 'nextWeapon' && !repeat) this.wheel += 1;
      if (action === 'prevWeapon' && !repeat) this.wheel -= 1;
      // Controller: Klick auf den linken Stick schaltet Sprinten ein (bis der Stick losgelassen wird)
      if (action === 'sprint' && isPadCode(code) && !repeat) this.padSprint = !this.padSprint;
      if (action === 'map' && !repeat) this.emit('map');
      this.keys.add(code);
    } else {
      if (action === 'scores' && this.keys.has(code)) this.emit('tab', false);
      this.keys.delete(code);
    }
  }

  // Tastenbits für das nächste Eingabepaket
  sample() {
    if (!this.captured) {
      this.useLatch = false;
      this.vehicleLatch = false;
      this.meleeLatch = false;
      this.seatLatch = false;
      this.reloadLatch = false;
      this.fireLatch = false;
      this.jumpLatch = false;
      this.abilityLatch = false;
      this.fragLatch = false;
      this.smokeLatch = false;
      return 0;
    }
    const k = this.keys;
    const b = this.binds;
    let bits = 0;
    if (b.held('fwd', k)) bits |= KEY.FWD;
    if (b.held('back', k)) bits |= KEY.BACK;
    if (b.held('left', k)) bits |= KEY.LEFT;
    if (b.held('right', k)) bits |= KEY.RIGHT;
    bits |= padMoveBits(this.padMove.x, this.padMove.y);
    if (b.held('jump', k) || this.jumpLatch) bits |= KEY.JUMP;
    this.jumpLatch = false;
    if (b.held('ability', k) || this.abilityLatch) bits |= KEY.ABILITY;
    this.abilityLatch = false;
    if (b.held('sprint', k) || (this.padSprint && (bits & (KEY.FWD | KEY.BACK | KEY.LEFT | KEY.RIGHT)))) bits |= KEY.SPRINT;
    if (b.held('crouch', k)) bits |= KEY.CROUCH; // Ducken (im Sprint: Slide)
    if (!this.mapOpen && (b.held('fire', k) || this.fireLatch)) bits |= KEY.FIRE;
    if (this.aiming) bits |= KEY.AIM; // Server: weniger Streuung beim Zielen
    this.fireLatch = false;
    if (this.useLatch) {
      bits |= KEY.USE;
      this.useLatch = false;
    }
    if (this.vehicleLatch) {
      bits |= KEY.VEHICLE;
      this.vehicleLatch = false;
    }
    if (this.meleeLatch) {
      bits |= KEY.MELEE;
      this.meleeLatch = false;
    }
    if (this.seatLatch) {
      bits |= KEY.SEAT;
      this.seatLatch = false;
    }
    if (this.reloadLatch) {
      bits |= KEY.RELOAD;
      this.reloadLatch = false;
    }
    if (b.held('frag', k) || this.fragLatch) bits |= KEY.FRAG;
    if (b.held('smoke', k) || this.smokeLatch) bits |= KEY.SMOKE;
    this.fragLatch = false;
    this.smokeLatch = false;
    return bits;
  }

  // Gewünschtes Heil-Item seit dem letzten Abruf (-1 = keins, -2 = automatisch)
  takeHealRequest() {
    const r = this.healRequest;
    this.healRequest = -1;
    return r;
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
