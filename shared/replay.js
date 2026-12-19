// Replays (1.49.0): Aufnahme einer ganzen Partie als Folge von „Gottesblick“-Snapshots (alle Figuren,
// alle Fahrzeuge, alle Effekte), dasselbe Format wie die normalen Snapshots ('state'). Damit die Datei klein
// bleibt, werden Zahlen in ganze Zahlen umgerechnet und nur Änderungen zum vorigen Bild gespeichert.
//
// Datei = gzip-komprimierte Zeilen (JSON, eine Zeile je Eintrag):
//   1. Kopf { v, id, protocol, createdAt, start }    start = matchStart-Daten (ohne „you“)
//   2. Bild { f: kodierter Snapshot }                 15 Bilder pro Sekunde
//      Ereignis { e: Name, t: Partiezeit, d: Daten }  feed, finale, matchEnd
//   3. Ende { end: { duration, winner, standings, truncated } }

export const REPLAY_VERSION = 1;
// Erlaubte Replay-IDs (zufällig, 12 Zeichen)
export const REPLAY_ID = /^[A-Za-z0-9]{12}$/;

// Figur im Snapshot: [id, x, y, z, Blick, Neigung, LP, Schild, Flags, Waffe, Ausschaltungen, Seltenheit, Ausrüstung, Heilung]
// Faktor je Feld (ab Index 1) für die Umrechnung in ganze Zahlen
const P_SCALE = [100, 100, 100, 1000, 1000, 1, 1, 1, 1, 1, 1, 1, 1];
// Felder, die sich (fast) nie ändern: Wiederholung kostet nach gzip nichts, Unterschied 0 wird weggelassen

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function quantize(entry) {
  const out = [entry[0]];
  for (let i = 1; i < entry.length; i++) {
    const v = entry[i];
    out.push(typeof v === 'number' ? Math.round(v * (P_SCALE[i - 1] || 1)) : v);
  }
  return out;
}

function dequantize(q) {
  const out = [q[0]];
  for (let i = 1; i < q.length; i++) {
    const v = q[i];
    out.push(typeof v === 'number' && (P_SCALE[i - 1] || 1) !== 1 ? v / P_SCALE[i - 1] : v);
  }
  return out;
}

/**
 * Kodiert Snapshots fortlaufend. encode(common) liefert ein kleines Objekt:
 *   t   Zeit in ms seit dem vorigen Bild
 *   p   Figuren: [id, ...Unterschiede] (abschließende Nullen weggelassen); neu: [-id, ...volle Werte]
 *   v   geänderte Fahrzeuge (volle Einträge), vr = verschwundene Fahrzeug-IDs
 *   z, a, ta, ad, ev, dm, bu, rz  nur, wenn geändert (rz = Rote Zone, 1.51.0)
 *   r   geänderte Kaderzeilen [id, lebt, Ausschaltungen]
 *   fx, la, lr, bk, ba, br  unverändert (fallen ohnehin nur einmal an; ba/br = Death Boxes, 1.51.0)
 */
export class ReplayEncoder {
  constructor() {
    this.prevT = 0;
    this.players = new Map(); // id -> quantisierter Eintrag
    this.vehicles = new Map(); // id -> JSON
    this.roster = new Map(); // id -> "lebt,kills"
    this.last = {};
  }

  encode(c) {
    const out = {};
    const tms = Math.round(c.t * 1000);
    out.t = tms - this.prevT;
    this.prevT = tms;
    const seen = new Set();
    out.p = c.p.map((entry) => {
      const id = entry[0];
      seen.add(id);
      const q = quantize(entry);
      const prev = this.players.get(id);
      this.players.set(id, q);
      if (!prev || prev.length !== q.length) return [-id, ...q.slice(1)];
      const d = [id];
      for (let i = 1; i < q.length; i++) d.push(q[i] - prev[i]);
      while (d.length > 1 && d[d.length - 1] === 0) d.pop();
      return d;
    });
    for (const id of [...this.players.keys()]) if (!seen.has(id)) this.players.delete(id);
    const v = [];
    const vSeen = new Set();
    for (const entry of c.v || []) {
      vSeen.add(entry[0]);
      const j = JSON.stringify(entry);
      if (this.vehicles.get(entry[0]) !== j) {
        this.vehicles.set(entry[0], j);
        v.push(entry);
      }
    }
    const vr = [];
    for (const id of [...this.vehicles.keys()]) {
      if (!vSeen.has(id)) {
        this.vehicles.delete(id);
        vr.push(id);
      }
    }
    if (v.length) out.v = v;
    if (vr.length) out.vr = vr;
    for (const k of ['z', 'a', 'ta', 'ad', 'ev', 'dm', 'bu', 'rz']) {
      if (c[k] === undefined) {
        if (this.last[k] !== undefined) out[k] = null; // entfallen (z. B. letzte Kiste geöffnet)
        delete this.last[k];
        continue;
      }
      if (!same(c[k], this.last[k])) {
        out[k] = c[k];
        this.last[k] = JSON.parse(JSON.stringify(c[k]));
      }
    }
    const r = [];
    for (const row of c.r || []) {
      const key = `${row[1]},${row[2]}`;
      if (this.roster.get(row[0]) !== key) {
        this.roster.set(row[0], key);
        r.push(row);
      }
    }
    if (r.length) out.r = r;
    for (const k of ['fx', 'la', 'lr', 'bk', 'ba', 'br']) if (c[k] && c[k].length) out[k] = c[k];
    return out;
  }
}

/** Gegenstück: liefert wieder vollständige Snapshots (wie 'state' für Zuschauer). */
export class ReplayDecoder {
  constructor() {
    this.reset();
  }

  reset() {
    this.t = 0;
    this.players = new Map();
    this.vehicles = new Map();
    this.roster = new Map();
    this.last = {};
  }

  // Zustand sichern bzw. wiederherstellen (zum Springen in der Aufnahme)
  checkpoint() {
    return {
      t: this.t,
      players: new Map([...this.players].map(([k, v]) => [k, v.slice()])),
      vehicles: new Map(this.vehicles),
      roster: new Map(this.roster),
      last: JSON.parse(JSON.stringify(this.last)),
    };
  }

  restore(cp) {
    this.t = cp.t;
    this.players = new Map([...cp.players].map(([k, v]) => [k, v.slice()]));
    this.vehicles = new Map(cp.vehicles);
    this.roster = new Map(cp.roster);
    this.last = JSON.parse(JSON.stringify(cp.last));
  }

  decode(f) {
    this.t += f.t;
    const p = [];
    const seen = new Set();
    for (const d of f.p || []) {
      let q;
      if (d[0] < 0) {
        q = [-d[0], ...d.slice(1)];
      } else {
        const prev = this.players.get(d[0]);
        if (!prev) continue; // sollte nicht vorkommen (Datei beschädigt)
        q = prev.slice();
        for (let i = 1; i < d.length; i++) q[i] += d[i];
      }
      this.players.set(q[0], q);
      seen.add(q[0]);
      p.push(dequantize(q));
    }
    for (const id of [...this.players.keys()]) if (!seen.has(id)) this.players.delete(id);
    for (const entry of f.v || []) this.vehicles.set(entry[0], entry);
    for (const id of f.vr || []) this.vehicles.delete(id);
    for (const k of ['z', 'a', 'ta', 'ad', 'ev', 'dm', 'bu', 'rz']) {
      if (!(k in f)) continue;
      if (f[k] === null) delete this.last[k];
      else this.last[k] = f[k];
    }
    for (const row of f.r || []) this.roster.set(row[0], row);
    const out = {
      t: this.t / 1000,
      a: this.last.a,
      ta: this.last.ta,
      z: this.last.z,
      p,
      r: [...this.roster.values()],
      fx: f.fx || [],
      la: f.la || [],
      lr: f.lr || [],
      v: [...this.vehicles.values()],
    };
    if (this.last.ad) out.ad = this.last.ad;
    if (this.last.ev) out.ev = this.last.ev;
    if (this.last.dm) out.dm = this.last.dm;
    if (this.last.bu) out.bu = this.last.bu;
    if (this.last.rz) out.rz = this.last.rz;
    if (f.bk) out.bk = f.bk;
    if (f.ba) out.ba = f.ba;
    if (f.br) out.br = f.br;
    return out;
  }
}

// Zeitangabe für die Wiedergabe: m:ss
export function formatReplayTime(s) {
  const v = Math.max(0, Math.floor(s));
  return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`;
}
