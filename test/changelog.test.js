import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CHANGELOG, LATEST_VERSION } from '../client/src/changelog.js';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)));
const semver = (v) => v.split('.').map(Number);
const newer = (a, b) => {
  const [x, y] = [semver(a), semver(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
};

test('Neuester Changelog-Eintrag passt zur Version in package.json', () => {
  assert.equal(LATEST_VERSION, pkg.version);
});

test('Changelog-Einträge sind vollständig und absteigend sortiert', () => {
  for (const [i, entry] of CHANGELOG.entries()) {
    assert.match(entry.version, /^\d+\.\d+\.\d+$/);
    assert.match(entry.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(entry.title);
    assert.ok(entry.changes.length > 0, `${entry.version} hat keine Änderungen`);
    for (const c of entry.changes) {
      assert.ok(['neu', 'besser', 'fix'].includes(c.type), `unbekannter Typ ${c.type}`);
      assert.ok(c.text.trim());
    }
    if (i > 0) assert.ok(newer(CHANGELOG[i - 1].version, entry.version), `${CHANGELOG[i - 1].version} muss neuer sein als ${entry.version}`);
  }
});
