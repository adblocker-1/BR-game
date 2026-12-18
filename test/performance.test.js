// Performance (1.34.0): Matrizen nur für Sichtbares, starre Teile zusammenfassen, dynamische Auflösung,
// Pixeldichte-Grenze und Voreinstellung beim ersten Start.
// Beides darf das Bild nicht verändern: gleiche Weltlagen, gleiche Flächen, gleiche Farben.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { updateVisibleMatrices, manualMatrices } from '../client/src/scene/matrices.js';
import { mergeStatic } from '../client/src/scene/merge.js';
import { toon, addOutline } from '../client/src/scene/toon.js';
import { DynamicResolution, detectPreset, isSoftwareRenderer, hasStoredSettings, defaultSettings, renderQuality, sanitize, matchPreset, PRESETS } from '../client/src/graphics.js';

const worldPos = (o) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);

test('Matrizen: unsichtbare Teilbäume werden übersprungen und beim Einblenden nachgeholt', () => {
  const scene = new THREE.Scene();
  const parent = new THREE.Group();
  const hidden = new THREE.Group();
  const child = new THREE.Mesh(new THREE.BoxGeometry());
  child.position.set(0, 1, 0);
  hidden.add(child);
  parent.add(hidden);
  scene.add(parent);
  updateVisibleMatrices(scene);
  assert.deepEqual(worldPos(child).toArray(), [0, 1, 0]);

  hidden.visible = false;
  parent.position.set(5, 0, 0);
  updateVisibleMatrices(scene);
  // Unsichtbar: nicht berechnet (alter Stand), aber zum Nachrechnen markiert
  assert.deepEqual(worldPos(child).toArray(), [0, 1, 0]);
  assert.equal(hidden.matrixWorldNeedsUpdate, true);

  hidden.visible = true;
  updateVisibleMatrices(scene);
  assert.deepEqual(worldPos(child).toArray(), [5, 1, 0]);
});

test('Matrizen: eigene Bewegung eines unsichtbaren Objekts zählt beim Einblenden', () => {
  const scene = new THREE.Scene();
  const a = new THREE.Group();
  scene.add(a);
  updateVisibleMatrices(scene);
  a.visible = false;
  a.position.set(0, 0, 3);
  updateVisibleMatrices(scene);
  a.visible = true;
  updateVisibleMatrices(scene);
  assert.deepEqual(worldPos(a).toArray(), [0, 0, 3]);
});

test('Matrizen: manualMatrices schaltet die Berechnung in renderer.render() ab', () => {
  const scene = new THREE.Scene();
  const update = manualMatrices(scene);
  assert.equal(scene.matrixWorldAutoUpdate, false);
  const m = new THREE.Group();
  m.position.x = 2;
  scene.add(m);
  update();
  assert.equal(worldPos(m).x, 2);
});

// Weltlage aller Eckpunkte eines (Teil-)Baums, je Material-Farbe sortiert
function surface(root) {
  root.updateMatrixWorld(true);
  const pts = [];
  const v = new THREE.Vector3();
  const c = new THREE.Color();
  root.traverse((o) => {
    if (!o.isMesh || o.userData.isOutline) return;
    const pos = o.geometry.attributes.position;
    const col = o.geometry.attributes.color;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
      if (col) c.fromBufferAttribute(col, i).multiply(o.material.color);
      else c.copy(o.material.color);
      pts.push(`${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}|${c.getHexString()}`);
    }
  });
  return pts.sort();
}

test('Zusammenfassen: gleiche Weltlage und Farben, weniger Meshes, Umrisse bleiben', () => {
  const root = new THREE.Group();
  root.position.set(3, 1, -2);
  root.rotation.y = 0.7;
  const colors = ['#ff0000', '#00ff00', '#ff0000', '#2244aa'];
  colors.forEach((col, i) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.1), toon(col));
    m.position.set(i * 0.5, 0.2 * i, 0);
    m.rotation.z = i * 0.3;
    if (i % 2 === 0) addOutline(m, 0.01);
    root.add(m);
  });
  const before = surface(root);
  const saved = mergeStatic(root);
  assert.ok(saved >= 3, `eingespart: ${saved}`);
  const meshes = root.children.filter((o) => o.isMesh && !o.userData.isOutline);
  assert.equal(meshes.length, 1, 'alle Toon-Farben in einem Mesh (Vertexfarben)');
  assert.equal(root.children.filter((o) => o.userData.isOutline).length, 1, 'ein Umriss-Mesh');
  assert.deepEqual(surface(root), before);
});

test('Zusammenfassen: Teile mit Verweis (keep), unsichtbare Teile und bewegliche Gruppen bleiben', () => {
  const root = new THREE.Group();
  const mat = toon('#abcdef');
  const a = new THREE.Mesh(new THREE.BoxGeometry(), mat);
  const b = new THREE.Mesh(new THREE.BoxGeometry(), mat);
  const kept = new THREE.Mesh(new THREE.BoxGeometry(), mat);
  kept.userData.keep = true;
  const hidden = new THREE.Mesh(new THREE.BoxGeometry(), mat);
  hidden.visible = false;
  const wheel = new THREE.Group();
  wheel.add(new THREE.Mesh(new THREE.BoxGeometry(), mat));
  root.add(a, b, kept, hidden, wheel);
  mergeStatic(root);
  assert.ok(!a.parent && !b.parent);
  assert.equal(kept.parent, root);
  assert.equal(hidden.parent, root);
  assert.equal(wheel.parent, root);
  assert.equal(wheel.children.length, 1);
});

test('Zusammenfassen: gespiegelte Teile behalten die Vorderseite (Umlaufsinn)', () => {
  const root = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial();
  const normal = new THREE.Mesh(new THREE.PlaneGeometry(), mat);
  const mirrored = new THREE.Mesh(new THREE.PlaneGeometry(), mat);
  mirrored.scale.x = -1;
  mirrored.position.z = 2;
  root.add(normal, mirrored);
  mergeStatic(root);
  const geo = root.children[0].geometry;
  // Flächennormale aus dem Umlaufsinn jedes Dreiecks muss bei beiden Teilen nach +z zeigen
  const pos = geo.attributes.position, idx = geo.index;
  const [p0, p1, p2] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < idx.count; i += 3) {
    p0.fromBufferAttribute(pos, idx.getX(i));
    p1.fromBufferAttribute(pos, idx.getX(i + 1));
    p2.fromBufferAttribute(pos, idx.getX(i + 2));
    const n = p1.sub(p0).cross(p2.sub(p0));
    assert.ok(n.z > 0, `Dreieck ${i / 3} zeigt nach hinten`);
  }
});

test('Zusammenfassen: quantisierte glTF-Attribute (Int16, normalisiert) bleiben unbeschädigt', () => {
  const root = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial();
  const parts = [0, 1].map((i) => {
    const g = new THREE.BufferGeometry();
    const q = new Int16Array([0, 0, 0, 32767, 0, 0, 0, 32767, 0]);
    g.setAttribute('position', new THREE.BufferAttribute(q, 3, true));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    g.setIndex([0, 1, 2]);
    const m = new THREE.Mesh(g, mat);
    m.scale.setScalar(4); // glTF gleicht die Quantisierung über die Knotenskalierung aus
    m.position.x = i * 10;
    return m;
  });
  root.add(...parts);
  const before = surface(root);
  mergeStatic(root);
  assert.equal(root.children.length, 1);
  assert.deepEqual(surface(root), before);
});

test('Zusammenfassen: geteilte Geometrie für gleiche Bauart (cacheKey)', () => {
  const geo = new THREE.BoxGeometry();
  geo.userData.shared = true;
  const build = (color) => {
    const g = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(geo, toon(color));
      m.position.x = i;
      g.add(m);
    }
    mergeStatic(g, { cacheKey: 'test' });
    return g.children[0];
  };
  const a = build('#123456');
  const b = build('#123456');
  assert.equal(a.geometry, b.geometry);
  assert.equal(a.geometry.userData.shared, true);
});

// ---------- Sichtbare Anpassungen für schwache Geräte ----------

// n Bilder mit gleichem Abstand einspeisen, letzte Änderung zurückgeben
function feed(dr, ms, seconds, target = 60) {
  let last = null;
  for (let t = 0; t < seconds * 1000; t += ms) {
    const k = dr.update(ms, target);
    if (k !== null) last = k;
  }
  return last;
}

test('Dynamische Auflösung: bei 60 FPS bleibt alles bei 100 %', () => {
  const dr = new DynamicResolution();
  assert.equal(feed(dr, 16.7, 20), null);
  assert.equal(dr.scale, 1);
});

test('Dynamische Auflösung: bei 35 FPS sinkt sie in Stufen bis höchstens 70 %', () => {
  const dr = new DynamicResolution();
  feed(dr, 1000 / 35, 1.5);
  assert.equal(dr.scale, 0.9);
  feed(dr, 1000 / 35, 20);
  assert.equal(dr.scale, 0.7);
});

test('Dynamische Auflösung: mit Luft geht sie langsam zurück auf 100 %', () => {
  const dr = new DynamicResolution();
  feed(dr, 1000 / 35, 20);
  feed(dr, 16.7, 60);
  assert.equal(dr.scale, 1);
});

test('Dynamische Auflösung: Pendeln wird mit wachsender Wartezeit gebremst', () => {
  const dr = new DynamicResolution();
  feed(dr, 30, 2); // runter auf 0,9
  let changes = 0;
  // Gerät schafft 60 nur bei 0,9: jedes Hochschalten wird sofort wieder zu langsam
  for (let t = 0; t < 120000; t += 16.7) {
    const ms = dr.scale > 0.9 ? 30 : 16.7;
    if (dr.update(ms, 60) !== null) changes++;
  }
  assert.ok(changes <= 12, `zu viele Wechsel: ${changes}`);
  assert.ok(dr.raiseWait >= 16);
});

test('Dynamische Auflösung: FPS-Limit 30 gilt als Ziel, Hintergrund-Pausen zählen nicht', () => {
  const dr = new DynamicResolution();
  assert.equal(feed(dr, 33.4, 10, 30), null);
  assert.equal(dr.update(5000), null);
  assert.equal(dr.scale, 1);
});

test('Erster Start: Voreinstellung nach Grafikkarte', () => {
  assert.equal(detectPreset('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)', 8), 'low');
  assert.equal(detectPreset('ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)', 8), 'medium');
  assert.equal(detectPreset('ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)', 8), 'medium');
  assert.equal(detectPreset('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)', 12), 'high');
  assert.equal(detectPreset('ANGLE (AMD, AMD Radeon RX 6700 XT Direct3D11 vs_5_0 ps_5_0, D3D11)', 16), 'high');
  assert.equal(detectPreset('ANGLE (NVIDIA, NVIDIA GeForce GTX 1060)', 4), 'medium');
  assert.equal(detectPreset('', 0), 'high');
});

test('Erster Start wird erkannt, gespeicherte Einstellungen bleiben', () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  assert.equal(hasStoredSettings(storage), false);
  storage.setItem('kumo.graphics', '{"preset":"ultra"}');
  assert.equal(hasStoredSettings(storage), true);
});

test('Pixeldichte: Hoch höchstens 1,5×, Ultra 2×; alte Einstellungen passen weiter zur Voreinstellung', () => {
  assert.equal(renderQuality(defaultSettings('high')).pixelRatio, 1.5);
  assert.equal(renderQuality(defaultSettings('ultra')).pixelRatio, 2);
  assert.equal(renderQuality(defaultSettings('low')).pixelRatio, 1);
  // Gespeichert vor 1.34.0 (ohne pixelRatio): bleibt „Hoch“, nicht „Eigene“
  const old = { ...defaultSettings('high') };
  delete old.pixelRatio;
  delete old.dynamicRes;
  const s = sanitize(old);
  assert.equal(s.preset, 'high');
  assert.equal(s.pixelRatio, PRESETS.high.pixelRatio);
  assert.equal(s.dynamicRes, true);
  assert.equal(matchPreset({ ...s, pixelRatio: 2 }), 'custom');
});

test('Software-Rendering wird erkannt (Warnung im Hauptmenü)', () => {
  assert.equal(isSoftwareRenderer('llvmpipe (LLVM 19.1.1, 256 bits)'), true);
  assert.equal(isSoftwareRenderer('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)'), true);
  assert.equal(isSoftwareRenderer('Intel -- Mesa Intel(R) HD Graphics 630 (KBL GT2)'), false);
  assert.equal(isSoftwareRenderer('AMD -- AMD Radeon RX Vega M GL Graphics (radeonsi, vegam, ACO)'), false);
  assert.equal(isSoftwareRenderer(''), false);
});
