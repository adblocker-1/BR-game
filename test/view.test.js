// Perspektive als eigener Spielmodus (3. oder 1. Person): Matchmaking getrennt, Raum gibt die Perspektive weiter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TICK_DT } from '../shared/constants.js';
import { Room } from '../server/game/Room.js';
import { RoomManager } from '../server/game/RoomManager.js';
import { sanitizeView, viewName, VIEWS } from '../shared/view.js';

const silent = { info() {}, warn() {}, error() {} };
const socket = (id, ip) => ({ id, data: { ip }, join() {}, leave() {} });
const manager = () => new RoomManager({ io: null, db: null, log: silent, config: { lobbyWaitSeconds: 30, maxRooms: 40, maxRoomsPerIp: 10 } });

test('Perspektive: nur „first“ ergibt die Ich-Perspektive, alles andere die Schulterkamera', () => {
  assert.deepEqual(VIEWS, ['third', 'first']);
  assert.equal(sanitizeView('first'), 'first');
  for (const v of ['third', undefined, null, '', 'FIRST', 1, {}, ['first']]) assert.equal(sanitizeView(v), 'third');
  assert.equal(viewName('first'), '1. Person');
  assert.equal(viewName('quatsch'), '3. Person');
});

test('Matchmaking: 1.-Person-Spieler kommen nur in Räume mit anderen 1.-Person-Spielern', () => {
  const m = manager();
  const a = m.join(socket('a', '10.9.0.1'), { mode: 'multi', name: 'Anna', map: 'tokio', team: 1, view: 'first' });
  const b = m.join(socket('b', '10.9.0.2'), { mode: 'multi', name: 'Ben', map: 'tokio', team: 1, view: 'third' });
  const c = m.join(socket('c', '10.9.0.3'), { mode: 'multi', name: 'Cem', map: 'tokio', team: 1, view: 'first' });
  const d = m.join(socket('d', '10.9.0.4'), { mode: 'multi', name: 'Dora', map: 'tokio', team: 1 });
  for (const r of [a, b, c, d]) assert.ok(r.ok, r.error);
  assert.notEqual(a.room, b.room, '1. und 3. Person nicht in derselben Lobby');
  assert.equal(a.room, c.room);
  assert.equal(b.room, d.room, 'ohne Angabe: 3. Person');
  assert.equal(a.view, 'first');
  assert.equal(a.lobby.view, 'first');
  assert.equal(d.view, 'third');
});

test('Privater Raum: die Perspektive bestimmt, wer ihn anlegt', () => {
  const m = manager();
  const a = m.join(socket('a', '10.9.1.1'), { mode: 'multi', name: 'Anna', code: 'ICH1', view: 'first' });
  const b = m.join(socket('b', '10.9.1.2'), { mode: 'multi', name: 'Ben', code: 'ICH1', view: 'third' });
  assert.equal(a.room, b.room);
  assert.equal(b.view, 'first');
});

test('Einzelspieler: Partiestart meldet die Perspektive an den Client', () => {
  for (const view of ['first', 'third']) {
    const sent = [];
    const transport = { toRoom: (r, ev, ...args) => sent.push({ ev, args }), toSocket: (s, ev, ...args) => sent.push({ ev, args }), leaveRoom() {} };
    const room = new Room({ id: 'V-1', mode: 'single', code: null, maxPlayers: 4, lobbyWait: 30, transport, db: null, log: silent, seed: 3, map: 'kirschhof', view });
    room.addHuman('sock-1', 'Tester', 'aiko');
    for (let i = 0; i < 4 * 30 && room.state !== 'playing'; i++) room.tick(TICK_DT);
    assert.equal(room.state, 'playing');
    assert.equal(sent.find((m) => m.ev === 'matchStart').args[0].view, view);
  }
});
