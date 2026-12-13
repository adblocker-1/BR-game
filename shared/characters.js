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
    colors: { hair: '#2b3a8c', skin: '#f3d2b8', eyes: '#3fa7ff', top: '#d6334a', pants: '#2c2f3a', accent: '#ffd166', shoes: '#f5f5f5' },
  },
  {
    id: 'ren',
    name: 'Ren',
    gender: 'm',
    title: 'Silberklinge',
    hairStyle: 'swept',
    outfit: 'coat',
    colors: { hair: '#dfe6ee', skin: '#e9c3a3', eyes: '#8e5cff', top: '#2f6f5e', pants: '#1f2530', accent: '#c9f2e1', shoes: '#3b2a20' },
  },
  {
    id: 'takeshi',
    name: 'Takeshi',
    gender: 'm',
    title: 'Funkenwächter',
    hairStyle: 'short',
    outfit: 'hoodie',
    colors: { hair: '#1c1a1f', skin: '#c99872', eyes: '#ff8a3d', top: '#f29e38', pants: '#3a4a6b', accent: '#232323', shoes: '#d14b3a' },
  },
  {
    id: 'aiko',
    name: 'Aiko',
    gender: 'f',
    title: 'Kirschblütenjägerin',
    hairStyle: 'ponytail',
    outfit: 'jacket',
    colors: { hair: '#ff7eb6', skin: '#f6d7c3', eyes: '#2fc6a5', top: '#3d5fc4', pants: '#273049', accent: '#ffffff', shoes: '#ffffff' },
  },
  {
    id: 'yuna',
    name: 'Yuna',
    gender: 'f',
    title: 'Abendrot-Taktikerin',
    hairStyle: 'bob',
    outfit: 'hoodie',
    colors: { hair: '#ff9a3c', skin: '#f1cdb0', eyes: '#5a8dff', top: '#7b4fc9', pants: '#2b2b38', accent: '#ffe08a', shoes: '#ffcf5c' },
  },
  {
    id: 'hikari',
    name: 'Hikari',
    gender: 'f',
    title: 'Mondschein-Scharfschützin',
    hairStyle: 'long',
    outfit: 'coat',
    colors: { hair: '#5b3fa8', skin: '#e8bfa0', eyes: '#ffcc33', top: '#e8e4f2', pants: '#3b3355', accent: '#9b7bff', shoes: '#2c2540' },
  },
];

export const CHARACTER_IDS = CHARACTERS.map((c) => c.id);

export function getCharacter(id) {
  return CHARACTERS.find((c) => c.id === id) || CHARACTERS[0];
}

export const BOT_NAMES = [
  'Haruto', 'Mei', 'Sora', 'Riku', 'Nana', 'Kenji', 'Yui', 'Toma', 'Rin', 'Asahi',
  'Hana', 'Kaede', 'Shin', 'Mio', 'Daichi', 'Emi', 'Jun', 'Saki', 'Ryo', 'Kana',
];
