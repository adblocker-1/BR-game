// Einstiegspunkt des Browser-Clients: verbindet Menüs, Netzwerk und Spielansicht.
import { isSoftwareRenderer } from './graphics.js';
import './styles.css';
import './showcase.css';
import './paper.css';
import './changelog.css';
import './victory.css';
import './squad.css';
import './auth.css';
import './social.css';
import { Net } from './net.js';
import { Input } from './input.js';
import { Sfx } from './audio.js';
import { Game } from './game.js';
import { Minimap } from './minimap.js';
import { Hud, Menu, LobbyView, showScreen, renderResults, renderVictory, showVictory, wonMatch, $ } from './ui.js';
import { teamModeName } from '../../shared/teams.js';
import { conditionsAnnouncement } from '../../shared/conditions.js';
import { preloadTextures } from './assets.js';
import { loadWeaponModels } from './scene/weapons.js';
import { loadTrees } from './scene/trees.js';
import { buildWeaponIcons } from './weaponIcons.js';
import './hud.css';
import { mountKeybindEditor, refreshKeyHints } from './keybinds.js';
import { PadNav } from './padNav.js';
import { setupChangelog } from './changelog.js';
import { setupAuth, fetchAccount, logout } from './auth.js';
import { ProgressUi } from './profile.js';
import './progress.css';
import { ChatBox } from './chat.js';
import { SocialUi } from './social.js';
import { LiveContent } from './live.js';
import './live.css';
import { EVENTS } from '../../shared/events.js';
import { ReplayUi, parseReplayRef, rememberReplay } from './replay.js';
import { ClanUi } from './clans.js';
import './clans.css';
import { parseClipQuery } from '../../shared/clips.js';

const net = new Net();
const canvas = $('game');
const input = new Input(canvas);
const sfx = new Sfx();
const hud = new Hud();
const minimap = new Minimap($('minimap'));
const game = new Game({ canvas, input, net, hud, sfx, minimap });

let phase = 'auth'; // auth | menu | joining | lobby | playing | results | replay | watch
let myId = null;
let myPlace = null;
let lastPlay = null;

let social = null; // Freunde und Party (unten angelegt; das Menü meldet seine Auswahl schon beim Aufbau)
const menu = new Menu({
  onPlay: (mode, values) => play(mode, values),
  onInspect: (delta, view) => game.inspectCharacter(delta, view),
  onCharacterChange: (id) => game.showMenuScene(id),
  onSensitivity: (v) => input.setSensitivity(v),
  getGraphics: () => game.graphics,
  onGraphics: (next) => game.setGraphics(next),
  onPlayer: (name) => progress.open('stats', name),
  onPrefs: () => social?.sendPrefs(),
});
setupChangelog(document.querySelector('[data-dialog="changelog"]'), $('changelog'));
showGpuInfo(game.gpu);

// Welche Grafik nutzt der Browser? Im Grafikmenü anzeigen und im Hauptmenü warnen, wenn ohne
// Grafikkarte (Software-Rendering) gerechnet wird: dann hilft keine Grafikstufe, nur der Browser.
function showGpuInfo(gpu) {
  const name = gpu || 'unknown (hidden by the browser)';
  const software = isSoftwareRenderer(gpu);
  const info = $('gfx-gpu');
  info.textContent = `Graphics: ${name}${software ? ' – software rendering, no GPU!' : ''}`;
  info.classList.toggle('warn', software);
  if (!software) return;
  const firefox = /firefox/i.test(navigator.userAgent);
  const box = $('gpu-warning');
  box.innerHTML = '<b>Your browser is not using your graphics card.</b> '
    + `It renders the game in software (${escapeHtml(name)}), so it will be slow on every setting. `
    + (firefox
      ? 'In Firefox open <code>about:support</code> and check “WebGL 1 Driver Renderer”. On Ubuntu the Snap version of Firefox often cannot use the GPU driver: try the Firefox .deb from Mozilla or Chrome/Chromium.'
      : 'In Chrome open <code>chrome://settings/system</code>, turn on “Use graphics acceleration when available” and restart the browser. <code>chrome://gpu</code> shows whether WebGL is hardware accelerated.');
  box.hidden = false;
}

function escapeHtml(t) {
  return String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}
// Level, Statistikseite, Skins und Ranked (profile.js)
const progress = new ProgressUi({
  getAccount: () => account,
  getCharacter: () => menu.selected,
  onLook: (look) => game.setMenuLook(look),
  onSignIn: () => {
    backToMenu();
    showAuth('login');
  },
});
$('btn-profile').addEventListener('click', () => progress.open('stats'));
// Wochenend-Events und Aufgaben (live.js)
const live = new LiveContent({
  getAccount: () => account,
  onSignIn: () => {
    backToMenu();
    showAuth('login');
  },
});

const lobby = new LobbyView({
  onStartNow: () => net.startNow(),
  onLeave: () => backToMenu(),
  onOptions: async (opts) => {
    const res = await net.request('lobbyOptions', opts);
    lobby.error(res.ok ? '' : res.error);
  },
});

// ---------- Freunde, Party, Chat ----------

social = new SocialUi({
  net,
  prefs: () => ({ character: menu.selected, map: menu.map, team: menu.team }),
  // Einladung in eine private Lobby angenommen: mit deren Code beitreten
  onJoinRoom: (code, invite) => {
    if (phase === 'playing' || phase === 'joining' || phase === 'auth') return;
    if (phase !== 'menu') backToMenu();
    play('multi', { ...menu.values(), code, map: invite.map, team: invite.team, fixedCode: true });
  },
  onPartyChange: () => updatePartyLock(),
  toast: (text) => hud.toast(text, 3500),
  inMatch: () => phase === 'playing',
  onWatch: (name) => startWatching(name),
});
document.querySelector('[data-dialog="social"]').addEventListener('click', () => social.refreshFriends());

// Clans (1.53.0)
const clanUi = new ClanUi({ net, toast: (text) => hud.toast(text, 3500), inMatch: () => phase === 'playing' });

// In einer Party startet nur die Führung; alle anderen sehen, auf wen sie warten
function updatePartyLock() {
  menu.setPartyLock(social.follower ? `${social.leaderName()} leads your party and starts the match for everyone.` : null);
}

// Chat im Spiel (Enter, schließt nach dem Senden), in der Lobby (immer offen)
const hudChat = new ChatBox($('hud-chat'), {
  fades: true,
  onSend: (text) => net.send('chat', { text }),
  onClose: () => input.endTyping(),
});
const lobbyChat = new ChatBox($('lobby-chat'), { onSend: (text) => net.send('chat', { text }) });

net.on('chat', (m) => {
  if (!m || typeof m.text !== 'string') return;
  const msg = { ch: m.ch, name: typeof m.name === 'string' ? m.name : '', text: m.text };
  if (phase === 'playing' && m.id != null) {
    msg.color = m.id === myId ? (game.mateColors?.get(myId) || '') : game.mateColors?.get(m.id) || '';
  }
  if (m.ch === 'party') {
    social.partyChat.add(msg);
    if (phase === 'playing') hudChat.add(msg);
  } else if (m.ch === 'clan') {
    clanUi.addMessage(m);
    if (phase === 'playing' && !m.sys) hudChat.add(msg);
  } else if (m.ch === 'lobby') {
    lobbyChat.add(msg);
  } else if (m.ch === 'sys') {
    (phase === 'playing' || phase === 'results' ? hudChat : phase === 'lobby' ? lobbyChat : social.partyChat).add(msg);
  } else {
    hudChat.add(msg);
  }
  if (m.ch !== 'sys' && !(m.id != null && m.id === myId)) sfx.chatMessage();
});

// Markierung eines Teammitglieds
net.on('mark', (m) => {
  if (phase !== 'playing') return;
  const ping = game.onMark(m);
  if (ping) hudChat.add({ ch: 'ping', name: ping.name, color: ping.color, text: ping.label });
});

// Die Party-Führung hat eine Partie gestartet: mitkommen
net.on('partyJoined', (res) => {
  if (!res?.ok || phase === 'auth') return;
  if (phase !== 'menu') backToMenu('', { leave: false });
  sfx.ensure();
  sfx.setMenuMusic(false);
  lastPlay = null;
  enterLobby(res);
});

// ---------- Konto / Startbildschirm ----------

let account = null; // { name } wenn angemeldet, sonst null (Gast)
let guestName = null; // Standardname, den der Server diesem Gast gibt
let sessionWaiters = [];

function setAccount(next) {
  account = next;
  social?.setAccount(account);
  clanUi?.setAccount(account);
  menu.accountName = account ? account.name : null;
  $('account-label').textContent = account ? 'Signed in as' : 'Guest:';
  $('account-name').textContent = account ? account.name : (guestName || 'random name');
  $('account-badge').hidden = !account;
  $('account-action').textContent = account ? 'Sign out' : 'Sign in';
  // Level, Skins und Ranked-Wertung des Kontos laden (Gast: alles zurücksetzen)
  progress.refresh();
  live?.refreshQuests();
}

// Nach An- oder Abmelden neu verbinden und warten, bis der Server die Sitzung bestätigt
function reconnectForSession(ms = 5000) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    sessionWaiters.push((s) => {
      clearTimeout(timer);
      resolve(s);
    });
    net.reconnect();
  });
}

function showAuth(tab) {
  phase = 'auth';
  menu.error('');
  showScreen('auth');
  auth.show(tab);
}

function enterMenu() {
  phase = 'menu';
  showScreen('menu');
  menu.loadLeaderboard();
}

const auth = setupAuth({
  onDone: async ({ account: acc }) => {
    if (acc) await reconnectForSession();
    setAccount(acc);
    enterMenu();
  },
});

$('account-action').addEventListener('click', async () => {
  if (phase !== 'menu') return;
  if (account) {
    $('account-action').disabled = true;
    await logout();
    setAccount(null);
    await reconnectForSession();
    $('account-action').disabled = false;
  }
  showAuth('login');
});

net.on('session', (s) => {
  guestName = s?.guestName || null;
  // Der Server ist maßgeblich (abgelaufene Sitzung = Gast)
  setAccount(s?.account || null);
  const waiters = sessionWaiters;
  sessionWaiters = [];
  for (const fn of waiters) fn(s);
});

// Killcam an/aus (Einstellungen > General), gespeichert im Browser
function killcamEnabled() {
  return localStorage.getItem('kumo.killcam') !== 'off';
}
$('killcam-toggle').checked = killcamEnabled();
$('killcam-toggle').addEventListener('change', (e) => localStorage.setItem('kumo.killcam', e.target.checked ? 'on' : 'off'));

// ---------- Ablaufsteuerung ----------

async function play(mode, values) {
  if (phase === 'joining') return;
  sfx.ensure();
  sfx.setMenuMusic(false); // Musik gibt es nur im Hauptmenü
  lastPlay = { mode, values };
  phase = 'joining';
  menu.setBusy(true);
  // Während des Beitritts den Hauptthread für die Serverantwort freihalten.
  game.joining = true;
  // Ranked nur im öffentlichen Matchmaking: nicht bei privater Lobby, Einladung oder „Nochmal“ mit festem Code
  const ranked = mode === 'multi' && values.private !== true && !values.fixedCode && progress.ranked();
  // Wochenend-Event (Einzel- und Mehrspieler); eine neue private Lobby startet im gewählten Event
  // (dort ist jedes jederzeit wählbar). Beitritt per Code: Modus bestimmt die Lobby.
  const event = mode === 'training' || ranked ? null : values.event !== undefined ? values.event : live.event();
  if (event) values = { ...values, event };
  const res = await net.join({
    mode, character: values.character, code: ranked ? '' : values.code, map: values.map, team: values.team, view: 'first', private: values.private === true, ranked, event,
  });
  game.joining = false;
  menu.setBusy(false);
  if (phase !== 'joining') return;
  if (!res.ok) {
    phase = 'menu';
    showScreen('menu');
    sfx.setMenuMusic(true);
    menu.error(res.error || 'Could not join.');
    return;
  }
  // Neue private Lobby: „Nochmal spielen“ kommt mit demselben Code wieder zusammen
  if (res.code) lastPlay = { mode, values: { ...values, code: res.code, private: false, fixedCode: true } };
  enterLobby(res);
}

function enterLobby(res) {
  myId = res.playerId;
  myPlace = null;
  if (res.guest && account) {
    // Sitzung abgelaufen oder anderswo abgemeldet: Server hat als Gast aufgenommen
    setAccount(null);
    hud.toast(`Your sign-in has expired, you are playing as guest “${res.name}”.`, 4500);
  }
  phase = 'lobby';
  lobbyChat.clear();
  lobby.error('');
  lobby.render(res.lobby, myId);
  progress.renderLobby(res.lobby);
  social.renderLobbyInvites(!!res.lobby?.private);
  showScreen('lobby');
}

// leave: false, wenn der Server einen schon in einen anderen Raum gebracht hat (Party)
function backToMenu(message, { leave = true } = {}) {
  hudChat.close();
  if (phase === 'watch') net.send('watch:stop');
  else if (phase !== 'menu' && leave) net.leave();
  phase = 'menu';
  $('watch-bar').classList.add('hidden');
  document.body.classList.remove('in-match', 'training', 'replaying', 'watching');
  game.stop();
  hud.hide();
  showVictory(false);
  document.body.classList.remove('slowmo');
  $('lock-overlay').classList.add('hidden');
  showScreen('menu');
  sfx.setMenuMusic(true);
  game.showMenuScene(menu.selected);
  menu.error(message || '');
  menu.loadLeaderboard();
  progress.refresh(); // neues Level und neue Skins nach der Partie
  live.refresh(); // Aufgaben und Event-Plan
}

function updateLockOverlay() {
  const show = phase === 'playing' && !game.ended && !input.captured;
  $('lock-overlay').classList.toggle('hidden', !show);
}

// ---------- Netzwerkereignisse ----------

net.on('connect', () => {
  menu.setConnection('ok', 'Online');
  menu.loadLeaderboard();
});
net.on('connect_error', () => {
  menu.setConnection('bad', 'Server unreachable, retrying …');
});
net.on('disconnect', () => {
  menu.setConnection('bad', 'Disconnected, reconnecting …');
  if (phase === 'lobby' || phase === 'playing' || phase === 'joining' || phase === 'watch') {
    backToMenu('The connection to the server was lost. Please join again.');
  }
});
net.on('serverError', (e) => hud.toast(e?.error || 'Server error'));

net.on('lobby', (info) => {
  if (phase !== 'lobby') return;
  lobby.render(info, myId);
  progress.renderLobby(info);
  social.renderLobbyInvites(!!info.private);
});

net.on('matchStart', (data) => {
  if (phase !== 'lobby' && phase !== 'joining') return;
  phase = 'playing';
  document.body.classList.add('in-match');
  document.body.classList.toggle('training', data.mode === 'training');
  $('training-panel').classList.toggle('hidden', data.mode !== 'training');
  myId = data.you;
  showScreen(null);
  hud.reset();
  hudChat.clear();
  hud.show();
  progress.renderResult(null);
  game.start(data);
  const bots = data.players.filter((p) => p.bot).length;
  const team = data.team || 1;
  let notice;
  if (team > 1) {
    // Duo/Squad: Teamgröße, Zahl der Teams und KI im eigenen Team
    const mine = data.players.find((p) => p.id === data.you)?.team;
    const mateBots = data.players.filter((p) => p.team === mine && p.bot).length;
    notice = `${teamModeName(team)} · ${data.teams} teams of ${team}${mateBots ? ` · ${mateBots} AI in your team` : ''}`;
  } else if (data.mode === 'training') notice = 'Weapons on the racks behind you · infinite ammo · targets stand up again';
  else if (data.mode === 'single') notice = `Solo · ${bots} AI opponents`;
  else if (data.humans <= 1) notice = `AI opponents only · ${bots} bots`;
  else notice = `${data.humans} humans · ${bots} AI opponents`;
  const ev = data.event ? EVENTS[data.event] : null;
  if (data.event === 'tdm') notice = `Team Deathmatch · 8 vs 8 · first to ${data.tdm?.g ?? 40}`;
  // Custom Game: Regeln und Turnierrunde (1.53.0)
  if (data.custom) notice = `${data.custom} · ${notice}`;
  if (data.series) notice = `Tournament round ${data.series.round} of ${data.series.rounds} · ${notice}`;
  hud.setAiNotice(data.ranked ? `Ranked · ${notice}` : ev && data.event !== 'tdm' ? `${ev.name} · ${notice}` : notice);
  if (ev) setTimeout(() => { if (phase === 'playing') hud.center(ev.name, ev.desc, 4200); }, 600);
  // Ranked: Der Einsatz ist mit dem Start gezahlt
  if (data.ranked && data.stake) {
    hud.toast(data.stake.entry > 0 ? `Ranked entry paid: −${data.stake.entry} RP (${data.stake.before} → ${data.stake.after})` : 'Ranked: no entry in Bronze', 3500);
    progress.refresh?.();
  }
  // Tageszeit und Wetter der Partie kurz ansagen (nicht bei Tag und klarem Himmel)
  const cond = game.conditions;
  if (data.mode !== 'training' && cond && (cond.time !== 'day' || cond.weather !== 'clear')) {
    setTimeout(() => { if (phase === 'playing') hud.toast(conditionsAnnouncement(cond), 4200); }, data.ranked && data.stake ? 4000 : 1200);
  }
  updateLockOverlay();
});

net.on('state', (common, me) => game.onState(common, me));

net.on('feed', (feed) => {
  if (phase === 'watch') {
    hud.addFeed(feed, -1, game.mates);
    game.onFeed(feed);
    return;
  }
  if (phase !== 'playing') return;
  hud.addFeed(feed, myId, game.mates);
  game.onFeed(feed);
  if (feed.killerId !== myId || feed.victimId === myId) return;
  if (feed.training) {
    hud.center(`Target down · ${feed.victim}`, 'Stands up again in 3 s', 1200);
    return;
  }
  if (game.event === 'tdm') {
    hud.center(`${feed.victim} eliminated!`, 'One point for your team', 1500);
    return;
  }
  if (feed.down) hud.center(`${feed.victim} is down!`, 'Not out yet, the team can help', 1500);
  else hud.center(`${feed.victim} eliminated!`, game.teamSize > 1 ? `${feed.teams} ${feed.teams === 1 ? 'team' : 'teams'} left` : `${feed.alive} left`, 1800);
});

net.on('eliminated', (d) => {
  if (phase !== 'playing') return;
  myPlace = d.place;
  if (d.place) game.rankedPlace = d.place; // Ranked-Anzeige: Platz steht fest
  game.onEliminated();
  // Killcam: die letzten Sekunden aus der Sicht der Person, die ausgeschaltet hat (abschaltbar in den Einstellungen)
  const killcam = killcamEnabled() && game.startKillcam(d);
  const SELF_CAUSE = {
    zone: 'Caught by the zone', fall: 'Fell too far', bleed: 'Bled out', fire: 'Burned',
    rocket: 'Hit by your own rocket', frag: 'Hit by your own grenade', explosion: 'Caught in an explosion', crash: 'Caught in an accident',
    train: 'Hit by the Shinkansen',
  };
  const reason = d.by ? `Eliminated by ${d.by}` : SELF_CAUSE[d.cause] || 'You left the match';
  if (d.respawn) {
    // Team Deathmatch: nach ein paar Sekunden geht es am Startpunkt des Teams weiter
    hud.center('Eliminated', `${reason} · back in ${d.respawn} s`, killcam ? 2500 : Math.round(d.respawn * 1000) - 300);
    return;
  }
  if (!d.place) {
    // Duo/Squad: Das Team spielt weiter, man schaut zu
    hud.center('Eliminated, your team fights on', `${reason} · ${d.kills} eliminations · you are spectating your team`, killcam ? 2500 : 6000);
    return;
  }
  const what = (d.team || 1) > 1 ? 'Your team is out' : 'Eliminated';
  hud.center(`${what} · place ${d.place} of ${d.total}`, `${reason} · ${d.kills} eliminations`, killcam ? 2500 : 6000);
});

// Duo/Squad: Am Funkturm zurückgeholt (man selbst oder Teammitglieder)
net.on('recalled', (d) => {
  if (phase !== 'playing') return;
  if (d.ids.includes(myId)) myPlace = 0;
  game.onRecalled(d);
});

// Team Deathmatch: wieder im Spiel (am Startpunkt des Teams, kurz geschützt)
net.on('respawned', (d) => {
  if (phase !== 'playing') return;
  game.onRespawned(d);
  hud.center('Back in the fight!', `Protected for ${d.protect} s or until you shoot`, 1600);
  updateLockOverlay();
});

// Duo/Squad: Das restliche Team ist auch ausgeschieden (man war schon vorher raus)
net.on('teamOut', (d) => {
  if (phase !== 'playing') return;
  myPlace = d.place;
  hud.center(`Your team is out · place ${d.place} of ${d.total}`, '', 5000);
});

// Letzte Person übrig: Zeitlupe, die siegreiche Figur kann sich weiter bewegen
net.on('finale', (d) => {
  if (phase === 'watch') {
    game.onFinale(d);
    document.body.classList.add('slowmo');
    hud.center(d.team?.length > 1 ? `${d.winner.name}’s team wins!` : `${d.winner.name} wins!`, '', d.seconds * 1000);
    return;
  }
  if (phase !== 'playing') return;
  game.onFinale(d);
  document.body.classList.add('slowmo');
  const ms = d.seconds * 1000;
  if (d.winner.id === myId || (d.team || []).includes(myId)) {
    sfx.victory();
    if ((d.team || []).length > 1) hud.center('Your team wins!', 'Enjoy the moment 🌸', ms);
    else hud.center('Last one standing!', 'Enjoy the moment 🌸', ms);
  } else if ((d.team || []).length > 1) {
    hud.center(`${d.winner.name}’s team wins!`, '', ms);
  } else {
    hud.center(`${d.winner.name} wins!`, '', ms);
  }
});

net.on('matchEnd', (data) => {
  if (phase === 'watch') {
    // Zuschauen: Ergebnis kurz zeigen, dann zurück ins Menü
    game.onMatchEnd();
    document.body.classList.remove('slowmo');
    const w = data.winner;
    hud.center('Match over', w ? `${w.name}${w.bot ? ' (AI)' : ''}${(data.team || 1) > 1 ? '’s team' : ''} won` : '', 5000);
    setTimeout(() => { if (phase === 'watch') backToMenu(); }, 6000);
    return;
  }
  if (phase !== 'playing') return;
  // Replay der Partie: im Ergebnis anbieten und im Browser merken (auch für Gäste)
  lastReplay = data.replay || null;
  lastClip = null;
  showClipButtons();
  $('results-replay').hidden = !lastReplay;
  if (lastReplay) {
    const mine = data.standings.find((s) => s.id === myId);
    rememberReplay({
      id: lastReplay, createdAt: new Date().toISOString(), map: game.world?.map?.id || null, mode: game.mode, teamSize: data.team || 1,
      duration: data.duration, winner: data.winner?.name || null, place: mine?.place || null, kills: mine?.kills ?? null,
    });
  }
  game.onMatchEnd();
  document.body.classList.remove('slowmo');
  const mine = data.standings.find((s) => s.id === myId);
  if (mine) myPlace = mine.place;
  const won = wonMatch(data, myId);
  renderResults(data, myId, myPlace);
  phase = 'results';
  document.body.classList.remove('in-match');
  updateLockOverlay();
  if (won) {
    // Siegesbild im Vollbild. Das Foto ist das nächste gezeichnete Bild der Partie.
    hud.center('', '', 0);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (phase !== 'results') return;
      renderVictory(data, myId, game.takePhoto());
      showVictory(true);
    }));
    return;
  }
  if (data.event === 'tdm') hud.center(data.winner ? 'Your team lost' : 'Draw!', data.tdm ? `${data.tdm.s.join(' : ')}` : '', 3000);
  else hud.center((data.team || 1) > 1 && data.winner ? `${data.winner.name}’s team wins!` : `${data.winner ? data.winner.name : 'Nobody'} wins!`, '', 3000);
  setTimeout(() => {
    if (phase === 'results') showScreen('results');
  }, 1800);
});

// Nach der Partie: XP, Level, Erfolge, neue Skins und Ranked-Wertung (kommt direkt nach matchEnd)
net.on('progress', (d) => {
  if (phase !== 'results' && phase !== 'playing') return;
  progress.renderResult(d);
});

// Highlight-Clip der eigenen Siegpartie (1.53.0): kommt direkt nach matchEnd
net.on('clip', (c) => {
  if (!c || c.replay !== lastReplay) return;
  lastClip = { from: c.from, to: c.to, pov: c.pov, kills: c.kills };
  rememberReplay({ ...(localReplayInfo(lastReplay) || { id: lastReplay }), clip: lastClip });
  showClipButtons();
});

// Live zuschauen endet (Partie vorbei, Raum zu)
net.on('watch:end', (d) => {
  if (phase !== 'watch') return;
  backToMenu(d?.reason || 'The match is over.');
});

net.on('roomClosed', (d) => {
  if (d?.cheat && (phase === 'lobby' || phase === 'playing' || phase === 'results')) {
    backToMenu(`You were ${d.reason}. The match does not count for you.`);
    return;
  }
  if (phase === 'lobby' || phase === 'playing') backToMenu(`Room closed: ${d?.reason || 'unknown'}`);
});

// ---------- Eingabe/Overlay ----------

input.on('lockchange', () => {
  if (!input.captured) hudChat.close();
  updateLockOverlay();
});
// Controller: Start-Knopf (oder A auf dem Pausenbild) setzt die Partie fort; im Replay Pause/weiter
input.on('pause', () => {
  if (phase === 'replay') {
    replayUi.player?.togglePause();
    return;
  }
  if (phase === 'playing' && !game.ended) {
    sfx.ensure();
    input.capturePad();
  }
});
input.on('chat', () => {
  if (phase !== 'playing' || hudChat.isOpen) return;
  input.beginTyping();
  hudChat.open(game.teamSize > 1 ? 'Team' : 'All');
});
input.on('ping', () => {
  if (phase === 'playing') game.requestMark();
});
input.on('tab', (down) => {
  if (phase === 'playing' || phase === 'replay' || phase === 'watch') hud.toggleScoreboard(down);
});
input.on('map', () => {
  if (phase === 'playing') game.toggleMap();
});

// Tastenbelegung in den Einstellungen; Hinweise im Spiel folgen der Belegung
const keyEditor = mountKeybindEditor(input.binds, {
  table: $('keybind-table'),
  reset: $('keybind-reset'),
  note: $('keybind-note'),
  dialog: $('settings'),
});

// Controller in den Menüs (und im Pausenbild der Partie); A ohne gewähltes Element setzt die Partie fort
new PadNav({
  input,
  active: () => !keyEditor.capturing && !(phase === 'playing' && input.captured) && !hudChat.isOpen,
  onIdleA: () => {
    if (phase !== 'playing' || game.ended || input.captured) return false;
    sfx.ensure();
    input.capturePad();
    return true;
  },
});
document.addEventListener('mousemove', (e) => {
  if (Math.abs(e.movementX) + Math.abs(e.movementY) > 3) document.body.classList.remove('pad-nav');
});

// Controller-Einstellungen (Empfindlichkeit, invertiert, Vibration)
{
  const sens = $('pad-sens');
  const out = $('pad-sens-out');
  sens.value = String(input.padSens);
  out.textContent = input.padSens.toFixed(1);
  sens.addEventListener('input', () => {
    input.setPadSensitivity(Number(sens.value));
    out.textContent = Number(sens.value).toFixed(1);
  });
  $('pad-invert').checked = input.padInvert;
  $('pad-invert').addEventListener('change', (e) => input.setPadInvert(e.target.checked));
  $('pad-vibrate').checked = input.padVibrate;
  $('pad-vibrate').addEventListener('change', (e) => input.setPadVibrate(e.target.checked));
  const status = $('pad-status');
  const showPad = () => {
    const gp = input.findPad();
    status.textContent = gp ? `Connected: ${gp.id.replace(/\s*\(.*$/, '').slice(0, 60) || 'controller'}` : 'No controller found. Connect one and press a button.';
    status.classList.toggle('ok', !!gp);
  };
  showPad();
  window.addEventListener('gamepadconnected', (e) => {
    showPad();
    hud.toast(`Controller connected${e.gamepad?.id ? `: ${e.gamepad.id.replace(/\s*\(.*$/, '').slice(0, 40)}` : ''}`, 2500);
  });
  window.addEventListener('gamepaddisconnected', () => {
    showPad();
    if (phase === 'playing' && input.padCaptured) input.releasePad();
  });
}
input.binds.onChange(() => refreshKeyHints(input.binds));
refreshKeyHints(input.binds);
// Das Tastaturlayout (z. B. QWERTZ) kennt der Browser erst etwas später
setTimeout(() => refreshKeyHints(input.binds), 500);

$('lock-overlay').addEventListener('click', async () => {
  sfx.ensure();
  const ok = await input.requestLock();
  if (!ok) hud.toast('Could not capture the mouse. Please wait a moment and click again.');
});
// Früher gab es eine Design-Auswahl; „Paperwork“ ist jetzt das einzige Design.
localStorage.removeItem('kumo.theme');
// Ebenso gab es früher eine Touch-Steuerung fürs Handy; ihre Einstellung wird nicht mehr gebraucht.
localStorage.removeItem('kumo.touch');
// Vor den Konten band ein Geräteschlüssel den frei gewählten Namen an den Browser.
localStorage.removeItem('kumo.key');
localStorage.removeItem('kumo.name');

$('btn-leave-match').addEventListener('click', (e) => {
  e.stopPropagation();
  backToMenu();
});
$('btn-spectate-menu').addEventListener('click', () => backToMenu());
$('btn-results-menu').addEventListener('click', () => backToMenu());
const playAgain = () => {
  const again = lastPlay;
  backToMenu();
  // In einer Party startet die Führung für alle
  if (again && !social.follower) setTimeout(() => play(again.mode, again.values), 300);
};
$('btn-again').addEventListener('click', playAgain);
$('btn-victory-again').addEventListener('click', playAgain);
$('btn-victory-menu').addEventListener('click', () => backToMenu());
$('btn-victory-results').addEventListener('click', () => {
  showVictory(false);
  showScreen('results');
});

// Lautstärke in den Einstellungen (gespeichert im Browser)
for (const key of ['master', 'sfx', 'music']) {
  const el = $(`vol-${key}`);
  const out = $(`vol-${key}-out`);
  const show = () => {
    out.textContent = `${el.value} %`;
  };
  el.value = String(Math.round(sfx.volume(key) * 100));
  show();
  el.addEventListener('input', () => {
    sfx.setVolume(key, Number(el.value) / 100);
    show();
  });
  // Beim Loslassen ein Probegeräusch, damit man die Effekt-Lautstärke hört
  if (key !== 'music') el.addEventListener('change', () => sfx.pickup());
}

// Leiser Klick für Knöpfe und Karten außerhalb der Partie
document.addEventListener('click', (e) => {
  if (phase === 'playing') return;
  if (e.target.closest('button, .char-card, .map-card, .team-card, summary')) sfx.ui();
});

menu.setConnection('', 'Connecting to server …');
setAccount(null);
// Gespeicherte Anmeldung („Angemeldet bleiben“) führt direkt ins Hauptmenü, sonst Startbildschirm
showScreen('auth');
fetchAccount().then((acc) => {
  if (phase !== 'auth') return;
  if (acc) {
    setAccount(acc);
    enterMenu();
  } else {
    auth.show('login');
  }
});
// Menümusik startet, sobald der Browser Ton erlaubt (erste Berührung, Klick oder Taste)
sfx.setMenuMusic(true);

// Ladeanzeige ausblenden, sobald die Texturen da sind (oder nach Zeitlimit)
// Texturen und Waffenmodelle zählen je zur Hälfte in die Ladeanzeige
const loadShare = [0, 0];
const showLoad = (i, p) => {
  loadShare[i] = p;
  $('loading-fill').style.width = `${Math.round((loadShare[0] + loadShare[1]) * 50)}%`;
};
// Baummodelle laden nebenher (klein); fehlen sie beim Weltaufbau noch, kommen die Bäume kurz danach dazu
loadTrees();
Promise.all([
  preloadTextures((p) => showLoad(0, p)),
  Promise.race([loadWeaponModels(game.renderer, (p) => showLoad(1, p)), new Promise((r) => setTimeout(r, 15000))]),
]).then(() => {
  $('loading').classList.add('hidden');
  buildWeaponIcons(game.renderer);
  if (linkedReplay) replayUi.open(linkedReplay, linkedClip);
});

// ---------- Replays ----------

let lastReplay = null; // ID der Aufnahme der letzten Partie
let replayFrom = 'menu'; // wohin „Exit“ zurückführt
const replayUi = new ReplayUi({
  game, hud, input, sfx,
  toast: (text) => hud.toast(text, 3500),
  enter: () => {
    hudChat.close();
    if (phase === 'results' || phase === 'lobby') net.leave();
    replayFrom = phase === 'auth' ? 'auth' : 'menu';
    game.stop();
    showVictory(false);
    showScreen(null);
    $('lock-overlay').classList.add('hidden');
    document.body.classList.remove('slowmo', 'training');
    document.body.classList.add('in-match', 'replaying');
    sfx.ensure();
    sfx.setMenuMusic(false);
    hud.reset();
    hud.show();
    phase = 'replay';
  },
  exit: () => {
    document.body.classList.remove('in-match', 'replaying', 'replay-free', 'slowmo');
    if (new URLSearchParams(location.search).has('replay')) history.replaceState(null, '', location.pathname);
    phase = 'replay-exit';
    if (replayFrom === 'auth' && !account) {
      game.stop();
      hud.hide();
      sfx.setMenuMusic(true);
      game.showMenuScene(menu.selected);
      showAuth('login');
      return;
    }
    backToMenu();
  },
  isSignedIn: () => !!account,
});
$('btn-watch-replay').addEventListener('click', () => lastReplay && replayUi.open(lastReplay));
$('btn-share-replay').addEventListener('click', () => lastReplay && replayUi.copyLink(lastReplay));
// Link mit ?replay=… öffnet die Aufnahme direkt, sobald das Spiel geladen ist (mit &clip=… als Highlight)
const linkedReplay = parseReplayRef(location.search);
const linkedClip = linkedReplay ? parseClipQuery(location.search) : null;

// ---------- Highlight-Clip (1.53.0) ----------

let lastClip = null; // { from, to, pov, kills } der letzten Siegpartie
function localReplayInfo(id) {
  try {
    return JSON.parse(localStorage.getItem('kumo.replays') || '[]').find((r) => r?.id === id) || null;
  } catch {
    return null;
  }
}
function showClipButtons() {
  const has = !!(lastReplay && lastClip);
  $('victory-clip').hidden = !has;
  $('btn-watch-clip').hidden = !has;
  $('btn-save-clip').hidden = !has;
}
const watchClip = () => lastReplay && lastClip && replayUi.open(lastReplay, lastClip);
$('btn-victory-clip').addEventListener('click', watchClip);
$('btn-watch-clip').addEventListener('click', watchClip);
$('btn-victory-clip-share').addEventListener('click', () => lastReplay && lastClip && replayUi.copyClipLink(lastReplay, lastClip));
const saveClip = () => lastReplay && lastClip && replayUi.open(lastReplay, lastClip, { record: true });
$('btn-victory-clip-save').addEventListener('click', saveClip);
$('btn-save-clip').addEventListener('click', saveClip);

// ---------- Live zuschauen (1.53.0) ----------

async function startWatching(name) {
  if (phase !== 'menu' && phase !== 'results') {
    hud.toast('Leave your match first to watch a friend.', 3000);
    return;
  }
  const res = await net.request('watch:start', { name });
  if (!res.ok || !res.start) {
    social.notice(res.error || 'Could not watch this match.');
    return;
  }
  const dlg = $('social');
  if (dlg.open) dlg.close();
  if (phase === 'results') net.leave();
  const start = res.start;
  sfx.ensure();
  sfx.setMenuMusic(false);
  showVictory(false);
  showScreen(null);
  $('lock-overlay').classList.add('hidden');
  hudChat.clear();
  hud.reset();
  hud.show();
  game.start(start);
  game.watching = true;
  game.watchTarget = start.watch.target;
  game.myAlive = false;
  game.spectateId = start.watch.target;
  for (const id of start.broken || []) game.breakWood(id);
  myId = 0;
  phase = 'watch';
  document.body.classList.add('in-match', 'replaying', 'watching');
  document.body.classList.toggle('training', false);
  const mapName = game.world?.map?.name || '';
  $('watch-title').textContent = `${start.watch.name} · ${mapName}${start.team > 1 ? ` · ${teamModeName(start.team)}` : ''}`;
  $('watch-bar').classList.remove('hidden');
  $('match-info').classList.add('hidden'); // Weg zur Zone gilt nur für die eigene Figur
  hud.toast(`Watching ${start.watch.name} live. You see what they see.`, 3500);
}
// N oder Klick ins Bild: nächste Figur (erst, wenn die beobachtete Person raus ist)
window.addEventListener('keydown', (e) => {
  if (phase !== 'watch' || e.target?.closest?.('input, textarea')) return;
  if (e.code === 'KeyN') game.nextSpectate();
  else if (e.code === 'Escape') backToMenu();
});
canvas.addEventListener('click', () => {
  if (phase === 'watch') game.nextSpectate();
});
$('watch-exit').addEventListener('click', () => {
  if (phase === 'watch') backToMenu();
});
setInterval(() => {
  if (phase !== 'watch') return;
  const s = game.players?.get(game.spectateId);
  const target = game.players?.get(game.watchTarget);
  $('watch-who').textContent = target?.alive
    ? `${target.kills} elim. · ${game.aliveCount} alive`
    : s ? `${target?.name || 'Your friend'} is out · following ${s.name}${s.bot ? ' (AI)' : ''} (N or click: next)` : '';
}, 300);

// Für automatisierte Tests im Browser (z. B. Playwright) einsehbar
window.__kumo = { game, net, input, sfx, social, hudChat, lobbyChat, replayUi, get phase() { return phase; } };
