// Perspektive einer Partie (gemeinsam für Server und Client). Seit 1.35.0 gibt es nur noch die
// Ich-Perspektive ('first'), auch beim Absprung, am Steuer und beim Zuschauen. Ältere Clients, die
// 'third' schicken, landen ebenfalls in einer 1.-Person-Partie.
export const VIEWS = ['first'];

export function sanitizeView() {
  return 'first';
}

export function viewName() {
  return 'First person';
}
