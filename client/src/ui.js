// DOM-Oberfläche: Menüs, Lobby, HUD und Ergebnisanzeige.
import { CHARACTERS, getCharacter, characterTraits } from '../../shared/characters.js';
import { abilityOf } from '../../shared/abilities.js';
import { WEAPONS, WEAPON_IDS, RARITY_COLORS, RARITY_NAMES, weaponStats } from '../../shared/weapons.js';
import { MAX_HP, MAX_ARMOR, TEAM_SIZES, DOWN_HP } from '../../shared/constants.js';
import { MAPS, getMap } from '../../shared/maps.js';
import { sanitizeTeamSize, teamModeName, teamPlayerCount } from '../../shared/teams.js';
import { mountSettingsTabs, mountGraphicsPanel } from './settingsUi.js';
import { tierBadge } from './profile.js';
import { HEAL_KINDS, HEALS, TIER_COLORS, vestShield, healMax } from '../../shared/gear.js';
import { ATTACHMENTS, attachList } from '../../shared/attachments.js';
import { EVENTS, EVENT_IDS, TDM, eventById } from '../../shared/events.js';
import { ZONE_SPEEDS, WEAPON_GROUPS, ROUND_OPTIONS, sanitizeRules, rulesSummary, isCustomRules } from '../../shared/custom.js';
import { withTag } from '../../shared/clans.js';

// Kleine Symbole für Weste und Helm (Stempel neben dem Namen)
const VEST_SVG = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1h2l1 1.5L7 1h2l2 2v8H1V3z"/></svg>';
const BAG_SVG = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M4 1.2h4v1.6h1.2A1.8 1.8 0 0 1 11 4.6V11H1V4.6a1.8 1.8 0 0 1 1.8-1.8H4zm1 .9v.7h2v-.7z"/></svg>';
const HELMET_SVG = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M1 8a5 5 0 0 1 10 0v1H1z"/><rect x="0" y="9" width="12" height="1.6"/></svg>';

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
  zone: 'the zone', fall: 'a fall', disconnect: 'disconnect', leave: 'leaving',
  car: 'Jeep', moto: 'Motorbike', crash: 'an accident', explosion: 'an explosion', bleed: 'bleeding out', fire: 'fire',
  frag: 'Frag grenade',
  train: 'the Shinkansen',
};

// Teamfarben (Duo/Squad): eigenes Team grün, Nummern 1–4 im Team mit eigenen Tönen
export const MATE_COLORS = ['#5ff2a0', '#5fd4ff', '#ffb35f', '#e98bff'];

// Winkel relativ zur Kamera. Bei akutem Schaden zählt der aktuelle Ring.
export function zoneGuide(z, pos, yaw, outside) {
  if (!pos || !z) return { text: '' };
  if (z.st === 'arena') {
    // Team Deathmatch: feste Arena, Hinweis nur draußen
    if (!outside) return { text: '' };
    const ax = z.cx - pos.x;
    const az = z.cz - pos.z;
    return { text: `${Math.max(1, Math.ceil(Math.hypot(ax, az) - z.r))} m · Back to the arena · −${z.dps} HP/s`, angle: Math.atan2(ax, -az) + yaw };
  }
  if (z.st === 'final' || z.r <= 0) return { text: `No safe area left · −${z.dps} HP/s` };
  if (!outside && z.tr === 0) return { text: 'Final ring · stay in the middle' };
  const dx = (outside ? z.cx : z.tx) - pos.x;
  const dz = (outside ? z.cz : z.tz) - pos.z;
  const distance = Math.ceil(Math.hypot(dx, dz) - (outside ? z.r : z.tr));
  if (distance <= 0) return { text: outside ? 'At the zone edge · keep going in' : 'Inside the next zone' };
  const label = outside ? `To the zone · −${z.dps} HP/s` : 'Next zone';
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
    $('heals').innerHTML = '';
    $('gear').innerHTML = '';
    $('heal-bar').classList.add('hidden');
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
    const label = { ok: '', down: 'down', revive: 'reviving', out: 'out' };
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
    $('hp-text').textContent = downed ? `Down · ${hp} HP` : `${hp} HP`;
    $('hp-fill').parentElement.classList.toggle('downed', downed);
    $('armor-text').textContent = armor > 0 ? `Shield ${armor}` : 'no shield';
    $('armor-text').classList.toggle('none', armor <= 0);
    $('hp-fill').parentElement.classList.toggle('low', hp <= 30);
  }

  // Weste und Helm neben dem Namen; die Schildplatten über der Westengrenze sind gesperrt (schraffiert)
  setGear(vest, helmet, bp = 0) {
    const key = `${vest}|${helmet}|${bp}`;
    if (this.cache.gear === key) return;
    this.cache.gear = key;
    const badge = (svg, t, name) => (t ? `<span class="gb" style="--tc:${TIER_COLORS[t]}" title="${name} level ${t}">${svg}${t}</span>` : '');
    $('gear').innerHTML = badge(VEST_SVG, vest, 'Vest') + badge(HELMET_SVG, helmet, 'Helmet') + badge(BAG_SVG, bp, 'Backpack');
    $('armor-cap').style.setProperty('--locked', `${(1 - vestShield(vest) / MAX_ARMOR) * 100}%`);
    $('armor-cap').style.display = vest >= 3 ? 'none' : '';
  }

  // Heil-Items: Anzahl und Taste je Art; active = Index des gerade benutzten Items (oder -1)
  // bp = Rucksackstufe: so viele passen hinein (Anzeige „Anzahl/Höchstzahl“)
  setHeals(heals, keys, active = -1, healKey = 'Q', bp = 0) {
    const key = `${heals.join(',')}|${keys.join(',')}|${active}|${healKey}|${bp}`;
    if (this.cache.heals === key) return;
    this.cache.heals = key;
    const chips = HEAL_KINDS.map((k, i) => {
      const max = healMax(i, bp);
      return `<div class="heal ${k}${heals[i] ? '' : ' empty'}${heals[i] >= max ? ' full' : ''}${active === i ? ' on' : ''}" title="${HEALS[k].name} (backpack holds ${max})">`
        + `<span class="hicon"></span><span class="n">${heals[i]}<small>/${max}</small></span><span class="key">${escapeHtml(keys[i])}</span></div>`;
    }).join('');
    const any = heals.some((n) => n > 0);
    $('heals').innerHTML = chips + (any ? `<span class="qhint"><kbd>${escapeHtml(healKey)}</kbd> heal</span>` : '');
  }

  // Heilen: { name, left (s), progress 0–1, shield } oder null
  setHealing(info) {
    const key = info ? `${info.name}|${Math.ceil(info.left * 10)}|${Math.round(info.progress * 60)}` : '';
    if (this.cache.healing === key) return;
    this.cache.healing = key;
    const el = $('heal-bar');
    el.classList.toggle('hidden', !info);
    if (!info) return;
    el.classList.toggle('shield', !!info.shield);
    $('heal-text').textContent = `${info.name} · ${info.left.toFixed(1)} s`;
    $('heal-fill').style.width = `${Math.round(info.progress * 100)}%`;
  }

  // Waffen unten rechts: alle Plätze untereinander (Taste, Waffenbild, Name, Munition), die aktive Waffe größer
  // und nach links herausgezogen, darunter die Granaten. Die Zeilen bleiben beim Wechsel dieselben Elemente, damit
  // der Wechsel als kurze Bewegung zu sehen ist (CSS-Übergänge).
  // gren = [Sprenggranaten, Rauchgranaten], keys = Tastennamen dazu
  // predicted = [Schuss im Magazin, alle Schuss] der aktiven Waffe (Vorhersage); Anzeige „Magazin / Reserve“
  setSlots(slots, active, predicted, gren = null, keys = ['G', 'H']) {
    const root = $('slots');
    if (root.dataset.n !== String(slots.length) || !this.cache.wpnRows) {
      root.dataset.n = String(slots.length);
      root.innerHTML = `<div class="wpn-list">${slots.map((_, i) => `<div class="wpn" data-i="${i}"></div>`).join('')}</div><div class="grenades"></div>`;
      this.cache.wpnRows = [];
      this.cache.gren = '';
    }
    const rows = root.firstChild.children;
    slots.forEach((s, i) => {
      const on = i === active;
      let html;
      let cls = 'wpn';
      let rc = '';
      if (!s) {
        cls += ' empty';
        html = `<span class="key">${i + 1}</span><span class="icon"></span><span class="info"><b class="name">empty</b></span><span class="ammo"></span>`;
      } else {
        const id = WEAPON_IDS[s[0]];
        const W = weaponStats(id, s[2], s[4]);
        const melee = W.type === 'melee';
        const [mag, all] = on ? predicted : [s[3] ?? s[1], s[1]];
        const low = !melee && on && mag <= Math.ceil((W.mag || 0) * 0.25);
        // Trainingsplatz: Munition geht nie aus (Server füllt immer auf), Vorrat als ∞
        const rest = Math.max(0, all - mag);
        const ammo = melee ? '<big>∞</big>' : `<big>${mag}</big><small>/ ${document.body.classList.contains('training') ? '∞' : rest}</small>`;
        // Aufsätze als kleine Stempel unten am Waffenbild
        const list = melee ? [] : attachList(W.att || 0);
        const att = list.length ? `<span class="atts">${list.map((a) => `<i class="att" style="--ac:${ATTACHMENTS[a].color}" title="${ATTACHMENTS[a].name}">${ATTACHMENTS[a].short}</i>`).join('')}</span>` : '';
        const tier = melee ? '' : `<span class="tier">${RARITY_NAMES[W.rarity]}</span>`;
        cls += ` r${W.rarity}${low ? ' low' : ''}`;
        rc = RARITY_COLORS[W.rarity];
        html = `<span class="key">${i + 1}</span><span class="icon wi-${id}" aria-hidden="true">${att}</span>`
          + `<span class="info">${tier}<b class="name">${W.name}</b></span><span class="ammo">${ammo}</span>`;
      }
      if (on) cls += ' active';
      const row = rows[i];
      const prev = this.cache.wpnRows[i] || {};
      if (prev.html !== html) row.innerHTML = html;
      if (prev.cls !== cls) row.className = cls;
      if (prev.rc !== rc) row.style.setProperty('--rc', rc || 'var(--ink-2)');
      this.cache.wpnRows[i] = { html, cls, rc };
    });
    const chip = (n, key, cls, name) => `<div class="gren ${cls}${n ? '' : ' empty'}" title="${name} grenade"><span class="gicon"></span><span class="n">${n}</span><span class="key">${escapeHtml(key)}</span></div>`;
    const g = gren ? `${chip(gren[0], keys[0], 'frag', 'Frag')}${chip(gren[1], keys[1], 'smoke', 'Smoke')}` : '';
    if (this.cache.gren !== g) {
      this.cache.gren = g;
      root.lastChild.innerHTML = g;
    }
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
    if (z.st === 'wait') text = `Zone ${z.ph}/${z.n} · shrinks in ${fmtTime(z.t)}`;
    else if (z.st === 'shrink') text = `⚠ Zone ${z.ph}/${z.n} shrinking! ${fmtTime(z.t)}`;
    else if (z.st === 'move') text = `⚠ Final zone moving! ${fmtTime(z.t)}`;
    else text = '⚠ Zone closed';
    if (z.st === 'arena') text = 'Arena · stay inside the circle';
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
  // rp: Ranked-Punkte der laufenden Partie (null = keine Ranked-Partie)
  setAlive(alive, total, kills, teams = null, rp = null) {
    const stat = (cls, label, value) => `<span class="stat ${cls}" title="${label}"><small>${label}</small><b>${value}</b></span>`;
    const rpText = rp === null ? '' : rp > 0 ? `+${rp}` : rp < 0 ? `−${-rp}` : '±0';
    this.set('alive-info', (teams === null ? '' : stat('teams', 'Teams', teams))
      + stat('alive', 'Alive', `${alive}<i>/${total}</i>`) + stat('kills', 'Kills', kills)
      + (rp === null ? '' : stat(`rp ${rp >= 0 ? 'plus' : 'minus'}`, 'RP', rpText)));
  }

  // Team Deathmatch oben rechts: Punkte beider Teams (eigenes zuerst), Restzeit, eigene Ausschaltungen und Tode
  setTdm(info, mySide, kills, deaths) {
    if (!info) return;
    const stat = (cls, label, value) => `<span class="stat ${cls}" title="${label}"><small>${label}</small><b>${value}</b></span>`;
    const mine = info.s[mySide] ?? 0;
    const theirs = info.s[1 - mySide] ?? 0;
    this.set('alive-info', `<span class="stat tdm-score" title="Team score, first to ${info.g}"><small>Score · to ${info.g}</small>`
      + `<b><em class="us">${mine}</em><i>:</i><em class="them">${theirs}</em></b></span>`
      + stat('time', 'Time', fmtTime(info.t)) + stat('kills', 'Kills', kills) + stat('deaths', 'Deaths', deaths));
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

  // Höhenmesser beim Absprung: null blendet aus, sonst { h, kmh, top, chute, open }
  setAltimeter(a) {
    const el = $('altimeter');
    const key = a ? `${Math.round(a.h)}|${Math.round(a.kmh)}|${a.open}` : '';
    if (this.cache.altimeter === key) return;
    this.cache.altimeter = key;
    el.classList.toggle('hidden', !a);
    if (!a) return;
    $('alt-value').textContent = `${Math.round(a.h)} m`;
    $('alt-speed').textContent = `↓ ${Math.round(a.kmh)} km/h`;
    const k = (v) => `${Math.max(0, Math.min(100, (v / a.top) * 100))}%`;
    $('alt-marker').style.bottom = k(a.h);
    $('alt-chute').style.bottom = k(a.chute);
    el.classList.toggle('open', a.open);
    el.classList.toggle('low', !a.open && a.h < a.chute * 2.5);
  }

  setGlideTip(html) {
    if (this.cache.glideTip === html) return;
    this.cache.glideTip = html;
    $('glide-tip').innerHTML = html;
  }

  // Fähigkeit der Figur unten links: { icon, name, key, cd (s), total (s), active } oder null (ausblenden)
  setAbility(a) {
    const el = $('ability');
    if (!el) return;
    const key = a ? `${a.name}|${a.key}|${Math.ceil(a.cd)}|${Math.round((a.cd / a.total) * 50)}|${a.active ? 1 : 0}` : '';
    if (this.cache.ability === key) return;
    const wasCooling = this.cache.abilityCooling;
    this.cache.ability = key;
    el.classList.toggle('hidden', !a);
    if (!a) return;
    el.querySelector('.ab-icon').textContent = a.icon;
    el.querySelector('.ab-name').textContent = a.name;
    el.querySelector('.ab-key').textContent = a.key;
    el.querySelector('.ab-cd').textContent = a.cd > 0 ? `${Math.ceil(a.cd)}s` : '';
    el.style.setProperty('--cd', a.total > 0 ? Math.max(0, Math.min(1, a.cd / a.total)).toFixed(3) : 0);
    const cooling = a.cd > 0;
    el.classList.toggle('cooling', cooling);
    el.classList.toggle('active', !!a.active);
    this.cache.abilityCooling = cooling;
    if (wasCooling && !cooling) {
      el.classList.remove('ready');
      void el.offsetWidth;
      el.classList.add('ready');
    }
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

  // Killcam: Leiste mit der Person, die ausgeschaltet hat (k = eliminated.killer), null = ausblenden
  killcam(k) {
    const el = $('killcam');
    el.classList.toggle('hidden', !k);
    document.body.classList.toggle('killcam', !!k);
    if (!k) return;
    const ch = getCharacter(k.character);
    $('kc-portrait').src = `${import.meta.env.BASE_URL}portraits/${ch.id}.webp`;
    $('kc-name').textContent = k.name;
    $('kc-level').textContent = k.bot ? 'AI' : k.lvl ? `Lv ${k.lvl}` : 'Guest';
    const weapon = WEAPONS[k.weapon] ? WEAPONS[k.weapon].name : CAUSE_TEXT[k.weapon] || k.weapon || '';
    $('kc-weapon').textContent = `${weapon} · ${k.dist} m`;
    $('kc-hp').style.width = `${Math.max(0, Math.min(100, (k.hp / (k.maxHp || MAX_HP)) * 100))}%`;
    $('kc-armor').style.width = `${Math.max(0, Math.min(100, (k.armor / MAX_ARMOR) * 100))}%`;
    $('kc-hptext').textContent = `${k.hp} HP${k.armor ? ` · ${k.armor} shield` : ''} left`;
  }

  // mates: IDs des eigenen Teams (werden grün hervorgehoben)
  addFeed(feed, myId, mates = null) {
    const cls = (id) => (id === myId ? 'me' : mates?.has(id) ? 'mate' : '');
    const killer = feed.killer ? `<b class="${cls(feed.killerId)}">${escapeHtml(feed.killer)}</b>` : '';
    const weapon = WEAPONS[feed.cause] ? WEAPONS[feed.cause].name : CAUSE_TEXT[feed.cause] || feed.cause;
    const victim = `<b class="${cls(feed.victimId)}">${escapeHtml(feed.victim)}</b>`;
    let html = feed.killer ? `${killer} <i>[${escapeHtml(weapon)}]</i> ${victim}` : `${victim} <i>eliminated by ${escapeHtml(weapon)}</i>`;
    // Niedergeschlagen (Duo/Squad): noch nicht ausgeschieden
    if (feed.down) html = feed.killer ? `${killer} <i>[${escapeHtml(weapon)}]</i> ${victim} <i class="down">down</i>` : `${victim} <i class="down">down (${escapeHtml(weapon)})</i>`;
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
    const table = (list) => `<table><thead><tr><th>Name</th>${compact ? '' : '<th>Status</th>'}<th>Kills</th></tr></thead><tbody>${list
      .map((r) => `<tr class="${r.alive ? '' : 'dead'} ${r.id === myId ? 'me' : ''} ${teamMode && r.team === myTeam ? 'mine' : ''}"><td>${teamMode ? `<span class="team-tag">T${r.team}</span> ` : ''}${r.clan ? `<span class="clan-tag small">${escapeHtml(r.clan)}</span> ` : ''}${escapeHtml(r.name)}${r.bot ? ` <span class="muted">${compact ? 'AI' : '(AI)'}</span>` : ''}</td>${compact ? '' : `<td>${r.alive ? (r.down ? 'down' : 'alive') : 'out'}</td>`}<td>${r.kills}</td></tr>`)
      .join('')}</tbody></table>`;
    const alive = rows.filter((r) => r.alive).length;
    const html = `<h2>Players <span class="muted">${alive} of ${rows.length} alive</span></h2><div class="score-cols">${columns.map(table).join('')}</div>`;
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
  constructor({ onPlay, onCharacterChange, onInspect, onSensitivity, getGraphics, onGraphics, onPrefs, onPlayer }) {
    this.onPlay = onPlay;
    this.onPlayer = onPlayer;
    this.onPrefs = onPrefs; // Auswahl geändert (für die Party)
    this.partyLock = null; // Text, solange die Party-Führung startet (Knöpfe gesperrt)
    this.busy = false;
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
    const sub = { 1: 'Every player for themselves', 2: 'Teams of 2', 4: 'Teams of 4' };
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
    localStorage.removeItem('kumo.view'); // alte Wahl „3./1. Person“ (gibt es seit 1.35.0 nicht mehr)
    this.selectMap(this.map);
    this.selectTeam(this.team);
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
      $('zoom').querySelector('span').textContent=['Portrait','Full body','Default'][view];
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

    document.addEventListener('kumo:hints', () => this.updateHints());
    // Rangliste: Reiter „Overall“ und „Ranked“; Klick auf einen Namen öffnet dessen Profil
    for (const b of document.querySelectorAll('[data-lbtab]')) {
      b.addEventListener('click', () => {
        for (const t of document.querySelectorAll('[data-lbtab]')) t.setAttribute('aria-selected', String(t === b));
        for (const p of document.querySelectorAll('[data-lbpanel]')) p.hidden = p.dataset.lbpanel !== b.dataset.lbtab;
      });
    }
    $('scores').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-player]');
      if (btn) this.onPlayer?.(btn.dataset.player);
    });
    $('btn-single').addEventListener('click', () => this.play('single'));
    $('btn-multi').addEventListener('click', () => this.play('multi'));
    $('btn-training').addEventListener('click', () => this.play('training'));
    // Neue private Lobby mit zufälligem Code (Karte und Modus wie gewählt, in der Lobby änderbar)
    $('btn-private').addEventListener('click', () => {
      this.error('');
      this.onPlay('multi', { ...this.values(), code: '', private: true });
    });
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
    this.onPrefs?.();
  }

  selectTeam(size) {
    this.team = sanitizeTeamSize(size);
    localStorage.setItem('kumo.team', String(this.team));
    for (const el of document.querySelectorAll('#team-list .team-card')) el.setAttribute('aria-checked', el.dataset.team === String(this.team));
    this.updateHints();
    this.onPrefs?.();
  }

  // Untertitel der Startknöpfe passend zu Karte und Modus
  updateHints() {
    if (!this.team) return;
    // Ranked eingeschaltet: Hinweis kommt von profile.js
    if ($('ranked-input')?.checked && !$('ranked-input').disabled) return;
    // Wochenend-Event eingeschaltet: Hinweis kommt von live.js
    if ($('event-input')?.checked && !$('event-input').disabled) {
      document.dispatchEvent(new CustomEvent('kumo:event-hints'));
      return;
    }
    const m = getMap(this.map);
    const n = teamPlayerCount(m.maxPlayers, this.team);
    $('multi-hint').textContent = this.team === 1 ? `Online with up to ${n} players` : `${n / this.team} teams of ${this.team} · AI fills up`;
    $('single-hint').textContent = this.team === 1 ? 'Against AI' : `With AI team vs ${n / this.team - 1} teams`;

  }

  select(id) {
    this.selected = id;
    localStorage.setItem('kumo.char', id);
    for (const el of document.querySelectorAll('.char-card')) el.setAttribute('aria-pressed',el.dataset.id === id);
    const c = getCharacter(id);
    $('char-number').textContent = `${String(CHARACTERS.indexOf(c)+1).padStart(2,'0')} / ${String(CHARACTERS.length).padStart(2,'0')}`;
    // Vor- und Nachteile der Figur (Werte aus shared/characters.js, gelten auch auf dem Server)
    const traits = characterTraits(id).map((t) => `<li class="${t.good ? 'pro' : 'con'}"><i aria-hidden="true">${t.good ? '+' : '−'}</i>${t.text}</li>`).join('');
    const ab = abilityOf(id);
    const ability = ab ? `<p class="char-ability"><i aria-hidden="true">${ab.icon}</i><b>${ab.name}</b> · ${ab.text} <small>(${ab.cooldown} s)</small></p>` : '';
    $('char-desc').innerHTML = `<h2>${c.name}</h2><span>${c.title}</span>${ability}<ul class="char-traits" aria-label="Traits">${traits}</ul>`;
    this.onCharacterChange?.(id);
    this.onPrefs?.();
  }

  values() {
    const code = $('code-input').value.trim();
    localStorage.setItem('kumo.code', code);
    return { code, character: this.selected, map: this.map, team: this.team };
  }

  play(mode) {
    const v = this.values();
    if (mode === 'multi' && v.code && (v.code.length < 4 || v.code.length > 8)) {
      this.error('The room code must be 4–8 characters (A–Z, 0–9), or empty for public matchmaking.');
      return;
    }
    this.error('');
    this.onPlay(mode, v);
  }

  setBusy(busy) {
    this.busy = busy;
    this.applyLock();
  }

  // In einer Party startet nur die Führung: text = Hinweis für alle anderen, null = frei
  setPartyLock(text) {
    this.partyLock = text;
    this.applyLock();
  }

  applyLock() {
    const off = this.busy || !!this.partyLock;
    for (const id of ['btn-single', 'btn-multi', 'btn-private']) $(id).disabled = off;
    $('code-input').disabled = !!this.partyLock;
    $('btn-training').disabled = this.busy; // Training geht auch in einer Party (allein)
    // Party-Mitglied: Startknöpfe weg, der Party-Zettel sagt, wer startet
    document.querySelector('#menu .launch').classList.toggle('party-follower', !!this.partyLock);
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
        list.innerHTML = '<li class="muted">Database unavailable, stats are not saved.</li>';
      } else if (!data.leaderboard.length) {
        list.innerHTML = '<li class="muted">No matches played yet.</li>';
      } else {
        list.innerHTML = data.leaderboard
          .map((r) => `<li><button type="button" class="name-link" data-player="${escapeHtml(r.name)}">${escapeHtml(r.name)}</button> <span>· ${r.wins} wins · ${r.kills} kills · ${r.matches} matches</span></li>`)
          .join('');
      }
      const rk = data.ranked || { players: [] };
      $('ranked-season').textContent = rk.season ? `Season ${rk.season} · most ranked points (RP)` : '';
      $('ranked-board').innerHTML = !data.db
        ? '<li class="muted">Database unavailable.</li>'
        : rk.players.length
          ? rk.players.map((r) => `<li><button type="button" class="name-link" data-player="${escapeHtml(r.name)}">${escapeHtml(r.name)}</button> ${tierBadge(r.rating, { small: true })} <span>· ${r.games} ${r.games === 1 ? 'match' : 'matches'} · ${r.wins} ${r.wins === 1 ? 'win' : 'wins'}</span></li>`).join('')
          : '<li class="muted">No ranked matches this season yet.</li>';
      // Clan-Rangliste (1.53.0)
      const clans = data.clans || [];
      $('clan-board').innerHTML = !data.db
        ? '<li class="muted">Database unavailable.</li>'
        : clans.length
          ? clans.map((c) => `<li><span class="clan-tag small">${escapeHtml(c.tag)}</span> <b>${escapeHtml(c.name)}</b> <span>· ${c.points} pts · ${c.members} ${c.members === 1 ? 'member' : 'members'} · ${c.wins} ${c.wins === 1 ? 'win' : 'wins'}</span></li>`).join('')
          : '<li class="muted">No clans yet. Found the first one in the Clan menu!</li>';
      const name = this.accountName;
      if (name) {
        const s = await (await fetch(`/api/stats/${encodeURIComponent(name)}`, { cache: 'no-store' })).json();
        $('my-stats').innerHTML = s.stats
          ? `<p>Your stats (${escapeHtml(s.stats.name)}): ${s.stats.wins} wins, ${s.stats.kills} kills, best placement #${s.stats.bestPlace ?? '–'}</p>`
          : '';
      }
    } catch {
      $('leaderboard').innerHTML = '<li class="muted">Could not load the leaderboard.</li>';
    }
  }
}

export class LobbyView {
  constructor({ onStartNow, onLeave, onOptions }) {
    $('btn-start-now').addEventListener('click', onStartNow);
    $('btn-lobby-leave').addEventListener('click', onLeave);
    // Private Lobby: Karte und Modus (nur die gastgebende Person kann sie ändern)
    for (const m of Object.values(MAPS)) $('lobby-map').add(new Option(m.name, m.id));
    for (const size of TEAM_SIZES) $('lobby-team').add(new Option(teamModeName(size), String(size)));
    // Event-Modi: in privaten Lobbys jederzeit wählbar
    $('lobby-event').add(new Option('Battle Royale', ''));
    for (const id of EVENT_IDS) $('lobby-event').add(new Option(EVENTS[id].name, id));
    // Custom Game (1.53.0): Zonentempo, Turnier, KI, Kisten, Waffengruppen
    for (const z of ZONE_SPEEDS) $('rule-zone').add(new Option(z.name, z.id));
    for (const n of ROUND_OPTIONS) $('rule-rounds').add(new Option(n === 1 ? 'Off (1 match)' : `${n} rounds`, String(n)));
    $('rule-weapons').insertAdjacentHTML('beforeend', WEAPON_GROUPS.map((g) => `<label class="check"><input type="checkbox" value="${g.id}" /> ${g.name}</label>`).join(''));
    const rules = () => sanitizeRules({
      zone: $('rule-zone').value,
      rounds: Number($('rule-rounds').value),
      bots: $('rule-bots').checked,
      airdrops: $('rule-airdrops').checked,
      weapons: [...$('rule-weapons').querySelectorAll('input:checked')].map((i) => i.value),
    });
    const change = () => onOptions?.({ map: $('lobby-map').value, team: Number($('lobby-team').value), event: $('lobby-event').value || null, rules: rules() });
    $('lobby-map').addEventListener('change', change);
    $('lobby-team').addEventListener('change', change);
    $('lobby-event').addEventListener('change', change);
    for (const id of ['rule-zone', 'rule-rounds', 'rule-bots', 'rule-airdrops']) $(id).addEventListener('change', change);
    $('rule-weapons').addEventListener('change', (e) => {
      // Mindestens eine Waffengruppe bleibt an
      if (!$('rule-weapons').querySelector('input:checked')) e.target.checked = true;
      change();
    });
    $('lobby-copy').addEventListener('click', () => {
      const code = $('lobby-code').textContent;
      if (!code) return;
      navigator.clipboard?.writeText(code).catch(() => {});
      $('lobby-copy').textContent = 'Copied';
      setTimeout(() => { $('lobby-copy').textContent = 'Copy'; }, 1400);
    });
  }

  render(info, myId) {
    const training = info.mode === 'training';
    const single = info.mode === 'single' || training;
    const isPrivate = !!info.private;
    const host = info.hostId === myId;
    const where = training ? 'Training ground' : single ? 'Single player match' : isPrivate ? 'Private lobby' : info.code ? `Private room ${info.code}` : info.ranked ? 'Ranked lobby' : 'Public multiplayer lobby';
    const ev = eventById(info.event);
    const tdm = info.event === 'tdm';
    const team = tdm ? TDM.teamSize : sanitizeTeamSize(info.team);
    const modeName = tdm ? '8 vs 8' : teamModeName(team);
    $('lobby-title').textContent = training ? `${where} · shooting range` : `${where} · ${ev ? `${ev.name} · ` : ''}${getMap(info.map).name} · ${modeName}`;
    let status;
    const noAi = isPrivate && info.rules && info.rules.bots === false; // eigene Regel: ohne KI (1.53.0)
    const count = noAi ? `${info.humans} ${info.humans === 1 ? 'human' : 'humans'} · no AI (max. ${info.max})` : `${info.humans} ${info.humans === 1 ? 'human' : 'humans'} + ${info.bots} AI = ${info.max} players${tdm ? ' in 2 teams' : team > 1 ? ` in ${info.max / team} teams` : ''}`;
    if (info.state === 'countdown') status = `Match starts in ${info.countdown} …`;
    else if (single) status = 'Preparing match …';
    else if (isPrivate) status = `${count} · ${host ? 'start when everyone is here' : 'the host starts the match'}`;
    else status = `${count} · Start in ${info.lobbyTimer}s`;
    $('lobby-status').textContent = status;

    $('lobby-private').hidden = !isPrivate;
    if (isPrivate) {
      $('lobby-code').textContent = info.code || '';
      const editable = host && info.state === 'lobby';
      $('lobby-map').value = info.map;
      $('lobby-team').value = String(tdm ? 1 : team);
      $('lobby-event').value = info.event || '';
      $('lobby-map').disabled = !editable;
      $('lobby-team').disabled = !editable;
      $('lobby-team').closest('label').hidden = tdm; // Team Deathmatch: immer 8 gegen 8
      $('lobby-event').disabled = !editable;
      this.renderRules(info, editable);
    }
    this.renderSeries(info.series, isPrivate);

    const players = info.players.map((p) => `<li>${team > 1 && p.team ? `<span class="team-tag">Team ${p.team}</span> ` : ''}`
      + `${p.party ? `<span class="party-tag" title="Party ${p.party}">Party ${p.party}</span> ` : ''}`
      + `${p.lvl ? `<span class="lvl-tag">Lv ${p.lvl}</span> ` : ''}${p.clan ? `<span class="clan-tag small">${escapeHtml(p.clan)}</span> ` : ''}${escapeHtml(p.name)}${p.id === myId ? ' (you)' : ''}${p.id === info.hostId ? ' ★' : ''}</li>`);
    // Viele KI-Plätze (bis zu 99) als eine Kachel zusammenfassen statt die Lobby zu fluten
    if (info.bots > 6) players.push(`<li class="bot">+ ${info.bots} AI opponents</li>`);
    else for (let i = 0; i < info.bots; i++) players.push('<li class="bot">AI opponent</li>');
    $('lobby-players').innerHTML = players.join('');
    const teamNote = (team > 1 ? ` Teams of ${team}: parties stay together, everyone else is grouped in the order they join, AI takes the free team slots.` : '')
      + (ev ? ` ${ev.name}: ${ev.desc}` : '');
    $('lobby-notice').textContent = noAi
      ? (info.humans <= 1 ? 'No AI opponents: at least 2 human players are needed to start.' : `${info.humans} human players connected. No AI opponents in this match.`) + teamNote
      : (info.humans <= 1
      ? (training ? 'Targets instead of opponents: they do not shoot back and stand up again.' : single
        ? `Single player: all ${info.bots} opponents are AI-controlled.`
        : `No other human players connected yet. All ${info.bots} free slots will be filled with AI opponents at the start.`)
      : `${info.humans} human players connected. All ${info.bots} free slots will be filled with AI opponents.`) + teamNote;
    $('lobby-share').textContent = single
      ? ''
      : info.code
        ? `Friends join with “Multiplayer” and room code ${info.code} on ${window.location.origin}.`
        : 'Public lobby: other players join through “Multiplayer” without a room code.';
    $('btn-start-now').classList.toggle('hidden', single || !host || info.state !== 'lobby');
  }

  // Custom Game: Regeln anzeigen (gastgebende Person kann sie ändern)
  renderRules(info, editable) {
    const r = sanitizeRules(info.rules);
    const box = $('lobby-rules');
    if (document.activeElement?.closest?.('#lobby-rules') && editable) {
      // nicht umbauen, während die gastgebende Person gerade wählt
    } else {
      $('rule-zone').value = r.zone;
      $('rule-rounds').value = String(r.rounds);
      $('rule-bots').checked = r.bots;
      $('rule-airdrops').checked = r.airdrops;
      for (const i of $('rule-weapons').querySelectorAll('input')) i.checked = r.weapons.includes(i.value);
    }
    for (const el of box.querySelectorAll('select, input')) el.disabled = !editable;
    const ev = info.event;
    $('rule-weapons').disabled = !editable || !!ev;
    $('rule-zone').disabled = !editable || ev === 'tdm';
    const sum = rulesSummary(r);
    $('lobby-rules-sum').textContent = sum ? `· ${sum}` : '· standard';
    const custom = isCustomRules(r);
    if (custom && !this.rulesOpened) {
      this.rulesOpened = true;
      box.open = true;
    }
    $('lobby-rules-note').textContent = [
      custom ? 'Custom rules: this match gives no XP, quests, leaderboard or clan points.' : 'Standard rules: the match counts like any other (never Ranked).',
      ev ? 'Event modes bring their own weapons.' : '',
      r.rounds > 1 ? `Tournament: ${r.rounds} matches with this code, points for placement (12, 9, 7, 5, 4, 2, 1) plus 1 per elimination. “Play again” starts the next round.` : '',
      editable ? '' : 'Only the host can change the rules.',
    ].filter(Boolean).join(' ');
  }

  // Turnier: Runde und Tabelle in der Lobby
  renderSeries(series, isPrivate) {
    const el = $('lobby-series');
    el.hidden = !isPrivate || !series;
    if (el.hidden) return;
    const rows = series.table || [];
    el.innerHTML = `<b>Tournament · round ${series.round} of ${series.rounds}</b>`
      + (rows.length ? seriesTable(rows) : '<p class="muted small">The table starts after the first round.</p>');
  }

  // Fehlermeldung beim Ändern der privaten Lobby
  error(text) {
    $('lobby-error').textContent = text || '';
  }
}

// Turniertabelle (Lobby und Ergebnis)
export function seriesTable(rows, highlight = null) {
  return `<table class="standings series-table"><thead><tr><th>#</th><th>Player</th><th>Points</th><th>Wins</th><th>Elim.</th></tr></thead><tbody>${
    rows.map((r, i) => `<tr class="${highlight && r.name === highlight ? 'me' : ''}"><td>${i + 1}</td><td>${escapeHtml(r.name)}</td><td><b>${r.points}</b>${r.last != null ? ` <small class="muted">+${r.last}</small>` : ''}</td><td>${r.wins}</td><td>${r.kills}</td></tr>`).join('')
  }</tbody></table>`;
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
  const ev = eventById(data.event);
  if (data.event === 'tdm') {
    // Team Deathmatch: Endstand der beiden Teams statt Platzierung
    const s = data.tdm?.s || [0, 0];
    const side = mine ? (mine.team - 1) % 2 : 0;
    $('results-title').textContent = !data.winner ? 'Draw!' : won ? '🌸 Victory! Your team wins the Team Deathmatch!' : 'Your team lost the Team Deathmatch';
    $('results-sub').textContent = `Final score ${s[side]} : ${s[1 - side]} · Duration ${fmtTime(data.duration)}`;
  } else if (teamMode) {
    $('results-title').textContent = won ? '🌸 Victory! Your team is the last one standing!' : data.winner ? `${data.winner.name}${data.winner.bot ? ' (AI)' : ''}’s team won` : 'Match over';
    $('results-sub').textContent = `Your team’s placement: #${myPlace || '–'} of ${data.teams} teams · Duration ${fmtTime(data.duration)}`;
  } else {
    $('results-title').textContent = won ? '🌸 Victory! You are the last one standing!' : data.winner ? `${data.winner.name}${data.winner.bot ? ' (AI)' : ''} won` : 'Match over';
    $('results-sub').textContent = `Your placement: #${myPlace || '–'} of ${data.standings.length} · Duration ${fmtTime(data.duration)}`;
  }
  if (ev && data.event !== 'tdm') $('results-sub').textContent = `${ev.name} · ${$('results-sub').textContent}`;
  if (data.custom) $('results-sub').textContent = `Custom game (${data.custom}) · ${$('results-sub').textContent}`;
  // Turnier (Custom Game mit mehreren Runden)
  const sr = data.series;
  const box = $('results-series');
  box.hidden = !sr;
  if (sr) {
    const me = data.standings.find((s) => s.id === myId)?.name;
    const done = sr.played >= sr.rounds;
    const lead = sr.table[0];
    box.innerHTML = `<h3>${done ? `🏆 Tournament over · ${lead ? `${escapeHtml(lead.name)} wins with ${lead.points} points` : ''}` : `Tournament · after round ${sr.played} of ${sr.rounds}`}</h3>`
      + seriesTable(sr.table, me)
      + (done ? '' : '<p class="muted small">“Play again” brings everyone back to the lobby for the next round.</p>');
  }
  $('results-body').innerHTML = data.standings
    .map((s) => `<tr class="${s.id === myId ? 'me' : teamMode && mine && s.team === mine.team ? 'mine' : ''}"><td>#${s.place}</td><td>${teamMode ? `<span class="team-tag">T${s.team}</span> ` : ''}${escapeHtml(s.name)}${s.bot ? ' <span class="muted">(AI)</span>' : ''}</td><td>${s.kills}</td><td>${s.damage}</td></tr>`)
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
  const tdm = data.event === 'tdm';
  $('victory-kicker').textContent = tdm ? 'Team Deathmatch won' : teamMode ? 'Last team standing' : 'Last one standing';
  const s = data.tdm?.s || [0, 0];
  const side = tdm ? ((data.standings.find((x) => x.id === myId)?.team || 1) - 1) % 2 : 0;
  const stats = [
    tdm ? ['Score', `${s[side]} : ${s[1 - side]}`] : [teamMode ? 'Team place' : 'Place', `1 of ${teamMode ? data.teams : data.standings.length}`],
    ['Elimi\u00adnations', mine.kills],
    ['Damage', mine.damage],
    ['Duration', fmtTime(data.duration)],
  ];
  $('victory-stats').innerHTML = stats.map(([k, v]) => `<li><span>${k}</span><b>${escapeHtml(String(v))}</b></li>`).join('');
}

export function showVictory(show) {
  const el = $('victory');
  el.classList.toggle('hidden', !show);
  el.classList.toggle('play', show);
}

export { $ };
