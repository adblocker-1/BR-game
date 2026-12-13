// Deterministischer Zufallszahlengenerator (mulberry32).
// Server und Client erzeugen mit demselben Seed exakt dieselbe Arena.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randRange(rand, min, max) {
  return min + rand() * (max - min);
}

export function randInt(rand, min, max) {
  return Math.floor(randRange(rand, min, max + 1));
}

export function pick(rand, list) {
  return list[Math.floor(rand() * list.length) % list.length];
}

export function pickWeighted(rand, entries) {
  // entries: [[value, weight], ...]
  let total = 0;
  for (const [, w] of entries) total += w;
  let r = rand() * total;
  for (const [v, w] of entries) {
    r -= w;
    if (r <= 0) return v;
  }
  return entries[entries.length - 1][0];
}
