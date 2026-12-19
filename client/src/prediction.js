// Bewegungsvorhersage für die eigene Figur (ohne Three.js, damit in Node testbar).
//
// Ablauf je Eingabe-Tick (30 Hz, wie der Server):
//   predict(): Eingabe sofort lokal mit derselben Physik (shared/world.js) anwenden und merken.
// Bei jedem Snapshot:
//   reconcile(): Serverzustand übernehmen, alle noch nicht bestätigten Eingaben erneut abspielen.
//   Weicht das Ergebnis von der bisherigen Vorhersage ab, wird der Sprung nicht sofort
//   gezeigt, sondern als Versatz (smooth) gespeichert und über decay() weich abgebaut.
// Darstellung:
//   Die Vorhersage springt nur 30-mal pro Sekunde. displayPosition() blendet deshalb zwischen
//   dem vorletzten und dem letzten Eingabe-Tick (alpha = Anteil des laufenden Ticks), sonst
//   ruckelt die eigene Figur bei 60+ Bildern pro Sekunde und die Laufanimation stolpert.
import { stepPlayer } from '../../shared/world.js';
import { TICK_DT } from '../../shared/constants.js';
import { stepVehicle, pushOutOfVehicles, VEHICLE_KINDS } from '../../shared/vehicles.js';

export const MAX_PENDING = 120; // 4 s Eingaben; ältere gelten als verloren
export const SNAP_DISTANCE = 5; // größere Korrekturen (Teleport, Respawn) sofort übernehmen
export const SMOOTH_RATE = 12; // Abbau des Korrekturversatzes pro Sekunde (exponentiell)
export const DISMOUNT_BLEND_RATE = 4; // Absprung vom Drachen: vom Sattel zur echten Position gleiten (~0,6 s statt Sprung)

export class Predictor {
  // stats: Attribute der eigenen Figur (Tempo, Sprung, Klettern, Gleiten), wie auf dem Server
  // ability: Fähigkeit der eigenen Figur (shared/abilities.js), Dash und Himmelssprung werden vorhergesagt
  constructor(world, stats = null, ability = null) {
    this.world = world;
    this.stats = stats;
    this.ability = ability;
    this.timeScale = 1; // Siegeszeitlupe: Physik läuft wie auf dem Server verlangsamt
    this.vehicles = []; // bekannte Fahrzeuge aus dem letzten Snapshot (zu Fuß wird man aus ihnen geschoben)
    this.reset();
  }

  reset() {
    this.state = null;
    this.pending = [];
    this.smooth = { x: 0, y: 0, z: 0, h: 0 };
    this.smoothRate = SMOOTH_RATE;
    this.prev = { x: 0, y: 0, z: 0, h: 0 }; // Position (und Fahrtrichtung) vor dem letzten Eingabe-Tick
  }

  savePrev() {
    this.prev.x = this.state.x;
    this.prev.y = this.state.y;
    this.prev.z = this.state.z;
    this.prev.h = this.state.drive ? this.state.drive.h : 0;
  }

  // Ein Schritt der eigenen Figur: im Fahrzeug Fahrphysik, zu Fuß Laufphysik
  step(keys, yaw) {
    const L = this.state;
    const dt = TICK_DT * this.timeScale;
    if (L.drive) {
      stepVehicle(this.world, L.drive, keys, dt);
      seat(L);
    } else if (!L.riding && !L.passenger) {
      // Mitfahrer: Position bestimmt das Fahrzeug (die Darstellung setzt die Figur auf ihren Platz)
      stepPlayer(this.world, L, keys, yaw, dt);
      if (this.vehicles.length) pushOutOfVehicles(L, this.vehicles);
    }
  }

  get ready() {
    return this.state !== null;
  }

  // Eine Eingabe lokal anwenden und für den späteren Abgleich merken
  predict(seq, keys, yaw) {
    if (!this.state) return;
    this.savePrev();
    // Auf dem Drachen bestimmt allein der Server die Position (Absprung wird mit dem nächsten Snapshot übernommen).
    // Ein- und Aussteigen entscheidet ebenfalls der Server.
    this.step(keys, yaw);
    this.pending.push({ s: seq, k: keys, y: yaw });
    if (this.pending.length > MAX_PENDING) this.pending.shift();
  }

  // Serverzustand übernehmen. me: Snapshot der eigenen Figur (s = zuletzt verarbeitete Eingabe).
  // replay = false (z. B. ausgeschieden): Serverposition ohne erneutes Abspielen übernehmen.
  // Rückgabe: true, wenn das der erste Zustand war.
  reconcile(me, replay = true) {
    if (!this.state) {
      this.state = { x: me.x, y: me.y, z: me.z, vx: me.vx, vz: me.vz, vy: me.vy, onGround: !!me.g, gliding: !!me.gl, chute: me.gl === 2 ? false : undefined, stats: this.stats, ability: this.ability, drive: null };
      applyStance(this.state, me);
      applyDrive(this.state, me);
      this.pending = this.pending.filter((p) => p.s > me.s);
      this.savePrev();
      return true;
    }
    const L = this.state;
    const bx = L.x;
    const by = L.y;
    const bz = L.z;
    const bh = L.drive ? L.drive.h : 0;
    const wasDriving = L.drive ? L.drive.id : 0;
    const wasPassenger = L.passenger ? `${L.passenger.id}:${L.passenger.seat}` : '';
    L.x = me.x;
    L.y = me.y;
    L.z = me.z;
    L.vx = me.vx;
    L.vz = me.vz;
    L.vy = me.vy;
    L.onGround = !!me.g;
    L.gliding = !!me.gl;
    L.chute = me.gl === 2 ? false : undefined; // 2 = freier Fall, der Schirm ist noch zu
    applyStance(L, me);
    applyDrive(L, me);
    this.pending = this.pending.filter((p) => p.s > me.s);
    if (replay && !L.riding && !L.passenger) for (const p of this.pending) this.step(p.k, p.y);
    const S = this.smooth;
    // Ein- oder Aussteigen, Platzwechsel: neue Lage sofort zeigen (kein Gleiten vom Sitz zur Tür)
    if ((L.drive ? L.drive.id : 0) !== wasDriving || (L.passenger ? `${L.passenger.id}:${L.passenger.seat}` : '') !== wasPassenger) {
      S.x = S.y = S.z = S.h = 0;
      this.savePrev();
      return false;
    }
    S.x += bx - L.x;
    S.y += by - L.y;
    S.z += bz - L.z;
    if (L.drive) S.h = wrap(S.h + wrap(bh - L.drive.h));
    // Die Ausgangsposition des laufenden Ticks um dieselbe Korrektur verschieben,
    // damit die Überblendung nicht über den Korrektursprung läuft.
    const P = this.prev;
    if (Math.hypot(S.x, S.y, S.z) > SNAP_DISTANCE) {
      S.x = S.y = S.z = S.h = 0;
      this.savePrev();
    } else {
      P.x += L.x - bx;
      P.y += L.y - by;
      P.z += L.z - bz;
      if (L.drive) P.h = wrap(P.h + wrap(L.drive.h - bh));
    }
    return false;
  }

  // Korrekturversatz weich abbauen (einmal pro Bild)
  decay(dt) {
    const k = Math.exp(-this.smoothRate * dt);
    this.smooth.x *= k;
    this.smooth.y *= k;
    this.smooth.z *= k;
    this.smooth.h *= k;
    // Langsame Überblendung (Absprung) ist fertig: wieder normal schnell korrigieren
    if (this.smoothRate !== SMOOTH_RATE && Math.hypot(this.smooth.x, this.smooth.y, this.smooth.z) < 0.02) this.smoothRate = SMOOTH_RATE;
  }

  // Die Figur wurde bisher an anderer Stelle gezeigt (z. B. auf dem Sattel des Drachen) und gehört jetzt an die
  // vorhergesagte Position: nicht springen, sondern von from aus langsam hingleiten (auch über SNAP_DISTANCE hinaus).
  blendFrom(from, rate = DISMOUNT_BLEND_RATE) {
    const L = this.state;
    if (!L) return;
    this.savePrev();
    this.smooth.x = from.x - L.x;
    this.smooth.y = from.y - L.y;
    this.smooth.z = from.z - L.z;
    this.smooth.h = 0;
    this.smoothRate = rate;
  }

  // Dargestellte Fahrtrichtung des eigenen Fahrzeugs (wie displayPosition)
  displayHeading(alpha = 1) {
    const D = this.state?.drive;
    if (!D) return 0;
    const a = Math.max(0, Math.min(1, alpha));
    return this.prev.h + wrap(D.h - this.prev.h) * a + this.smooth.h;
  }

  // Dargestellte Position = zwischen den letzten beiden Ticks überblendete Vorhersage + Restversatz.
  // alpha: Anteil des laufenden Eingabe-Ticks (0 … 1); 1 = genau die letzte Vorhersage.
  displayPosition(out, alpha = 1) {
    const L = this.state;
    const P = this.prev;
    const a = Math.max(0, Math.min(1, alpha));
    out.x = P.x + (L.x - P.x) * a + this.smooth.x;
    out.y = P.y + (L.y - P.y) * a + this.smooth.y;
    out.z = P.z + (L.z - P.z) * a + this.smooth.z;
    return out;
  }
}

function wrap(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

// Figur sitzt im Fahrzeug: Position folgt dem Fahrzeug
function seat(L) {
  const D = L.drive;
  L.x = D.x;
  L.y = D.y;
  L.z = D.z;
  L.vx = D.vx;
  L.vz = D.vz;
  L.vy = D.vy;
  L.onGround = true;
  L.gliding = false;
  L.sprinting = false;
  L.moving = Math.abs(D.speed) > 0.3;
}

// Eigenes Fahrzeug aus dem Snapshot (dv = [ID, Typ, x, y, z, Richtung, Tempo, vy, am Boden])
function applyDrive(L, me) {
  // Als Mitfahrer: vs = [Fahrzeug-ID, Platz]
  L.passenger = Array.isArray(me.vs) ? { id: me.vs[0], seat: me.vs[1] } : null;
  const dv = me.dv;
  if (!dv) {
    L.drive = null;
    return;
  }
  if (!L.drive || L.drive.id !== dv[0]) L.drive = { id: dv[0], type: VEHICLE_KINDS[dv[1]] || 'car', steer: 0, crash: 0 };
  const D = L.drive;
  D.x = dv[2];
  D.y = dv[3];
  D.z = dv[4];
  D.h = dv[5];
  D.speed = dv[6];
  D.vy = dv[7];
  D.onGround = dv[8] === 1;
  D.vx = -Math.sin(D.h) * D.speed;
  D.vz = -Math.cos(D.h) * D.speed;
}

// Ducken/Slide/Klettern, Sprungzustand und Drachenflug aus dem Snapshot übernehmen
// (mv = [Ducktaste, geduckt, rutscht, Slidezeit, Abklingzeit, klettert, Sprungtaste, Luftsprünge])
function applyStance(L, me) {
  const mv = me.mv || [0, 0, 0, 0, 0];
  L.crouchHeld = mv[0] === 1;
  L.crouching = mv[1] === 1;
  L.sliding = mv[2] === 1;
  L.slideT = mv[3];
  L.slideCd = mv[4];
  L.climbing = mv[5] === 1;
  L.jumpHeld = mv[6] === 1;
  L.airJumps = mv[7] || 0;
  L.downed = mv[8] === 1; // niedergeschlagen: kriecht (Duo/Squad)
  L.climbSpent = mv[9] === 1; // Klettergrenze erreicht: rutscht herunter
  L.climbBase = mv[10] || 0;
  L.climbHold = mv[11] === 1; // oben angekommen, Sprungtaste noch gehalten: kein Sprung
  L.riding = me.rd === 1;
  // Seilrutsche, Sprungpad, Dash (tv) und Abklingzeit der Fähigkeit (ab), seit 1.47.0
  const tv = me.tv;
  if (tv) {
    L.zip = tv[0] || 0;
    L.zipT = tv[1] || 0;
    L.zipDir = tv[2] || 0;
    L.zipCd = tv[3] || 0;
    L.padSafe = tv[4] === 1;
    L.useHeld = tv[5] === 1;
    L.dashT = tv[6] || 0;
    L.dashX = tv[7] || 0;
    L.dashZ = tv[8] || 0;
    L.abHeld = tv[9] === 1;
  }
  if (me.ab) L.abCd = me.ab[0] || 0;
}
