// Highlight-Clips (1.53.0): der beste Abschnitt der eigenen Siegpartie, abgespielt aus dem Replay.
// Zeiten sind Partiezeiten (wie in den Replay-Bildern).

export const CLIP_LEN = 25; // s: so lang ist ein Clip höchstens
export const CLIP_MIN = 12; // s: so lang mindestens
const PRE = 5; // s vor der ersten Ausschaltung im Ausschnitt
const POST = 3; // s nach der letzten

/**
 * Ausschnitt wählen: das Fenster mit den meisten eigenen Ausschaltungen (bei Gleichstand das spätere), sonst die
 * letzten Sekunden vor dem Sieg. end = Zeitpunkt des Siegs (Beginn der Siegeszeitlupe), start = erstes Bild.
 * Liefert { from, to, kills }.
 */
export function pickHighlight({ kills = [], end, start = 0, len = CLIP_LEN, min = CLIP_MIN }) {
  const stop = Math.max(start, end + POST); // die ersten Sekunden der Zeitlupe gehören dazu
  const times = kills.filter((t) => Number.isFinite(t) && t >= start && t <= stop).sort((a, b) => a - b);
  let best = null;
  for (let i = 0; i < times.length; i++) {
    let j = i;
    while (j + 1 < times.length && times[j + 1] - times[i] <= len - PRE - POST) j++;
    const n = j - i + 1;
    if (!best || n > best.n || (n === best.n && times[j] >= best.last)) best = { n, first: times[i], last: times[j] };
  }
  let from;
  let to;
  if (best) {
    to = Math.min(stop, best.last + POST);
    from = best.first - PRE;
    // Der Sieg kurz nach dem Ausschnitt: bis dahin verlängern, solange die Länge reicht
    if (stop - from <= len) to = stop;
  } else {
    to = stop;
    from = stop - min - 6;
  }
  if (to - from < min) from = to - min;
  if (to - from > len) from = to - len;
  from = Math.max(start, from);
  to = Math.min(stop, Math.max(to, from + 1));
  const r1 = (x) => Math.round(x * 10) / 10;
  return { from: r1(from), to: r1(to), kills: times.filter((t) => t >= from && t <= to).length };
}

/** Teil eines Links: clip=12.5-37.5&pov=3 */
export function clipQuery(clip) {
  return `clip=${clip.from}-${clip.to}${clip.pov ? `&pov=${clip.pov}` : ''}`;
}

/** Clip aus einer URL oder einem Suchteil lesen; null, wenn keiner drin ist */
export function parseClipQuery(text) {
  const s = String(text || '');
  const m = /[?&#]clip=(\d{1,5}(?:\.\d)?)-(\d{1,5}(?:\.\d)?)/.exec(s);
  if (!m) return null;
  const from = Number(m[1]);
  const to = Number(m[2]);
  if (!(to > from) || to - from > 120) return null;
  const p = /[?&#]pov=(\d{1,4})\b/.exec(s);
  return { from, to, pov: p ? Number(p[1]) : null };
}
