// Perspektive: seit 1.35.0 nur noch Ich-Perspektive. Matchmaking trennt nicht mehr nach Sicht, auch ältere
// Clients mit „third“ landen in 1.-Person-Partien.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TICK_DT } from '../shared/constants.js';
import { Room } from '../server/game/Room.js';
import { RoomManager } from '../server/game/RoomManager.js';
import { sanitizeView, viewName, VIEWS } from '../shared/view.js';

const silent = { info() {}, warn() {}, error() {} };
const socket = (id, ip) => ({ id, data: { ip }, join() {}, leave() {} });
const manager = () => new RoomManager({ io: null, db: null, log: silent, config: { lobbyWaitSeconds: 30, maxRooms: 40, maxRoomsPerIp: 10 } });

test('Perspektive: jeder Wert ergibt die Ich-Perspektive', () => {
  assert.deepEqual(VIEWS, ['first']);
  for (const v of ['first', 'third', undefined, null, '', 'FIRST', 1, {}, ['first']]) assert.equal(sanitizeView(v), 'first');
  assert.equal(viewName('third'), 'First person');
});

test('Matchmaking: alle Spieler kommen in dieselbe Lobby, egal was der Client als Sicht schickt', () => {
  const m = manager();
  const a = m.join(socket('a', '10.9.0.1'), { mode: 'multi', name: 'Anna', map: 'tokio', team: 1, view: 'first' });
  const b = m.join(socket('b', '10.9.0.2'), { mode: 'multi', name: 'Ben', map: 'tokio', team: 1, view: 'third' });
  const c = m.join(socket('c', '10.9.0.3'), { mode: 'multi', name: 'Cem', map: 'tokio', team: 1 });
  for (const r of [a, b, c]) assert.ok(r.ok, r.error);
  assert.equal(a.room, b.room);
  assert.equal(a.room, c.room);
  for (const r of [a, b, c]) {
    assert.equal(r.view, 'first');
    assert.equal(r.lobby.view, 'first');
  }
});

test('Privater Raum: immer 1. Person, auch wenn der Ersteller „third“ schickt', () => {
  const m = manager();
  const a = m.join(socket('a', '10.9.1.1'), { mode: 'multi', name: 'Anna', code: 'ICH1', view: 'third' });
  const b = m.join(socket('b', '10.9.1.2'), { mode: 'multi', name: 'Ben', code: 'ICH1', view: 'first' });
  assert.equal(a.room, b.room);
  assert.equal(a.view, 'first');
  assert.equal(b.view, 'first');
});

test('Einzelspieler: Partiestart meldet die Ich-Perspektive an den Client', () => {
  for (const view of ['first', 'third', undefined]) {
    const sent = [];
    const transport = { toRoom: (r, ev, ...args) => sent.push({ ev, args }), toSocket: (s, ev, ...args) => sent.push({ ev, args }), leaveRoom() {} };
    const room = new Room({ id: 'V-1', mode: 'single', code: null, maxPlayers: 4, lobbyWait: 30, transport, db: null, log: silent, seed: 3, map: 'kirschhof', view });
    room.addHuman('sock-1', 'Tester', 'aiko');
    for (let i = 0; i < 4 * 30 && room.state !== 'playing'; i++) room.tick(TICK_DT);
    assert.equal(room.state, 'playing');
    assert.equal(sent.find((m) => m.ev === 'matchStart').args[0].view, 'first');
  }
});
