// Realistische Umgebungstexturen: alle Dateien vorhanden, Lizenz vermerkt, Decoder-Worker passt zu three.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { securityHeaders, KTX2_WORKER } from '../server/security.js';

const HD = new URL('../client/public/textures/hd/', import.meta.url);
const src = fs.readFileSync(new URL('../client/src/scene/surfaces.js', import.meta.url), 'utf8');
const block = src.slice(src.indexOf('export const SURFACES = {'), src.indexOf('};', src.indexOf('export const SURFACES = {')));
const ids = [...block.matchAll(/^\s+(\w+): \{ size:/gm)].map((m) => m[1]);

test('Texturen: jede Oberfläche gibt es als Farbe und Normal-Map in 1K, 2K und 4K (KTX2)', () => {
  assert.ok(ids.length >= 10);
  for (const id of ids) {
    for (const res of ['1k', '2k', '4k']) {
      for (const kind of ['color', 'normal']) {
        const file = new URL(`${res}/${id}-${kind}.ktx2`, HD);
        const head = fs.readFileSync(file).subarray(0, 12);
        assert.equal(head.toString('latin1', 1, 7), 'KTX 20', `${res}/${id}-${kind}`);
      }
    }
  }
});

test('Texturen: Quelle und CC0-Lizenz für jede Oberfläche vermerkt', () => {
  const manifest = JSON.parse(fs.readFileSync(new URL('manifest.json', HD), 'utf8'));
  const license = fs.readFileSync(new URL('LIZENZ.txt', HD), 'utf8');
  for (const id of ids) {
    assert.equal(manifest[id]?.license, 'CC0 1.0', id);
    assert.equal(manifest[id].mean.length, 3);
    assert.ok(license.includes(manifest[id].source.replace('ambientCG ', '')), id);
  }
});

test('Texturen: Decoder-Worker stammt aus der installierten three.js-Version', () => {
  const version = JSON.parse(fs.readFileSync(new URL('../node_modules/three/package.json', import.meta.url), 'utf8')).version;
  const worker = fs.readFileSync(new URL('../client/public/basis/ktx2-worker.js', import.meta.url), 'utf8');
  assert.ok(worker.includes(`three ${version}`), 'node scripts/textures/make-ktx2-worker.mjs ausführen');
  assert.ok(fs.existsSync(new URL('../client/public/basis/basis_transcoder.wasm', import.meta.url)));
});

test('Sicherheit: nur der Decoder-Worker darf new Function, die Seite nur WebAssembly', () => {
  const csp = (path) => {
    const headers = {};
    securityHeaders({ path }, { setHeader: (k, v) => { headers[k] = v; } }, () => {});
    return headers['Content-Security-Policy'].split('; ').find((d) => d.startsWith('script-src'));
  };
  assert.equal(csp('/'), "script-src 'self' 'wasm-unsafe-eval'");
  assert.equal(csp('/assets/index.js'), "script-src 'self' 'wasm-unsafe-eval'");
  assert.equal(csp(KTX2_WORKER), "script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'");
});

test('Sicherheit: eingebettete GLB-Texturen (blob:) dürfen per fetch geladen werden', () => {
  const headers = {};
  securityHeaders({ path: '/' }, { setHeader: (k, v) => { headers[k] = v; } }, () => {});
  const connect = headers['Content-Security-Policy'].split('; ').find((d) => d.startsWith('connect-src')).split(' ');
  assert.ok(connect.includes('blob:'), 'connect-src braucht blob: für die Waffentexturen');
});
