// Waffendefinitionen. Der Server berechnet Treffer ausschließlich anhand dieser Werte.

// Balance (siehe design/balance): jede Waffe hat eine Entfernung, in der sie am stärksten ist.
//   dmg:     Körperschaden je Seltenheit [Standard, Selten, Episch, Legendär] – eigenes Schadensmodell pro Stufe
//   falloff: [ab Meter, bis Meter, Restfaktor] – Schaden fällt dazwischen linear auf den Restfaktor
//   bloom:   Streuungszuwachs je Schuss, bloomDecay: Abbau pro Sekunde (exponentiell), bloomMax: Obergrenze
//   pierce:  Anteil des Schadens, der am Schild vorbei direkt auf die Lebenspunkte geht
//   minR:    niedrigste Seltenheit, in der die Waffe vorkommt; tier: Grundstärke (für Bots und Beuteverteilung)
//   aim:     Zielen (Rechtsklick, Ich-Perspektive): zoom = Vergrößerung (bezogen auf das eingestellte Sichtfeld), spread = Faktor auf die Streuung
//            beim Zielen, sight = Visier im Client
//            (iron = Kimme und Korn, red = Rotpunkt, holo = Leuchtkreis, scope = Zielfernrohr,
//            rocket = Leuchtpunkt mit Entfernungsmarken, ohne Visier am Rohr)
//   rocket:  Geschosswaffe statt Sofort-Treffer: fliegt mit eigenem Tempo und explodiert (Werte in shared/rocket.js)
//   mag:     Schuss im Magazin; reload: Nachladezeit (s) mit Restpatrone im Lauf, reloadEmpty: bei leerem Magazin
//            (Verschluss muss zusätzlich vor). Schrotflinte (reloadStyle 'shell'): Patronen einzeln, reloadStart =
//            Ansetzen, reload = je Patrone, reloadEmpty = Pumpen danach. reloadStyle: mag (Standard), shell,
//            cylinder (Trommel mit Schnelllader), rocket (neue Rakete vorn ins Rohr)
//   ammoBox: Munition aus einer Munitionskiste (Standard: halbe ammoPickup), maxAmmo: feste Obergrenze im Inventar
//            je Rucksackstufe (sonst Magazin + ammoPickup × BACKPACK_AMMO[Stufe], siehe maxAmmo)
import { ATTACHMENTS, attachList, cleanAttach, suppressed } from './attachments.js';
import { BACKPACK_AMMO, clampTier } from './gear.js';

export const BASE_WEAPONS = {
  blade: {
    id: 'blade', name: 'Energy Blade', type: 'melee', tier: 0, minR: 0, maxR: 0,
    dmg: [34, 34, 34, 34], cooldown: 0.5, range: 2.9, arc: 1.2, headshot: 1, pierce: 0.5,
  },
  pistol: {
    id: 'pistol', name: 'Cherry Pistol', type: 'gun', tier: 1, minR: 0, maxR: 2,
    dmg: [19, 21, 23, 25], cooldown: 0.28, spread: 0.008, range: 100, pellets: 1, ammoPickup: 42, headshot: 1.75,
    falloff: [40, 100, 0.75],
    mag: 12, reload: 1.3, reloadEmpty: 1.6,
    aim: { zoom: 1.35, spread: 0.6, sight: 'iron' },
  },
  revolver: {
    id: 'revolver', name: 'Thunder Revolver', type: 'gun', tier: 2, minR: 0, maxR: 3,
    dmg: [38, 42, 46, 51], cooldown: 0.62, spread: 0.004, range: 110, pellets: 1, ammoPickup: 24, headshot: 2,
    falloff: [35, 110, 0.7],
    mag: 6, reload: 2.1, reloadEmpty: 2.1, reloadStyle: 'cylinder',
    aim: { zoom: 1.5, spread: 0.5, sight: 'iron' },
  },
  smg: {
    id: 'smg', name: 'Whirlwind SMG', type: 'gun', tier: 2, minR: 0, maxR: 3,
    dmg: [10, 11, 12, 13], cooldown: 0.085, spread: 0.032, range: 55, pellets: 1, ammoPickup: 90, headshot: 1.5,
    falloff: [12, 45, 0.5], bloom: 0.003, bloomDecay: 4, bloomMax: 0.015,
    mag: 30, reload: 1.7, reloadEmpty: 2.1,
    aim: { zoom: 1.5, spread: 0.65, sight: 'red' },
  },
  shotgun: {
    id: 'shotgun', name: 'Typhoon Shotgun', type: 'gun', tier: 2, minR: 0, maxR: 3,
    dmg: [13, 14, 15, 16], cooldown: 0.9, spread: 0.075, range: 28, pellets: 8, ammoPickup: 20, headshot: 1.25,
    falloff: [6, 24, 0.35],
    mag: 6, reload: 0.5, reloadStart: 0.45, reloadEmpty: 0.45, reloadStyle: 'shell',
    aim: { zoom: 1.3, spread: 0.75, sight: 'iron' },
  },
  autoshotgun: {
    id: 'autoshotgun', name: 'Storm Auto Shotgun', type: 'gun', tier: 2, minR: 1, maxR: 3,
    dmg: [8, 9, 10, 11], cooldown: 0.42, spread: 0.06, range: 22, pellets: 6, ammoPickup: 30, headshot: 1.25,
    falloff: [5, 20, 0.35],
    mag: 8, reload: 2.3, reloadEmpty: 2.7,
    aim: { zoom: 1.4, spread: 0.75, sight: 'red' },
  },
  rifle: {
    id: 'rifle', name: 'Sky Rifle', type: 'gun', tier: 3, minR: 0, maxR: 3,
    dmg: [16, 17, 18, 20], cooldown: 0.16, spread: 0.01, range: 130, pellets: 1, ammoPickup: 75, headshot: 1.5,
    falloff: [60, 130, 0.7], bloom: 0.005, bloomDecay: 3.5, bloomMax: 0.022,
    mag: 30, reload: 2.1, reloadEmpty: 2.5,
    aim: { zoom: 1.8, spread: 0.5, sight: 'holo' },
  },
  lmg: {
    id: 'lmg', name: 'Thunderstorm LMG', type: 'gun', tier: 3, minR: 1, maxR: 3,
    dmg: [12, 13, 14, 15], cooldown: 0.12, spread: 0.026, range: 80, pellets: 1, ammoPickup: 120, headshot: 1.4,
    falloff: [25, 80, 0.55], bloom: 0.004, bloomDecay: 2, bloomMax: 0.03,
    mag: 45, reload: 2.8, reloadEmpty: 3.2,
    aim: { zoom: 1.7, spread: 0.6, sight: 'holo' },
  },
  dmr: {
    id: 'dmr', name: 'Falcon Eye DMR', type: 'gun', tier: 3, minR: 1, maxR: 3,
    dmg: [33, 36, 40, 44], cooldown: 0.42, spread: 0.003, range: 150, pellets: 1, ammoPickup: 30, headshot: 1.8,
    falloff: [60, 150, 0.6],
    mag: 10, reload: 2.4, reloadEmpty: 2.8,
    aim: { zoom: 3.5, spread: 0.35, sight: 'scope' },
  },
  sniper: {
    id: 'sniper', name: 'Moonlight Sniper Rifle', type: 'gun', tier: 4, minR: 1, maxR: 3,
    dmg: [72, 80, 88, 95], cooldown: 1.4, spread: 0.02, range: 260, pellets: 1, ammoPickup: 12, headshot: 2,
    mag: 5, reload: 2.7, reloadEmpty: 3.2,
    aim: { zoom: 6, spread: 0, sight: 'scope' }, // aus der Hüfte ungenau, im Zielfernrohr exakt
    bolt: true, // Repetierer: nach jedem Schuss Verschluss durchladen (nur Darstellung, Takt = cooldown)
  },
  // Nur legendär. dmg = Explosionsschaden im Kern (fällt zum Rand hin ab, siehe shared/rocket.js).
  // Annahmen ohne Playtest: 3 Raketen beim Fund, höchstens 6, keine Raketen aus Munitionskisten.
  rocket: {
    id: 'rocket', name: 'Phoenix Launcher', type: 'gun', tier: 5, minR: 3, maxR: 3,
    dmg: [120, 120, 120, 120], cooldown: 1.6, spread: 0.006, range: 160, pellets: 1, ammoPickup: 3, headshot: 1,
    ammoBox: 0, maxAmmo: [3, 4, 5, 6], rocket: true, // maxAmmo je Rucksackstufe (0–3)
    mag: 1, reload: 3.0, reloadEmpty: 3.0, reloadStyle: 'rocket',
    aim: { zoom: 1.6, spread: 0.3, sight: 'rocket' },
  },
};

// Seltenheit: Standard (grau), Selten (blau), Episch (lila), Legendär (gold)
export const RARITY_NAMES = ['Common', 'Rare', 'Epic', 'Legendary'];
export const RARITY_COLORS = ['#9aa0a6', '#3d8bff', '#a64dff', '#ffb300'];
export const RARITY_COUNT = RARITY_NAMES.length;

// Zusätzlich zum eigenen Schaden je Stufe: präziser, schneller, längerer Schadensabfall, stärkere Kopftreffer
export const RARITY_MOD = {
  spread: [1, 0.92, 0.84, 0.75],
  cooldown: [1, 0.97, 0.94, 0.9],
  range: [1, 1.04, 1.08, 1.12], // nur Höchstreichweite; der Schadensabfall beginnt überall gleich
  floor: [0, 0.04, 0.08, 0.12],
  headshot: [0, 0, 0.1, 0.2],
  bloom: [1, 0.93, 0.86, 0.78],
  reload: [1, 0.95, 0.9, 0.85], // Nachladezeit
};

// Magazin einer Waffe im Inventar: slot.ammo = alle Schuss (Magazin + Reserve), slot.mag = davon im Magazin.
// Fehlt mag (ältere Felder), gilt die Waffe als voll geladen.
export function magOf(slot) {
  if (!slot) return 0;
  const B = BASE_WEAPONS[slot.w];
  if (!B || B.type !== 'gun') return 0;
  const size = magSize(slot.w, slot.att);
  if (!Number.isInteger(slot.mag)) slot.mag = Math.min(size, slot.ammo);
  return slot.mag = Math.max(0, Math.min(slot.mag, slot.ammo, size));
}

// Schuss je Magazin, mit erweitertem Magazin (att = Aufsätze der Waffe) entsprechend mehr
export function magSize(id, att = 0) {
  const B = BASE_WEAPONS[id];
  if (!B || B.type !== 'gun') return 0;
  return (att & 8 && ATTACHMENTS.extmag.mags[id]) || B.mag;
}

// Kann nachgeladen werden? (Magazin nicht voll und Reserve vorhanden)
export function canReload(id, mag, ammo, att = 0) {
  const W = BASE_WEAPONS[id];
  return !!W && W.type === 'gun' && mag < magSize(id, att) && ammo > mag;
}

// Patronen, die ein Nachladen einlegt (Schrotflinte: so viele wie fehlen bzw. vorhanden sind)
export function reloadCount(id, mag, ammo, att = 0) {
  return Math.max(0, Math.min(magSize(id, att), ammo) - mag);
}

// Dauer eines Nachladevorgangs (s): Magazinwaffen am Stück, Schrotflinte je Patrone (n = Anzahl Patronen)
export function reloadTime(W, empty, n = W.mag) {
  const k = RARITY_MOD.reload[W.rarity ?? 0];
  if (W.reloadStyle === 'shell') return +((W.reloadStart + n * W.reload + (empty ? W.reloadEmpty : 0)) * k).toFixed(3);
  return +((empty ? W.reloadEmpty : W.reload) * k).toFixed(3);
}

// Munition, die eine Waffe aus einer Munitionskiste bekommt, und Obergrenze im Inventar
export function ammoFromBox(id) {
  const B = BASE_WEAPONS[id];
  if (!B || B.type !== 'gun') return 0;
  return B.ammoBox ?? Math.ceil(B.ammoPickup * 0.5);
}

// Höchstens tragbare Munition einer Waffe (Magazin + Reserve) mit Rucksackstufe bp und Aufsätzen att
export function maxAmmo(id, bp = 0, att = 0) {
  const B = BASE_WEAPONS[id];
  if (!B || B.type !== 'gun') return 0;
  const t = clampTier(bp);
  if (B.maxAmmo) return B.maxAmmo[t];
  return magSize(id, att) + Math.ceil(B.ammoPickup * BACKPACK_AMMO[t]);
}

export function capAmmo(id, ammo, bp = 0, att = 0) {
  const B = BASE_WEAPONS[id];
  if (!B || B.type !== 'gun') return ammo;
  return Math.min(maxAmmo(id, bp, att), ammo);
}

export function clampRarity(id, r) {
  const B = BASE_WEAPONS[id] || BASE_WEAPONS.blade;
  const n = Number.isInteger(r) ? r : 0;
  return Math.max(B.minR, Math.min(B.maxR, n));
}

const cache = new Map();
// Fertige Kampfwerte einer Waffe in einer Seltenheit, mit Aufsätzen att (Bitfeld aus shared/attachments.js;
// zwischengespeichert, nicht verändern). Aufsätze, die nicht passen, werden ignoriert.
export function weaponStats(id, rarity = 0, att = 0) {
  const base = BASE_WEAPONS[id] || BASE_WEAPONS.blade;
  const r = clampRarity(base.id, rarity);
  const a = att ? cleanAttach(base.id, att) : 0;
  const key = base.id + r + (a ? `:${a}` : '');
  let W = cache.get(key);
  if (W) return W;
  W = {
    ...base,
    rarity: r,
    att: a,
    damage: base.dmg[r],
    cooldown: +(base.cooldown * (base.type === 'gun' ? RARITY_MOD.cooldown[r] : 1)).toFixed(4),
    range: base.type === 'gun' ? Math.round(base.range * RARITY_MOD.range[r]) : base.range,
    headshot: base.rocket ? 1 : +(base.headshot + RARITY_MOD.headshot[r]).toFixed(2),
  };
  if (base.type === 'gun') {
    W.spread = base.spread * RARITY_MOD.spread[r];
    if (base.falloff) {
      const [a, b, m] = base.falloff;
      W.falloff = [a, b, Math.min(1, +(m + RARITY_MOD.floor[r]).toFixed(2))];
    }
    if (base.bloom) {
      W.bloom = base.bloom * RARITY_MOD.bloom[r];
      W.bloomMax = base.bloomMax * RARITY_MOD.bloom[r];
    }
    // Aufsätze: Visier ersetzt Visier und Zoom und beruhigt das Zielen; Magazin; Schalldämpfer
    for (const aid of attachList(a)) {
      const A = ATTACHMENTS[aid];
      if (A.slot === 'sight') W.aim = { zoom: A.zoom, spread: +(base.aim.spread * A.aimSpread).toFixed(3), sight: A.sight, attach: aid };
    }
    W.mag = magSize(base.id, a);
    W.suppressed = suppressed(a);
  }
  Object.freeze(W);
  cache.set(key, W);
  return W;
}

// Bequemer Zugriff auf die Grundwerte (Seltenheit Selten bzw. die niedrigste vorhandene)
export const WEAPONS = Object.fromEntries(Object.keys(BASE_WEAPONS).map((id) => [id, weaponStats(id, 1)]));

// Anzeigename mit Seltenheit, z. B. „Episch · Himmelsgewehr“
export function weaponLabel(id, rarity) {
  const W = weaponStats(id, rarity);
  return W.type === 'melee' ? W.name : `${W.name} (${RARITY_NAMES[W.rarity]})`;
}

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
// Neue Waffen nur hinten anhängen: der Index wird übertragen.
// Höchstens 16 Einträge: Figuren übertragen Waffenindex | Seltenheit << 4.
export const WEAPON_IDS = ['blade', 'pistol', 'smg', 'shotgun', 'rifle', 'sniper', 'revolver', 'autoshotgun', 'lmg', 'dmr', 'rocket'];
export const GUN_IDS = WEAPON_IDS.filter((id) => BASE_WEAPONS[id].type === 'gun');

export function weaponIndex(id) {
  const i = WEAPON_IDS.indexOf(id);
  return i < 0 ? 0 : i;
}

export function weaponById(id, rarity = 0) {
  return weaponStats(id, rarity);
}

// Streuungsfaktor beim Zielen: nur am Boden oder im Sprung, nicht im Sprint, Slide oder Gleitflug
export function aimSpreadFactor(W, s) {
  if (!W.aim || !s.aiming || s.sprinting || s.sliding || s.gliding) return 1;
  return W.aim.spread;
}

// Streuungsfaktor nach Haltung: geduckt ruhiger, im Slide, Sprint oder in der Luft ungenauer
export function spreadFactor(s) {
  if (s.sliding) return 1.3;
  if (s.sprinting) return 1.8;
  if (!s.onGround) return 1.5;
  if (s.crouching) return 0.75;
  return 1;
}
