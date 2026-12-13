// Drehende 3D-Vorschau der gewählten Figur im Hauptmenü.
import * as THREE from 'three';
import { CharacterModel } from './scene/characters.js';
import { toon } from './scene/toon.js';

export class CharacterPreview {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
    this.camera.position.set(0, 1.3, 4.6);
    this.camera.lookAt(0, 1.0, 0);
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#b89ab0', 1.8));
    const key = new THREE.DirectionalLight('#fff4e6', 2.2);
    key.position.set(2, 4, 3);
    this.scene.add(key);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.0, 0.15, 32), toon('#ffd6e8'));
    base.position.y = -0.075;
    this.scene.add(base);
    this.model = null;
    this.running = true;
    this.last = performance.now();
    this.t = 0;
    this.resize();
    window.addEventListener('resize', () => this.resize());
    requestAnimationFrame((t) => this.frame(t));
  }

  resize() {
    const w = this.canvas.clientWidth || 200;
    const h = this.canvas.clientHeight || 246;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setCharacter(id) {
    if (this.model) this.model.dispose();
    this.model = new CharacterModel(id, { nameTag: false });
    this.model.setWeapon(1);
    this.model.root.rotation.y = Math.PI * 0.85;
    this.scene.add(this.model.root);
  }

  setRunning(on) {
    this.running = on;
    if (on) {
      this.last = performance.now();
      this.resize();
    }
  }

  frame(now) {
    requestAnimationFrame((t) => this.frame(t));
    if (!this.running || !this.model) return;
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.t += dt;
    this.model.root.rotation.y += dt * 0.6;
    this.model.update(dt, { speed: 0, grounded: true, gliding: false, alive: true, pitch: -0.1, sprint: false });
    this.renderer.render(this.scene, this.camera);
  }
}
