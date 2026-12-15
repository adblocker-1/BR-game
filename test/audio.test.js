import test from 'node:test';
import assert from 'node:assert/strict';
import { THEME, PROGRESSION, menuThemeEvents } from '../client/src/music.js';
import { Sfx, SHOT_RANGE } from '../client/src/audio.js';
import { WEAPON_IDS } from '../shared/weapons.js';

const LOOP_BEATS = THEME.bars * 4;

test('Menümusik: alle Noten liegen in der Schleife, jeder Takt ist voll', () => {
  const ev = menuThemeEvents();
  assert.equal(PROGRESSION.length, THEME.bars);
  for (const e of ev) {
    assert.ok(e.beat >= 0 && e.beat < LOOP_BEATS, `${e.inst} bei Schlag ${e.beat}`);
    assert.ok(e.len > 0 && e.vel > 0 && e.vel <= 1);
  }
  // Melodie: keine Überlappungen, endet spätestens mit der Schleife
  const lead = ev.filter((e) => e.inst === 'lead').sort((a, b) => a.beat - b.beat);
  for (let i = 1; i < lead.length; i++) assert.ok(lead[i].beat >= lead[i - 1].beat + lead[i - 1].len - 1e-9, `Überlappung bei Schlag ${lead[i].beat}`);
  assert.ok(lead.at(-1).beat + lead.at(-1).len <= LOOP_BEATS);
  // Jede Instrumentengruppe spielt in jedem Takt
  for (const inst of ['pad', 'bass', 'arp', 'kick', 'snare', 'hat']) {
    for (let bar = 0; bar < THEME.bars; bar++) {
      assert.ok(ev.some((e) => e.inst === inst && Math.floor(e.beat / 4) === bar), `${inst} fehlt in Takt ${bar + 1}`);
    }
  }
});

test('Menümusik: Melodie bleibt in D-Dur (einzige Ausnahme: Leitton A# über E7 in Takt 15)', () => {
  const scale = new Set([2, 4, 6, 7, 9, 11, 1]);
  for (const e of menuThemeEvents().filter((x) => x.inst === 'lead')) {
    const pc = e.midi % 12;
    if (scale.has(pc)) continue;
    assert.equal(pc, 10, `Note ${e.midi} bei Schlag ${e.beat}`);
    assert.equal(Math.floor(e.beat / 4), 14);
  }
});

test('Menümusik ist bei jedem Aufruf gleich (keine Zufallsnoten)', () => {
  assert.deepEqual(menuThemeEvents(), menuThemeEvents());
});

test('Räumlicher Klang: rechts = rechter Kanal, weiter weg = leiser und dumpfer, außer Hörweite = stumm', () => {
  const sfx = new Sfx({ context: {} });
  // Kamera bei (0, 2, 0) mit Blick nach -Z: rechts ist +X
  sfx.setListener({ position: { x: 0, y: 2, z: 0 }, matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] } });
  const right = sfx.spot(10, 0, 90);
  const left = sfx.spot(-10, 0, 90);
  const ahead = sfx.spot(0, -10, 90);
  assert.ok(right.pan > 0.5 && left.pan < -0.5, 'links/rechts');
  assert.ok(Math.abs(ahead.pan) < 0.01, 'vorne mittig');
  const near = sfx.spot(5, 0, 90);
  const far = sfx.spot(60, 0, 90);
  assert.ok(near.gain > far.gain && far.gain > 0, 'leiser mit Entfernung');
  assert.ok(far.far > near.far, 'mehr Entfernungsfilter');
  assert.equal(sfx.spot(95, 0, 90).gain, 0, 'außer Hörweite');
  // Kamera um 180° gedreht: rechts und links tauschen
  sfx.setListener({ position: { x: 0, y: 2, z: 0 }, matrixWorld: { elements: [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1] } });
  assert.ok(sfx.spot(10, 0, 90).pan < -0.5);
});

test('Jede Waffe hat eine Hörweite für Schüsse anderer Figuren', () => {
  for (const id of WEAPON_IDS) assert.ok(SHOT_RANGE[id] >= 40, id);
});

// Minimaler Ersatz für einen AudioContext: merkt sich Knoten und Verbindungen
function fakeContext() {
  const nodes = [];
  const param = (v = 0) => ({ value: v, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime(x) { assert.ok(x > 0, 'exponentielle Rampe auf 0'); }, setTargetAtTime() {}, cancelScheduledValues() {} });
  const node = (kind, extra = {}) => {
    const n = { kind, out: [], connect(t) { this.out.push(t); return t; }, disconnect() { this.out = []; }, start() {}, stop() {}, ...extra };
    nodes.push(n);
    return n;
  };
  const ctx = {
    nodes, currentTime: 0, sampleRate: 8000, state: 'running', destination: { kind: 'destination' },
    createGain: () => node('gain', { gain: param(1) }),
    createBiquadFilter: () => node('filter', { frequency: param(), Q: param(), type: '' }),
    createBufferSource: () => node('source', { playbackRate: param(1), loop: false }),
    createOscillator: () => node('osc', { frequency: param(), detune: param(), type: '' }),
    createStereoPanner: () => node('pan', { pan: param() }),
    createDynamicsCompressor: () => node('comp', { threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() }),
    createConvolver: () => node('reverb'),
    createBuffer: (ch, len) => { const d = new Float32Array(len); return { getChannelData: () => d }; },
  };
  return ctx;
}

test('Umgebungsgeräusche: Tal und Stadt laufen ohne Fehler über den Effekte-Bus und lassen sich beenden', () => {
  for (const kind of ['valley', 'city']) {
    const ctx = fakeContext();
    const sfx = new Sfx({ context: ctx });
    sfx.setListener({ position: { x: 0, y: 2, z: 20 }, matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] } });
    sfx.startAmbience(kind);
    assert.ok(sfx.amb, kind);
    assert.ok(sfx.amb.bus.out.includes(sfx.sfxBus), 'Ambiente hängt am Effekte-Bus');
    // eine Minute am Boden nahe Wasser und Kreuzung, dann hoch in der Luft
    for (let i = 0; i < 1200; i++) {
      ctx.currentTime += 0.05;
      sfx.updateAmbience(0.05, { water: 1, crossing: 1, crossingX: 0, crossingZ: 0, height: i < 600 ? 1.7 : 90 });
    }
    const events = ctx.nodes.filter((n) => n.kind === 'osc').length;
    assert.ok(events > 5, `${kind}: Vögel/Krähen/Ampel erklingen (${events})`);
    // Kein Ambiente-Knoten geht direkt an die Lautsprecher vorbei an Limiter und Reglern
    assert.ok(!ctx.nodes.some((n) => n.kind !== 'comp' && n.out.includes(ctx.destination)));
    sfx.stopAmbience();
    assert.equal(sfx.amb, null);
  }
});
