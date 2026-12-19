// Custom Games und Turniere (1.53.0): eigene Regeln für private Lobbys. Gemeinsam für Server und Client.
// Custom Games sind nie Ranked. Weichen die Regeln vom Standard ab, gibt die Partie keine XP, Aufgaben,
// Ranglisten- oder Clan-Punkte (sonst ließe sich mit „ohne KI“ oder „nur Raketen“ leicht farmen).

export const ZONE_SPEEDS = [
  { id: 'slow', name: 'Slow', f: 0.6 },
  { id: 'normal', name: 'Normal', f: 1 },
  { id: 'fast', name: 'Fast', f: 1.6 },
  { id: 'blitz', name: 'Blitz', f: 2.5 },
];

// Waffengruppen, die die gastgebende Person an- und abschalten kann (Bodenbeute, Kisten, Startwaffe)
export const WEAPON_GROUPS = [
  { id: 'pistols', name: 'Pistols', weapons: ['pistol', 'revolver'] },
  { id: 'smgs', name: 'SMGs', weapons: ['smg'] },
  { id: 'shotguns', name: 'Shotguns', weapons: ['shotgun', 'autoshotgun'] },
  { id: 'rifles', name: 'Rifles', weapons: ['rifle', 'lmg'] },
  { id: 'snipers', name: 'Snipers', weapons: ['dmr', 'sniper'] },
  { id: 'rockets', name: 'Rockets', weapons: ['rocket'] },
];
const GROUP_IDS = WEAPON_GROUPS.map((g) => g.id);

// Turnier: so viele Runden hintereinander mit gemeinsamer Punktetabelle
export const ROUND_OPTIONS = [1, 2, 3, 5];
export const SERIES_KEEP_MINUTES = 30; // Einstellungen und Tabelle eines Codes bleiben so lange erhalten

export const DEFAULT_RULES = Object.freeze({ zone: 'normal', weapons: GROUP_IDS, bots: true, airdrops: true, rounds: 1 });

export function sanitizeRules(raw) {
  const d = raw && typeof raw === 'object' ? raw : {};
  const zone = ZONE_SPEEDS.some((z) => z.id === d.zone) ? d.zone : 'normal';
  let weapons = Array.isArray(d.weapons) ? GROUP_IDS.filter((id) => d.weapons.includes(id)) : GROUP_IDS.slice();
  if (!weapons.length) weapons = GROUP_IDS.slice(); // ohne Waffen geht es nicht: dann alle
  const rounds = ROUND_OPTIONS.includes(d.rounds) ? d.rounds : 1;
  return { zone, weapons, bots: d.bots !== false, airdrops: d.airdrops !== false, rounds };
}

/** Ändern die Regeln das Spiel (Runden allein nicht)? Dann gibt es keine XP und keine Wertung. */
export function isCustomRules(rules) {
  const r = sanitizeRules(rules);
  return r.zone !== 'normal' || r.weapons.length !== GROUP_IDS.length || !r.bots || !r.airdrops;
}

export function zoneFactor(rules) {
  return ZONE_SPEEDS.find((z) => z.id === rules?.zone)?.f ?? 1;
}

/** Zonenablauf im gewählten Tempo (Wartezeit und Schrumpfen kürzer bzw. länger) */
export function scaleZone(phases, move, factor) {
  if (!(factor > 0) || factor === 1) return { phases, move };
  return {
    phases: phases.map((p) => ({ ...p, wait: p.wait / factor, shrink: p.shrink / factor })),
    // Wandernde Endzone: kürzer, springt öfter und wandert schneller
    move: move && move.time > 0 ? { ...move, time: move.time / factor, hop: move.hop / factor, speed: move.speed * factor } : move,
  };
}

/** Erlaubte Waffen (Set) oder null, wenn alle erlaubt sind */
export function allowedWeapons(rules) {
  const r = sanitizeRules(rules);
  if (r.weapons.length === GROUP_IDS.length) return null;
  return new Set(WEAPON_GROUPS.filter((g) => r.weapons.includes(g.id)).flatMap((g) => g.weapons));
}

/** Kurzbeschreibung für Lobby, Hinweis im Spiel und Ergebnis, z. B. „Fast zone · Snipers only · No AI“ */
export function rulesSummary(rules) {
  const r = sanitizeRules(rules);
  const parts = [];
  if (r.zone !== 'normal') parts.push(`${ZONE_SPEEDS.find((z) => z.id === r.zone).name} zone`);
  if (r.weapons.length !== GROUP_IDS.length) {
    const names = WEAPON_GROUPS.filter((g) => r.weapons.includes(g.id)).map((g) => g.name);
    parts.push(`${names.join(' + ')} only`);
  }
  if (!r.bots) parts.push('No AI');
  if (!r.airdrops) parts.push('No airdrops');
  if (r.rounds > 1) parts.push(`Tournament, ${r.rounds} rounds`);
  return parts.join(' · ');
}

// Turnierpunkte je Runde: Platz (Team-Platz in Duo/Squad) plus 1 je Ausschaltung
const PLACE_POINTS = [12, 9, 7, 5, 4];
export function placementPoints(place) {
  const p = place | 0;
  if (p < 1) return 0;
  if (p <= PLACE_POINTS.length) return PLACE_POINTS[p - 1];
  if (p <= 10) return 2;
  if (p <= 20) return 1;
  return 0;
}

export function seriesPoints({ place, kills }) {
  return placementPoints(place) + Math.max(0, kills | 0);
}

/** Turniertabelle sortiert: Punkte, dann Siege, dann Ausschaltungen */
export function sortSeriesTable(rows) {
  return rows.slice().sort((a, b) => b.points - a.points || b.wins - a.wins || b.kills - a.kills || a.name.localeCompare(b.name));
}
