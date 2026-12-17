// Realistische Oberflächen (Grafik-Einstellung „Texturen“): fotografierte PBR-Texturen von
// ambientCG (CC0) mit Normal-Maps, als KTX2 (Basis Universal) in 1K, 2K und 4K.
// Erzeugt mit scripts/textures/build_textures.py, Quellen und Lizenz in client/public/textures/hd/LIZENZ.txt.
//
// Ist die Einstellung „Gemalt“ (0), bleibt alles beim bisherigen Papier-Look.
// Texturen laden im Hintergrund: Materialien bekommen sofort einen einfarbigen Platzhalter
// (mittlere Farbe der Textur, flache Normale) und tauschen ihn aus, sobald die Datei da ist.
import * as THREE from 'three';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import manifest from '../../public/textures/hd/manifest.json';

const BASE = import.meta.env.BASE_URL || '/';

// size: Kantenlänge einer Textur-Kachel in Metern, rough: Rauheit, normal: Stärke der Normal-Map
export const SURFACES = {
  grass: { size: 1.6, rough: 0.97, normal: 0.9 },
  dirt: { size: 2.2, rough: 0.95, normal: 1.0 },
  sand: { size: 2.0, rough: 0.92, normal: 0.8 },
  rock: { size: 3.0, rough: 0.9, normal: 1.2 },
  cobble: { size: 1.4, rough: 0.88, normal: 1.1 },
  stonewall: { size: 2.0, rough: 0.9, normal: 1.1 },
  plaster: { size: 2.0, rough: 0.93, normal: 0.8 },
  roof: { size: 1.6, rough: 0.82, normal: 1.0 },
  wood: { size: 1.4, rough: 0.8, normal: 0.9 },
  bark: { size: 1.2, rough: 0.95, normal: 1.2 },
  asphalt: { size: 2.5, rough: 0.9, normal: 0.9 },
  sidewalk: { size: 3.0, rough: 0.88, normal: 1.0 },
  concrete: { size: 2.4, rough: 0.9, normal: 0.8 },
};

// Mittlere Farbe (linear) einer Oberfläche, für Platzhalter und zum Abgleich mit gemalten Farbtönen
export function surfaceMean(id) {
  const m = manifest[id]?.mean || [0.5, 0.5, 0.5];
  return new THREE.Color(m[0], m[1], m[2]);
}

let resolution = 0; // 0 = gemalt, sonst 1024/2048/4096
let loader = null;
const slots = new Map();

// KTX2Loader baut seinen Decoder-Worker sonst als blob:-URL. Wir nehmen stattdessen die feste Datei
// basis/ktx2-worker.js (scripts/textures/make-ktx2-worker.mjs), damit nur dieser Worker die lockerere
// Sicherheitsregel bekommt, die der Decoder braucht (server/security.js).
class WorkerFileKTX2Loader extends KTX2Loader {
  init() {
    if (!this.transcoderPending) {
      const wasm = new THREE.FileLoader(this.manager).setPath(this.transcoderPath).setResponseType('arraybuffer');
      this.transcoderPending = wasm.loadAsync('basis_transcoder.wasm').then((binary) => {
        this.transcoderBinary = binary;
        this.workerPool.setWorkerCreator(() => {
          const worker = new Worker(`${this.transcoderPath}ktx2-worker.js`);
          const transcoderBinary = this.transcoderBinary.slice(0);
          worker.postMessage({ type: 'init', config: this.workerConfig, transcoderBinary }, [transcoderBinary]);
          return worker;
        });
      });
    }
    return this.transcoderPending;
  }
}

export function initSurfaces(renderer) {
  if (loader) return;
  loader = new WorkerFileKTX2Loader().setTranscoderPath(`${BASE}basis/`).detectSupport(renderer);
}

// Derselbe KTX2-Lader für andere Dateien mit KTX2-Texturen (Waffenmodelle)
export function ktx2Loader() {
  return loader;
}

export function setSurfaceResolution(px) {
  const next = [1024, 2048, 4096].includes(px) ? px : 0;
  if (next === resolution) return;
  resolution = next;
  // Texturen der alten Stufe freigeben (eine laufende Partie lädt sie bei Bedarf neu hoch)
  const keep = next ? `${folder()}/` : null;
  for (const [key, s] of slots) {
    if (keep && key.startsWith(keep)) continue;
    s.tex.dispose();
    slots.delete(key);
  }
  for (const t of repeats.values()) t.dispose();
  repeats.clear();
  materials.clear();
  plain.clear();
}

export function realisticSurfaces() {
  return resolution > 0 && loader !== null;
}

function folder() {
  return resolution >= 4096 ? '4k' : resolution >= 2048 ? '2k' : '1k';
}

function placeholder(id, kind) {
  let rgb;
  if (kind === 'normal') rgb = [128, 128, 255];
  else {
    const c = surfaceMean(id).convertLinearToSRGB();
    rgb = [c.r, c.g, c.b].map((v) => Math.round(Math.min(1, v) * 255));
  }
  const t = new THREE.DataTexture(new Uint8Array([...rgb, 255]), 1, 1, THREE.RGBAFormat);
  t.colorSpace = kind === 'normal' ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

// Ein Eintrag je Datei: aktuelle Textur + wer sie nach dem Laden bekommen soll
function slot(id, kind) {
  const key = `${folder()}/${id}-${kind}`;
  let s = slots.get(key);
  if (s) return s;
  s = { tex: placeholder(id, kind), loaded: false, waiting: [], promise: null };
  slots.set(key, s);
  s.promise = new Promise((resolve) => {
    loader.load(`${BASE}textures/hd/${key}.ktx2`, (tex) => {
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = 8;
      if (kind === 'normal') tex.colorSpace = THREE.NoColorSpace;
      s.tex.dispose();
      s.tex = tex;
      s.loaded = true;
      for (const fn of s.waiting) fn(tex);
      s.waiting.length = 0;
      resolve();
    }, undefined, () => resolve()); // Fehler: Platzhalter bleibt, Spiel läuft weiter
  });
  return s;
}

// Textur an eine Stelle binden: assign(tex) jetzt mit Platzhalter/fertiger Textur und nach dem Laden erneut
export function bindSurface(id, kind, assign) {
  const s = slot(id, kind);
  assign(s.tex);
  if (!s.loaded) s.waiting.push(assign);
}

// Alle Dateien der genannten Oberflächen laden (z. B. vor dem Neuaufbau des Menüs)
export function preloadSurfaces(ids = Object.keys(SURFACES)) {
  if (!realisticSurfaces()) return Promise.resolve();
  return Promise.all(ids.flatMap((id) => [slot(id, 'color').promise, slot(id, 'normal').promise]));
}

const materials = new Map();

/**
 * Realistisches Material für eine Oberfläche.
 * tint: Farbton (z. B. bisherige Wandfarbe). keepTint: Textur wird auf diesen Ton normiert,
 * so bleiben z. B. rote Dächer rot, nur mit echter Struktur. Ohne keepTint zählt die echte Farbe
 * (nur leicht getönt). scale: Meter je Einheit der UV-Koordinaten der Geometrie.
 */
export function surfaceMaterial(id, { tint = '#ffffff', keepTint = false, scale = 1, ...opts } = {}) {
  const def = SURFACES[id];
  const key = `${folder()}|${id}|${tint}|${keepTint}|${scale}|${JSON.stringify(opts)}`;
  let m = materials.get(key);
  if (m) return m;
  const color = new THREE.Color(tint);
  if (keepTint) {
    const mean = surfaceMean(id);
    color.r /= Math.max(0.02, mean.r);
    color.g /= Math.max(0.02, mean.g);
    color.b /= Math.max(0.02, mean.b);
    // sehr dunkle Texturen nicht ins Grelle ziehen: Faktor begrenzen, Farbton bleibt erhalten
    const k = Math.max(color.r, color.g, color.b);
    if (k > 8) color.multiplyScalar(8 / k);
  }
  m = new THREE.MeshStandardMaterial({ color, roughness: def.rough, metalness: 0, ...opts });
  m.normalScale.set(def.normal, def.normal);
  const repeat = scale / def.size;
  bindSurface(id, 'color', (t) => {
    m.map = withRepeat(t, repeat);
  });
  bindSurface(id, 'normal', (t) => {
    m.normalMap = withRepeat(t, repeat);
  });
  materials.set(key, m);
  return m;
}

// Kopie der Textur mit eigener Wiederholung (teilt sich die Bilddaten und den Grafikspeicher)
const repeats = new Map();
function withRepeat(tex, repeat) {
  if (repeat === 1) return tex;
  const key = `${tex.uuid}|${repeat}`;
  let t = repeats.get(key);
  if (!t) {
    t = tex.clone();
    t.repeat.set(repeat, repeat);
    t.needsUpdate = true;
    repeats.set(key, t);
  }
  return t;
}

// Einfarbiges Material für Bauteile ohne Textur (Balken, Rahmen, Laternen …), damit bei realistischen
// Texturen alles gleich beleuchtet wird (weiche statt gestufte Schatten)
const plain = new Map();
export function plainMaterial(color, opts = {}) {
  const { map, normalFrom, normalRepeat = 1, ...rest } = opts;
  const key = `${folder()}|${color}|${map ? map.uuid : ''}|${normalFrom || ''}|${normalRepeat}|${JSON.stringify(rest)}`;
  let m = plain.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.82, metalness: 0, map: map || null, ...rest });
    // Optional feine Struktur einer Oberfläche (z. B. Beton auf Fassaden mit gemalten Fenstern)
    if (normalFrom) {
      const s = SURFACES[normalFrom].normal * 0.6;
      m.normalScale.set(s, s);
      bindSurface(normalFrom, 'normal', (t) => { m.normalMap = withRepeat(t, normalRepeat); });
    }
    plain.set(key, m);
  }
  return m;
}
