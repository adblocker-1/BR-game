// Schrumpfende Gefahrenzone (serverseitig maßgeblich).
import { ARENA_HALF, ZONE_PHASES, ZONE_START_RADIUS, ZONE_FINAL_DPS, ZONE_MOVE } from '../../shared/constants.js';
import { zoneStartRadius } from '../../shared/maps.js';

export class Zone {
  // map (optional): Karte aus shared/maps.js mit eigener Größe und eigenem Zonenablauf
  constructor(rand, phases = ZONE_PHASES, move = ZONE_MOVE, map = null) {
    this.rand = rand;
    this.phases = phases;
    this.move = move;
    this.half = map ? map.half : ARENA_HALF;
    this.finalDps = map?.zone?.finalDps ?? ZONE_FINAL_DPS;
    // Insel (Schneeinsel): Zonenmitte bleibt über Land, nicht draußen im Meer
    this.island = map?.island?.r ?? 0;
    this.phase = 0; // Index der aktuellen Phase
    this.stage = 'wait'; // wait | shrink | move (Endzone wandert) | final
    this.timer = phases.length ? phases[0].wait : 0;
    this.cx = 0;
    this.cz = 0;
    this.r = map ? zoneStartRadius(map) : ZONE_START_RADIUS;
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
    const lim = Math.max(0, this.half - p.radius - 4);
    cx = Math.max(-lim, Math.min(lim, cx));
    cz = Math.max(-lim, Math.min(lim, cz));
    [cx, cz] = this.onIsland(cx, cz, p.radius);
    return { cx, cz, r: p.radius };
  }

  get dps() {
    if (this.stage === 'final') return this.finalDps;
    if (this.stage === 'move') return this.move.dps;
    const p = this.phases[this.phase];
    if (!p) return this.finalDps;
    // Während der Wartezeit gilt noch der Schaden der vorherigen Phase
    if (this.stage === 'wait') return this.phase === 0 ? 1 : this.phases[this.phase - 1].dps;
    return p.dps;
  }

  update(dt) {
    if (this.stage === 'final') return;
    this.timer -= dt;
    if (this.stage === 'move') {
      this.updateMove(dt);
      return;
    }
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
          this.startMove();
        } else {
          this.stage = 'wait';
          this.timer = this.phases[this.phase].wait;
          this.to = this.pickNext(this.phase);
        }
      }
    }
  }

  // Endzone: wandert ständig zu neuen Punkten und wird dabei kleiner, bis nichts mehr übrig ist
  startMove() {
    if (!this.move || this.move.time <= 0 || this.r <= 0) {
      this.stage = 'final';
      this.timer = 0;
      this.r = 0;
      return;
    }
    this.stage = 'move';
    this.timer = this.move.time;
    this.from = { cx: this.cx, cz: this.cz, r: this.r };
    this.hopT = 0;
    this.pickHop();
  }

  // Mitte höchstens so weit draußen, dass der Kreis zum größten Teil über der Insel liegt
  onIsland(cx, cz, r) {
    if (!this.island) return [cx, cz];
    const max = Math.max(0, this.island * 0.78 - r * 0.6);
    const d = Math.hypot(cx, cz);
    return d > max ? [cx * max / d, cz * max / d] : [cx, cz];
  }

  pickHop() {
    const a = this.rand() * Math.PI * 2;
    const d = this.move.hop * this.move.speed * (0.6 + this.rand() * 0.4);
    const lim = this.half - 10;
    this.to = {
      cx: Math.max(-lim, Math.min(lim, this.cx + Math.cos(a) * d)),
      cz: Math.max(-lim, Math.min(lim, this.cz + Math.sin(a) * d)),
      r: this.from.r * Math.max(0, this.timer - this.move.hop) / this.move.time,
    };
    [this.to.cx, this.to.cz] = this.onIsland(this.to.cx, this.to.cz, this.to.r);
  }

  updateMove(dt) {
    const k = Math.max(0, this.timer) / this.move.time;
    this.r = this.from.r * k;
    const dx = this.to.cx - this.cx;
    const dz = this.to.cz - this.cz;
    const d = Math.hypot(dx, dz);
    const step = Math.min(d, this.move.speed * dt);
    if (d > 1e-6) {
      this.cx += (dx / d) * step;
      this.cz += (dz / d) * step;
    }
    this.hopT += dt;
    if (this.hopT >= this.move.hop) {
      this.hopT = 0;
      this.pickHop();
    }
    if (this.timer <= 0) {
      this.stage = 'final';
      this.timer = 0;
      this.r = 0;
      this.to = { cx: this.cx, cz: this.cz, r: 0 };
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
      st: this.arena ? 'arena' : this.stage, // arena: feste Zone im Team Deathmatch
      t: Math.max(0, Math.ceil(this.stage === 'move' ? this.timer : this.timer)),
      ph: Math.min(this.phase + 1, this.phases.length),
      n: this.phases.length,
      dps: this.dps,
    };
  }
}

function round2(v) {
  return Math.round(v * 100) / 100;
}
