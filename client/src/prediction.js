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

export const MAX_PENDING = 120; // 4 s Eingaben; ältere gelten als verloren
export const SNAP_DISTANCE = 5; // größere Korrekturen (Teleport, Respawn) sofort übernehmen
export const SMOOTH_RATE = 12; // Abbau des Korrekturversatzes pro Sekunde (exponentiell)

export class Predictor {
  // stats: Attribute der eigenen Figur (Tempo, Sprung, Klettern, Gleiten), wie auf dem Server
  constructor(world, stats = null) {
    this.world = world;
    this.stats = stats;
    this.timeScale = 1; // Siegeszeitlupe: Physik läuft wie auf dem Server verlangsamt
    this.reset();
  }

  reset() {
    this.state = null;
    this.pending = [];
    this.smooth = { x: 0, y: 0, z: 0 };
    this.prev = { x: 0, y: 0, z: 0 }; // Position vor dem letzten Eingabe-Tick
  }

  savePrev() {
    this.prev.x = this.state.x;
    this.prev.y = this.state.y;
    this.prev.z = this.state.z;
  }

  get ready() {
    return this.state !== null;
  }

  // Eine Eingabe lokal anwenden und für den späteren Abgleich merken
  predict(seq, keys, yaw) {
    if (!this.state) return;
    this.savePrev();
    // Auf dem Drachen bestimmt allein der Server die Position (Absprung wird mit dem nächsten Snapshot übernommen)
    if (!this.state.riding) stepPlayer(this.world, this.state, keys, yaw, TICK_DT * this.timeScale);
    this.pending.push({ s: seq, k: keys, y: yaw });
    if (this.pending.length > MAX_PENDING) this.pending.shift();
  }

  // Serverzustand übernehmen. me: Snapshot der eigenen Figur (s = zuletzt verarbeitete Eingabe).
  // replay = false (z. B. ausgeschieden): Serverposition ohne erneutes Abspielen übernehmen.
  // Rückgabe: true, wenn das der erste Zustand war.
  reconcile(me, replay = true) {
    if (!this.state) {
      this.state = { x: me.x, y: me.y, z: me.z, vx: me.vx, vz: me.vz, vy: me.vy, onGround: !!me.g, gliding: !!me.gl, stats: this.stats };
      applyStance(this.state, me);
      this.pending = this.pending.filter((p) => p.s > me.s);
      this.savePrev();
      return true;
    }
    const L = this.state;
    const bx = L.x;
    const by = L.y;
    const bz = L.z;
    L.x = me.x;
    L.y = me.y;
    L.z = me.z;
    L.vx = me.vx;
    L.vz = me.vz;
    L.vy = me.vy;
    L.onGround = !!me.g;
    L.gliding = !!me.gl;
    applyStance(L, me);
    this.pending = this.pending.filter((p) => p.s > me.s);
    if (replay && !L.riding) for (const p of this.pending) stepPlayer(this.world, L, p.k, p.y, TICK_DT * this.timeScale);
    const S = this.smooth;
    S.x += bx - L.x;
    S.y += by - L.y;
    S.z += bz - L.z;
    // Die Ausgangsposition des laufenden Ticks um dieselbe Korrektur verschieben,
    // damit die Überblendung nicht über den Korrektursprung läuft.
    const P = this.prev;
    if (Math.hypot(S.x, S.y, S.z) > SNAP_DISTANCE) {
      S.x = S.y = S.z = 0;
      this.savePrev();
    } else {
      P.x += L.x - bx;
      P.y += L.y - by;
      P.z += L.z - bz;
    }
    return false;
  }

  // Korrekturversatz weich abbauen (einmal pro Bild)
  decay(dt) {
    const k = Math.exp(-SMOOTH_RATE * dt);
    this.smooth.x *= k;
    this.smooth.y *= k;
    this.smooth.z *= k;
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
  L.riding = me.rd === 1;
}
