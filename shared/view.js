// Perspektive einer Partie (gemeinsam für Server und Client). Seit 1.35.0 gibt es nur noch die
// Ich-Perspektive ('first'): Die Schulterkamera ist als Spielmodus entfallen und kommt nur noch beim
// Absprung, am Steuer und beim Zuschauen zum Einsatz. Ältere Clients, die 'third' schicken, landen
// ebenfalls in einer 1.-Person-Partie.
export const VIEWS = ['first'];

export function sanitizeView() {
  return 'first';
}

export function viewName() {
  return '1. Person';
}
