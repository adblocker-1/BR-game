// Replays (1.49.0): Kodierung verlustfrei, Aufnahme im Raum, Datei, Abruf über HTTP, Aufräumen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { TICK_DT } from '../shared/constants.js';
import { Room } from '../server/game/Room.js';
import { ReplayStore, newReplayId } from '../server/replays.js';
import { ReplayDecoder, ReplayEncoder, REPLAY_ID, formatReplayTime } from '../shared/replay.js';

const silent = { info() {}, warn() {}, error() {} };

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'kumo-replay-'));
}

function fakeDb() {
  const saved = [];
  return {
    saved,
    available: true,
    saveReplay: (r) => saved.push(r),
    replaysToPrune: () => [],
    deleteReplay() {},
    recordMatch: () => null,
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await sleep(20);
  }
  return false;
}

test('IDs: 12 Zeichen, zufällig, passen zum Muster', () => {
  const ids = new Set(Array.from({ length: 200 }, () => newReplayId()));
  assert.equal(ids.size, 200);
  for (const id of ids) assert.match(id, REPLAY_ID);
  assert.equal(REPLAY_ID.test('../etc/passwd'), false);
  assert.equal(formatReplayTime(125.7), '2:05');
});

test('Kodierung: Figuren, Fahrzeuge, Kader und Zone kommen unverändert zurück', () => {
  const enc = new ReplayEncoder();
  const dec = new ReplayDecoder();
  const frames = [
    { t: 1.5, a: 3, ta: 3, z: { x: 1 }, p: [[1, 10.25, 2, -3.5, 1.234, -0.1, 100, 0, 5, 2, 0, 1, 0, 0], [2, 0, 0, 0, 6.2, 0, 80, 20, 1, 0, 1, 0, 5, 0]], r: [[1, 1, 0], [2, 1, 1], [3, 1, 0]], fx: [{ k: 't', s: 1 }], la: [], lr: [], v: [[9, 0, 1, 2, 3, 0.5, 300, 0, 0, 0, [0, 0], 1]] },
    { t: 1.567, a: 3, ta: 3, z: { x: 1 }, p: [[1, 10.5, 2, -3.25, 1.3, -0.1, 90, 0, 5, 2, 0, 1, 0, 0], [3, 5, 5, 5, 0, 0, 100, 0, 1, 0, 0, 0, 0, 0]], r: [[1, 1, 0], [2, 0, 1], [3, 1, 0]], fx: [], la: [{ i: 4 }], lr: [2], v: [[9, 0, 1.5, 2, 3, 0.5, 300, 1, 4, 0, [1, 0], 1]], ad: [[1, 2, 3, 4, 5, 0, 0]] },
    { t: 1.633, a: 2, ta: 2, z: { x: 2 }, p: [[1, 10.5, 2, -3.25, 1.3, -0.1, 90, 0, 5, 2, 1, 1, 0, 0]], r: [[1, 1, 1], [2, 0, 1], [3, 0, 0]], fx: [], la: [], lr: [], v: [], bk: [7] },
  ];
  for (const f of frames) {
    const line = JSON.parse(JSON.stringify(enc.encode(f)));
    const out = dec.decode(line);
    assert.equal(out.t, f.t);
    assert.deepEqual(out.p, f.p);
    assert.deepEqual(out.v, f.v);
    assert.deepEqual(out.z, f.z);
    assert.equal(out.a, f.a);
    assert.deepEqual(out.r.sort((x, y) => x[0] - y[0]), f.r);
    assert.deepEqual(out.la, f.la);
    assert.deepEqual(out.lr, f.lr);
    assert.deepEqual(out.bk, f.bk);
  }
  // Versorgungskiste: bleibt bestehen, bis sie aus dem Snapshot verschwindet
  const cp = dec.checkpoint();
  const next = dec.decode(enc.encode({ ...frames[2], t: 1.7, bk: undefined }));
  assert.equal(next.ad, undefined, 'Kisten entfallen');
  dec.restore(cp);
  assert.equal(dec.t, 1633);
});

test('Ganze Partie: Aufnahme ist vollständig, Bilder stimmen mit den gesendeten Snapshots überein', async () => {
  const dir = tmpDir();
  const db = fakeDb();
  const store = new ReplayStore({ dir, db, log: silent });
  const sentEnd = [];
  const transport = { toRoom: (id, ev, d) => { if (ev === 'matchEnd') sentEnd.push(d); }, toSocket() {}, leaveRoom() {} };
  const room = new Room({ id: 'RP-1', mode: 'single', code: null, maxPlayers: 20, lobbyWait: 30, transport, db, log: silent, seed: 99, map: 'bergtal', replays: store });
  room.addHuman('s', 'Tester', 'aiko');
  const originals = [];
  let n = 0;
  while (room.state !== 'playing') room.tick(TICK_DT);
  const rec = room.recorder;
  assert.ok(rec, 'Aufnahme läuft');
  const frame = rec.frame.bind(rec);
  rec.frame = (c) => {
    originals.push(JSON.parse(JSON.stringify(c)));
    frame(c);
  };
  for (; n < 30 * 40 && room.state === 'playing'; n++) {
    room.queueInput('s', { s: n + 1, k: 0, y: 0, p: 0, w: -1, v: null, h: 0 });
    room.tick(TICK_DT);
  }
  room.endMatch(null);
  assert.equal(sentEnd[0].replay, rec.id, 'Ergebnis nennt die Replay-ID');
  assert.ok(await waitFor(() => db.saved.length === 1), 'eingetragen');
  assert.equal(db.saved[0].id, rec.id);
  assert.ok(db.saved[0].bytes > 1000);
  const file = path.join(dir, `${rec.id}.kr.gz`);
  assert.ok(fs.existsSync(file));
  assert.ok(!fs.existsSync(`${file}.part`));
  const lines = zlib.gunzipSync(fs.readFileSync(file)).toString().trim().split('\n').map((l) => JSON.parse(l));
  const head = lines[0];
  assert.equal(head.v, 1);
  assert.equal(head.start.map, 'bergtal');
  assert.equal(head.start.you, 0);
  assert.equal(head.start.players.length, room.players.size);
  const dec = new ReplayDecoder();
  const frames = lines.filter((l) => l.f).map((l) => dec.decode(l.f));
  assert.equal(frames.length, originals.length);
  for (let i = 0; i < frames.length; i += 37) {
    assert.deepEqual(frames[i].p, originals[i].p, `Bild ${i}`);
    assert.equal(frames[i].t, originals[i].t);
    assert.deepEqual(frames[i].v, originals[i].v);
  }
  // Alle Figuren sind drin (Gottesblick), nicht nur die sichtbaren
  assert.equal(frames[5].p.length, room.players.size);
  assert.ok(lines.some((l) => l.e === 'matchEnd'));
  assert.ok(lines[lines.length - 1].end);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Alle Menschen gehen mitten in der Partie: keine Datei bleibt liegen', async () => {
  const dir = tmpDir();
  const db = fakeDb();
  const store = new ReplayStore({ dir, db, log: silent });
  const room = new Room({ id: 'RP-2', mode: 'single', code: null, maxPlayers: 10, lobbyWait: 30, transport: { toRoom() {}, toSocket() {}, leaveRoom() {} }, db, log: silent, seed: 5, map: 'bergtal', replays: store });
  room.addHuman('s', 'Tester', 'aiko');
  while (room.state !== 'playing') room.tick(TICK_DT);
  for (let i = 0; i < 60; i++) room.tick(TICK_DT);
  room.removeHuman('s', 'leave');
  assert.equal(room.state, 'closed');
  await sleep(200);
  assert.deepEqual(fs.readdirSync(dir), []);
  assert.equal(db.saved.length, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Trainingsplatz und ohne Datenbank: keine Aufnahme', () => {
  const dir = tmpDir();
  const off = new ReplayStore({ dir, db: { available: false }, log: silent });
  assert.equal(off.enabled, false);
  assert.equal(off.start({}), null);
  const store = new ReplayStore({ dir, db: fakeDb(), log: silent });
  const room = new Room({ id: 'T-9', mode: 'training', code: null, maxPlayers: 1, lobbyWait: 30, transport: { toRoom() {}, toSocket() {}, leaveRoom() {} }, db: null, log: silent, seed: 4, map: 'training', fillBots: false, replays: store });
  room.addHuman('s', 'Tester', 'aiko');
  while (room.state !== 'playing') room.tick(TICK_DT);
  assert.equal(room.recorder, null);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Aufräumen: zu alte und überzählige Aufnahmen werden mit Datei gelöscht', () => {
  const dir = tmpDir();
  const deleted = [];
  const db = { available: true, replaysToPrune: () => ['AAAAAAAAAAAA'], deleteReplay: (id) => deleted.push(id), saveReplay() {} };
  const store = new ReplayStore({ dir, db, log: silent });
  fs.writeFileSync(store.fileOf('AAAAAAAAAAAA'), 'x');
  fs.writeFileSync(path.join(dir, 'BBBBBBBBBBBB.kr.gz.part'), 'x');
  new ReplayStore({ dir, db, log: silent }); // Neustart: halbe Aufnahmen weg
  assert.equal(fs.existsSync(path.join(dir, 'BBBBBBBBBBBB.kr.gz.part')), false);
  store.prune();
  assert.deepEqual(deleted, ['AAAAAAAAAAAA']);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Kodierung: Kuppeln, Funktürme und TDM-Stand bleiben erhalten und verschwinden wieder', () => {
  const enc = new ReplayEncoder();
  const dec = new ReplayDecoder();
  const base = { a: 2, ta: 2, z: [0, 0, 100], p: [], r: [], fx: [], la: [], lr: [], v: [] };
  const f1 = { ...base, t: 1, dm: [[5, 10, 2, 20, 6, 8]], bu: [3], ev: { s: [1, 2], t: 120 } };
  const f2 = { ...base, t: 1.1, dm: [[5, 10, 2, 20, 6, 7.9]], bu: [3], ev: { s: [1, 2], t: 120 } };
  const f3 = { ...base, t: 1.2, bu: [3, 4] };
  const out1 = dec.decode(enc.encode(f1));
  assert.deepEqual(out1.dm, f1.dm);
  assert.deepEqual(out1.bu, [3]);
  assert.deepEqual(out1.ev, f1.ev);
  const e2 = enc.encode(f2);
  assert.equal('bu' in e2, false, 'unveränderte Funktürme werden nicht wiederholt');
  const out2 = dec.decode(e2);
  assert.deepEqual(out2.dm, f2.dm);
  assert.deepEqual(out2.bu, [3]);
  const out3 = dec.decode(enc.encode(f3));
  assert.equal(out3.dm, undefined);
  assert.equal(out3.ev, undefined);
  assert.deepEqual(out3.bu, [3, 4]);
});
