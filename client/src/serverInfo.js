// Server-Infos im Spiel (1.54.0):
// - Region und Ping im Menü (neben „Online“), bei mehreren Regionen eine Auswahl mit Ping je Region
// - Hinweis des Betreibers (Wartung usw.) als Streifen im Menü
// - Durchsagen an alle als Banner (Menü und Partie)
// - Sperre: klare Meldung statt stiller Trennung
import { pingQuality, robustPing } from '../../shared/regions.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function banText(info) {
  const until = info?.until
    ? `until ${new Date(info.until).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`
    : 'permanently';
  return `You are banned ${until}. Reason: ${info?.reason || 'not given'}`;
}

// Ping zu einer anderen Region (GET <url>/api/ping, 3 Messungen)
async function pingUrl(url) {
  const samples = [];
  for (let i = 0; i < 3; i++) {
    const t0 = performance.now();
    try {
      const res = await fetch(`${url}/api/ping`, { cache: 'no-store', mode: 'cors', credentials: 'omit' });
      if (res.ok) {
        await res.json();
        samples.push(performance.now() - t0);
      }
    } catch {
      /* nicht erreichbar */
    }
  }
  return robustPing(samples);
}

export class ServerInfo {
  constructor({ net, isMenu, onBanned, onEventsChanged }) {
    this.net = net;
    this.isMenu = isMenu;
    this.region = null;
    this.regions = [];
    this.ping = null;
    this.banned = null;
    this.chip = $('region-chip');
    this.pop = $('region-pop');
    this.chip.addEventListener('click', () => this.toggleRegions());
    document.addEventListener('click', (e) => {
      if (!this.pop.hidden && !this.pop.contains(e.target) && e.target !== this.chip && !this.chip.contains(e.target)) this.pop.hidden = true;
    });
    net.on('announcement', (a) => this.announce(a?.text));
    net.on('serverNotice', (n) => this.renderNotice(n));
    net.on('eventsChanged', () => onEventsChanged?.());
    net.on('banned', (info) => {
      this.banned = info;
      onBanned?.(banText(info));
    });
    net.on('connect', () => this.measure());
    this.load();
    setInterval(() => {
      if (this.isMenu() && !document.hidden) this.measure();
    }, 15000);
    setInterval(() => {
      if (this.isMenu() && !document.hidden) this.loadStatus();
    }, 120000);
  }

  async load() {
    try {
      const res = await fetch('/api/regions', { cache: 'no-store' });
      const data = await res.json();
      this.regions = data.regions || [];
      this.region = this.regions.find((r) => r.self) || null;
    } catch {
      /* ältere Server: keine Regionen */
    }
    this.chip.classList.toggle('multi', this.regions.length > 1);
    this.renderChip();
    this.loadStatus();
  }

  async loadStatus() {
    try {
      const res = await fetch('/api/status', { cache: 'no-store' });
      const data = await res.json();
      this.renderNotice(data.notice || null);
    } catch {
      /* Hinweis bleibt */
    }
  }

  async measure() {
    const samples = [];
    for (let i = 0; i < 3; i++) {
      const ms = await this.net.ping();
      if (ms !== null) samples.push(ms);
    }
    this.ping = robustPing(samples);
    this.renderChip();
  }

  renderChip() {
    const name = this.region?.name;
    this.chip.hidden = !name;
    if (!name) return;
    const q = pingQuality(this.ping);
    this.chip.className = `region-chip ping-${q}${this.regions.length > 1 ? ' multi' : ''}`;
    this.chip.innerHTML = `<span>${esc(name)}</span><b>${this.ping === null ? '…' : `${this.ping} ms`}</b>`;
    this.chip.title = this.regions.length > 1 ? 'Your ping to this server. Click to see other regions.' : 'Your ping to this server';
  }

  async toggleRegions() {
    if (this.regions.length < 2) return;
    if (!this.pop.hidden) {
      this.pop.hidden = true;
      return;
    }
    this.pop.hidden = false;
    const list = this.regions;
    this.pop.innerHTML = `<h3>Region</h3><ul>${list.map((r) => `
      <li data-id="${esc(r.id)}"><span>${esc(r.name)}</span><b class="rp">…</b>
      ${r.self ? '<em>you are here</em>' : `<a href="${esc(r.url)}/" rel="noopener">Switch</a>`}</li>`).join('')}</ul>
      <p>Accounts, friends and the leaderboard belong to each region.</p>`;
    await Promise.all(list.map(async (r) => {
      const ms = r.self ? this.ping : await pingUrl(r.url);
      const el = this.pop.querySelector(`li[data-id="${CSS.escape(r.id)}"] .rp`);
      if (!el) return;
      el.textContent = ms === null ? 'offline' : `${ms} ms`;
      el.className = `rp ping-${pingQuality(ms)}`;
    }));
  }

  renderNotice(n) {
    const el = $('server-notice');
    if (!n?.text) {
      el.hidden = true;
      return;
    }
    el.hidden = false;
    el.className = `server-notice ${n.level || 'info'}`;
    el.innerHTML = `<b>${n.level === 'maintenance' ? 'Maintenance' : n.level === 'warning' ? 'Notice' : 'Info'}</b> ${esc(n.text)} <a href="/status/" target="_blank" rel="noopener">Server status</a>`;
  }

  announce(text) {
    if (!text) return;
    const el = $('announce');
    el.innerHTML = `<b>Announcement</b>${esc(text)}`;
    el.classList.add('show');
    clearTimeout(this.announceTimer);
    this.announceTimer = setTimeout(() => el.classList.remove('show'), 10000);
  }
}
