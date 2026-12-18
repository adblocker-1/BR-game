// Starre Bauteile zu wenigen Meshes zusammenfassen (gleiches Material = ein Zeichenaufruf).
//
// Fahrzeuge und Beute bestehen aus Dutzenden bis Hunderten kleiner Teile, jedes mit eigenem
// Zeichenaufruf und oft noch einem Umriss. Teile, die sich gegeneinander nie bewegen, werden
// hier zu einem Mesh je Material (und einem je Umrissdicke) verschmolzen. Das Bild bleibt gleich.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toon } from './toon.js';

// Zusammengeführte Geometrien gleicher Bauart (z. B. alle Jeeps) werden geteilt
const cache = new Map();
const tmp = new THREE.Matrix4();
const inv = new THREE.Matrix4();
const IDENTITY = new THREE.Matrix4();

function mergeable(o) {
  return o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && !Array.isArray(o.material)
    && !o.morphTargetInfluences && o.geometry?.isBufferGeometry && !o.userData.keep
    && o.geometry.attributes.position && Object.keys(o.geometry.morphAttributes).length === 0
    && o.onBeforeRender === THREE.Object3D.prototype.onBeforeRender;
}

// Toon-Materialien (toon.js), die sich nur in der Farbe unterscheiden, werden zu einem Material mit
// Vertexfarben (Farbe im linearen Raum wie material.color: das Ergebnis ist pixelgleich)
function recolorKey(mat) {
  const args = mat.userData.toonArgs;
  if (!args || !mat.isMeshToonMaterial || mat.map || mat.vertexColors || mat.userData.noMerge) return null;
  return `toonvc|${JSON.stringify(args)}`;
}
const recolorMaterial = (sample) => toon('#ffffff', { ...sample.userData.toonArgs, vertexColors: true });

const isOutline = (o) => o.isMesh && o.userData.isOutline && o.children.length === 0;

function signature(geo) {
  return `${geo.index ? 'i' : 'n'}|${Object.keys(geo.attributes).sort().join(',')}`;
}

/**
 * Fasst Meshes unter `root` zusammen.
 * deep = false: nur direkte Kinder (andere Gruppen darunter bleiben beweglich).
 * deep = true: der ganze Teilbaum ist starr (nichts darin wird später bewegt oder umgeschaltet).
 * Meshes mit eigenen Kindern (außer Umrissen) und Teile mit userData.keep bleiben, wie sie sind.
 * Gibt die Zahl der eingesparten Objekte zurück.
 */
export function mergeStatic(root, { deep = false, cacheKey = null, recolor = true } = {}) {
  root.updateMatrixWorld(true);
  inv.copy(root.matrixWorld).invert();
  const groups = new Map();
  const removed = [];
  const visit = (parent) => {
    for (const o of [...parent.children]) {
      if (!o.visible) continue;
      const own = o.children.filter((c) => !isOutline(c));
      const lines = o.children.filter(isOutline);
      if (mergeable(o) && own.length === 0 && o.layers.mask === root.layers.mask
        && lines.every((l) => l.visible && l.layers.mask === o.layers.mask && l.matrix.equals(IDENTITY))) {
        tmp.multiplyMatrices(inv, o.matrixWorld);
        const rc = recolor && !o.geometry.attributes.color ? recolorKey(o.material) : null;
        const key = [rc || o.material.uuid, o.castShadow, o.receiveShadow, o.renderOrder, o.frustumCulled, signature(o.geometry)].join('|');
        let g = groups.get(key);
        if (!g) groups.set(key, (g = { sample: o, parts: [], recolor: rc }));
        g.parts.push({ geo: o.geometry, matrix: tmp.clone(), color: rc ? o.material.color : null });
        for (const line of lines) {
          const lk = `line|${line.material.uuid}|${signature(o.geometry)}`;
          let l = groups.get(lk);
          if (!l) groups.set(lk, (l = { sample: line, parts: [], outline: true }));
          l.parts.push({ geo: o.geometry, matrix: tmp.clone() });
        }
        removed.push(o);
      } else if (deep && !o.userData.keep) {
        visit(o);
      }
    }
  };
  visit(root);
  // Lohnt sich nur, wenn tatsächlich Teile zusammenkommen
  let saved = 0;
  for (const g of groups.values()) saved += g.parts.length - 1;
  if (saved <= 0) return 0;
  // Erst alle Geometrien bauen; klappt eine nicht, bleibt alles, wie es war
  const built = [];
  for (const g of groups.values()) {
    const geo = mergedGeometry(g.parts, cacheKey && `${cacheKey}|${signature(g.parts[0].geo)}`);
    if (!geo) return 0;
    built.push([g, geo]);
  }
  for (const o of removed) o.removeFromParent();
  if (deep) {
    // Leere Zwischengruppen entfernen
    const prune = (p) => {
      for (const c of [...p.children]) {
        if (c.isMesh) continue;
        prune(c);
        if (c.children.length === 0 && (c.type === 'Group' || c.type === 'Object3D')) c.removeFromParent();
      }
    };
    prune(root);
  }
  for (const [g, geo] of built) {
    const s = g.sample;
    const material = g.recolor ? recolorMaterial(s.material) : s.material;
    const m = new THREE.Mesh(geo, material);
    m.castShadow = s.castShadow;
    m.receiveShadow = s.receiveShadow;
    m.renderOrder = s.renderOrder;
    m.frustumCulled = s.frustumCulled;
    m.layers.mask = s.layers.mask;
    if (g.outline) {
      m.userData.isOutline = true;
      m.raycast = () => {};
    }
    m.userData.merged = true;
    root.add(m);
  }
  return saved;
}

function mergedGeometry(parts, cacheKey) {
  // Gleiche Bauteile an gleicher Stelle (z. B. alle Jeeps) teilen sich die Geometrie
  const sig = cacheKey && `${cacheKey}|${parts.map((p) => p.geo.uuid + (p.color ? p.color.getHexString() : '') + p.matrix.elements.map((e) => e.toFixed(4)).join(',')).join(';')}`;
  if (sig && cache.has(sig)) return cache.get(sig);
  const list = parts.map(({ geo, matrix, color }) => {
    const c = toFloat(geo.clone());
    if (color) {
      const n = c.attributes.position.count;
      const a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { a[i * 3] = color.r; a[i * 3 + 1] = color.g; a[i * 3 + 2] = color.b; }
      c.setAttribute('color', new THREE.BufferAttribute(a, 3));
    }
    // Nur die Attribute, die alle Teile haben (Gruppenschlüssel stellt das sicher)
    c.clearGroups();
    c.applyMatrix4(matrix);
    // Gespiegelte Teile: three.js dreht sonst beim Zeichnen die Vorderseite um, das geht nach dem Verschmelzen verloren
    if (matrix.determinant() < 0) flipWinding(c);
    return c;
  });
  const geo = mergeGeometries(list, false);
  for (const c of list) c.dispose();
  if (!geo) return null;
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  if (sig) {
    geo.userData.shared = true; // disposeObject() lässt geteilte Geometrien stehen
    cache.set(sig, geo);
  }
  return geo;
}

function flipWinding(geo) {
  if (geo.index) {
    const a = geo.index.array;
    for (let i = 0; i + 2 < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; }
    geo.index.needsUpdate = true;
    return;
  }
  for (const attr of Object.values(geo.attributes)) {
    const a = attr.array, n = attr.itemSize;
    for (let v = 0; v + 2 < attr.count; v += 3) {
      for (let k = 0; k < n; k++) {
        const i1 = (v + 1) * n + k, i2 = (v + 2) * n + k;
        const t = a[i1]; a[i1] = a[i2]; a[i2] = t;
      }
    }
    attr.needsUpdate = true;
  }
}

// Quantisierte (glTF: Int16/Int8, normalisiert) oder verschränkte Attribute in Float32 wandeln:
// sonst würde applyMatrix4 Werte außerhalb von −1…1 abschneiden, und Teile ließen sich nicht mischen
function toFloat(geo) {
  for (const [name, attr] of Object.entries(geo.attributes)) {
    if (!attr.isInterleavedBufferAttribute && attr.array instanceof Float32Array && !attr.normalized) continue;
    const n = attr.itemSize;
    const a = new Float32Array(attr.count * n);
    for (let i = 0; i < attr.count; i++) for (let k = 0; k < n; k++) a[i * n + k] = attr.getComponent(i, k);
    geo.setAttribute(name, new THREE.BufferAttribute(a, n));
  }
  return geo;
}
