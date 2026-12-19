// Ranked-Modus mit Einsatz (seit 1.45.0): Beim Start einer Ranked-Partie zahlt jede Person einen Einsatz
// (Ranked-Punkte, RP), der mit der Stufe steigt. Nach der Partie gibt es Punkte für die Platzierung und für
// Ausschaltungen. Wer schlecht abschneidet, verliert also Punkte und kann absteigen; je höher die Stufe, desto
// besser muss man abschneiden, um die Punkte zu halten. Der Einsatz ist beim Start weg, Verlassen rettet nichts.

export const START_RATING = 1000;
export const MIN_RATING = 0;

// Saisons: feste Länge ab dem Start der ersten Saison (UTC)
export const SEASON_EPOCH = Date.UTC(2026, 11, 19); // 19.12.2026
export const SEASON_DAYS = 56; // 8 Wochen
const DAY = 86400000;

export function seasonAt(now = Date.now()) {
  const n = Math.max(0, Math.floor((now - SEASON_EPOCH) / (SEASON_DAYS * DAY)));
  const start = SEASON_EPOCH + n * SEASON_DAYS * DAY;
  return { number: n + 1, start, end: start + SEASON_DAYS * DAY };
}

// Wertung zum Start einer neuen Saison: halber Weg zurück zum Startwert
export function seasonStartRating(previous) {
  if (previous == null) return START_RATING;
  return Math.round(START_RATING + (previous - START_RATING) / 2);
}

export const TIERS = [
  { id: 'bronze', name: 'Bronze', min: 0, color: '#b0743f', entry: 0 },
  { id: 'silver', name: 'Silver', min: 950, color: '#a9b4c2', entry: 12 },
  { id: 'gold', name: 'Gold', min: 1100, color: '#e6b53c', entry: 24 },
  { id: 'platinum', name: 'Platinum', min: 1250, color: '#4fc1c0', entry: 36 },
  { id: 'diamond', name: 'Diamond', min: 1400, color: '#7fb8ff', entry: 48 },
  { id: 'master', name: 'Master', min: 1600, color: '#c06bff', entry: 60 },
];

export function tierIndex(rating) {
  let i = 0;
  for (let k = 0; k < TIERS.length; k++) if (rating >= TIERS[k].min) i = k;
  return i;
}

export function tierFor(rating) {
  return TIERS[tierIndex(rating)];
}

// Einsatz für eine Partie: hängt von der Stufe beim Start ab (nie mehr, als man hat)
export function entryCost(rating) {
  return Math.min(Math.max(0, Math.floor(rating)), tierFor(rating).entry);
}

// Punkte für die Platzierung. Die Stufen gelten für 50 Teilnehmende (Bergtal Solo) und werden für andere
// Teilnehmerzahlen anteilig umgerechnet (z. B. Tokio 100: Top 6 und Top 20; Squad mit 12 Teams: Top 2 bis Top 6).
export const PLACEMENT_POINTS = [
  { id: 'win', share: 0, points: 100 },
  { id: 'top3', share: 3 / 50, points: 70 },
  { id: 'top10', share: 10 / 50, points: 40 },
  { id: 'half', share: 1 / 2, points: 15 },
];
export const KILL_POINTS = 5;
export const MAX_KILLS = 10; // mehr Ausschaltungen zählen nicht mehr

export function placementPoints(place, total) {
  if (!(place >= 1)) return { id: null, points: 0, cutoff: 0 };
  for (const tier of PLACEMENT_POINTS) {
    const cutoff = placementCutoff(tier, total);
    if (place <= cutoff) return { id: tier.id, points: tier.points, cutoff };
  }
  return { id: null, points: 0, cutoff: 0 };
}

// Letzter Platz, der für eine Stufe noch zählt. Die Grenzen steigen streng: Sieg 1, Top 3 mindestens 2,
// Top 10 mindestens 3, obere Hälfte mindestens 4 (höchstens alle Teilnehmenden)
export function placementCutoff(tier, total) {
  const n = Math.max(1, total | 0);
  if (tier.id === 'win') return 1;
  const min = tier.id === 'top3' ? 2 : tier.id === 'top10' ? 3 : 4;
  return Math.min(n, Math.max(min, Math.round(tier.share * n)));
}

/**
 * Ranked-Ergebnis einer Person.
 * rating = Wertung vor dem Einsatz, entry = gezahlter Einsatz (null = noch nicht gezahlt, wird hier berechnet),
 * place/total = Platz und Zahl der Teilnehmenden (in Teammodi: Teams), kills = eigene Ausschaltungen.
 */
export function rankedOutcome({ rating, entry = null, place, total, kills = 0 }) {
  const paid = entry ?? entryCost(rating);
  const placement = placementPoints(place, total);
  const counted = Math.max(0, Math.min(MAX_KILLS, kills | 0));
  const gain = placement.points + counted * KILL_POINTS;
  const after = Math.max(MIN_RATING, rating - paid + gain);
  return {
    before: rating, entry: paid, placement: placement.points, placementId: placement.id, cutoff: placement.cutoff,
    kills: counted, killPoints: counted * KILL_POINTS, after, delta: after - rating,
  };
}

// ---------- Platzierungsspiele (1.50.0) ----------
// Die ersten 5 Ranked-Partien einer Saison bestimmen den Startrang: kein Einsatz, die Stufe bleibt verborgen
// („Unranked“), und jedes Ergebnis zählt stärker. Ausgangswert ist der weich zurückgesetzte Wert der letzten
// Saison (neu: 1000). Je Partie: (Punkte für Platz + Ausschaltungen − 35) × 1,5. Nach oben endet die Einstufung
// bei Diamant (1400); wer aus der letzten Saison höher startet, kann durch die Einstufung nur fallen.
export const PLACEMENT_GAMES = 5;
export const PLACEMENT_PAR = 35;
export const PLACEMENT_FACTOR = 1.5;
export const PLACEMENT_CAP = 1400;

export function inPlacement(games) {
  return (games | 0) < PLACEMENT_GAMES;
}

// Ergebnis einer Platzierungspartie. game = wievielte Platzierungspartie (1…5)
export function placementOutcome({ rating, place, total, kills = 0, game = 1 }) {
  const placement = placementPoints(place, total);
  const counted = Math.max(0, Math.min(MAX_KILLS, kills | 0));
  const gain = placement.points + counted * KILL_POINTS;
  const change = Math.round((gain - PLACEMENT_PAR) * PLACEMENT_FACTOR);
  let after = Math.max(MIN_RATING, rating + change);
  if (change > 0) after = Math.min(after, Math.max(rating, PLACEMENT_CAP));
  return {
    before: rating, entry: 0, placement: placement.points, placementId: placement.id, cutoff: placement.cutoff,
    kills: counted, killPoints: counted * KILL_POINTS, after, delta: after - rating,
    placementGame: game, placementGames: PLACEMENT_GAMES, placed: game >= PLACEMENT_GAMES,
  };
}
