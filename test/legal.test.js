import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadLegalInfo, fillLegalPage, legalPages, LEGAL_FIELDS } from '../server/legal.js';

const PUBLIC = path.resolve(import.meta.dirname, '../client/public');

test('Impressum und Datenschutz enthalten nur Platzhalter, keine persönlichen Daten', () => {
  for (const page of ['impressum.html', 'datenschutz.html']) {
    const html = fs.readFileSync(path.join(PUBLIC, page), 'utf8');
    for (const f of LEGAL_FIELDS) assert.match(html, new RegExp(`\\{\\{${f.toUpperCase()}\\}\\}`), `${page}: {{${f.toUpperCase()}}}`);
    assert.doesNotMatch(html, /\{\{(?![A-Z]+\}\})/, `${page}: kaputter Platzhalter`);
    // keine Skripte (CSP) und keine fremden Schriften/Stile
    assert.doesNotMatch(html, /<script/i);
    assert.doesNotMatch(html, /<link[^>]+href="https?:/i);
  }
});

test('Startbildschirm und Menü verlinken Impressum und Datenschutz', () => {
  const html = fs.readFileSync(path.resolve(import.meta.dirname, '../client/index.html'), 'utf8');
  // Je eine Leiste auf Startbildschirm und Menü (die Sperrmeldung verlinkt das Impressum zusätzlich)
  const navs = html.match(/<nav class="recht-links"[\s\S]*?<\/nav>/g) || [];
  assert.equal(navs.length, 2);
  for (const nav of navs) {
    assert.match(nav, /href="\/impressum\.html"/);
    assert.match(nav, /href="\/datenschutz\.html"/);
    assert.match(nav, /href="\/status\/"/);
  }
});

test('fillLegalPage ersetzt Platzhalter, maskiert HTML und markiert Fehlendes', () => {
  const out = fillLegalPage('<p>{{NAME}}|{{ORT}}|{{EMAIL}}|{{UNBEKANNT}}</p>', { name: 'A <b>&', ort: '1 X' });
  assert.equal(out, '<p>A &lt;b&gt;&amp;|1 X|[Angabe fehlt]|{{UNBEKANNT}}</p>');
});

test('loadLegalInfo: fehlende Datei, Teilangaben, kaputtes JSON', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'legal-'));
  assert.equal(loadLegalInfo(path.join(dir, 'nix.json')).error, 'Datei fehlt');
  fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify({ name: ' Max ', email: '', ort: 5 }));
  const a = loadLegalInfo(path.join(dir, 'a.json'));
  assert.deepEqual(a.info, { name: 'Max' });
  assert.deepEqual(a.missing, ['strasse', 'ort', 'land', 'email']);
  fs.writeFileSync(path.join(dir, 'b.json'), '{kaputt');
  assert.ok(loadLegalInfo(path.join(dir, 'b.json')).error);
});

test('legalPages liefert gefüllte Seiten unter /impressum und /datenschutz.html', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'legal-'));
  fs.writeFileSync(path.join(dir, 'impressum.html'), '<p>{{NAME}}</p>');
  fs.writeFileSync(path.join(dir, 'datenschutz.html'), '<p>{{EMAIL}}</p>');
  const infoFile = path.join(dir, 'info.json');
  fs.writeFileSync(infoFile, JSON.stringify({ name: 'Erika', strasse: 'S', ort: 'O', land: 'L', email: 'e@x.de' }));
  const warns = [];
  const mw = legalPages({ distDir: dir, infoFile, log: { warn: (m) => warns.push(m) } });
  assert.equal(warns.length, 0);
  const call = (p, method = 'GET') => {
    let body = null; let nexted = false;
    const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, type() { return this; }, send(b) { body = b; } };
    mw({ method, path: p }, res, () => { nexted = true; });
    return { body, nexted, res };
  };
  assert.equal(call('/impressum').body, '<p>Erika</p>');
  assert.equal(call('/impressum.html').body, '<p>Erika</p>');
  assert.equal(call('/datenschutz.html').body, '<p>e@x.de</p>');
  assert.equal(call('/datenschutz').res.headers['Cache-Control'], 'no-cache');
  assert.ok(call('/index.html').nexted);
  assert.ok(call('/impressum', 'POST').nexted);
  // Änderungen an der Datei gelten sofort
  fs.writeFileSync(infoFile, JSON.stringify({ name: 'Neu' }));
  assert.equal(call('/impressum').body, '<p>Neu</p>');
  // fehlende Datei: Warnung beim Start
  legalPages({ distDir: dir, infoFile: path.join(dir, 'fehlt.json'), log: { warn: (m) => warns.push(m) } });
  assert.match(warns[0], /Datei fehlt/);
});
