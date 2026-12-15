// Prozedural erzeugte Soundeffekte mit der Web Audio API (keine Audiodateien nötig).
export class Sfx {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = localStorage.getItem('kumo.muted') === '1';
    this.noiseBuffer = null;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return true;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.35;
    this.master.connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 0.5;
    this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return true;
  }

  toggleMute() {
    this.muted = !this.muted;
    localStorage.setItem('kumo.muted', this.muted ? '1' : '0');
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.35;
    return this.muted;
  }

  noise(duration, freq, q, gain, type = 'bandpass', delay = 0) {
    if (!this.ensure()) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true; // längere Geräusche (Explosion) wiederholen das halbsekündige Rauschen
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    src.connect(f).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + duration);
  }

  tone(freq, duration, gain = 0.2, type = 'sine', slideTo = null, delay = 0) {
    if (!this.ensure()) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + duration);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + duration + 0.02);
  }

  shot(weaponId, volume = 1) {
    if (volume <= 0.02) return;
    switch (weaponId) {
      case 'sniper': this.noise(0.35, 900, 0.7, 0.9 * volume); this.tone(120, 0.25, 0.25 * volume, 'square', 50); break;
      case 'shotgun': this.noise(0.28, 600, 0.6, 0.9 * volume); this.tone(90, 0.2, 0.2 * volume, 'square', 40); break;
      case 'rifle': this.noise(0.12, 1400, 0.8, 0.6 * volume); break;
      case 'smg': this.noise(0.08, 1800, 0.9, 0.45 * volume); break;
      case 'lmg': this.noise(0.1, 1100, 0.8, 0.55 * volume); this.tone(150, 0.06, 0.08 * volume, 'square', 80); break;
      case 'revolver': this.noise(0.2, 1000, 0.7, 0.75 * volume); this.tone(160, 0.16, 0.16 * volume, 'square', 60); break;
      case 'dmr': this.noise(0.22, 1200, 0.75, 0.7 * volume); this.tone(200, 0.14, 0.12 * volume, 'square', 70); break;
      case 'autoshotgun': this.noise(0.2, 700, 0.65, 0.75 * volume); this.tone(110, 0.12, 0.14 * volume, 'square', 50); break;
      case 'rocket':
        // Panzerfaust: dumpfer Abschuss, Fauchen des Treibsatzes, das sich entfernt
        this.noise(0.3, 180, 0.7, 1.0 * volume, 'lowpass');
        this.tone(95, 0.28, 0.3 * volume, 'square', 38);
        this.noise(0.9, 2600, 0.5, 0.35 * volume, 'bandpass', 0.04);
        this.tone(900, 0.8, 0.05 * volume, 'sawtooth', 300, 0.05);
        break;
      case 'blade': this.noise(0.15, 3000, 2, 0.25 * volume, 'highpass'); this.tone(700, 0.12, 0.05 * volume, 'sine', 1400); break;
      default: this.noise(0.1, 1600, 1, 0.5 * volume);
    }
  }

  hit(head) {
    this.tone(head ? 1500 : 1100, 0.08, 0.18, 'triangle');
    if (head) this.tone(2200, 0.08, 0.12, 'triangle', null, 0.04);
  }

  hurt() {
    this.tone(220, 0.15, 0.2, 'sawtooth', 110);
  }

  pickup() {
    this.tone(660, 0.08, 0.12, 'triangle', null, 0);
    this.tone(990, 0.1, 0.12, 'triangle', null, 0.07);
  }

  eliminated() {
    this.tone(400, 0.5, 0.25, 'sawtooth', 90);
  }

  victory() {
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.3, 0.18, 'triangle', null, i * 0.12));
  }

  land() {
    this.noise(0.12, 220, 0.8, 0.35, 'lowpass');
  }

  // Doppelsprung: kurzer Luftstoß
  airJump(volume = 1) {
    this.noise(0.22, 900, 0.7, 0.22 * volume, 'bandpass');
    this.tone(420, 0.16, 0.05 * volume, 'sine', 640);
  }

  step(volume = 1) {
    this.noise(0.05, 700 + Math.random() * 300, 1.2, 0.06 * volume, 'bandpass');
  }

  beep() {
    this.tone(880, 0.12, 0.12, 'square');
  }

  // Rutschen über Gras/Kies
  // ---------- Teams (Duo/Squad) ----------

  // Selbst niedergeschlagen: dumpfer Aufprall und absteigender Ton
  knocked() {
    this.noise(0.3, 260, 0.8, 0.7, 'lowpass');
    this.tone(330, 0.55, 0.18, 'triangle', 140, 0.05);
  }

  // Gegner niedergeschlagen (vom eigenen Schuss): zwei kurze, helle Klicks
  knockConfirm() {
    this.tone(1180, 0.07, 0.14, 'square');
    this.tone(880, 0.1, 0.12, 'square', null, 0.07);
  }

  // Teammitglied am Boden: Warnsignal (zweimal fallender Ton)
  teamDown() {
    this.tone(740, 0.16, 0.16, 'triangle', 520);
    this.tone(740, 0.16, 0.16, 'triangle', 520, 0.2);
  }

  // Wiederbeleben läuft: leiser Herzschlag-Puls (einmal pro Sekunde)
  reviveTick(progress = 0) {
    this.tone(220 + progress * 220, 0.12, 0.1, 'sine', null);
    this.tone(330 + progress * 330, 0.1, 0.06, 'sine', null, 0.04);
  }

  // Wiederbelebt: aufsteigender Dreiklang
  revived() {
    this.tone(523, 0.14, 0.13, 'triangle');
    this.tone(659, 0.14, 0.13, 'triangle', null, 0.1);
    this.tone(784, 0.26, 0.15, 'triangle', null, 0.2);
  }

  slide() {
    this.noise(0.55, 380, 0.6, 0.32, 'bandpass');
    this.noise(0.35, 1800, 0.8, 0.08, 'highpass');
  }

  // Absprung vom Drachen: Luftstoß
  whoosh() {
    this.noise(0.7, 520, 0.5, 0.5, 'lowpass');
    this.tone(320, 0.45, 0.06, 'sine', 140);
  }

  // Drachenruf zu Beginn des Flugs (tiefes, ansteigendes Grollen)
  roar(volume = 1) {
    this.tone(90, 1.1, 0.22 * volume, 'sawtooth', 150);
    this.tone(135, 0.9, 0.1 * volume, 'square', 220, 0.12);
    this.noise(1.0, 300, 0.7, 0.3 * volume, 'lowpass');
  }

  // ---------- Fahrzeuge ----------

  // Laufender Motor als Dauerklang (null, wenn kein Audio möglich). Rückgabe: { set(rpm, last, volume), stop() }
  // rpm 0 … 1 (Leerlauf … Drehzahlgrenze), last 0 … 1 (Gas), volume 0 … 1
  engine(kind) {
    if (!this.ensure()) return null;
    const ctx = this.ctx;
    const moto = kind === 'moto';
    const base = moto ? 46 : 32; // Hz im Leerlauf
    const top = moto ? 190 : 120;
    const out = ctx.createGain();
    out.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = moto ? 4 : 2.5;
    filter.frequency.value = 400;
    // Zwei leicht verstimmte Sägezähne und ein Rechteck eine Oktave tiefer ergeben das Brummen
    const a = ctx.createOscillator();
    const b = ctx.createOscillator();
    const sub = ctx.createOscillator();
    a.type = 'sawtooth';
    b.type = 'sawtooth';
    sub.type = 'square';
    const subGain = ctx.createGain();
    subGain.gain.value = moto ? 0.25 : 0.45;
    // Zündtakt: schnelles Flattern der Lautstärke (beim Motorrad stärker)
    const pulse = ctx.createOscillator();
    pulse.type = 'square';
    const pulseDepth = ctx.createGain();
    pulseDepth.gain.value = moto ? 0.35 : 0.18;
    const amp = ctx.createGain();
    amp.gain.value = 0.7;
    pulse.connect(pulseDepth).connect(amp.gain);
    a.connect(filter);
    b.connect(filter);
    sub.connect(subGain).connect(filter);
    filter.connect(amp).connect(out).connect(this.master);
    const nodes = [a, b, sub, pulse];
    const setFreq = (rpm, when) => {
      const f = base + (top - base) * rpm;
      a.frequency.setTargetAtTime(f, when, 0.06);
      b.frequency.setTargetAtTime(f * 1.012, when, 0.06);
      sub.frequency.setTargetAtTime(f * 0.5, when, 0.06);
      pulse.frequency.setTargetAtTime(f * (moto ? 0.5 : 0.25), when, 0.06);
    };
    setFreq(0, ctx.currentTime);
    for (const n of nodes) n.start();
    let stopped = false;
    return {
      set: (rpm, load, volume) => {
        if (stopped) return;
        const t = ctx.currentTime;
        const r = Math.max(0, Math.min(1, rpm));
        setFreq(r, t);
        filter.frequency.setTargetAtTime(260 + r * (moto ? 1500 : 900) + load * 500, t, 0.08);
        out.gain.setTargetAtTime(Math.max(0, Math.min(1, volume)) * (0.16 + 0.1 * load + 0.06 * r), t, 0.08);
      },
      stop: () => {
        if (stopped) return;
        stopped = true;
        const t = ctx.currentTime;
        out.gain.cancelScheduledValues(t);
        out.gain.setTargetAtTime(0, t, 0.05);
        for (const n of nodes) n.stop(t + 0.3);
        setTimeout(() => out.disconnect(), 400);
      },
    };
  }

  // Einsteigen: Tür bzw. Seitenständer, dann Anlasser und kurzes Aufheulen
  vehicleEnter(kind, volume = 1) {
    if (volume <= 0.02) return;
    if (kind === 'moto') {
      this.noise(0.06, 2600, 3, 0.25 * volume, 'bandpass');
      this.tone(70, 0.5, 0.16 * volume, 'sawtooth', 210, 0.12);
      this.noise(0.4, 500, 0.8, 0.12 * volume, 'lowpass');
    } else {
      this.noise(0.12, 180, 0.9, 0.5 * volume, 'lowpass'); // Tür zu
      this.tone(160, 0.05, 0.08 * volume, 'square', null, 0.02);
      // Anlasser: schnelles Rattern
      for (let i = 0; i < 5; i++) this.tone(55 + i * 4, 0.07, 0.1 * volume, 'square', 40, 0.18 + i * 0.08);
      this.tone(48, 0.55, 0.14 * volume, 'sawtooth', 120, 0.6);
    }
  }

  // Aussteigen: Tür auf und zu bzw. Ständer
  vehicleExit(kind, volume = 1) {
    if (volume <= 0.02) return;
    if (kind === 'moto') this.noise(0.08, 2200, 3, 0.22 * volume, 'bandpass');
    else {
      this.noise(0.08, 900, 1.2, 0.18 * volume, 'bandpass');
      this.noise(0.14, 170, 0.9, 0.45 * volume, 'lowpass', 0.25);
    }
  }

  // Aufprall: dumpfer Schlag und Blech, lauter bei mehr Tempo
  crash(intensity = 10, volume = 1) {
    const k = Math.min(1, intensity / 20) * volume;
    if (k <= 0.02) return;
    this.noise(0.25 + k * 0.2, 140, 0.7, 0.8 * k, 'lowpass');
    this.noise(0.18, 1600, 1.4, 0.35 * k, 'bandpass');
    this.tone(320, 0.22, 0.08 * k, 'square', 140);
    if (k > 0.5) this.tone(980, 0.3, 0.05 * k, 'triangle', 720, 0.03); // klirrendes Blech
  }

  // Explosion: tiefes Grollen und Knall
  explosion(volume = 1) {
    if (volume <= 0.02) return;
    this.noise(0.5, 2200, 0.6, 0.5 * volume, 'bandpass');
    this.noise(1.6, 120, 0.7, 1.0 * volume, 'lowpass');
    this.tone(70, 1.2, 0.35 * volume, 'sawtooth', 28);
    this.tone(45, 1.4, 0.25 * volume, 'square', 22, 0.05);
  }

  // Quietschende Reifen (Handbremse, scharfe Kurve)
  skid(volume = 1) {
    if (volume <= 0.02) return;
    this.noise(0.28, 2400, 6, 0.16 * volume, 'bandpass');
    this.tone(1250 + Math.random() * 200, 0.26, 0.025 * volume, 'triangle', 1100);
  }

  // Flügelschlag (leises Brausen)
  flap(volume = 1) {
    if (volume <= 0.02) return;
    this.noise(0.45, 160, 0.9, 0.22 * volume, 'lowpass');
  }
}
