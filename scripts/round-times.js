// Vergleichbare Testpartien ohne Netzwerk oder Schreiben von Spielstatistiken.
import { Room } from '../server/game/Room.js';
import { TICK_DT, ZONE_PHASES, DEFAULT_MAX_PLAYERS } from '../shared/constants.js';

const results = [];
const limit = ZONE_PHASES.reduce((n, p) => n+p.wait+p.shrink, 0) + 60;
for (let seed=1; seed<=12; seed++) {
  const room = new Room({
    id: 'benchmark', mode: 'single', maxPlayers: DEFAULT_MAX_PLAYERS, lobbyWait: 30, seed,
    transport: { toRoom() {}, toSocket() {}, leaveRoom() {} }, log: { info() {} },
  });
  room.addHuman('observer','Probe','ren');
  for (let i=0; i<limit/TICK_DT && room.state !== 'ended'; i++) room.tick(TICK_DT);
  if (room.state !== 'ended') throw new Error(`Kein Sieger bei Seed ${seed}`);
  results.push(room.time);
}
results.sort((a,b) => a-b);
console.log(`Runden in Sekunden (ein passiver Spieler und ${DEFAULT_MAX_PLAYERS - 1} Bots)`, results.map(Math.round));
console.log('Median in Sekunden', Math.round((results[5]+results[6])/2));
