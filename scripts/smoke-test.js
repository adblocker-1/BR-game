// Smoke-Test gegen einen LAUFENDEN Server.
// Aufruf: npm run smoke            (Standard: http://localhost:3000)
//         SMOKE_URL=http://192.168.1.20:3000 npm run smoke
import { PROTOCOL_VERSION } from '../shared/constants.js';
import { io } from 'socket.io-client';

const URL = process.env.SMOKE_URL || `http://localhost:${process.env.PORT || 3000}`;
let failed = false;

function ok(msg) {
  console.log(`  ✔ ${msg}`);
}
function fail(msg) {
  failed = true;
  console.error(`  ✘ ${msg}`);
}

function connect() {
  return new Promise((resolve, reject) => {
    const s = io(URL, { transports: ['websocket'], reconnection: false, timeout: 5000 });
    s.once('connect', () => resolve(s));
    s.once('connect_error', (e) => reject(new Error(`Socket.IO-Verbindung fehlgeschlagen: ${e.message}`)));
  });
}

function waitFor(socket, event, ms = 10000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`Zeitüberschreitung beim Warten auf "${event}"`)), ms);
    socket.once(event, (...args) => {
      clearTimeout(t);
      resolve(args);
    });
  });
}

function join(socket, payload) {
  return new Promise((resolve) => socket.emit('join', { protocol: PROTOCOL_VERSION, ...payload }, resolve));
}

async function main() {
  console.log(`Smoke-Test gegen ${URL}`);

  // 1) HTTP
  const health = await fetch(`${URL}/api/health`).then((r) => r.json());
  if (health.ok) ok(`/api/health antwortet (Datenbank: ${health.db ? 'aktiv' : 'NICHT verfügbar'})`);
  else fail('/api/health meldet keinen Erfolg');
  const page = await fetch(`${URL}/`);
  const html = await page.text();
  if (page.ok && html.includes('Kumo')) ok('Startseite (gebautes Frontend) wird ausgeliefert');
  else fail(`Startseite nicht verfügbar (HTTP ${page.status}) – wurde "npm run build" ausgeführt?`);
  const lb = await fetch(`${URL}/api/leaderboard`).then((r) => r.json());
  if (Array.isArray(lb.leaderboard)) ok(`/api/leaderboard liefert ${lb.leaderboard.length} Einträge`);
  else fail('/api/leaderboard fehlerhaft');

  // 2) Einzelspieler
  const solo = await connect();
  ok('Socket.IO-Verbindung (WebSocket) hergestellt');
  const res = await join(solo, { mode: 'single', name: '', character: 'yuna' });
  if (res.ok && /^Spieler\d{4}$/.test(res.name)) ok(`Einzelspieler beigetreten, Standardname "${res.name}"`);
  else fail(`Einzelspieler-Beitritt fehlgeschlagen: ${JSON.stringify(res)}`);
  const [start] = await waitFor(solo, 'matchStart', 8000);
  const total = start.players.length;
  if (total >= 2 && start.players.filter((p) => p.bot).length === total - 1) ok(`Partie gestartet: 1 Mensch + ${total - 1} KI-Gegner`);
  else fail(`Unerwartete Teilnehmer: ${start.players.length}`);
  let seq = 0;
  // Wie der Client ab Protokoll 13: Eingaben gesammelt, die letzten drei zur Sicherheit wiederholt
  const recent = [];
  const sendInputs = setInterval(() => {
    recent.push({ s: ++seq, k: 1 | 16 | 32, y: 0.5, p: 0, w: -1 });
    if (recent.length > 4) recent.shift();
    solo.volatile.emit('inputs', recent);
  }, 33);
  const [common, me] = await waitFor(solo, 'state', 3000);
  if (common.r.length === total && me && typeof me.hp === 'number') ok(`Zustand empfangen (HP ${me.hp}, ${common.a} lebend, Zone r=${common.z.r})`);
  else fail('Zustandspaket unvollständig');
  // Ungültige Nachrichten dürfen den Server nicht beschädigen
  solo.emit('input', null);
  solo.emit('input', { s: 'x', k: 'y', y: 'NaN', p: {} });
  solo.emit('input', { s: 1e12, k: -1, y: Infinity, p: -Infinity, w: 99 });
  solo.emit('inputs', null);
  solo.emit('inputs', 'kaputt');
  solo.emit('inputs', [null, { s: -1 }, ...Array(200).fill({ s: 'x' })]);
  solo.emit('netPing', 'keine Funktion');
  solo.emit('join', 'kaputt');
  solo.emit('startNow');
  solo.emit('unbekanntesEreignis', { a: 1 });
  await new Promise((r) => setTimeout(r, 400));
  // Alle starten auf dem Drachen; die gehaltene Leertaste springt ab, sobald das erlaubt ist.
  let me2;
  const rideDeadline = Date.now() + 12000;
  do [, me2] = await waitFor(solo, 'state', 3000);
  while (me2.rd === 1 && Date.now() < rideDeadline);
  if (me2.rd !== 1) ok('Vom Drachen abgesprungen');
  else fail('Absprung vom Drachen nicht bestätigt');
  if ([me2.vx,me2.vy,me2.vz].every(Number.isFinite) && Math.hypot(me2.vx,me2.vz)>0) ok('Server bestätigt die Geschwindigkeit für die Bewegungsvorhersage');
  else fail('Geschwindigkeit im Zustandspaket fehlt oder ist ungültig');
  if (me2.s >= 1) ok(`Ungültige Nachrichten ignoriert, Eingaben werden verarbeitet (bestätigte Sequenz ${me2.s})`);
  else fail('Eingaben werden nicht bestätigt');
  const t0 = performance.now();
  const pong = await new Promise((resolve) => {
    const t = setTimeout(() => resolve(false), 3000);
    solo.emit('netPing', () => {
      clearTimeout(t);
      resolve(true);
    });
  });
  if (pong) ok(`Ping-Messung beantwortet (${Math.round(performance.now() - t0)} ms)`);
  else fail('Ping-Messung (netPing) ohne Antwort');
  clearInterval(sendInputs);
  solo.disconnect();

  // 3) Mehrspieler: zwei Clients, gleicher Raumcode
  const code = `T${Math.floor(Math.random() * 1e6)}`.slice(0, 8);
  const a = await connect();
  const b = await connect();
  const ra = await join(a, { mode: 'multi', name: 'Anna', character: 'aiko', code });
  await new Promise((r) => setTimeout(r, 50));
  const rb = await join(b, { mode: 'multi', name: 'Anna', character: 'kaito', code });
  if (ra.ok && rb.ok && ra.room === rb.room) ok(`Beide Clients im selben Raum ${ra.room} (Code ${code}); doppelter Name → "${rb.name}"`);
  else fail(`Mehrspieler-Beitritt fehlgeschlagen: ${JSON.stringify(ra)} / ${JSON.stringify(rb)}`);
  const badCode = await join(await connect(), { mode: 'multi', name: 'X', code: '!' });
  if (!badCode.ok) ok(`Ungültiger Raumcode abgelehnt: "${badCode.error}"`);
  else fail('Ungültiger Raumcode wurde akzeptiert');
  const startA = waitFor(a, 'matchStart', 8000);
  const startB = waitFor(b, 'matchStart', 8000);
  b.emit('startNow'); // Nicht-Host: wird ignoriert
  a.emit('startNow'); // Host startet
  const [[sa], [sb]] = await Promise.all([startA, startB]);
  const mTotal = sa.players.length;
  if (sa.seed === sb.seed && sa.humans === 2 && sb.players.length === mTotal && mTotal >= 2) ok(`Mehrspieler-Partie gestartet: gleiche Arena, 2 Menschen + ${mTotal - 2} KI`);
  else fail('Mehrspieler-Start inkonsistent');
  const late = await connect();
  const rl = await join(late, { mode: 'multi', name: 'Spät', code });
  if (!rl.ok) ok(`Beitritt in laufende Partie abgelehnt: "${rl.error}"`);
  else fail('Beitritt in laufende Partie wurde erlaubt');
  late.disconnect();
  const feedP = waitFor(b, 'feed', 4000);
  a.disconnect();
  const [feed] = await feedP;
  if (feed.cause === 'disconnect') ok(`Verbindungsabbruch sauber behandelt („${feed.victim}“ ausgeschieden)`);
  else fail('Kein Abbruch-Ereignis erhalten');
  const [st] = await waitFor(b, 'state', 3000);
  if (st.r.length === mTotal) ok(`Partie läuft nach dem Abbruch weiter (${st.a} von ${mTotal} im Spiel)`);
  else fail('Partie nach dem Abbruch unvollständig');
  b.disconnect();

  const health2 = await fetch(`${URL}/api/health`).then((r) => r.json());
  if (health2.ok) ok(`Server läuft weiter (Räume: ${health2.rooms}, verbundene Menschen: ${health2.humans})`);
  else fail('Server antwortet nicht mehr');
}

main()
  .catch((err) => {
    failed = true;
    console.error(`  ✘ ${err.message}`);
  })
  .finally(() => {
    console.log(failed ? '\nSmoke-Test FEHLGESCHLAGEN' : '\nSmoke-Test erfolgreich ✔');
    process.exit(failed ? 1 : 0);
  });
