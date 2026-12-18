// Baut client/public/models/trees/trees.glb aus dem „Stylized Nature MegaKit“ (Quaternius, CC0).
//   node scripts/trees/build-trees.mjs <glTF-Ordner des Pakets> [ausgabeordner]
// Je Art drei Varianten (Kiefer, Laubbaum, Kirsche = „TwistedTree“), Fuß auf 0, Höhe in Metern wie unten.
// Dazu je Variante eine Fernversion (<art>_<n>_far) mit stark vereinfachter Rinde und denselben Blättern. Blätter nutzen die weißen Masken des Pakets
// (die Farbe kommt im Spiel je Baum dazu), Texturen als KTX2, Geometrie mit Meshopt komprimiert.
// Braucht basisu (npm-Paket basis_universal, wie bei den Umgebungstexturen).
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { quantize, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const src = process.argv[2];
const dst = process.argv[3] || path.join(ROOT, 'client/public/models/trees');
if (!src) { console.error('Aufruf: node scripts/trees/build-trees.mjs <glTF-Ordner> [ausgabeordner]'); process.exit(1); }
const BASISU = process.env.BASISU || path.join(ROOT, 'node_modules/basis_universal/bin/basisu');
const TEX = fs.existsSync(path.join(src, 'Leaf_Pine.png')) ? src : path.join(src, '../Textures');

// [Datei, Höhe in m]
const KINDS = {
  pine: { bark: 'normal', leaves: 'Leaf_Pine', models: [['Pine_1', 10], ['Pine_3', 10.5], ['Pine_4', 12]] },
  broad: { bark: 'normal', leaves: 'Leaves_NormalTree', models: [['CommonTree_1', 8], ['CommonTree_2', 8.3], ['CommonTree_3', 9.5]] },
  cherry: { bark: 'twisted', leaves: 'Leaves_TwistedTree', models: [['TwistedTree_1', 8.5], ['TwistedTree_3', 8], ['TwistedTree_5', 8.5]] },
};
const BARK = { normal: 'Bark_NormalTree', twisted: 'Bark_TwistedTree' };
const NEAR_BARK = 0.35;
const FAR_RATIO = { bark: 0.08 }; // Blattkarten bleiben (wenige, lose Vierecke lassen sich nicht sinnvoll vereinfachen)

await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'baeume-'));

// Alle Dreiecke eines Modells in Weltlage, getrennt nach Rinde/Blättern
async function readModel(file) {
  const doc = await io.read(path.join(src, `${file}.gltf`));
  const parts = { bark: { pos: [], nrm: [], uv: [], idx: [] }, leaves: { pos: [], nrm: [], uv: [], idx: [] } };
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const part = /leaf|leaves/i.test(prim.getMaterial()?.getName() || '') ? parts.leaves : parts.bark;
      const P = prim.getAttribute('POSITION'), N = prim.getAttribute('NORMAL'), T = prim.getAttribute('TEXCOORD_0');
      const base = part.pos.length / 3;
      const p = [], n = [], t = [];
      for (let i = 0; i < P.getCount(); i++) {
        P.getElement(i, p); N.getElement(i, n); T.getElement(i, t);
        part.pos.push(m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]);
        const nx = m[0] * n[0] + m[4] * n[1] + m[8] * n[2], ny = m[1] * n[0] + m[5] * n[1] + m[9] * n[2], nz = m[2] * n[0] + m[6] * n[1] + m[10] * n[2];
        const l = Math.hypot(nx, ny, nz) || 1;
        part.nrm.push(nx / l, ny / l, nz / l);
        part.uv.push(t[0], t[1]);
      }
      const I = prim.getIndices();
      for (let i = 0; i < I.getCount(); i++) part.idx.push(I.getScalar(i) + base);
    }
  }
  return parts;
}

function normalize(parts, height) {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (const part of Object.values(parts)) for (let i = 0; i < part.pos.length; i += 3) {
    x0 = Math.min(x0, part.pos[i]); x1 = Math.max(x1, part.pos[i]);
    y0 = Math.min(y0, part.pos[i + 1]); y1 = Math.max(y1, part.pos[i + 1]);
    z0 = Math.min(z0, part.pos[i + 2]); z1 = Math.max(z1, part.pos[i + 2]);
  }
  // Mitte = Stammfuß (unterste 0,5 m der Rinde), nicht Kronenmitte: schiefe Bäume stehen sonst neben ihrer Kollision
  let fx = 0, fz = 0, fn = 0;
  const b = parts.bark.pos;
  for (let i = 0; i < b.length; i += 3) if (b[i + 1] < y0 + 0.4) { fx += b[i]; fz += b[i + 2]; fn++; }
  const cx = fn ? fx / fn : (x0 + x1) / 2, cz = fn ? fz / fn : (z0 + z1) / 2;
  const k = height / (y1 - y0);
  for (const part of Object.values(parts)) for (let i = 0; i < part.pos.length; i += 3) {
    part.pos[i] = (part.pos[i] - cx) * k; part.pos[i + 1] = (part.pos[i + 1] - y0) * k; part.pos[i + 2] = (part.pos[i + 2] - cz) * k;
  }
}

// Fernversion: Dreiecke stark reduzieren (Blätter „sloppy“, da lose Karten), danach unbenutzte Ecken entfernen
function simplify(part, ratio, sloppy, error = 0.08) {
  const idx = new Uint32Array(part.idx), pos = new Float32Array(part.pos);
  const target = Math.max(3, Math.floor(idx.length * ratio / 3) * 3);
  const [out] = sloppy
    ? MeshoptSimplifier.simplifySloppy(idx, pos, 3, null, target, 0.5)
    : MeshoptSimplifier.simplify(idx, pos, 3, target, error, []);
  const map = new Map(), res = { pos: [], nrm: [], uv: [], idx: [] };
  for (const v of out) {
    if (!map.has(v)) {
      map.set(v, map.size);
      res.pos.push(...part.pos.slice(v * 3, v * 3 + 3)); res.nrm.push(...part.nrm.slice(v * 3, v * 3 + 3)); res.uv.push(...part.uv.slice(v * 2, v * 2 + 2));
    }
    res.idx.push(map.get(v));
  }
  return res;
}

const out = new Document();
const buffer = out.createBuffer();
const scene = out.createScene('trees');
const textures = new Map();
function texture(name, size) {
  if (textures.has(name)) return textures.get(name);
  const inFile = path.join(TEX, `${name}.png`), outFile = path.join(tmp, `${name}.ktx2`);
  const normal = /_Normal$/.test(name);
  const args = ['-ktx2', '-mipmap', '-comp_level', '2', '-q', normal ? '200' : '170', '-resample', String(size), String(size)];
  if (normal) args.push('-normal_map');
  execFileSync(BASISU, [...args, inFile, '-output_file', outFile], { stdio: 'ignore' });
  const tex = out.createTexture(name).setImage(fs.readFileSync(outFile)).setMimeType('image/ktx2');
  textures.set(name, tex);
  return tex;
}
const materials = new Map();
function material(kind, part) {
  const def = KINDS[kind];
  const key = part === 'bark' ? `bark_${def.bark}` : `leaves_${kind}`;
  if (materials.has(key)) return materials.get(key);
  const mat = out.createMaterial(key).setMetallicFactor(0).setRoughnessFactor(1);
  if (part === 'bark') {
    mat.setBaseColorTexture(texture(BARK[def.bark], 512)).setNormalTexture(texture(`${BARK[def.bark]}_Normal`, 512));
  } else {
    mat.setBaseColorTexture(texture(def.leaves, 512)).setAlphaMode('MASK').setAlphaCutoff(0.4).setDoubleSided(true);
  }
  materials.set(key, mat);
  return mat;
}
function addMesh(name, kind, parts) {
  const mesh = out.createMesh(name);
  let tris = 0;
  for (const part of ['bark', 'leaves']) {
    const p = parts[part];
    if (!p.idx.length) continue;
    const acc = (arr, type, Ctor) => out.createAccessor().setType(type).setArray(new Ctor(arr)).setBuffer(buffer);
    mesh.addPrimitive(out.createPrimitive()
      .setAttribute('POSITION', acc(p.pos, 'VEC3', Float32Array))
      .setAttribute('NORMAL', acc(p.nrm, 'VEC3', Float32Array))
      .setAttribute('TEXCOORD_0', acc(p.uv, 'VEC2', Float32Array))
      .setIndices(acc(p.idx, 'SCALAR', p.pos.length / 3 > 65535 ? Uint32Array : Uint16Array))
      .setMaterial(material(kind, part)));
    tris += p.idx.length / 3;
  }
  scene.addChild(out.createNode(name).setMesh(mesh));
  return tris;
}

for (const [kind, def] of Object.entries(KINDS)) {
  for (const [i, [file, height]] of def.models.entries()) {
    const parts = await readModel(file);
    normalize(parts, height);
    // Rinde ist der Großteil der Dreiecke: auch nah sichtbar verlustfrei ausdünnen (Fehler ≤ 1 % der Größe)
    parts.bark = simplify(parts.bark, NEAR_BARK, false, 0.01);
    const tris = addMesh(`${kind}_${i}`, kind, parts);
    const far = { bark: simplify(parts.bark, FAR_RATIO.bark, true), leaves: parts.leaves };
    const farTris = addMesh(`${kind}_${i}_far`, kind, far);
    console.log(`${kind}_${i} ${file.padEnd(14)} ${tris} Dreiecke, fern ${farTris}`);
  }
}

await out.transform(quantize({ quantizePosition: 14, quantizeTexcoord: 12, quantizeNormal: 8 }), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
out.createExtension(ALL_EXTENSIONS.find((e) => e.EXTENSION_NAME === 'KHR_texture_basisu')).setRequired(true);
fs.mkdirSync(dst, { recursive: true });
const file = path.join(dst, 'trees.glb');
await io.write(file, out);
console.log('trees.glb', (fs.statSync(file).size / 1024).toFixed(0), 'KB');
fs.rmSync(tmp, { recursive: true, force: true });
