// Fähigkeiten je Figur (1.47.0): eine aktive Fähigkeit pro Figur auf der Fähigkeitstaste (Standard V).
// Abklingzeit und Bewegungs-Fähigkeiten (Dash, Himmelssprung) laufen in shared/world.js stepPlayer, damit
// die Vorhersage im Client sie ohne Verzögerung zeigt. Die übrigen Wirkungen (Kuppel, Schleier, Heilen,
// Aufklärung) setzt der Server um (server/game/Room.js useAbility). Werte sind Startannahmen ohne Playtest.

export const ABILITIES = Object.freeze({
  // Kaito: kurzer, schneller Schub in Laufrichtung (ohne Richtungstaste nach vorn)
  dash: {
    id: 'dash', name: 'Storm Dash', icon: '⚡', cooldown: 9,
    time: 0.22, speed: 36, // 0,22 s mit 36 m/s ≈ 8 m
    text: 'Dash about 8 m in the direction you move',
  },
  // Ren: fast unsichtbar; Gegner sehen ihn erst aus der Nähe. Angreifen beendet den Schleier.
  veil: {
    id: 'veil', name: 'Phantom Veil', icon: '👻', cooldown: 30,
    duration: 5, reveal: 12, // Sekunden; ab dieser Entfernung (m) für Gegner unsichtbar
    text: 'Nearly invisible for 5 s beyond 12 m, attacking ends it',
  },
  // Takeshi: Kuppel, die alle Kugeln und Raketen in beide Richtungen aufhält
  dome: {
    id: 'dome', name: 'Spark Dome', icon: '🛡', cooldown: 40,
    duration: 8, radius: 4.5,
    text: 'Dome that stops all bullets and rockets for 8 s',
  },
  // Aiko: wirft sie senkrecht hoch wie ein Sprungpad (Landung ohne Fallschaden)
  lift: {
    id: 'lift', name: 'Sky Lift', icon: '🪽', cooldown: 18,
    speed: 18, // m/s nach oben ≈ 7,4 m
    text: 'Launches you about 7 m up, landing is safe',
  },
  // Yuna: heilt sich und Teammitglieder in der Nähe
  rally: {
    id: 'rally', name: 'Rally', icon: '✚', cooldown: 35,
    heal: 30, radius: 10,
    text: 'Heals you and teammates within 10 m by 30',
  },
  // Hikari: zeigt Gegner in der Nähe dem ganzen Team, auch durch Wände
  scan: {
    id: 'scan', name: 'Recon Pulse', icon: '📡', cooldown: 30,
    duration: 6, radius: 80,
    text: 'Reveals enemies within 80 m to your team for 6 s',
  },
});

export const ABILITY_IDS = Object.freeze(Object.keys(ABILITIES));

// Welche Figur welche Fähigkeit hat
export const CHARACTER_ABILITY = Object.freeze({
  kaito: 'dash',
  ren: 'veil',
  takeshi: 'dome',
  aiko: 'lift',
  yuna: 'rally',
  hikari: 'scan',
});

export function abilityOf(characterId) {
  return ABILITIES[CHARACTER_ABILITY[characterId]] || null;
}

// Fähigkeit jetzt einsetzbar? (Zustand der Figur; Abklingzeit prüft stepPlayer)
// Nicht am Boden liegend, nicht auf dem Drachen oder am Schirm, nicht beim Klettern oder an der Seilrutsche.
export function canUseAbility(s) {
  return !!s.ability && !s.downed && !s.riding && !s.gliding && !s.climbing && !s.zip;
}

// Kugel- oder Raketenstrecke von (ox, oy, oz) in Richtung (dx, dy, dz) (Einheitsvektor) gegen eine Kuppel:
// Abstand bis zur Kuppelwand (von außen hinein oder von innen hinaus), Infinity ohne Kontakt.
// Kuppeln sind Halbkugeln auf dem Boden: Treffer unterhalb von y gibt es nicht.
export function rayDome(ox, oy, oz, dx, dy, dz, d) {
  const cx = ox - d.x;
  const cy = oy - d.y;
  const cz = oz - d.z;
  const b = cx * dx + cy * dy + cz * dz;
  const c = cx * cx + cy * cy + cz * cz - d.r * d.r;
  const disc = b * b - c;
  if (disc < 0) return Infinity;
  const s = Math.sqrt(disc);
  // Von außen: erster Schnittpunkt; von innen: Austritt
  const t = c > 0 ? -b - s : -b + s;
  if (t < 0) return Infinity;
  if (oy + dy * t < d.y - 0.05) return Infinity;
  return t;
}
