// Originale, anime-inspirierte Spielfiguren. Alle Figuren sind Erwachsene
// mit alltagstauglicher, nicht sexualisierter Kleidung.

export const CHARACTERS = [
  {
    id: 'kaito',
    name: 'Kaito',
    gender: 'm',
    title: 'Sturmläufer',
    hairStyle: 'spiky',
    outfit: 'jacket',
    // Schnell, aber zerbrechlich
    stats: { hp: 85, speed: 1.1 },
    colors: { hair: '#243256', skin: '#f3d2b8', eyes: '#3fa7ff', top: '#852e48', pants: '#253253', accent: '#f16a54', shoes: '#a3b6d2' },
  },
  {
    id: 'ren',
    name: 'Ren',
    gender: 'm',
    title: 'Silberklinge',
    hairStyle: 'swept',
    outfit: 'coat',
    // Nahkämpfer: Klinge stark, Schusswaffen streuen mehr
    stats: { blade: 1.5, speed: 1.04, spread: 1.15 },
    colors: { hair: '#c8d4ed', skin: '#e9c3a3', eyes: '#8e5cff', top: '#2556a5', pants: '#263855', accent: '#ebb96d', shoes: '#222f4d' },
  },
  {
    id: 'takeshi',
    name: 'Takeshi',
    gender: 'm',
    title: 'Funkenwächter',
    hairStyle: 'short',
    outfit: 'hoodie',
    // Tank: viele Lebenspunkte, langsamer
    stats: { hp: 130, speed: 0.92 },
    colors: { hair: '#1c1a1f', skin: '#c99872', eyes: '#ff8a3d', top: '#3d5166', pants: '#293550', accent: '#ff8e4e', shoes: '#1c2943' },
  },
  {
    id: 'aiko',
    name: 'Aiko',
    gender: 'f',
    title: 'Himmelspilotin',
    hairStyle: 'ponytail',
    outfit: 'jacket',
    // Beweglich in der Höhe: klettert, springt und gleitet besser
    stats: { hp: 90, climb: 1.5, jump: 1.15, glide: 1.25 },
    colors: { hair: '#e9b888', skin: '#f6d7c3', eyes: '#2fc6a5', top: '#203d78', pants: '#45567a', accent: '#67d7f0', shoes: '#d4def2' },
  },
  {
    id: 'yuna',
    name: 'Yuna',
    gender: 'f',
    title: 'Abendrot-Taktikerin',
    hairStyle: 'bob',
    outfit: 'hoodie',
    // Trägt eine Waffe mehr, ist dafür etwas langsamer
    stats: { slots: 3, speed: 0.95 },
    colors: { hair: '#ad5360', skin: '#f1cdb0', eyes: '#5a8dff', top: '#cdd8ef', pants: '#2c3457', accent: '#ff8153', shoes: '#314875' },
  },
  {
    id: 'hikari',
    name: 'Hikari',
    gender: 'f',
    title: 'Mondschein-Scharfschützin',
    hairStyle: 'long',
    outfit: 'coat',
    // Präzise auf Distanz, verträgt wenig
    stats: { hp: 85, spread: 0.75, headshot: 1.15 },
    colors: { hair: '#393153', skin: '#e8bfa0', eyes: '#ffcc33', top: '#e2e8ff', pants: '#302f50', accent: '#9484fa', shoes: '#242644' },
  },
];

// Attribute je Figur. Fehlende Werte gelten als Standard (DEFAULT_STATS).
//   hp:       maximale Lebenspunkte
//   speed:    Faktor auf Gehen, Sprinten und Ducken
//   slots:    Waffenplätze zusätzlich zur Energieklinge
//   climb, jump, glide: Faktoren auf Klettertempo, Sprungkraft und Gleittempo
//   blade:    Faktor auf den Schaden der Energieklinge
//   spread:   Faktor auf die Streuung von Schusswaffen (kleiner = präziser)
//   headshot: Faktor auf den Kopftreffer-Bonus von Schusswaffen
export const DEFAULT_STATS = Object.freeze({ hp: 100, speed: 1, slots: 2, climb: 1, jump: 1, glide: 1, blade: 1, spread: 1, headshot: 1 });
export const MAX_WEAPON_SLOTS = 3; // höchster Wert von stats.slots (Feld 0 ist immer die Klinge)

export function characterStats(id) {
  return { ...DEFAULT_STATS, ...getCharacter(id).stats };
}

// Kurze Vor- und Nachteile für die Charakterauswahl (aus den Attributen abgeleitet)
export function characterTraits(id) {
  const s = characterStats(id);
  const D = DEFAULT_STATS;
  const pct = (v) => `${v > 1 ? '+' : '−'}${Math.round(Math.abs(v - 1) * 100)} %`;
  const out = [];
  const add = (good, text) => out.push({ good, text });
  if (s.hp !== D.hp) add(s.hp > D.hp, `${s.hp} Lebenspunkte`);
  if (s.speed !== 1) add(s.speed > 1, `Lauftempo ${pct(s.speed)}`);
  if (s.slots !== D.slots) add(s.slots > D.slots, `${s.slots} Waffenplätze statt ${D.slots}`);
  if (s.climb !== 1) add(s.climb > 1, `Klettern ${pct(s.climb)}`);
  if (s.jump !== 1) add(s.jump > 1, `Sprungkraft ${pct(s.jump)}`);
  if (s.glide !== 1) add(s.glide > 1, `Gleiten ${pct(s.glide)}`);
  if (s.blade !== 1) add(s.blade > 1, `Klingenschaden ${pct(s.blade)}`);
  if (s.spread !== 1) add(s.spread < 1, `Streuung ${pct(s.spread)}`);
  if (s.headshot !== 1) add(s.headshot > 1, `Kopftreffer ${pct(s.headshot)}`);
  return out.sort((a, b) => b.good - a.good);
}

export const CHARACTER_IDS = CHARACTERS.map((c) => c.id);

export function getCharacter(id) {
  return CHARACTERS.find((c) => c.id === id) || CHARACTERS[0];
}

export const BOT_NAMES = [
  'Haruto', 'Mei', 'Sora', 'Riku', 'Nana', 'Kenji', 'Yui', 'Toma', 'Rin', 'Asahi',
  'Hana', 'Kaede', 'Shin', 'Mio', 'Daichi', 'Emi', 'Jun', 'Saki', 'Ryo', 'Kana',
  'Itsuki', 'Aoi', 'Hinata', 'Sena', 'Takumi', 'Noa', 'Sota', 'Yuzu', 'Kohaku', 'Akira',
  'Tsubasa', 'Mana', 'Hayato', 'Koharu', 'Hotaru', 'Minato', 'Ayane', 'Shun', 'Shiori', 'Yuto',
  'Chiyo', 'Kazuki', 'Airi', 'Akane', 'Arata', 'Ayumi', 'Chihiro', 'Eiji', 'Fumika', 'Futaba',
  'Genta', 'Goro', 'Hajime', 'Haruka', 'Hibiki', 'Hiro', 'Honoka', 'Ibuki', 'Isamu', 'Izumi',
  'Kai', 'Kanon', 'Kei', 'Kiko', 'Kirara', 'Kota', 'Kyo', 'Madoka', 'Makoto', 'Mamoru',
  'Masa', 'Michi', 'Midori', 'Mika', 'Misaki', 'Mitsu', 'Momo', 'Nagisa', 'Nao', 'Natsu',
  'Nozomi', 'Rei', 'Renji', 'Ruka', 'Sachi', 'Satsuki', 'Seiji', 'Shota', 'Subaru', 'Suzu',
  'Taiga', 'Tamaki', 'Tetsu', 'Tomo', 'Umi', 'Wataru', 'Yamato', 'Yoshi', 'Yuki', 'Yuma',
];
