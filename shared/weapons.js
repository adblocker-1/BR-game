// Waffendefinitionen. Der Server berechnet Treffer ausschließlich anhand dieser Werte.

export const WEAPONS = {
  blade: {
    id: 'blade', name: 'Energieklinge', type: 'melee', rarity: 0,
    damage: 28, cooldown: 0.55, range: 2.9, arc: 1.2, headshot: 1,
  },
  pistol: {
    id: 'pistol', name: 'Kirschpistole', type: 'gun', rarity: 1,
    damage: 17, cooldown: 0.3, spread: 0.012, range: 90, pellets: 1, ammoPickup: 42, headshot: 1.5,
  },
  smg: {
    id: 'smg', name: 'Wirbel-MP', type: 'gun', rarity: 2,
    damage: 10, cooldown: 0.09, spread: 0.04, range: 55, pellets: 1, ammoPickup: 90, headshot: 1.5,
  },
  shotgun: {
    id: 'shotgun', name: 'Taifun-Schrotflinte', type: 'gun', rarity: 2,
    damage: 10, cooldown: 0.9, spread: 0.085, range: 28, pellets: 8, ammoPickup: 20, headshot: 1.25,
  },
  rifle: {
    id: 'rifle', name: 'Himmelsgewehr', type: 'gun', rarity: 3,
    damage: 20, cooldown: 0.15, spread: 0.016, range: 130, pellets: 1, ammoPickup: 75, headshot: 1.5,
  },
  sniper: {
    id: 'sniper', name: 'Mondlicht-Präzisionsgewehr', type: 'gun', rarity: 4,
    damage: 78, cooldown: 1.4, spread: 0, range: 260, pellets: 1, ammoPickup: 12, headshot: 2,
  },
};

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
