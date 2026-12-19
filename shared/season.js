// Saison-Inhalte (1.50.0): Battle Pass mit 50 Stufen je Saison und Saison-Belohnungen je Höchstrang.
// Gilt auf Server (Vergabe, Prüfung) und Client (Anzeige). Alle Gegenstände sind kostenlos und werden nur
// über Spielen freigeschaltet (es gibt keine Bezahlstufe).
//
// Gegenstands-IDs tragen Art und Saison: c-s1-p10 (Figuren-Skin aus dem Pass, Stufe 10), w-s1-p15 (Waffen-Skin),
// f-s1-p8 (Rahmen), t-s1-p1 (Titel); Saison-Belohnungen: f-s1-gold, c-s1-gold, w-s1-diamond.
// Die Inhalte werden aus dem Thema der Saison erzeugt, also gibt es für jede künftige Saison eigene Gegenstände.
import { TIERS, tierFor } from './ranked.js';

export const PASS_TIERS = 50;
export const PASS_XP_PER_TIER = 2500; // 50 Stufen = 125.000 XP: mit Aufgaben in gut 5 Wochen, bei gelegentlichem Spielen etwa Stufe 30
export const PASS_QUEST_FACTOR = 2; // XP aus Aufgaben zählen im Pass doppelt

export const DEFAULT_FRAME = 'f-none';
export const DEFAULT_TITLE = 't-none';

// Stand im Pass aus Pass-XP: { tier (0…50), into, need, max }
export function passTier(xp) {
  const x = Math.max(0, Math.floor(Number(xp) || 0));
  const tier = Math.min(PASS_TIERS, Math.floor(x / PASS_XP_PER_TIER));
  const max = tier >= PASS_TIERS;
  return { tier, into: max ? 0 : x - tier * PASS_XP_PER_TIER, need: max ? 0 : PASS_XP_PER_TIER, max };
}

// Pass-XP einer Partie: alle verdienten XP, Aufgaben-XP doppelt
export function passXpFor({ matchXp = 0, achievementXp = 0, questXp = 0 } = {}) {
  return Math.max(0, Math.round(matchXp + achievementXp + questXp * PASS_QUEST_FACTOR));
}

// Gemeinsame Titel (jede Saison mit eigener ID); dazu 6 Titel je Thema
const TITLE_POOL = [
  'Cloud Walker', 'Hot Dropper', 'Zone Runner', 'Loot Goblin', 'Third Party', 'Last Circle',
  'Quiet Steps', 'Ramen Fuel', 'Dragon Rider', 'Ace in the Hole', 'Storm Chaser', 'Clutch Artist',
  'Sky Diver', 'Night Owl', 'Sharp Eyes', 'Steady Hands', 'Rising Star', 'Medic on Duty',
  'Wheelman', 'Zipline Pilot', 'Bush Ninja', 'Airdrop Hunter', 'Smoke Screen', 'Full Send',
  'Calculated', 'No Scope', 'Rooftop Royal', 'Scrap Collector', 'Final Ten', 'Kumo Legend',
];

// Themen der Saisons (Saison 5 nimmt wieder Thema 1 mit „II“ usw.)
export const THEMES = [
  {
    key: 'bloom', name: 'Cloud Bloom', color: '#f39ac0',
    titles: ['Petal Storm', 'Bloom Keeper', 'Spring Breeze', 'Sakura Blade', 'Cloud Gardener', 'Full Bloom'],
    skins: [
      { name: 'Petal Courier', colors: { top: '#f6b6cf', pants: '#5b4a6e', accent: '#ffffff', shoes: '#e88fb2' } },
      { name: 'Sky Gardener', colors: { top: '#9fd3f0', pants: '#40586e', accent: '#f6b6cf', shoes: '#f3f6fa' } },
      { name: 'Lantern Walker', colors: { top: '#ffcf8a', pants: '#6b3b4f', accent: '#ff7aa8', shoes: '#4a2d3a' } },
      { name: 'Bloom Warden', colors: { top: '#c48fe0', pants: '#2f2346', accent: '#ffe08a', shoes: '#f6b6cf' } },
      { name: 'Cloud Empress', colors: { top: '#fff4fa', pants: '#f39ac0', accent: '#ffd36b', shoes: '#c0598a' } },
    ],
    weapons: [
      { name: 'Petal', tint: '#f6b6cf', mix: 0.65 },
      { name: 'Spring Sky', tint: '#9fd3f0', mix: 0.65 },
      { name: 'Lantern', tint: '#ffb35c', mix: 0.65, metal: 0.3 },
      { name: 'Wisteria', tint: '#b07ee0', mix: 0.7, metal: 0.3 },
      { name: 'Cloud Blossom', tint: '#ffd6ea', mix: 0.8, metal: 0.5, glow: 0.3 },
    ],
    frames: [['Petal Ring', '#f6b6cf', '#ffffff'], ['Blossom Ring', '#f39ac0', '#9fd3f0'], ['Lantern Ring', '#ffb35c', '#f39ac0'], ['Bloom Crown', '#ffd36b', '#f39ac0']],
  },
  {
    key: 'neon', name: 'Neon Tide', color: '#38e0f2',
    titles: ['Tide Turner', 'Neon Drifter', 'Signal Lost', 'Wave Breaker', 'Glitch', 'Neon Sovereign'],
    skins: [
      { name: 'Wave Runner', colors: { top: '#1d3557', pants: '#101828', accent: '#38e0f2', shoes: '#2a4a7a' } },
      { name: 'Glow Diver', colors: { top: '#0f2f3a', pants: '#08161c', accent: '#5bffb0', shoes: '#123c48' } },
      { name: 'Synth Rider', colors: { top: '#3a1d57', pants: '#160c24', accent: '#ff4fd8', shoes: '#2a1640' } },
      { name: 'Riptide', colors: { top: '#123a5a', pants: '#0a1a2a', accent: '#ffe14f', shoes: '#38e0f2' } },
      { name: 'Neon Tidecaller', colors: { top: '#0b0f1e', pants: '#141a33', accent: '#38e0f2', shoes: '#ff4fd8' } },
    ],
    weapons: [
      { name: 'Wave', tint: '#2a6fa8', mix: 0.65 },
      { name: 'Glow Kelp', tint: '#3fd69a', mix: 0.65, glow: 0.2 },
      { name: 'Synthwave', tint: '#d04fc0', mix: 0.65, glow: 0.25 },
      { name: 'Deep Current', tint: '#0f3b5e', mix: 0.75, metal: 0.5 },
      { name: 'Neon Tide', tint: '#38e0f2', mix: 0.75, metal: 0.4, glow: 0.45 },
    ],
    frames: [['Signal Ring', '#38e0f2', '#0b0f1e'], ['Synth Ring', '#ff4fd8', '#38e0f2'], ['Kelp Ring', '#5bffb0', '#123c48'], ['Tide Crown', '#38e0f2', '#ff4fd8']],
  },
  {
    key: 'ember', name: 'Ember Sky', color: '#ff7a3c',
    titles: ['Ember Heart', 'Ashborn', 'Sunset Rider', 'Firefly', 'Kindling', 'Phoenix Rising'],
    skins: [
      { name: 'Ash Scout', colors: { top: '#5a4a44', pants: '#2a2220', accent: '#ff7a3c', shoes: '#3a2e2a' } },
      { name: 'Sunset Courier', colors: { top: '#ff9a5c', pants: '#4a2230', accent: '#ffe08a', shoes: '#6b2e2e' } },
      { name: 'Cinder Monk', colors: { top: '#8a2a1c', pants: '#1e1414', accent: '#ffb347', shoes: '#2e1e1a' } },
      { name: 'Firefly', colors: { top: '#2a2438', pants: '#14101c', accent: '#ffd24f', shoes: '#ff7a3c' } },
      { name: 'Phoenix Regent', colors: { top: '#c4301c', pants: '#2a0e0e', accent: '#ffd24f', shoes: '#ff9a3c' } },
    ],
    weapons: [
      { name: 'Ash', tint: '#5a524e', mix: 0.7 },
      { name: 'Sunset', tint: '#ff8a4c', mix: 0.65 },
      { name: 'Cinder', tint: '#8a2a1c', mix: 0.7, metal: 0.3 },
      { name: 'Molten', tint: '#ff6a1c', mix: 0.7, metal: 0.5, glow: 0.3 },
      { name: 'Phoenix', tint: '#ffb02e', mix: 0.85, metal: 0.8, glow: 0.4 },
    ],
    frames: [['Ash Ring', '#5a524e', '#ff7a3c'], ['Sunset Ring', '#ff8a4c', '#ffd24f'], ['Cinder Ring', '#c4301c', '#ffb347'], ['Phoenix Crown', '#ffd24f', '#c4301c']],
  },
  {
    key: 'frost', name: 'Frost Lotus', color: '#9fe3ff',
    titles: ['Frostbite', 'Snow Lotus', 'Cold Blooded', 'Ice Veil', 'Winter Ghost', 'Frost Sovereign'],
    skins: [
      { name: 'Snow Scout', colors: { top: '#e8f3fb', pants: '#7a90a8', accent: '#4fb6f0', shoes: '#ffffff' } },
      { name: 'Ice Courier', colors: { top: '#9fe3ff', pants: '#2a3e58', accent: '#ffffff', shoes: '#5a7ea8' } },
      { name: 'Lotus Guard', colors: { top: '#c8d8ff', pants: '#3a3060', accent: '#ff9ad2', shoes: '#ffffff' } },
      { name: 'Glacier', colors: { top: '#2a5a80', pants: '#12263a', accent: '#bff4ff', shoes: '#e8f3fb' } },
      { name: 'Frost Empress', colors: { top: '#f4fbff', pants: '#9fe3ff', accent: '#6b8cff', shoes: '#d9ecff' } },
    ],
    weapons: [
      { name: 'Snow', tint: '#eef6fb', mix: 0.7 },
      { name: 'Ice', tint: '#9fe3ff', mix: 0.65, metal: 0.3 },
      { name: 'Lotus', tint: '#c8b8ff', mix: 0.65 },
      { name: 'Glacier', tint: '#2a6a9a', mix: 0.75, metal: 0.6 },
      { name: 'Frost Lotus', tint: '#bff4ff', mix: 0.85, metal: 0.7, glow: 0.4 },
    ],
    frames: [['Snow Ring', '#eef6fb', '#9fe3ff'], ['Ice Ring', '#9fe3ff', '#2a6a9a'], ['Lotus Ring', '#c8b8ff', '#ffffff'], ['Frost Crown', '#bff4ff', '#6b8cff']],
  },
];

const ROMAN = ['', '', ' II', ' III', ' IV', ' V', ' VI', ' VII', ' VIII', ' IX', ' X'];

// Thema einer Saison (Name mit Zählung, wenn sich Themen wiederholen)
export function themeFor(season) {
  const n = Math.max(1, season | 0);
  const t = THEMES[(n - 1) % THEMES.length];
  const round = Math.floor((n - 1) / THEMES.length) + 1;
  return { ...t, name: `${t.name}${ROMAN[round] ?? ` ${round}`}` };
}

// Feste Stufen für Skins und Rahmen; alle anderen Stufen geben Titel
const CHAR_TIERS = [10, 20, 30, 40, 50];
const WEAPON_TIERS = [5, 15, 25, 35, 45];
const FRAME_TIERS = [8, 22, 33, 48];
const THEME_TITLE_TIERS = [1, 13, 27, 37, 43, 49];

function passItem(season, tier) {
  const theme = themeFor(season);
  const tag = `s${season}-p${tier}`;
  const base = { season, tier, source: 'pass' };
  let i = CHAR_TIERS.indexOf(tier);
  if (i >= 0) return { ...base, id: `c-${tag}`, kind: 'character', name: theme.skins[i].name, colors: theme.skins[i].colors };
  i = WEAPON_TIERS.indexOf(tier);
  if (i >= 0) {
    const w = theme.weapons[i];
    return { ...base, id: `w-${tag}`, kind: 'weapon', name: w.name, tint: w.tint, mix: w.mix, metal: w.metal, glow: w.glow };
  }
  i = FRAME_TIERS.indexOf(tier);
  if (i >= 0) {
    const [name, c1, c2] = theme.frames[i];
    return { ...base, id: `f-${tag}`, kind: 'frame', name, c1, c2, style: i === FRAME_TIERS.length - 1 ? 'crown' : 'ring' };
  }
  i = THEME_TITLE_TIERS.indexOf(tier);
  if (i >= 0) return { ...base, id: `t-${tag}`, kind: 'title', name: theme.titles[i] };
  // Übrige Stufen der Reihe nach aus dem gemeinsamen Vorrat
  let k = 0;
  for (let t = 1; t < tier; t++) {
    if (!CHAR_TIERS.includes(t) && !WEAPON_TIERS.includes(t) && !FRAME_TIERS.includes(t) && !THEME_TITLE_TIERS.includes(t)) k++;
  }
  return { ...base, id: `t-${tag}`, kind: 'title', name: TITLE_POOL[k % TITLE_POOL.length] };
}

// Alle 50 Belohnungen des Passes einer Saison (Stufe 1 … 50)
export function passRewards(season) {
  return Array.from({ length: PASS_TIERS }, (_, i) => passItem(season, i + 1));
}

// Belohnungen, die genau zwischen zwei Pass-Stufen dazukommen
export function passRewardsBetween(season, tierBefore, tierAfter) {
  const out = [];
  for (let t = Math.max(0, tierBefore) + 1; t <= Math.min(PASS_TIERS, tierAfter); t++) out.push(passItem(season, t));
  return out;
}

// ---------- Saison-Belohnungen je Höchstrang (am Saison-Ende) ----------

// Bronze/Silber: Rahmen; Gold/Platin: dazu Figuren-Skin; Diamant/Meister: dazu Waffen-Skin
const RANK_SKINS = {
  gold: { top: '#e6b53c', pants: '#3a2c12', accent: '#fff3c4', shoes: '#8a6a1c' },
  platinum: { top: '#4fc1c0', pants: '#173b3d', accent: '#e9ffff', shoes: '#2a6f6e' },
  diamond: { top: '#7fb8ff', pants: '#16264a', accent: '#ffffff', shoes: '#3f6fb8' },
  master: { top: '#c06bff', pants: '#241036', accent: '#ffd86b', shoes: '#5e2a8a' },
};
const RANK_WEAPONS = {
  diamond: { tint: '#9fd0ff', mix: 0.85, metal: 0.75, glow: 0.3 },
  master: { tint: '#b45cff', mix: 0.85, metal: 0.65, glow: 0.45 },
};

function rankItem(season, tierId, kind) {
  const t = TIERS.find((x) => x.id === tierId);
  if (!t) return null;
  const base = { season, rank: t.id, source: 'rank' };
  if (kind === 'frame') return { ...base, id: `f-s${season}-${t.id}`, kind, name: `S${season} ${t.name}`, c1: t.color, c2: t.id === 'master' ? '#ffd86b' : '#ffffff', style: TIERS.indexOf(t) >= 4 ? 'crown' : 'ring' };
  if (kind === 'character' && RANK_SKINS[t.id]) return { ...base, id: `c-s${season}-${t.id}`, kind, name: `S${season} ${t.name} Vanguard`, colors: RANK_SKINS[t.id] };
  if (kind === 'weapon' && RANK_WEAPONS[t.id]) return { ...base, id: `w-s${season}-${t.id}`, kind, name: `S${season} ${t.name}`, ...RANK_WEAPONS[t.id] };
  return null;
}

// Belohnung für den Höchstrang einer Saison: Liste der Gegenstände
export function seasonRewardItems(season, tierId) {
  return ['frame', 'character', 'weapon'].map((k) => rankItem(season, tierId, k)).filter(Boolean);
}

// Übersicht für das Menü: je Stufe die Gegenstände dieser Saison
export function seasonRewardTable(season) {
  return TIERS.map((t) => ({ tier: t.id, name: t.name, color: t.color, items: seasonRewardItems(season, t.id) }));
}

export function seasonRewardTier(peak) {
  return tierFor(peak).id;
}

// ---------- Nachschlagen ----------

const ID_RE = /^([cwft])-s(\d{1,3})-(?:p(\d{1,2})|([a-z]+))$/;
const KIND = { c: 'character', w: 'weapon', f: 'frame', t: 'title' };

// Saison-Gegenstand zu einer ID (oder null)
export function seasonItem(id) {
  const m = ID_RE.exec(String(id || ''));
  if (!m) return null;
  const season = Number(m[2]);
  if (season < 1) return null;
  if (m[3]) {
    const tier = Number(m[3]);
    if (tier < 1 || tier > PASS_TIERS) return null;
    const item = passItem(season, tier);
    return item.kind === KIND[m[1]] ? item : null;
  }
  return rankItem(season, m[4], KIND[m[1]]);
}

// Rahmen und Titel (ohne Saison-Bezug gibt es nur „kein Rahmen“/„kein Titel“)
export function frameItem(id) {
  const it = seasonItem(id);
  return it && it.kind === 'frame' ? it : null;
}
export function titleItem(id) {
  const it = seasonItem(id);
  return it && it.kind === 'title' ? it : null;
}

// Gewählten Rahmen und Titel prüfen: nur, was man besitzt (owned = Set der IDs)
export function sanitizeExtras(wanted, owned) {
  const w = wanted && typeof wanted === 'object' ? wanted : {};
  const has = (id) => (owned instanceof Set ? owned.has(id) : (owned || []).includes(id));
  const f = frameItem(w.frame);
  const t = titleItem(w.title);
  return {
    frame: f && has(f.id) ? f.id : DEFAULT_FRAME,
    title: t && has(t.id) ? t.id : DEFAULT_TITLE,
  };
}

// Wie bekommt man den Gegenstand? (Text fürs Menü)
export function seasonUnlockText(item) {
  if (!item) return '';
  if (item.source === 'pass') return `Season ${item.season} Battle Pass tier ${item.tier}`;
  const t = TIERS.find((x) => x.id === item.rank);
  return `Season ${item.season} reward for reaching ${t ? t.name : item.rank}`;
}
