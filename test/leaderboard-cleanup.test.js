// Tests für die Bereinigung der Rangliste von Standardnamen (Spieler1234) beim Serverstart.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../server/db.js';
import { defaultName, isGenericName, sanitizeName } from '../server/game/validation.js';
import { BOT_NAMES } from '../shared/characters.js';

const silent = { info() {}, warn() {}, error() {} };

function tempDbPath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kumo-rangliste-'));
  return { dir, file: path.join(dir, 'test.db') };
}

let matchNo = 0;
function match(participants) {
  matchNo++;
  return {
    roomId: `r${matchNo}`,
    mode: 'multi',
    seed: matchNo,
    startedAt: '2026-12-15T20:00:00.000Z',
    endedAt: '2026-12-15T20:10:00.000Z',
    duration: 600,
    winner: participants[0].name,
    winnerIsBot: !!participants[0].isBot,
    participants: participants.map((p, i) => ({
      character: 'yuna', kills: 2, damage: 150, place: i + 1, isBot: false, keyHash: `hash-${p.name}`, ...p,
    })),
  };
}

test('Generische Namen werden eng erkannt', () => {
  for (const n of ['Spieler1234', 'Spieler12312', 'spieler0042', 'SPIELER9', 'Spieler1000', 'Spieler9999']) {
    assert.equal(isGenericName(n), true, n);
  }
  for (const n of ['Spieler', 'Spieler 1234', 'SpielerX1', 'Spieler12a', 'MeinSpieler1234', 'Spieler-1', 'Spieler_7',
    'Spieler١٢٣', 'Felix', 'Bot17', 'Haruto', '', null, undefined, 1234]) {
    assert.equal(isGenericName(n), false, String(n));
  }
});

test('Jeder automatisch vergebene Name gilt als generisch', () => {
  for (let i = 0; i < 500; i++) assert.equal(isGenericName(defaultName()), true);
  // Leere oder zu kurze Eingaben bekommen ebenfalls einen generischen Namen
  assert.equal(isGenericName(sanitizeName('')), true);
  assert.equal(isGenericName(sanitizeName('x')), true);
  assert.equal(isGenericName(sanitizeName(undefined)), true);
});

test('Kein Bot-Name gilt als generisch', () => {
  for (const n of BOT_NAMES) assert.equal(isGenericName(n), false, n);
});

test('Bereinigung entfernt nur Standardnamen aus der Rangliste', async (t) => {
  const { dir, file } = tempDbPath();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const db = await openDatabase(file, silent);
  assert.equal(db.available, true);
  db.recordMatch(match([{ name: 'Spieler12312' }, { name: 'Felix' }, { name: 'Haruto', isBot: true }]));
  db.recordMatch(match([{ name: 'spieler4821' }, { name: 'Spieler 7' }, { name: 'SpielerX1' }, { name: 'Spieler' }]));
  // Ein Mensch, der sich wie ein Bot nennt, ist ein echter Name und bleibt
  db.recordMatch(match([{ name: 'Mei' }, { name: 'Spieler1000' }]));
  const before = db.leaderboard(50).map((r) => r.name).sort();
  assert.deepEqual(before, ['Felix', 'Mei', 'Spieler', 'Spieler 7', 'Spieler1000', 'Spieler12312', 'SpielerX1', 'spieler4821']);
  assert.ok(db.nameOwner('Spieler12312'), 'Name war an ein Gerät gebunden');

  assert.equal(db.purgeGenericNames(), 3);

  const after = db.leaderboard(50).map((r) => r.name).sort();
  assert.deepEqual(after, ['Felix', 'Mei', 'Spieler', 'Spieler 7', 'SpielerX1']);
  assert.equal(db.playerStats('Spieler12312'), null);
  assert.equal(db.nameOwner('Spieler12312'), null, 'Namensbindung entfernt');
  assert.equal(db.nameOwner('spieler4821'), null);
  assert.ok(db.nameOwner('Felix'), 'echte Namen behalten ihre Bindung');
  assert.equal(db.playerStats('Felix').matches, 1, 'echte Werte unverändert');
  // Partienhistorie bleibt erhalten
  assert.equal(db.recentMatches(10).length, 3);
  assert.equal(db.recentMatches(10).at(-1).winner, 'Spieler12312');

  // Zweiter Lauf findet nichts mehr
  assert.equal(db.purgeGenericNames(), 0);
  db.close();
});

test('Bereinigung greift beim erneuten Öffnen (Serverneustart)', async (t) => {
  const { dir, file } = tempDbPath();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const first = await openDatabase(file, silent);
  first.recordMatch(match([{ name: 'Spieler5555' }, { name: 'Akira-Fan' }]));
  first.close();

  const second = await openDatabase(file, silent);
  assert.equal(second.purgeGenericNames(), 1);
  assert.deepEqual(second.leaderboard(10).map((r) => r.name), ['Akira-Fan']);
  // Danach wieder gespielt: neuer Eintrag erscheint bis zum nächsten Neustart
  second.recordMatch(match([{ name: 'Spieler7777' }]));
  assert.equal(second.leaderboard(10).length, 2);
  second.close();

  const third = await openDatabase(file, silent);
  assert.equal(third.purgeGenericNames(), 1);
  assert.deepEqual(third.leaderboard(10).map((r) => r.name), ['Akira-Fan']);
  third.close();
});

test('Ohne Datenbank ist die Bereinigung ein harmloser No-op', async (t) => {
  const { dir } = tempDbPath();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  // Eine Datei als Elternordner macht das Öffnen unmöglich
  const blocker = path.join(dir, 'datei');
  fs.writeFileSync(blocker, 'x');
  const db = await openDatabase(path.join(blocker, 'test.db'), silent);
  assert.equal(db.available, false);
  assert.equal(db.purgeGenericNames(), 0);
});
