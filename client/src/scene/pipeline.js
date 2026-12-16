// Licht und Nachbearbeitung: warmes Sonnenlicht, kühles Himmelslicht, sanfter Bloom und die
// Papier-Farbkorrektur aus paper.js.
import { contactPass } from './contact.js';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { PaperShader } from './paper.js';
import { VIEW_LAYER } from './viewmodel.js';

// Waffe und Hände in der Ich-Sicht (Ebene VIEW_LAYER) nach der Welt zeichnen, mit frischer Tiefe:
// so ragt die Waffe nie in Wände oder Gegner hinein. Schatten werden dafür nicht neu berechnet.
function drawViewLayer(renderer, scene, camera) {
  const mask = camera.layers.mask;
  const autoClear = renderer.autoClear;
  const shadows = renderer.shadowMap.autoUpdate;
  const bg = scene.background;
  camera.layers.set(VIEW_LAYER);
  renderer.autoClear = false;
  renderer.shadowMap.autoUpdate = false;
  scene.background = null;
  renderer.clearDepth();
  renderer.render(scene, camera);
  scene.background = bg;
  renderer.shadowMap.autoUpdate = shadows;
  renderer.autoClear = autoClear;
  camera.layers.mask = mask;
}

class ViewLayerPass extends Pass {
  constructor(scene, camera) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.needsSwap = false;
  }

  render(renderer, writeBuffer, readBuffer) {
    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
    drawViewLayer(renderer, this.scene, this.camera);
  }
}


export const QUALITY = {
  high: { label: 'Hoch', pixelRatio: 2, shadows: 2048, reflections: true, bloom: true, grass: 110000, lod: [24, 65], terrainStep: 1.75, lootRange: [145, 55], viewRange: 1, ambience: 1 },
  medium: { label: 'Mittel', pixelRatio: 1.25, shadows: 1024, bloom: true, grass: 45000, lod: [18, 50], terrainStep: 2.5, lootRange: [120, 45], viewRange: 0.8, ambience: 0.7 },
  low: { label: 'Niedrig', pixelRatio: 1, shadows: 0, bloom: false, grass: 0, lod: [12, 38], terrainStep: 3.5, lootRange: [95, 35], viewRange: 0.5, ambience: 0.4 },
};

export function getQuality(name) {
  return QUALITY[name] || QUALITY.high;
}

export function setupLights(scene) {
  // Dunst: 50 % Sicht bei ~250 m (große Karte: beim Absprung sollen Ziele erkennbar bleiben)
  scene.fog = new THREE.FogExp2('#b0c9e6', 0.0034);
  const hemi = new THREE.HemisphereLight('#a4cafe', '#d5a5a9', 1.26);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#ffe0b6', 3.63);
  sun.castShadow = true;
  const sc = sun.shadow.camera;
  sc.left = -48;
  sc.right = 48;
  sc.top = 48;
  sc.bottom = -48;
  sc.near = 1;
  sc.far = 280;
  sun.shadow.bias = -0.00024;
  sun.shadow.normalBias = 0.022;
  sun.shadow.radius = 1.6;
  const bounce = new THREE.DirectionalLight('#bed9ff', 0.45);
  bounce.position.set(45,28,67);
  scene.add(bounce);
  scene.add(sun);
  scene.add(sun.target);
  // Dieselben Lichter beleuchten auch Waffe und Hände in der Ich-Sicht
  for (const l of [hemi, sun, bounce]) l.layers.enable(VIEW_LAYER);
  return { hemi, sun };
}

/**
 * Erstellt die Render-Pipeline. Bei niedriger Qualität wird direkt gerendert.
 */
export function createRenderPipeline(renderer, scene, camera, qualityName) {
  const q = getQuality(qualityName);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.pixelRatio));
  renderer.shadowMap.enabled = q.shadows > 0;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  let composer = null;
  let bloom = null;
  let paper = null;
  if (q.bloom) {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    if (qualityName === 'high') composer.addPass(contactPass(composer, camera));
    composer.addPass(new ViewLayerPass(scene, camera));
    const size = renderer.getSize(new THREE.Vector2());
    bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.23, 0.46, 1.04);
    composer.addPass(bloom);
    // Farbkorrektur mit feiner Papierstruktur
    paper = new ShaderPass(PaperShader);
    composer.addPass(paper);
    composer.addPass(new OutputPass());
    if (qualityName === 'high') composer.addPass(new SMAAPass());
  }
  return {
    quality: q,
    setSize(w, h) {
      renderer.setSize(w, h, false);
      if (composer) {
        composer.setPixelRatio(renderer.getPixelRatio());
        composer.setSize(w, h);
      }
      paper?.uniforms.uRes.value.set(w * renderer.getPixelRatio(), h * renderer.getPixelRatio());
    },
    render() {
      if (paper) paper.uniforms.uTime.value = performance.now() / 1000;
      if (composer) composer.render();
      else {
        renderer.render(scene, camera);
        drawViewLayer(renderer, scene, camera);
      }
    },
    dispose() {
      for (const pass of composer?.passes ?? []) pass.dispose();
      composer?.dispose();
    },
  };
}
