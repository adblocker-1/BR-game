// Bäume als Modelle aus dem „Stylized Nature MegaKit“ (Quaternius, CC0), gepackt mit scripts/trees/build-trees.mjs.
// Je Art (Kiefer, Laubbaum, Kirsche) drei Varianten, jede in einer Nah- und einer Fernversion (Rinde stark
// vereinfacht, Blätter gleich, damit der Wechsel nicht auffällt). Alle Bäume einer Variante teilen sich ein
// InstancedMesh; welche Bäume nah, fern oder gar nicht gezeichnet werden, entscheidet update() nach der
// Kameraposition. Die Blattfarbe kommt je Baum als Instanzfarbe auf die weißen Blattmasken.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mulberry32 } from '../../../shared/rng.js';

const BASE = import.meta.env?.BASE_URL || '/';
const TAU = Math.PI * 2;
export const TREE_KINDS = ['pine', 'broad', 'cherry'];
export const TREE_VARIANTS = 3;
const NEAR = 120; // bis hierhin volle Rinde
const FAR = 430; // Sichtweite wie bisher (mal Grafik-Sichtweite)

// Blattfarben je Art: Kiefern dunkelgrün, Laubbäume grün oder herbstlich, Kirschen hell- bis kräftig rosa
const PALETTE = {
  pine: ['#4f8f4a', '#5c9a52', '#467f48'],
  broad: ['#8fbf3f', '#a5c74a', '#7cae3c', '#e0a040', '#d8782e'],
  cherry: ['#ffc4d6', '#ffdbe6', '#ff9fbf', '#ffb3cc'],
};

const wind = { value: 0 };
const windMaterial = { uniforms: { uTime: wind } }; // für group.userData.animated
// Sturmstärke (0 = ruhig, 1 = Sturm, Wert enthält die Böen), gesetzt aus game.updateWeather
export const TREE_STORM = { value: 0 };

let loading = null;
let models = null; // { 'pine_0': { near: [{geometry, material, leaf}], far: [...] }, ... }

function leafMaterial(src) {
  const m = new THREE.MeshLambertMaterial({ map: src.map, side: THREE.DoubleSide, alphaTest: 0.4 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = wind;
    shader.uniforms.uStorm = TREE_STORM;
    shader.vertexShader = 'uniform float uTime;\nuniform float uStorm;\nvarying float vH;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vH = clamp(position.y / 9.0, 0.0, 1.0);
      vec3 origin = instanceMatrix[3].xyz;
      float sway = max(position.y - 2.0, 0.0) * 0.012 * (1.0 + 2.5 * uStorm);
      float tt = uTime;
      transformed.x += sway * (sin(tt*1.7 + origin.x*0.4 + origin.z*0.3 + position.y*0.6) + 1.6 * uStorm);
      transformed.z += sway * 0.6 * (sin(tt*1.3 + origin.z*0.5 + position.x) + 1.2 * uStorm);
    `);
    // Unten und innen dunkler, oben heller; Licht gleichmäßig wie bei einer Krone statt je Blattkarte
    shader.fragmentShader = 'varying float vH;\n' + shader.fragmentShader.replace('#include <map_fragment>', `
      #include <map_fragment>
      diffuseColor.rgb *= mix(0.62, 1.12, smoothstep(0.15, 1.0, vH));
    `).replace('#include <normal_fragment_begin>', `
      #include <normal_fragment_begin>
      normal = normalize(normal * 0.5 + mat3(viewMatrix) * vec3(0.,1.,0.));
    `);
  };
  m.customProgramCacheKey = () => 'kumo-tree-leaf';
  return m;
}

function barkMaterial(src) {
  return new THREE.MeshLambertMaterial({ map: src.map, normalMap: src.normalMap });
}

// Einmal laden (beim Spielstart vorab, damit die erste Partie die Bäume schon hat)
export function loadTrees() {
  if (loading) return loading;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loading = import('./surfaces.js').then(({ ktx2Loader }) => {
    const ktx2 = ktx2Loader();
    if (!ktx2) throw new Error('kein KTX2-Lader');
    loader.setKTX2Loader(ktx2);
    return loader.loadAsync(`${BASE}models/trees/trees.glb`);
  }).then((gltf) => {
    const mats = new Map();
    const convert = (src, leaf) => {
      if (!mats.has(src.name)) mats.set(src.name, leaf ? leafMaterial(src) : barkMaterial(src));
      return mats.get(src.name);
    };
    const parts = (node) => {
      const out = [];
      node.traverse((o) => {
        if (!o.isMesh) return;
        const leaf = o.material.name.startsWith('leaves');
        o.geometry.userData.shared = true;
        // Meshopt-Quantisierung legt Skalierung/Verschiebung auf den Knoten: gehört in jede Instanzmatrix
        out.push({ geometry: o.geometry, material: convert(o.material, leaf), leaf, local: o.matrixWorld.clone() });
      });
      return out;
    };
    gltf.scene.updateMatrixWorld(true);
    const result = {};
    for (const kind of TREE_KINDS) for (let v = 0; v < TREE_VARIANTS; v++) {
      const near = gltf.scene.getObjectByName(`${kind}_${v}`), far = gltf.scene.getObjectByName(`${kind}_${v}_far`);
      if (!near || !far) throw new Error(`Baum ${kind}_${v} fehlt`);
      result[`${kind}_${v}`] = { near: parts(near), far: parts(far) };
    }
    models = result;
    return result;
  });
  loading.catch((err) => console.warn('Baummodelle nicht geladen:', err?.message || err));
  return loading;
}

class TreeField {
  constructor(world) {
    const rand = mulberry32(world.seed ^ 0x7ee5);
    this.trees = [];
    const count = {};
    for (const tree of world.decor) {
      if (tree.type !== 'tree') continue;
      // Wie bisher: Kirschen laut Welt, sonst ~72 % Kiefern und der Rest Laubbäume
      // Schneeinsel: nur Kiefern (Laubbäume wären im Winter kahl)
      const kind = tree.kind === 'cherry' ? 'cherry' : (rand() < 0.72 || world.map?.snowy ? 'pine' : 'broad');
      const key = `${kind}_${Math.floor(rand() * TREE_VARIANTS)}`;
      const s = tree.scale;
      const matrix = new THREE.Matrix4().compose(
        new THREE.Vector3(tree.x, tree.y0 - 0.15, tree.z),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), tree.rot + rand() * TAU),
        new THREE.Vector3(s, s * (0.9 + rand() * 0.2), s));
      const pal = PALETTE[kind];
      const color = new THREE.Color(pal[Math.floor(rand() * pal.length)]).multiplyScalar(0.88 + rand() * 0.24);
      // Fertige Matrizen je Teil (Nah- und Fernversion), damit update() nur noch kopiert
      const mats = (parts) => parts.map((p) => new THREE.Matrix4().multiplyMatrices(matrix, p.local).elements);
      this.trees.push({ x: tree.x, z: tree.z, key, color, near: mats(models[key].near), far: mats(models[key].far) });
      count[key] = (count[key] || 0) + 1;
    }
    this.group = new THREE.Group();
    this.group.name = 'trees';
    this.meshes = {}; // key → { near: [InstancedMesh…], far: [InstancedMesh…] }
    for (const [key, n] of Object.entries(count)) {
      const make = (parts) => parts.map((p) => {
        const mesh = new THREE.InstancedMesh(p.geometry, p.material, n);
        if (p.leaf) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.count = 0;
        mesh.castShadow = true;
        mesh.receiveShadow = !p.leaf;
        mesh.frustumCulled = false; // Instanzen wechseln laufend, die Grenzkugel wäre veraltet
        this.group.add(mesh);
        return mesh;
      });
      this.meshes[key] = { near: make(models[key].near), far: make(models[key].far) };
    }
    this.last = new THREE.Vector3(Infinity, 0, 0);
    this.lastScale = -1;
  }

  // Nah/fern neu einteilen, sobald sich die Kamera ein paar Meter bewegt hat
  update(cam, rangeScale = 1) {
    if (this.last.distanceToSquared(cam) < 16 && rangeScale === this.lastScale) return;
    this.last.copy(cam);
    this.lastScale = rangeScale;
    const near2 = NEAR * NEAR, far = FAR * rangeScale, far2 = far * far;
    for (const m of Object.values(this.meshes)) for (const list of [m.near, m.far]) for (const mesh of list) mesh.count = 0;
    for (const t of this.trees) {
      const dx = t.x - cam.x, dz = t.z - cam.z, d2 = dx * dx + dz * dz;
      if (d2 > far2) continue;
      const lod = d2 < near2 ? 'near' : 'far';
      this.meshes[t.key][lod].forEach((mesh, j) => {
        const i = mesh.count++;
        mesh.instanceMatrix.array.set(t[lod][j], i * 16);
        if (mesh.instanceColor) t.color.toArray(mesh.instanceColor.array, i * 3);
      });
    }
    for (const m of Object.values(this.meshes)) for (const list of [m.near, m.far]) for (const mesh of list) {
      if (!mesh.count) { mesh.visible = false; continue; }
      mesh.visible = true;
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) {
        mesh.instanceColor.clearUpdateRanges();
        mesh.instanceColor.addUpdateRange(0, mesh.count * 3);
        mesh.instanceColor.needsUpdate = true;
      }
    }
  }
}

// Bäume in die Weltgruppe setzen, sobald die Modelle da sind. Scheitert das Laden, baut fallback() die alten Bäume.
export function plantTrees(group, world, animated, fallback) {
  animated.push(windMaterial);
  const place = () => {
    if (group.userData.disposed) return;
    const field = new TreeField(world);
    group.add(field.group);
    group.userData.trees = field;
  };
  if (models) place();
  else loadTrees().then(place, () => { if (!group.userData.disposed) fallback(); });
}
