// Öffentliche Serverstatus-Daten (1.54.0): /api/status, /api/ping, /api/regions.
//
// - /api/status  Zustand dieses Servers für die Statusseite (/status) und das Menü: online, Version,
//                Spielende, Partien, Rechenzeit je Schritt, Dienste, Hinweis des Betreibers, Verlauf 24 h.
// - /api/ping    winzige Antwort für die Ping-Messung zu jeder Region (auch von anderen Regionen aus: CORS *)
// - /api/regions Liste der Regionen (REGIONS), damit das Menü und die Statusseite sie anzeigen können
//
// Bewusst ohne persönliche Daten: keine Namen, keine Adressen.
import express from 'express';
import { TICK_DT } from '../shared/constants.js';
import { EVENTS } from '../shared/events.js';

const named = (e) => (e ? { ...e, name: EVENTS[e.id]?.name || e.id } : null);

const HISTORY_EVERY_MS = 60 * 1000; // jede Minute ein Punkt
const HISTORY_POINTS = 1440; // 24 Stunden
const HISTORY_OUT = 288; // in der Antwort höchstens so viele Punkte (Höchstwerte je Gruppe)
const NOTICE_LEVELS = ['info', 'warning', 'maintenance'];
export const NOTICE_MAX = 280;

const BUDGET_MS = TICK_DT * 1000; // ein Simulationsschritt (33 ms) – mehr Rechenzeit = der Server kommt nicht mehr hinterher

// 'ok' | 'busy' | 'overloaded' aus der Rechenzeit je Schritt
export function loadLevel(tick) {
  if (!tick || !tick.samples) return 'ok';
  if (tick.p95 > BUDGET_MS * 0.8 || tick.avg > BUDGET_MS * 0.5) return 'overloaded';
  if (tick.p95 > BUDGET_MS * 0.4 || tick.avg > BUDGET_MS * 0.25) return 'busy';
  return 'ok';
}

export function sanitizeNotice(raw, now = Date.now()) {
  if (!raw || typeof raw !== 'object') return null;
  const text = typeof raw.text === 'string' ? raw.text.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, NOTICE_MAX) : '';
  if (!text) return null;
  const level = NOTICE_LEVELS.includes(raw.level) ? raw.level : 'info';
  return { text, level, at: Number.isFinite(raw.at) ? raw.at : now };
}

// Verlauf verdichten: je Gruppe der letzte Zeitpunkt und die Höchstwerte (Spitzen gehen nicht verloren)
export function compactHistory(history, max) {
  const step = Math.max(1, Math.ceil(history.length / max));
  const out = [];
  for (let i = 0; i < history.length; i += step) {
    const g = history.slice(i, i + step);
    out.push([g[g.length - 1].t, Math.max(...g.map((h) => h.online)), Math.max(...g.map((h) => h.inMatch))]);
  }
  return out;
}

export class StatusMonitor {
  /**
   * @param {object} o
   * @param {object} o.manager   RoomManager (stats, tickStats, schedule, rooms)
   * @param {object} o.db
   * @param {object} [o.io]      Socket.IO (Zahl der Verbindungen)
   * @param {object} [o.replays]
   * @param {string} o.version   Version aus package.json
   * @param {number} o.protocol
   * @param {{id,name}} o.region
   * @param {Array} o.regions    aus parseRegions()
   */
  constructor({ manager, db, io = null, replays = null, version, protocol, region, regions, now = () => Date.now() }) {
    this.manager = manager;
    this.db = db;
    this.io = io;
    this.replays = replays;
    this.version = version;
    this.protocol = protocol;
    this.region = region;
    this.regions = regions;
    this.now = now;
    this.startedAt = now();
    this.history = [];
    this.peak = { players: 0, at: null };
    this.notice = sanitizeNotice(db?.admin?.getSetting?.('notice'));
    this.cache = null;
    this.timer = null;
  }

  start() {
    this.sample();
    this.timer = setInterval(() => this.sample(), HISTORY_EVERY_MS);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  online() {
    return this.io?.engine?.clientsCount ?? 0;
  }

  // Ein Verlaufspunkt: Verbindungen, Menschen in Partien, Räume, Rechenzeit
  sample() {
    const s = this.manager.stats();
    const tick = this.manager.tickStats?.() || null;
    const point = { t: this.now(), online: this.online(), inMatch: s.humans, rooms: s.rooms, tick: tick ? tick.avg : null };
    this.history.push(point);
    if (this.history.length > HISTORY_POINTS) this.history.splice(0, this.history.length - HISTORY_POINTS);
    if (point.online > this.peak.players) this.peak = { players: point.online, at: point.t };
    return point;
  }

  setNotice(raw) {
    this.notice = sanitizeNotice(raw, this.now());
    this.db?.admin?.setSetting?.('notice', this.notice);
    this.cache = null;
    return this.notice;
  }

  // Spielerzahlen in Partien je Zustand
  rooms() {
    const out = { lobby: 0, playing: 0, ended: 0, total: 0 };
    for (const r of this.manager.rooms.values()) {
      out.total++;
      if (r.state === 'lobby' || r.state === 'countdown') out.lobby++;
      else if (r.state === 'playing') out.playing++;
      else out.ended++;
    }
    return out;
  }

  snapshot() {
    const now = this.now();
    // Höchstens alle 2 s neu rechnen (die Seite wird von vielen gleichzeitig abgefragt)
    if (this.cache && now - this.cache.at < 2000) return this.cache.data;
    const s = this.manager.stats();
    const tick = this.manager.tickStats?.() || null;
    const load = loadLevel(tick);
    const dbOk = !!this.db?.available;
    const since = new Date(now - 24 * 3600e3).toISOString();
    const counts = dbOk ? this.db.admin?.counts?.(since) : null;
    const schedule = this.manager.schedule ? this.manager.schedule(now) : null;
    const services = [
      { id: 'game', name: 'Game server', state: load === 'overloaded' ? 'degraded' : 'ok', note: load === 'ok' ? null : `Server is ${load}` },
      { id: 'matchmaking', name: 'Matchmaking', state: s.rooms >= (this.manager.config?.maxRooms ?? Infinity) ? 'degraded' : 'ok', note: s.rooms >= (this.manager.config?.maxRooms ?? Infinity) ? 'All match slots are in use' : null },
      { id: 'accounts', name: 'Accounts & leaderboard', state: dbOk ? 'ok' : 'down', note: dbOk ? null : 'Database unavailable, guests can still play' },
      { id: 'replays', name: 'Replays', state: this.replays?.enabled === false ? 'off' : dbOk ? 'ok' : 'down', note: null },
    ];
    if (this.notice?.level === 'maintenance') services[0] = { ...services[0], state: 'maintenance', note: 'Maintenance' };
    const worst = services.some((x) => x.state === 'down') ? 'down'
      : services.some((x) => x.state === 'degraded' || x.state === 'maintenance') ? 'degraded' : 'ok';
    const data = {
      ok: true,
      state: worst,
      now,
      version: this.version,
      protocol: this.protocol,
      region: this.region,
      startedAt: this.startedAt,
      uptime: Math.round((now - this.startedAt) / 1000),
      players: { online: this.online(), inMatch: s.humans, peak24h: this.peakSince(now - 24 * 3600e3) },
      rooms: this.rooms(),
      matches24h: counts ? counts.matches : null,
      tick: tick ? { ...tick, budget: Math.round(BUDGET_MS * 10) / 10, load } : null,
      services,
      notice: this.notice,
      event: schedule ? { current: named(schedule.current), next: named(schedule.next), stopped: schedule.stopped || null } : null,
      history: compactHistory(this.history, HISTORY_OUT),
      historyEvery: HISTORY_EVERY_MS,
      regions: this.regions.length,
    };
    this.cache = { at: now, data };
    return data;
  }

  peakSince(t) {
    let max = this.online();
    for (const h of this.history) if (h.t >= t && h.online > max) max = h.online;
    return max;
  }

  router() {
    const r = express.Router();
    // Öffentlich lesbar, auch von den anderen Regionen aus (Statusseite zeigt alle Server)
    const cors = (req, res, next) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'no-store');
      next();
    };
    r.get('/status', cors, (req, res) => res.json(this.snapshot()));
    r.get('/ping', cors, (req, res) => res.json({ ok: true, region: this.region.id, t: this.now() }));
    r.get('/regions', cors, (req, res) => res.json({ ok: true, self: this.region.id, regions: this.regions }));
    return r;
  }
}
