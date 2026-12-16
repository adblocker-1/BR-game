import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSettings, saveSettings, sanitize, matchPreset, applyPreset, defaultSettings, renderQuality, frameGate, PRESETS, PRESET_ORDER, LEVELS, STORAGE_KEY } from '../client/src/graphics.js';

function memoryStorage(init = {}) {
  const data = new Map(Object.entries(init));
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
    data,
  };
}

test('Grafik: ohne gespeicherte Werte gilt „Hoch“ mit 70° Sichtfeld und ohne FPS-Limit', () => {
  const s = loadSettings(memoryStorage());
  assert.equal(s.preset, 'high');
  assert.equal(s.fov, 70);
  assert.equal(s.fpsLimit, 0);
  assert.equal(s.showFps, false);
  assert.equal(s.shake, 100);
  assert.equal(s.speedlines, true);
});

test('Grafik: alte Stufe (kumo.quality) wird übernommen und beim Speichern entfernt', () => {
  for (const old of ['low', 'medium', 'high']) {
    const store = memoryStorage({ 'kumo.quality': old });
    const s = loadSettings(store);
    assert.equal(s.preset, old);
    saveSettings(s, store);
    assert.equal(store.getItem('kumo.quality'), null);
    assert.deepEqual(loadSettings(store), s);
  }
  assert.equal(loadSettings(memoryStorage({ 'kumo.quality': 'kaputt' })).preset, 'high');
});

test('Grafik: jede Voreinstellung wird wiedererkannt, eine Änderung ergibt „Eigene“', () => {
  for (const name of PRESET_ORDER) assert.equal(matchPreset(applyPreset(defaultSettings(), name)), name);
  const s = { ...applyPreset(defaultSettings(), 'medium'), shadows: 4096 };
  assert.equal(matchPreset(s), 'custom');
  // Persönliche Werte (Sichtfeld, FPS, Wackeln) ändern die Voreinstellung nicht
  assert.equal(matchPreset({ ...defaultSettings('low'), fov: 95, fpsLimit: 60, showFps: true, shake: 0, speedlines: false }), 'low');
  // Voreinstellung wählen lässt persönliche Werte stehen
  const mine = applyPreset({ ...defaultSettings(), fov: 90, fpsLimit: 144 }, 'low');
  assert.equal(mine.fov, 90);
  assert.equal(mine.fpsLimit, 144);
  assert.equal(mine.shadows, 0);
});

test('Grafik: kaputte oder fremde Werte werden ersetzt bzw. begrenzt', () => {
  const s = sanitize({ preset: 'high', resolution: 5, fov: 300, viewRange: 'abc', shadows: 999, grass: -1, bloom: 'ja', fpsLimit: 60, figures: 'medium', shake: 55 });
  assert.equal(s.resolution, 50);
  assert.equal(s.fov, 100);
  assert.equal(s.viewRange, PRESETS.high.viewRange);
  assert.equal(s.shadows, PRESETS.high.shadows);
  assert.equal(s.grass, PRESETS.high.grass);
  assert.equal(s.bloom, true);
  assert.equal(s.fpsLimit, 60);
  assert.equal(s.figures, 'medium');
  assert.equal(s.shake, 55);
  assert.equal(s.preset, 'custom');
  const store = memoryStorage({ [STORAGE_KEY]: '{kaputt' });
  assert.equal(loadSettings(store).preset, 'high');
});

test('Grafik: alle Voreinstellungen nutzen nur Werte aus den Auswahllisten', () => {
  const lists = { antialias: LEVELS.antialias, shadows: LEVELS.shadows, grass: LEVELS.grass, terrain: LEVELS.terrain, textures: LEVELS.textures, figures: LEVELS.figures, particles: LEVELS.amount, ambience: LEVELS.amount };
  for (const name of PRESET_ORDER) {
    for (const [k, list] of Object.entries(lists)) assert.ok(list.some((l) => l.value === PRESETS[name][k]), `${name}.${k}`);
  }
});

test('Grafik: technische Werte für Pipeline und Welt', () => {
  const high = renderQuality(defaultSettings('high'));
  assert.equal(high.resolution, 1);
  assert.equal(high.antialias, 'smaa');
  assert.equal(high.shadows, 2048);
  assert.deepEqual(high.lod, [24, 65]);
  assert.deepEqual(high.lootRange, [145, 55]);
  assert.equal(high.viewRange, 1);
  const low = renderQuality(defaultSettings('low'));
  assert.equal(low.bloom, false);
  assert.equal(low.contactShadows, false);
  assert.equal(low.antialias, 'off');
  assert.equal(low.shadows, 0);
  assert.equal(low.grass, 0);
  assert.ok(low.lootRange[0] < high.lootRange[0]);
  assert.equal(renderQuality(defaultSettings('ultra')).shadows, 4096);
});

test('Grafik: realistische Texturen nur auf Ultra (4K), sonst gemalt; einzeln wählbar', () => {
  for (const name of ['low', 'medium', 'high']) assert.equal(renderQuality(defaultSettings(name)).textures, 0, name);
  assert.equal(renderQuality(defaultSettings('ultra')).textures, 4096);
  // ältere gespeicherte Einstellungen ohne „textures“ bleiben bei ihrer Voreinstellung
  assert.equal(sanitize({ preset: 'high', resolution: 100 }).textures, 0);
  const own = sanitize({ ...defaultSettings('high'), textures: 2048 });
  assert.equal(own.textures, 2048);
  assert.equal(own.preset, 'custom');
  assert.equal(sanitize({ ...defaultSettings('high'), textures: 999 }).textures, 0);
});

test('FPS-Limit: gleichmäßig auf das Limit begrenzt, auch wenn der Bildschirm schneller ist', () => {
  for (const [hz, limit] of [[144, 60], [144, 30], [60, 30], [240, 144], [165, 120], [60, 144]]) {
    let last = 0;
    let drawn = 0;
    for (let i = 1; i <= hz * 10; i++) {
      const next = frameGate((i * 1000) / hz, last, limit);
      if (next >= 0) { last = next; drawn++; }
    }
    const fps = drawn / 10;
    assert.ok(fps <= Math.min(hz, limit) + 1 && fps >= Math.min(hz, limit) * 0.9, `${hz} Hz, Limit ${limit}: ${fps} FPS`);
  }
  assert.equal(frameGate(1234, 0, 0), 1234, 'ohne Limit wird jedes Bild gezeichnet');
});
