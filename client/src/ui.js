// DOM-Oberfläche: Menüs, Lobby, HUD und Ergebnisanzeige.
import { CHARACTERS, getCharacter, characterTraits } from '../../shared/characters.js';
import { WEAPONS, WEAPON_IDS, RARITY_COLORS, RARITY_NAMES, weaponStats } from '../../shared/weapons.js';
import { MAX_HP, MAX_ARMOR } from '../../shared/constants.js';
import { MAPS, getMap } from '../../shared/maps.js';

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
  car: 'Auto', moto: 'Motorrad', crash: 'einen Unfall', explosion: 'eine Explosion',
};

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
  }

  setHealth(hp, armor, maxHp = MAX_HP) {
    const key = `${hp}|${armor}|${maxHp}`;
    if (this.cache.health === key) return;
    this.cache.health = key;
    $('hp-fill').style.width = `${Math.min(1, Math.max(0, hp) / maxHp) * 100}%`;
    $('armor-fill').style.width = `${(Math.max(0, armor) / MAX_ARMOR) * 100}%`;
    $('hp-text').textContent = `${hp} LP`;
    $('armor-text').textContent = armor > 0 ? `Schild ${armor}` : 'kein Schild';
    $('hp-fill').parentElement.classList.toggle('low', hp <= 30);
  }

  setSlots(slots, active, predictedAmmo) {
    const parts = slots.map((s, i) => {
      if (!s) return `<div class="slot empty"><span class="key">${i + 1}</span><span class="name">leer</span><span class="ammo">–</span></div>`;
      const W = weaponStats(WEAPON_IDS[s[0]], s[2]);
      const ammo = W.type === 'melee' ? '∞' : i === active ? predictedAmmo : s[1];
      const tier = W.type === 'melee' ? '' : `<span class="tier">${RARITY_NAMES[W.rarity]}</span>`;
      return `<div class="slot r${W.rarity} ${i === active ? 'active' : ''}" style="--rc:${RARITY_COLORS[W.rarity]};border-color:${RARITY_COLORS[W.rarity]}"><span class="key">${i + 1}</span> <span class="name">${W.name}</span>${tier}<span class="ammo">${ammo}</span></div>`;
    });
    this.set('slots', parts.join(''));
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

  setAlive(alive, total, kills) {
    this.set('alive-info', `${alive} von ${total} übrig · ${kills} K. o.`);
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

  addFeed(feed, myId) {
    const cls = (id) => (id === myId ? 'me' : '');
    const killer = feed.killer ? `<b class="${cls(feed.killerId)}">${escapeHtml(feed.killer)}</b>` : '';
    const weapon = WEAPONS[feed.cause] ? WEAPONS[feed.cause].name : CAUSE_TEXT[feed.cause] || feed.cause;
    const victim = `<b class="${cls(feed.victimId)}">${escapeHtml(feed.victim)}</b>`;
    const html = feed.killer ? `${killer} <i>[${escapeHtml(weapon)}]</i> ${victim}` : `${victim} <i>ausgeschieden durch ${escapeHtml(weapon)}</i>`;
    const li = document.createElement('li');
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

  renderScoreboard(rows, myId) {
    rows.sort((a, b) => (b.alive - a.alive) || b.kills - a.kills);
    // Ab 15 Teilnehmenden zwei Spalten nebeneinander, ab 33 bis zu vier schmale Spalten (je höchstens 25 Zeilen),
    // damit auch 100 Teilnehmende ohne Scrollen passen. Schmale Spalten lassen „Status“ weg (Ausgeschiedene sind durchgestrichen).
    const count = rows.length > 32 ? Math.min(4, Math.ceil(rows.length / 25)) : rows.length > 14 ? 2 : 1;
    const per = Math.ceil(rows.length / count);
    const columns = Array.from({ length: count }, (_, i) => rows.slice(i * per, (i + 1) * per));
    const compact = count > 2;
    const table = (list) => `<table><thead><tr><th>Name</th>${compact ? '' : '<th>Status</th>'}<th>Elim.</th></tr></thead><tbody>${list
      .map((r) => `<tr class="${r.alive ? '' : 'dead'} ${r.id === myId ? 'me' : ''}"><td>${escapeHtml(r.name)}${r.bot ? ` <span class="muted">${compact ? 'KI' : '(KI)'}</span>` : ''}</td>${compact ? '' : `<td>${r.alive ? 'im Spiel' : 'raus'}</td>`}<td>${r.kills}</td></tr>`)
      .join('')}</tbody></table>`;
    const alive = rows.filter((r) => r.alive).length;
    const html = `<h2>Teilnehmer <span class="muted">${alive} von ${rows.length} im Spiel</span><button class="score-close mob" aria-label="Übersicht schließen">×</button></h2><div class="score-cols">${columns.map(table).join('')}</div>`;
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
  constructor({ onPlay, onCharacterChange, onInspect, onSensitivity, onQuality, quality }) {
    this.onPlay = onPlay;
    this.onCharacterChange = onCharacterChange;
    this.selected = localStorage.getItem('kumo.char') || CHARACTERS[0].id;
    if (!CHARACTERS.some((c) => c.id === this.selected)) this.selected = CHARACTERS[0].id;
    $('name-input').value = localStorage.getItem('kumo.name') || '';
    $('code-input').value = localStorage.getItem('kumo.code') || '';
    // Kartenwahl: Bergtal, Kirschhof (schnell), Tokio (groß)
    this.map = getMap(localStorage.getItem('kumo.map')).id;
    for (const m of Object.values(MAPS)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'map-card';
      b.dataset.id = m.id;
      b.setAttribute('role', 'radio');
      b.innerHTML = `<b>${m.name}</b><small>${m.tagline.split(' · ')[0]}</small>`;
      b.addEventListener('click', () => this.selectMap(m.id));
      $('map-list').append(b);
    }
    this.selectMap(this.map);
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

    const qualityInput = $('quality-input');
    qualityInput.value = quality || 'high';
    qualityInput.addEventListener('change', () => onQuality?.(qualityInput.value));

    $('btn-single').addEventListener('click', () => this.play('single'));
    $('btn-multi').addEventListener('click', () => this.play('multi'));
    $('code-input').addEventListener('input', (e) => {
      e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    });
    $('name-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.play('single');
    });
  }

  selectMap(id) {
    const m = getMap(id);
    this.map = m.id;
    localStorage.setItem('kumo.map', m.id);
    for (const el of document.querySelectorAll('.map-card')) el.setAttribute('aria-checked', el.dataset.id === m.id);
    $('map-name').textContent = m.name;
    $('map-tagline').textContent = m.tagline;
    $('map-stage').style.setProperty('--map-img', `url('${import.meta.env.BASE_URL}${m.preview}')`);
    $('map-stage').dataset.map = m.id;
    $('multi-hint').textContent = `Online mit bis zu ${m.maxPlayers} Spielern`;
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
    const name = $('name-input').value.trim();
    const code = $('code-input').value.trim();
    localStorage.setItem('kumo.name', name);
    localStorage.setItem('kumo.code', code);
    return { name, code, character: this.selected, map: this.map };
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
      const name = $('name-input').value.trim();
      if (name.length >= 2) {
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
    $('lobby-title').textContent = `${where} · ${getMap(info.map).name}`;
    let status;
    if (info.state === 'countdown') status = `Partie startet in ${info.countdown} …`;
    else if (single) status = 'Partie wird vorbereitet …';
    else status = `${info.humans} ${info.humans === 1 ? 'Mensch' : 'Menschen'} + ${info.bots} KI = ${info.max} Teilnehmer · Start in ${info.lobbyTimer}s`;
    $('lobby-status').textContent = status;
    const players = info.players.map((p) => `<li>${escapeHtml(p.name)}${p.id === myId ? ' (du)' : ''}${p.id === info.hostId ? ' ★' : ''}</li>`);
    // Viele KI-Plätze (bis zu 99) als eine Kachel zusammenfassen statt die Lobby zu fluten
    if (info.bots > 6) players.push(`<li class="bot">+ ${info.bots} KI-Gegner</li>`);
    else for (let i = 0; i < info.bots; i++) players.push('<li class="bot">KI-Gegner</li>');
    $('lobby-players').innerHTML = players.join('');
    $('lobby-notice').textContent = info.humans <= 1
      ? (single
        ? `Einzelspieler: Alle ${info.bots} Gegner sind KI-gesteuert.`
        : `Noch keine anderen menschlichen Spieler verbunden. Alle ${info.bots} freien Plätze werden beim Start mit KI-Gegnern gefüllt.`)
      : `${info.humans} menschliche Spieler verbunden. Alle ${info.bots} freien Plätze werden mit KI-Gegnern gefüllt.`;
    $('lobby-share').textContent = single ? '' : `Andere Geräte: ${window.location.origin} öffnen, „Mehrspieler“ wählen${info.code ? ` und Raumcode ${info.code} eingeben` : ' (ohne Raumcode)'}.`;
    $('btn-start-now').classList.toggle('hidden', single || info.hostId !== myId || info.state !== 'lobby');
  }
}

export function showScreen(id) {
  for (const s of ['menu', 'lobby', 'results']) $(s).classList.toggle('hidden', s !== id);
}

export function renderResults(data, myId, myPlace) {
  const won = data.winner && data.winner.id === myId;
  $('results-title').textContent = won ? '🌸 Sieg! Du bist die letzte Person im Spiel!' : data.winner ? `${data.winner.name}${data.winner.bot ? ' (KI)' : ''} hat gewonnen` : 'Partie beendet';
  $('results-sub').textContent = `Deine Platzierung: #${myPlace || '–'} von ${data.standings.length} · Dauer ${fmtTime(data.duration)}`;
  $('results-body').innerHTML = data.standings
    .map((s) => `<tr class="${s.id === myId ? 'me' : ''}"><td>#${s.place}</td><td>${escapeHtml(s.name)}${s.bot ? ' <span class="muted">(KI)</span>' : ''}</td><td>${s.kills}</td><td>${s.damage}</td></tr>`)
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
  $('victory-name').textContent = data.winner ? data.winner.name : '';
  const stats = [
    ['Platz', `1 von ${data.standings.length}`],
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
