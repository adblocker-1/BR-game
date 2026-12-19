// Rechenteil der Controller-Steuerung (ohne Browser, damit testbar): Totzone, Laufrichtung, Umsehen.
import { KEY } from '../../shared/constants.js';

export const PAD_DEADZONE = 0.16; // Sticks wackeln in Ruhe oft um 0,05–0,12
export const PAD_TRIGGER_ON = 0.35; // LT/RT gelten ab gut einem Drittel als gedrückt
export const PAD_LOOK_SPEED = 3.4; // rad/s bei Vollausschlag und Empfindlichkeit 1 (≈ 195°/s)
export const PAD_PITCH_FACTOR = 0.62; // hoch/runter langsamer als seitlich
const MOVE_ON = 0.3; // ab diesem Ausschlag läuft die Figur
const DIAGONAL = 0.38; // ≈ sin 22,5°: Anteil, ab dem eine Achse zur Richtung zählt (8 Richtungen)

// Radiale Totzone: Ausschlag unter PAD_DEADZONE = 0, darüber wieder von 0 bis 1 gestreckt
export function stickDeadzone(x, y) {
  const m = Math.hypot(x, y);
  if (!(m > PAD_DEADZONE)) return { x: 0, y: 0 };
  const scaled = Math.min(1, (m - PAD_DEADZONE) / (1 - PAD_DEADZONE));
  return { x: (x / m) * scaled, y: (y / m) * scaled };
}

// Linker Stick → Tastenbits (der Server kennt nur digitale Richtungen, 8 Richtungen)
export function padMoveBits(x, y) {
  const m = Math.hypot(x, y);
  if (m < MOVE_ON) return 0;
  const nx = x / m;
  const ny = y / m;
  let bits = 0;
  if (ny < -DIAGONAL) bits |= KEY.FWD;
  if (ny > DIAGONAL) bits |= KEY.BACK;
  if (nx < -DIAGONAL) bits |= KEY.LEFT;
  if (nx > DIAGONAL) bits |= KEY.RIGHT;
  return bits;
}

// Rechter Stick → Drehung in diesem Bild. Quadratische Kennlinie: kleine Ausschläge für feines Zielen,
// Vollausschlag zum schnellen Umdrehen. scale = Empfindlichkeit × Zoomfaktor.
export function padLook(x, y, dt, scale = 1) {
  const m = Math.hypot(x, y);
  if (!m) return { yaw: 0, pitch: 0 };
  const curve = m * m;
  const speed = PAD_LOOK_SPEED * scale * Math.min(dt, 0.1);
  return { yaw: (x / m) * curve * speed, pitch: (y / m) * curve * speed * PAD_PITCH_FACTOR };
}
