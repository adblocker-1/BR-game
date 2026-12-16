// Touch-Steuerung für Handy und Tablet: Joystick links, Kamera rechts, Aktionstasten.
// Erzeugt dieselben Tastenbits wie Tastatur und Maus; der Server merkt keinen Unterschied.
import { KEY, MAX_PITCH } from '../../shared/constants.js';

const JOY_RADIUS = 60; // px, Auslenkung bis zum Rand der Basis
const DEAD_ZONE = 0.18;
const AXIS = 0.38; // ab diesem Anteil zählt eine Richtung (8 Richtungen)
const SPRINT_AT = 0.92; // Joystick fast ganz nach vorn = sprinten
const LOOK_SPEED = 0.0052; // rad pro Pixel bei Empfindlichkeit 1

// Touch als Hauptbedienung? Geräte mit Maus und Touchscreen (Laptops) bleiben bei der Maus.
export function detectTouch() {
  const coarse = window.matchMedia?.('(pointer: coarse)').matches;
  const fine = window.matchMedia?.('(any-pointer: fine)').matches && window.matchMedia?.('(hover: hover)').matches;
  return !!coarse && !fine || (navigator.maxTouchPoints > 0 && !fine);
}

// Joystick-Auslenkung (x rechts, y unten, Länge ≤ 1) → Bewegungsbits in 8 Richtungen.
// Fast ganz nach vorn gedrückt wird gesprintet, außer am offenen Schirm (dort hieße Shift „sinken“).
// Im freien Fall heißt ganz nach vorn: Sturzflug (gliding ist dann false).
export function stickBits(x, y, gliding = false) {
  const len = Math.hypot(x, y);
  if (len <= DEAD_ZONE) return 0;
  const nx = x / len;
  const ny = y / len;
  let bits = 0;
  if (ny < -AXIS) bits |= KEY.FWD;
  if (ny > AXIS) bits |= KEY.BACK;
  if (nx < -AXIS) bits |= KEY.LEFT;
  if (nx > AXIS) bits |= KEY.RIGHT;
  if (!gliding && len >= SPRINT_AT && ny < -0.7) bits |= KEY.SPRINT;
  return bits;
}

export class TouchControls {
  constructor(input, root) {
    this.input = input;
    this.root = root;
    this.joy = root.querySelector('.joy');
    this.knob = this.joy.querySelector('i');
    this.moveId = null;
    this.lookId = null;
    this.fireLookId = null;
    this.origin = { x: 0, y: 0 };
    this.vec = { x: 0, y: 0 };
    this.held = new Set(); // gehaltene Aktionstasten: fire, fire2, jump, crouch
    this.last = new Map(); // letzte Position je Finger (Kamera)
    this.context = { riding: false, gliding: false, driving: false, canDrive: false };

    const zoneMove = root.querySelector('.zone-move');
    const zoneLook = root.querySelector('.zone-look');
    zoneMove.addEventListener('pointerdown', (e) => this.startMove(e));
    zoneLook.addEventListener('pointerdown', (e) => this.startLook(e));
    for (const btn of root.querySelectorAll('[data-hold]')) {
      btn.addEventListener('pointerdown', (e) => this.press(e, btn));
    }
    root.querySelector('[data-act="use"]').addEventListener('pointerdown', (e) => {
      e.preventDefault();
      input.useLatch = true;
      this.flash(e.currentTarget);
    });
    // Ein- und Aussteigen (nur sichtbar neben einem freien Fahrzeug oder am Steuer)
    root.querySelector('[data-act="vehicle"]')?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      input.vehicleLatch = true;
      this.flash(e.currentTarget);
    });
    // Zielfernrohr: Antippen schaltet ein und aus (Halten wäre neben Zielen und Feuern zu fummelig)
    this.aimBtn = root.querySelector('[data-act="aim"]');
    this.aimBtn?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      input.aimToggle = !input.aimToggle;
    });
    window.addEventListener('pointermove', (e) => this.move(e), { passive: false });
    window.addEventListener('resize', () => this.restJoystick());
    this.restJoystick();
    window.addEventListener('pointerup', (e) => this.release(e));
    window.addEventListener('pointercancel', (e) => this.release(e));
    // Langes Drücken öffnet sonst Kontextmenüs oder markiert Text
    root.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // ---------- Bewegung ----------

  // Ruhestellung links unten: zeigt, wo der Daumen hingehört
  restJoystick() {
    if (this.moveId !== null) return;
    const x = 34 + JOY_RADIUS;
    const y = window.innerHeight - 26 - JOY_RADIUS;
    this.joy.style.transform = `translate(${x - JOY_RADIUS}px, ${y - JOY_RADIUS}px)`;
    this.joy.classList.add('idle');
  }

  startMove(e) {
    e.preventDefault();
    if (this.moveId !== null) return;
    this.moveId = e.pointerId;
    // Basis vollständig im Bild halten
    const r = JOY_RADIUS + 8;
    this.origin.x = Math.max(r, Math.min(window.innerWidth - r, e.clientX));
    this.origin.y = Math.max(r, Math.min(window.innerHeight - r, e.clientY));
    this.vec.x = this.vec.y = 0;
    this.joy.style.transform = `translate(${this.origin.x - JOY_RADIUS}px, ${this.origin.y - JOY_RADIUS}px)`;
    this.joy.classList.remove('idle');
    this.joy.classList.add('on');
    this.updateKnob(e.clientX, e.clientY);
  }

  updateKnob(x, y) {
    let dx = (x - this.origin.x) / JOY_RADIUS;
    let dy = (y - this.origin.y) / JOY_RADIUS;
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      dx /= len;
      dy /= len;
    }
    this.vec.x = dx;
    this.vec.y = dy;
    this.knob.style.transform = `translate(${dx * JOY_RADIUS}px, ${dy * JOY_RADIUS}px)`;
    this.joy.classList.toggle('sprint', this.sprinting());
  }

  sprinting() {
    return (stickBits(this.vec.x, this.vec.y, this.context.gliding && !this.context.freefall) & KEY.SPRINT) !== 0;
  }

  // ---------- Kamera ----------

  startLook(e) {
    e.preventDefault();
    if (!this.input.locked) return;
    // Beim Zuschauen wechselt ein Tippen zur nächsten Person
    this.input.emit('click', e);
    if (this.lookId !== null) return;
    this.lookId = e.pointerId;
    this.last.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }

  look(dx, dy) {
    const s = LOOK_SPEED * this.input.sensitivity * this.input.lookScale;
    const input = this.input;
    if (dx || dy) input.lastLookAt = performance.now();
    input.yaw -= dx * s;
    input.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, input.pitch - dy * s));
  }

  // ---------- Tasten ----------

  press(e, btn) {
    e.preventDefault();
    const name = btn.dataset.hold;
    this.held.add(name);
    btn.classList.add('down');
    btn.dataset.pointer = String(e.pointerId);
    // Bedeutung beim Drücken festhalten: im Gleitflug „Sinken“ bis zum Loslassen, sonst „Ducken“.
    // Sonst wechselt die Taste bei der vorhergesagten Landung und Client und Server laufen auseinander.
    if (name === 'crouch') this.crouchAsSink = this.context.gliding;
    // Kurzes Antippen zwischen zwei Eingabepaketen soll trotzdem schießen
    if (name === 'fire' || name === 'fire2') this.fireLatch = true;
    if (name === 'jump') this.jumpLatch = true; // kurzer Tipp zählt (Doppelsprung)
    // Mit der Feuertaste lässt sich gleichzeitig zielen
    if (name === 'fire' && this.fireLookId === null) {
      this.fireLookId = e.pointerId;
      this.last.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
  }

  flash(btn) {
    btn.classList.add('down');
    setTimeout(() => btn.classList.remove('down'), 140);
  }

  move(e) {
    if (e.pointerId === this.moveId) {
      e.preventDefault();
      this.updateKnob(e.clientX, e.clientY);
      return;
    }
    if (e.pointerId === this.lookId || e.pointerId === this.fireLookId) {
      e.preventDefault();
      const p = this.last.get(e.pointerId);
      if (!p) return;
      this.look(e.clientX - p.x, e.clientY - p.y);
      p.x = e.clientX;
      p.y = e.clientY;
    }
  }

  release(e) {
    const id = e.pointerId;
    if (id === this.moveId) {
      this.moveId = null;
      this.vec.x = this.vec.y = 0;
      this.joy.classList.remove('on', 'sprint');
      this.knob.style.transform = '';
      this.restJoystick();
    }
    if (id === this.lookId) this.lookId = null;
    if (id === this.fireLookId) this.fireLookId = null;
    this.last.delete(id);
    for (const btn of this.root.querySelectorAll('[data-hold].down')) {
      if (btn.dataset.pointer !== String(id)) continue;
      btn.classList.remove('down');
      this.held.delete(btn.dataset.hold);
    }
  }

  reset() {
    this.moveId = this.lookId = this.fireLookId = null;
    this.vec.x = this.vec.y = 0;
    this.held.clear();
    this.fireLatch = false;
    this.jumpLatch = false;
    this.last.clear();
    this.joy.classList.remove('on', 'sprint');
    this.knob.style.transform = '';
    this.restJoystick();
    for (const btn of this.root.querySelectorAll('.down')) btn.classList.remove('down');
  }

  // Spielzustand für die passenden Tasten: Drache, Gleitflug, Boden, Aufnehmen möglich
  // useLabel: Beschriftung der Aufnehmen-Taste („Nehmen“ oder „Helfen“ zum Wiederbeleben); downed: niedergeschlagen (nur kriechen)
  setContext({ riding, gliding, freefall = false, canUse, alive, canScope = false, scoped = false, driving = false, canDrive = false, useLabel = 'Nehmen', downed = false }) {
    const c = this.context;
    if (c.riding === riding && c.gliding === gliding && c.freefall === freefall && c.canUse === canUse && c.alive === alive && c.canScope === canScope && c.scoped === scoped
      && c.driving === driving && c.canDrive === canDrive && c.useLabel === useLabel && c.downed === downed) return;
    c.useLabel = useLabel;
    c.downed = downed;
    const useBtn = this.root.querySelector('[data-act="use"]');
    if (useBtn) {
      useBtn.querySelector('span').textContent = useLabel;
      useBtn.setAttribute('aria-label', useLabel === 'Nehmen' ? 'Waffe aufnehmen' : 'Teammitglied wiederbeleben');
    }
    this.root.classList.toggle('downed', downed && alive);
    c.driving = driving;
    c.canDrive = canDrive;
    c.riding = riding;
    c.gliding = gliding;
    c.freefall = freefall;
    c.canUse = canUse;
    c.alive = alive;
    c.canScope = canScope;
    c.scoped = scoped;
    const cl = this.root.classList;
    cl.toggle('can-scope', canScope);
    this.aimBtn?.classList.toggle('on', scoped);
    cl.toggle('riding', riding);
    cl.toggle('gliding', gliding && !riding);
    cl.toggle('freefall', freefall && gliding && !riding); // freier Fall: Sprungtaste öffnet den Fallschirm
    cl.toggle('can-use', !!canUse);
    cl.toggle('dead', !alive);
    cl.toggle('driving', driving && alive);
    cl.toggle('can-drive', canDrive && alive);
  }

  // Tastenbits wie bei der Tastatur
  bits() {
    let bits = stickBits(this.vec.x, this.vec.y, this.context.gliding && !this.context.freefall);
    const h = this.held;
    if (h.has('fire') || h.has('fire2') || this.fireLatch) bits |= KEY.FIRE;
    this.fireLatch = false;
    if (h.has('jump') || this.jumpLatch) bits |= KEY.JUMP;
    this.jumpLatch = false;
    // Im Gleitflug wird die Ducken-Taste zu „Sinken“ (wie Shift)
    if (h.has('crouch')) bits |= this.crouchAsSink ? KEY.SPRINT : KEY.CROUCH;
    return bits;
  }
}
