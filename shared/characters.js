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
    colors: { hair: '#243256', skin: '#f3d2b8', eyes: '#3fa7ff', top: '#852e48', pants: '#253253', accent: '#f16a54', shoes: '#a3b6d2' },
  },
  {
    id: 'ren',
    name: 'Ren',
    gender: 'm',
    title: 'Silberklinge',
    hairStyle: 'swept',
    outfit: 'coat',
    colors: { hair: '#c8d4ed', skin: '#e9c3a3', eyes: '#8e5cff', top: '#2556a5', pants: '#263855', accent: '#ebb96d', shoes: '#222f4d' },
  },
  {
    id: 'takeshi',
    name: 'Takeshi',
    gender: 'm',
    title: 'Funkenwächter',
    hairStyle: 'short',
    outfit: 'hoodie',
    colors: { hair: '#1c1a1f', skin: '#c99872', eyes: '#ff8a3d', top: '#3d5166', pants: '#293550', accent: '#ff8e4e', shoes: '#1c2943' },
  },
  {
    id: 'aiko',
    name: 'Aiko',
    gender: 'f',
    title: 'Himmelspilotin',
    hairStyle: 'ponytail',
    outfit: 'jacket',
    colors: { hair: '#e9b888', skin: '#f6d7c3', eyes: '#2fc6a5', top: '#203d78', pants: '#45567a', accent: '#67d7f0', shoes: '#d4def2' },
  },
  {
    id: 'yuna',
    name: 'Yuna',
    gender: 'f',
    title: 'Abendrot-Taktikerin',
    hairStyle: 'bob',
    outfit: 'hoodie',
    colors: { hair: '#ad5360', skin: '#f1cdb0', eyes: '#5a8dff', top: '#cdd8ef', pants: '#2c3457', accent: '#ff8153', shoes: '#314875' },
  },
  {
    id: 'hikari',
    name: 'Hikari',
    gender: 'f',
    title: 'Mondschein-Scharfschützin',
    hairStyle: 'long',
    outfit: 'coat',
    colors: { hair: '#393153', skin: '#e8bfa0', eyes: '#ffcc33', top: '#e2e8ff', pants: '#302f50', accent: '#9484fa', shoes: '#242644' },
  },
];

export const CHARACTER_IDS = CHARACTERS.map((c) => c.id);

export function getCharacter(id) {
  return CHARACTERS.find((c) => c.id === id) || CHARACTERS[0];
}

export const BOT_NAMES = [
  'Haruto', 'Mei', 'Sora', 'Riku', 'Nana', 'Kenji', 'Yui', 'Toma', 'Rin', 'Asahi',
  'Hana', 'Kaede', 'Shin', 'Mio', 'Daichi', 'Emi', 'Jun', 'Saki', 'Ryo', 'Kana',
  'Itsuki', 'Aoi', 'Hinata', 'Sena', 'Takumi', 'Noa', 'Sota', 'Yuzu', 'Kohaku', 'Akira',
  'Tsubasa', 'Mana', 'Hayato', 'Koharu', 'Hotaru', 'Minato', 'Ayane', 'Shun', 'Shiori', 'Yuto',
  'Chiyo', 'Kazuki',
];
