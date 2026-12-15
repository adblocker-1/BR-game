// Waffendefinitionen. Der Server berechnet Treffer ausschließlich anhand dieser Werte.

// Balance (siehe design/balance): jede Waffe hat eine Entfernung, in der sie am stärksten ist.
//   falloff: [ab Meter, bis Meter, Restfaktor] – Schaden fällt dazwischen linear auf den Restfaktor
//   bloom:   Streuungszuwachs je Schuss, bloomDecay: Abbau pro Sekunde (exponentiell), bloomMax: Obergrenze
//   pierce:  Anteil des Schadens, der am Schild vorbei direkt auf die Lebenspunkte geht
export const WEAPONS = {
  blade: {
    id: 'blade', name: 'Energieklinge', type: 'melee', rarity: 0,
    damage: 34, cooldown: 0.5, range: 2.9, arc: 1.2, headshot: 1, pierce: 0.5,
  },
  pistol: {
    id: 'pistol', name: 'Kirschpistole', type: 'gun', rarity: 1,
    damage: 21, cooldown: 0.28, spread: 0.008, range: 100, pellets: 1, ammoPickup: 42, headshot: 1.75,
    falloff: [40, 100, 0.75],
  },
  smg: {
    id: 'smg', name: 'Wirbel-MP', type: 'gun', rarity: 2,
    damage: 11, cooldown: 0.085, spread: 0.032, range: 55, pellets: 1, ammoPickup: 90, headshot: 1.5,
    falloff: [12, 45, 0.5], bloom: 0.003, bloomDecay: 4, bloomMax: 0.015,
  },
  shotgun: {
    id: 'shotgun', name: 'Taifun-Schrotflinte', type: 'gun', rarity: 2,
    damage: 13, cooldown: 0.9, spread: 0.075, range: 28, pellets: 8, ammoPickup: 20, headshot: 1.25,
    falloff: [6, 24, 0.35],
  },
  rifle: {
    id: 'rifle', name: 'Himmelsgewehr', type: 'gun', rarity: 3,
    damage: 17, cooldown: 0.16, spread: 0.01, range: 130, pellets: 1, ammoPickup: 75, headshot: 1.5,
    falloff: [60, 130, 0.7], bloom: 0.005, bloomDecay: 3.5, bloomMax: 0.022,
  },
  sniper: {
    id: 'sniper', name: 'Mondlicht-Präzisionsgewehr', type: 'gun', rarity: 4,
    damage: 80, cooldown: 1.4, spread: 0, range: 260, pellets: 1, ammoPickup: 12, headshot: 2,
  },
};

// Schadensfaktor nach Entfernung (1 = voller Schaden)
export function falloffFactor(W, distance) {
  if (!W.falloff) return 1;
  const [from, to, min] = W.falloff;
  if (distance <= from) return 1;
  if (distance >= to) return min;
  return 1 - (1 - min) * ((distance - from) / (to - from));
}

export function damageAtDistance(W, distance) {
  return W.damage * falloffFactor(W, distance);
}

// Streuung nach einem Schuss erhöhen bzw. über die Zeit abbauen
export function addBloom(W, bloom) {
  return W.bloom ? Math.min(W.bloomMax, bloom + W.bloom) : 0;
}

export function decayBloom(W, bloom, dt) {
  return bloom > 0 ? bloom * Math.exp(-(W.bloomDecay || 3) * dt) : 0;
}

// Feste Reihenfolge für kompakte Übertragung (Index statt String)
export const WEAPON_IDS = ['blade', 'pistol', 'smg', 'shotgun', 'rifle', 'sniper'];
export const GUN_IDS = WEAPON_IDS.filter((id) => WEAPONS[id].type === 'gun');

export const RARITY_NAMES = ['Basis', 'Gewöhnlich', 'Selten', 'Episch', 'Legendär'];
export const RARITY_COLORS = ['#cfd8dc', '#8fd36b', '#4fc3f7', '#c77dff', '#ffb703'];

export function weaponIndex(id) {
  const i = WEAPON_IDS.indexOf(id);
  return i < 0 ? 0 : i;
}

export function weaponById(id) {
  return WEAPONS[id] || WEAPONS.blade;
}

// Streuungsfaktor nach Haltung: geduckt ruhiger, im Slide, Sprint oder in der Luft ungenauer
export function spreadFactor(s) {
  if (s.sliding) return 1.3;
  if (s.sprinting) return 1.8;
  if (!s.onGround) return 1.5;
  if (s.crouching) return 0.75;
  return 1;
}
