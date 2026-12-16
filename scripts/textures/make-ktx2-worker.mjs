// Schreibt client/public/basis/ktx2-worker.js: derselbe Worker, den three.js (KTX2Loader) sonst zur
// Laufzeit als blob:-URL baut, als feste Datei. So bekommt nur dieser Worker eine eigene, etwas
// lockerere Content Security Policy (der Basis-Decoder erzeugt intern Funktionen per new Function),
// während die Seite selbst streng bleibt (siehe server/security.js).
// Aufruf nach jedem three.js-Update:  node scripts/textures/make-ktx2-worker.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const libs = path.join(root, 'node_modules/three/examples/jsm/libs/basis');
const out = path.join(root, 'client/public/basis');
const version = JSON.parse(fs.readFileSync(path.join(root, 'node_modules/three/package.json'), 'utf8')).version;

const fn = KTX2Loader.BasisWorker.toString();
const body = [
  `/* Erzeugt von scripts/textures/make-ktx2-worker.mjs aus three ${version} – nicht von Hand ändern */`,
  'let _EngineFormat = ' + JSON.stringify(KTX2Loader.EngineFormat),
  'let _EngineType = ' + JSON.stringify(KTX2Loader.EngineType),
  'let _TranscoderFormat = ' + JSON.stringify(KTX2Loader.TranscoderFormat),
  'let _BasisFormat = ' + JSON.stringify(KTX2Loader.BasisFormat),
  '/* basis_transcoder.js */',
  fs.readFileSync(path.join(libs, 'basis_transcoder.js'), 'utf8'),
  '/* worker */',
  fn.substring(fn.indexOf('{') + 1, fn.lastIndexOf('}')),
].join('\n');

fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'ktx2-worker.js'), body);
fs.copyFileSync(path.join(libs, 'basis_transcoder.wasm'), path.join(out, 'basis_transcoder.wasm'));
fs.rmSync(path.join(out, 'basis_transcoder.js'), { force: true });
console.log(`ktx2-worker.js geschrieben (three ${version})`);
