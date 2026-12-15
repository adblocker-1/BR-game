// Menümusik „Wolkenweg“: für Kumo Royale komponiert und komplett im Browser erzeugt
// (Web Audio, keine Audiodateien, keine fremden Samples). Sie gehört zum Spiel und
// steht unter derselben Lizenz wie der restliche Code.
//
// Aufbau: 16 Takte in D-Dur, 92 BPM (gut 40 Sekunden), danach nahtlose Schleife.
// Teil A (Takt 1–8) nutzt die typische J-Pop-Folge IV–V–iii–vi, Teil B (Takt 9–16)
// läuft über ii–V–I zurück. Instrumente: Flächen-Pad, E-Piano-Arpeggio, Bass,
// Melodie und leises Lo-Fi-Schlagzeug.

export const THEME = { title: 'Wolkenweg', bpm: 92, bars: 16, key: 2 };

// Akkorde in C (werden um THEME.key transponiert): [Grundton-Tonklasse, Intervalle]
const CH = {
  Fmaj7: [5, [0, 4, 7, 11]],
  Gadd9: [7, [0, 4, 7, 14]],
  Em7: [4, [0, 3, 7, 10]],
  Am7: [9, [0, 3, 7, 10]],
  Dm7: [2, [0, 3, 7, 10]],
  G7: [7, [0, 4, 7, 10]],
  Cmaj7: [0, [0, 4, 7, 11]],
  E7sus4: [4, [0, 5, 7, 10]],
  E7: [4, [0, 4, 7, 10]],
};

// Ein Eintrag je Takt; zwei Namen = Wechsel nach zwei Schlägen
export const PROGRESSION = [
  'Fmaj7', 'Gadd9', 'Em7', 'Am7', 'Fmaj7', 'Gadd9', 'Em7', 'Am7',
  'Dm7', 'G7', 'Cmaj7', 'Am7', 'Fmaj7', 'Gadd9', ['E7sus4', 'E7'], 'Am7',
];

// Melodie in C: je Takt [MIDI-Note oder null (Pause), Länge in Schlägen]
const MELODY = [
  [[69, 0.5], [72, 0.5], [76, 1.5], [74, 0.5], [72, 1]],
  [[74, 1], [71, 0.5], [74, 0.5], [79, 1.5], [null, 0.5]],
  [[76, 1], [74, 0.5], [76, 0.5], [79, 1], [71, 1]],
  [[72, 1.5], [71, 0.5], [69, 2]],
  [[69, 0.5], [72, 0.5], [76, 1.5], [77, 0.5], [76, 1]],
  [[74, 1], [79, 1], [81, 1], [79, 1]],
  [[76, 0.5], [79, 0.5], [83, 1.5], [81, 0.5], [79, 1]],
  [[81, 3], [null, 1]],
  [[77, 1], [76, 0.5], [74, 0.5], [69, 1], [72, 1]],
  [[71, 1], [74, 0.5], [77, 0.5], [76, 1], [74, 1]],
  [[76, 1.5], [74, 0.5], [76, 1], [79, 1]],
  [[81, 1.5], [79, 0.5], [76, 2]],
  [[81, 1], [79, 0.5], [77, 0.5], [76, 1], [72, 1]],
  [[74, 1], [76, 0.5], [79, 0.5], [81, 1], [83, 1]],
  [[83, 1.5], [81, 0.5], [80, 2]],
  [[81, 3], [null, 1]],
];

const ARP = [0, 2, 1, 3, 2, 1, 3, 2]; // Reihenfolge der Akkordtöne in Achteln

function chordAt(bar, beat) {
  const entry = PROGRESSION[bar];
  const name = Array.isArray(entry) ? entry[beat < 2 ? 0 : 1] : entry;
  return CH[name];
}

// Akkordtöne eng gesetzt zwischen G3 und F#4 (vor der Transposition)
function voicing([root, iv]) {
  return iv.map((i) => {
    let n = 48 + ((root + i) % 12);
    while (n < 55) n += 12;
    return n;
  }).sort((a, b) => a - b);
}

// Alle Noten der Schleife: { inst, beat, len, midi, vel } (beat/len in Schlägen)
export function menuThemeEvents() {
  const ev = [];
  const k = THEME.key;
  const add = (inst, beat, len, midi, vel) => ev.push({ inst, beat, len, midi: midi == null ? null : midi + k, vel });
  for (let bar = 0; bar < THEME.bars; bar++) {
    const b0 = bar * 4;
    const halves = Array.isArray(PROGRESSION[bar]) ? [0, 2] : [0];
    for (const h of halves) {
      const chord = chordAt(bar, h);
      const len = halves.length === 2 ? 2 : 4;
      const notes = voicing(chord);
      for (const n of notes) add('pad', b0 + h, len, n, 0.8);
      // Bass: Grundton auf 1, Oktave auf „2 und“, Quinte auf 4 (bei Halbtakt nur Grundton)
      let bass = 36 + chord[0];
      if (bass < 38) bass += 12;
      add('bass', b0 + h, 1.4, bass, 1);
      if (len === 4) {
        add('bass', b0 + 1.5, 0.5, bass + 12, 0.55);
        add('bass', b0 + 2.5, 1, bass, 0.8);
        add('bass', b0 + 3.5, 0.5, bass + 7, 0.6);
      }
      // E-Piano: Achtel über die Akkordtöne eine Oktave höher
      for (let i = 0; i < len * 2; i++) {
        const n = notes[ARP[(h * 2 + i) % ARP.length] % notes.length] + 12;
        add('arp', b0 + h + i / 2, 0.5, n, i % 2 ? 0.55 : 0.8);
      }
    }
    // Melodie (in den ersten beiden Takten nach dem Neustart etwas leiser = sanfter Einstieg)
    let beat = b0;
    for (const [n, len] of MELODY[bar]) {
      if (n != null) add('lead', beat, len, n, bar < 2 ? 0.75 : 0.95);
      beat += len;
    }
    // Schlagzeug: Lo-Fi-Groove, am Ende jeder Hälfte ein kleiner Übergang
    const fill = bar === 7 || bar === 15;
    add('kick', b0, 0.5, null, 1);
    add('kick', b0 + 2.5, 0.5, null, 0.8);
    add('snare', b0 + 1, 0.5, null, 0.9);
    add('snare', b0 + 3, 0.5, null, fill ? 0.7 : 0.9);
    if (fill) {
      add('snare', b0 + 3.5, 0.25, null, 0.5);
      add('snare', b0 + 3.75, 0.25, null, 0.65);
    }
    for (let i = 0; i < 8; i++) {
      if (fill && i >= 6) continue;
      add('hat', b0 + i / 2 + (i % 2 ? 0.06 : 0), 0.25, null, i % 2 ? 0.45 : 0.7); // leichter Swing
    }
  }
  return ev;
}

// ---------- Klangerzeugung ----------

const hz = (m) => 440 * 2 ** ((m - 69) / 12);

function impulse(ctx, seconds, decay) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      // Später im Nachhall dunkler (einfacher Tiefpass, der mit der Zeit stärker wird)
      lp += (Math.random() * 2 - 1 - lp) * (0.9 - 0.75 * t);
      d[i] = lp * (1 - t) ** decay;
    }
  }
  return buf;
}

function noiseBuffer(ctx) {
  const len = ctx.sampleRate;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

const BARS_PER_PART = 2; // Stücke, die getrennt (und parallel) gerendert werden
const TAIL_SEC = 3; // Ausklang (Hall) hinter jedem Stück

// Rendert die Schleife offline und gibt einen nahtlos loopbaren AudioBuffer für `target` zurück.
// In Stücken gerendert: Ein einziger Offline-Kontext mit allen ~2700 Klangknoten wäre viel
// langsamer, weil der Browser in jedem Block alle angeschlossenen Knoten durchgeht.
export async function renderMenuTheme(target, sampleRate = 32000) {
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!Offline) return null;
  const spb = 60 / THEME.bpm;
  const loopSec = THEME.bars * 4 * spb;
  const loopLen = Math.round(loopSec * sampleRate);
  const events = menuThemeEvents();
  const parts = [];
  for (let bar = 0; bar < THEME.bars; bar += BARS_PER_PART) {
    const from = bar * 4;
    const to = from + BARS_PER_PART * 4;
    const mine = events.filter((e) => e.beat >= from && e.beat < to);
    parts.push(renderPart(Offline, sampleRate, mine, from * spb, BARS_PER_PART * 4 * spb + TAIL_SEC, spb).then((buf) => ({ buf, offset: Math.round(from * spb * sampleRate) })));
  }
  const rendered = await Promise.all(parts);

  // Stücke zusammenlegen; was hinter das Ende ragt, landet am Anfang (nahtlose Schleife).
  // Danach auf Spitze -6 dB normalisieren.
  const out = target.createBuffer(2, loopLen, sampleRate);
  for (let c = 0; c < 2; c++) {
    const dst = out.getChannelData(c);
    for (const { buf, offset } of rendered) {
      const src = buf.getChannelData(c);
      for (let i = 0; i < src.length; i++) dst[(offset + i) % loopLen] += src[i];
    }
  }
  let peak = 0;
  for (let c = 0; c < 2; c++) for (const x of out.getChannelData(c)) peak = Math.max(peak, Math.abs(x));
  const norm = peak > 0 ? 0.5 / peak : 1;
  for (let c = 0; c < 2; c++) {
    const d = out.getChannelData(c);
    for (let i = 0; i < loopLen; i++) d[i] *= norm;
  }
  return out;
}

// Ein Stück der Musik: Noten ab Sekunde startSec, Länge seconds (inklusive Ausklang)
async function renderPart(Offline, sampleRate, events, startSec, seconds, spb) {
  const ctx = new Offline(2, Math.ceil(seconds * sampleRate), sampleRate);
  const pan = (node, value) => {
    if (!ctx.createStereoPanner) return node;
    const p = ctx.createStereoPanner();
    p.pan.value = value;
    node.connect(p);
    return p;
  };

  const mix = ctx.createGain();
  mix.gain.value = 0.8;
  // Warmer Gesamtklang: sanfter Tiefpass
  const tone = ctx.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.value = 9000;
  mix.connect(tone).connect(ctx.destination);
  const rev = ctx.createConvolver();
  rev.buffer = impulse(ctx, 2.6, 2.4);
  const revOut = ctx.createGain();
  revOut.gain.value = 0.55;
  rev.connect(revOut).connect(mix);
  const noise = noiseBuffer(ctx);

  // Ausgang einer Stimme mit Hall-Anteil
  const bus = (gain, send, p = 0) => {
    const g = ctx.createGain();
    g.gain.value = gain;
    pan(g, p).connect(mix);
    if (send) {
      const s = ctx.createGain();
      s.gain.value = send;
      g.connect(s).connect(rev);
    }
    return g;
  };
  const padBusL = bus(0.016, 0.6, -0.45);
  const padBusR = bus(0.016, 0.6, 0.45);
  const arpBus = bus(0.24, 0.45, 0.15);
  const bassBus = bus(0.18, 0.05);
  const leadBus = bus(0.23, 0.4, -0.05);
  const drumBus = bus(0.5, 0.12);

  const env = (g, t, peak, a, len, r) => {
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.setValueAtTime(peak, t + Math.max(a, len));
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(a, len) + r);
  };

  const inst = {
    pad(t, len, m, vel) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(500, t);
      f.frequency.linearRampToValueAtTime(1300, t + len * 0.5);
      f.frequency.linearRampToValueAtTime(800, t + len);
      f.Q.value = 0.6;
      const g = ctx.createGain();
      env(g, t, vel, 0.45, len, 0.9);
      f.connect(g);
      g.connect(padBusL);
      g.connect(padBusR);
      for (const [type, det] of [['sawtooth', -8], ['sawtooth', 7], ['triangle', 0]]) {
        const o = ctx.createOscillator();
        o.type = type;
        o.frequency.value = hz(m);
        o.detune.value = det;
        o.connect(f);
        o.start(t);
        o.stop(t + len + 1);
      }
    },
    arp(t, len, m, vel) {
      // FM-E-Piano: Modulator im Verhältnis 1:1 mit abklingendem Index
      const f0 = hz(m);
      const car = ctx.createOscillator();
      const mod = ctx.createOscillator();
      const idx = ctx.createGain();
      car.frequency.value = f0;
      mod.frequency.value = f0;
      idx.gain.setValueAtTime(f0 * 1.6, t);
      idx.gain.exponentialRampToValueAtTime(f0 * 0.08, t + 0.5);
      mod.connect(idx).connect(car.frequency);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vel, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
      car.connect(g).connect(arpBus);
      car.start(t);
      mod.start(t);
      car.stop(t + 1.15);
      mod.stop(t + 1.15);
    },
    bass(t, len, m, vel) {
      const o = ctx.createOscillator();
      const o2 = ctx.createOscillator();
      o.type = 'sine';
      o2.type = 'triangle';
      o.frequency.value = hz(m);
      o2.frequency.value = hz(m);
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 700;
      const g2 = ctx.createGain();
      g2.gain.value = 0.35;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vel, t + 0.012);
      g.gain.exponentialRampToValueAtTime(vel * 0.55, t + 0.25);
      g.gain.setValueAtTime(vel * 0.55, t + len * spb - 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len * spb + 0.12);
      o.connect(f);
      o2.connect(g2).connect(f);
      f.connect(g).connect(bassBus);
      for (const n of [o, o2]) {
        n.start(t);
        n.stop(t + len * spb + 0.2);
      }
    },
    lead(t, len, m, vel) {
      const dur = len * spb;
      const o = ctx.createOscillator();
      const o2 = ctx.createOscillator();
      o.type = 'triangle';
      o2.type = 'sine';
      o.frequency.value = hz(m);
      o2.frequency.value = hz(m) * 2;
      // Vibrato setzt bei längeren Tönen verzögert ein
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 5.3;
      const depth = ctx.createGain();
      depth.gain.setValueAtTime(0, t);
      depth.gain.linearRampToValueAtTime(0, t + 0.22);
      depth.gain.linearRampToValueAtTime(dur > 0.6 ? 14 : 0, t + 0.6);
      lfo.connect(depth);
      depth.connect(o.detune);
      depth.connect(o2.detune);
      const g2 = ctx.createGain();
      g2.gain.value = 0.18;
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 3200;
      const g = ctx.createGain();
      env(g, t, vel, 0.03, dur * 0.92, 0.25);
      o.connect(f);
      o2.connect(g2).connect(f);
      f.connect(g).connect(leadBus);
      for (const n of [o, o2, lfo]) {
        n.start(t);
        n.stop(t + dur + 0.35);
      }
    },
    kick(t, len, m, vel) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(130, t);
      o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.92 * vel, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
      o.connect(g).connect(drumBus);
      o.start(t);
      o.stop(t + 0.4);
    },
    snare(t, len, m, vel) {
      // Weicher Lo-Fi-Snare: gefiltertes Rauschen und ein kurzer Körper
      const s = ctx.createBufferSource();
      s.buffer = noise;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 1900;
      f.Q.value = 0.8;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(1.0 * vel, t + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      s.connect(f).connect(g).connect(drumBus);
      const send = ctx.createGain();
      send.gain.value = 0.5;
      g.connect(send).connect(rev);
      s.start(t, Math.random() * 0.5);
      s.stop(t + 0.22);
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(210, t);
      o.frequency.exponentialRampToValueAtTime(150, t + 0.08);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.45 * vel, t);
      og.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
      o.connect(og).connect(drumBus);
      o.start(t);
      o.stop(t + 0.12);
    },
    hat(t, len, m, vel) {
      const s = ctx.createBufferSource();
      s.buffer = noise;
      const f = ctx.createBiquadFilter();
      f.type = 'highpass';
      f.frequency.value = 7000;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.66 * vel, t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
      s.connect(f).connect(g);
      pan(g, 0.25).connect(drumBus);
      s.start(t, Math.random() * 0.5);
      s.stop(t + 0.05);
    },
  };

  for (const e of events) {
    const t = e.beat * spb - startSec + 0.01;
    inst[e.inst](t, e.len, e.midi, e.vel);
  }

  const done = new Promise((resolve) => {
    ctx.oncomplete = (ev) => resolve(ev.renderedBuffer);
  });
  const started = ctx.startRendering();
  return started && started.then ? started : done;
}
