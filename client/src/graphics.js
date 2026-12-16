// Grafik-Einstellungen: Voreinstellungen (Niedrig bis Ultra) und einzelne Werte.
// Gespeichert als JSON unter `kumo.graphics`. Ändert man einen Wert, den eine Voreinstellung
// festlegt, gilt die Einstellung als „Eigene“.

export const STORAGE_KEY = 'kumo.graphics';
const OLD_QUALITY_KEY = 'kumo.quality';

// Stufen der Auswahlfelder: Wert für die Technik und Beschriftung im Menü
export const LEVELS = {
  shadows: [
    { value: 0, label: 'Aus' },
    { value: 512, label: 'Niedrig' },
    { value: 1024, label: 'Mittel' },
    { value: 2048, label: 'Hoch' },
    { value: 4096, label: 'Ultra' },
  ],
  grass: [
    { value: 0, label: 'Aus' },
    { value: 20000, label: 'Wenig' },
    { value: 45000, label: 'Mittel' },
    { value: 110000, label: 'Viel' },
  ],
  // Abstand der Geländepunkte in Metern (kleiner = feiner)
  terrain: [
    { value: 3.5, label: 'Niedrig' },
    { value: 2.5, label: 'Mittel' },
    { value: 1.75, label: 'Hoch' },
  ],
  // Ab welcher Entfernung Figuren vereinfacht werden [Stufe 1, Stufe 2]
  figures: [
    { value: 'low', label: 'Niedrig', lod: [12, 38] },
    { value: 'medium', label: 'Mittel', lod: [18, 50] },
    { value: 'high', label: 'Hoch', lod: [24, 65] },
  ],
  amount: [
    { value: 0.4, label: 'Wenig' },
    { value: 0.7, label: 'Mittel' },
    { value: 1, label: 'Viel' },
  ],
  // Umgebungstexturen: gemalter Papier-Look oder fotorealistisch (Kantenlänge der Texturen in Pixeln)
  textures: [
    { value: 0, label: 'Gemalt' },
    { value: 1024, label: 'Realistisch 1K' },
    { value: 2048, label: 'Realistisch 2K' },
    { value: 4096, label: 'Realistisch 4K' },
  ],
  antialias: [
    { value: 'off', label: 'Aus' },
    { value: 'smaa', label: 'SMAA' },
  ],
  fpsLimit: [
    { value: 30, label: '30' },
    { value: 60, label: '60' },
    { value: 120, label: '120' },
    { value: 144, label: '144' },
    { value: 0, label: 'Unbegrenzt' },
  ],
};

// Werte, die eine Voreinstellung festlegt
export const PRESET_KEYS = ['resolution', 'antialias', 'shadows', 'contactShadows', 'reflections', 'bloom', 'viewRange', 'grass', 'terrain', 'textures', 'figures', 'particles', 'ambience'];

export const PRESETS = {
  low: { label: 'Niedrig', resolution: 70, antialias: 'off', shadows: 0, contactShadows: false, reflections: false, bloom: false, viewRange: 50, grass: 0, terrain: 3.5, textures: 0, figures: 'low', particles: 0.4, ambience: 0.4 },
  medium: { label: 'Mittel', resolution: 85, antialias: 'off', shadows: 1024, contactShadows: false, reflections: false, bloom: true, viewRange: 80, grass: 45000, terrain: 2.5, textures: 0, figures: 'medium', particles: 0.7, ambience: 0.7 },
  high: { label: 'Hoch', resolution: 100, antialias: 'smaa', shadows: 2048, contactShadows: true, reflections: true, bloom: true, viewRange: 100, grass: 110000, terrain: 1.75, textures: 0, figures: 'high', particles: 1, ambience: 1 },
  ultra: { label: 'Ultra', resolution: 100, antialias: 'smaa', shadows: 4096, contactShadows: true, reflections: true, bloom: true, viewRange: 100, grass: 110000, terrain: 1.75, textures: 4096, figures: 'high', particles: 1, ambience: 1 },
};
export const PRESET_ORDER = ['low', 'medium', 'high', 'ultra'];

// Persönliche Vorlieben, die keine Voreinstellung ändert
export const PERSONAL_DEFAULTS = { fov: 70, fpsLimit: 0, showFps: false, showNet: false, shake: 100, speedlines: true };

// Welche Werte die Welt neu aufbauen (Gras, Gelände, Spiegelung, belebte Details, Rauch)
export const WORLD_KEYS = ['grass', 'terrain', 'textures', 'reflections', 'particles', 'ambience'];

const RANGES = { resolution: [50, 100], viewRange: [40, 100], fov: [60, 100], shake: [0, 100] };
const BOOLS = ['contactShadows', 'reflections', 'bloom', 'showFps', 'showNet', 'speedlines'];
const CHOICES = { antialias: 'antialias', shadows: 'shadows', grass: 'grass', terrain: 'terrain', textures: 'textures', figures: 'figures', particles: 'amount', ambience: 'amount', fpsLimit: 'fpsLimit' };

export function defaultSettings(preset = 'high') {
  const p = PRESETS[preset] || PRESETS.high;
  const out = { preset: PRESETS[preset] ? preset : 'high', ...PERSONAL_DEFAULTS };
  for (const k of PRESET_KEYS) out[k] = p[k];
  return out;
}

// Unbekannte oder kaputte Werte durch die Werte der Voreinstellung ersetzen
export function sanitize(raw) {
  const base = defaultSettings(PRESETS[raw?.preset] ? raw.preset : 'high');
  const out = { ...base };
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, [min, max]] of Object.entries(RANGES)) {
    const v = Number(raw[k]);
    if (raw[k] !== undefined && raw[k] !== null && raw[k] !== '' && Number.isFinite(v)) out[k] = Math.round(Math.min(max, Math.max(min, v)));
  }
  for (const k of BOOLS) if (typeof raw[k] === 'boolean') out[k] = raw[k];
  for (const [k, list] of Object.entries(CHOICES)) if (LEVELS[list].some((l) => l.value === raw[k])) out[k] = raw[k];
  out.preset = matchPreset(out);
  return out;
}

// Name der Voreinstellung, die genau zu den Werten passt, sonst 'custom'
export function matchPreset(s) {
  for (const name of PRESET_ORDER) if (PRESET_KEYS.every((k) => PRESETS[name][k] === s[k])) return name;
  return 'custom';
}

export function applyPreset(s, preset) {
  if (!PRESETS[preset]) return s;
  const out = { ...s, preset };
  for (const k of PRESET_KEYS) out[k] = PRESETS[preset][k];
  return out;
}

export function loadSettings(storage = globalThis.localStorage) {
  let raw = null;
  try {
    raw = JSON.parse(storage?.getItem(STORAGE_KEY) || 'null');
  } catch { raw = null; }
  if (raw) return sanitize(raw);
  // Ältere Versionen speicherten nur die Stufe (high/medium/low)
  const old = storage?.getItem(OLD_QUALITY_KEY);
  return defaultSettings(PRESETS[old] ? old : 'high');
}

export function saveSettings(s, storage = globalThis.localStorage) {
  storage?.setItem(STORAGE_KEY, JSON.stringify(s));
  storage?.removeItem?.(OLD_QUALITY_KEY);
}

// FPS-Limit: Soll dieses Bild gezeichnet werden? Gibt den neuen Zeitpunkt des letzten Bilds zurück
// oder -1 (auslassen). Die Zielzeit läuft in festen Schritten, damit z. B. 60 von 144 Hz im Mittel genau 60 bleiben.
export function frameGate(now, lastDraw, limit) {
  if (!(limit > 0)) return now;
  const interval = 1000 / limit;
  const elapsed = now - lastDraw;
  if (elapsed < interval - 1) return -1;
  // Zielzeit um genau einen Abstand weiterschieben; liegt sie weit zurück (Tab im Hintergrund), neu beginnen
  const next = lastDraw + interval;
  return elapsed > 250 || now - next > interval ? now : next;
}

// Technische Werte für Render-Pipeline und Weltaufbau
export function renderQuality(s) {
  const figures = LEVELS.figures.find((l) => l.value === s.figures) || LEVELS.figures[2];
  const view = s.viewRange / 100;
  const loot = 0.4 + 0.6 * view;
  return {
    resolution: s.resolution / 100,
    antialias: s.antialias,
    shadows: s.shadows,
    contactShadows: s.contactShadows,
    reflections: s.reflections,
    bloom: s.bloom,
    grass: s.grass,
    terrainStep: s.terrain,
    textures: s.textures,
    lod: figures.lod,
    viewRange: view,
    lootRange: [Math.round(145 * loot), Math.round(55 * loot)],
    ambience: s.ambience,
    particles: s.particles,
  };
}
