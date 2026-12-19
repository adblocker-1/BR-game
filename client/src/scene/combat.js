// Im Bild (1.51.0): Death Boxes ausgeschiedener Figuren, die Rote Zone (Bombardement) mit Leuchtwand und
// Einschlägen und der Anime-Schnitt des Katana-Hiebs.
import * as THREE from 'three';
import { mesh } from './toon.js';
import { RARITY_COLORS } from '../../../shared/weapons.js';
import { RED_ZONE, redZonePhase } from '../../../shared/combat.js';
import { VIEW_LAYER } from './viewmodel.js';

const TMP = new THREE.Vector3();

// ---------- Death Box ----------

// Kleine Truhe (dunkles Holz, Metallbeschläge) mit leuchtendem Band in der Seltenheit des besten Inhalts
function buildBox(tier) {
  const g = new THREE.Group();
  const body = mesh(new THREE.BoxGeometry(0.9, 0.42, 0.56), '#3a2f3d');
  body.position.y = 0.21;
  g.add(body);
  const lid = mesh(new THREE.BoxGeometry(0.94, 0.14, 0.6), '#4a3c4f');
  lid.position.y = 0.49;
  g.add(lid);
  for (const sx of [-1, 1]) {
    const band = mesh(new THREE.BoxGeometry(0.06, 0.58, 0.62), '#c9a24a', { outline: false });
    band.position.set(sx * 0.3, 0.29, 0);
    g.add(band);
  }
  const glowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(RARITY_COLORS[tier] || RARITY_COLORS[0]).multiplyScalar(1.6), toneMapped: false });
  const glow = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.03, 0.62), glowMat);
  glow.position.y = 0.42;
  g.add(glow);
  // Weicher Lichtschein über der Kiste (von weitem zu sehen)
  const haloMat = new THREE.MeshBasicMaterial({ color: RARITY_COLORS[tier] || RARITY_COLORS[0], transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const halo = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 1.6, 14, 1, true), haloMat);
  halo.position.y = 1.2;
  g.add(halo);
  return { g, glow, glowMat, halo, haloMat };
}

export class DeathBoxView {
  constructor(scene) {
    this.scene = scene;
    this.boxes = new Map(); // ID -> { id, x, y, z, tier, n, name, view }
  }

  // Einträge [ID, x, y, z, Seltenheit, Anzahl, Name]: neu anlegen oder aktualisieren
  upsert(list) {
    for (const [id, x, y, z, tier, n, name] of list) {
      let b = this.boxes.get(id);
      if (b && b.tier !== tier) {
        this.scene.remove(b.view.g);
        b.view = null;
      }
      if (!b) {
        b = { id, x, y, z, tier, n, name, view: null, born: performance.now() };
        this.boxes.set(id, b);
      }
      Object.assign(b, { x, y, z, tier, n, name });
      if (!b.view) {
        b.view = buildBox(tier);
        b.view.g.position.set(x, y, z);
        b.view.g.rotation.y = (id * 2.399) % (Math.PI * 2);
        this.scene.add(b.view.g);
      }
    }
  }

  remove(ids) {
    for (const id of ids) {
      const b = this.boxes.get(id);
      if (!b) continue;
      this.scene.remove(b.view.g);
      this.boxes.delete(id);
    }
  }

  update(time) {
    for (const b of this.boxes.values()) {
      const k = 0.5 + 0.5 * Math.sin(time * 2.4 + b.id);
      b.view.haloMat.opacity = 0.12 + 0.12 * k;
      // Erscheinen: kurz aus dem Boden wachsen
      const age = Math.min(1, (performance.now() - b.born) / 350);
      b.view.g.scale.setScalar(0.4 + 0.6 * age);
    }
  }

  clear() {
    for (const b of this.boxes.values()) this.scene.remove(b.view.g);
    this.boxes.clear();
  }

  dispose() {
    this.clear();
  }
}

// ---------- Rote Zone ----------

function stripeTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, 'rgba(255,60,50,0)');
  g.addColorStop(0.7, 'rgba(255,60,50,0.55)');
  g.addColorStop(1, 'rgba(255,90,70,0.95)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 256);
  // Schräge Warnstreifen
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  for (let i = -4; i < 12; i++) {
    ctx.beginPath();
    ctx.moveTo(0, i * 32);
    ctx.lineTo(64, i * 32 - 32);
    ctx.lineTo(64, i * 32 - 16);
    ctx.lineTo(0, i * 32 + 16);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class RedZoneView {
  constructor(scene) {
    this.scene = scene;
    this.zone = null; // { id, x, z, r, t0, start, end }
    this.tex = stripeTexture();
    this.wallMat = new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    this.wall = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 96, 1, true), this.wallMat);
    this.wall.frustumCulled = false;
    this.wall.visible = false;
    this.ringMat = new THREE.MeshBasicMaterial({ color: '#ff3b30', transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.985, 1, 128), this.ringMat);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.visible = false;
    this.ring.frustumCulled = false;
    scene.add(this.wall, this.ring);
    this.streaks = [];
    this.streakGeo = new THREE.CylinderGeometry(0.08, 0.22, 1, 6, 1, true);
    this.streakGeo.translate(0, 0.5, 0);
    this.streakMat = new THREE.MeshBasicMaterial({ color: '#ffd08a', transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  }

  // Eintrag aus dem Snapshot [ID, x, z, Radius, Ankündigung, Beginn, Ende] oder undefined
  sync(e, world) {
    if (!e) {
      this.zone = null;
      return;
    }
    const [id, x, z, r, t0, start, end] = e;
    if (!this.zone || this.zone.id !== id) {
      // Boden der Mitte (Ring liegt flach knapp darüber; Hügel verdeckt ihn stellenweise, das ist gewollt)
      const y = world ? world.heightAt(x, z) : 0;
      this.zone = { id, x, z, r, t0, start, end, y, isNew: true };
    }
    Object.assign(this.zone, { x, z, r, t0, start, end });
  }

  update(dt, serverT, time) {
    const rz = this.zone;
    const phase = rz ? redZonePhase(rz, serverT) : 2;
    const on = !!rz && phase < 2;
    this.wall.visible = on;
    this.ring.visible = on;
    if (on) {
      // Wand von knapp unter dem Boden der Mitte (Hügel) bis 28 m darüber, unten kräftig, oben ausgeblendet
      const H = 34;
      this.wall.position.set(rz.x, rz.y - 6 + H / 2, rz.z);
      this.wall.scale.set(rz.r, H, rz.r);
      this.ring.position.set(rz.x, rz.y + 0.4, rz.z);
      this.ring.scale.setScalar(rz.r);
      // Vorwarnung: langsames Pulsieren; Beschuss: schnell und kräftig
      const pulse = 0.5 + 0.5 * Math.sin(time * (phase === 0 ? 3 : 9));
      this.wallMat.opacity = phase === 0 ? 0.35 + 0.25 * pulse : 0.6 + 0.35 * pulse;
      this.ringMat.opacity = 0.5 + 0.4 * pulse;
      // Streifen wandern seitlich (senkrecht verschoben würde der Verlauf an den Rand geklemmt und die Wand verschwinden)
      this.tex.offset.x = (time * 0.4) % 1;
      this.tex.repeat.set(Math.max(8, Math.round(rz.r / 3)), 1);
    }
    for (let i = this.streaks.length - 1; i >= 0; i--) {
      const s = this.streaks[i];
      s.t += dt;
      const k = Math.min(1, s.t / s.fall);
      // Leuchtspur fällt vom Himmel bis zum Einschlag, danach verblasst sie
      s.m.position.set(s.x, s.y + (1 - k) * 70, s.z);
      s.m.scale.set(1, 18 * (1 - k * 0.6) + 2, 1);
      s.m.material.opacity = k >= 1 ? Math.max(0, 0.9 - (s.t - s.fall) * 6) : 0.9;
      if (s.t > s.fall + 0.2) {
        this.scene.remove(s.m);
        this.streaks.splice(i, 1);
      }
    }
  }

  // Einschlag: kurze Leuchtspur von oben (der Knall kommt mit dem Effekt), fall = Dauer der Spur
  streak(x, y, z, fall = 0.12) {
    const m = new THREE.Mesh(this.streakGeo, this.streakMat.clone());
    m.frustumCulled = false;
    this.scene.add(m);
    this.streaks.push({ m, x, y, z, t: 0, fall });
  }

  // Liegt (x, z) in der angekündigten oder laufenden Roten Zone?
  contains(x, z, serverT, m = 0) {
    const rz = this.zone;
    if (!rz || redZonePhase(rz, serverT) >= 2) return false;
    return Math.hypot(x - rz.x, z - rz.z) <= rz.r + m;
  }

  marker(serverT) {
    const rz = this.zone;
    if (!rz || redZonePhase(rz, serverT) >= 2) return null;
    return { kind: 'red', x: rz.x, z: rz.z, r: rz.r, active: redZonePhase(rz, serverT) === 1 };
  }

  dispose() {
    this.scene.remove(this.wall, this.ring);
    for (const s of this.streaks) this.scene.remove(s.m);
    this.streaks = [];
  }
}

// ---------- Anime-Schnitt des Katanas ----------

// Halbmondförmiger Schnitt: heller Kern, weicher Rand. Im Bild der Waffenkamera (eigener Hieb) oder in der Welt
// vor der Figur (andere Figuren).
function slashTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.translate(128, 128);
  for (const [w, col] of [[26, 'rgba(140,220,255,0.35)'], [14, 'rgba(200,245,255,0.75)'], [5, 'rgba(255,255,255,1)']]) {
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, 96, -Math.PI * 0.95, -Math.PI * 0.05);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

let slashTex = null;
export class Slashes {
  constructor(scene, camera) {
    this.scene = scene;
    this.camera = camera;
    this.list = [];
    this.geo = new THREE.PlaneGeometry(1, 1);
  }

  material() {
    if (!slashTex) slashTex = slashTexture();
    return new THREE.MeshBasicMaterial({ map: slashTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });
  }

  // Eigener Hieb: vor der Kamera auf der Ebene der Waffenkamera, schräg von rechts oben nach links unten
  own() {
    const m = new THREE.Mesh(this.geo, this.material());
    m.layers.set(VIEW_LAYER);
    m.frustumCulled = false;
    m.renderOrder = 10;
    m.position.set(0.02, -0.04, -0.62);
    m.rotation.set(0, 0, -0.55);
    m.scale.setScalar(0.85);
    this.camera.add(m);
    this.list.push({ m, t: 0, life: 0.22, own: true, base: 0.85 });
  }

  // Hieb einer anderen Figur: in der Welt vor ihr auf Brusthöhe
  at(pos, yaw) {
    const m = new THREE.Mesh(this.geo, this.material());
    m.frustumCulled = false;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    m.position.set(pos.x + fx * 1.1, pos.y + 1.2, pos.z + fz * 1.1);
    m.rotation.set(0, yaw, -0.5);
    m.scale.setScalar(2.2);
    this.scene.add(m);
    this.list.push({ m, t: 0, life: 0.28, own: false, base: 2.2 });
  }

  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const s = this.list[i];
      s.t += dt;
      const k = s.t / s.life;
      s.m.material.opacity = Math.max(0, 1 - k * k);
      s.m.scale.setScalar(s.base * (0.8 + 0.35 * k));
      if (k >= 1) {
        s.m.parent?.remove(s.m);
        s.m.material.dispose();
        this.list.splice(i, 1);
      }
    }
  }

  dispose() {
    for (const s of this.list) {
      s.m.parent?.remove(s.m);
      s.m.material.dispose();
    }
    this.list = [];
  }
}

export { RED_ZONE, TMP };
