// Prozedurale, anime-inspirierte Spielfiguren (erwachsene Proportionen, nicht sexualisiert).
import * as THREE from 'three';
import { mesh, addOutline, toon, canvasTexture } from './toon.js';
import { createWeaponMesh } from './weapons.js';
import { getCharacter } from '../../../shared/characters.js';
import { WEAPON_IDS } from '../../../shared/weapons.js';

const eyeTextureCache = new Map();

function eyeTexture(irisColor, feminine, mirrored) {
  const key = `${irisColor}|${feminine}|${mirrored}`;
  if (eyeTextureCache.has(key)) return eyeTextureCache.get(key);
  const tex = canvasTexture(128, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    if (mirrored) {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    // Augenweiß
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(64, 70, 42, 50, 0, 0, Math.PI * 2);
    ctx.fill();
    // Iris mit Verlauf
    const grad = ctx.createLinearGradient(0, 30, 0, 120);
    grad.addColorStop(0, '#1b1530');
    grad.addColorStop(0.45, irisColor);
    grad.addColorStop(1, '#ffffff');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(66, 76, 30, 42, 0, 0, Math.PI * 2);
    ctx.fill();
    // Pupille
    ctx.fillStyle = '#120c1e';
    ctx.beginPath();
    ctx.ellipse(66, 74, 13, 20, 0, 0, Math.PI * 2);
    ctx.fill();
    // Glanzlichter
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(52, 56, 10, 13, -0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(80, 98, 5, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    // Oberlid / Wimpernlinie
    ctx.strokeStyle = '#1b1226';
    ctx.lineCap = 'round';
    ctx.lineWidth = feminine ? 13 : 10;
    ctx.beginPath();
    ctx.ellipse(64, 72, 46, 52, 0, Math.PI * 1.08, Math.PI * 1.92);
    ctx.stroke();
    if (feminine) {
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(108, 50);
      ctx.lineTo(122, 38);
      ctx.stroke();
    }
  });
  eyeTextureCache.set(key, tex);
  return tex;
}

function capsule(r, len) {
  return new THREE.CapsuleGeometry(r, len, 4, 10);
}

/**
 * Eine Spielfigur mit Gelenken (Hüfte, Knie, Schulter, Ellbogen, Kopf) und einfacher prozeduraler Animation.
 */
export class CharacterModel {
  constructor(characterId, { name = '', isBot = false, nameTag = true } = {}) {
    this.def = getCharacter(characterId);
    const c = this.def.colors;
    const fem = this.def.gender === 'f';
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);
    const scale = fem ? 0.97 : 1.0;
    this.body.scale.setScalar(scale);

    // ---------- Beine ----------
    this.legs = [];
    for (const side of [-1, 1]) {
      const hip = new THREE.Group();
      hip.position.set(side * 0.11, 0.92, 0);
      const thigh = mesh(capsule(0.085, 0.3), c.pants);
      thigh.position.y = -0.22;
      hip.add(thigh);
      const knee = new THREE.Group();
      knee.position.y = -0.45;
      hip.add(knee);
      const shin = mesh(capsule(0.075, 0.3), c.pants);
      shin.position.y = -0.2;
      knee.add(shin);
      const shoe = mesh(new THREE.BoxGeometry(0.13, 0.09, 0.26), c.shoes);
      shoe.position.set(0, -0.42, -0.04);
      knee.add(shoe);
      this.body.add(hip);
      this.legs.push({ hip, knee });
    }
    const pelvis = mesh(new THREE.CylinderGeometry(0.17, 0.16, 0.2, 14), c.pants);
    pelvis.position.y = 0.95;
    pelvis.scale.z = 0.75;
    this.body.add(pelvis);

    // ---------- Oberkörper ----------
    this.torso = new THREE.Group();
    this.torso.position.y = 0.98;
    this.body.add(this.torso);
    const shoulderR = fem ? 0.185 : 0.21;
    const chest = mesh(new THREE.CylinderGeometry(shoulderR, 0.165, 0.5, 14), c.top);
    chest.position.y = 0.25;
    chest.scale.z = 0.72;
    this.torso.add(chest);
    // Kragen und Akzente
    const collar = mesh(new THREE.TorusGeometry(0.1, 0.03, 8, 16), c.accent, { outline: 1.15 });
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.5;
    this.torso.add(collar);
    const stripe = mesh(new THREE.BoxGeometry(0.05, 0.42, 0.02), c.accent, { outline: false });
    stripe.position.set(0, 0.24, -0.125);
    this.torso.add(stripe);
    const belt = mesh(new THREE.CylinderGeometry(0.168, 0.168, 0.05, 14), '#2a2233', { outline: false });
    belt.position.y = 0.02;
    belt.scale.z = 0.76;
    this.torso.add(belt);

    this.coatTail = null;
    if (this.def.outfit === 'coat') {
      const tailMat = toon(c.top, { side: THREE.DoubleSide });
      const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.27, 0.6, 14, 1, true), tailMat);
      tail.castShadow = true;
      addOutline(tail, 1.04);
      tail.position.y = -0.25;
      tail.scale.z = 0.8;
      this.torso.add(tail);
      this.coatTail = tail;
    } else if (this.def.outfit === 'hoodie') {
      const hood = mesh(new THREE.SphereGeometry(0.15, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), c.top);
      hood.position.set(0, 0.5, 0.11);
      hood.rotation.x = Math.PI / 2.4;
      this.torso.add(hood);
      const pocket = mesh(new THREE.BoxGeometry(0.22, 0.1, 0.03), c.top, { outline: 1.1 });
      pocket.position.set(0, 0.1, -0.12);
      this.torso.add(pocket);
    } else {
      const lapelL = mesh(new THREE.BoxGeometry(0.06, 0.3, 0.02), c.accent, { outline: false });
      lapelL.position.set(-0.06, 0.32, -0.128);
      lapelL.rotation.z = 0.2;
      const lapelR = lapelL.clone();
      lapelR.position.x = 0.06;
      lapelR.rotation.z = -0.2;
      this.torso.add(lapelL, lapelR);
    }

    // ---------- Arme ----------
    this.arms = [];
    for (const side of [-1, 1]) {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * (shoulderR + 0.035), 0.45, 0);
      const pad = mesh(new THREE.SphereGeometry(0.075, 10, 8), c.top);
      shoulder.add(pad);
      const upper = mesh(capsule(0.06, 0.2), c.top);
      upper.position.y = -0.15;
      shoulder.add(upper);
      const elbow = new THREE.Group();
      elbow.position.y = -0.3;
      shoulder.add(elbow);
      const fore = mesh(capsule(0.055, 0.18), c.top);
      fore.position.y = -0.12;
      elbow.add(fore);
      const cuff = mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.04, 10), c.accent, { outline: false });
      cuff.position.y = -0.23;
      elbow.add(cuff);
      const hand = mesh(new THREE.SphereGeometry(0.055, 10, 8), c.skin);
      hand.position.y = -0.29;
      elbow.add(hand);
      this.torso.add(shoulder);
      this.arms.push({ shoulder, elbow, hand });
    }
    this.weaponMount = new THREE.Group();
    this.weaponMount.position.y = -0.3;
    this.weaponMount.rotation.x = -Math.PI / 2;
    this.arms[1].elbow.add(this.weaponMount);
    this.weaponMeshes = new Map();
    this.currentWeapon = -1;

    // ---------- Kopf ----------
    const neck = mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.12, 10), c.skin, { outline: false });
    neck.position.y = 0.55;
    this.torso.add(neck);
    this.head = new THREE.Group();
    this.head.position.y = 0.64;
    this.torso.add(this.head);
    const skull = mesh(new THREE.SphereGeometry(0.14, 20, 16), c.skin, { outline: 1.06 });
    skull.scale.set(1, 1.1, 1);
    skull.position.y = 0.12;
    this.head.add(skull);
    // Kinn (leicht spitz, typisch Anime)
    const chin = mesh(new THREE.ConeGeometry(0.1, 0.12, 12), c.skin, { outline: false });
    chin.rotation.x = Math.PI;
    chin.position.set(0, 0.0, -0.02);
    this.head.add(chin);
    for (const side of [-1, 1]) {
      const ear = mesh(new THREE.SphereGeometry(0.03, 8, 6), c.skin, { outline: false });
      ear.position.set(side * 0.138, 0.1, 0.0);
      ear.scale.set(0.6, 1, 1);
      this.head.add(ear);
      const eye = new THREE.Mesh(
        new THREE.PlaneGeometry(0.075, 0.085),
        new THREE.MeshBasicMaterial({ map: eyeTexture(c.eyes, fem, side > 0), transparent: true, depthWrite: false }),
      );
      eye.position.set(side * 0.052, 0.1, -0.133);
      eye.rotation.y = Math.PI + side * -0.38;
      eye.renderOrder = 2;
      this.head.add(eye);
      const brow = mesh(new THREE.BoxGeometry(0.055, 0.011, 0.01), c.hair, { outline: false });
      brow.position.set(side * 0.055, 0.165, -0.13);
      brow.rotation.z = side * (fem ? -0.12 : 0.12);
      brow.rotation.y = side * -0.35;
      this.head.add(brow);
    }
    const mouth = mesh(new THREE.BoxGeometry(0.03, 0.006, 0.006), '#9c3d4f', { outline: false });
    mouth.position.set(0, 0.025, -0.128);
    this.head.add(mouth);

    this.buildHair(c, fem);

    // ---------- Gleitschirm ----------
    this.glider = new THREE.Group();
    const canopyMat = toon(c.accent, { side: THREE.DoubleSide });
    // Bogenförmiger Schirm über dem Kopf (Zylinderausschnitt, Achse entlang der Blickrichtung)
    const canopy = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 1.4, 24, 1, true, Math.PI - 1.1, 2.2), canopyMat);
    canopy.rotation.x = Math.PI / 2;
    canopy.position.y = 1.5;
    addOutline(canopy, 1.02);
    this.glider.add(canopy);
    const stripeMat = toon(c.top, { side: THREE.DoubleSide });
    const canopyStripe = new THREE.Mesh(new THREE.CylinderGeometry(1.52, 1.52, 0.4, 24, 1, true, Math.PI - 1.1, 2.2), stripeMat);
    canopyStripe.rotation.copy(canopy.rotation);
    canopyStripe.position.copy(canopy.position);
    this.glider.add(canopyStripe);
    const lineMat = new THREE.LineBasicMaterial({ color: 0x2a2236 });
    const pts = [];
    for (const sx of [-1, 1]) {
      pts.push(new THREE.Vector3(sx * 0.25, 1.45, 0), new THREE.Vector3(sx * 1.33, 2.2, 0));
      pts.push(new THREE.Vector3(sx * 0.25, 1.45, 0), new THREE.Vector3(sx * 0.6, 2.85, 0));
    }
    this.glider.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), lineMat));
    this.glider.position.y = 0.3;
    this.glider.visible = false;
    this.root.add(this.glider);

    // ---------- Namensschild ----------
    this.nameTag = null;
    if (nameTag && name) {
      const tex = canvasTexture(256, 64, (ctx, w, h) => {
        ctx.font = 'bold 30px "Segoe UI", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 6;
        ctx.strokeStyle = 'rgba(20,12,36,0.9)';
        const label = isBot ? `${name} · KI` : name;
        ctx.strokeText(label, w / 2, h / 2);
        ctx.fillStyle = isBot ? '#d9d4ff' : '#fff3a8';
        ctx.fillText(label, w / 2, h / 2);
      });
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
      sprite.scale.set(1.8, 0.45, 1);
      sprite.position.y = 2.25;
      sprite.renderOrder = 5;
      this.root.add(sprite);
      this.nameTag = sprite;
    }

    // Animationszustand
    this.phase = Math.random() * 10;
    this.swingT = 0;
    this.recoilT = 0;
    this.deadT = 0;
    this.hitT = 0;
    this.idleT = Math.random() * 10;
    this.root.traverse((o) => {
      if (o.isMesh && !o.userData.isOutline) o.castShadow = true;
    });
    this.setWeapon(0);
  }

  buildHair(c, fem) {
    const hairMat = c.hair;
    const h = new THREE.Group();
    h.position.y = 0.12;
    this.head.add(h);
    const cap = mesh(new THREE.SphereGeometry(0.153, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.56), hairMat, { outline: 1.05 });
    cap.position.set(0, 0.012, 0.008);
    cap.scale.set(1, 1.12, 1);
    h.add(cap);
    const back = mesh(new THREE.SphereGeometry(0.15, 16, 10, 0, Math.PI, 0, Math.PI * 0.8), hairMat, { outline: 1.05 });
    back.position.set(0, -0.005, 0.012);
    back.scale.set(1.02, 1.1, 1.02);
    h.add(back);

    const cone = (r, len, x, y, z, rx, rz, ry = 0) => {
      const m = mesh(new THREE.ConeGeometry(r, len, 8), hairMat, { outline: 1.1 });
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      h.add(m);
      return m;
    };
    const bangs = (count, spread, len, tilt = 0) => {
      for (let i = 0; i < count; i++) {
        const t = count === 1 ? 0 : i / (count - 1) - 0.5;
        cone(0.045, len, t * spread, 0.07, -0.13, Math.PI + 0.45, t * 0.6 + tilt);
      }
    };

    switch (this.def.hairStyle) {
      case 'spiky':
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2;
          const up = 0.6 + (i % 3) * 0.25;
          cone(0.06, 0.22, Math.sin(a) * 0.11, 0.1 + up * 0.04, Math.cos(a) * 0.11 + 0.02, Math.cos(a) * up, -Math.sin(a) * up);
        }
        cone(0.07, 0.25, 0, 0.2, 0.02, 0, 0);
        bangs(4, 0.2, 0.14);
        break;
      case 'swept':
        for (let i = 0; i < 7; i++) {
          const x = (i / 6 - 0.5) * 0.22;
          cone(0.05, 0.28, x, 0.12, 0.1, 1.9, x * 1.5);
        }
        cone(0.055, 0.2, 0.07, 0.07, -0.12, Math.PI + 0.3, 0.5);
        cone(0.045, 0.17, -0.02, 0.08, -0.13, Math.PI + 0.4, 0.2);
        break;
      case 'short':
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          cone(0.045, 0.1, Math.sin(a) * 0.07, 0.16, Math.cos(a) * 0.07, Math.cos(a) * 0.5, -Math.sin(a) * 0.5);
        }
        bangs(3, 0.14, 0.09);
        break;
      case 'ponytail': {
        bangs(5, 0.24, 0.15);
        const band = mesh(new THREE.TorusGeometry(0.035, 0.014, 6, 12), c.accent, { outline: false });
        band.position.set(0, 0.06, 0.15);
        h.add(band);
        cone(0.075, 0.5, 0, -0.17, 0.2, -0.35, 0, 0).rotation.x = Math.PI - 0.35;
        cone(0.03, 0.3, -0.13, -0.08, -0.06, Math.PI, 0.05);
        cone(0.03, 0.3, 0.13, -0.08, -0.06, Math.PI, -0.05);
        break;
      }
      case 'bob': {
        // Offene Vorderseite (Gesicht frei): Kugelsegment nur über Seiten und Hinterkopf
        const bob = mesh(new THREE.SphereGeometry(0.168, 18, 12, -0.22 * Math.PI, 1.44 * Math.PI, 0, Math.PI * 0.72), hairMat, { outline: 1.05 });
        bob.rotation.x = -0.12;
        bob.position.set(0, -0.01, 0.015);
        bob.scale.set(1.04, 1.12, 1.04);
        h.add(bob);
        bangs(6, 0.24, 0.12);
        const clip = mesh(new THREE.BoxGeometry(0.05, 0.015, 0.015), c.accent, { outline: false });
        clip.position.set(0.1, 0.09, -0.11);
        clip.rotation.z = 0.5;
        h.add(clip);
        break;
      }
      case 'long': {
        const panel = mesh(new THREE.CapsuleGeometry(0.13, 0.38, 4, 12), hairMat, { outline: 1.05 });
        panel.position.set(0, -0.28, 0.1);
        panel.scale.set(1.05, 1, 0.45);
        h.add(panel);
        cone(0.035, 0.42, -0.14, -0.17, -0.05, Math.PI, 0.03);
        cone(0.035, 0.42, 0.14, -0.17, -0.05, Math.PI, -0.03);
        bangs(5, 0.22, 0.16, 0.1);
        const star = mesh(new THREE.OctahedronGeometry(0.03), c.accent, { outline: false });
        star.position.set(-0.11, 0.11, -0.09);
        h.add(star);
        break;
      }
      default:
        bangs(4, 0.2, 0.12);
    }
    if (fem && this.def.hairStyle !== 'long' && this.def.hairStyle !== 'ponytail') {
      cone(0.03, 0.2, -0.135, -0.02, -0.06, Math.PI, 0.05);
      cone(0.03, 0.2, 0.135, -0.02, -0.06, Math.PI, -0.05);
    }
  }

  setWeapon(index) {
    if (index === this.currentWeapon) return;
    this.currentWeapon = index;
    for (const m of this.weaponMeshes.values()) m.visible = false;
    const id = WEAPON_IDS[index] || 'blade';
    let m = this.weaponMeshes.get(id);
    if (!m) {
      m = createWeaponMesh(id);
      m.traverse((o) => {
        if (o.isMesh && !o.userData.isOutline) o.castShadow = true;
      });
      this.weaponMount.add(m);
      this.weaponMeshes.set(id, m);
    }
    m.visible = true;
    this.isGun = id !== 'blade';
  }

  swing() {
    this.swingT = 0.32;
  }

  recoil() {
    this.recoilT = 0.08;
  }

  flashHit() {
    this.hitT = 0.15;
  }

  muzzleWorldPosition(target = new THREE.Vector3()) {
    const m = this.weaponMeshes.get(WEAPON_IDS[this.currentWeapon]);
    this.root.updateMatrixWorld(true);
    if (!m) return this.root.getWorldPosition(target).add(new THREE.Vector3(0, 1.4, 0));
    return m.localToWorld(target.set(0, 0.03, -0.6));
  }

  /**
   * @param {number} dt
   * @param {{speed:number, grounded:boolean, gliding:boolean, alive:boolean, pitch:number, sprint:boolean}} s
   */
  update(dt, s) {
    const L = this.legs;
    const A = this.arms;
    this.glider.visible = s.gliding && s.alive;

    if (!s.alive) {
      this.deadT = Math.min(1, this.deadT + dt * 2.5);
      const k = this.deadT;
      this.body.rotation.x = -k * Math.PI / 2;
      this.body.position.y = 0.12 * k;
      if (this.nameTag) this.nameTag.visible = false;
      return;
    }
    if (this.deadT > 0) {
      this.deadT = 0;
      this.body.rotation.x = 0;
      this.body.position.y = 0;
      if (this.nameTag) this.nameTag.visible = true;
    }

    const speed = s.speed;
    const amp = Math.min(1, speed / 9);
    if (s.grounded && speed > 0.4) this.phase += dt * (5 + speed * 0.9);
    this.idleT += dt;
    const sn = Math.sin(this.phase);
    const cs = Math.cos(this.phase);

    let hipL = 0;
    let hipR = 0;
    let kneeL = 0;
    let kneeR = 0;
    if (s.gliding) {
      hipL = hipR = -0.25;
      kneeL = kneeR = -0.5;
    } else if (!s.grounded) {
      hipL = 0.7;
      hipR = -0.2;
      kneeL = -1.1;
      kneeR = -0.6;
    } else {
      hipL = sn * 0.85 * amp;
      hipR = -sn * 0.85 * amp;
      kneeL = -Math.max(0, -cs) * 1.2 * amp - 0.05;
      kneeR = -Math.max(0, cs) * 1.2 * amp - 0.05;
    }
    L[0].hip.rotation.x = lerp(L[0].hip.rotation.x, hipL, dt * 14);
    L[1].hip.rotation.x = lerp(L[1].hip.rotation.x, hipR, dt * 14);
    L[0].knee.rotation.x = lerp(L[0].knee.rotation.x, kneeL, dt * 14);
    L[1].knee.rotation.x = lerp(L[1].knee.rotation.x, kneeR, dt * 14);

    // Oberkörper: leichte Vorlage beim Sprinten, Atmen im Stand
    const lean = s.sprint ? 0.22 : amp * 0.08;
    this.torso.rotation.x = lerp(this.torso.rotation.x, -lean, dt * 8);
    this.torso.position.y = 0.98 + (s.grounded ? Math.abs(sn) * 0.03 * amp : 0) + Math.sin(this.idleT * 2) * 0.004;
    this.head.rotation.x = lerp(this.head.rotation.x, (s.pitch || 0) * 0.5, dt * 10);
    if (this.coatTail) this.coatTail.rotation.x = lerp(this.coatTail.rotation.x, 0.15 + amp * 0.35, dt * 6);

    // Arme
    let shL = { x: 0, z: -0.12 };
    let shR = { x: 0, z: 0.12 };
    let elL = 0;
    let elR = 0;
    const pitch = s.pitch || 0;
    if (s.gliding) {
      shL = { x: Math.PI - 0.15, z: -0.35 };
      shR = { x: Math.PI - 0.15, z: 0.35 };
    } else if (this.swingT > 0) {
      this.swingT -= dt;
      const k = 1 - this.swingT / 0.32;
      shR = { x: Math.PI / 2 + 0.9 - k * 1.8, z: -0.6 + k * 1.2 };
      elR = -0.2;
      shL = { x: sn * 0.5 * amp, z: -0.15 };
    } else if (this.isGun) {
      shR = { x: Math.PI / 2 + pitch, z: -0.05 };
      shL = { x: Math.PI / 2 + pitch - 0.1, z: 0.5 };
      elR = 0;
      elL = -0.5;
      if (this.recoilT > 0) {
        this.recoilT -= dt;
        shR.x += 0.18;
        shL.x += 0.15;
      }
    } else {
      shL = { x: -sn * 0.9 * amp, z: -0.12 };
      shR = { x: sn * 0.9 * amp + (amp < 0.2 ? 0.35 : 0), z: 0.12 };
      elL = -0.3 * amp - 0.1;
      elR = -0.3 * amp - 0.3;
    }
    A[0].shoulder.rotation.x = lerp(A[0].shoulder.rotation.x, shL.x, dt * 16);
    A[0].shoulder.rotation.z = lerp(A[0].shoulder.rotation.z, shL.z, dt * 16);
    A[1].shoulder.rotation.x = lerp(A[1].shoulder.rotation.x, shR.x, dt * 18);
    A[1].shoulder.rotation.z = lerp(A[1].shoulder.rotation.z, shR.z, dt * 18);
    A[0].elbow.rotation.x = lerp(A[0].elbow.rotation.x, elL, dt * 14);
    A[1].elbow.rotation.x = lerp(A[1].elbow.rotation.x, elR, dt * 14);

    // Trefferblitz
    if (this.hitT > 0) {
      this.hitT -= dt;
      this.body.position.y = Math.sin(this.hitT * 60) * 0.02;
    } else {
      this.body.position.y = 0;
    }
  }

  dispose() {
    this.root.traverse((o) => {
      if (o.isSprite) {
        o.material.map?.dispose();
        o.material.dispose();
      }
      if (o.isMesh && o.geometry && !o.userData.isOutline) o.geometry.dispose();
    });
    this.root.removeFromParent();
  }
}

function lerp(a, b, t) {
  return a + (b - a) * Math.min(1, t);
}
