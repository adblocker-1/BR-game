// Statusseite (1.54.0). Fragt /api/status dieses Servers ab, misst den Ping und zeigt weitere Regionen.
// Eigenständig ohne Build-Schritt (liegt in client/public), damit sie auch funktioniert, wenn das Spiel nicht lädt.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const num = (n) => (n === null || n === undefined ? '–' : Number(n).toLocaleString('en-US'));

const STATE_TEXT = {
  ok: ['All systems running', 'Jump in, the servers are ready.'],
  degraded: ['Some problems', 'The game is reachable, but something is not running smoothly.'],
  maintenance: ['Maintenance', 'We are working on the server.'],
  down: ['Partial outage', 'Some parts of the game are not available right now.'],
  offline: ['Server unreachable', 'The game server does not answer. Please try again in a few minutes.'],
};
const SERVICE_TEXT = { ok: 'Running', degraded: 'Slow', maintenance: 'Maintenance', down: 'Down', off: 'Off' };
const LOAD_TEXT = { ok: 'Normal', busy: 'Busy', overloaded: 'Overloaded' };

function duration(sec) {
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h ${m % 60} min`;
  return `${Math.floor(h / 24)} days ${h % 24} h`;
}

function when(ms) {
  return new Date(ms).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' });
}

function quality(ms) {
  if (!Number.isFinite(ms)) return 'none';
  return ms < 60 ? 'good' : ms < 120 ? 'ok' : 'bad';
}

// Ping: 4 Messungen, Mittel der besseren Hälfte (die erste baut oft noch die Verbindung auf)
async function measurePing(base = '') {
  const samples = [];
  for (let i = 0; i < 4; i++) {
    const t0 = performance.now();
    try {
      const res = await fetch(`${base}/api/ping`, { cache: 'no-store', mode: base ? 'cors' : 'same-origin', credentials: 'omit' });
      if (!res.ok) continue;
      await res.json();
      samples.push(performance.now() - t0);
    } catch {
      /* nicht erreichbar */
    }
  }
  if (!samples.length) return null;
  samples.sort((a, b) => a - b);
  const half = samples.slice(0, Math.ceil(samples.length / 2));
  return Math.round(half.reduce((a, b) => a + b, 0) / half.length);
}

function pingHtml(ms) {
  return ms === null ? '<span class="ping-none">no answer</span>' : `<span class="ping-${quality(ms)}">${ms} ms</span>`;
}

function renderChart(history, every) {
  const svg = $('chart');
  const W = 640;
  const H = 140;
  const pad = { l: 28, r: 6, t: 8, b: 18 };
  if (!history || history.length < 2) {
    svg.innerHTML = `<text x="${W / 2}" y="${H / 2}" text-anchor="middle">Not enough data yet – a new point every minute</text>`;
    $('chart-cap').textContent = 'The history starts when the server starts.';
    return;
  }
  const t0 = history[0][0];
  const t1 = history[history.length - 1][0];
  const max = Math.max(4, ...history.map((h) => h[1]));
  const x = (t) => pad.l + ((t - t0) / Math.max(1, t1 - t0)) * (W - pad.l - pad.r);
  const y = (v) => H - pad.b - (v / max) * (H - pad.t - pad.b);
  const line = (i) => history.map((h, k) => `${k ? 'L' : 'M'}${x(h[0]).toFixed(1)} ${y(h[i]).toFixed(1)}`).join(' ');
  const area = `${line(1)} L${x(t1).toFixed(1)} ${y(0)} L${x(t0).toFixed(1)} ${y(0)} Z`;
  const grid = [0, 0.5, 1].map((f) => {
    const v = Math.round(max * f);
    return `<line class="grid" x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}"/><text x="${pad.l - 4}" y="${y(v) + 3}" text-anchor="end">${v}</text>`;
  }).join('');
  const hours = (t1 - t0) / 3600e3;
  svg.innerHTML = `${grid}<path class="area" d="${area}"/><path class="line" d="${line(1)}"/><path class="line2" d="${line(2)}"/>`
    + `<text x="${pad.l}" y="${H - 4}">${new Date(t0).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</text>`
    + `<text x="${W - pad.r}" y="${H - 4}" text-anchor="end">now</text>`;
  $('chart-cap').textContent = `Solid: players online · dashed: in a match · last ${hours < 1 ? `${Math.round(hours * 60)} minutes` : `${Math.round(hours)} hours`}`;
}

function render(s, ping) {
  const state = s ? (s.notice?.level === 'maintenance' ? 'maintenance' : s.state) : 'offline';
  const [title, sub] = STATE_TEXT[state] || STATE_TEXT.ok;
  $('overall').dataset.state = state;
  $('overall-text').textContent = title;
  $('overall-sub').textContent = sub;
  document.title = `${title} – Kumo Royale status`;
  const n = $('notice');
  if (s?.notice) {
    n.hidden = false;
    n.className = `notice ${s.notice.level}`;
    n.innerHTML = `<b>${esc(s.notice.level === 'maintenance' ? 'Maintenance' : s.notice.level === 'warning' ? 'Notice' : 'Info')} · ${esc(when(s.notice.at))}</b>${esc(s.notice.text)}`;
  } else n.hidden = true;
  if (!s) {
    for (const id of ['t-online', 't-match', 't-rooms', 't-24h']) $(id).textContent = '–';
    $('services').innerHTML = '';
    return;
  }
  $('t-online').textContent = num(s.players.online);
  $('t-match').textContent = num(s.players.inMatch);
  $('t-rooms').textContent = num(s.rooms.playing);
  $('t-24h').textContent = num(s.matches24h);
  renderChart(s.history, s.historyEvery);
  $('services').innerHTML = s.services.map((v) => `<li><span>${esc(v.name)}${v.note ? `<small>${esc(v.note)}</small>` : ''}</span><em class="${esc(v.state)}">${esc(SERVICE_TEXT[v.state] || v.state)}</em></li>`).join('');
  $('f-region').textContent = s.region?.name || '–';
  $('f-ping').innerHTML = ping === undefined ? 'measuring …' : pingHtml(ping);
  $('f-version').textContent = `${s.version} (protocol ${s.protocol})`;
  $('f-uptime').textContent = duration(s.uptime);
  $('f-load').textContent = s.tick ? `${LOAD_TEXT[s.tick.load] || s.tick.load} · ${s.tick.avg.toFixed(1)} ms per step (budget ${s.tick.budget} ms)` : '–';
  const ev = s.event?.current;
  $('f-event').textContent = ev
    ? `${ev.name}, until ${when(ev.end)}${ev.forced ? ' (special event)' : ''}`
    : s.event?.next ? `None right now · next: ${s.event.next.name}, ${when(s.event.next.start)}` : '–';
  $('checked').textContent = new Date().toLocaleTimeString('en-GB');
}

let last = null;
let lastPing;

async function refresh() {
  try {
    const res = await fetch('/api/status', { cache: 'no-store' });
    last = res.ok ? await res.json() : null;
  } catch {
    last = null;
  }
  render(last, lastPing);
}

async function refreshPing() {
  lastPing = await measurePing('');
  if (last) $('f-ping').innerHTML = pingHtml(lastPing);
}

async function loadRegions() {
  let list = [];
  try {
    const res = await fetch('/api/regions', { cache: 'no-store' });
    list = (await res.json()).regions || [];
  } catch {
    return;
  }
  if (list.length < 2) return;
  $('regions-box').hidden = false;
  const body = $('regions');
  body.innerHTML = list.map((r) => `<tr data-id="${esc(r.id)}"><td>${esc(r.name)}${r.self ? '<span class="here">this server</span>' : ''}</td><td class="r-state">…</td><td class="r-players">…</td><td class="r-ping">…</td><td>${r.self ? '' : `<a href="${esc(r.url)}/status/">status</a> · <a href="${esc(r.url)}/">play</a>`}</td></tr>`).join('');
  await Promise.all(list.map(async (r) => {
    const row = body.querySelector(`tr[data-id="${CSS.escape(r.id)}"]`);
    let st = null;
    try {
      const res = await fetch(`${r.url}/api/status`, { cache: 'no-store', mode: r.url ? 'cors' : 'same-origin', credentials: 'omit' });
      st = res.ok ? await res.json() : null;
    } catch {
      st = null;
    }
    row.querySelector('.r-state').textContent = st ? (STATE_TEXT[st.state]?.[0] || st.state) : 'Unreachable';
    row.querySelector('.r-players').textContent = st ? num(st.players.online) : '–';
    row.querySelector('.r-ping').innerHTML = pingHtml(st ? await measurePing(r.url) : null);
  }));
}

refresh().then(refreshPing);
loadRegions();
setInterval(refresh, 15000);
setInterval(refreshPing, 60000);
