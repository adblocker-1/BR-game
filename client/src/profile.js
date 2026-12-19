// Fortschritt im Menü: Profil mit Statistikseite, Erfolgen, Skin-Auswahl und Ranked-Wertung,
// Level-Anzeige an der Kontozeile, Ranked-Schalter und die Belohnungen nach einer Partie.
import { levelFromXp, ACHIEVEMENTS, achievementById } from '../../shared/progression.js';
import { CHARACTER_SKINS, WEAPON_SKINS, skinById, skinUnlocked, unlockText, DEFAULT_CHARACTER_SKIN, DEFAULT_WEAPON_SKIN } from '../../shared/skins.js';
import { questBlock } from './live.js';
import { EVENTS } from '../../shared/events.js';
import { TIERS, tierFor, seasonAt, START_RATING, entryCost, PLACEMENT_POINTS, KILL_POINTS, MAX_KILLS, PLACEMENT_GAMES } from '../../shared/ranked.js';
import { passRewards, passTier, seasonItem, seasonRewardTable, seasonRewardItems, seasonUnlockText, themeFor, frameItem, titleItem, PASS_TIERS, PASS_XP_PER_TIER, DEFAULT_FRAME, DEFAULT_TITLE } from '../../shared/season.js';
import { WEAPONS, weaponIndex } from '../../shared/weapons.js';
import { getCharacter } from '../../shared/characters.js';
import { getMap } from '../../shared/maps.js';
import { teamModeName } from '../../shared/teams.js';

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const num = (n) => Number(n || 0).toLocaleString('en-US');

const CAUSE_NAMES = { frag: 'Frag grenade', crash: 'Vehicle' };
export function weaponName(id) {
  return WEAPONS[id]?.name || CAUSE_NAMES[id] || id;
}

function playTime(seconds) {
  const m = Math.round((seconds || 0) / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

function ago(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const min = Math.round((Date.now() - t) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

function dateText(ms) {
  return new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

// Stufenabzeichen (Bronze … Master) mit Wertung
export function tierBadge(rating, { small = false } = {}) {
  const t = tierFor(rating);
  return `<span class="tier-badge${small ? ' small' : ''}" style="--tier:${t.color}"><i aria-hidden="true"></i>${t.name}${rating != null ? ` <b>${Math.round(rating)}</b>` : ''}</span>`;
}

// Platzierungsspiele: noch keine Stufe
function placementBadge(played, { small = false } = {}) {
  return `<span class="tier-badge unranked${small ? ' small' : ''}"><i aria-hidden="true"></i>Unranked <b>${Math.min(played, PLACEMENT_GAMES)}/${PLACEMENT_GAMES}</b></span>`;
}

// Rahmen (Battle Pass, Saison-Belohnung) als CSS-Variablen; '' ohne Rahmen
export function frameAttrs(id) {
  const f = frameItem(id);
  return f ? ` data-frame="${f.style}" style="--f1:${f.c1};--f2:${f.c2}"` : '';
}

// Titel unter dem Namen ('' ohne Titel)
export function titleText(id) {
  return titleItem(id)?.name || '';
}

function applyFrame(el, id) {
  const f = frameItem(id);
  if (f) {
    el.dataset.frame = f.style;
    el.style.setProperty('--f1', f.c1);
    el.style.setProperty('--f2', f.c2);
  } else {
    delete el.dataset.frame;
    el.style.removeProperty('--f1');
    el.style.removeProperty('--f2');
  }
}

const KIND_ICON = { character: '👘', weapon: '🔫', frame: '◎', title: '“”' };
const KIND_NAME = { character: 'Character skin', weapon: 'Weapon skin', frame: 'Frame', title: 'Title' };

// Vorschau eines Saison-Gegenstands (Skin-Farben, Rahmen-Ring oder Titeltext)
function itemSwatch(it, def) {
  if (it.kind === 'character' || it.kind === 'weapon') return skinSwatch(it, it.kind, def);
  if (it.kind === 'frame') return `<span class="swatch frame-swatch"${frameAttrs(it.id)}></span>`;
  return `<span class="swatch title-swatch">${esc(it.name)}</span>`;
}

// Farbfeld einer Figur bzw. Waffe mit Skin (Vorschau in der Auswahl)
function skinSwatch(skin, kind, def) {
  if (kind === 'character') {
    const c = { ...def.colors, ...(skin.colors || {}) };
    return `<span class="swatch fig" style="--a:${c.top};--b:${c.pants};--c:${c.accent};--d:${c.shoes}"></span>`;
  }
  return `<span class="swatch gun${skin.metal ? ' metal' : ''}${skin.glow ? ' glow' : ''}" style="--a:${skin.tint || '#3a3f4b'}"></span>`;
}

export class ProgressUi {
  /**
   * @param {object} o
   * @param {() => object|null} o.getAccount   angemeldetes Konto oder null
   * @param {() => string} o.getCharacter      ausgewählte Figur im Menü
   * @param {(look) => void} o.onLook          Skins/Waffe der Figur im Hauptmenü zeigen
   * @param {(tab) => void} [o.onSignIn]        Startbildschirm zum Anmelden öffnen
   */
  constructor({ getAccount, getCharacter: getChar, onLook, onSignIn }) {
    this.getAccount = getAccount;
    this.getChar = getChar;
    this.onLook = onLook;
    this.onSignIn = onSignIn;
    this.profile = null; // eigenes Profil (angemeldet)
    this.viewing = null; // gerade gezeigtes Profil
    this.tab = 'stats';
    this.dialog = $('profile');
    for (const b of this.dialog.querySelectorAll('[data-ptab]')) b.addEventListener('click', () => this.select(b.dataset.ptab));
    this.dialog.addEventListener('close', () => this.showLook(false));
    $('btn-skins').addEventListener('click', () => this.open('skins'));
    $('btn-pass').addEventListener('click', () => this.open('pass'));
    this.rewardDialog = $('season-reward');
    this.rewardDialog.addEventListener('close', () => this.markRewardsSeen());
    $('ranked-input').addEventListener('change', () => this.updateRankedHint());
    this.dialog.querySelector('[role="tablist"]').addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      const tabs = [...this.dialog.querySelectorAll('[data-ptab]')].filter((t) => !t.hidden);
      const i = tabs.findIndex((t) => t.dataset.ptab === this.tab);
      const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
      this.select(next.dataset.ptab);
      next.focus();
    });
  }

  // Eigenes Profil laden (nach Anmelden, nach einer Partie). Gast = null.
  async refresh() {
    if (!this.getAccount()) {
      this.profile = null;
      this.updateBadge();
      return null;
    }
    try {
      const res = await fetch('/api/profile', { cache: 'no-store', credentials: 'same-origin' });
      const data = await res.json();
      this.profile = data.ok ? data.profile : null;
    } catch {
      this.profile = null;
    }
    this.updateBadge();
    this.showNewRewards();
    return this.profile;
  }

  // Saison-Belohnung nach Saisonende einmal zeigen
  showNewRewards() {
    const fresh = (this.profile?.ranked?.rewards || []).filter((r) => !r.seen);
    if (!fresh.length || this.rewardDialog.open || document.querySelector('#menu.hidden')) return;
    const def = getCharacter(this.getChar());
    $('sr-title').textContent = fresh.length > 1 ? 'Season rewards' : `Season ${fresh[0].season} reward`;
    $('sr-body').innerHTML = fresh.map((r) => {
      const t = TIERS.find((x) => x.id === r.tier);
      const items = seasonRewardItems(r.season, r.tier);
      return `<p>Season ${r.season} is over. Your highest rank: <span class="tier-badge" style="--tier:${t.color}"><i aria-hidden="true"></i>${t.name}</span></p>`
        + `<ul class="sr-items">${items.map((it) => `<li>${itemSwatch(it, def)}<b>${esc(it.name)}</b><small>${KIND_NAME[it.kind]}</small></li>`).join('')}</ul>`;
    }).join('') + '<p class="muted small">Equip them in Profile → Skins.</p>';
    this.rewardDialog.showModal();
  }

  async markRewardsSeen() {
    if (!this.profile) return;
    for (const r of this.profile.ranked?.rewards || []) r.seen = true;
    try {
      await fetch('/api/profile/rewards/seen', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', cache: 'no-store', body: '{}' });
    } catch {
      // nächstes Mal erneut
    }
  }

  // Level an der Kontozeile, Ranked-Schalter und Skins der Menüfigur
  updateBadge() {
    const p = this.profile;
    const badge = $('account-badge');
    badge.hidden = !this.getAccount();
    badge.textContent = p ? `Lv ${p.level.level}` : 'Account';
    badge.title = p ? `${num(p.level.into)} / ${num(p.level.need)} XP to level ${p.level.level + 1}` : '';
    $('btn-pass-label').textContent = p?.pass ? `Pass ${p.pass.tier}/${PASS_TIERS}` : 'Pass';
    this.updateRankedHint();
    this.showLook(this.dialog.open && this.tab === 'skins');
  }

  ranked() {
    return !!this.getAccount() && $('ranked-input').checked;
  }

  // Lobby einer Ranked-Partie: Einsatz, der beim Start fällig wird
  renderLobby(info) {
    const el = $('lobby-ranked');
    if (!el) return;
    el.hidden = !info?.ranked;
    if (!info?.ranked) return;
    const rating = Math.round(this.profile?.ranked?.rating ?? START_RATING);
    const pl = this.profile?.ranked?.placement;
    if (pl && !pl.done) {
      el.innerHTML = `<b>Placement match ${pl.played + 1}/${pl.games}: no entry</b> ${placementBadge(pl.played, { small: true })}`
        + ' <span>Your first 5 ranked matches count extra and decide your starting rank.</span>'
        + `<small>Win +100 · Top 3 +70 · Top 10 +40 · Top half +15 · +${KILL_POINTS} per elimination (max ${MAX_KILLS}), then −35 and ×1.5</small>`;
      return;
    }
    const entry = entryCost(rating);
    el.innerHTML = `<b>Ranked entry: ${entry ? `−${entry} RP` : 'free in Bronze'}</b> ${tierBadge(rating, { small: true })}`
      + ` <span>${rating} → ${rating - entry} RP when the match starts · leaving does not refund it</span>`
      + `<small>Win +100 · Top 3 +70 · Top 10 +40 · Top half +15 · +${KILL_POINTS} per elimination (max ${MAX_KILLS})</small>`;
  }

  updateRankedHint() {
    const input = $('ranked-input');
    const signedIn = !!this.getAccount();
    input.disabled = !signedIn;
    if (!signedIn) input.checked = false;
    const season = seasonAt();
    const r = this.profile?.ranked;
    const placing = !r || !r.placement || !r.placement.done;
    $('ranked-hint').innerHTML = signedIn
      ? `S${season.number} ${placing ? placementBadge(r?.placement?.played || 0, { small: true }) : tierBadge(r.rating, { small: true })}`
      : 'Sign in to play Ranked';
    const on = this.ranked();
    $('code-input').disabled = on;
    if ($('btn-private')) $('btn-private').disabled = on; // private Lobbys sind nie gewertet
    document.querySelector('#menu .room')?.classList.toggle('off', on);
    $('btn-multi').classList.toggle('ranked', on);
    $('btn-multi').querySelector('span').firstChild.textContent = on ? 'Ranked match' : 'Multiplayer';
    if (on) $('multi-hint').textContent = placing ? `Placement match ${(r?.placement?.played || 0) + 1}/${PLACEMENT_GAMES} · no entry` : `Entry ${entryCost(r.rating)} RP · AI fills up`;
    else document.dispatchEvent(new CustomEvent('kumo:hints'));
  }

  // Skins der Menüfigur: in der Skin-Auswahl mit Gewehr in der Hand (Waffen-Skin sichtbar), sonst Klinge
  showLook(skinsOpen, preview = null) {
    const eq = this.profile?.skins.equipped || { character: DEFAULT_CHARACTER_SKIN, weapon: DEFAULT_WEAPON_SKIN };
    const look = { ...eq, ...(preview || {}) };
    this.onLook({ skin: look.character, weaponSkin: look.weapon, weapon: skinsOpen ? weaponIndex('rifle') : 0 });
  }

  // Profil öffnen: ohne Namen das eigene, sonst das einer anderen Person (nur ansehen)
  async open(tab = 'stats', name = null) {
    const own = !name || (this.getAccount() && name.toLowerCase() === this.getAccount().name.toLowerCase());
    this.dialog.classList.toggle('other', !own);
    if (!this.dialog.open) this.dialog.showModal();
    $('pf-body').classList.add('loading');
    let profile = null;
    let error = '';
    if (own) {
      profile = this.getAccount() ? await this.refresh() : null;
      if (this.getAccount() && !profile) error = 'Could not load your profile. Please try again.';
    } else {
      try {
        const res = await fetch(`/api/player/${encodeURIComponent(name)}`, { cache: 'no-store' });
        const data = await res.json();
        if (data.ok) profile = data.profile;
        else error = data.error || 'No player with this name.';
      } catch {
        error = 'Server unreachable.';
      }
    }
    $('pf-body').classList.remove('loading');
    this.viewing = profile;
    this.render(profile, own, error);
    this.select(!own && (tab === 'skins' || tab === 'pass') ? 'stats' : tab);
  }

  select(tab) {
    this.tab = tab;
    for (const t of this.dialog.querySelectorAll('[data-ptab]')) t.setAttribute('aria-selected', String(t.dataset.ptab === tab));
    for (const p of this.dialog.querySelectorAll('[data-ppanel]')) p.hidden = p.dataset.ppanel !== tab;
    // Skin-Auswahl am Rand, damit man die Figur in der Mitte sieht
    this.dialog.classList.toggle('side', tab === 'skins');
    this.showLook(tab === 'skins' && this.dialog.open && !this.dialog.classList.contains('other'));
  }

  render(p, own, error) {
    const guest = own && !this.getAccount();
    $('pf-guest').hidden = !guest;
    $('pf-error').textContent = error || '';
    this.dialog.querySelector('[data-ptab="skins"]').hidden = !own;
    this.dialog.querySelector('[data-ptab="pass"]').hidden = !own;
    const eq = p?.skins?.equipped || {};
    applyFrame($('pf-frame'), eq.frame);
    $('pf-title').textContent = titleText(eq.title);
    $('pf-title').hidden = !titleText(eq.title);
    const lv = p ? p.level : levelFromXp(0);
    $('profile-title').textContent = p ? p.name : guest ? 'Guest' : 'Profile';
    $('pf-level').textContent = lv.level;
    $('pf-xpfill').style.width = lv.max ? '100%' : `${(lv.into / lv.need) * 100}%`;
    $('pf-xptext').textContent = p ? (lv.max ? `Max level · ${num(p.xp)} XP` : `${num(lv.into)} / ${num(lv.need)} XP to level ${lv.level + 1} · ${num(p.xp)} XP total`) : 'Sign in to collect XP';
    $('pf-since').textContent = p?.since ? `Playing since ${dateText(Date.parse(p.since))}` : '';
    $('pf-rank').innerHTML = p ? `<span>Ranked S${p.ranked.season}</span>${p.ranked.placement && !p.ranked.placement.done ? placementBadge(p.ranked.placement.played) : tierBadge(p.ranked.rating)}` : '';
    this.renderStats(p);
    this.renderAchievements(p);
    this.renderSkins(own ? p : null, guest);
    this.renderRanked(p);
    this.renderPass(own ? p : null, guest);
  }

  // Battle Pass der laufenden Saison: Kopf mit Stufe und XP, darunter alle 50 Belohnungen
  renderPass(p, guest) {
    const season = seasonAt();
    const pass = p?.pass || { season: season.number, xp: 0, ...passTier(0), end: season.end };
    const theme = themeFor(pass.season);
    const days = Math.max(0, Math.ceil(((pass.end || season.end) - Date.now()) / 86400000));
    const t = passTier(pass.xp);
    $('pf-pass-head').style.setProperty('--theme', theme.color);
    $('pf-pass-head').innerHTML = `<div class="pp-tier"><b>${t.tier}</b><span>of ${PASS_TIERS}</span></div>`
      + `<div class="pp-info"><span class="eyebrow">Season ${pass.season} Battle Pass</span><h3>${esc(theme.name)}</h3>`
      + `<div class="pf-xpbar"><div style="width:${t.max ? 100 : (t.into / t.need) * 100}%"></div></div>`
      + `<small>${guest ? 'Sign in to fill the Battle Pass.' : t.max ? `All ${PASS_TIERS} tiers unlocked · ${num(pass.xp)} XP` : `${num(t.into)} / ${num(PASS_XP_PER_TIER)} XP to tier ${t.tier + 1} · ${num(pass.xp)} XP this season`}</small>`
      + `<small class="muted">Season ends in ${days} ${days === 1 ? 'day' : 'days'} (${dateText(season.end - 1)})</small></div>`;
    const def = getCharacter(this.getChar());
    $('pf-pass').innerHTML = passRewards(pass.season).map((it) => {
      const got = it.tier <= t.tier;
      const next = it.tier === t.tier + 1;
      return `<li class="pp-${it.kind}${got ? ' got' : ''}${next ? ' next' : ''}" title="${esc(KIND_NAME[it.kind])}: ${esc(it.name)}">`
        + `<span class="pp-num">${it.tier}</span>${it.kind === 'title' ? '' : itemSwatch(it, def)}<b>${it.kind === 'title' ? `“${esc(it.name)}”` : esc(it.name)}</b><small>${got ? '✓ Unlocked' : `${KIND_NAME[it.kind]}`}</small></li>`;
    }).join('');
  }

  renderStats(p) {
    const s = p?.stats;
    const tiles = s ? [
      ['Matches', num(s.matches)], ['Wins', num(s.wins)], ['Win rate', `${s.winRate} %`],
      ['Eliminations', num(s.kills)], ['Deaths', num(s.deaths)], ['K/D', s.kd.toFixed(2)],
      ['Damage', num(s.damage)], ['Avg. damage', num(s.avgDamage)], ['Headshots', num(s.headshots)],
      ['Top 10', num(s.top10)], ['Best place', s.bestPlace ? `#${s.bestPlace}` : '–'], ['Longest elim.', s.longestKill ? `${Math.round(s.longestKill)} m` : '–'],
      ['Revives', num(s.revives)], ['Duo / Squad wins', `${s.duoWins} / ${s.squadWins}`], ['Time played', playTime(s.playSeconds)],
    ] : [];
    $('pf-tiles').innerHTML = tiles.map(([k, v]) => `<li><span>${k}</span><b>${esc(v)}</b></li>`).join('');
    const fav = p?.favoriteWeapon;
    $('pf-fav').innerHTML = fav
      ? `<span>Favourite weapon</span><b>${esc(weaponName(fav.weapon))}</b><small>${num(fav.kills)} eliminations</small>`
      : '<span>Favourite weapon</span><b>–</b><small>Eliminate someone to find out</small>';
    const top = (p?.weaponKills || []).slice(0, 8);
    const max = Math.max(1, ...top.map((w) => w.kills));
    $('pf-weapons').innerHTML = top.length
      ? top.map((w) => `<li><span>${esc(weaponName(w.weapon))}</span><i style="--w:${(w.kills / max) * 100}%"></i><b>${num(w.kills)}</b></li>`).join('')
      : '<li class="muted">No eliminations yet.</li>';
    const recent = p?.recent || [];
    $('pf-recent').innerHTML = recent.length
      ? recent.map((m) => `<tr class="${m.place === 1 ? 'win' : ''}"><td>#${m.place}<small>/${m.team > 1 ? Math.ceil(m.participants / m.team) : m.participants}</small></td>`
        + `<td>${esc(m.map ? getMap(m.map).name : '–')}<small>${esc(m.event && EVENTS[m.event] ? EVENTS[m.event].name : teamModeName(m.team || 1))}${m.ranked ? ' · Ranked' : m.mode === 'single' ? ' · vs AI' : ''}</small></td>`
        + `<td>${m.kills}</td><td>${num(m.damage)}</td><td>${esc(getCharacter(m.character).name)}</td><td class="muted">${ago(m.endedAt)}</td></tr>`).join('')
      : '<tr><td colspan="6" class="muted">No matches yet.</td></tr>';
  }

  renderAchievements(p) {
    const got = new Map((p?.achievements || []).map((a) => [a.id, a.at]));
    $('pf-ach-count').textContent = `${got.size} / ${ACHIEVEMENTS.length}`;
    $('pf-achievements').innerHTML = ACHIEVEMENTS.map((a) => {
      const at = got.get(a.id);
      const reward = a.skin ? ` · skin “${esc(skinById(a.skin)?.name)}”` : '';
      return `<li class="${at ? 'got' : ''}"><i aria-hidden="true">${at ? '★' : '☆'}</i><div><b>${esc(a.name)}</b><span>${esc(a.desc)}</span>`
        + `<small>+${a.xp} XP${reward}${at ? ` · ${ago(at)}` : ''}</small></div></li>`;
    }).join('');
  }

  renderSkins(p, guest) {
    const level = p?.level.level || 1;
    const seasonal = p?.skins?.seasonal || [];
    const owned = new Set([...(p?.achievements || []).map((a) => a.id), ...seasonal]);
    const eq = { character: DEFAULT_CHARACTER_SKIN, weapon: DEFAULT_WEAPON_SKIN, frame: DEFAULT_FRAME, title: DEFAULT_TITLE, ...(p?.skins.equipped || {}) };
    const def = getCharacter(this.getChar());
    // Saison-Gegenstände: alle eigenen, dazu die noch gesperrten aus dem laufenden Pass (Titel nur eigene)
    const pass = passRewards(seasonAt().number);
    const seasonList = (kind, withLocked = true) => {
      const mine = seasonal.map((id) => seasonItem(id)).filter((it) => it && it.kind === kind);
      const locked = withLocked ? pass.filter((it) => it.kind === kind && !owned.has(it.id)) : [];
      return [...mine.sort((a, b) => b.season - a.season || (a.tier || 99) - (b.tier || 99)), ...locked];
    };
    const grid = (list, kind) => list.map((s) => {
      const open = !guest && (s.id === DEFAULT_FRAME || s.id === DEFAULT_TITLE || skinUnlocked(s, level, owned));
      const on = eq[kind] === s.id;
      const sw = kind === 'character' || kind === 'weapon' ? skinSwatch(s, kind, def) : kind === 'title' ? '' : s.id === DEFAULT_FRAME ? '<span class="swatch frame-swatch"></span>' : itemSwatch(s, def);
      return `<button type="button" class="skin${on ? ' on' : ''}${open ? '' : ' locked'}${s.source ? ' seasonal' : ''}" data-skin="${s.id}" data-kind="${kind}" aria-pressed="${on}" ${open ? '' : 'aria-disabled="true"'}>`
        + `${sw}<b>${esc(s.name)}</b><small>${open ? (on ? 'Equipped' : 'Click to equip') : `🔒 ${esc(unlockText(s))}`}</small></button>`;
    }).join('');
    $('pf-skins-char').innerHTML = grid([...CHARACTER_SKINS, ...seasonList('character')], 'character');
    $('pf-skins-weapon').innerHTML = grid([...WEAPON_SKINS, ...seasonList('weapon')], 'weapon');
    $('pf-frames').innerHTML = grid([{ id: DEFAULT_FRAME, name: 'No frame' }, ...seasonList('frame')], 'frame');
    const titles = seasonList('title', false);
    $('pf-titles').innerHTML = grid([{ id: DEFAULT_TITLE, name: 'No title' }, ...titles], 'title')
      + (titles.length ? '' : '<p class="muted small">Unlock titles in the Battle Pass.</p>');
    $('pf-skin-note').textContent = guest ? 'Sign in to unlock and equip skins.' : 'Everyone in the match sees your skins. Character skins change the clothes of every character.';
    for (const b of this.dialog.querySelectorAll('.skin')) {
      if (b.dataset.kind === 'character' || b.dataset.kind === 'weapon') {
        b.addEventListener('mouseenter', () => this.showLook(true, { [b.dataset.kind]: b.dataset.skin }));
        b.addEventListener('mouseleave', () => this.showLook(true));
      }
      b.addEventListener('click', () => this.equip(b.dataset.kind, b.dataset.skin, b));
    }
  }

  async equip(kind, id, button) {
    if (button.classList.contains('locked') || !this.profile) return;
    try {
      const res = await fetch('/api/profile/skins', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', cache: 'no-store',
        body: JSON.stringify({ [kind]: id }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error);
      this.profile.skins.equipped = data.skins;
    } catch (err) {
      $('pf-skin-note').textContent = err?.message || 'Could not save your skin.';
      return;
    }
    this.renderSkins(this.profile, false);
    applyFrame($('pf-frame'), this.profile.skins.equipped.frame);
    $('pf-title').textContent = titleText(this.profile.skins.equipped.title);
    $('pf-title').hidden = !titleText(this.profile.skins.equipped.title);
    this.showLook(true);
  }

  renderRanked(p) {
    const r = p?.ranked;
    const season = seasonAt();
    const rating = r && r.rating != null ? r.rating : START_RATING;
    const placing = !r || !r.placement || !r.placement.done;
    const played = r?.placement?.played || 0;
    const t = tierFor(rating);
    const next = TIERS.find((x) => x.min > rating);
    $('pf-season').innerHTML = `<b>Season ${season.number}</b> · ${dateText(season.start)} – ${dateText(season.end - 1)}`;
    $('pf-ranked-card').innerHTML = placing
      ? `${placementBadge(played)}<p><b>Placement matches: ${played} / ${PLACEMENT_GAMES}</b> · no entry</p>`
        + `<p>${played ? `${played} of ${PLACEMENT_GAMES} played · ${r.wins} wins · ${r.kills} eliminations` : 'No ranked match this season yet.'}</p>`
        + `<p class="muted">Play ${PLACEMENT_GAMES - played} more ranked ${PLACEMENT_GAMES - played === 1 ? 'match' : 'matches'} to get your starting rank (up to Diamond).</p>`
      : `${tierBadge(rating)}<p><b>${Math.round(rating)} RP</b> · entry per match ${entryCost(rating)} RP</p>`
        + `<p>${r.games} ranked ${r.games === 1 ? 'match' : 'matches'} · ${r.wins} wins · ${r.kills} eliminations · peak ${Math.round(r.peak)} (${tierFor(r.peak).name})</p>`
        + `<p class="muted">${next ? `${next.min - Math.round(rating)} RP to ${next.name}` : 'Highest tier reached.'}</p>`;
    const peakTier = !placing && r.peak != null ? tierFor(r.peak).id : null;
    $('pf-tiers').innerHTML = TIERS.map((x) => `<li class="${!placing && x.id === t.id ? 'on' : ''}" style="--tier:${x.color}"><i></i><b>${x.name}</b><span>${x.min}+ RP</span><span class="pf-entry">entry ${x.entry}</span></li>`).join('');
    const def = getCharacter(this.getChar());
    $('pf-season-rewards').innerHTML = seasonRewardTable(season.number).map((row) => `<li class="${row.tier === peakTier ? 'on' : ''}" style="--tier:${row.color}">`
      + `<b>${row.name}</b><div>${row.items.map((it) => `<span class="sr-item" title="${esc(KIND_NAME[it.kind])}">${itemSwatch(it, def)}${esc(it.name)}</span>`).join('')}</div>`
      + `${row.tier === peakTier ? '<small>Your reward so far</small>' : ''}</li>`).join('');
    const names = { win: 'Victory', top3: 'Top 3', top10: 'Top 10', half: 'Top half' };
    $('pf-points').innerHTML = PLACEMENT_POINTS.map((x) => `<li><b>${names[x.id]}</b><span>+${x.points}</span></li>`).join('')
      + `<li><b>Elimination</b><span>+${KILL_POINTS} (max ${MAX_KILLS})</span></li>`;
    const hist = r?.history || [];
    $('pf-history').innerHTML = hist.length
      ? hist.map((h) => `<li>Season ${h.season}: ${h.placed ? tierBadge(h.peak, { small: true }) : '<span class="muted">not placed</span>'} <span class="muted">${h.placed ? `final ${Math.round(h.rating)} · ` : ''}${h.games} matches${h.placed ? ` · reward: ${esc(seasonRewardItems(h.season, h.tier).map((it) => it.name).join(', '))}` : ''}</span></li>`).join('')
      : '<li class="muted">No earlier seasons.</li>';
  }

  // Ergebnis nach der Partie: XP-Leiste, Aufstieg, Erfolge, neue Skins, Ranked-Wertung
  renderResult(d) {
    const box = $('results-progress');
    const vic = $('victory-xp');
    if (!d) {
      box.innerHTML = '';
      vic.textContent = '';
      return;
    }
    if (d.flagged) {
      // Anti-Cheat: Diese Partie zählt für die Person nicht
      box.innerHTML = '<div class="rp-head"><b>0 XP</b><span>The anti-cheat flagged this match for you, so it does not count (no XP, leaderboard or ranked points).</span></div>';
      vic.textContent = '';
      return;
    }
    const total = d.xp.total + (d.achievementXp || 0) + (d.questXp || 0);
    const parts = d.xp.parts.map((x) => `<li><span>${esc(x.label)}</span><b>+${num(x.xp)}</b></li>`).join('')
      + (d.achievementXp ? `<li class="ach"><span>Achievements</span><b>+${num(d.achievementXp)}</b></li>` : '')
      + (d.questXp ? `<li class="ach"><span>Quests</span><b>+${num(d.questXp)}</b></li>` : '');
    let head;
    if (d.guest) {
      head = `<div class="rp-head"><b>+${num(total)} XP</b><span>Guests do not keep XP. <a href="#" id="rp-signin">Sign in</a> to level up and unlock skins.</span></div>`;
    } else if (d.level) {
      const lv = d.level;
      const up = d.levelBefore && lv.level > d.levelBefore;
      head = `<div class="rp-head${up ? ' up' : ''}"><b>+${num(total)} XP</b><span>${up ? `Level up! ${d.levelBefore} → <em>${lv.level}</em>` : `Level ${lv.level}`}</span></div>`
        + `<div class="rp-bar"><i style="width:${lv.max ? 100 : (lv.into / lv.need) * 100}%"></i><small>${lv.max ? 'Max level' : `${num(lv.into)} / ${num(lv.need)} XP`}</small></div>`;
    } else {
      head = `<div class="rp-head"><b>+${num(total)} XP</b><span>Progress could not be saved this time.</span></div>`;
    }
    const ach = (d.achievements || []).map((id) => achievementById(id)).filter(Boolean)
      .map((a) => `<li class="rp-ach">★ <b>${esc(a.name)}</b> <span>${esc(a.desc)}</span></li>`).join('');
    const skins = (d.skins || []).map((id) => skinById(id)).filter(Boolean)
      .map((s) => `<li class="rp-skin">🎨 New skin: <b>${esc(s.name)}</b> <span>(${s.id.startsWith('c-') ? 'character' : 'weapon'})</span></li>`).join('');
    const rk = d.ranked ? rankedBlock(d.ranked) : '';
    const pass = d.pass ? passBlock(d.pass) : '';
    box.innerHTML = `${head}${rk}${pass}<ul class="rp-parts">${parts}</ul>${questBlock(d)}${ach || skins ? `<ul class="rp-new">${ach}${skins}</ul>` : ''}`;
    $('rp-signin')?.addEventListener('click', (e) => {
      e.preventDefault();
      this.onSignIn?.();
    });
    const lvText = !d.guest && d.level ? ` · Level ${d.level.level}${d.levelBefore && d.level.level > d.levelBefore ? ' ▲' : ''}` : '';
    const rkText = !d.ranked ? '' : d.ranked.placementGame
      ? ` · Placement ${d.ranked.placementGame}/${d.ranked.placementGames}${d.ranked.placed ? ` → ${tierFor(d.ranked.after).name}` : ''}`
      : ` · Ranked ${d.ranked.delta >= 0 ? '+' : ''}${d.ranked.delta} RP`;
    const passText = d.pass && d.pass.tier.tier > d.pass.tierBefore ? ` · Pass tier ${d.pass.tier.tier}` : '';
    vic.textContent = `+${num(total)} XP${lvText}${rkText}${passText}`;
  }
}

// Ranked-Ergebnis: Einsatz, Punkte für Platz und Ausschaltungen, Summe und neue Stufe
const PLACE_NAMES = { win: 'Victory', top3: 'Top 3', top10: 'Top 10', half: 'Top half' };
function rankedBlock(r) {
  const sign = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '±0');
  if (r.placementGame) {
    const place = r.placementId ? PLACE_NAMES[r.placementId] || 'Placement' : 'Placement';
    const parts = `${place} <b>${sign(r.placement)}</b> · Eliminations ×${r.kills} <b>${sign(r.killPoints)}</b>`;
    if (r.placed) {
      return `<div class="rp-ranked placed"><span>Ranked S${r.season}</span>${tierBadge(r.after)}<em>Placed in ${tierFor(r.after).name}!</em></div>`
        + `<p class="rp-ranked-parts">Placement match ${r.placementGame}/${r.placementGames} · ${parts}</p>`;
    }
    return `<div class="rp-ranked"><span>Ranked S${r.season}</span>${placementBadge(r.placementGame)}<b>Placement ${r.placementGame}/${r.placementGames}</b></div>`
      + `<p class="rp-ranked-parts">${parts} · your rank is revealed after match ${r.placementGames}</p>`;
  }
  const order = (id) => TIERS.findIndex((x) => x.id === id);
  const change = r.tierAfter !== r.tierBefore ? `<em>${order(r.tierAfter) > order(r.tierBefore) ? 'Promoted!' : 'Demoted'}</em>` : '';
  const head = `<div class="rp-ranked"><span>Ranked S${r.season}</span>${tierBadge(r.after)}<b class="${r.delta >= 0 ? 'plus' : 'minus'}">${sign(r.delta)} RP</b>${change}</div>`;
  if (r.entry == null) return head; // ältere Antwort ohne Aufschlüsselung
  const place = r.placementId ? `${PLACE_NAMES[r.placementId] || 'Placement'}${r.placementId === 'top3' || r.placementId === 'top10' || r.placementId === 'half' ? ` (≤ #${r.cutoff})` : ''}` : 'Placement';
  const parts = [`Entry <b class="minus">${sign(-r.entry)}</b>`, `${place} <b>${sign(r.placement)}</b>`, `Eliminations ×${r.kills} <b>${sign(r.killPoints)}</b>`];
  return `${head}<p class="rp-ranked-parts">${parts.join(' · ')}</p>`;
}

// Battle Pass nach der Partie: XP, neue Stufe, freigeschaltete Belohnungen
function passBlock(p) {
  const t = p.tier;
  const up = t.tier > p.tierBefore;
  const items = (p.rewards || []).map((id) => seasonItem(id)).filter(Boolean);
  const list = items.length
    ? `<ul class="rp-new rp-pass-new">${items.map((it) => `<li class="rp-skin">${KIND_ICON[it.kind]} Tier ${it.tier}: <b>${esc(it.name)}</b> <span>(${KIND_NAME[it.kind].toLowerCase()})</span></li>`).join('')}</ul>`
    : '';
  return `<div class="rp-pass${up ? ' up' : ''}"><span>Battle Pass</span><b>+${num(p.gained)} XP</b>`
    + `<em>${up ? `Tier ${p.tierBefore} → ${t.tier}` : `Tier ${t.tier}/${PASS_TIERS}`}</em>`
    + `<i style="--w:${t.max ? 100 : (t.into / t.need) * 100}%"></i></div>${list}`;
}
