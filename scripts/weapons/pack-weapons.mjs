// Packt die Waffenmodelle aus build_weapons.py für das Spiel: Texturen als KTX2 (Basis Universal, ETC1S),
// Geometrie quantisiert und mit Meshopt komprimiert.
//   node scripts/weapons/pack-weapons.mjs <eingangsordner> [ausgangsordner]
// Braucht basisu (npm-Paket basis_universal, wie bei den Umgebungstexturen).
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld, quantize, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const src = process.argv[2];
const dst = process.argv[3] || path.join(ROOT, 'client/public/models/weapons');
if (!src) { console.error('Aufruf: node scripts/weapons/pack-weapons.mjs <eingangsordner> [ausgangsordner]'); process.exit(1); }
const BASISU = process.env.BASISU || path.join(ROOT, 'node_modules/basis_universal/bin/basisu');
fs.mkdirSync(dst, { recursive: true });

await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'waffen-'));

function toKtx2(doc) {
  const basisu = doc.createExtension(ALL_EXTENSIONS.find((e) => e.EXTENSION_NAME === 'KHR_texture_basisu')).setRequired(true);
  let n = 0;
  for (const tex of doc.getRoot().listTextures()) {
    const slots = tex.listParents().flatMap((p) => (p.propertyType === 'Material' ? [p] : []));
    const isNormal = slots.some((m) => m.getNormalTexture() === tex);
    const isData = isNormal || slots.some((m) => m.getMetallicRoughnessTexture() === tex || m.getOcclusionTexture() === tex);
    const ext = tex.getMimeType() === 'image/png' ? 'png' : 'jpg';
    const inFile = path.join(tmp, `t${n}.${ext}`), outFile = path.join(tmp, `t${n}.ktx2`);
    n++;
    fs.writeFileSync(inFile, tex.getImage());
    const args = ['-ktx2', '-mipmap', '-comp_level', '2', '-q', isNormal ? '200' : '160'];
    if (isNormal) args.push('-normal_map');
    else if (isData) args.push('-linear');
    execFileSync(BASISU, [...args, inFile, '-output_file', outFile], { stdio: 'ignore' });
    tex.setImage(fs.readFileSync(outFile)).setMimeType('image/ktx2').setURI('');
  }
  return basisu;
}

for (const file of fs.readdirSync(src).filter((f) => f.endsWith('.glb')).sort()) {
  const doc = await io.read(path.join(src, file));
  await doc.transform(dedup(), prune(), weld());
  toKtx2(doc);
  await doc.transform(quantize({ quantizePosition: 14, quantizeTexcoord: 12 }), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  const out = path.join(dst, file);
  await io.write(out, doc);
  console.log(file.padEnd(18), (fs.statSync(out).size / 1024).toFixed(0).padStart(5), 'KB');
}
fs.rmSync(tmp, { recursive: true, force: true });
