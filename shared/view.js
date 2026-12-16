// Perspektive einer Partie (gemeinsam für Server und Client): eigener Spielmodus, gilt für alle Teilnehmer.
// 'third' = Schulterkamera (3. Person), 'first' = nur Ich-Perspektive (1. Person).
export const VIEWS = ['third', 'first'];

// Ungültige Werte ergeben die Schulterkamera
export function sanitizeView(raw) {
  return raw === 'first' ? 'first' : 'third';
}

export function viewName(view) {
  return sanitizeView(view) === 'first' ? '1. Person' : '3. Person';
}
