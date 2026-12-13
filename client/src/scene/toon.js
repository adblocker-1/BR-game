// Cel-Shading-Hilfen: Toon-Materialien mit harten Lichtstufen und Umrisslinien (Inverted Hull).
import * as THREE from 'three';

let gradientMap = null;

export function getGradientMap() {
  if (!gradientMap) {
    const data = new Uint8Array([
      95, 95, 105, 255,
      175, 175, 185, 255,
      255, 255, 255, 255,
    ]);
    gradientMap = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
    gradientMap.minFilter = THREE.NearestFilter;
    gradientMap.magFilter = THREE.NearestFilter;
    gradientMap.generateMipmaps = false;
    gradientMap.needsUpdate = true;
  }
  return gradientMap;
}

const materialCache = new Map();

export function toon(color, opts = {}) {
  const key = `${color}|${JSON.stringify(opts)}`;
  let m = materialCache.get(key);
  if (!m) {
    m = new THREE.MeshToonMaterial({ color, gradientMap: getGradientMap(), ...opts });
    materialCache.set(key, m);
  }
  return m;
}

export const OUTLINE_COLOR = 0x1d1530;
export const outlineMaterial = new THREE.MeshBasicMaterial({ color: OUTLINE_COLOR, side: THREE.BackSide });

// Fügt einem Mesh eine Umrisslinie als Kind hinzu (vergrößerte Rückseite in Dunkel)
export function addOutline(mesh, scale = 1.07) {
  const o = new THREE.Mesh(mesh.geometry, outlineMaterial);
  o.scale.setScalar(scale);
  o.castShadow = false;
  o.receiveShadow = false;
  o.raycast = () => {};
  o.userData.isOutline = true;
  mesh.add(o);
  return o;
}

export function mesh(geometry, color, { outline = 1.07, cast = true, opts } = {}) {
  const m = new THREE.Mesh(geometry, typeof color === 'object' ? color : toon(color, opts));
  m.castShadow = cast;
  m.receiveShadow = false;
  if (outline) addOutline(m, outline);
  return m;
}

export function canvasTexture(width, height, draw) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d');
  draw(ctx, width, height);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
