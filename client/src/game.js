// Spielansicht: Three.js-Szene, Client-Vorhersage mit Server-Abgleich, Interpolation, Kamera, Effekte.
import * as THREE from 'three';
import { createWorld, stepPlayer, aimPivot, aimDirection, raycastWorld } from '../../shared/world.js';
import { TICK_DT, FLAG, PICKUP_RANGE, KEY, MAX_PITCH } from '../../shared/constants.js';
import { WEAPONS, WEAPON_IDS } from '../../shared/weapons.js';
import { buildWorldMesh, buildSky } from './scene/worldMesh.js';
import { CharacterModel } from './scene/characters.js';
import { Effects, createZoneMesh, createLootMesh, disposeObject } from './scene/effects.js';

const INTERP_DELAY = 0.15; // Sekunden Puffer für die Interpolation fremder Spieler
const CAM_DIST = 4.2;
const TWO_PI = Math.PI * 2;

function lerpAngle(a, b, t) {
  let d = (b - a) % TWO_PI;
  if (d > Math.PI) d -= TWO_PI;
  if (d < -Math.PI) d += TWO_PI;
  return a + d * t;
}

export class Game {
  constructor({ canvas, input, net, hud, sfx, minimap }) {
    this.canvas = canvas;
    this.input = input;
    this.net = net;
    this.hud = hud;
    this.sfx = sfx;
    this.minimap = minimap;
    this.active = false;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog('#ffd9ea', 140, 520);
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.1, 2000);
    this.camera.rotation.order = 'YXZ';

    const hemi = new THREE.HemisphereLight('#dff1ff', '#8a7a6a', 1.6);
    this.scene.add(hemi);
    this.sun = new THREE.DirectionalLight('#fff3e0', 2.4);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -45;
    sc.right = 45;
    sc.top = 45;
    sc.bottom = -45;
    sc.near = 1;
    sc.far = 260;
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);
    this.scene.add(buildSky());
    this.effects = new Effects(this.scene);

    this.tmpV = new THREE.Vector3();
    this.tmpV2 = new THREE.Vector3();
    this.last = performance.now();
    this.time = 0;

    window.addEventListener('resize', () => this.resize());
    this.resize();
    input.on('click', () => this.onClick());
    requestAnimationFrame((t) => this.frame(t));
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  // ---------- Partie starten/beenden ----------

  start(data) {
    this.cleanup();
    this.myId = data.you;
    this.mode = data.mode;
    this.roster = data.players;
    this.world = createWorld(data.seed);
    this.worldGroup = buildWorldMesh(this.world);
    this.scene.add(this.worldGroup);
    this.boundary = this.worldGroup.getObjectByName('boundary');
    this.zoneMesh = createZoneMesh();
    this.scene.add(this.zoneMesh.wall);
    this.zone = data.zone;
    this.aliveCount = data.players.length;
    this.total = data.players.length;

    this.players = new Map();
    for (const p of data.players) {
      const model = new CharacterModel(p.character, { name: p.name, isBot: p.bot, nameTag: p.id !== this.myId });
      this.scene.add(model.root);
      this.players.set(p.id, {
        ...p, model, alive: true, kills: 0, hp: 100, armor: 0, flags: FLAG.ALIVE | FLAG.GLIDING,
        pos: new THREE.Vector3(0, -100, 0), prev: new THREE.Vector3(0, -100, 0), yaw: 0, pitch: 0,
        weapon: 0, speed: 0, deadAt: 0, seen: false,
      });
    }
    this.loot = new Map();
    for (const it of data.loot) this.addLoot(it);

    this.snapshots = [];
    this.timeOffset = null;
    this.local = null;
    this.smooth = new THREE.Vector3();
    this.pending = [];
    this.seq = 0;
    this.inputAcc = 0;
    this.me = null;
    this.myAlive = true;
    this.ended = false;
    this.spectateId = null;
    this.killerId = 0;
    this.localCd = 0;
    this.predictedAmmo = 0;
    this.activeSlot = 0;
    this.lastHp = 100;
    this.lastLootCount = 0;
    this.minimap.setWorld(this.world);
    this.active = true;
    this.input.enabled = true;
  }

  stop() {
    this.active = false;
    this.input.enabled = false;
    this.input.exitLock();
    this.cleanup();
  }

  cleanup() {
    if (this.players) for (const p of this.players.values()) p.model.dispose();
    if (this.loot) for (const l of this.loot.values()) disposeObject(l.mesh);
    if (this.worldGroup) disposeObject(this.worldGroup);
    if (this.zoneMesh) this.zoneMesh.wall.removeFromParent();
    this.effects.clear();
    this.players = null;
    this.loot = null;
    this.worldGroup = null;
    this.zoneMesh = null;
    this.world = null;
  }

  addLoot(it) {
    if (this.loot.has(it.i)) return;
    const mesh = createLootMesh(it);
    this.scene.add(mesh);
    this.loot.set(it.i, { data: it, mesh });
  }

  removeLoot(id) {
    const l = this.loot.get(id);
    if (!l) return;
    disposeObject(l.mesh);
    this.loot.delete(id);
  }

  // ---------- Netzwerkereignisse ----------

  onState(common, me) {
    if (!this.active || !this.world) return;
    const off = common.t - performance.now() / 1000;
    if (this.timeOffset === null || Math.abs(off - this.timeOffset) > 1) this.timeOffset = off;
    else this.timeOffset += (off - this.timeOffset) * 0.05;

    const map = new Map();
    for (const arr of common.p) map.set(arr[0], arr);
    this.snapshots.push({ t: common.t, players: map });
    if (this.snapshots.length > 40) this.snapshots.shift();
    this.zone = common.z;
    this.aliveCount = common.a;

    for (const arr of common.p) {
      const p = this.players.get(arr[0]);
      if (!p) continue;
      const wasAlive = p.alive;
      p.alive = (arr[8] & FLAG.ALIVE) !== 0;
      p.hp = arr[6];
      p.armor = arr[7];
      p.kills = arr[10];
      if (wasAlive && !p.alive) p.deadAt = this.time;
    }

    if (common.la) for (const it of common.la) this.addLoot(it);
    if (common.lr) for (const id of common.lr) this.removeLoot(id);
    if (common.fx) for (const f of common.fx) this.handleFx(f);
    if (me) this.reconcile(me);
  }

  reconcile(me) {
    const prevMe = this.me;
    this.me = me;
    this.predictedAmmo = me.sl[me.ac] ? me.sl[me.ac][1] : 0;
    this.activeSlot = me.ac;
    if (prevMe) {
      const countAmmo = (m) => m.sl.reduce((a, s) => a + (s ? s[1] : 0), 0);
      if (me.hp > prevMe.hp || me.ar > prevMe.ar || countAmmo(me) > countAmmo(prevMe) || me.sl.filter(Boolean).length > prevMe.sl.filter(Boolean).length) this.sfx.pickup();
    }
    if (!this.local) {
      this.local = { x: me.x, y: me.y, z: me.z, vy: me.vy, onGround: !!me.g, gliding: !!me.gl };
      this.input.yaw = Math.atan2(me.x, me.z);
      this.input.pitch = -0.25;
      return;
    }
    const L = this.local;
    const bx = L.x;
    const by = L.y;
    const bz = L.z;
    L.x = me.x;
    L.y = me.y;
    L.z = me.z;
    L.vy = me.vy;
    L.onGround = !!me.g;
    L.gliding = !!me.gl;
    this.pending = this.pending.filter((p) => p.s > me.s);
    if (this.myAlive) for (const p of this.pending) stepPlayer(this.world, L, p.k, p.y, TICK_DT);
    this.smooth.x += bx - L.x;
    this.smooth.y += by - L.y;
    this.smooth.z += bz - L.z;
    if (this.smooth.length() > 5) this.smooth.set(0, 0, 0);
  }

  handleFx(f) {
    if (f.k === 't') {
      const p = this.players.get(f.s);
      const to = this.tmpV2.set(f.b[0], f.b[1], f.b[2]).clone();
      if (f.h === 2) this.effects.impact(to, '#fff2b0', 4);
      if (f.s === this.myId || !p) return; // eigene Schüsse wurden bereits lokal dargestellt
      const from = p.model.muzzleWorldPosition(new THREE.Vector3());
      const id = WEAPON_IDS[f.w];
      this.effects.tracer(from, to, id === 'sniper' ? '#c9a2ff' : '#fff1a8');
      this.effects.muzzle(from);
      p.model.recoil();
      const d = from.distanceTo(this.camera.position);
      this.sfx.shot(id, Math.max(0, 1 - d / 90) * 0.8);
    } else if (f.k === 'm') {
      const p = this.players.get(f.s);
      if (p && f.s !== this.myId) {
        p.model.swing();
        const d = p.pos.distanceTo(this.camera.position);
        this.sfx.shot('blade', Math.max(0, 1 - d / 40));
      }
    } else if (f.k === 'h') {
      const v = this.players.get(f.v);
      if (v) {
        v.model.flashHit();
        this.effects.impact(this.tmpV.copy(v.pos).add(new THREE.Vector3(0, 1.2, 0)), '#ff5c8a', 5);
      }
      if (f.v === this.myId) {
        this.hud.damageFlash();
        this.sfx.hurt();
      }
      if (f.a === this.myId && v) {
        this.hud.hitmarker(!!f.hs);
        this.sfx.hit(!!f.hs);
        const sp = this.tmpV.copy(v.pos).add(new THREE.Vector3((Math.random() - 0.5) * 0.6, 2.1, 0)).project(this.camera);
        if (sp.z < 1) this.hud.damageNumber((sp.x * 0.5 + 0.5) * window.innerWidth, (-sp.y * 0.5 + 0.5) * window.innerHeight, f.d, !!f.hs);
      }
    }
  }

  onFeed(feed) {
    if (!this.active) return;
    if (feed.victimId === this.myId) this.killerId = feed.killerId;
    if (this.spectateId === feed.victimId) this.spectateId = feed.killerId && this.players.get(feed.killerId)?.alive ? feed.killerId : null;
  }

  onEliminated() {
    this.myAlive = false;
    this.input.mouseDown = false;
    this.sfx.eliminated();
    const killer = this.players.get(this.killerId);
    this.spectateId = killer && killer.alive ? killer.id : null;
  }

  onMatchEnd() {
    this.ended = true;
    this.input.exitLock();
  }

  onClick() {
    if (!this.active || this.ended) return;
    if (!this.myAlive) this.nextSpectate();
  }

  nextSpectate() {
    const alive = [...this.players.values()].filter((p) => p.alive && p.id !== this.myId);
    if (!alive.length) return;
    const idx = alive.findIndex((p) => p.id === this.spectateId);
    this.spectateId = alive[(idx + 1) % alive.length].id;
  }

  // ---------- Eingabe (feste 30 Hz, identisch zur Serverschrittweite) ----------

  tickInput() {
    const canControl = this.myAlive && !this.ended && this.input.locked;
    const k = this.input.sample();
    const keys = canControl ? k : 0;
    let w = this.input.takeSlotRequest(this.activeSlot, this.me ? this.me.sl : null);
    if (w >= 0 && this.me && !this.me.sl[w]) w = -1;
    if (w >= 0 && w !== this.activeSlot) {
      this.activeSlot = w;
      this.predictedAmmo = this.me.sl[w] ? this.me.sl[w][1] : 0;
    }
    const yaw = ((this.input.yaw % TWO_PI) + TWO_PI) % TWO_PI;
    const inp = { s: ++this.seq, k: keys, y: yaw, p: Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.input.pitch)), w };
    this.net.sendInput(inp);
    if (this.local && this.myAlive && !this.ended) {
      stepPlayer(this.world, this.local, keys, yaw, TICK_DT);
      this.pending.push({ s: inp.s, k: keys, y: yaw });
      if (this.pending.length > 120) this.pending.shift();
      this.predictFire(keys);
    }
  }

  predictFire(keys) {
    this.localCd = Math.max(0, this.localCd - TICK_DT);
    if (!(keys & KEY.FIRE) || this.local.gliding || this.localCd > 0 || !this.me) return;
    const slot = this.me.sl[this.activeSlot];
    if (!slot) return;
    const id = WEAPON_IDS[slot[0]];
    const W = WEAPONS[id];
    const me = this.players.get(this.myId);
    if (W.type === 'melee') {
      this.localCd = W.cooldown;
      me?.model.swing();
      this.sfx.shot('blade');
      return;
    }
    if (this.predictedAmmo <= 0) {
      this.localCd = 0.25;
      this.hud.toast('Keine Munition – Munition aufsammeln oder Waffe wechseln (1/2/3)');
      return;
    }
    this.predictedAmmo--;
    this.localCd = W.cooldown;
    const piv = aimPivot(this.local, this.input.yaw);
    const dir = aimDirection(this.input.yaw, this.input.pitch);
    let t = raycastWorld(this.world, piv.x, piv.y, piv.z, dir.x, dir.y, dir.z, W.range);
    if (t === Infinity) t = W.range;
    const to = new THREE.Vector3(piv.x + dir.x * t, piv.y + dir.y * t, piv.z + dir.z * t);
    if (me) {
      const from = me.model.muzzleWorldPosition(new THREE.Vector3());
      this.effects.tracer(from, to, id === 'sniper' ? '#c9a2ff' : '#fff1a8');
      this.effects.muzzle(from);
      me.model.recoil();
    }
    this.sfx.shot(id);
  }

  // ---------- Darstellung ----------

  frame(now) {
    requestAnimationFrame((t) => this.frame(t));
    const dt = Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    if (!this.active || !this.world) return;
    this.time += dt;

    this.inputAcc = Math.min(this.inputAcc + dt, 0.25);
    while (this.inputAcc >= TICK_DT) {
      this.inputAcc -= TICK_DT;
      this.tickInput();
    }
    this.smooth.multiplyScalar(Math.exp(-12 * dt));

    this.updatePlayers(dt);
    this.updateCamera(dt);
    this.updateWorldFx(dt);
    this.updateHud();
    this.renderer.render(this.scene, this.camera);
  }

  interpolated(id, renderT) {
    const snaps = this.snapshots;
    if (!snaps.length) return null;
    let a = snaps[0];
    let b = snaps[0];
    if (renderT >= snaps[snaps.length - 1].t) {
      a = b = snaps[snaps.length - 1];
    } else {
      for (let i = snaps.length - 1; i >= 0; i--) {
        if (snaps[i].t <= renderT) {
          a = snaps[i];
          b = snaps[i + 1] || snaps[i];
          break;
        }
      }
    }
    const pa = a.players.get(id);
    const pb = b.players.get(id) || pa;
    if (!pa) return null;
    const k = b.t > a.t ? Math.max(0, Math.min(1, (renderT - a.t) / (b.t - a.t))) : 1;
    return {
      x: pa[1] + (pb[1] - pa[1]) * k,
      y: pa[2] + (pb[2] - pa[2]) * k,
      z: pa[3] + (pb[3] - pa[3]) * k,
      yaw: lerpAngle(pa[4], pb[4], k),
      pitch: pa[5] + (pb[5] - pa[5]) * k,
      flags: pb[8],
      weapon: pb[9],
    };
  }

  updatePlayers(dt) {
    const renderT = performance.now() / 1000 + (this.timeOffset ?? 0) - INTERP_DELAY;
    for (const p of this.players.values()) {
      const m = p.model;
      let gliding;
      let grounded;
      let sprint;
      if (p.id === this.myId && this.local && this.myAlive) {
        p.pos.set(this.local.x + this.smooth.x, this.local.y + this.smooth.y, this.local.z + this.smooth.z);
        p.yaw = this.input.yaw;
        p.pitch = this.input.pitch;
        gliding = this.local.gliding;
        grounded = this.local.onGround;
        sprint = !!this.local.sprinting;
        const slot = this.me?.sl[this.activeSlot];
        p.weapon = slot ? slot[0] : 0;
        p.seen = true;
      } else {
        const s = this.interpolated(p.id, renderT);
        if (!s) {
          m.root.visible = false;
          continue;
        }
        if (!p.seen) {
          p.prev.set(s.x, s.y, s.z);
          p.seen = true;
        }
        p.pos.set(s.x, s.y, s.z);
        p.yaw = s.yaw;
        p.pitch = s.pitch;
        p.weapon = s.weapon;
        gliding = (s.flags & FLAG.GLIDING) !== 0;
        grounded = (s.flags & FLAG.GROUND) !== 0;
        sprint = (s.flags & FLAG.SPRINT) !== 0;
      }
      const v = Math.hypot(p.pos.x - p.prev.x, p.pos.z - p.prev.z) / Math.max(dt, 1e-3);
      p.speed += (Math.min(v, 15) - p.speed) * Math.min(1, dt * 10);
      p.prev.copy(p.pos);
      m.root.visible = p.alive || this.time - p.deadAt < 6;
      m.root.position.copy(p.pos);
      m.root.rotation.y = p.yaw;
      m.setWeapon(p.weapon);
      // Eigene Figur bei sehr naher Kamera ausblenden (z. B. an Wänden)
      if (p.id === this.myId) m.root.visible = m.root.visible && this.camDist > 1.0;
      m.update(dt, { speed: p.speed, grounded, gliding, alive: p.alive, pitch: p.pitch, sprint });
      if (m.nameTag) {
        const d = p.pos.distanceTo(this.camera.position);
        m.nameTag.visible = p.alive && d < 45;
      }
    }
  }

  updateCamera(dt) {
    let target = null;
    let gliding = false;
    if (this.myAlive) {
      const me = this.players.get(this.myId);
      if (me && this.local) {
        target = me.pos;
        gliding = this.local.gliding;
      }
    } else {
      const s = this.players.get(this.spectateId);
      if (s && s.alive) target = s.pos;
      else {
        const me = this.players.get(this.myId);
        target = me ? me.pos : null;
      }
    }
    if (!target) {
      this.camera.position.set(0, 90, 120);
      this.camera.lookAt(0, 0, 0);
      this.camDist = 99;
      return;
    }
    const yaw = this.input.yaw;
    const pitch = this.input.pitch;
    const piv = aimPivot(target, yaw);
    const dir = aimDirection(yaw, pitch);
    let dist = gliding ? 7.5 : this.myAlive ? CAM_DIST : 6;
    const t = raycastWorld(this.world, piv.x, piv.y, piv.z, -dir.x, -dir.y, -dir.z, dist + 0.3);
    if (t !== Infinity) dist = Math.max(0.4, t - 0.3);
    this.camDist = dist;
    this.camera.position.set(piv.x - dir.x * dist, piv.y - dir.y * dist, piv.z - dir.z * dist);
    this.camera.rotation.set(pitch, yaw, 0, 'YXZ');
    this.sun.position.set(target.x - 60, target.y + 110, target.z - 50);
    this.sun.target.position.copy(target);
  }

  updateWorldFx(dt) {
    this.effects.update(dt, this.camera.position, this.time);
    if (this.boundary?.userData.material) this.boundary.userData.material.uniforms.uTime.value = this.time;
    if (this.zone && this.zoneMesh) {
      const w = this.zoneMesh.wall;
      w.visible = this.zone.r > 0.3;
      w.position.set(this.zone.cx, 40, this.zone.cz);
      w.scale.set(Math.max(0.3, this.zone.r), 1, Math.max(0.3, this.zone.r));
      this.zoneMesh.material.uniforms.uTime.value = this.time;
    }
    for (const l of this.loot.values()) {
      const u = l.mesh.userData;
      u.holder.rotation.y += dt * 1.6;
      u.holder.position.y = 0.7 + Math.sin(this.time * 2.2 + u.phase) * 0.12;
    }
  }

  updateHud() {
    const me = this.me;
    const hud = this.hud;
    const selfP = this.players.get(this.myId);
    if (me) {
      hud.setHealth(me.hp, me.ar);
      hud.setSlots(me.sl, this.activeSlot, this.predictedAmmo);
      if (me.hp < this.lastHp && me.out) hud.damageFlash(0.35);
      this.lastHp = me.hp;
      hud.setOutside(!!me.out && this.myAlive, this.zone?.dps ?? 0);
    }
    hud.setZone(this.zone);
    hud.setAlive(this.aliveCount, this.total, selfP ? selfP.kills : 0);

    // Hinweis zum Aufnehmen von Waffen
    let prompt = null;
    if (this.myAlive && this.local && !this.local.gliding && me) {
      let best = null;
      let bestD = (PICKUP_RANGE + 0.2) ** 2;
      for (const l of this.loot.values()) {
        if (l.data.t !== 'weapon') continue;
        const dx = l.data.x - this.local.x;
        const dz = l.data.z - this.local.z;
        const d = dx * dx + dz * dz;
        if (d < bestD) {
          bestD = d;
          best = l.data;
        }
      }
      if (best) {
        const W = WEAPONS[best.w];
        const has = me.sl.some((s) => s && WEAPON_IDS[s[0]] === best.w);
        const full = me.sl[1] && me.sl[2];
        prompt = has ? `${W.name}: Munition wird automatisch aufgenommen`
          : full ? `[E] ${W.name} aufnehmen (tauscht ${WEAPONS[WEAPON_IDS[(me.sl[this.activeSlot >= 1 ? this.activeSlot : 1] || [0])[0]]].name})`
            : `[E] ${W.name} aufnehmen`;
      }
    }
    hud.setPrompt(prompt);

    if (!this.myAlive && !this.ended) {
      const s = this.players.get(this.spectateId);
      hud.setSpectate(s && s.alive ? `Du schaust ${s.name} zu · Klick: nächster Spieler` : 'Zuschauermodus');
    } else {
      hud.setSpectate(null);
    }

    if (hud.scoreboardVisible) {
      hud.renderScoreboard([...this.players.values()].map((p) => ({ id: p.id, name: p.name, bot: p.bot, alive: p.alive, kills: p.kills })), this.myId);
    }

    this.minimap.draw(selfP && this.myAlive ? { x: selfP.pos.x, z: selfP.pos.z } : null, this.input.yaw, this.zone);
  }
}
