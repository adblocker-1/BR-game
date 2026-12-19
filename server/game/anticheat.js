// Anti-Cheat auf dem Server (1.49.0).
//
// Was ohnehin nicht geht, weil der Server alles selbst rechnet: Position, Tempo, Sprunghöhe, Feuerrate,
// Munition, Schaden und Treffer (Strahl gegen Welt und Figuren) bestimmt der Server aus den Tasten.
// Gegner hinter Wänden werden gar nicht erst übertragen (Room.canSee).
//
// Was ein Betrüger noch versuchen kann, und was hier geprüft wird:
//  1. Tempo: mehr Eingabepakete schicken als die Uhr erlaubt (jedes Paket = ein Simulationsschritt).
//     Gezählt wird über die ganze Partie, damit Netzstaus (viele Pakete auf einmal) nicht auffallen.
//     Überschreitung = Rauswurf aus der Partie.
//  2. Zielhilfe (Aimbot): Trefferquote bei Schüssen auf Gegner in 20–250 m, Kopftrefferquote ab 20 m und
//     „Schnappen“ (Blick springt in einem Schritt um ≥ 40° und trifft sofort einen entfernten Gegner).
//     Ein Merkmal = Partie zählt für diese Person nicht (keine XP, Rangliste, Ranked, Aufgaben).
//     Zwei Merkmale = Rauswurf.
//  3. Sicherheitsnetz: Positionssprünge über 60 m/s außerhalb von Fahrzeug, Drache und Fall werden nur
//     protokolliert (sie wären ein Fehler im Spiel, kein Betrug, weil der Server die Position rechnet).
//
// Alle Grenzen sind bewusst großzügig: Lieber einen Betrüger übersehen als einen ehrlichen Menschen bestrafen.
import { TICK_RATE } from '../../shared/constants.js';

export const AC = {
  // Tempo: erlaubt sind TICK_RATE Pakete/s × RATE_FACTOR plus RATE_SLACK Pakete Vorlauf
  RATE_FACTOR: 1.15,
  RATE_SLACK: 60,
  RATE_MIN_SECONDS: 8, // erst nach so vielen Sekunden urteilen
  // Trefferquote: nur Schüsse mit einem Gegner im Kegel (ENGAGE_CONE) in ENGAGE_MIN–ENGAGE_MAX Metern
  ENGAGE_CONE: (6 * Math.PI) / 180,
  ENGAGE_MIN: 20,
  ENGAGE_MAX: 250,
  ACC_MIN_SHOTS: 60,
  ACC_LIMIT: 0.9,
  // Kopftreffer ab FAR Metern
  FAR: 20,
  HEAD_MIN_HITS: 30,
  HEAD_LIMIT: 0.75,
  // Schnappen: Blicksprung ≥ SNAP_ANGLE zwischen zwei Eingaben, Treffer höchstens SNAP_WINDOW s danach
  SNAP_ANGLE: (40 * Math.PI) / 180,
  SNAP_WINDOW: 0.1,
  SNAP_MIN: 8,
  SNAP_SHARE: 0.35,
  // Sicherheitsnetz Positionssprung (m/s)
  TELEPORT_SPEED: 60,
};

export const AC_MODES = ['on', 'log', 'off'];

const REASONS = {
  rate: 'Speed hack (too many inputs)',
  accuracy: 'Aim assistance (accuracy)',
  headshots: 'Aim assistance (headshot rate)',
  snap: 'Aim assistance (snapping onto targets)',
};

function angleDiff(a, b) {
  let d = Math.abs(a - b) % (Math.PI * 2);
  if (d > Math.PI) d = Math.PI * 2 - d;
  return d;
}

export function freshStats() {
  return {
    t0: null, inputs: 0, // Tempo
    engShots: 0, engHits: 0, // Trefferquote
    farHits: 0, farHeads: 0, // Kopftreffer
    snapHits: 0, lastSnapAt: -Infinity, lastYaw: null, lastPitch: null, // Schnappen
    shotHit: false, shotEngaged: false,
    teleports: 0, lastPos: null,
    flags: new Set(), kicked: false,
  };
}

export class AntiCheat {
  /**
   * @param {object} o
   * @param {'on'|'log'|'off'} [o.mode]  on = handeln, log = nur protokollieren, off = aus
   * @param {object} [o.log]
   * @param {(p, reason: string) => void} [o.kick]  Person aus der Partie entfernen
   * @param {(p, report: object) => void} [o.report] Befund speichern (Datenbank)
   * @param {string} [o.roomId]
   */
  constructor({ mode = 'on', log = console, kick = () => {}, report = () => {}, roomId = '' } = {}) {
    this.mode = AC_MODES.includes(mode) ? mode : 'on';
    this.log = log;
    this.kick = kick;
    this.report = report;
    this.roomId = roomId;
  }

  get enabled() {
    return this.mode !== 'off';
  }

  stats(p) {
    if (!p.ac) p.ac = freshStats();
    return p.ac;
  }

  // Ein neues (nicht doppeltes) Eingabepaket ist während der Partie angekommen. time = Partiezeit (s)
  onInput(p, time) {
    if (!this.enabled || p.isBot) return;
    const s = this.stats(p);
    if (s.t0 === null) s.t0 = time;
    s.inputs++;
    const elapsed = time - s.t0;
    if (elapsed < AC.RATE_MIN_SECONDS || s.flags.has('rate')) return;
    const allowed = elapsed * TICK_RATE * AC.RATE_FACTOR + AC.RATE_SLACK;
    if (s.inputs > allowed) this.flag(p, 'rate', { inputs: s.inputs, seconds: Math.round(elapsed * 10) / 10, perSecond: Math.round((s.inputs / elapsed) * 10) / 10 }, true);
  }

  // Eine Eingabe wird gleich angewendet: Blicksprung messen
  onLook(p, yaw, pitch, time) {
    if (!this.enabled || p.isBot) return;
    const s = this.stats(p);
    if (s.lastYaw !== null) {
      const turn = Math.hypot(angleDiff(yaw, s.lastYaw), pitch - s.lastPitch);
      if (turn >= AC.SNAP_ANGLE) s.lastSnapAt = time;
    }
    s.lastYaw = yaw;
    s.lastPitch = pitch;
  }

  // Schuss mit einer Schusswaffe (ohne Schrot und Rakete). enemies = lebende Gegner, piv/dir = Strahl
  beginShot(p, piv, dir, enemies) {
    if (!this.enabled || p.isBot) return;
    const s = this.stats(p);
    s.shotHit = false;
    s.shotEngaged = false;
    for (const q of enemies) {
      const dx = q.x - piv.x;
      const dy = q.y + 1.1 - piv.y;
      const dz = q.z - piv.z;
      const d = Math.hypot(dx, dy, dz);
      if (d < AC.ENGAGE_MIN || d > AC.ENGAGE_MAX) continue;
      const cos = (dx * dir.x + dy * dir.y + dz * dir.z) / d;
      if (cos >= Math.cos(AC.ENGAGE_CONE)) {
        s.shotEngaged = true;
        break;
      }
    }
    if (s.shotEngaged) s.engShots++;
  }

  // Treffer auf eine Figur aus beginShot (dist in m, head = Kopftreffer). time = Partiezeit
  onHit(p, dist, head, time) {
    if (!this.enabled || p.isBot) return;
    const s = this.stats(p);
    if (s.shotEngaged && !s.shotHit) s.engHits++;
    s.shotHit = true;
    if (dist >= AC.FAR) {
      s.farHits++;
      if (head) s.farHeads++;
      if (time - s.lastSnapAt <= AC.SNAP_WINDOW) s.snapHits++;
    }
  }

  // Nach dem Schuss: Merkmale prüfen
  endShot(p) {
    if (!this.enabled || p.isBot) return;
    const s = this.stats(p);
    if (!s.flags.has('accuracy') && s.engShots >= AC.ACC_MIN_SHOTS && s.engHits / s.engShots >= AC.ACC_LIMIT) {
      this.flag(p, 'accuracy', { shots: s.engShots, hits: s.engHits });
    }
    if (!s.flags.has('headshots') && s.farHits >= AC.HEAD_MIN_HITS && s.farHeads / s.farHits >= AC.HEAD_LIMIT) {
      this.flag(p, 'headshots', { hits: s.farHits, heads: s.farHeads });
    }
    if (!s.flags.has('snap') && s.snapHits >= AC.SNAP_MIN && s.snapHits / Math.max(1, s.farHits) >= AC.SNAP_SHARE) {
      this.flag(p, 'snap', { snaps: s.snapHits, hits: s.farHits });
    }
  }

  // Jeder Simulationsschritt (nur Menschen zu Fuß): Positionssprünge protokollieren. free = gerade erlaubt
  // (Fahrzeug, Drache, Fallschirm/Fall, Wiedereinstieg, Seilrutsche …)
  onMove(p, dt, free) {
    if (!this.enabled || p.isBot) return;
    const s = this.stats(p);
    const last = s.lastPos;
    s.lastPos = { x: p.x, z: p.z };
    if (!last || free || dt <= 0) return;
    const speed = Math.hypot(p.x - last.x, p.z - last.z) / dt;
    if (speed > AC.TELEPORT_SPEED) {
      s.teleports++;
      if (s.teleports <= 3) this.log.warn?.(`[Anti-Cheat] Raum ${this.roomId}: ${p.name} sprang mit ${Math.round(speed)} m/s (Server-Rechnung, kein Eingriff)`);
    }
  }

  // Merkmal festhalten; hard = sofort rauswerfen
  flag(p, kind, detail, hard = false) {
    const s = this.stats(p);
    if (s.flags.has(kind)) return;
    s.flags.add(kind);
    const aim = [...s.flags].filter((k) => k !== 'rate').length;
    const act = this.mode === 'on';
    const kick = act && !s.kicked && (hard || aim >= 2);
    const verdict = kick ? 'kicked' : act ? 'flagged' : 'logged';
    this.log.warn?.(`[Anti-Cheat] Raum ${this.roomId}: ${p.name}${p.account ? ` (Konto ${p.account.id})` : ''} – ${REASONS[kind] || kind} ${JSON.stringify(detail)} → ${verdict}`);
    try {
      this.report(p, { kind, detail, verdict });
    } catch (err) {
      this.log.error?.(`[Anti-Cheat] Befund konnte nicht gespeichert werden: ${err.message}`);
    }
    if (!act) return;
    p.cheatFlagged = true;
    if (kick) {
      s.kicked = true;
      this.kick(p, REASONS[kind] || kind);
    }
  }

  // Kurzfassung für Tests und Protokoll
  summary(p) {
    const s = this.stats(p);
    return {
      inputs: s.inputs, engShots: s.engShots, engHits: s.engHits, farHits: s.farHits, farHeads: s.farHeads,
      snapHits: s.snapHits, teleports: s.teleports, flags: [...s.flags], flagged: !!p.cheatFlagged,
    };
  }
}
