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

  noise(duration, freq, q, gain, type = 'bandpass') {
    if (!this.ensure()) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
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

  // Flügelschlag (leises Brausen)
  flap(volume = 1) {
    if (volume <= 0.02) return;
    this.noise(0.45, 160, 0.9, 0.22 * volume, 'lowpass');
  }
}
