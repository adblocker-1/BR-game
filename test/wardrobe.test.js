import test from 'node:test';
import assert from 'node:assert/strict';
import { Group } from 'three';
import { CHARACTERS } from '../shared/characters.js';
import { cargo, makeHand, headwear, sleeves, uniform } from '../client/src/scene/wardrobe.js';

for (const def of CHARACTERS) {
  test(`Uniform von ${def.name} lässt sich für jedes Gelenk zusammenfügen`, () => {
    const model = { def, torso: new Group(), head: new Group() };
    uniform(model);
    headwear(model);
    const joints = [model.torso, model.head];
    for (const side of [-1, 1]) {
      const shoulder = new Group(), elbow = new Group(), hip = new Group(), knee = new Group();
      sleeves(def, shoulder, elbow, side);
      cargo(def, hip, knee, side);
      const wrist = new Group();
      makeHand(def, wrist, side);
      joints.push(wrist);
      for (const joint of [shoulder, elbow, hip, knee]) {
        assert.equal(joint.children.length, 1);
        joints.push(joint);
      }
    }
    assert.ok(model.torso.children.length > 0);
    for (const joint of joints) {
      for (const { geometry } of joint.children) {
        const { position, normal, color } = geometry.attributes;
        for (const attr of [position, normal, color]) {
          assert.equal(attr.count, position.count);
          assert.ok(attr.array.every(Number.isFinite));
        }
        assert.ok(geometry.index.array.every(i => i < position.count));
        geometry.dispose();
      }
    }
  });
}
