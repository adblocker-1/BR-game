import test from 'node:test';
import assert from 'node:assert/strict';
import { Group } from 'three';
import { CHARACTERS } from '../shared/characters.js';
import { drape } from '../client/src/scene/silk.js';

for (const def of CHARACTERS) {
  test(`${def.name} – Stoff behält Anker und Länge bei Kurven, Fall und Tabwechsel`, () => {
    const torso = new Group();
    const panels = drape(def, torso);
    assert.ok(panels.length);
    for (const cloth of panels) {
      const anchor = cloth.nodes[0].pos.clone();
      const tip = cloth.nodes.at(-1).pos;
      const length = cloth.step * (cloth.nodes.length - 1);
      const initial = tip.clone();
      for (let i=0; i<180; i++) {
        const dt = i===90 ? 5 : [1/30,1/60,1/144][i%3];
        cloth.update(dt, i<90 ? 14 : 0, Math.sin(i/15), -0.75, i<60 ? 1 : 0);
        if (i===55) assert.ok(initial.distanceTo(tip) > 0.1);
        assert.ok(anchor.equals(cloth.nodes[0].pos));
        assert.ok(anchor.distanceTo(tip) <= length+1e-6);
      }
      for (const attribute of Object.values(cloth.mesh.geometry.attributes)) {
        assert.ok(attribute.array.every(Number.isFinite));
      }
      cloth.mesh.geometry.dispose();
    }
  });
}
