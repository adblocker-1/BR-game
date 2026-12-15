// Vergleichbare Testpartien ohne Netzwerk oder Schreiben von Spielstatistiken.
// Aufruf: node scripts/round-times.js [karte] [anzahl]   (karte: bergtal, kirschhof, tokio)
import { Room } from '../server/game/Room.js';
import { TICK_DT, DEFAULT_MAX_PLAYERS } from '../shared/constants.js';
import { getMap } from '../shared/maps.js';

const map = getMap(process.argv[2]);
const runs = Number(process.argv[3]) || 12;
const players = Math.min(DEFAULT_MAX_PLAYERS, map.maxPlayers);
const results = [];
const limit = map.zone.phases.reduce((n, p) => n+p.wait+p.shrink, 0) + map.zone.move.time + 60;
for (let seed=1; seed<=runs; seed++) {
  const room = new Room({
    id: 'benchmark', mode: 'single', maxPlayers: players, lobbyWait: 30, seed, map: map.id,
    transport: { toRoom() {}, toSocket() {}, leaveRoom() {} }, log: { info() {} },
  });
  room.addHuman('observer','Probe','ren');
  for (let i=0; i<limit/TICK_DT && room.state !== 'ended'; i++) room.tick(TICK_DT);
  if (room.state !== 'ended') throw new Error(`Kein Sieger bei Seed ${seed}`);
  results.push(room.time);
}
results.sort((a,b) => a-b);
const mid = Math.floor(results.length / 2);
console.log(`${map.name}: Runden in Sekunden (ein passiver Spieler und ${players - 1} Bots)`, results.map(Math.round));
console.log('Median in Sekunden', Math.round(results.length % 2 ? results[mid] : (results[mid-1]+results[mid])/2));
