// Replays (1.49.0): Aufnahme der Partien als gzip-Datei je Partie, Aufräumen und HTTP-Abruf.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { randomBytes } from 'node:crypto';
import express from 'express';
import { ReplayEncoder, REPLAY_VERSION, REPLAY_ID } from '../shared/replay.js';
import { PROTOCOL_VERSION } from '../shared/constants.js';
import { hashSessionToken, readCookie, SESSION_COOKIE } from './auth.js';

// Obergrenze je Aufnahme (komprimiert). Eine Partie mit 100 Teilnehmenden braucht etwa 1–3 MB.
export const REPLAY_MAX_BYTES = 40 * 1024 * 1024;
const ID_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
// Diese Raum-Ereignisse kommen mit in die Aufnahme (Killfeed, Siegeszeitlupe, Ergebnis)
export const RECORDED_EVENTS = new Set(['feed', 'finale', 'matchEnd']);

export function newReplayId() {
  const bytes = randomBytes(12);
  let id = '';
  for (const b of bytes) id += ID_CHARS[b % ID_CHARS.length];
  return id;
}

/** Eine laufende Aufnahme. Schreibt fortlaufend (wenig Speicher), erst am Ende wird die Datei sichtbar. */
export class ReplayRecorder {
  constructor({ dir, id, start, log = console, maxBytes = REPLAY_MAX_BYTES }) {
    this.id = id;
    this.dir = dir;
    this.log = log;
    this.maxBytes = maxBytes;
    this.file = path.join(dir, `${id}.kr.gz`);
    this.part = `${this.file}.part`;
    this.encoder = new ReplayEncoder();
    this.bytes = 0;
    this.lines = 0;
    this.truncated = false;
    this.closed = false;
    this.failed = false;
    fs.mkdirSync(dir, { recursive: true });
    this.out = fs.createWriteStream(this.part);
    this.out.on('error', (err) => this.fail(err));
    this.gzip = zlib.createGzip({ level: 6 });
    this.gzip.on('data', (chunk) => {
      this.bytes += chunk.length;
    });
    this.gzip.on('error', (err) => this.fail(err));
    this.gzip.pipe(this.out);
    this.write({ v: REPLAY_VERSION, id, protocol: PROTOCOL_VERSION, createdAt: new Date().toISOString(), start });
  }

  fail(err) {
    if (this.failed) return;
    this.failed = true;
    this.log.error?.(`[Replay ${this.id}] Aufnahme fehlgeschlagen: ${err.message}`);
    this.abort();
  }

  write(obj) {
    if (this.closed || this.truncated) return;
    if (this.bytes > this.maxBytes) {
      this.truncated = true;
      return;
    }
    this.gzip.write(`${JSON.stringify(obj)}\n`);
    this.lines++;
  }

  frame(common) {
    if (this.closed || this.truncated) return;
    this.write({ f: this.encoder.encode(common) });
  }

  event(name, t, data) {
    this.write({ e: name, t: Math.round(t * 1000) / 1000, d: data });
  }

  // Aufnahme abschließen; done(bytes) wird gerufen, sobald die Datei fertig auf der Platte liegt
  finish(end, done = () => {}) {
    if (this.closed) return;
    const wasTruncated = this.truncated;
    this.truncated = false; // das Ende immer noch schreiben
    this.write({ end: { ...end, truncated: wasTruncated } });
    this.closed = true;
    this.out.on('finish', () => {
      if (this.failed) return;
      fs.rename(this.part, this.file, (err) => {
        if (err) {
          this.log.error?.(`[Replay ${this.id}] konnte nicht gespeichert werden: ${err.message}`);
          return;
        }
        let size = this.bytes;
        try {
          size = fs.statSync(this.file).size;
        } catch { /* Größe aus dem Zähler */ }
        done(size);
      });
    });
    this.gzip.end();
  }

  // Aufnahme verwerfen (Partie ohne Ende, z. B. alle Menschen gegangen)
  abort() {
    if (this.closed && !this.failed) return;
    this.closed = true;
    try {
      this.gzip.unpipe(this.out);
      this.gzip.destroy();
      this.out.destroy();
    } catch { /* schon zu */ }
    fs.rm(this.part, { force: true }, () => {});
  }
}

/**
 * Verwaltung: neue Aufnahmen starten, fertige in die Datenbank eintragen, alte löschen.
 * enabled = false (oder REPLAY_MAX=0) schaltet Aufnahmen ab.
 */
export class ReplayStore {
  constructor({ dir, db, log = console, days = 14, max = 500, maxMb = 2000 }) {
    this.dir = dir;
    this.db = db;
    this.log = log;
    this.days = days;
    this.max = max;
    this.maxBytes = maxMb * 1024 * 1024;
    this.enabled = !!db?.available && max > 0 && days > 0;
    if (this.enabled) {
      try {
        fs.mkdirSync(dir, { recursive: true });
        // Reste abgebrochener Aufnahmen (Server-Neustart mitten in der Partie)
        for (const f of fs.readdirSync(dir)) if (f.endsWith('.part')) fs.rmSync(path.join(dir, f), { force: true });
      } catch (err) {
        this.log.error?.(`[Replay] Ordner ${dir} nicht nutzbar (${err.message}), Replays sind aus.`);
        this.enabled = false;
      }
    }
  }

  start(start) {
    if (!this.enabled) return null;
    try {
      return new ReplayRecorder({ dir: this.dir, id: newReplayId(), start, log: this.log });
    } catch (err) {
      this.log.error?.(`[Replay] Aufnahme konnte nicht starten: ${err.message}`);
      return null;
    }
  }

  // Nach finish(): Kopfdaten speichern und aufräumen
  saved(info) {
    this.db.saveReplay(info);
    this.prune();
  }

  prune() {
    const before = new Date(Date.now() - this.days * 86400e3).toISOString();
    const ids = this.db.replaysToPrune(before, this.max, this.maxBytes);
    for (const id of ids) {
      this.db.deleteReplay(id);
      fs.rm(this.fileOf(id), { force: true }, () => {});
    }
    if (ids.length) this.log.info?.(`[Replay] ${ids.length} alte Aufnahme(n) gelöscht`);
  }

  fileOf(id) {
    return path.join(this.dir, `${id}.kr.gz`);
  }
}

/** HTTP: /api/replays/mine (eigene Aufnahmen), /api/replays/:id/meta, /api/replays/:id (Datei) */
export function replayRouter({ store, db }) {
  const router = express.Router();
  router.get('/mine', (req, res) => {
    const account = db.sessionAccount(hashSessionToken(readCookie(req.headers.cookie, SESSION_COOKIE)));
    if (!account) {
      res.json({ ok: true, signedIn: false, replays: [] });
      return;
    }
    // lastClip: Highlight der letzten Siegpartie (1.53.0), solange deren Replay existiert
    res.json({ ok: true, signedIn: true, replays: db.myReplays(account.id, 30), lastClip: db.lastWinClip?.(account.id) || null });
  });
  router.get('/:id/meta', (req, res) => {
    const id = req.params.id;
    const info = REPLAY_ID.test(id) ? db.replayInfo(id) : null;
    if (!info) {
      res.status(404).json({ ok: false, error: 'Replay not found (it may have expired).' });
      return;
    }
    res.json({ ok: true, replay: info });
  });
  router.get('/:id', (req, res) => {
    const id = req.params.id;
    if (!REPLAY_ID.test(id) || !store.enabled) {
      res.status(404).json({ ok: false, error: 'Replay not found.' });
      return;
    }
    const file = store.fileOf(id);
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) {
        res.status(404).json({ ok: false, error: 'Replay not found (it may have expired).' });
        return;
      }
      // Rohdaten (gzip) – der Browser entpackt selbst (DecompressionStream). Kein Content-Encoding, damit
      // Proxys die Datei nicht anfassen; die Datei ändert sich nie.
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Length', st.size);
      res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
      res.setHeader('Content-Disposition', `attachment; filename="kumo-replay-${id}.kr.gz"`);
      fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
    });
  });
  return router;
}
