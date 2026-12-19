// Menüs mit dem Controller bedienen: Steuerkreuz/linker Stick wandert zum nächsten Knopf in dieser Richtung,
// A klickt, B schließt den offenen Dialog, LB/RB wechseln Reiter, rechter Stick scrollt, ←/→ ändern Schieberegler.
import { stickDeadzone } from './padMath.js';

const FOCUSABLE = 'button, a[href], input:not([type="hidden"]), select, textarea, summary, [tabindex], .char-card, .map-card, .team-card';
const REPEAT_FIRST = 0.38; // s bis zur Wiederholung, wenn die Richtung gehalten wird
const REPEAT_NEXT = 0.13;

function visible(el) {
  if (el.disabled || el.closest('[hidden], .hidden, [inert]')) return false;
  if (el.checkVisibility && !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false;
  const r = el.getBoundingClientRect();
  return r.width > 2 && r.height > 2 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
}

// Nächstes Element in Richtung (dx, dy) von from aus (Abstand in Richtung + seitlicher Versatz zählt mehr)
export function pickNeighbour(fromRect, rects, dx, dy) {
  const cx = fromRect.left + fromRect.width / 2;
  const cy = fromRect.top + fromRect.height / 2;
  let best = -1;
  let bestScore = Infinity;
  rects.forEach((r, i) => {
    const px = r.left + r.width / 2;
    const py = r.top + r.height / 2;
    // Abstand zwischen den Kanten in Laufrichtung (überlappende Zeilen/Spalten bevorzugt)
    const primary = dx ? (dx > 0 ? r.left - (fromRect.left + fromRect.width) : fromRect.left - (r.left + r.width))
      : (dy > 0 ? r.top - (fromRect.top + fromRect.height) : fromRect.top - (r.top + r.height));
    const center = dx ? (px - cx) * dx : (py - cy) * dy;
    if (center <= 4 || primary < -Math.min(r.width, r.height, dx ? fromRect.width : fromRect.height) / 2) return;
    const side = dx ? Math.max(0, Math.abs(py - cy) - (r.height + fromRect.height) / 2) : Math.max(0, Math.abs(px - cx) - (r.width + fromRect.width) / 2);
    const score = Math.max(0, primary) + side * 3 + Math.abs(dx ? py - cy : px - cx) * 0.15;
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  });
  return best;
}

export class PadNav {
  /**
   * @param {object} o
   * @param {import('./input.js').Input} o.input
   * @param {() => boolean} o.active  Menüsteuerung gerade erlaubt (nicht im laufenden Spiel)
   * @param {() => void} [o.onIdleA]  A ohne gewähltes Element (z. B. Partie fortsetzen)
   */
  constructor({ input, active, onIdleA }) {
    this.input = input;
    this.active = active;
    this.onIdleA = onIdleA;
    this.prev = new Set();
    this.dir = null;
    this.repeatT = 0;
    this.last = performance.now();
    const loop = (now) => {
      requestAnimationFrame(loop);
      const dt = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      this.poll(dt);
    };
    requestAnimationFrame(loop);
  }

  root() {
    const dialogs = [...document.querySelectorAll('dialog[open]')];
    return dialogs[dialogs.length - 1] || document.body;
  }

  candidates() {
    const root = this.root();
    return [...root.querySelectorAll(FOCUSABLE)].filter((el) => el.tagName !== 'DIALOG' && !el.matches('[tabindex="-1"]:not(.char-card, .map-card, .team-card)') && visible(el));
  }

  focus(el) {
    if (!el) return;
    if (!el.matches('button, a[href], input, select, textarea, summary, [tabindex]')) el.setAttribute('tabindex', '-1');
    el.focus({ preventScroll: false });
    el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }

  current() {
    const el = document.activeElement;
    if (!el || el === document.body || !this.root().contains(el) || !visible(el)) return null;
    return el;
  }

  move(dx, dy) {
    const list = this.candidates();
    if (!list.length) return;
    const cur = this.current();
    if (!cur) {
      this.focus(list[0]);
      return;
    }
    // Schieberegler: links/rechts ändert den Wert
    if (dx && cur.matches('input[type="range"]')) {
      const step = Number(cur.step) || 1;
      const v = Math.min(Number(cur.max), Math.max(Number(cur.min), Number(cur.value) + dx * step));
      if (String(v) !== cur.value) {
        cur.value = String(v);
        cur.dispatchEvent(new Event('input', { bubbles: true }));
        cur.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return;
    }
    const others = list.filter((el) => el !== cur);
    const i = pickNeighbour(cur.getBoundingClientRect(), others.map((el) => el.getBoundingClientRect()), dx, dy);
    if (i >= 0) this.focus(others[i]);
  }

  press() {
    const cur = this.current();
    if (!cur) {
      if (this.onIdleA?.()) return;
      this.move(0, 1);
      return;
    }
    if (cur.matches('input[type="checkbox"], input[type="radio"]')) cur.click();
    else if (cur.matches('input, textarea, select')) cur.focus();
    else cur.click();
  }

  back() {
    const dialogs = [...document.querySelectorAll('dialog[open]')];
    const top = dialogs[dialogs.length - 1];
    if (top) {
      const ev = new Event('cancel', { cancelable: true });
      if (top.dispatchEvent(ev)) top.close();
      return;
    }
    // Aufgeklappte Kartenwahl zuklappen
    if (document.querySelector('.map-pick.open')) {
      document.getElementById('map-switch').click();
      return;
    }
    // Offenes Dropdown im Hauptmenü zuklappen
    const nav = document.querySelector('.nav-trigger[aria-expanded="true"]');
    if (nav) {
      nav.click();
      nav.focus();
      return;
    }
    document.activeElement?.blur?.();
  }

  // Reiter im offenen Dialog wechseln (LB/RB)
  tab(delta) {
    const tabs = [...this.root().querySelectorAll('[role="tab"]')].filter(visible);
    if (!tabs.length) return;
    const i = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
    const next = tabs[(Math.max(0, i) + delta + tabs.length) % tabs.length];
    next.click();
    this.focus(next);
  }

  poll(dt) {
    const gp = this.input.findPad();
    if (!gp) return;
    const now = new Set();
    gp.buttons.forEach((b, i) => { if (b.pressed || b.value > 0.5) now.add(i); });
    const fresh = (i) => now.has(i) && !this.prev.has(i);
    const ax = gp.axes || [];
    const stick = stickDeadzone(ax[0] || 0, ax[1] || 0);
    const right = stickDeadzone(ax[2] || 0, ax[3] || 0);
    const on = this.active();
    if (on && (now.size || stick.x || stick.y || right.x || right.y)) {
      this.input.binds.setDevice('pad');
      document.body.classList.add('pad-nav');
    }
    if (!on) {
      this.prev = now;
      this.dir = null;
      return;
    }
    // Richtung: Steuerkreuz oder Stick (über 0,5), mit Wiederholung beim Halten
    let dir = null;
    if (now.has(12) || stick.y < -0.5) dir = 'u';
    else if (now.has(13) || stick.y > 0.5) dir = 'd';
    else if (now.has(14) || stick.x < -0.5) dir = 'l';
    else if (now.has(15) || stick.x > 0.5) dir = 'r';
    if (dir !== this.dir) {
      this.dir = dir;
      this.repeatT = REPEAT_FIRST;
      if (dir) this.step(dir);
    } else if (dir) {
      this.repeatT -= dt;
      if (this.repeatT <= 0) {
        this.repeatT = REPEAT_NEXT;
        this.step(dir);
      }
    }
    if (fresh(0)) this.press();
    if (fresh(1)) this.back();
    if (fresh(4)) this.tab(-1);
    if (fresh(5)) this.tab(1);
    if (right.y) {
      // Scrollen: nächster scrollbarer Vorfahre des gewählten Elements (sonst der Dialog)
      let el = this.current() || this.root();
      while (el && el !== document.body && !(el.scrollHeight > el.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
      (el || document.scrollingElement)?.scrollBy?.(0, right.y * 900 * dt);
    }
    this.prev = now;
  }

  step(dir) {
    if (dir === 'u') this.move(0, -1);
    else if (dir === 'd') this.move(0, 1);
    else if (dir === 'l') this.move(-1, 0);
    else this.move(1, 0);
  }
}
