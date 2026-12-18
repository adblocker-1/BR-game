// DOM-Oberfläche: Menüs, Lobby, HUD und Ergebnisanzeige.
import { CHARACTERS, getCharacter, characterTraits } from '../../shared/characters.js';
import { WEAPONS, WEAPON_IDS, RARITY_COLORS, RARITY_NAMES, weaponStats } from '../../shared/weapons.js';
import { MAX_HP, MAX_ARMOR, TEAM_SIZES, DOWN_HP } from '../../shared/constants.js';
import { MAPS, getMap } from '../../shared/maps.js';
import { sanitizeTeamSize, teamModeName, teamPlayerCount } from '../../shared/teams.js';
import { mountSettingsTabs, mountGraphicsPanel } from './settingsUi.js';

const $ = (id) => document.getElementById(id);

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fmtTime(s) {
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${m}:${String(r).padStart(2, '0')}`;
}

const CAUSE_TEXT = {
  zone: 'die Zone', fall: 'einen Sturz', disconnect: 'Verbindungsabbruch', leave: 'Verlassen',
  car: 'Jeep', moto: 'Motorrad', crash: 'einen Unfall', explosion: 'eine Explosion', bleed: 'Ausbluten', fire: 'Feuer',
  frag: 'Sprenggranate',
  train: 'den Shinkansen',
};

// Teamfarben (Duo/Squad): eigenes Team grün, Nummern 1–4 im Team mit eigenen Tönen
export const MATE_COLORS = ['#5ff2a0', '#5fd4ff', '#ffb35f', '#e98bff'];

// Winkel relativ zur Kamera. Bei akutem Schaden zählt der aktuelle Ring.
export function zoneGuide(z, pos, yaw, outside) {
  if (!pos || !z) return { text: '' };
  if (z.st === 'final' || z.r <= 0) return { text: `Kein Schutz mehr · −${z.dps} LP/s` };
  if (!outside && z.tr === 0) return { text: 'Letzter Ring · bleib in der Mitte' };
  const dx = (outside ? z.cx : z.tx) - pos.x;
  const dz = (outside ? z.cz : z.tz) - pos.z;
  const distance = Math.ceil(Math.hypot(dx, dz) - (outside ? z.r : z.tr));
  if (distance <= 0) return { text: outside ? 'Am Zonenrand · weiter hinein' : 'In der nächsten Zone' };
  const label = outside ? `Zur Zone · −${z.dps} LP/s` : 'Nächste Zone';
  return { text: `${distance} m · ${label}`, angle: Math.atan2(dx, -dz) + yaw };
}

export class Hud {
  constructor() {
    this.root = $('hud');
    this.cache = {};
    this.scoreboardVisible = false;
    this.centerTimer = null;
    this.toastTimer = null;
  }

  show() { this.root.classList.remove('hidden'); }
  hide() { this.root.classList.add('hidden'); }

  set(id, html) {
    if (this.cache[id] === html) return;
    this.cache[id] = html;
    $(id).innerHTML = html;
  }

  reset() {
    this.cache = {};
    $('killfeed').innerHTML = '';
    $('center-msg').textContent = '';
    $('sub-msg').textContent = '';
    $('scoreboard').classList.add('hidden');
    this.scoreboardVisible = false;
    $('zone-vignette').classList.remove('on');
    $('team-panel').innerHTML = '';
    $('team-panel').classList.add('hidden');
    $('revive-panel').classList.add('hidden');
    this.root.classList.remove('downed');
  }

  // Team-Übersicht unten links (über der eigenen Anzeige): rows = [{ id, name, hp, armor, maxHp,
  // state: 'ok'|'down'|'revive'|'out', color, me }]. Die eigene Zeile steht nicht in der Liste, sondern ist die
  // große Anzeige darunter.
  setTeam(rows) {
    const key = rows ? JSON.stringify(rows) : '';
    if (this.cache.team === key) return;
    this.cache.team = key;
    const mates = rows ? rows.filter((r) => !r.me) : [];
    $('team-panel').classList.toggle('hidden', !mates.length);
    const label = { ok: '', down: 'am Boden', revive: 'wird belebt', out: 'raus' };
    $('team-panel').innerHTML = mates.map((r) => {
      const max = r.state === 'down' || r.state === 'revive' ? DOWN_HP : r.maxHp || MAX_HP;
      const hp = r.state === 'out' ? 0 : Math.max(0, Math.min(1, r.hp / max)) * 100;
      const ar = r.state === 'ok' ? Math.max(0, Math.min(1, r.armor / MAX_ARMOR)) * 100 : 0;
      return `<li class="${r.state}" style="--mc:${r.color}"><i aria-hidden="true"></i><b>${escapeHtml(r.name)}</b>`
        + `<span class="st">${label[r.state]}</span><span class="tb ta"><span style="width:${ar}%"></span></span>`
        + `<span class="tb th"><span style="width:${hp}%"></span></span></li>`;
    }).join('');
  }

  // Eigener Name und Teamfarbe (null = Solo) über Schild und Lebenspunkten
  setMe(name, color) {
    const key = `${name}|${color}`;
    if (this.cache.me === key) return;
    this.cache.me = key;
    $('me-name').textContent = name;
    $('me-dot').style.background = color || '';
    $('me-dot').hidden = !color;
  }

  // Niedergeschlagen bzw. Wiederbeleben: { text, progress (0–1) } oder null; downed färbt das HUD
  setRevive(info, downed) {
    if (this.cache.downed !== downed) {
      this.cache.downed = downed;
      this.root.classList.toggle('downed', downed);
    }
    const key = info ? `${info.text}|${Math.round((info.progress ?? -1) * 100)}|${info.danger ? 1 : 0}` : '';
    if (this.cache.revive === key) return;
    this.cache.revive = key;
    $('revive-panel').classList.toggle('hidden', !info);
    if (!info) return;
    $('revive-panel').classList.toggle('danger', !!info.danger);
    $('revive-text').textContent = info.text;
    $('revive-fill').style.width = `${Math.round((info.progress ?? 0) * 100)}%`;
    $('revive-fill').parentElement.classList.toggle('hidden', info.progress === undefined);
  }

  setHealth(hp, armor, maxHp = MAX_HP, downed = false) {
    const key = `${hp}|${armor}|${maxHp}|${downed}`;
    if (this.cache.health === key) return;
    this.cache.health = key;
    $('hp-fill').style.width = `${Math.min(1, Math.max(0, hp) / maxHp) * 100}%`;
    $('armor-fill').style.width = `${(Math.max(0, armor) / MAX_ARMOR) * 100}%`;
    $('hp-text').textContent = downed ? `Am Boden · ${hp} LP` : `${hp} LP`;
    $('hp-fill').parentElement.classList.toggle('downed', downed);
    $('armor-text').textContent = armor > 0 ? `Schild ${armor}` : 'kein Schild';
    $('armor-text').classList.toggle('none', armor <= 0);
    $('hp-fill').parentElement.classList.toggle('low', hp <= 30);
  }

  // Waffen unten rechts: die aktive Waffe als große Karte (Symbol, Name, Stufe, Munition), die übrigen Plätze
  // klein darüber, Granaten links daneben.
  // gren = [Sprenggranaten, Rauchgranaten], keys = Tastennamen dazu
  // predicted = [Schuss im Magazin, alle Schuss] der aktiven Waffe (Vorhersage); Anzeige „Magazin / Reserve“
  setSlots(slots, active, predicted, gren = null, keys = ['G', 'H']) {
    const info = (s, i) => {
      if (!s) return null;
      const id = WEAPON_IDS[s[0]];
      const W = weaponStats(id, s[2]);
      const [mag, all] = i === active ? predicted : [s[3] ?? s[1], s[1]];
      return { id, W, mag, reserve: Math.max(0, all - mag), melee: W.type === 'melee' };
    };
    const minis = slots.map((s, i) => {
      if (i === active) return '';
      const w = info(s, i);
      if (!w) return `<div class="wpn-mini empty"><span class="key">${i + 1}</span><span class="name">leer</span></div>`;
      const ammo = w.melee ? '∞' : w.mag;
      return `<div class="wpn-mini" style="--rc:${RARITY_COLORS[w.W.rarity]}"><span class="key">${i + 1}</span>`
        + `<span class="icon wi-${w.id}" aria-hidden="true"></span><span class="name">${w.W.name}</span><span class="ammo">${ammo}</span></div>`;
    }).join('');
    const w = info(slots[active], active);
    let main;
    if (!w) {
      main = `<div class="wpn-card empty"><span class="key">${active + 1}</span><b class="name">Keine Waffe</b></div>`;
    } else {
      const low = !w.melee && w.mag <= Math.ceil((w.W.mag || 0) * 0.25);
      const ammo = w.melee
        ? '<span class="ammo"><big>∞</big></span>'
        : `<span class="ammo${low ? ' low' : ''}"><big>${w.mag}</big><small>/ ${w.reserve}</small></span>`;
      const tier = w.melee ? '' : `<span class="tier">${RARITY_NAMES[w.W.rarity]}</span>`;
      main = `<div class="wpn-card r${w.W.rarity}" style="--rc:${RARITY_COLORS[w.W.rarity]}"><span class="key">${active + 1}</span>`
        + `${tier}<span class="icon wi-${w.id}" aria-hidden="true"></span><b class="name">${w.W.name}</b>${ammo}</div>`;
    }
    let grenades = '';
    if (gren) {
      const chip = (n, key, cls, name) => `<div class="gren ${cls}${n ? '' : ' empty'}" title="${name}granate"><span class="gicon"></span><span class="n">${n}</span><span class="key">${escapeHtml(key)}</span></div>`;
      grenades = `<div class="grenades">${chip(gren[0], keys[0], 'frag', 'Spreng')}${chip(gren[1], keys[1], 'smoke', 'Rauch')}</div>`;
    }
    this.set('slots', `<div class="wpn-minis">${minis}</div><div class="wpn-row">${grenades}${main}</div>`);
  }

  // Nachladen: Fortschritt 0–1 unter dem Fadenkreuz, null = aus
  setReload(progress) {
    const key = progress === null ? '' : String(Math.round(progress * 50));
    if (this.cache.reload === key) return;
    this.cache.reload = key;
    const el = $('reload-bar');
    if (!el) return;
    el.classList.toggle('hidden', progress === null);
    if (progress !== null) $('reload-fill').style.width = `${Math.round(progress * 100)}%`;
  }

  // Warnung vor einer Sprenggranate in der Nähe: angle = Richtung relativ zur Blickrichtung (null = aus)
  setGrenadeWarning(angle) {
    const el = $('grenade-warn');
    if (!el) return;
    const on = angle !== null;
    if (on !== this.cache.grenWarn) {
      this.cache.grenWarn = on;
      el.classList.toggle('on', on);
    }
    if (on) el.style.setProperty('--a', `${angle.toFixed(2)}rad`);
  }

  // Grauer Schleier, wenn die Kamera im Rauch steckt (depth 0 = draußen, 1 = Mitte der Wolke)
  setSmokeVeil(depth) {
    const v = Math.round(Math.min(0.96, depth * 1.9) * 50) / 50;
    if (v === this.cache.veil) return;
    this.cache.veil = v;
    const el = $('smoke-veil');
    if (el) el.style.opacity = String(v);
  }

  setZone(z) {
    if (!z) return;
    let text;
    if (z.st === 'wait') text = `Zone ${z.ph}/${z.n} · schrumpft in ${fmtTime(z.t)}`;
    else if (z.st === 'shrink') text = `⚠ Zone ${z.ph}/${z.n} schrumpft! ${fmtTime(z.t)}`;
    else if (z.st === 'move') text = `⚠ Endzone wandert! ${fmtTime(z.t)}`;
    else text = '⚠ Zone geschlossen';
    this.set('zone-info', text);
  }

  setNavigation(zone, pos, yaw, outside) {
    const { text, angle } = zoneGuide(zone, pos, yaw, outside);
    const danger = !!pos && outside;
    $('zone-vignette').classList.toggle('on', danger);
    $('match-info').classList.toggle('danger', danger);
    $('match-info').classList.toggle('hidden', !text);
    const arrow = $('zone-arrow');
    arrow.classList.toggle('hidden', angle === undefined);
    if (angle !== undefined) arrow.style.transform = `rotate(${angle}rad)`;
    this.set('zone-distance', text);
  }

  // Oben rechts als kleine Zählerfelder; teams: lebende Teams (nur Duo/Squad, sonst null)
  setAlive(alive, total, kills, teams = null) {
    const stat = (cls, label, value) => `<span class="stat ${cls}" title="${label}"><small>${label}</small><b>${value}</b></span>`;
    this.set('alive-info', (teams === null ? '' : stat('teams', 'Teams', teams))
      + stat('alive', 'Übrig', `${alive}<i>/${total}</i>`) + stat('kills', 'K. o.', kills));
  }

  // Leistungsanzeige oben (FPS, Ping, Schwankung); null = aus
  setPerf(text) {
    const el = $('fps');
    if (!el) return;
    el.hidden = text == null;
    if (text != null) el.textContent = text;
  }

  setSpeedLines(on) {
    if (this.cache.speed === on) return;
    this.cache.speed = on;
    $('speedlines').classList.toggle('on', on);
  }

  setAiNotice(text) {
    const el = $('ai-notice');
    el.classList.toggle('hidden', !text);
    if (text) el.textContent = text;
  }

  setGliding(active) {
    this.root.classList.toggle('gliding', active);
  }

  // In der Luft über Schirmhöhe: Hinweis, dass die Sprungtaste den Fallschirm öffnet
  setChuteReady(active) {
    this.root.classList.toggle('chute-ready', active);
  }

  // Fahrzeuganzeige am Steuer: null blendet sie aus, sonst { name, hp (0…1), kmh, hint }
  setVehicle(info) {
    const key = info ? `${info.name}|${Math.round(info.hp * 100)}|${info.kmh}|${info.hint}` : '';
    if (this.cache.vehicle === key) return;
    this.cache.vehicle = key;
    this.root.classList.toggle('driving', !!info);
    $('vehicle-panel').classList.toggle('hidden', !info);
    if (!info) return;
    $('vehicle-name').textContent = info.name;
    $('vehicle-fill').style.width = `${Math.max(0, Math.min(100, info.hp * 100))}%`;
    $('vehicle-fill').parentElement.classList.toggle('low', info.hp < 0.3);
    $('vehicle-speed').textContent = `${info.kmh} km/h`;
    $('vehicle-hint').innerHTML = info.hint;
  }

  setGlideTip(html) {
    if (this.cache.glideTip === html) return;
    this.cache.glideTip = html;
    $('glide-tip').innerHTML = html;
  }

  setPromptColor(color) {
    if (this.cache.promptColor === color) return;
    this.cache.promptColor = color;
    $('prompt').style.setProperty('--rc', color);
  }

  setPrompt(text) {
    const el = $('prompt');
    el.classList.toggle('hidden', !text);
    if (text && this.cache.prompt !== text) {
      el.textContent = text;
      this.cache.prompt = text;
    }
  }

  setSpectate(text) {
    $('spectate-bar').classList.toggle('hidden', !text);
    if (text) $('spectate-text').textContent = text;
  }

  // mates: IDs des eigenen Teams (werden grün hervorgehoben)
  addFeed(feed, myId, mates = null) {
    const cls = (id) => (id === myId ? 'me' : mates?.has(id) ? 'mate' : '');
    const killer = feed.killer ? `<b class="${cls(feed.killerId)}">${escapeHtml(feed.killer)}</b>` : '';
    const weapon = WEAPONS[feed.cause] ? WEAPONS[feed.cause].name : CAUSE_TEXT[feed.cause] || feed.cause;
    const victim = `<b class="${cls(feed.victimId)}">${escapeHtml(feed.victim)}</b>`;
    let html = feed.killer ? `${killer} <i>[${escapeHtml(weapon)}]</i> ${victim}` : `${victim} <i>ausgeschieden durch ${escapeHtml(weapon)}</i>`;
    // Niedergeschlagen (Duo/Squad): noch nicht ausgeschieden
    if (feed.down) html = feed.killer ? `${killer} <i>[${escapeHtml(weapon)}]</i> ${victim} <i class="down">am Boden</i>` : `${victim} <i class="down">am Boden (${escapeHtml(weapon)})</i>`;
    const li = document.createElement('li');
    if (feed.down) li.className = 'down';
    li.innerHTML = html;
    const list = $('killfeed');
    list.prepend(li);
    while (list.children.length > 5) list.lastChild.remove();
    setTimeout(() => li.remove(), 8000);
  }

  center(text, sub = '', ms = 2500) {
    $('center-msg').textContent = text;
    $('sub-msg').textContent = sub;
    clearTimeout(this.centerTimer);
    if (ms > 0) {
      this.centerTimer = setTimeout(() => {
        $('center-msg').textContent = '';
        $('sub-msg').textContent = '';
      }, ms);
    }
  }

  hitmarker(head) {
    const el = $('hitmarker');
    el.classList.remove('show', 'head');
    void el.offsetWidth;
    el.classList.add('show');
    if (head) el.classList.add('head');
  }

  damageFlash(strength = 1) {
    const el = $('damage-vignette');
    el.style.transition = 'none';
    el.style.opacity = String(strength);
    void el.offsetWidth;
    el.style.transition = 'opacity 0.5s';
    el.style.opacity = '0';
  }

  damageNumber(x, y, dmg, head) {
    const el = document.createElement('div');
    el.className = `dmg${head ? ' head' : ''}`;
    el.textContent = head ? `${dmg}!` : String(dmg);
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    $('dmg-numbers').append(el);
    setTimeout(() => el.remove(), 800);
  }

  toggleScoreboard(show) {
    this.scoreboardVisible = show;
    $('scoreboard').classList.toggle('hidden', !show);
    document.getElementById('t-board')?.classList.toggle('active', show);
  }

  // Im Duo/Squad (rows mit team) nach Teams sortiert, das eigene Team zuerst
  renderScoreboard(rows, myId, myTeam = null) {
    const teamMode = myTeam !== null;
    if (teamMode) {
      const teamAlive = new Map();
      for (const r of rows) if (r.alive) teamAlive.set(r.team, true);
      rows.sort((a, b) => (b.team === myTeam) - (a.team === myTeam) || (teamAlive.has(b.team) - teamAlive.has(a.team)) || a.team - b.team || (b.alive - a.alive) || b.kills - a.kills);
    } else rows.sort((a, b) => (b.alive - a.alive) || b.kills - a.kills);
    // Ab 15 Teilnehmenden zwei Spalten nebeneinander, ab 33 bis zu vier schmale Spalten (je höchstens 25 Zeilen),
    // damit auch 100 Teilnehmende ohne Scrollen passen. Schmale Spalten lassen „Status“ weg (Ausgeschiedene sind durchgestrichen).
    const count = rows.length > 32 ? Math.min(4, Math.ceil(rows.length / 25)) : rows.length > 14 ? 2 : 1;
    const per = Math.ceil(rows.length / count);
    const columns = Array.from({ length: count }, (_, i) => rows.slice(i * per, (i + 1) * per));
    const compact = count > 2;
    const table = (list) => `<table><thead><tr><th>Name</th>${compact ? '' : '<th>Status</th>'}<th>Elim.</th></tr></thead><tbody>${list
      .map((r) => `<tr class="${r.alive ? '' : 'dead'} ${r.id === myId ? 'me' : ''} ${teamMode && r.team === myTeam ? 'mine' : ''}"><td>${teamMode ? `<span class="team-tag">T${r.team}</span> ` : ''}${escapeHtml(r.name)}${r.bot ? ` <span class="muted">${compact ? 'KI' : '(KI)'}</span>` : ''}</td>${compact ? '' : `<td>${r.alive ? (r.down ? 'am Boden' : 'im Spiel') : 'raus'}</td>`}<td>${r.kills}</td></tr>`)
      .join('')}</tbody></table>`;
    const alive = rows.filter((r) => r.alive).length;
    const html = `<h2>Teilnehmer <span class="muted">${alive} von ${rows.length} im Spiel</span></h2><div class="score-cols">${columns.map(table).join('')}</div>`;
    $('scoreboard').classList.toggle('wide', columns.length > 1);
    $('scoreboard').classList.toggle('compact', compact);
    this.set('scoreboard', html);
  }

  toast(text, ms = 2200) {
    const el = $('toast');
    if (el.textContent === text && el.classList.contains('show')) return;
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el.classList.remove('show'), ms);
  }
}

export class Menu {
  constructor({ onPlay, onCharacterChange, onInspect, onSensitivity, getGraphics, onGraphics }) {
    this.onPlay = onPlay;
    this.onCharacterChange = onCharacterChange;
    this.selected = localStorage.getItem('kumo.char') || CHARACTERS[0].id;
    if (!CHARACTERS.some((c) => c.id === this.selected)) this.selected = CHARACTERS[0].id;
    // Name des angemeldeten Kontos (für „Deine Statistik“), null = Gast
    this.accountName = null;
    $('code-input').value = localStorage.getItem('kumo.code') || '';
    // Kartenwahl: Bergtal, Kirschhof (schnell), Tokio (groß)
    this.map = getMap(localStorage.getItem('kumo.map')).id;
    for (const m of Object.values(MAPS)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'map-card';
      b.dataset.id = m.id;
      b.setAttribute('role', 'radio');
      b.innerHTML = `<img src="${import.meta.env.BASE_URL}menu/karte-${m.id}.webp" alt="" loading="lazy"><b>${m.name}</b><small>${m.tagline.split(' · ')[0]}</small>`;
      b.addEventListener('click', () => this.selectMap(m.id));
      $('map-list').append(b);
    }
    // Modus: Solo, Duo (2er-Teams) oder Squad (4er-Teams); freie Teamplätze bekommen KI-Teammitglieder
    this.team = sanitizeTeamSize(Number(localStorage.getItem('kumo.team')) || 1);
    const sub = { 1: 'Jeder für sich', 2: '2er-Teams', 4: '4er-Teams' };
    const photo = { 1: 'solo', 2: 'duo', 4: 'squad' };
    for (const size of TEAM_SIZES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'map-card team-card';
      b.dataset.team = String(size);
      b.setAttribute('role', 'radio');
      b.innerHTML = `<img src="${import.meta.env.BASE_URL}menu/modus-${photo[size]}.webp" alt="" loading="lazy"><b>${teamModeName(size)}</b><small>${sub[size]}</small>`;
      b.addEventListener('click', () => this.selectTeam(size));
      $('team-list').append(b);
    }
    // Perspektive: eigener Spielmodus, in der Partie nicht umschaltbar (alle Teilnehmer spielen gleich)
    this.view = localStorage.getItem('kumo.view') === 'first' ? 'first' : 'third';
    const views = [['third', '3. Person', 'Schulterkamera'], ['first', '1. Person', 'Nur Ich-Sicht']];
    for (const [id, name, sub] of views) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'map-card view-card';
      b.dataset.view = id;
      b.setAttribute('role', 'radio');
      b.innerHTML = `<img src="${import.meta.env.BASE_URL}menu/sicht-${id === 'first' ? 1 : 3}-person.webp" alt="" loading="lazy"><b>${name}</b><small>${sub}</small>`;
      b.addEventListener('click', () => this.selectView(id));
      $('view-list').append(b);
    }
    this.selectMap(this.map);
    this.selectTeam(this.team);
    this.selectView(this.view);
    const list = $('char-list');
    for (const c of CHARACTERS) {
      const b = document.createElement('button');
      b.className = 'char-card';
      b.type = 'button';
      b.dataset.id = c.id;
      b.style.setProperty('--tint',c.colors.accent);
      b.innerHTML = `<img src="${import.meta.env.BASE_URL}portraits/${c.id}.webp" alt="" draggable="false"><b>${c.name}</b>`;
      b.addEventListener('click', () => this.select(c.id));
      list.append(b);
    }
    this.select(this.selected);
    for(const button of document.querySelectorAll('[data-dialog]')){
      button.addEventListener('click',()=>{
        if (button.dataset.dialog==='scores') this.loadLeaderboard();
        $(button.dataset.dialog).showModal();
      });
    }
    const surface=$('turntable');
    let x=0, view=0;
    surface.addEventListener('pointerdown', e=>{
      if(!e.isPrimary || e.button !== 0) return;
      surface.setPointerCapture(e.pointerId);
      x=e.clientX;
    });
    surface.addEventListener('pointermove', e=>{
      if(!surface.hasPointerCapture(e.pointerId) || !e.isPrimary) return;
      onInspect((e.clientX-x)*5/surface.clientWidth,view);
      x=e.clientX;
    });
    surface.addEventListener('keydown', e=>{
      if (e.key==='ArrowRight' || e.key==='ArrowLeft'){
        e.preventDefault();
        onInspect(e.key==='ArrowRight'?0.32:-0.32,view);
      }
    });
    $('rotate').addEventListener('click',()=>onInspect(Math.PI/2,view));
    $('zoom').addEventListener('click',()=>{
      view=(view+1)%3;
      $('zoom').querySelector('span').textContent=['Porträt','Ganzkörper','Standard'][view];
      onInspect(0,view);
    });

    const sens = $('sens-input');
    sens.value = localStorage.getItem('kumo.sens') || '1';
    $('sens-out').textContent = Number(sens.value).toFixed(1);
    sens.addEventListener('input', () => {
      $('sens-out').textContent = Number(sens.value).toFixed(1);
      onSensitivity(Number(sens.value));
    });

    mountSettingsTabs($('settings'));
    mountGraphicsPanel({ root: $('gfx-options'), presets: document.querySelector('#settings .gfx-presets'), reset: $('gfx-reset'), get: getGraphics, onChange: onGraphics });

    $('btn-single').addEventListener('click', () => this.play('single'));
    $('btn-multi').addEventListener('click', () => this.play('multi'));
    $('code-input').addEventListener('input', (e) => {
      e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    });
  }

  selectMap(id) {
    const m = getMap(id);
    this.map = m.id;
    localStorage.setItem('kumo.map', m.id);
    for (const el of document.querySelectorAll('#map-list .map-card')) el.setAttribute('aria-checked', el.dataset.id === m.id);
    $('map-name').textContent = m.name;
    $('map-tagline').textContent = m.tagline;
    $('map-stage').style.setProperty('--map-img', `url('${import.meta.env.BASE_URL}${m.preview}')`);
    $('map-stage').dataset.map = m.id;
    this.updateHints();
  }

  selectTeam(size) {
    this.team = sanitizeTeamSize(size);
    localStorage.setItem('kumo.team', String(this.team));
    for (const el of document.querySelectorAll('#team-list .team-card')) el.setAttribute('aria-checked', el.dataset.team === String(this.team));
    this.updateHints();
  }

  selectView(id) {
    this.view = id === 'first' ? 'first' : 'third';
    localStorage.setItem('kumo.view', this.view);
    for (const el of document.querySelectorAll('#view-list .view-card')) el.setAttribute('aria-checked', el.dataset.view === this.view);
    this.updateHints();
  }

  // Untertitel der Startknöpfe passend zu Karte und Modus
  updateHints() {
    if (!this.team) return;
    const m = getMap(this.map);
    const n = teamPlayerCount(m.maxPlayers, this.team);
    $('multi-hint').textContent = this.team === 1 ? `Online mit bis zu ${n} Spielern` : `${n / this.team} Teams à ${this.team} · KI füllt auf`;
    $('single-hint').textContent = this.team === 1 ? 'Gegen KI' : `Mit KI-Team gegen ${n / this.team - 1} Teams`;

  }

  select(id) {
    this.selected = id;
    localStorage.setItem('kumo.char', id);
    for (const el of document.querySelectorAll('.char-card')) el.setAttribute('aria-pressed',el.dataset.id === id);
    const c = getCharacter(id);
    $('char-number').textContent = `${String(CHARACTERS.indexOf(c)+1).padStart(2,'0')} / ${String(CHARACTERS.length).padStart(2,'0')}`;
    // Vor- und Nachteile der Figur (Werte aus shared/characters.js, gelten auch auf dem Server)
    const traits = characterTraits(id).map((t) => `<li class="${t.good ? 'pro' : 'con'}"><i aria-hidden="true">${t.good ? '+' : '−'}</i>${t.text}</li>`).join('');
    $('char-desc').innerHTML = `<h2>${c.name}</h2><span>${c.title}</span><ul class="char-traits" aria-label="Eigenschaften">${traits}</ul>`;
    this.onCharacterChange?.(id);
  }

  values() {
    const code = $('code-input').value.trim();
    localStorage.setItem('kumo.code', code);
    return { code, character: this.selected, map: this.map, team: this.team, view: this.view };
  }

  play(mode) {
    const v = this.values();
    if (mode === 'multi' && v.code && (v.code.length < 4 || v.code.length > 8)) {
      this.error('Der Raumcode muss 4–8 Zeichen lang sein (A–Z, 0–9) – oder leer für öffentliches Matchmaking.');
      return;
    }
    this.error('');
    this.onPlay(mode, v);
  }

  setBusy(busy) {
    $('btn-single').disabled = busy;
    $('btn-multi').disabled = busy;
  }

  error(text) {
    $('menu-error').textContent = text;
  }

  setConnection(state, text) {
    const el = $('conn-status');
    el.textContent = text;
    el.className = `conn ${state}`;
  }

  async loadLeaderboard() {
    try {
      const res = await fetch('/api/leaderboard', { cache: 'no-store' });
      const data = await res.json();
      const list = $('leaderboard');
      $('my-stats').textContent = '';
      if (!data.db) {
        list.innerHTML = '<li class="muted">Datenbank nicht verfügbar – Statistiken werden nicht gespeichert.</li>';
      } else if (!data.leaderboard.length) {
        list.innerHTML = '<li class="muted">Noch keine Partien gespielt.</li>';
      } else {
        list.innerHTML = data.leaderboard
          .map((r) => `<li><b>${escapeHtml(r.name)}</b> <span>· ${r.wins} Siege · ${r.kills} Elim. · ${r.matches} Partien</span></li>`)
          .join('');
      }
      const name = this.accountName;
      if (name) {
        const s = await (await fetch(`/api/stats/${encodeURIComponent(name)}`, { cache: 'no-store' })).json();
        $('my-stats').innerHTML = s.stats
          ? `<p>Deine Statistik (${escapeHtml(s.stats.name)}): ${s.stats.wins} Siege, ${s.stats.kills} Eliminierungen, beste Platzierung #${s.stats.bestPlace ?? '–'}</p>`
          : '';
      }
    } catch {
      $('leaderboard').innerHTML = '<li class="muted">Rangliste konnte nicht geladen werden.</li>';
    }
  }
}

export class LobbyView {
  constructor({ onStartNow, onLeave }) {
    $('btn-start-now').addEventListener('click', onStartNow);
    $('btn-lobby-leave').addEventListener('click', onLeave);
  }

  render(info, myId) {
    const single = info.mode === 'single';
    const where = single ? 'Einzelspieler-Partie' : info.code ? `Privater Raum ${info.code}` : 'Öffentliche Mehrspieler-Lobby';
    const team = sanitizeTeamSize(info.team);
    $('lobby-title').textContent = `${where} · ${getMap(info.map).name} · ${teamModeName(team)}${info.view === 'first' ? ' · 1. Person' : ''}`;
    let status;
    if (info.state === 'countdown') status = `Partie startet in ${info.countdown} …`;
    else if (single) status = 'Partie wird vorbereitet …';
    else status = `${info.humans} ${info.humans === 1 ? 'Mensch' : 'Menschen'} + ${info.bots} KI = ${info.max} Teilnehmer${team > 1 ? ` in ${info.max / team} Teams` : ''} · Start in ${info.lobbyTimer}s`;
    $('lobby-status').textContent = status;
    const players = info.players.map((p) => `<li>${team > 1 && p.team ? `<span class="team-tag">Team ${p.team}</span> ` : ''}${escapeHtml(p.name)}${p.id === myId ? ' (du)' : ''}${p.id === info.hostId ? ' ★' : ''}</li>`);
    // Viele KI-Plätze (bis zu 99) als eine Kachel zusammenfassen statt die Lobby zu fluten
    if (info.bots > 6) players.push(`<li class="bot">+ ${info.bots} KI-Gegner</li>`);
    else for (let i = 0; i < info.bots; i++) players.push('<li class="bot">KI-Gegner</li>');
    $('lobby-players').innerHTML = players.join('');
    const teamNote = team > 1 ? ` Teams à ${team}: Menschen spielen in Beitrittsreihenfolge zusammen, freie Teamplätze übernimmt die KI.` : '';
    $('lobby-notice').textContent = (info.humans <= 1
      ? (single
        ? `Einzelspieler: Alle ${info.bots} Gegner sind KI-gesteuert.`
        : `Noch keine anderen menschlichen Spieler verbunden. Alle ${info.bots} freien Plätze werden beim Start mit KI-Gegnern gefüllt.`)
      : `${info.humans} menschliche Spieler verbunden. Alle ${info.bots} freien Plätze werden mit KI-Gegnern gefüllt.`) + teamNote;
    $('lobby-share').textContent = single ? '' : `Andere Geräte: ${window.location.origin} öffnen, „Mehrspieler“ wählen${info.code ? ` und Raumcode ${info.code} eingeben` : ' (ohne Raumcode)'}.`;
    $('btn-start-now').classList.toggle('hidden', single || info.hostId !== myId || info.state !== 'lobby');
  }
}

export function showScreen(id) {
  for (const s of ['auth', 'menu', 'lobby', 'results']) $(s).classList.toggle('hidden', s !== id);
}

// Hat das eigene Team gewonnen? (Solo: man selbst)
export function wonMatch(data, myId) {
  return !!data.winner && (data.winner.id === myId || (data.winnerTeam || []).includes(myId));
}

export function renderResults(data, myId, myPlace) {
  const won = wonMatch(data, myId);
  const teamMode = (data.team || 1) > 1;
  const mine = data.standings.find((s) => s.id === myId);
  if (teamMode) {
    $('results-title').textContent = won ? '🌸 Sieg! Euer Team ist als letztes übrig!' : data.winner ? `Team von ${data.winner.name}${data.winner.bot ? ' (KI)' : ''} hat gewonnen` : 'Partie beendet';
    $('results-sub').textContent = `Platz deines Teams: #${myPlace || '–'} von ${data.teams} Teams · Dauer ${fmtTime(data.duration)}`;
  } else {
    $('results-title').textContent = won ? '🌸 Sieg! Du bist die letzte Person im Spiel!' : data.winner ? `${data.winner.name}${data.winner.bot ? ' (KI)' : ''} hat gewonnen` : 'Partie beendet';
    $('results-sub').textContent = `Deine Platzierung: #${myPlace || '–'} von ${data.standings.length} · Dauer ${fmtTime(data.duration)}`;
  }
  $('results-body').innerHTML = data.standings
    .map((s) => `<tr class="${s.id === myId ? 'me' : teamMode && mine && s.team === mine.team ? 'mine' : ''}"><td>#${s.place}</td><td>${teamMode ? `<span class="team-tag">T${s.team}</span> ` : ''}${escapeHtml(s.name)}${s.bot ? ' <span class="muted">(KI)</span>' : ''}</td><td>${s.kills}</td><td>${s.damage}</td></tr>`)
    .join('');
}

// Siegesbild im Vollbild: Foto vom letzten Moment, Stempel, Werte der Partie
export function renderVictory(data, myId, photo) {
  const mine = data.standings.find((s) => s.id === myId) || { kills: 0, damage: 0 };
  const ch = getCharacter(data.winner?.character);
  const img = $('victory-photo');
  img.parentElement.classList.toggle('empty', !photo);
  if (photo) img.src = photo;
  else img.removeAttribute('src');
  $('victory-caption').textContent = `${ch.name} · ${ch.title}`;
  // Duo/Squad: alle Namen des Siegerteams
  const team = (data.winnerTeam || []).map((id) => data.standings.find((s) => s.id === id)?.name).filter(Boolean);
  $('victory-name').textContent = team.length > 1 ? team.join(' · ') : data.winner ? data.winner.name : '';
  $('victory-name').classList.toggle('team', team.length > 1);
  const teamMode = (data.team || 1) > 1;
  $('victory-kicker').textContent = teamMode ? 'Letztes Team im Spiel' : 'Letzte Person im Spiel';
  const stats = [
    [teamMode ? 'Teamplatz' : 'Platz', `1 von ${teamMode ? data.teams : data.standings.length}`],
    ['Elimi\u00adnierungen', mine.kills],
    ['Schaden', mine.damage],
    ['Dauer', fmtTime(data.duration)],
  ];
  $('victory-stats').innerHTML = stats.map(([k, v]) => `<li><span>${k}</span><b>${escapeHtml(String(v))}</b></li>`).join('');
}

export function showVictory(show) {
  const el = $('victory');
  el.classList.toggle('hidden', !show);
  el.classList.toggle('play', show);
}

export { $ };
