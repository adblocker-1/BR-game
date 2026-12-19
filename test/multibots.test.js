// Mehrspieler: Lobbys werden bis zur Kartengrenze mit KI-Gegnern aufgefüllt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RoomManager } from '../server/game/RoomManager.js';
import { MAX_PLAYERS_LIMIT, TICK_DT } from '../shared/constants.js';
import { getMap } from '../shared/maps.js';

const silent = { info() {}, warn() {}, error() {} };
const socket = (id) => ({ id, data: { ip: `10.0.0.${id.length}` }, join() {}, leave() {} });

function manager(maxPlayers = undefined) {
  return new RoomManager({ io: null, db: null, log: silent, config: { maxPlayers, lobbyWaitSeconds: 30, maxRooms: 40, maxRoomsPerIp: 3 } });
}

test('Mehrspieler: Standard füllt bis zur Kartengrenze auf', () => {
  for (const id of ['bergtal', 'kirschhof', 'tokio']) {
    const m = manager();
    const r = m.join(socket(`s-${id}`), { mode: 'multi', name: `Probe${id.length}`, map: id });
    assert.ok(r.ok, r.error);
    assert.equal(r.lobby.max, getMap(id).maxPlayers, `${id}: Teilnehmer`);
    assert.equal(r.lobby.bots, getMap(id).maxPlayers - 1, `${id}: KI-Gegner in der Lobby-Anzeige`);

    const room = m.rooms.get(r.room);
    room.startNow(`s-${id}`);
    for (let i = 0; i < 200 && room.state !== 'playing'; i++) room.tick(TICK_DT);
    assert.equal(room.state, 'playing');
    assert.equal(room.players.size, getMap(id).maxPlayers, `${id}: Partie voll`);
    assert.equal([...room.players.values()].filter((p) => p.isBot).length, getMap(id).maxPlayers - 1);
  }
});

test('Mehrspieler: eine alte MAX_PLAYERS-Einstellung verkleinert die Partie nicht', () => {
  for (const id of ['bergtal', 'tokio']) {
    const m = manager(24);
    const r = m.join(socket(`k-${id}`), { mode: 'multi', name: `Alt${id.length}`, map: id });
    assert.equal(r.lobby.max, getMap(id).maxPlayers);
    const room = m.rooms.get(r.room);
    room.startNow(`k-${id}`);
    for (let i = 0; i < 200 && room.state !== 'playing'; i++) room.tick(TICK_DT);
    assert.equal(room.players.size, getMap(id).maxPlayers);
  }
});

test('Mehrspieler: mehrere Menschen, einer geht vor dem Start, Rest wird trotzdem voll aufgefüllt', () => {
  const m = manager();
  const a = m.join(socket('a1'), { mode: 'multi', name: 'Anna', map: 'kirschhof', code: 'VOLL' });
  m.join(socket('b22'), { mode: 'multi', name: 'Ben', map: 'kirschhof', code: 'VOLL' });
  const c = socket('c333');
  m.join(c, { mode: 'multi', name: 'Cem', map: 'kirschhof', code: 'VOLL' });
  m.leave(c);
  const room = m.rooms.get(a.room);
  assert.equal(room.lobbyInfo().bots, 30);
  room.startNow('a1');
  for (let i = 0; i < 200 && room.state !== 'playing'; i++) room.tick(TICK_DT);
  assert.equal(room.players.size, 32);
  assert.equal(room.humans.length, 2);
});

test('Teilnehmer je Karte: Bergtal 50, Kirschhof 32, Tokio 100, Schneeinsel 60, auch im Einzelspieler', () => {
  const want = { bergtal: 50, kirschhof: 32, tokio: 100, schneeinsel: 60 };
  for (const [id, n] of Object.entries(want)) {
    assert.equal(getMap(id).maxPlayers, n);
    assert.ok(n <= MAX_PLAYERS_LIMIT);
    const m = manager();
    const r = m.join(socket(`e-${id}`), { mode: 'single', name: `Solo${id.length}`, map: id });
    assert.ok(r.ok, r.error);
    assert.equal(r.lobby.max, n, `${id}: Einzelspieler`);
  }
});
