// Uhrabgleich und Puffer für die Darstellung fremder Spieler und Fahrzeuge.
//
// Früher: feste 150 ms Verzögerung, Uhrversatz als gleitender Mittelwert aller Pakete.
// Verspätete Pakete (WLAN, Proxy, kurze Hänger) zogen den Versatz nach hinten, und kam ein
// Paket später als 150 ms, blieben Gegner kurz stehen und sprangen dann.
//
// Jetzt:
// - Versatz = das am wenigsten verspätete Paket der letzten Sekunden (Höchstwert von Serverzeit
//   minus Ankunftszeit). Ein einzelnes spätes Paket verschiebt die Uhr nicht.
// - Verspätung jedes Pakets gegenüber diesem Versatz wird gemessen ("Schwankung").
// - Puffer = Snapshot-Abstand + größte Verspätung der letzten Sekunden + Reserve, begrenzt.
//   Er wächst schnell, wenn das Netz unruhig wird, und sinkt langsam wieder.
import { SNAPSHOT_EVERY_TICKS, TICK_DT } from '../../shared/constants.js';

export const SNAPSHOT_INTERVAL = SNAPSHOT_EVERY_TICKS * TICK_DT; // 1/15 s
export const MIN_DELAY = 0.1;
export const MAX_DELAY = 0.35;
export const DELAY_MARGIN = 0.02;
const WINDOW = 45; // Pakete (≈ 3 s bei 15 pro Sekunde)
const RISE_RATE = 2; // Sekunden Puffer pro Sekunde beim Anwachsen
const FALL_RATE = 0.05; // beim Sinken (langsam, damit die Darstellung nicht merklich schneller läuft)

export class NetClock {
  constructor() {
    this.reset();
  }

  reset() {
    this.offset = null; // Serverzeit minus lokale Zeit (Sekunden)
    this.offs = [];
    this.late = [];
    this.delay = 0.15;
    this.jitter = 0; // größte Verspätung im Fenster (Sekunden)
  }

  // Ein Snapshot mit Serverzeit serverT kam zur lokalen Zeit now (Sekunden) an
  onSnapshot(serverT, now) {
    const off = serverT - now;
    this.offs.push(off);
    if (this.offs.length > WINDOW) this.offs.shift();
    let best = -Infinity;
    for (const o of this.offs) if (o > best) best = o;
    if (this.offset === null || Math.abs(best - this.offset) > 1) {
      // Erster Snapshot oder großer Sprung (Tab im Hintergrund, neue Partie): neu anfangen
      this.offs = [off];
      this.late = [];
      this.offset = off;
      best = off;
    } else {
      // Weich nachführen, damit die Darstellungszeit nicht springt
      this.offset += (best - this.offset) * 0.2;
    }
    this.late.push(Math.max(0, best - off));
    if (this.late.length > WINDOW) this.late.shift();
    let worst = 0;
    for (const l of this.late) if (l > worst) worst = l;
    this.jitter = worst;
  }

  // Wunschpuffer aus der gemessenen Schwankung
  get targetDelay() {
    return Math.max(MIN_DELAY, Math.min(MAX_DELAY, SNAPSHOT_INTERVAL + this.jitter + DELAY_MARGIN));
  }

  // Einmal pro Bild: Puffer in Richtung Wunschwert bewegen
  update(dt) {
    const target = this.targetDelay;
    if (target > this.delay) this.delay = Math.min(target, this.delay + RISE_RATE * dt);
    else this.delay = Math.max(target, this.delay - FALL_RATE * dt);
  }

  serverNow(now) {
    return now + (this.offset ?? 0);
  }

  renderTime(now) {
    return this.serverNow(now) - this.delay;
  }
}

// Höchstens so weit über den letzten Snapshot hinaus wird fortgeschrieben (Sekunden)
export const MAX_EXTRAPOLATION = 0.1;

// Mischfaktor zwischen Snapshot a (Zeit ta) und b (Zeit tb) zur Darstellungszeit renderT.
// Liegt renderT hinter b (Paket kommt zu spät), wird bis MAX_EXTRAPOLATION weitergerechnet.
export function blendFactor(ta, tb, renderT) {
  if (!(tb > ta)) return 1;
  const max = 1 + MAX_EXTRAPOLATION / (tb - ta);
  return Math.max(0, Math.min(max, (renderT - ta) / (tb - ta)));
}

// Snapshots für die Darstellungszeit wählen: [a, b], so dass a.t <= renderT < b.t.
// Liegt renderT hinter dem neuesten Snapshot, die beiden neuesten (für die Fortschreibung).
export function pickSnapshots(snaps, renderT) {
  const n = snaps.length;
  if (!n) return null;
  if (n === 1) return [snaps[0], snaps[0]];
  if (renderT >= snaps[n - 1].t) return [snaps[n - 2], snaps[n - 1]];
  for (let i = n - 2; i >= 0; i--) {
    if (snaps[i].t <= renderT) return [snaps[i], snaps[i + 1]];
  }
  return [snaps[0], snaps[0]];
}

// Wie blendFactor, aber ohne Fortschreibung bei Sprüngen (mehr als TELEPORT_DISTANCE Meter
// zwischen zwei Snapshots, z. B. Absprung vom Drachen): dort bleibt die Figur auf dem letzten Stand.
export const TELEPORT_DISTANCE = 12;
export function moveFactor(ta, tb, renderT, ax, az, bx, bz) {
  const k = blendFactor(ta, tb, renderT);
  if (k <= 1) return k;
  const dx = bx - ax;
  const dz = bz - az;
  return dx * dx + dz * dz > TELEPORT_DISTANCE * TELEPORT_DISTANCE ? 1 : k;
}

// Text der Netzanzeige: Ping (Rundlaufzeit), Schwankung der Snapshots, aktueller Puffer
export function perfNetText(rtt, clock) {
  const ping = rtt == null ? 'Ping –' : `Ping ${Math.round(rtt)} ms`;
  if (!clock) return ping;
  return `${ping} · Schwankung ${Math.round(clock.jitter * 1000)} ms · Puffer ${Math.round(clock.delay * 1000)} ms`;
}
