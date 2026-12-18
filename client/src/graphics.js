// Grafik-Einstellungen: Voreinstellungen (Niedrig bis Ultra) und einzelne Werte.
// Gespeichert als JSON unter `kumo.graphics`. Ändert man einen Wert, den eine Voreinstellung
// festlegt, gilt die Einstellung als „Eigene“.

export const STORAGE_KEY = 'kumo.graphics';
const OLD_QUALITY_KEY = 'kumo.quality';

// Stufen der Auswahlfelder: Wert für die Technik und Beschriftung im Menü
export const LEVELS = {
  shadows: [
    { value: 0, label: 'Off' },
    { value: 512, label: 'Low' },
    { value: 1024, label: 'Medium' },
    { value: 2048, label: 'High' },
    { value: 4096, label: 'Ultra' },
  ],
  grass: [
    { value: 0, label: 'Off' },
    { value: 20000, label: 'Few' },
    { value: 45000, label: 'Medium' },
    { value: 110000, label: 'Many' },
  ],
  // Abstand der Geländepunkte in Metern (kleiner = feiner)
  terrain: [
    { value: 3.5, label: 'Low' },
    { value: 2.5, label: 'Medium' },
    { value: 1.75, label: 'High' },
  ],
  // Ab welcher Entfernung Figuren vereinfacht werden [Stufe 1, Stufe 2]
  figures: [
    { value: 'low', label: 'Low', lod: [12, 38] },
    { value: 'medium', label: 'Medium', lod: [18, 50] },
    { value: 'high', label: 'High', lod: [24, 65] },
  ],
  amount: [
    { value: 0.4, label: 'Few' },
    { value: 0.7, label: 'Medium' },
    { value: 1, label: 'Many' },
  ],
  // Umgebungstexturen: gemalter Papier-Look oder fotorealistisch (Kantenlänge der Texturen in Pixeln)
  textures: [
    { value: 0, label: 'Painted' },
    { value: 1024, label: 'Realistic 1K' },
    { value: 2048, label: 'Realistic 2K' },
    { value: 4096, label: 'Realistic 4K' },
  ],
  antialias: [
    { value: 'off', label: 'Off' },
    { value: 'smaa', label: 'SMAA' },
  ],
  // Höchste Pixeldichte auf hochauflösenden Bildschirmen (Windows-Skalierung 125–200 %, Retina):
  // 2× heißt bei 200 % Skalierung volle Bildschirmauflösung, kostet aber viermal so viele Pixel wie 1×
  pixelRatio: [
    { value: 1, label: '1×' },
    { value: 1.25, label: '1.25×' },
    { value: 1.5, label: '1.5×' },
    { value: 2, label: '2× (full sharpness)' },
  ],
  fpsLimit: [
    { value: 30, label: '30' },
    { value: 60, label: '60' },
    { value: 120, label: '120' },
    { value: 144, label: '144' },
    { value: 0, label: 'Unlimited' },
  ],
};

// Werte, die eine Voreinstellung festlegt
export const PRESET_KEYS = ['resolution', 'pixelRatio', 'antialias', 'shadows', 'contactShadows', 'reflections', 'bloom', 'viewRange', 'grass', 'terrain', 'textures', 'figures', 'particles', 'ambience'];

export const PRESETS = {
  low: { label: 'Low', resolution: 70, pixelRatio: 1, antialias: 'off', shadows: 0, contactShadows: false, reflections: false, bloom: false, viewRange: 50, grass: 0, terrain: 3.5, textures: 0, figures: 'low', particles: 0.4, ambience: 0.4 },
  medium: { label: 'Medium', resolution: 85, pixelRatio: 1.25, antialias: 'off', shadows: 1024, contactShadows: false, reflections: false, bloom: true, viewRange: 80, grass: 45000, terrain: 2.5, textures: 0, figures: 'medium', particles: 0.7, ambience: 0.7 },
  high: { label: 'High', resolution: 100, pixelRatio: 1.5, antialias: 'smaa', shadows: 2048, contactShadows: true, reflections: true, bloom: true, viewRange: 100, grass: 110000, terrain: 1.75, textures: 0, figures: 'high', particles: 1, ambience: 1 },
  ultra: { label: 'Ultra', resolution: 100, pixelRatio: 2, antialias: 'smaa', shadows: 4096, contactShadows: true, reflections: true, bloom: true, viewRange: 100, grass: 110000, terrain: 1.75, textures: 4096, figures: 'high', particles: 1, ambience: 1 },
};
export const PRESET_ORDER = ['low', 'medium', 'high', 'ultra'];

// Persönliche Vorlieben, die keine Voreinstellung ändert
export const PERSONAL_DEFAULTS = { fov: 70, fpsLimit: 0, dynamicRes: true, showFps: false, showNet: false, shake: 100, speedlines: true };

// Welche Werte die Welt neu aufbauen (Gras, Gelände, Spiegelung, belebte Details, Rauch)
export const WORLD_KEYS = ['grass', 'terrain', 'textures', 'reflections', 'particles', 'ambience'];

const RANGES = { resolution: [50, 100], viewRange: [40, 100], fov: [60, 100], shake: [0, 100] };
const BOOLS = ['dynamicRes', 'contactShadows', 'reflections', 'bloom', 'showFps', 'showNet', 'speedlines'];
const CHOICES = { pixelRatio: 'pixelRatio', antialias: 'antialias', shadows: 'shadows', grass: 'grass', terrain: 'terrain', textures: 'textures', figures: 'figures', particles: 'amount', ambience: 'amount', fpsLimit: 'fpsLimit' };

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

// Gibt es schon gespeicherte Einstellungen (sonst: erster Start)?
export function hasStoredSettings(storage = globalThis.localStorage) {
  return !!(storage?.getItem(STORAGE_KEY) || storage?.getItem(OLD_QUALITY_KEY));
}

/**
 * Rechnet der Browser WebGL ohne Grafikkarte (Software)? Dann ist das Spiel auf jeder Stufe langsam.
 * Typisch unter Linux: Firefox/Chrome ohne Hardwarebeschleunigung („llvmpipe“, „SwiftShader“).
 */
export function isSoftwareRenderer(gpu = '') {
  return /swiftshader|llvmpipe|lavapipe|softpipe|basic render|software|microsoft basic/i.test(String(gpu));
}

/**
 * Voreinstellung für den ersten Start aus der Grafikkarte (WebGL-Renderer-Name) und den CPU-Kernen.
 * Software-Grafik → Niedrig, eingebaute Grafik (Intel, AMD-APU, Handy-Chips) oder ≤ 4 Kerne → Mittel, sonst Hoch.
 */
export function detectPreset(gpu = '', cores = 8) {
  const g = String(gpu).toLowerCase();
  if (isSoftwareRenderer(g)) return 'low';
  const integrated = /intel|\buhd\b|iris|hd graphics|radeon\(tm\) graphics|radeon graphics|vega \d|\bmali|adreno|powervr|apple gpu/.test(g);
  if (integrated || (cores > 0 && cores <= 4)) return 'medium';
  return 'high';
}

/**
 * Dynamische Auflösung: hält die Bildrate, indem das 3D-Bild bei Bedarf in Stufen bis 70 % weicher
 * gerechnet wird (Menüs und Anzeigen bleiben scharf). Hat das Gerät wieder Luft, geht es langsam zurück.
 * update(ms) bekommt den Abstand zum letzten Bild und gibt die neue Skala zurück, wenn sie sich ändert, sonst null.
 */
export class DynamicResolution {
  constructor({ min = 0.7, step = 0.1 } = {}) {
    this.min = min;
    this.step = step;
    this.reset();
  }

  reset() {
    this.scale = 1;
    this.avg = 0;
    this.slowT = 0; // wie lange schon zu langsam (s)
    this.fastT = 0; // wie lange schon im Ziel (s)
    this.raiseWait = 4; // so lange im Ziel bleiben, bevor die Auflösung wieder steigt (s)
    this.sinceRaise = Infinity;
  }

  // target: gewünschte Bildrate (60, oder das FPS-Limit, wenn es darunter liegt)
  update(ms, target = 60) {
    if (!(ms > 0) || ms > 250) return null; // Tab im Hintergrund, Ladepause
    const goal = 1000 / target;
    this.avg = this.avg ? this.avg + (ms - this.avg) * 0.05 : ms;
    const dt = ms / 1000;
    this.sinceRaise += dt;
    if (this.avg > goal * 1.15) {
      this.slowT += dt;
      this.fastT = 0;
    } else {
      this.slowT = 0;
      if (this.avg < goal * 1.05) this.fastT += dt;
    }
    if (this.slowT > 1 && this.scale > this.min + 1e-6) {
      // Kurz nach dem Hochschalten wieder zu langsam: nächstes Hochschalten erst später versuchen
      if (this.sinceRaise < 3) this.raiseWait = Math.min(30, this.raiseWait * 2);
      return this.set(this.scale - this.step);
    }
    if (this.fastT > this.raiseWait && this.scale < 1 - 1e-6) {
      this.sinceRaise = 0;
      return this.set(this.scale + this.step / 2);
    }
    return null;
  }

  set(v) {
    this.scale = Math.round(Math.min(1, Math.max(this.min, v)) * 100) / 100;
    this.slowT = 0;
    this.fastT = 0;
    this.avg = 0;
    return this.scale;
  }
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
    pixelRatio: s.pixelRatio,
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
