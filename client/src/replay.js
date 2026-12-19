// Replays (1.49.0): ganze Partie laden, abspielen (Tempo, Springen, Figur folgen, freie Kamera) und teilen.
// Die Aufnahme enthält Snapshots im selben Format wie das Spiel ('state'), nur mit allen Figuren. Das Spiel
// (game.js) zeichnet sie wie beim Zuschauen; dieses Modul füttert die Snapshots im Takt der Wiedergabezeit.
import { ReplayDecoder, REPLAY_ID, formatReplayTime } from '../../shared/replay.js';
import { getMap } from '../../shared/maps.js';
import { teamModeName } from '../../shared/teams.js';
import { clipQuery } from '../../shared/clips.js';

const LEAD = 0.12; // s: Bilder so weit im Voraus einspielen (Überblendung braucht das nächste Bild)
export const SPEEDS = [0.25, 0.5, 1, 2, 4, 8];
const LOCAL_LIST = 'kumo.replays'; // zuletzt gespielte Replays dieses Browsers (auch für Gäste)
const LOCAL_MAX = 25;

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// ---------- Laden ----------

/** Replay-ID aus einer ID, einem Link (…?replay=ID) oder null */
export function parseReplayRef(text) {
  const t = String(text || '').trim();
  if (REPLAY_ID.test(t)) return t;
  const m = /[?&#]replay=([A-Za-z0-9]{12})\b/.exec(t);
  return m ? m[1] : null;
}

export function replayLink(id) {
  return `${location.origin}${location.pathname}?replay=${id}`;
}

// gzip-Bytes → Zeilen → { header, entries, end }
export async function parseReplayBytes(stream) {
  const text = await new Response(stream.pipeThrough(new DecompressionStream('gzip'))).text();
  return parseReplayText(text);
}

export function parseReplayText(text) {
  const lines = text.split('\n');
  let header = null;
  let end = null;
  const entries = []; // { t, f } oder { t, e, d }
  let tms = 0;
  for (const line of lines) {
    if (!line) continue;
    const o = JSON.parse(line);
    if (o.start) header = o;
    else if (o.f) {
      tms += o.f.t;
      entries.push({ t: tms / 1000, f: o.f });
    } else if (o.e) entries.push({ t: o.t, e: o.e, d: o.d });
    else if (o.end) end = o.end;
  }
  if (!header || !entries.length) throw new Error('This file is not a Kumo Royale replay.');
  return { header, entries, end };
}

export async function fetchReplay(id) {
  const res = await fetch(`/api/replays/${encodeURIComponent(id)}`);
  if (!res.ok) {
    let msg = 'Replay not found. It may have expired (replays are kept for 14 days).';
    try {
      msg = (await res.json()).error || msg;
    } catch { /* kein JSON */ }
    throw new Error(msg);
  }
  return parseReplayBytes(res.body);
}

// Im Browser gemerkte Replays (neueste zuerst)
export function localReplays() {
  try {
    const list = JSON.parse(localStorage.getItem(LOCAL_LIST) || '[]');
    return Array.isArray(list) ? list.filter((r) => r && REPLAY_ID.test(r.id)) : [];
  } catch {
    return [];
  }
}

export function rememberReplay(info) {
  if (!info || !REPLAY_ID.test(info.id)) return;
  const list = [info, ...localReplays().filter((r) => r.id !== info.id)].slice(0, LOCAL_MAX);
  localStorage.setItem(LOCAL_LIST, JSON.stringify(list));
}

// data-Attribute eines Highlight-Knopfs
function clipData(c) {
  return `data-from="${Number(c.from)}" data-to="${Number(c.to)}" data-pov="${Number(c.pov) || ''}"`;
}

// ---------- Wiedergabe ----------

export class ReplayPlayer {
  constructor({ game, hud, data, id }) {
    this.game = game;
    this.hud = hud;
    this.data = data;
    this.id = id;
    this.entries = data.entries;
    const frames = this.entries.filter((e) => e.f);
    this.t0 = frames[0].t;
    this.duration = frames[frames.length - 1].t;
    this.decoder = new ReplayDecoder();
    this.speed = 1;
    this.paused = false;
    this.free = false; // freie Kamera
    this.freeCam = { x: 0, y: 60, z: 0, yaw: 0, pitch: -0.4 };
    this.ended = false;
    this.listeners = [];
    this.followDeadT = 0;
    // Ausschaltungen für die Zeitleiste
    this.kills = this.entries.filter((e) => e.e === 'feed' && !e.d?.down).map((e) => ({ t: e.t, d: e.d }));
    this.clip = null; // Highlight (1.53.0): { from, to, pov } – Wiedergabe hält am Ende an
    this.clipDone = false;
  }

  // Nur den Ausschnitt zeigen: an den Anfang springen, der Figur folgen
  setClip(clip) {
    if (!clip) {
      this.clip = null;
      this.clipDone = false;
      this.emit();
      return;
    }
    const from = Math.max(this.t0, Math.min(this.duration - 1, clip.from));
    const to = Math.max(from + 1, Math.min(this.duration, clip.to));
    this.clip = { ...clip, from, to };
    this.clipDone = false;
    this.paused = false;
    this.free = false;
    this.seek(from);
    if (clip.pov && this.game.players.get(clip.pov)) this.follow(clip.pov);
  }

  get playing() {
    return !this.paused && !this.ended;
  }

  // Partie aufbauen und auf Anfang stellen
  restart() {
    const start = { ...this.data.header.start, you: 0, ranked: false, stake: null };
    this.game.start(start);
    this.game.replay = this;
    this.game.myAlive = false;
    this.game.input.enabled = true;
    this.hud.reset();
    this.decoder.reset();
    this.idx = 0;
    this.frameNo = 0;
    this.playT = this.t0;
    this.ended = false;
    this.finale = false;
    if (this.game.spectateId == null) this.game.spectateId = this.defaultFollow();
  }

  // Wem zu Beginn folgen: erste Person (kein Bot), sonst Gewinner
  defaultFollow() {
    const players = this.data.header.start.players;
    const human = players.find((p) => !p.bot);
    return (human || players[0])?.id ?? null;
  }

  begin() {
    this.restart();
    this.feedUntil(this.t0 + LEAD, false);
    this.emit();
  }

  on(fn) {
    this.listeners.push(fn);
  }

  emit() {
    for (const fn of this.listeners) fn(this);
  }

  // Einträge bis Zeit t einspielen. quiet = schnelles Vorspulen (keine Effekte, kein Killfeed)
  feedUntil(t, quiet) {
    const G = this.game;
    G.fastForward = quiet;
    try {
      while (this.idx < this.entries.length && this.entries[this.idx].t <= t) {
        const e = this.entries[this.idx++];
        if (e.f) {
          this.frameNo++;
          G.onState(this.decoder.decode(e.f), null);
        } else this.event(e, quiet);
      }
    } finally {
      G.fastForward = false;
    }
  }

  event(e, quiet) {
    const G = this.game;
    if (e.e === 'feed') {
      G.onFeed(e.d);
      if (!quiet) this.hud.addFeed(e.d, -1, G.mates);
    } else if (e.e === 'finale') {
      this.finale = true;
      G.onFinale(e.d);
      if (!quiet) this.hud.center(e.d.team?.length > 1 ? `${e.d.winner.name}’s team wins!` : `${e.d.winner.name} wins!`, '', 3000);
    } else if (e.e === 'matchEnd') {
      this.result = e.d;
    }
  }

  update(dt) {
    if (this.playing) {
      const stop = this.clip ? this.clip.to : this.duration;
      this.playT = Math.min(stop, this.playT + dt * this.speed);
      this.feedUntil(this.playT + LEAD, false);
      if (this.clip && this.playT >= this.clip.to) {
        this.paused = true;
        this.clipDone = true;
        this.emit();
      } else if (this.playT >= this.duration) {
        this.ended = true;
        this.emit();
      }
    }
    // Highlight: die eigene Figur bleibt im Bild, auch wenn sie kurz ausgewählt war
    if (this.clip?.pov && !this.free && this.game.spectateId !== this.clip.pov && this.game.players?.get(this.clip.pov)?.alive) {
      this.game.spectateId = this.clip.pov;
    }
    // Gefolgte Figur ausgeschieden: kurz danach zur nächsten lebenden (Killer zuerst, sonst wer am meisten hat)
    const G = this.game;
    const s = G.players?.get(G.spectateId);
    if (!s || !s.alive) {
      this.followDeadT += dt;
      if (this.followDeadT > 1.2) {
        this.followDeadT = 0;
        const next = [...G.players.values()].filter((p) => p.alive).sort((a, b) => b.kills - a.kills)[0];
        if (next) G.spectateId = next.id;
      }
    } else this.followDeadT = 0;
  }

  // Zur Zeit t springen (rückwärts: Partie neu aufbauen, dann vorspulen ab dem letzten Zwischenstand)
  seek(t) {
    t = Math.max(this.t0, Math.min(this.duration, t));
    const follow = this.game.spectateId;
    const freeCam = { ...this.freeCam };
    // Rückwärts: Partie neu aufbauen. Beute, Kisten, Holzdeckung und Fahrzeuge entstehen aus den Änderungen
    // seit dem Start, darum wird ohne Effekte bis t vorgespult (dauert auch bei 10 Minuten nur Bruchteile einer Sekunde).
    if (t < this.playT - 0.01) this.restart();
    this.feedUntil(t + LEAD, true);
    this.playT = t;
    this.ended = t >= this.duration;
    if (follow != null && this.game.players.get(follow)) this.game.spectateId = follow;
    this.freeCam = freeCam;
    this.game.snapToCamera?.();
    this.emit();
  }

  setSpeed(v) {
    this.speed = v;
    this.emit();
  }

  togglePause() {
    if (this.clip && this.clipDone) {
      // Highlight vorbei: noch einmal von vorn
      this.setClip(this.clip);
      return;
    }
    if (this.ended) {
      this.seek(this.t0);
      this.paused = false;
      this.ended = false;
    } else this.paused = !this.paused;
    this.emit();
  }

  follow(id) {
    this.game.spectateId = id;
    this.followDeadT = 0;
    this.emit();
  }

  setFree(on) {
    this.free = on;
    if (on) {
      // Freie Kamera startet dort, wo die Kamera gerade ist
      const c = this.game.camera;
      this.freeCam = { x: c.position.x, y: c.position.y, z: c.position.z, yaw: this.game.input.yaw, pitch: this.game.input.pitch };
      const s = this.game.players.get(this.game.spectateId);
      if (s) {
        this.game.input.yaw = s.yaw;
        this.game.input.pitch = s.pitch || 0;
      }
    }
    this.emit();
  }
}

// ---------- Oberfläche ----------

/**
 * Replays-Dialog im Menü, Knöpfe im Ergebnis, Wiedergabe-Leiste.
 * enter(player) / exit() kümmern sich in main.js um Bildschirme und Phase.
 */
export class ReplayUi {
  constructor({ game, hud, input, toast, enter, exit, isSignedIn, sfx = null }) {
    this.game = game;
    this.sfx = sfx; // Ton für das Highlight-Video
    this.recorder = null;
    this.hud = hud;
    this.input = input;
    this.toast = toast;
    this.enterCb = enter;
    this.exitCb = exit;
    this.isSignedIn = isSignedIn;
    this.player = null;
    this.loading = false;
    this.bar = $('replay-bar');
    this.dialog = $('replays');
    this.setupBar();
    this.setupDialog();
  }

  // ----- Dialog im Menü -----

  setupDialog() {
    const form = $('replay-open');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const id = parseReplayRef($('replay-ref').value);
      if (!id) {
        this.say('Paste a replay link or its 12-character code.');
        return;
      }
      this.open(id);
    });
    $('replay-file').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      this.say('Loading file …');
      try {
        const data = await parseReplayBytes(file.stream());
        this.start(data, data.header.id || null);
      } catch (err) {
        this.say(err.message || 'Could not read the file.');
      }
    });
    this.dialog.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-replay]');
      if (!b) return;
      const id = b.dataset.replay;
      const clip = b.dataset.from ? { from: Number(b.dataset.from), to: Number(b.dataset.to), pov: Number(b.dataset.pov) || null } : null;
      if (b.dataset.act === 'watch') this.open(id);
      else if (b.dataset.act === 'link') this.copyLink(id);
      else if (b.dataset.act === 'clip') this.open(id, clip);
      else if (b.dataset.act === 'cliplink') this.copyClipLink(id, clip);
      else if (b.dataset.act === 'clipsave') this.open(id, clip, { record: true });
    });
    document.querySelector('[data-dialog="replays"]')?.addEventListener('click', () => this.refreshList());
  }

  say(text) {
    $('replay-note').textContent = text;
  }

  async refreshList() {
    this.say('');
    const list = $('replay-list');
    const local = localReplays();
    let mine = [];
    let signedIn = false;
    try {
      const res = await fetch('/api/replays/mine', { credentials: 'same-origin' });
      const j = await res.json();
      mine = j.replays || [];
      signedIn = !!j.signedIn;
    } catch { /* offline: nur lokale Liste */ }
    let lastClip = null;
    try {
      const res = await fetch('/api/replays/mine', { credentials: 'same-origin' });
      lastClip = (await res.json()).lastClip || null;
    } catch { /* nur lokal */ }
    const byId = new Map();
    for (const r of mine) byId.set(r.id, { ...r, createdAt: r.createdAt, clip: r.clipFrom != null ? { from: r.clipFrom, to: r.clipTo, pov: r.pov } : null });
    for (const r of local) if (!byId.has(r.id)) byId.set(r.id, r);
    else if (r.clip && !byId.get(r.id).clip) byId.get(r.id).clip = r.clip;
    // Highlight der letzten Siegpartie (Konto oder dieser Browser)
    if (!lastClip) {
      const won = [...byId.values()].filter((r) => r.clip).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0];
      if (won) lastClip = { id: won.id, createdAt: won.createdAt, map: won.map, kills: won.kills, from: won.clip.from, to: won.clip.to, pov: won.clip.pov };
    }
    this.renderLastClip(lastClip);
    const rows = [...byId.values()].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 30);
    $('replay-hint').textContent = signedIn
      ? 'Your matches of the last 14 days, plus replays opened in this browser.'
      : 'Replays of matches played in this browser. Sign in to find your replays on every device.';
    if (!rows.length) {
      list.innerHTML = '<li class="muted">No replays yet. Every match is recorded: after it ends, press “Watch replay”.</li>';
      return;
    }
    list.innerHTML = rows.map((r) => {
      const map = getMap(r.map)?.name || r.map || '';
      const when = r.createdAt ? new Date(r.createdAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }) : '';
      const mode = `${r.mode === 'single' ? 'Solo vs AI' : 'Multiplayer'}${r.teamSize > 1 ? ` · ${teamModeName(r.teamSize)}` : ''}`;
      const place = r.place ? ` · you: #${r.place}, ${r.kills} elim.` : '';
      return `<li><div><b>${esc(map)}</b> <span class="muted">${esc(when)}</span><br><small>${esc(mode)} · ${formatReplayTime(r.duration || 0)}${r.winner ? ` · winner ${esc(r.winner)}` : ''}${esc(place)}</small></div>`
        + `<span class="replay-acts">${r.clip ? `<button type="button" class="small-btn" data-act="clip" data-replay="${r.id}" ${clipData(r.clip)} title="Watch the highlight of this win">🎬</button>` : ''}<button type="button" class="small-btn" data-act="watch" data-replay="${r.id}">Watch</button>`
        + `<button type="button" class="small-btn" data-act="link" data-replay="${r.id}" title="Copy link">Copy link</button></span></li>`;
    }).join('');
  }

  // Karte „Your last win“ oben im Dialog
  renderLastClip(c) {
    const box = $('replay-clip');
    box.hidden = !c;
    if (!c) return;
    const map = getMap(c.map)?.name || '';
    const when = c.createdAt ? new Date(c.createdAt).toLocaleDateString([], { dateStyle: 'medium' }) : '';
    const len = Math.round(c.to - c.from);
    box.innerHTML = `<div><b>🎬 Your last win</b> <span class="muted">${esc(map)} · ${esc(when)} · ${len} s highlight${c.kills ? ` · ${c.kills} elim.` : ''}</span></div>`
      + `<span class="replay-acts"><button type="button" class="small-btn" data-act="clip" data-replay="${c.id}" ${clipData(c)}>Watch</button>`
      + `<button type="button" class="small-btn" data-act="cliplink" data-replay="${c.id}" ${clipData(c)}>Copy link</button>`
      + `<button type="button" class="small-btn" data-act="clipsave" data-replay="${c.id}" ${clipData(c)}>Save video</button></span>`;
  }

  async copyClipLink(id, clip) {
    const link = `${replayLink(id)}&${clipQuery(clip)}`;
    try {
      await navigator.clipboard.writeText(link);
      this.toast('Highlight link copied. Anyone with the link can watch it in the browser.');
    } catch {
      window.prompt('Copy this link:', link);
    }
  }

  async copyLink(id) {
    const link = replayLink(id);
    try {
      await navigator.clipboard.writeText(link);
      this.toast('Replay link copied. Anyone with the link can watch it.');
    } catch {
      window.prompt('Copy this link:', link);
    }
  }

  // Laden über die ID (Menü, Ergebnis, Link). clip: nur den Highlight-Ausschnitt zeigen; record: als Video speichern
  async open(id, clip = null, opts = {}) {
    if (this.loading) return;
    if (this.player && this.player.id === id) {
      // Schon geladen: nur Ausschnitt umstellen
      this.player.setClip(clip);
      this.renderClip();
      if (opts.record) this.record();
      return;
    }
    this.loading = true;
    this.say('Loading replay …');
    $('replay-loading')?.classList.remove('hidden');
    try {
      const data = await fetchReplay(id);
      this.start(data, id);
      if (clip) {
        this.player.setClip(clip);
        this.renderClip();
        if (opts.record) this.record();
      }
    } catch (err) {
      this.say(err.message);
      this.toast(err.message);
    } finally {
      this.loading = false;
      $('replay-loading')?.classList.add('hidden');
    }
  }

  start(data, id) {
    if (this.dialog.open) this.dialog.close();
    const h = data.header;
    if (id) {
      rememberReplay({
        id, createdAt: h.createdAt, map: h.start.map, mode: h.start.mode, teamSize: h.start.team || 1,
        duration: Math.round(data.end?.duration || data.entries[data.entries.length - 1].t), winner: data.end?.winner || null,
      });
    }
    this.enterCb();
    this.player = new ReplayPlayer({ game: this.game, hud: this.hud, data, id });
    this.player.on(() => this.renderBar());
    this.player.begin();
    this.renderClip(); // ruft buildTimeline
    this.renderPlayers(true);
    const map = getMap(h.start.map)?.name || h.start.map;
    $('replay-title').textContent = `${map} · ${h.start.mode === 'single' ? 'Solo vs AI' : 'Multiplayer'}${h.start.team > 1 ? ` · ${teamModeName(h.start.team)}` : ''}`;
    $('replay-date').textContent = h.createdAt ? new Date(h.createdAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '';
    $('replay-share').hidden = !id;
    $('replay-download').hidden = !id;
    this.bar.classList.remove('hidden');
    this.renderBar();
    this.timer = setInterval(() => {
      this.renderBar();
      this.renderPlayers(false);
    }, 250);
  }

  exit() {
    if (!this.player) return;
    this.stopRecording(false);
    clearInterval(this.timer);
    this.player = null;
    this.game.replay = null;
    this.bar.classList.add('hidden');
    this.exitCb();
  }

  // ----- Leiste -----

  setupBar() {
    const P = () => this.player;
    $('replay-play').addEventListener('click', () => P()?.togglePause());
    $('replay-back').addEventListener('click', () => P() && this.seek(P().playT - 10));
    $('replay-fwd').addEventListener('click', () => P() && this.seek(P().playT + 10));
    const speed = $('replay-speed');
    speed.innerHTML = SPEEDS.map((s) => `<option value="${s}"${s === 1 ? ' selected' : ''}>${s}×</option>`).join('');
    speed.addEventListener('change', () => P()?.setSpeed(Number(speed.value)));
    const tl = $('replay-time');
    tl.addEventListener('input', () => {
      if (!P()) return;
      this.scrubbing = true;
      $('replay-clock').textContent = `${formatReplayTime(Number(tl.value))} / ${formatReplayTime(P().duration)}`;
    });
    tl.addEventListener('change', () => {
      this.scrubbing = false;
      if (P()) this.seek(Number(tl.value));
    });
    $('replay-follow').addEventListener('change', (e) => {
      const id = Number(e.target.value);
      if (P() && id) {
        P().setFree(false);
        P().follow(id);
      }
    });
    $('replay-free').addEventListener('click', () => {
      if (!P()) return;
      P().setFree(!P().free);
      if (P().free) this.input.requestLock();
    });
    $('replay-share').addEventListener('click', () => P()?.id && this.copyLink(P().id));
    $('replay-download').addEventListener('click', () => {
      if (!P()?.id) return;
      const a = document.createElement('a');
      a.href = `/api/replays/${P().id}`;
      a.download = `kumo-replay-${P().id}.kr.gz`;
      a.click();
    });
    $('replay-exit').addEventListener('click', () => this.exit());
    // Highlight (1.53.0)
    $('replay-clip-full').addEventListener('click', () => {
      P()?.setClip(null);
      this.renderClip();
    });
    $('replay-clip-share').addEventListener('click', () => P()?.clip && this.copyClipLink(P().id, P().clip));
    $('replay-clip-save').addEventListener('click', () => P()?.clip && this.record());
    $('clip-rec-stop').addEventListener('click', () => this.stopRecording(false));
    // Tastatur: Leertaste/K Pause, ←/→ 5 s, ↑/↓ Tempo, F freie Kamera, N nächste Figur
    window.addEventListener('keydown', (e) => {
      const p = P();
      if (!p || e.target?.closest?.('input[type="text"], textarea')) return;
      const locked = this.input.locked;
      let used = true;
      if (e.code === 'KeyK' || (e.code === 'Space' && !locked)) p.togglePause();
      else if (e.code === 'ArrowLeft' && !locked) this.seek(p.playT - 5);
      else if (e.code === 'ArrowRight' && !locked) this.seek(p.playT + 5);
      else if (e.code === 'ArrowUp' && !locked) this.stepSpeed(1);
      else if (e.code === 'ArrowDown' && !locked) this.stepSpeed(-1);
      else if (e.code === 'KeyF') $('replay-free').click();
      else if (e.code === 'KeyN') {
        p.setFree(false);
        this.game.nextSpectate();
        p.emit();
      } else used = false;
      if (used) e.preventDefault();
    }, true);
    // Klick ins Bild bei freier Kamera: Maus einfangen
    this.game.renderer.domElement.addEventListener('click', () => {
      if (this.player?.free && !this.input.locked) this.input.requestLock();
    });
  }

  // Springen; rückwärts baut die Partie neu auf (kurz „Loading“ zeigen, damit es nicht hängt)
  seek(t) {
    const p = this.player;
    if (!p || this.seeking) return;
    if (t >= p.playT - 0.01) {
      p.seek(t);
      return;
    }
    this.seeking = true;
    $('replay-loading').classList.remove('hidden');
    setTimeout(() => {
      try {
        if (this.player === p) p.seek(t);
      } finally {
        this.seeking = false;
        $('replay-loading').classList.add('hidden');
      }
    }, 30);
  }

  stepSpeed(d) {
    const p = this.player;
    const i = Math.max(0, Math.min(SPEEDS.length - 1, SPEEDS.indexOf(p.speed) + d));
    p.setSpeed(SPEEDS[i]);
    $('replay-speed').value = String(SPEEDS[i]);
  }

  buildTimeline() {
    const p = this.player;
    const tl = $('replay-time');
    tl.min = String(p.t0);
    tl.max = String(p.duration);
    tl.step = '0.1';
    // Ausschaltungen als Striche über der Zeitleiste
    const ticks = $('replay-ticks');
    const span = Math.max(1, p.duration - p.t0);
    const c = p.clip;
    const range = c ? `<b class="clip-range" style="left:${(((c.from - p.t0) / span) * 100).toFixed(2)}%;width:${(((c.to - c.from) / span) * 100).toFixed(2)}%"></b>` : '';
    ticks.innerHTML = range + p.kills.map((k) => `<i style="left:${(((k.t - p.t0) / span) * 100).toFixed(2)}%" title="${esc(k.d.killer || k.d.cause)} → ${esc(k.d.victim)}"></i>`).join('');
  }

  // Leiste im Highlight-Modus: Abzeichen, Ausschnitt auf der Zeitleiste, Knöpfe
  renderClip() {
    const p = this.player;
    const c = p?.clip;
    $('replay-badge').textContent = c ? 'HIGHLIGHT' : 'REPLAY';
    $('replay-badge').classList.toggle('clip', !!c);
    $('replay-clipline').hidden = !c;
    if (c) {
      const who = p.game.players?.get(c.pov)?.name;
      $('replay-clipinfo').textContent = `${Math.round(c.to - c.from)} s${who ? ` · ${who}` : ''} · ${formatReplayTime(c.from - p.t0)}–${formatReplayTime(c.to - p.t0)}`;
    }
    $('replay-clip-share').hidden = !p?.id;
    this.buildTimeline();
  }

  // ----- Highlight als Video speichern (MediaRecorder, im Browser) -----

  record() {
    const p = this.player;
    if (!p?.clip || this.recorder) return;
    const canvas = this.game.renderer.domElement;
    const types = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
    const mime = typeof MediaRecorder !== 'undefined' ? types.find((t) => MediaRecorder.isTypeSupported?.(t)) : null;
    if (!canvas.captureStream || !mime) {
      this.toast('This browser cannot record videos. Use “Copy highlight link” to share the highlight instead.');
      return;
    }
    const stream = canvas.captureStream(30);
    // Ton der Wiedergabe mit aufnehmen (falls die Tonausgabe schon läuft)
    let tap = null;
    const sfx = this.sfx;
    try {
      sfx?.ensure?.();
      if (sfx?.ctx && sfx.master) {
        tap = sfx.ctx.createMediaStreamDestination();
        sfx.master.connect(tap);
        const track = tap.stream.getAudioTracks()[0];
        if (track) stream.addTrack(track);
      }
    } catch {
      tap = null;
    }
    let rec;
    try {
      rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 });
    } catch {
      this.toast('Could not start the video recording in this browser.');
      return;
    }
    const chunks = [];
    rec.ondataavailable = (e) => {
      if (e.data?.size) chunks.push(e.data);
    };
    const id = p.id;
    this.recorder = { rec, chunks, tap, mime, save: true, id };
    rec.onstop = () => {
      const r = this.recorder;
      this.recorder = null;
      try {
        if (r?.tap) sfx.master.disconnect(r.tap);
      } catch { /* schon getrennt */ }
      for (const t of stream.getTracks()) t.stop();
      document.body.classList.remove('clip-recording');
      $('clip-rec').classList.add('hidden');
      if (!r?.save || !chunks.length) return;
      const blob = new Blob(chunks, { type: mime.split(';')[0] });
      const ext = mime.startsWith('video/mp4') ? 'mp4' : 'webm';
      const day = new Date().toISOString().slice(0, 10);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `kumo-royale-highlight-${day}-${id}.${ext}`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      this.lastVideo = { bytes: blob.size, type: blob.type, name: a.download };
      this.toast(`Highlight video saved (${(blob.size / 1048576).toFixed(1)} MB). Post it anywhere you like!`);
    };
    // Von vorn, in Echtzeit, ohne Leiste im Bild
    p.setSpeed(1);
    $('replay-speed').value = '1';
    p.setClip(p.clip);
    document.body.classList.add('clip-recording');
    $('clip-rec').classList.remove('hidden');
    rec.start(500);
    const tick = () => {
      if (this.recorder?.rec !== rec) return;
      const left = Math.max(0, Math.ceil(p.clip ? p.clip.to - p.playT : 0));
      $('clip-rec-text').textContent = `Recording highlight … ${left} s`;
      if (!p.clip || p.clipDone || this.player !== p) {
        this.stopRecording(true);
        return;
      }
      setTimeout(tick, 200);
    };
    tick();
  }

  stopRecording(save) {
    const r = this.recorder;
    if (!r) return;
    r.save = save;
    if (r.rec.state !== 'inactive') r.rec.stop();
    else r.rec.onstop?.();
  }

  renderBar() {
    const p = this.player;
    if (!p) return;
    $('replay-play').textContent = p.ended || p.clipDone ? '↺' : p.paused ? '▶' : '❚❚';
    $('replay-play').setAttribute('aria-label', p.ended ? 'Watch again' : p.paused ? 'Play' : 'Pause');
    if (!this.scrubbing) {
      $('replay-time').value = String(p.playT);
      $('replay-clock').textContent = `${formatReplayTime(p.playT - p.t0)} / ${formatReplayTime(p.duration - p.t0)}`;
    }
    $('replay-free').classList.toggle('on', p.free);
    $('replay-free').textContent = p.free ? 'Free camera: on' : 'Free camera';
    document.body.classList.toggle('replay-free', p.free);
    const s = this.game.players?.get(this.game.spectateId);
    $('replay-who').textContent = p.free ? 'Free camera · WASD/stick fly, Shift fast, Space/C up/down' : s ? `Following ${s.name}${s.bot ? ' (AI)' : ''} · ${s.kills} elim.` : '';
    if (p.ended && p.result && !this.endShown) {
      this.endShown = true;
      const w = p.result.winner;
      this.hud.center('Replay finished', w ? `${w.name}${w.bot ? ' (AI)' : ''} won` : '', 4000);
    }
    if (!p.ended) this.endShown = false;
    if (p.clipDone && !this.clipShown && !this.recorder) {
      this.clipShown = true;
      this.hud.center('Highlight finished', 'Press ↺ to watch again or “Watch full replay”', 3500);
    }
    if (!p.clipDone) this.clipShown = false;
  }

  // Auswahl, wem die Kamera folgt (Lebende zuerst, nach Ausschaltungen)
  renderPlayers(force) {
    const G = this.game;
    if (!G.players) return;
    const list = [...G.players.values()].sort((a, b) => (b.alive - a.alive) || (b.kills - a.kills) || a.name.localeCompare(b.name));
    const key = list.map((p) => `${p.id}:${p.alive ? 1 : 0}:${p.kills}`).join(',') + (this.player?.free ? 'F' : G.spectateId);
    if (!force && key === this.playerKey) return;
    this.playerKey = key;
    const sel = $('replay-follow');
    if (document.activeElement === sel) return; // nicht umbauen, während die Liste offen ist
    sel.innerHTML = `<option value="0"${this.player?.free ? ' selected' : ''} disabled>Follow …</option>`
      + list.map((p) => `<option value="${p.id}"${!this.player?.free && p.id === G.spectateId ? ' selected' : ''}${p.alive ? '' : ' class="out"'}>${esc(p.name)}${p.bot ? ' (AI)' : ''} · ${p.kills}${p.alive ? '' : ' · out'}</option>`).join('');
  }
}
