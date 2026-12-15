// Einstiegspunkt des Browser-Clients: verbindet Menüs, Netzwerk und Spielansicht.
import './styles.css';
import './showcase.css';
import './paper.css';
import { Net } from './net.js';
import { Input } from './input.js';
import { Sfx } from './audio.js';
import { Game } from './game.js';
import { Minimap } from './minimap.js';
import { Hud, Menu, LobbyView, showScreen, renderResults, $ } from './ui.js';
import { preloadTextures } from './assets.js';
import { mountKeybindEditor, refreshKeyHints } from './keybinds.js';

const net = new Net();
const canvas = $('game');
const input = new Input(canvas);
const sfx = new Sfx();
const hud = new Hud();
const minimap = new Minimap($('minimap'));
const game = new Game({ canvas, input, net, hud, sfx, minimap });

let phase = 'menu'; // menu | joining | lobby | playing | results
let myId = null;
let myPlace = null;
let lastPlay = null;

const menu = new Menu({
  onPlay: (mode, values) => play(mode, values),
  onInspect: (delta, view) => game.inspectCharacter(delta, view),
  onCharacterChange: (id) => game.showMenuScene(id),
  onSensitivity: (v) => input.setSensitivity(v),
  onQuality: (name) => game.setQuality(name),
  quality: game.qualityName,
});
const lobby = new LobbyView({
  onStartNow: () => net.startNow(),
  onLeave: () => backToMenu(),
});

// ---------- Ablaufsteuerung ----------

async function play(mode, values) {
  if (phase === 'joining') return;
  sfx.ensure();
  lastPlay = { mode, values };
  phase = 'joining';
  menu.setBusy(true);
  // Während des Beitritts den Hauptthread für die Serverantwort freihalten.
  game.joining = true;
  const res = await net.join({ mode, name: values.name, character: values.character, code: values.code });
  game.joining = false;
  menu.setBusy(false);
  if (phase !== 'joining') return;
  if (!res.ok) {
    phase = 'menu';
    showScreen('menu');
    menu.error(res.error || 'Beitritt fehlgeschlagen.');
    return;
  }
  myId = res.playerId;
  myPlace = null;
  if (!values.name) hud.toast(`Kein Name eingegeben – du spielst als „${res.name}“.`, 3500);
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
  $('lock-overlay').classList.add('hidden');
  showScreen('menu');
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
  if (data.mode === 'single') hud.setAiNotice(`Solo · ${bots} KI-Gegner`);
  else if (data.humans <= 1) hud.setAiNotice(`Nur KI-Gegner · ${bots} Bots`);
  else hud.setAiNotice(`${data.humans} Menschen · ${bots} KI-Gegner`);
  updateLockOverlay();
});

net.on('state', (common, me) => game.onState(common, me));

net.on('feed', (feed) => {
  if (phase !== 'playing') return;
  hud.addFeed(feed, myId);
  game.onFeed(feed);
  if (feed.killerId === myId && feed.victimId !== myId) hud.center(`${feed.victim} eliminiert!`, `Noch ${feed.alive} übrig`, 1800);
});

net.on('eliminated', (d) => {
  if (phase !== 'playing') return;
  myPlace = d.place;
  game.onEliminated();
  const reason = d.by ? `Eliminiert von ${d.by}` : d.cause === 'zone' ? 'Die Zone hat dich erwischt' : 'Du hast die Partie verlassen';
  hud.center(`Ausgeschieden – Platz ${d.place} von ${d.total}`, `${reason} · ${d.kills} Eliminierungen`, 6000);
});

net.on('matchEnd', (data) => {
  if (phase !== 'playing') return;
  game.onMatchEnd();
  const mine = data.standings.find((s) => s.id === myId);
  if (mine) myPlace = mine.place;
  const won = data.winner && data.winner.id === myId;
  if (won) {
    sfx.victory();
    hud.center('SIEG!', 'Du hast als letzte Person überlebt 🌸', 3000);
  } else {
    hud.center(`${data.winner ? data.winner.name : 'Niemand'} gewinnt!`, '', 3000);
  }
  renderResults(data, myId, myPlace);
  phase = 'results';
  document.body.classList.remove('in-match');
  updateLockOverlay();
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
input.on('mute', () => {
  const key = input.binds.label('mute');
  hud.toast(sfx.toggleMute() ? `Ton aus (${key})` : `Ton an (${key})`);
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
// Touch: Pause, Teilnehmerübersicht, Ton und Waffenfelder
$('t-pause').addEventListener('click', () => input.exitLock());
$('t-board').addEventListener('click', () => {
  if (phase === 'playing') hud.toggleScoreboard(!hud.scoreboardVisible);
});
// Auf dem Handy liegt die Übersicht über dem Spiel: Antippen schließt sie
$('scoreboard').addEventListener('click', () => {
  if (input.touchMode) hud.toggleScoreboard(false);
});
$('btn-mute').addEventListener('click', (e) => {
  e.stopPropagation();
  hud.toast(sfx.toggleMute() ? 'Ton aus' : 'Ton an');
});
$('slots').addEventListener('pointerdown', (e) => {
  const slot = e.target.closest('.slot');
  if (!slot || !input.locked || !input.touchMode) return;
  e.preventDefault();
  input.slotRequest = [...slot.parentElement.children].indexOf(slot);
});
// Design: „Anime“ (Standard) oder Entwurf „Paperwork“; auch per ?design=paper
const themeSelect = $('theme-input');
function applyTheme(name) {
  const theme = name === 'paper' ? 'paper' : 'anime';
  document.body.classList.toggle('paper', theme === 'paper');
  game.setTheme(theme);
  themeSelect.value = theme;
  localStorage.setItem('kumo.theme', theme);
}
applyTheme(new URLSearchParams(location.search).get('design') || localStorage.getItem('kumo.theme'));
themeSelect.addEventListener('change', () => applyTheme(themeSelect.value));

const touchSelect = $('touch-input');
touchSelect.value = input.touchPref;
touchSelect.addEventListener('change', () => input.setTouchPref(touchSelect.value));

$('btn-leave-match').addEventListener('click', (e) => {
  e.stopPropagation();
  backToMenu();
});
$('btn-spectate-menu').addEventListener('click', () => backToMenu());
$('btn-results-menu').addEventListener('click', () => backToMenu());
$('btn-again').addEventListener('click', () => {
  const again = lastPlay;
  backToMenu();
  if (again) setTimeout(() => play(again.mode, again.values), 300);
});

menu.setConnection('', 'Verbinde mit Server …');
showScreen('menu');

// Ladeanzeige ausblenden, sobald die Texturen da sind (oder nach Zeitlimit)
preloadTextures((p) => {
  $('loading-fill').style.width = `${Math.round(p * 100)}%`;
}).then(() => {
  $('loading').classList.add('hidden');
});

// Für automatisierte Tests im Browser (z. B. Playwright) einsehbar
window.__kumo = { game, net, input, get phase() { return phase; } };
