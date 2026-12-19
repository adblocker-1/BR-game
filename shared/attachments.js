// Waffenaufsätze (1.46.0): Visiere, Schalldämpfer und erweiterte Magazine. Ein Aufsatz sitzt fest an einer Waffe
// und geht mit ihr mit (Ablegen, Tausch, Ausscheiden). Gemeinsame Werte für Server, KI und Client.
// Alle Werte sind Startannahmen ohne Playtest.
//
// Übertragung als Bitfeld je Waffe (att): Bits 0–1 Visier (0 = keins, 1 Rotpunkt, 2 Holo, 3 4x-Zielfernrohr),
// Bit 2 Schalldämpfer, Bit 3 erweitertes Magazin. Beute 'attach' trägt die Art in r (1–5, Index in ATTACH_IDS).

// Index = Art in der Beute (r). 0 bleibt frei.
export const ATTACH_IDS = Object.freeze(['', 'reddot', 'holo', 'scope4', 'suppressor', 'extmag']);
export const ATTACH_SLOTS = Object.freeze(['sight', 'muzzle', 'mag']);

// slot: Platz an der Waffe; bits: Wert im Bitfeld (Visiere teilen sich Bits 0–1)
//   sight/zoom: Visier und Vergrößerung beim Zielen (ersetzt das Visier der Waffe), aimSpread: Faktor auf die
//   Streuung beim Zielen. fits: Waffen, an die der Aufsatz passt (Magazin: Schuss je Waffe).
export const ATTACHMENTS = Object.freeze({
  reddot: {
    id: 'reddot', slot: 'sight', bits: 1, name: 'Red Dot Sight', short: 'RD', color: '#ff6b5a',
    sight: 'red', zoom: 1.5, aimSpread: 0.85, fits: ['pistol', 'revolver', 'shotgun'],
  },
  holo: {
    id: 'holo', slot: 'sight', bits: 2, name: 'Holo Sight', short: 'Holo', color: '#5fe0ff',
    sight: 'holo', zoom: 1.9, aimSpread: 0.85, fits: ['shotgun', 'smg', 'autoshotgun'],
  },
  scope4: {
    id: 'scope4', slot: 'sight', bits: 3, name: '4x Scope', short: '4×', color: '#ffd166',
    sight: 'scope', zoom: 4, aimSpread: 0.85, fits: ['rifle', 'lmg'],
  },
  suppressor: {
    id: 'suppressor', slot: 'muzzle', bits: 4, name: 'Suppressor', short: 'Sup', color: '#b7c3d6',
    fits: ['pistol', 'smg', 'rifle', 'dmr', 'sniper'],
  },
  extmag: {
    id: 'extmag', slot: 'mag', bits: 8, name: 'Extended Mag', short: 'Ext', color: '#8cf08c',
    mags: { pistol: 18, smg: 45, autoshotgun: 12, rifle: 40, lmg: 60, dmr: 15, sniper: 7 },
  },
});
ATTACHMENTS.extmag.fits = Object.freeze(Object.keys(ATTACHMENTS.extmag.mags));

const SIGHT_BY_BITS = [null, 'reddot', 'holo', 'scope4'];
export const SIGHT_MASK = 3;
export const MUZZLE_BIT = 4;
export const MAG_BIT = 8;
export const ATT_MASK = 15;

// Hörweite eines Schusses mit Schalldämpfer im Verhältnis zur normalen (Client: Lautstärke und Reichweite)
export const SUPPRESSED_RANGE = 0.35;

export function attachById(id) {
  return ATTACHMENTS[id] || null;
}

// Art aus der Beute (r = 1–5) → Aufsatz
export function attachByKind(kind) {
  return ATTACHMENTS[ATTACH_IDS[kind]] || null;
}

export function attachKind(id) {
  const i = ATTACH_IDS.indexOf(id);
  return i > 0 ? i : 0;
}

export function attachFits(id, weaponId) {
  const A = ATTACHMENTS[id];
  return !!A && A.fits.includes(weaponId);
}

// Aufsatz-IDs eines Bitfelds, in der Reihenfolge Visier, Mündung, Magazin
export function attachList(att) {
  const a = att & ATT_MASK;
  const out = [];
  const s = SIGHT_BY_BITS[a & SIGHT_MASK];
  if (s) out.push(s);
  if (a & MUZZLE_BIT) out.push('suppressor');
  if (a & MAG_BIT) out.push('extmag');
  return out;
}

// Welcher Aufsatz sitzt am Platz slot ('sight' | 'muzzle' | 'mag')? (ID oder null)
export function attachAt(att, slot) {
  if (slot === 'sight') return SIGHT_BY_BITS[att & SIGHT_MASK];
  if (slot === 'muzzle') return att & MUZZLE_BIT ? 'suppressor' : null;
  return att & MAG_BIT ? 'extmag' : null;
}

function slotMask(slot) {
  return slot === 'sight' ? SIGHT_MASK : slot === 'muzzle' ? MUZZLE_BIT : MAG_BIT;
}

// Bitfeld mit Aufsatz id (ersetzt, was am selben Platz saß)
export function withAttach(att, id) {
  const A = ATTACHMENTS[id];
  if (!A) return att & ATT_MASK;
  return ((att & ATT_MASK) & ~slotMask(A.slot)) | A.bits;
}

// Nur Aufsätze behalten, die an die Waffe passen (Schutz gegen falsche Daten)
export function cleanAttach(weaponId, att) {
  let out = 0;
  for (const id of attachList(att | 0)) if (attachFits(id, weaponId)) out = withAttach(out, id);
  return out;
}

export function suppressed(att) {
  return !!(att & MUZZLE_BIT);
}

// Kurzbeschreibung für Beute und Hinweise, z. B. „+15 % accuracy when aiming · 4x zoom“
export function attachSummary(id) {
  const A = ATTACHMENTS[id];
  if (!A) return '';
  if (A.slot === 'sight') return `${A.zoom}x zoom, steadier aim`;
  if (A.slot === 'muzzle') return 'quieter shots, no muzzle flash';
  return 'more rounds per magazine';
}
