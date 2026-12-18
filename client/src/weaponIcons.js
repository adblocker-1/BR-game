// Waffensymbole fürs HUD: jede Waffe einmal von der Seite als Tuscheschattenriss gezeichnet (aus denselben
// Modellen wie im Spiel). Die Bilder landen als CSS-Regel .wi-<id> im Dokument, damit das HUD nur Klassennamen
// tauschen muss und kein großes Bild bei jedem Munitionswechsel neu einsetzt.
import * as THREE from 'three';
import { WEAPON_IDS } from '../../shared/weapons.js';
import { createWeaponMesh } from './scene/weapons.js';

const W = 320;
const H = 112;
const INK = '#2a2118';
const INK_RGB = [0x2a, 0x21, 0x18];

// renderer: der Spiel-Renderer (zeichnet einmalig in ein eigenes Ziel, danach ist er wieder wie vorher)
export function buildWeaponIcons(renderer) {
  const target = new THREE.WebGLRenderTarget(W, H, { samples: 4 });
  const scene = new THREE.Scene();
  scene.overrideMaterial = new THREE.MeshBasicMaterial({ color: INK, side: THREE.DoubleSide });
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 10);
  const pixels = new Uint8Array(W * H * 4);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const prevTarget = renderer.getRenderTarget();
  const prevColor = renderer.getClearColor(new THREE.Color());
  const prevAlpha = renderer.getClearAlpha();
  const rules = [];
  try {
    renderer.setClearColor(0x000000, 0);
    for (const id of WEAPON_IDS) {
      const mesh = createWeaponMesh(id, 0);
      mesh.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(mesh);
      const size = box.getSize(new THREE.Vector3());
      const mid = box.getCenter(new THREE.Vector3());
      if (!(size.z > 0)) continue;
      // Von rechts auf die Waffe sehen: Lauf (−z) zeigt im Bild nach rechts, Höhe nach oben
      const half = Math.max(size.z / 2 / (W / H), size.y / 2) * 1.06;
      Object.assign(cam, { left: -half * W / H, right: half * W / H, top: half, bottom: -half });
      cam.position.set(mid.x + 5, mid.y, mid.z);
      cam.up.set(0, 1, 0);
      cam.lookAt(mid);
      cam.updateProjectionMatrix();
      scene.add(mesh);
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene, cam);
      renderer.readRenderTargetPixels(target, 0, 0, W, H, pixels);
      scene.remove(mesh);
      // WebGL liest von unten nach oben: Zeilen umdrehen. Farbe überall Tusche (das Ziel rechnet linear), nur die
      // Deckkraft kommt aus dem Bild.
      const img = ctx.createImageData(W, H);
      const d = img.data;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const o = (y * W + x) * 4;
          d[o] = INK_RGB[0];
          d[o + 1] = INK_RGB[1];
          d[o + 2] = INK_RGB[2];
          d[o + 3] = pixels[((H - 1 - y) * W + x) * 4 + 3];
        }
      }
      ctx.putImageData(img, 0, 0);
      rules.push(`.wi-${id}{background-image:url(${canvas.toDataURL('image/png')})}`);
    }
  } catch (err) {
    console.warn('Waffensymbole nicht erzeugt:', err?.message || err);
  } finally {
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevColor, prevAlpha);
    target.dispose();
    scene.overrideMaterial.dispose();
  }
  if (!rules.length) return;
  let style = document.getElementById('weapon-icons');
  if (!style) {
    style = document.createElement('style');
    style.id = 'weapon-icons';
    document.head.append(style);
  }
  style.textContent = rules.join('\n');
}
