// Schrumpfende Gefahrenzone (serverseitig maßgeblich).
import { ARENA_HALF, ZONE_PHASES, ZONE_START_RADIUS, ZONE_FINAL_DPS } from '../../shared/constants.js';

export class Zone {
  constructor(rand, phases = ZONE_PHASES) {
    this.rand = rand;
    this.phases = phases;
    this.phase = 0; // Index der aktuellen Phase
    this.stage = 'wait'; // wait | shrink | final
    this.timer = phases.length ? phases[0].wait : 0;
    this.cx = 0;
    this.cz = 0;
    this.r = ZONE_START_RADIUS;
    this.from = { cx: 0, cz: 0, r: this.r };
    this.to = this.pickNext(0);
    if (!phases.length) this.stage = 'final';
  }

  pickNext(phaseIndex) {
    const p = this.phases[phaseIndex];
    if (!p) return { cx: this.cx, cz: this.cz, r: this.r };
    const maxOffset = Math.max(0, this.r - p.radius) * 0.9;
    const a = this.rand() * Math.PI * 2;
    const d = Math.sqrt(this.rand()) * maxOffset;
    let cx = this.cx + Math.cos(a) * d;
    let cz = this.cz + Math.sin(a) * d;
    // Neue Zone möglichst vollständig innerhalb der Arena halten
    const lim = Math.max(0, ARENA_HALF - p.radius - 4);
    cx = Math.max(-lim, Math.min(lim, cx));
    cz = Math.max(-lim, Math.min(lim, cz));
    return { cx, cz, r: p.radius };
  }

  get dps() {
    if (this.stage === 'final') return ZONE_FINAL_DPS;
    const p = this.phases[this.phase];
    if (!p) return ZONE_FINAL_DPS;
    // Während der Wartezeit gilt noch der Schaden der vorherigen Phase
    if (this.stage === 'wait') return this.phase === 0 ? 1 : this.phases[this.phase - 1].dps;
    return p.dps;
  }

  update(dt) {
    if (this.stage === 'final') return;
    this.timer -= dt;
    const p = this.phases[this.phase];
    if (this.stage === 'wait') {
      if (this.timer <= 0) {
        this.stage = 'shrink';
        this.timer = p.shrink;
        this.from = { cx: this.cx, cz: this.cz, r: this.r };
      }
    } else if (this.stage === 'shrink') {
      const k = 1 - Math.max(0, this.timer) / p.shrink;
      this.cx = this.from.cx + (this.to.cx - this.from.cx) * k;
      this.cz = this.from.cz + (this.to.cz - this.from.cz) * k;
      this.r = this.from.r + (this.to.r - this.from.r) * k;
      if (this.timer <= 0) {
        this.cx = this.to.cx;
        this.cz = this.to.cz;
        this.r = this.to.r;
        this.phase += 1;
        if (this.phase >= this.phases.length) {
          this.stage = 'final';
          this.timer = 0;
        } else {
          this.stage = 'wait';
          this.timer = this.phases[this.phase].wait;
          this.to = this.pickNext(this.phase);
        }
      }
    }
  }

  isOutside(x, z) {
    const dx = x - this.cx;
    const dz = z - this.cz;
    return dx * dx + dz * dz > this.r * this.r;
  }

  serialize() {
    return {
      cx: round2(this.cx),
      cz: round2(this.cz),
      r: round2(this.r),
      tx: round2(this.to.cx),
      tz: round2(this.to.cz),
      tr: round2(this.to.r),
      st: this.stage,
      t: Math.max(0, Math.ceil(this.timer)),
      ph: Math.min(this.phase + 1, this.phases.length),
      n: this.phases.length,
      dps: this.dps,
    };
  }
}

function round2(v) {
  return Math.round(v * 100) / 100;
}
