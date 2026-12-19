// Tägliche und wöchentliche Aufgaben mit XP-Belohnung (1.48.0). Nur für angemeldete Spieler.
// Jede Person bekommt je Tag 3 und je Woche 3 Aufgaben, fest aus Konto und Zeitraum gewürfelt (deutsche Zeit:
// neue Tagesaufgaben um 00:00, neue Wochenaufgaben am Montag um 00:00). Der Server zählt nach jeder Partie
// (außer Training) mit; ist das Ziel erreicht, gibt es die XP sofort.
import { mulberry32 } from './rng.js';
import { dayKey, weekKey, nextDayStart, nextWeekStart } from './calendar.js';

export const QUESTS_PER_PERIOD = 3;

const W = (ids) => (m) => ids.reduce((s, id) => s + (m.weaponKills?.[id] || 0), 0);
const BR = (m) => m.event !== 'tdm'; // Platzierungen gibt es nur im Battle Royale

// gain(m): Beitrag einer Partie. m = { kills, damage, headshots, revives, seconds, place, total, won, weaponKills,
// longestKill, event, team }. group: höchstens eine Aufgabe je Gruppe und Zeitraum.
export const DAILY_QUESTS = [
  { id: 'd-kills', group: 'kills', text: 'Eliminate 5 opponents', goal: 5, xp: 300, gain: (m) => m.kills },
  { id: 'd-kills-8', group: 'kills', text: 'Eliminate 8 opponents', goal: 8, xp: 400, gain: (m) => m.kills },
  { id: 'd-damage', group: 'damage', text: 'Deal 1,000 damage', goal: 1000, xp: 300, gain: (m) => Math.floor(m.damage) },
  { id: 'd-damage-2k', group: 'damage', text: 'Deal 2,000 damage', goal: 2000, xp: 400, gain: (m) => Math.floor(m.damage) },
  { id: 'd-matches', group: 'play', text: 'Play 3 matches', goal: 3, xp: 250, gain: () => 1 },
  { id: 'd-survive', group: 'play', text: 'Stay in matches for 15 minutes in total', goal: 900, xp: 250, unit: 's', gain: (m) => Math.floor(m.seconds) },
  { id: 'd-top10', group: 'place', text: 'Finish in the top 10 twice (Battle Royale)', goal: 2, xp: 300, gain: (m) => (BR(m) && m.place <= 10 ? 1 : 0) },
  { id: 'd-top-half', group: 'place', text: 'Finish in the top half 3 times (Battle Royale)', goal: 3, xp: 300, gain: (m) => (BR(m) && m.place <= Math.max(1, Math.ceil(m.total / 2)) ? 1 : 0) },
  { id: 'd-headshots', group: 'skill', text: 'Land 10 headshots', goal: 10, xp: 300, gain: (m) => m.headshots },
  { id: 'd-revives', group: 'skill', text: 'Revive 2 teammates (Duo or Squad)', goal: 2, xp: 300, gain: (m) => m.revives },
  { id: 'd-shotgun', group: 'weapon', text: 'Get 3 eliminations with shotguns', goal: 3, xp: 300, gain: W(['shotgun', 'autoshotgun']) },
  { id: 'd-rifle', group: 'weapon', text: 'Get 3 eliminations with assault rifles or the LMG', goal: 3, xp: 300, gain: W(['rifle', 'lmg']) },
  { id: 'd-smg', group: 'weapon', text: 'Get 3 eliminations with the SMG', goal: 3, xp: 300, gain: W(['smg']) },
  { id: 'd-sniper', group: 'weapon', text: 'Get 2 eliminations with sniper or marksman rifles', goal: 2, xp: 300, gain: W(['sniper', 'dmr']) },
  { id: 'd-pistol', group: 'weapon', text: 'Get 2 eliminations with pistols or the revolver', goal: 2, xp: 300, gain: W(['pistol', 'revolver']) },
];

export const WEEKLY_QUESTS = [
  { id: 'w-kills', group: 'kills', text: 'Eliminate 40 opponents', goal: 40, xp: 1500, gain: (m) => m.kills },
  { id: 'w-damage', group: 'damage', text: 'Deal 10,000 damage', goal: 10000, xp: 1500, gain: (m) => Math.floor(m.damage) },
  { id: 'w-matches', group: 'play', text: 'Play 15 matches', goal: 15, xp: 1200, gain: () => 1 },
  { id: 'w-top10', group: 'place', text: 'Finish in the top 10 eight times (Battle Royale)', goal: 8, xp: 1500, gain: (m) => (BR(m) && m.place <= 10 ? 1 : 0) },
  { id: 'w-win', group: 'place', text: 'Win a Battle Royale match', goal: 1, xp: 2000, gain: (m) => (BR(m) && m.won ? 1 : 0) },
  { id: 'w-headshots', group: 'skill', text: 'Land 60 headshots', goal: 60, xp: 1500, gain: (m) => m.headshots },
  { id: 'w-longshot', group: 'skill', text: 'Eliminate someone from 100 m or more', goal: 1, xp: 1200, gain: (m) => (m.longestKill >= 100 ? 1 : 0) },
  { id: 'w-explosive', group: 'weapon', text: 'Get 10 eliminations with grenades or rockets', goal: 10, xp: 1500, gain: W(['frag', 'rocket']) },
  { id: 'w-blade', group: 'weapon', text: 'Get 5 eliminations with the Energy Blade', goal: 5, xp: 1500, gain: W(['blade']) },
  { id: 'w-event', group: 'event', text: 'Play 3 weekend event matches', goal: 3, xp: 1500, gain: (m) => (m.event ? 1 : 0) },
];

const ALL = new Map([...DAILY_QUESTS, ...WEEKLY_QUESTS].map((q) => [q.id, q]));

export function questById(id) {
  return ALL.get(id) || null;
}

function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// Aufgaben einer Person für einen Zeitraum (period = 'D2026-12-19' oder 'W2026-12-14'): je Gruppe höchstens eine
export function questsFor(accountId, period) {
  const pool = period.startsWith('W') ? WEEKLY_QUESTS : DAILY_QUESTS;
  const rand = mulberry32(hashString(`${accountId}|${period}`));
  const groups = [...new Set(pool.map((q) => q.group))];
  // Gruppen mischen (Fisher-Yates), dann aus den ersten drei je eine Aufgabe
  for (let i = groups.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [groups[i], groups[j]] = [groups[j], groups[i]];
  }
  return groups.slice(0, QUESTS_PER_PERIOD).map((g) => {
    const options = pool.filter((q) => q.group === g);
    return options[Math.floor(rand() * options.length)];
  });
}

// Zeiträume zu einem Zeitpunkt: { daily: { key, resetsAt }, weekly: { key, resetsAt } }
export function questPeriods(ms = Date.now()) {
  return {
    daily: { key: `D${dayKey(ms)}`, resetsAt: nextDayStart(ms) },
    weekly: { key: weekKey(ms), resetsAt: nextWeekStart(ms) },
  };
}

// Beitrag einer Partie zu einer Aufgabe (ganze Zahl ≥ 0)
export function questGain(q, m) {
  const n = Math.floor(Number(q.gain(m)) || 0);
  return Math.max(0, n);
}

// Fortschritt als Text: „3 / 5“, bei Zeit „7 / 15 min“
export function questProgressText(q, progress) {
  if (q.unit === 's') return `${Math.floor(Math.min(progress, q.goal) / 60)} / ${q.goal / 60} min`;
  return `${Math.min(progress, q.goal).toLocaleString('en-US')} / ${q.goal.toLocaleString('en-US')}`;
}
