// Einfache KI-Gegner. Sie erzeugen dieselben Eingaben wie menschliche Spieler
// (Tasten, Blickrichtung, Waffenslot) und durchlaufen damit dieselbe Simulation.
import { KEY, PICKUP_RANGE, ARENA_HALF, MAX_HP } from '../../shared/constants.js';
import { WEAPONS } from '../../shared/weapons.js';
import { aimPivot, hasLineOfSight, pointInsideCollider } from '../../shared/world.js';

const SIGHT_RANGE = 55;
// Bevorzugte Kampfentfernung je Waffe (passend zu Schadensabfall/Streuung in shared/weapons.js)
const PREFERRED_RANGE = { blade: 1.5, pistol: 24, smg: 9, shotgun: 4.5, rifle: 26, sniper: 45 };
const TURN_SPEED = 7; // rad/s

function angleDiff(a, b) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function yawTo(dx, dz) {
  // forward = (-sin(yaw), -cos(yaw))
  return Math.atan2(-dx, -dz);
}

export class BotBrain {
  constructor(room, player, rand) {
    this.room = room;
    this.p = player;
    this.rand = rand;
    this.thinkTimer = rand() * 0.3;
    this.goal = null;
    this.goalItem = null;
    this.target = null;
    this.seenFor = 0;
    this.lastSeen = null;
    this.strafeDir = rand() < 0.5 ? -1 : 1;
    this.strafeTimer = 1;
    this.stuck = { x: player.x, z: player.z, t: 0, count: 0 };
    this.unstickTimer = 0;
    this.unstickYaw = 0;
    this.reaction = 0.6 + rand() * 0.6;
    this.aimSkill = 0.9 + rand() * 0.9;
    this.burst = 0; // verbleibende Schusszeit der aktuellen Salve
    this.pause = 0; // Feuerpause zwischen Salven
    this.errYaw = 0;
    this.errPitch = 0;
    this.aimYaw = player.yaw;
    this.aimPitch = 0;
    this.useToggle = false;
    this.wantSlot = -1;
    this.wantMove = false;
  }

  onDamaged(attacker) {
    if (!attacker || attacker === this.p || !attacker.alive) return;
    // Auf Angreifer reagieren, wenn kein näheres Ziel vorhanden ist
    if (!this.target || !this.target.alive) {
      this.target = attacker;
      this.seenFor = Math.min(this.seenFor, this.reaction * 0.5);
    }
  }

  think(dt) {
    const p = this.p;
    this.thinkTimer -= dt;
    if (this.thinkTimer <= 0) {
      this.thinkTimer = 0.22 + this.rand() * 0.12;
      this.evaluate();
    }

    let keys = 0;
    let moveX = 0;
    let moveZ = 0;
    let sprint = false;
    let combat = false;
    let fire = false;
    const weapon = WEAPONS[(p.slots[p.active] || p.slots[0]).w];

    // --- Ziel verfolgen und zielen ---
    const t = this.target;
    if (t && t.alive && !t.gliding && !p.gliding) {
      const piv = aimPivot(p, this.aimYaw);
      const dx = t.x - piv.x;
      const dz = t.z - piv.z;
      const dy = t.y + 1.15 - piv.y;
      const horiz = Math.hypot(dx, dz);
      const dist = Math.hypot(horiz, dy);
      const wantYaw = yawTo(dx, dz) + this.errYaw;
      const wantPitch = Math.atan2(dy, horiz) + this.errPitch;
      const dYaw = angleDiff(this.aimYaw, wantYaw);
      const maxTurn = TURN_SPEED * dt;
      this.aimYaw += Math.max(-maxTurn, Math.min(maxTurn, dYaw));
      this.aimPitch += Math.max(-maxTurn, Math.min(maxTurn, wantPitch - this.aimPitch));
      this.seenFor += dt;
      combat = true;

      const pref = PREFERRED_RANGE[weapon.id] ?? 15;
      const hx = t.x - p.x;
      const hz = t.z - p.z;
      const hd = Math.hypot(hx, hz) || 1;
      if (weapon.type === 'melee') {
        moveX = hx / hd;
        moveZ = hz / hd;
        sprint = hd > 4;
      } else {
        let radial = 0;
        if (hd > pref + 6) radial = 1;
        else if (hd < pref - 4) radial = -1;
        this.strafeTimer -= dt;
        if (this.strafeTimer <= 0) {
          this.strafeTimer = 0.8 + this.rand() * 1.6;
          this.strafeDir *= -1;
        }
        moveX = (hx / hd) * radial + (-hz / hd) * this.strafeDir * 0.8;
        moveZ = (hz / hd) * radial + (hx / hd) * this.strafeDir * 0.8;
      }

      const inRange = dist <= (weapon.type === 'melee' ? weapon.range + 0.6 : weapon.range * 0.92);
      const aligned = Math.abs(dYaw) < (weapon.id === 'sniper' ? 0.05 : 0.16);
      if (inRange && aligned && this.seenFor >= this.reaction) {
        // In Salven schießen, dazwischen kurze Pausen (wirkt menschlicher, weniger tödlich)
        if (this.pause > 0) {
          this.pause -= dt;
        } else {
          fire = true;
          this.burst -= dt;
          if (this.burst <= 0) {
            this.burst = 0.4 + this.rand() * 0.8;
            this.pause = 0.35 + this.rand() * 0.7;
          }
        }
      }
    } else {
      this.seenFor = 0;
    }

    // --- Ohne Kampf: zum Ziel (Beute, Zone, Erkundung) laufen ---
    if (!combat && this.goal) {
      const gx = this.goal.x - p.x;
      const gz = this.goal.z - p.z;
      const gd = Math.hypot(gx, gz);
      if (gd < 1.0) {
        this.goal = null;
      } else {
        moveX = gx / gd;
        moveZ = gz / gd;
        sprint = gd > 8;
      }
      // Nahe einer Waffe zum Tauschen: E (USE) als Flanke drücken
      if (this.goalItem && this.goalItem.t === 'weapon' && gd < PICKUP_RANGE * 0.9) {
        this.useToggle = !this.useToggle;
        if (this.useToggle) keys |= KEY.USE;
      }
    }

    // Zone hat Vorrang, wenn man außerhalb steht
    const zone = this.room.zone;
    if (zone && !p.gliding && zone.isOutside(p.x, p.z)) {
      const zx = zone.cx - p.x;
      const zz = zone.cz - p.z;
      const zd = Math.hypot(zx, zz) || 1;
      const w = combat ? 0.7 : 1;
      moveX = moveX * (1 - w) + (zx / zd) * w;
      moveZ = moveZ * (1 - w) + (zz / zd) * w;
      sprint = true;
    }

    // --- Festhängen erkennen ---
    this.wantMove = Math.hypot(moveX, moveZ) > 0.1;
    this.stuck.t += dt;
    if (this.stuck.t > 1.2) {
      const moved = Math.hypot(p.x - this.stuck.x, p.z - this.stuck.z);
      if (this.wantMove && moved < 1.0 && !p.gliding) {
        this.stuck.count++;
        this.unstickTimer = 0.7;
        this.unstickYaw = Math.atan2(moveX, moveZ) + (this.rand() < 0.5 ? 1 : -1) * (Math.PI / 2 + this.rand() * 0.6);
        if (this.stuck.count >= 3) {
          this.goal = null;
          this.goalItem = null;
          this.stuck.count = 0;
        }
      } else if (moved > 2) {
        this.stuck.count = 0;
      }
      this.stuck = { x: p.x, z: p.z, t: 0, count: this.stuck.count };
    }
    if (this.unstickTimer > 0) {
      this.unstickTimer -= dt;
      moveX = Math.sin(this.unstickYaw);
      moveZ = Math.cos(this.unstickYaw);
      keys |= KEY.JUMP;
    }

    // --- Bewegungsrichtung in Tasten relativ zur Blickrichtung umrechnen ---
    let yaw = p.yaw;
    let pitch = 0;
    const ml = Math.hypot(moveX, moveZ);
    if (combat) {
      yaw = this.aimYaw;
      pitch = this.aimPitch;
    } else if (ml > 0.1) {
      const want = yawTo(moveX, moveZ);
      const d = angleDiff(p.yaw, want);
      const maxTurn = TURN_SPEED * dt;
      yaw = p.yaw + Math.max(-maxTurn, Math.min(maxTurn, d));
      this.aimYaw = yaw;
      this.aimPitch = 0;
    }
    if (ml > 0.1) {
      const fx = -Math.sin(yaw);
      const fz = -Math.cos(yaw);
      const rx = Math.cos(yaw);
      const rz = -Math.sin(yaw);
      const f = (moveX * fx + moveZ * fz) / ml;
      const r = (moveX * rx + moveZ * rz) / ml;
      if (f > 0.35) keys |= KEY.FWD;
      if (f < -0.35) keys |= KEY.BACK;
      if (r > 0.35) keys |= KEY.RIGHT;
      if (r < -0.35) keys |= KEY.LEFT;
      if (sprint && f > 0.35 && !combat) keys |= KEY.SPRINT;
    }
    if (fire) keys |= KEY.FIRE;

    const w = this.wantSlot;
    this.wantSlot = -1;
    yaw = ((yaw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    return { k: keys, y: yaw, p: pitch, w };
  }

  evaluate() {
    const p = this.p;
    const room = this.room;
    const world = room.world;
    const zone = room.zone;

    // 1) Sichtbares Ziel suchen (das bisherige Ziel wird bevorzugt)
    let best = null;
    let bestScore = Infinity;
    for (const q of room.players.values()) {
      if (q === p || !q.alive || q.gliding) continue;
      const d = Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z);
      if (d > SIGHT_RANGE) continue;
      if (!hasLineOfSight(world, p.x, p.y + 1.5, p.z, q.x, q.y + 1.2, q.z)) continue;
      let score = d;
      if (q === this.target) score *= 0.6;
      if (score < bestScore) {
        bestScore = score;
        best = q;
      }
    }
    const hasGun = p.slots.some((s) => s && WEAPONS[s.w].type === 'gun' && s.ammo > 0);
    if (best && !hasGun && bestScore > 14) best = null; // Nur mit Klinge: lieber erst Waffe suchen
    if (best !== this.target) this.seenFor = 0;
    if (best) this.lastSeen = { x: best.x, z: best.z };
    this.target = best;

    // Zielfehler neu würfeln (abhängig von Entfernung und Können)
    if (best) {
      const d = Math.hypot(best.x - p.x, best.z - p.z);
      const err = (0.03 + d * 0.0022) * this.aimSkill;
      this.errYaw = (this.rand() - 0.5) * 2 * err;
      this.errPitch = (this.rand() - 0.5) * 2 * err * 0.6;
    }

    // 2) Waffenwahl
    this.chooseWeapon(best ? Math.hypot(best.x - p.x, best.z - p.z) : 25);

    if (best) return;

    // 3) Ziele ohne Kampf
    if (p.gliding) {
      if (!this.goal) {
        const item = this.nearestLoot((it) => it.t === 'weapon', 60);
        this.goal = item ? { x: item.x, z: item.z } : { x: p.x * 0.6, z: p.z * 0.6 };
        this.goalItem = item;
      }
      return;
    }

    if (zone) {
      const tx = zone.to.cx;
      const tz = zone.to.cz;
      const tr = zone.to.r;
      const dTarget = Math.hypot(p.x - tx, p.z - tz);
      const urgent = zone.isOutside(p.x, p.z)
        || (dTarget > tr * 0.9 && (zone.stage === 'shrink' || (zone.stage === 'wait' && zone.timer < 18)));
      if (urgent) {
        const k = tr > 2 ? (tr * 0.45) / Math.max(dTarget, 1) : 0;
        this.goal = { x: tx + (p.x - tx) * k, z: tz + (p.z - tz) * k };
        this.goalItem = null;
        return;
      }
    }

    if (this.goalItem && !room.loot.has(this.goalItem.id)) {
      this.goalItem = null;
      this.goal = null;
    }
    if (this.goal) return;

    const guns = p.slots.filter((s) => s && WEAPONS[s.w].type === 'gun');
    const totalAmmo = guns.reduce((a, s) => a + s.ammo, 0);
    let item = null;
    if (guns.length === 0) item = this.nearestLoot((it) => it.t === 'weapon', 80);
    if (!item && guns.length && totalAmmo < 15) item = this.nearestLoot((it) => it.t === 'ammo' || it.t === 'weapon', 60);
    if (!item && p.hp < MAX_HP * 0.7) item = this.nearestLoot((it) => it.t === 'medkit', 55);
    if (!item && p.armor < 40) item = this.nearestLoot((it) => it.t === 'armor', 45);
    if (!item && guns.length < 2) item = this.nearestLoot((it) => it.t === 'weapon' && !guns.some((g) => g.w === it.w), 45);
    if (!item && guns.length === 2) {
      const worst = Math.min(...guns.map((g) => WEAPONS[g.w].rarity));
      item = this.nearestLoot((it) => it.t === 'weapon' && WEAPONS[it.w].rarity > worst && !guns.some((g) => g.w === it.w), 35);
    }
    if (item) {
      this.goal = { x: item.x, z: item.z };
      this.goalItem = item;
      return;
    }

    // Erkunden: zufälliger Punkt innerhalb der (zukünftigen) Zone
    if (this.lastSeen && this.rand() < 0.5) {
      this.goal = this.lastSeen;
      this.lastSeen = null;
      return;
    }
    const cx = zone ? zone.to.cx : 0;
    const cz = zone ? zone.to.cz : 0;
    // Früh die Umgebung erkunden, statt sofort quer über die Karte zu laufen.
    const local = zone && zone.phase < 2 && zone.stage === 'wait' && zone.timer > 25;
    const r = local ? 75 : zone ? Math.max(4, Math.min(zone.to.r, zone.r) * 0.8) : 60;
    for (let i = 0; i < 10; i++) {
      const a = this.rand() * Math.PI * 2;
      const d = Math.sqrt(this.rand()) * r;
      const x = Math.max(-ARENA_HALF + 5, Math.min(ARENA_HALF - 5, (local ? p.x : cx) + Math.cos(a) * d));
      const z = Math.max(-ARENA_HALF + 5, Math.min(ARENA_HALF - 5, (local ? p.z : cz) + Math.sin(a) * d));
      if (!pointInsideCollider(world, x, z, 1)) {
        this.goal = { x, z };
        this.goalItem = null;
        return;
      }
    }
  }

  chooseWeapon(distance) {
    const p = this.p;
    let bestSlot = 0;
    let bestScore = 0;
    for (let i = 1; i <= 2; i++) {
      const s = p.slots[i];
      if (!s || s.ammo <= 0) continue;
      const W = WEAPONS[s.w];
      // Seltenheit zählt, die passende Entfernung aber mehr: jede Waffe hat ihren Bereich
      let score = W.rarity + 1;
      if (s.w === 'shotgun') score += distance < 8 ? 5 : distance < 14 ? 1 : -4;
      if (s.w === 'smg') score += distance < 18 ? 3 : distance > 30 ? -3 : 0;
      if (s.w === 'rifle') score += distance >= 15 && distance <= 70 ? 2 : 0;
      if (s.w === 'pistol') score += distance >= 25 && distance <= 90 ? 2 : 0;
      if (s.w === 'sniper') score += distance > 35 ? 4 : distance < 12 ? -3 : 0;
      if (score > bestScore) {
        bestScore = score;
        bestSlot = i;
      }
    }
    if (bestSlot !== p.active) this.wantSlot = bestSlot;
  }

  nearestLoot(filter, maxDist) {
    const p = this.p;
    const zone = this.room.zone;
    let best = null;
    let bestD = maxDist * maxDist;
    for (const it of this.room.loot.values()) {
      if (!filter(it)) continue;
      if (zone && zone.stage !== 'wait' && zone.isOutside(it.x, it.z)) continue;
      const dx = it.x - p.x;
      const dz = it.z - p.z;
      const d = dx * dx + dz * dz;
      if (d < bestD) {
        bestD = d;
        best = it;
      }
    }
    return best;
  }
}
