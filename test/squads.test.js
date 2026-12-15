// Teams (Solo/Duo/Squad): Teambildung, kein Eigenbeschuss, Niederschlagen, Wiederbeleben, Teamsieg.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  KEY, TICK_DT, FLAG, DOWN_HP, DOWN_BLEED, DOWN_SPEED, REVIVE_SECONDS, REVIVE_HP, CROUCH_SPEED,
} from '../shared/constants.js';
import { Room } from '../server/game/Room.js';
import { RoomManager } from '../server/game/RoomManager.js';
import { getMap } from '../shared/maps.js';
import { sanitizeTeamSize, teamPlayerCount } from '../shared/teams.js';
import { Predictor } from '../client/src/prediction.js';

const silent = { info() {}, warn() {}, error() {} };
const socket = (id, ip = '10.1.0.1') => ({ id, data: { ip }, join() {}, leave() {} });

function fakeTransport() {
  const sent = [];
  return {
    sent,
    toRoom: (room, ev, ...args) => sent.push({ to: room, ev, args }),
    toSocket: (sid, ev, ...args) => sent.push({ to: sid, ev, args }),
    leaveRoom: () => {},
  };
}

// Raum mit einem Menschen (Team 1) und KI; alle stehen am Boden, die KI denkt nicht (eingefroren)
function squadRoom({ teamSize = 4, players = 8, seed = 11, map = 'kirschhof' } = {}) {
  const transport = fakeTransport();
  const recorded = [];
  const room = new Room({
    id: 'T-1', mode: 'single', code: null, maxPlayers: players, lobbyWait: 30, teamSize,
    transport, db: { recordMatch: (m) => recorded.push(m) }, log: silent, seed, map,
  });
  const human = room.addHuman('sock-1', 'Tester', 'aiko');
  for (let i = 0; i < 4 * 30 && room.state !== 'playing'; i++) room.tick(TICK_DT);
  assert.equal(room.state, 'playing');
  let i = 0;
  for (const p of room.players.values()) {
    p.riding = false;
    p.gliding = false;
    // Nebeneinander in der Kartenmitte aufstellen (je 3 m Abstand)
    place(room, p, (i++ % 4) * 3 - 4.5, Math.floor((i - 1) / 4) * 3 - 3);
    if (p.brain) p.brain.think = () => ({ k: 0, y: p.yaw, p: 0, w: -1 });
  }
  return { room, human, transport, recorded };
}

function place(room, p, x, z) {
  p.x = x;
  p.z = z;
  p.y = room.world.heightAt(x, z) + 0.02;
  p.vx = p.vz = p.vy = 0;
  p.onGround = true;
}

const seq = { n: 1 };
function step(room, keys = 0, yaw = 0, ticks = 1) {
  for (let i = 0; i < ticks; i++) {
    room.queueInput('sock-1', { s: seq.n++, k: keys, y: yaw, p: 0, w: -1 });
    room.tick(TICK_DT);
  }
}

test('Teamgröße: Werte prüfen, nur volle Teams', () => {
  assert.equal(sanitizeTeamSize(2), 2);
  assert.equal(sanitizeTeamSize('4'), 4);
  assert.equal(sanitizeTeamSize(3), 1);
  assert.equal(sanitizeTeamSize(undefined), 1);
  assert.equal(sanitizeTeamSize({}), 1);
  assert.equal(teamPlayerCount(50, 4), 48);
  assert.equal(teamPlayerCount(50, 2), 50);
  assert.equal(teamPlayerCount(100, 4), 100);
  assert.equal(teamPlayerCount(32, 4), 32);
  assert.equal(teamPlayerCount(32, 1), 32);
});

test('Matchmaking: Teilnehmer je Karte und Modus, öffentliche Lobbys getrennt nach Teamgröße', () => {
  const m = new RoomManager({ io: null, db: null, log: silent, config: { lobbyWaitSeconds: 30, maxRooms: 40, maxRoomsPerIp: 10 } });
  for (const id of ['bergtal', 'kirschhof', 'tokio']) {
    for (const team of [1, 2, 4]) {
      const r = m.join(socket(`s-${id}-${team}`, `10.2.${team}.${id.length}`), { mode: 'single', name: `Probe${team}`, map: id, team });
      assert.ok(r.ok, r.error);
      assert.equal(r.team, team);
      assert.equal(r.lobby.team, team);
      assert.equal(r.lobby.max, teamPlayerCount(getMap(id).singlePlayers, team), `${id} ${team}`);
    }
  }
  const a = m.join(socket('m-a', '10.3.0.1'), { mode: 'multi', name: 'Anna', map: 'tokio', team: 4 });
  const b = m.join(socket('m-b', '10.3.0.2'), { mode: 'multi', name: 'Ben', map: 'tokio', team: 2 });
  const c = m.join(socket('m-c', '10.3.0.3'), { mode: 'multi', name: 'Cem', map: 'tokio', team: 4 });
  assert.notEqual(a.room, b.room, 'Duo und Squad nicht in derselben Lobby');
  assert.equal(a.room, c.room, 'gleiche Teamgröße teilt sich die Lobby');
  assert.deepEqual(c.lobby.players.map((p) => p.team), [1, 1], 'Menschen bilden zusammen das erste Team');
  // Privater Raum: Teamgröße bestimmt, wer ihn anlegt
  const d = m.join(socket('m-d', '10.3.0.4'), { mode: 'multi', name: 'Dana', map: 'bergtal', team: 2, code: 'TEAM1' });
  const e = m.join(socket('m-e', '10.3.0.5'), { mode: 'multi', name: 'Emil', map: 'bergtal', team: 4, code: 'TEAM1' });
  assert.equal(d.room, e.room);
  assert.equal(e.team, 2);
  // Unsinnige Werte ergeben Solo
  const f = m.join(socket('m-f', '10.3.0.6'), { mode: 'single', name: 'Fritz', team: 7 });
  assert.equal(f.team, 1);
});

test('Teambildung: Mensch zuerst, KI füllt auf, alle Teams voll', () => {
  const { room, human, transport } = squadRoom({ teamSize: 4, players: 16 });
  assert.equal(room.teamCount, 4);
  assert.equal(human.team, 1);
  for (const [, members] of room.teams) assert.equal(members.length, 4);
  const start = transport.sent.find((m) => m.ev === 'matchStart').args[0];
  assert.equal(start.team, 4);
  assert.equal(start.teams, 4);
  assert.ok(start.players.every((p) => p.team >= 1 && p.team <= 4));
  // Teammitglieder sind immer im Snapshot (Markierung über Wände hinweg)
  const far = room.teamOf(1).find((p) => p !== human);
  place(room, far, 120, 120);
  step(room, 0, 0, 2);
  const state = transport.sent.filter((m) => m.ev === 'state' && m.to === 'sock-1').at(-1);
  assert.ok(state.args[0].p.some((e) => e[0] === far.id), 'Teammitglied wird übertragen');
  assert.equal(state.args[0].ta, 4, 'Anzahl lebender Teams im Snapshot');
});

test('Kein Eigenbeschuss: Kugeln fliegen durch das Team, Schaden und Explosionen vom Team zählen nicht', () => {
  const { room, human } = squadRoom({ teamSize: 2, players: 4 });
  const mate = room.teamOf(human.team).find((p) => p !== human);
  const enemy = [...room.players.values()].find((p) => p.team !== human.team);
  // Mensch blickt nach -z, Teammitglied 4 m davor, Gegner 8 m davor
  // Schusslinie liegt an der Schulter (0,55 m rechts der Figur)
  place(room, human, 0, 0);
  place(room, mate, 0.55, -4);
  place(room, enemy, 0.55, -8);
  human.slots[1] = { w: 'pistol', r: 0, ammo: 20 };
  human.active = 1;
  human.cooldown = 0;
  human.yaw = 0;
  human.pitch = 0;
  const mateHp = mate.hp;
  const enemyHp = enemy.hp;
  room.fire(human);
  assert.equal(mate.hp, mateHp, 'Teammitglied unverletzt');
  assert.ok(enemy.hp < enemyHp, 'Gegner dahinter getroffen');
  room.applyDamage(mate, 500, human, 'explosion', false);
  assert.equal(mate.hp, mateHp);
  assert.ok(mate.alive && !mate.downed);
  // Eigener Schaden (z. B. Fallen) zählt weiterhin
  room.applyDamage(human, 10, null, 'fall', false, 1);
  assert.equal(human.hp, human.maxHp - 10);
});

test('Niederschlagen: kriechen, ausbluten, nicht kämpfen; am Boden erledigt zählt für den Angreifer', () => {
  const { room, human, transport } = squadRoom({ teamSize: 2, players: 4 });
  const enemy = [...room.players.values()].find((p) => p.team !== human.team);
  human.slots[1] = { w: 'pistol', r: 0, ammo: 20 };
  human.active = 1;
  room.applyDamage(human, 999, enemy, 'rifle', false);
  assert.ok(human.alive && human.downed, 'niedergeschlagen statt ausgeschieden');
  assert.equal(human.hp, DOWN_HP);
  human.armor = 50;
  room.applyDamage(human, 10, enemy, 'rifle', false);
  assert.equal(human.armor, 50, 'Schild schützt am Boden nicht');
  assert.equal(human.hp, DOWN_HP - 10);
  human.hp = DOWN_HP;
  const feed = transport.sent.filter((m) => m.ev === 'feed').at(-1).args[0];
  assert.equal(feed.down, 1);
  assert.equal(feed.killerId, enemy.id);
  assert.equal(enemy.kills, 0, 'Niederschlagen ist noch keine Eliminierung');

  // Kriechen: langsam, kein Sprung, kein Schuss
  const ammo = human.slots[1].ammo;
  const z0 = human.z;
  step(room, KEY.FWD | KEY.SPRINT | KEY.FIRE | KEY.JUMP, 0, 30);
  const moved = Math.abs(human.z - z0);
  assert.ok(moved > DOWN_SPEED * 0.6 && moved < DOWN_SPEED * 1.15, `kriecht ${moved.toFixed(2)} m/s`);
  assert.ok(moved < CROUCH_SPEED * 0.6);
  assert.equal(human.slots[1].ammo, ammo, 'kann nicht schießen');
  assert.ok(human.onGround, 'springt nicht');
  // Ausbluten: etwa DOWN_BLEED LP pro Sekunde
  assert.ok(Math.abs(human.hp - (DOWN_HP - DOWN_BLEED)) < 0.5, `LP am Boden ${human.hp.toFixed(1)}`);
  const snap = transport.sent.filter((m) => m.ev === 'state' && m.to === 'sock-1').at(-1);
  assert.equal(snap.args[1].mv[8], 1, 'Snapshot meldet niedergeschlagen');
  const entry = snap.args[0].p.find((e) => e[0] === human.id);
  assert.ok(entry[8] & FLAG.DOWN);

  // Am Boden erledigt: Eliminierung zählt für den Angreifer
  room.applyDamage(human, 200, enemy, 'smg', false);
  assert.ok(!human.alive);
  assert.equal(enemy.kills, 1);
});

test('Ausbluten ohne Hilfe: Eliminierung zählt für den, der niedergeschlagen hat', () => {
  const { room, human } = squadRoom({ teamSize: 2, players: 4 });
  const enemy = [...room.players.values()].find((p) => p.team !== human.team);
  room.applyDamage(human, 999, enemy, 'rifle', false);
  step(room, 0, 0, Math.ceil((DOWN_HP / DOWN_BLEED + 1) * 30));
  assert.ok(!human.alive, 'ausgeblutet');
  assert.equal(enemy.kills, 1);
});

test('Wiederbeleben: E neben der Person, 5 s stehen bleiben; Bewegung bricht ab, Ausbluten pausiert', () => {
  const { room, human, transport } = squadRoom({ teamSize: 2, players: 4 });
  const mate = room.teamOf(human.team).find((p) => p !== human);
  const enemy = [...room.players.values()].find((p) => p.team !== human.team);
  place(room, human, 0, 0);
  place(room, mate, 1.2, 0);
  room.applyDamage(mate, 999, enemy, 'rifle', false);
  assert.ok(mate.downed);
  step(room, KEY.USE, 0, 1);
  step(room, 0, 0, 1);
  assert.equal(human.reviving, mate, 'Wiederbeleben läuft');
  const hp = mate.hp;
  step(room, 0, 0, 45);
  assert.equal(mate.hp, hp, 'kein Ausbluten während der Hilfe');
  const me = transport.sent.filter((m) => m.ev === 'state' && m.to === 'sock-1').at(-1).args[1];
  assert.equal(me.rv[1], mate.id);
  assert.equal(me.rv[2], 1);
  assert.ok(me.rv[0] > 0.2 && me.rv[0] < 0.4, `Fortschritt ${me.rv[0]}`);
  // Loslaufen bricht ab
  step(room, KEY.FWD, 0, 1);
  assert.equal(human.reviving, null);
  assert.equal(mate.revivedBy, null);
  step(room, 0, Math.PI, 1);
  place(room, human, 0, 0);
  // Neu starten und durchhalten
  step(room, KEY.USE, 0, 1);
  step(room, 0, 0, Math.ceil(REVIVE_SECONDS * 30) + 2);
  assert.ok(!mate.downed, 'wieder auf den Beinen');
  assert.equal(mate.hp, REVIVE_HP);
  assert.ok(transport.sent.some((m) => m.ev === 'state' && m.args[0].fx.some((f) => f.k === 'rv' && f.s === mate.id)), 'Effekt rv gesendet');
  // Erneut niedergeschlagen geht wieder
  room.applyDamage(mate, 999, enemy, 'rifle', false);
  assert.ok(mate.downed);
});

test('Team ausgelöscht: Niedergeschlagene scheiden mit aus, Platzierung fürs ganze Team', () => {
  const { room, human, transport } = squadRoom({ teamSize: 2, players: 6 });
  const mate = room.teamOf(human.team).find((p) => p !== human);
  const enemy = [...room.players.values()].find((p) => p.team !== human.team);
  room.applyDamage(human, 999, enemy, 'rifle', false);
  assert.ok(human.downed);
  // Letzte stehende Person fällt: kein Niederschlagen mehr, beide raus
  room.applyDamage(mate, 999, enemy, 'rifle', false);
  assert.ok(!mate.alive && !human.alive);
  assert.equal(human.place, 3);
  assert.equal(mate.place, 3);
  assert.equal(enemy.kills, 2, 'beide Eliminierungen zählen für den Angreifer');
  const out = transport.sent.find((m) => m.ev === 'eliminated' && m.to === 'sock-1').args[0];
  assert.equal(out.place, 3);
  assert.equal(out.total, 3);
});

test('Erst ausgeschieden, Team spielt weiter: Platz kommt später mit teamOut', () => {
  const { room, human, transport } = squadRoom({ teamSize: 2, players: 6 });
  const mate = room.teamOf(human.team).find((p) => p !== human);
  const enemy = [...room.players.values()].find((p) => p.team !== human.team);
  room.applyDamage(human, 999, enemy, 'rifle', false);
  room.applyDamage(human, 999, enemy, 'rifle', false);
  assert.ok(!human.alive && mate.alive);
  const first = transport.sent.find((m) => m.ev === 'eliminated' && m.to === 'sock-1').args[0];
  assert.equal(first.place, 0, 'Team spielt noch');
  room.applyDamage(mate, 999, enemy, 'rifle', false);
  const later = transport.sent.find((m) => m.ev === 'teamOut' && m.to === 'sock-1');
  assert.ok(later, 'teamOut gesendet');
  assert.equal(later.args[0].place, 3);
});

test('Teamsieg: letztes Team gewinnt, Niedergeschlagene stehen in der Zeitlupe auf, alle bekommen Platz 1', () => {
  const { room, human, transport, recorded } = squadRoom({ teamSize: 2, players: 4 });
  const mate = room.teamOf(human.team).find((p) => p !== human);
  const enemies = [...room.players.values()].filter((p) => p.team !== human.team);
  room.applyDamage(mate, 999, enemies[0], 'rifle', false);
  assert.ok(mate.downed);
  room.applyDamage(enemies[0], 999, human, 'rifle', false);
  assert.ok(enemies[0].downed);
  room.applyDamage(enemies[1], 999, human, 'rifle', false);
  assert.ok(!enemies[0].alive && !enemies[1].alive, 'gegnerisches Team komplett raus');
  step(room, 0, 0, 1);
  const finale = transport.sent.find((m) => m.ev === 'finale').args[0];
  assert.deepEqual(finale.team.sort(), [human.id, mate.id].sort());
  assert.equal(finale.winner.id, human.id, 'Mensch vertritt das Team');
  assert.ok(!mate.downed, 'steht wieder auf');
  step(room, 0, 0, 6 * 30);
  const end = transport.sent.find((m) => m.ev === 'matchEnd').args[0];
  assert.deepEqual(end.winnerTeam.sort(), [human.id, mate.id].sort());
  assert.equal(end.standings.find((s) => s.id === mate.id).place, 1);
  assert.equal(end.standings.find((s) => s.id === enemies[1].id).place, 2);
  assert.equal(recorded.length, 1);
  assert.equal(recorded[0].participants.filter((p) => p.place === 1).length, 2);
});

test('Solo unverändert: kein Niederschlagen, jeder ist ein eigenes Team', () => {
  const { room, human, transport } = squadRoom({ teamSize: 1, players: 4 });
  const enemy = [...room.players.values()].find((p) => p !== human);
  assert.equal(room.teamCount, 4);
  room.applyDamage(human, 999, enemy, 'rifle', false);
  assert.ok(!human.alive);
  assert.equal(human.place, 4);
  assert.equal(transport.sent.find((m) => m.ev === 'eliminated').args[0].place, 4);
});

test('Vorhersage: Kriechen im Client stimmt mit dem Server überein', () => {
  const { room, human, transport } = squadRoom({ teamSize: 2, players: 4 });
  const enemy = [...room.players.values()].find((p) => p.team !== human.team);
  room.applyDamage(human, 999, enemy, 'rifle', false);
  step(room, 0, 0, 2);
  const me = transport.sent.filter((m) => m.ev === 'state' && m.to === 'sock-1').at(-1).args[1];
  const pred = new Predictor(room.world, human.stats);
  pred.reconcile(me);
  assert.equal(pred.state.downed, true);
  for (let i = 0; i < 20; i++) {
    const keys = KEY.FWD | KEY.SPRINT | (i % 5 === 0 ? KEY.JUMP : 0);
    pred.predict(seq.n, keys, 0.4);
    step(room, keys, 0.4, 1);
  }
  assert.ok(Math.hypot(pred.state.x - human.x, pred.state.z - human.z) < 0.01, 'gleiche Position');
});

test('KI im Squad: komplette Partien ohne Fehler, Platzierungen je Team, KI belebt wieder', () => {
  let revives = 0;
  for (const [map, teamSize, seed] of [['kirschhof', 4, 3], ['kirschhof', 2, 8], ['bergtal', 4, 5]]) {
    const transport = fakeTransport();
    const errors = [];
    const log = { info() {}, warn() {}, error: (m) => errors.push(m) };
    const recorded = [];
    const max = teamPlayerCount(getMap(map).singlePlayers, teamSize);
    const room = new Room({ id: `KI-${map}`, mode: 'single', code: null, maxPlayers: max, lobbyWait: 30, teamSize, transport, db: { recordMatch: (m) => recorded.push(m) }, log, seed, map });
    room.beginCountdown(0.1);
    let downs = 0;
    for (let i = 0; i < 30 * 60 * 9 && room.state === 'playing' || i < 10; i++) {
      room.tick(TICK_DT);
      for (const f of room.fx) {
        if (f.k === 'rv') revives++;
        if (f.k === 'dn') downs++;
      }
      room.fx = [];
      if (room.state === 'ended') break;
    }
    assert.deepEqual(errors, [], `${map}: keine KI-Fehler`);
    assert.equal(room.state, 'ended', `${map}/${teamSize}: Partie endet`);
    assert.ok(downs > 0, `${map}/${teamSize}: Niederschlagen kommt vor (${downs})`);
    const byTeam = new Map();
    for (const p of room.players.values()) {
      if (!byTeam.has(p.team)) byTeam.set(p.team, new Set());
      byTeam.get(p.team).add(p.place);
    }
    for (const [team, places] of byTeam) assert.equal(places.size, 1, `Team ${team}: eine gemeinsame Platzierung`);
    const places = [...byTeam.values()].map((s) => [...s][0]).sort((a, b) => a - b);
    assert.deepEqual(places, Array.from({ length: room.teamCount }, (_, i) => i + 1), `${map}/${teamSize}: Plätze 1 bis ${room.teamCount}`);
    assert.equal(recorded.length, 1);
  }
  assert.ok(revives > 0, `KI belebt wieder (${revives})`);
});
