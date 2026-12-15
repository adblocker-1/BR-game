// Mehrspieler: Lobbys werden bis zur Kartengrenze mit KI-Gegnern aufgefüllt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RoomManager } from '../server/game/RoomManager.js';
import { DEFAULT_MAX_PLAYERS, MAX_PLAYERS_LIMIT, TICK_DT } from '../shared/constants.js';
import { getMap } from '../shared/maps.js';

const silent = { info() {}, warn() {}, error() {} };
const socket = (id) => ({ id, data: { ip: `10.0.0.${id.length}` }, join() {}, leave() {} });

function manager(maxPlayers = DEFAULT_MAX_PLAYERS) {
  return new RoomManager({ io: null, db: null, log: silent, config: { maxPlayers, lobbyWaitSeconds: 30, maxRooms: 40, maxRoomsPerIp: 3 } });
}

test('Mehrspieler: Standard füllt bis zur Kartengrenze auf', () => {
  assert.equal(DEFAULT_MAX_PLAYERS, MAX_PLAYERS_LIMIT);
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

test('Mehrspieler: MAX_PLAYERS kann die Partie weiter verkleinern', () => {
  const m = manager(20);
  const r = m.join(socket('s-klein'), { mode: 'multi', name: 'Klein', map: 'tokio' });
  assert.equal(r.lobby.max, 20);
});

test('Teilnehmer je Karte: Bergtal 50, Kirschhof 32, Tokio 100, auch im Einzelspieler', () => {
  const want = { bergtal: 50, kirschhof: 32, tokio: 100 };
  for (const [id, n] of Object.entries(want)) {
    assert.equal(getMap(id).maxPlayers, n);
    assert.ok(n <= MAX_PLAYERS_LIMIT);
    const m = manager();
    const r = m.join(socket(`e-${id}`), { mode: 'single', name: `Solo${id.length}`, map: id });
    assert.ok(r.ok, r.error);
    assert.equal(r.lobby.max, n, `${id}: Einzelspieler`);
  }
});
