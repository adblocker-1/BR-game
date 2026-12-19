// Nahkampf, Death Boxes und Rote Zone (1.51.0). Werte sind Startannahmen ohne Playtest.
import { mulberry32 } from './rng.js';

// ---------- Schneller Katana-Hieb (Taste F) ----------
// F schlägt mit dem Katana zu, ohne die Waffe zu wechseln (Schaden wie die Klinge in Platz 1, also mit dem
// Klingen-Wert der Figur). Steht ein Fahrzeug in Reichweite, steigt F weiterhin ein.
//   cooldown: Sekunden bis zum nächsten Hieb, busy: so lange kein Schuss (Waffe ist unten)
//   swing:    Dauer der Animation im Client (s)
export const QUICK_MELEE = Object.freeze({ cooldown: 0.8, busy: 0.42, swing: 0.42 });

// ---------- Death Box ----------
// Wer ausscheidet, hinterlässt eine Kiste mit allem, was er dabeihatte (statt verstreuter Beute).
//   range:  so nah (m, waagrecht) muss man stehen, um die Beuteliste zu sehen und Dinge zu nehmen
//   height: Höhenunterschied, bis zu dem die Kiste erreichbar ist
//   maxItems: Obergrenze der Einträge (mehr hat niemand dabei, Schutz vor Fehlern)
export const DEATHBOX = Object.freeze({ range: 2.6, height: 2.2, maxItems: 24 });

// Reihenfolge in der Beuteliste: Waffen zuerst (beste oben), dann Ausrüstung, Heilung, Granaten, Aufsätze
const ORDER = { weapon: 0, vest: 1, helmet: 2, backpack: 3, medkit: 4, potion: 5, bandage: 6, frag: 7, smoke: 8, attach: 9, ammo: 10 };

export function sortBoxItems(items) {
  return items.sort((a, b) => (ORDER[a.t] ?? 20) - (ORDER[b.t] ?? 20) || (b.r || 0) - (a.r || 0) || (a.id || 0) - (b.id || 0));
}

// Seltenheit, in der die Kiste leuchtet: die beste Waffe bzw. Ausrüstung darin (0 = grau)
export function boxTier(items) {
  let t = 0;
  for (const it of items) {
    if (it.t === 'weapon') t = Math.max(t, it.r | 0);
    else if (it.t === 'vest' || it.t === 'helmet' || it.t === 'backpack') t = Math.max(t, it.r | 0);
  }
  return Math.max(0, Math.min(3, t));
}

// ---------- Rote Zone (Bombardement) ----------
// Ab first Sekunden nach dem Start (nur, solange die Zone noch groß ist) wird zufällig ein Gebiet in der Zone
// rot markiert. warn Sekunden später schlagen duration Sekunden lang Granaten an zufälligen Stellen darin ein.
// Dächer schützen (die Granate schlägt auf dem Dach ein, die Wand dazwischen hält die Druckwelle ab).
export const RED_ZONE = Object.freeze({
  first: 140, // s nach Partiebeginn frühestens
  pause: [70, 110], // s zwischen zwei Roten Zonen (Ende der einen bis Ankündigung der nächsten)
  warn: 8, // s Vorwarnung
  duration: 14, // s Beschuss
  radius: [42, 64], // m (auf kleinen Karten höchstens 0,4 × Zonenradius)
  minZoneRadius: 70, // darunter keine Rote Zone mehr (Endphase gehört dem Kampf)
  shellsPerSecond: 2.6, // bei Radius 55 m; skaliert mit der Fläche
  damage: 75, // im Kern, fällt bis zum Rand linear ab
  blast: 6.5, // m Wirkradius je Einschlag
  vehicle: 140, // Schaden an Fahrzeugen im Kern
  fall: 0.9, // s vom Pfeifen bis zum Einschlag (Client: Leuchtspur vom Himmel)
});

// Schadensanteil im Abstand d vom Einschlag (1 im Kern bis 1 m, 0 am Rand)
export function shellFactor(d) {
  if (d >= RED_ZONE.blast) return 0;
  if (d <= 1) return 1;
  return 1 - (d - 1) / (RED_ZONE.blast - 1);
}

// Eigener Zufallsstrom je Partie (Welt, Beute und Fahrzeuge bleiben für jeden Seed gleich)
export function redZoneRand(seed) {
  return mulberry32((seed ^ 0x2ed20e5) >>> 0);
}

// Phase einer Roten Zone zur Zeit t: 0 = angekündigt, 1 = Beschuss, 2 = vorbei
export function redZonePhase(rz, t) {
  if (!rz) return 2;
  if (t < rz.start) return 0;
  if (t < rz.end) return 1;
  return 2;
}

// Anzahl Einschläge je Sekunde für einen Kreis mit Radius r
export function shellRate(r) {
  return RED_ZONE.shellsPerSecond * (r * r) / (55 * 55);
}

// Zufälliger Punkt im Kreis (gleich verteilt über die Fläche)
export function pointInCircle(rand, cx, cz, r) {
  const a = rand() * Math.PI * 2;
  const d = Math.sqrt(rand()) * r;
  return { x: cx + Math.cos(a) * d, z: cz + Math.sin(a) * d };
}
