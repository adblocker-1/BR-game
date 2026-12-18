// Einstiegspunkt des Browser-Clients: verbindet Menüs, Netzwerk und Spielansicht.
import './styles.css';
import './showcase.css';
import './paper.css';
import './changelog.css';
import './victory.css';
import './squad.css';
import './auth.css';
import { Net } from './net.js';
import { Input } from './input.js';
import { Sfx } from './audio.js';
import { Game } from './game.js';
import { Minimap } from './minimap.js';
import { Hud, Menu, LobbyView, showScreen, renderResults, renderVictory, showVictory, wonMatch, $ } from './ui.js';
import { teamModeName } from '../../shared/teams.js';
import { preloadTextures } from './assets.js';
import { loadWeaponModels } from './scene/weapons.js';
import { buildWeaponIcons } from './weaponIcons.js';
import './hud.css';
import { mountKeybindEditor, refreshKeyHints } from './keybinds.js';
import { setupChangelog } from './changelog.js';
import { setupAuth, fetchAccount, logout } from './auth.js';

const net = new Net();
const canvas = $('game');
const input = new Input(canvas);
const sfx = new Sfx();
const hud = new Hud();
const minimap = new Minimap($('minimap'));
const game = new Game({ canvas, input, net, hud, sfx, minimap });

let phase = 'auth'; // auth | menu | joining | lobby | playing | results
let myId = null;
let myPlace = null;
let lastPlay = null;

const menu = new Menu({
  onPlay: (mode, values) => play(mode, values),
  onInspect: (delta, view) => game.inspectCharacter(delta, view),
  onCharacterChange: (id) => game.showMenuScene(id),
  onSensitivity: (v) => input.setSensitivity(v),
  getGraphics: () => game.graphics,
  onGraphics: (next) => game.setGraphics(next),
});
setupChangelog(document.querySelector('[data-dialog="changelog"]'), $('changelog'));
const lobby = new LobbyView({
  onStartNow: () => net.startNow(),
  onLeave: () => backToMenu(),
});

// ---------- Konto / Startbildschirm ----------

let account = null; // { name } wenn angemeldet, sonst null (Gast)
let guestName = null; // Standardname, den der Server diesem Gast gibt
let sessionWaiters = [];

function setAccount(next) {
  account = next;
  menu.accountName = account ? account.name : null;
  $('account-label').textContent = account ? 'Angemeldet als' : 'Gast:';
  $('account-name').textContent = account ? account.name : (guestName || 'zufälliger Name');
  $('account-badge').hidden = !account;
  $('account-action').textContent = account ? 'Abmelden' : 'Anmelden';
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
  const res = await net.join({ mode, character: values.character, code: values.code, map: values.map, team: values.team, view: values.view });
  game.joining = false;
  menu.setBusy(false);
  if (phase !== 'joining') return;
  if (!res.ok) {
    phase = 'menu';
    showScreen('menu');
    sfx.setMenuMusic(true);
    menu.error(res.error || 'Beitritt fehlgeschlagen.');
    return;
  }
  myId = res.playerId;
  myPlace = null;
  if (res.guest && account) {
    // Sitzung abgelaufen oder anderswo abgemeldet: Server hat als Gast aufgenommen
    setAccount(null);
    hud.toast(`Deine Anmeldung ist abgelaufen – du spielst als Gast „${res.name}“.`, 4500);
  }
  phase = 'lobby';
  lobby.render(res.lobby, myId);
  showScreen('lobby');
}

function backToMenu(message) {
  if (phase !== 'menu') net.leave();
  phase = 'menu';
  document.body.classList.remove('in-match');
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
}

function updateLockOverlay() {
  const show = phase === 'playing' && !game.ended && !input.locked;
  $('lock-overlay').classList.toggle('hidden', !show);
}

// ---------- Netzwerkereignisse ----------

net.on('connect', () => {
  menu.setConnection('ok', 'Online');
  menu.loadLeaderboard();
});
net.on('connect_error', () => {
  menu.setConnection('bad', 'Server nicht erreichbar – neuer Versuch läuft …');
});
net.on('disconnect', () => {
  menu.setConnection('bad', 'Verbindung getrennt – verbinde neu …');
  if (phase === 'lobby' || phase === 'playing' || phase === 'joining') {
    backToMenu('Die Verbindung zum Server wurde unterbrochen. Bitte erneut beitreten.');
  }
});
net.on('serverError', (e) => hud.toast(e?.error || 'Serverfehler'));

net.on('lobby', (info) => {
  if (phase === 'lobby') lobby.render(info, myId);
});

net.on('matchStart', (data) => {
  if (phase !== 'lobby' && phase !== 'joining') return;
  phase = 'playing';
  document.body.classList.add('in-match');
  myId = data.you;
  showScreen(null);
  hud.reset();
  hud.show();
  game.start(data);
  const bots = data.players.filter((p) => p.bot).length;
  const team = data.team || 1;
  let notice;
  if (team > 1) {
    // Duo/Squad: Teamgröße, Zahl der Teams und KI im eigenen Team
    const mine = data.players.find((p) => p.id === data.you)?.team;
    const mateBots = data.players.filter((p) => p.team === mine && p.bot).length;
    notice = `${teamModeName(team)} · ${data.teams} Teams à ${team}${mateBots ? ` · ${mateBots} KI im Team` : ''}`;
  } else if (data.mode === 'single') notice = `Solo · ${bots} KI-Gegner`;
  else if (data.humans <= 1) notice = `Nur KI-Gegner · ${bots} Bots`;
  else notice = `${data.humans} Menschen · ${bots} KI-Gegner`;
  hud.setAiNotice(data.view === 'first' ? `${notice} · 1. Person` : notice);
  updateLockOverlay();
});

net.on('state', (common, me) => game.onState(common, me));

net.on('feed', (feed) => {
  if (phase !== 'playing') return;
  hud.addFeed(feed, myId, game.mates);
  game.onFeed(feed);
  if (feed.killerId !== myId || feed.victimId === myId) return;
  if (feed.down) hud.center(`${feed.victim} am Boden!`, 'Noch nicht ausgeschieden – das Team kann helfen', 1500);
  else hud.center(`${feed.victim} eliminiert!`, game.teamSize > 1 ? `Noch ${feed.teams} ${feed.teams === 1 ? 'Team' : 'Teams'} übrig` : `Noch ${feed.alive} übrig`, 1800);
});

net.on('eliminated', (d) => {
  if (phase !== 'playing') return;
  myPlace = d.place;
  game.onEliminated();
  const SELF_CAUSE = {
    zone: 'Die Zone hat dich erwischt', fall: 'Zu tief gefallen', bleed: 'Ausgeblutet', fire: 'Verbrannt',
    rocket: 'Von der eigenen Rakete erwischt', frag: 'Von der eigenen Granate erwischt', explosion: 'Von einer Explosion erwischt', crash: 'Bei einem Unfall erwischt',
    train: 'Vom Shinkansen erfasst',
  };
  const reason = d.by ? `Eliminiert von ${d.by}` : SELF_CAUSE[d.cause] || 'Du hast die Partie verlassen';
  if (!d.place) {
    // Duo/Squad: Das Team spielt weiter, man schaut zu
    hud.center('Ausgeschieden – dein Team kämpft weiter', `${reason} · ${d.kills} Eliminierungen · du schaust deinem Team zu`, 6000);
    return;
  }
  const what = (d.team || 1) > 1 ? 'Dein Team ist raus' : 'Ausgeschieden';
  hud.center(`${what} – Platz ${d.place} von ${d.total}`, `${reason} · ${d.kills} Eliminierungen`, 6000);
});

// Duo/Squad: Das restliche Team ist auch ausgeschieden (man war schon vorher raus)
net.on('teamOut', (d) => {
  if (phase !== 'playing') return;
  myPlace = d.place;
  hud.center(`Dein Team ist raus – Platz ${d.place} von ${d.total}`, '', 5000);
});

// Letzte Person übrig: Zeitlupe, die siegreiche Figur kann sich weiter bewegen
net.on('finale', (d) => {
  if (phase !== 'playing') return;
  game.onFinale(d);
  document.body.classList.add('slowmo');
  const ms = d.seconds * 1000;
  if (d.winner.id === myId || (d.team || []).includes(myId)) {
    sfx.victory();
    if ((d.team || []).length > 1) hud.center('Euer Team gewinnt!', 'Genießt den Moment 🌸', ms);
    else hud.center('Letzte Person!', 'Genieß den Moment 🌸', ms);
  } else if ((d.team || []).length > 1) {
    hud.center(`Team von ${d.winner.name} gewinnt!`, '', ms);
  } else {
    hud.center(`${d.winner.name} gewinnt!`, '', ms);
  }
});

net.on('matchEnd', (data) => {
  if (phase !== 'playing') return;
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
  hud.center((data.team || 1) > 1 && data.winner ? `Team von ${data.winner.name} gewinnt!` : `${data.winner ? data.winner.name : 'Niemand'} gewinnt!`, '', 3000);
  setTimeout(() => {
    if (phase === 'results') showScreen('results');
  }, 1800);
});

net.on('roomClosed', (d) => {
  if (phase === 'lobby' || phase === 'playing') backToMenu(`Raum geschlossen: ${d?.reason || 'unbekannt'}`);
});

// ---------- Eingabe/Overlay ----------

input.on('lockchange', () => updateLockOverlay());
input.on('tab', (down) => {
  if (phase === 'playing') hud.toggleScoreboard(down);
});
input.on('map', () => {
  if (phase === 'playing') game.toggleMap();
});

// Tastenbelegung in den Einstellungen; Hinweise im Spiel folgen der Belegung
mountKeybindEditor(input.binds, {
  table: $('keybind-table'),
  reset: $('keybind-reset'),
  note: $('keybind-note'),
  dialog: $('settings'),
});
input.binds.onChange(() => refreshKeyHints(input.binds));
refreshKeyHints(input.binds);
// Das Tastaturlayout (z. B. QWERTZ) kennt der Browser erst etwas später
setTimeout(() => refreshKeyHints(input.binds), 500);

$('lock-overlay').addEventListener('click', async () => {
  sfx.ensure();
  const ok = await input.requestLock();
  if (!ok) hud.toast('Steuerung konnte nicht aktiviert werden – bitte kurz warten und erneut klicken.');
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
  if (again) setTimeout(() => play(again.mode, again.values), 300);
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

menu.setConnection('', 'Verbinde mit Server …');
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
Promise.all([
  preloadTextures((p) => showLoad(0, p)),
  Promise.race([loadWeaponModels(game.renderer, (p) => showLoad(1, p)), new Promise((r) => setTimeout(r, 15000))]),
]).then(() => {
  $('loading').classList.add('hidden');
  buildWeaponIcons(game.renderer);
});

// Für automatisierte Tests im Browser (z. B. Playwright) einsehbar
window.__kumo = { game, net, input, sfx, get phase() { return phase; } };
