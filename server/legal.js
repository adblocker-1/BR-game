// Impressum und Datenschutzerklärung mit den Angaben des Betreibers ausliefern.
//
// Die persönlichen Angaben stehen absichtlich nicht im Repository, sondern in einer
// JSON-Datei auf dem Server (Standard: impressum.json neben der Datenbank, änderbar mit
// LEGAL_INFO). Die HTML-Seiten im Build enthalten Platzhalter wie {{NAME}}, die hier beim
// Ausliefern ersetzt werden. Beispiel: deploy/impressum.example.json
import fs from 'node:fs';
import path from 'node:path';

export const LEGAL_PAGES = ['impressum', 'datenschutz'];
export const LEGAL_FIELDS = ['name', 'strasse', 'ort', 'land', 'email'];
const MISSING = '[Angabe fehlt]';

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Liest die Betreiberangaben. Gibt { info, missing, error } zurück, wirft nie. */
export function loadLegalInfo(file) {
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    return { info: {}, missing: [...LEGAL_FIELDS], error: err.code === 'ENOENT' ? 'Datei fehlt' : err.message };
  }
  const info = {};
  for (const key of LEGAL_FIELDS) {
    const v = typeof raw?.[key] === 'string' ? raw[key].trim() : '';
    if (v) info[key] = v;
  }
  return { info, missing: LEGAL_FIELDS.filter((k) => !info[k]), error: null };
}

/** Ersetzt {{NAME}}, {{STRASSE}} … in einer Seite. Fehlende Werte werden sichtbar markiert. */
export function fillLegalPage(html, info) {
  return html.replace(/\{\{([A-Z]+)\}\}/g, (all, key) => {
    const field = key.toLowerCase();
    if (!LEGAL_FIELDS.includes(field)) return all;
    return info[field] ? escapeHtml(info[field]) : MISSING;
  });
}

/**
 * Express-Middleware für /impressum(.html) und /datenschutz(.html).
 * Die Datei wird bei jedem Abruf neu gelesen: Änderungen gelten ohne Neustart.
 */
export function legalPages({ distDir, infoFile, log }) {
  const first = loadLegalInfo(infoFile);
  if (first.error || first.missing.length) {
    log.warn(`[Impressum] ${infoFile}: ${first.error || `es fehlen ${first.missing.join(', ')}`}. Vorlage: deploy/impressum.example.json`);
  }
  const pattern = new RegExp(`^/(${LEGAL_PAGES.join('|')})(?:\\.html)?$`);
  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const m = pattern.exec(req.path);
    if (!m) return next();
    let html;
    try {
      html = fs.readFileSync(path.join(distDir, `${m[1]}.html`), 'utf8');
    } catch {
      return next();
    }
    const { info } = loadLegalInfo(infoFile);
    res.setHeader('Cache-Control', 'no-cache');
    res.type('html').send(fillLegalPage(html, info));
  };
}
