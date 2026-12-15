// Markierung über Teammitgliedern (Duo/Squad): Name und Zustand, immer gleich groß und durch Wände sichtbar.
import * as THREE from 'three';

const W = 256;
const H = 96;

export class MateMarker {
  constructor(name, color) {
    this.name = name;
    this.color = color;
    this.state = '';
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    // sizeAttenuation aus: gleiche Größe auf dem Bildschirm, egal wie weit weg; depthTest aus: durch Wände sichtbar
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.texture, transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false,
    }));
    this.sprite.center.set(0.5, 0); // untere Kante (Pfeilspitze) sitzt über dem Kopf
    this.sprite.scale.set(0.105, 0.0394, 1);
    this.sprite.renderOrder = 20;
    this.sprite.visible = false;
    this.setState('ok');
  }

  // 'ok' | 'down' | 'revive'
  setState(state) {
    if (state === this.state) return;
    this.state = state;
    const ctx = this.canvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    const down = state !== 'ok';
    const fill = down ? '#c4392f' : this.color;
    const label = state === 'down' ? `! ${this.name}` : state === 'revive' ? `+ ${this.name}` : this.name;
    ctx.font = '800 30px "Segoe UI", system-ui, sans-serif';
    const tw = Math.min(W - 16, ctx.measureText(label).width + 30);
    // Namensfeld mit dunklem Rand
    ctx.fillStyle = 'rgba(29,21,48,0.78)';
    ctx.beginPath();
    ctx.roundRect((W - tw) / 2, 4, tw, 48, 12);
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = fill;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = down ? '#ffd0c8' : '#ffffff';
    ctx.fillText(label, W / 2, 29, W - 34);
    // Pfeil nach unten
    ctx.fillStyle = fill;
    ctx.strokeStyle = '#1d1530';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(W / 2 - 16, 58);
    ctx.lineTo(W / 2 + 16, 58);
    ctx.lineTo(W / 2, H - 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    this.texture.needsUpdate = true;
  }

  dispose() {
    this.sprite.removeFromParent();
    this.sprite.material.dispose();
    this.texture.dispose();
  }
}
