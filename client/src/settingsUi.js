// Einstellungsdialog: Reiter (Allgemein, Grafik, Ton, Tasten) und die Grafik-Optionen.
import { LEVELS, PRESETS, applyPreset, matchPreset, defaultSettings } from './graphics.js';

// Reiter umschalten; der zuletzt gewählte bleibt beim nächsten Öffnen offen
export function mountSettingsTabs(dialog) {
  const tabs = [...dialog.querySelectorAll('[data-tab]')];
  const panels = [...dialog.querySelectorAll('[data-panel]')];
  const select = (name) => {
    for (const t of tabs) t.setAttribute('aria-selected', String(t.dataset.tab === name));
    for (const p of panels) p.hidden = p.dataset.panel !== name;
    dialog.classList.toggle('wide', name === 'graphics');
  };
  for (const t of tabs) t.addEventListener('click', () => select(t.dataset.tab));
  // Pfeiltasten wechseln zwischen den Reitern
  dialog.querySelector('[role="tablist"]')?.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const i = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
    const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    select(next.dataset.tab);
    next.focus();
  });
  select('general');
  return { select };
}

// Aufbau der Grafik-Optionen: Gruppen mit Schiebereglern, Auswahlfeldern und Schaltern
const GROUPS = [
  { title: 'Display', items: [
    { key: 'resolution', label: 'Resolution scale', type: 'range', min: 50, max: 100, step: 5, unit: ' %', hint: 'Lower = faster, but blurrier' },
    { key: 'dynamicRes', label: 'Dynamic resolution', type: 'toggle', hint: 'If the frame rate drops below 60, the 3D image is rendered softer in steps down to 70 % and sharpened again later. Menus and HUD stay sharp.' },
    { key: 'pixelRatio', label: 'Pixel density', type: 'select', levels: LEVELS.pixelRatio, hint: 'Only on high-resolution screens (scaling above 100 %): the most pixels rendered per display point. 2× = full sharpness, but needs a lot of GPU power' },
    { key: 'antialias', label: 'Anti-aliasing', type: 'select', levels: LEVELS.antialias },
    { key: 'fov', label: 'Field of view', type: 'range', min: 60, max: 100, step: 1, unit: '°', hint: 'How much of the world you see (default 70°)' },
    { key: 'fpsLimit', label: 'FPS limit', type: 'select', levels: LEVELS.fpsLimit },
    { key: 'showFps', label: 'Show FPS', type: 'toggle' },
    { key: 'showNet', label: 'Show ping', type: 'toggle', hint: 'Ping to the server and packet jitter (for comparing, e.g. with and without Cloudflare)' },
  ] },
  { title: 'Lighting', items: [
    { key: 'shadows', label: 'Shadows', type: 'select', levels: LEVELS.shadows },
    { key: 'contactShadows', label: 'Contact shadows', type: 'toggle', hint: 'Soft shadows in corners and under objects' },
    { key: 'reflections', label: 'Water reflections', type: 'toggle' },
    { key: 'bloom', label: 'Glow (bloom)', type: 'toggle' },
  ] },
  { title: 'World', items: [
    { key: 'viewRange', label: 'View distance', type: 'range', min: 40, max: 100, step: 5, unit: ' %', hint: 'How far away houses, trees and loot appear' },
    { key: 'grass', label: 'Grass & plants', type: 'select', levels: LEVELS.grass },
    { key: 'terrain', label: 'Terrain detail', type: 'select', levels: LEVELS.terrain },
    { key: 'textures', label: 'Textures', type: 'select', levels: LEVELS.textures, hint: 'Painted = paper look. Realistic = photos with surface depth (4K needs a lot of video memory)' },
    { key: 'figures', label: 'Character detail', type: 'select', levels: LEVELS.figures, hint: 'Distance at which characters are simplified' },
  ] },
  { title: 'Effects', items: [
    { key: 'particles', label: 'Particles & smoke', type: 'select', levels: LEVELS.amount },
    { key: 'ambience', label: 'Living map', type: 'select', levels: LEVELS.amount, hint: 'Birds, blossoms, ducks, lights' },
    { key: 'shake', label: 'Screen shake', type: 'range', min: 0, max: 100, step: 10, unit: ' %' },
    { key: 'speedlines', label: 'Speed lines', type: 'toggle', hint: 'Lines at the screen edge when sprinting and gliding' },
  ] },
];

/**
 * Baut die Grafik-Optionen auf und meldet jede Änderung mit den kompletten neuen Werten.
 * `get()` liefert die aktuellen Werte, `onChange(next)` übernimmt sie.
 */
export function mountGraphicsPanel({ root, presets, reset, get, onChange }) {
  const controls = new Map();
  root.textContent = '';
  for (const group of GROUPS) {
    const section = document.createElement('section');
    section.className = 'gfx-group';
    const h = document.createElement('h3');
    h.textContent = group.title;
    section.append(h);
    for (const item of group.items) {
      const row = document.createElement('label');
      row.className = `gfx-row ${item.type}`;
      const name = document.createElement('span');
      name.textContent = item.label;
      if (item.hint) row.title = item.hint;
      row.append(name);
      let input, out;
      if (item.type === 'range') {
        input = Object.assign(document.createElement('input'), { type: 'range', min: item.min, max: item.max, step: item.step });
        out = document.createElement('output');
        row.append(input, out);
        input.addEventListener('input', () => {
          out.textContent = `${input.value}${item.unit}`;
          update(item.key, Number(input.value));
        });
      } else if (item.type === 'select') {
        input = document.createElement('select');
        item.levels.forEach((l, i) => input.append(new Option(l.label, String(i))));
        row.append(input);
        input.addEventListener('change', () => update(item.key, item.levels[Number(input.value)].value));
      } else {
        input = Object.assign(document.createElement('input'), { type: 'checkbox' });
        row.append(input);
        input.addEventListener('change', () => update(item.key, input.checked));
      }
      input.dataset.gfx = item.key; // nicht data-key: das nutzen die Tastenhinweise
      controls.set(item.key, { item, input, out });
      section.append(row);
    }
    root.append(section);
  }

  function update(key, value) {
    const next = { ...get(), [key]: value };
    next.preset = matchPreset(next);
    onChange(next);
    showPreset(next.preset);
  }

  function showPreset(name) {
    for (const b of presets.querySelectorAll('[data-preset]')) {
      const on = b.dataset.preset === name;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    }
  }

  // Alle Felder aus den Werten neu setzen
  function render() {
    const s = get();
    for (const { item, input, out } of controls.values()) {
      const v = s[item.key];
      if (item.type === 'range') {
        input.value = String(v);
        out.textContent = `${v}${item.unit}`;
      } else if (item.type === 'select') {
        input.value = String(Math.max(0, item.levels.findIndex((l) => l.value === v)));
      } else input.checked = !!v;
    }
    showPreset(s.preset);
  }

  for (const b of presets.querySelectorAll('[data-preset]')) {
    b.setAttribute('role', 'radio');
    if (!PRESETS[b.dataset.preset]) continue;
    b.addEventListener('click', () => {
      onChange(applyPreset(get(), b.dataset.preset));
      render();
    });
  }
  // Standard: Voreinstellung „Hoch“ und alle persönlichen Werte zurück
  reset?.addEventListener('click', () => {
    onChange(defaultSettings('high'));
    render();
  });
  render();
  return { render };
}
