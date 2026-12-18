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
  { title: 'Bild', items: [
    { key: 'resolution', label: 'Auflösungsskala', type: 'range', min: 50, max: 100, step: 5, unit: ' %', hint: 'Weniger = schneller, aber unschärfer' },
    { key: 'dynamicRes', label: 'Dynamische Auflösung', type: 'toggle', hint: 'Fällt die Bildrate unter 60, wird das 3D-Bild in Stufen bis 70 % weicher gerechnet und später wieder scharf. Menüs und Anzeigen bleiben scharf.' },
    { key: 'pixelRatio', label: 'Pixeldichte', type: 'select', levels: LEVELS.pixelRatio, hint: 'Nur bei hochauflösenden Bildschirmen (Skalierung über 100 %): wie viele Bildpunkte je Anzeigepunkt höchstens gerechnet werden. 2× = volle Schärfe, braucht aber viel Grafikleistung' },
    { key: 'antialias', label: 'Kantenglättung', type: 'select', levels: LEVELS.antialias },
    { key: 'fov', label: 'Sichtfeld', type: 'range', min: 60, max: 100, step: 1, unit: '°', hint: 'Wie viel du von der Welt siehst (Standard 70°)' },
    { key: 'fpsLimit', label: 'FPS-Limit', type: 'select', levels: LEVELS.fpsLimit },
    { key: 'showFps', label: 'FPS anzeigen', type: 'toggle' },
    { key: 'showNet', label: 'Ping anzeigen', type: 'toggle', hint: 'Ping zum Server und Schwankung der Pakete (zum Vergleichen, z. B. mit und ohne Cloudflare)' },
  ] },
  { title: 'Licht', items: [
    { key: 'shadows', label: 'Schatten', type: 'select', levels: LEVELS.shadows },
    { key: 'contactShadows', label: 'Kontaktschatten', type: 'toggle', hint: 'Weiche Schatten in Ecken und unter Gegenständen' },
    { key: 'reflections', label: 'Wasserspiegelung', type: 'toggle' },
    { key: 'bloom', label: 'Leuchten (Bloom)', type: 'toggle' },
  ] },
  { title: 'Welt', items: [
    { key: 'viewRange', label: 'Sichtweite', type: 'range', min: 40, max: 100, step: 5, unit: ' %', hint: 'Ab wann Häuser, Bäume und Beute in der Ferne erscheinen' },
    { key: 'grass', label: 'Gras & Pflanzen', type: 'select', levels: LEVELS.grass },
    { key: 'terrain', label: 'Geländedetail', type: 'select', levels: LEVELS.terrain },
    { key: 'textures', label: 'Texturen', type: 'select', levels: LEVELS.textures, hint: 'Gemalt = Papier-Look. Realistisch = Fotos mit Tiefenstruktur (4K braucht viel Grafikspeicher)' },
    { key: 'figures', label: 'Figurendetail', type: 'select', levels: LEVELS.figures, hint: 'Ab welcher Entfernung Figuren vereinfacht werden' },
  ] },
  { title: 'Effekte', items: [
    { key: 'particles', label: 'Partikel & Rauch', type: 'select', levels: LEVELS.amount },
    { key: 'ambience', label: 'Belebte Karte', type: 'select', levels: LEVELS.amount, hint: 'Vögel, Blüten, Enten, Lichter' },
    { key: 'shake', label: 'Bildschirmwackeln', type: 'range', min: 0, max: 100, step: 10, unit: ' %' },
    { key: 'speedlines', label: 'Bewegungslinien', type: 'toggle', hint: 'Linien am Rand beim Sprinten und Gleiten' },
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
