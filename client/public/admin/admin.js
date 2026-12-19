// Admin-Panel (1.54.0). Spricht nur mit /api/admin (Sitzung im HttpOnly-Cookie, nur für /api/admin gültig).
// Alle Texte aus dem Server werden vor dem Einsetzen maskiert (esc), weil Namen und Gründe von Menschen stammen.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const num = (n) => (n === null || n === undefined ? '–' : Number(n).toLocaleString('en-US'));
const time = (v) => (v ? new Date(v).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–');
const mb = (b) => `${Math.round(b / 1048576)} MB`;

function dur(sec) {
  if (sec === null || sec === undefined) return '–';
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m}:${String(sec % 60).padStart(2, '0')}`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h} h ${m % 60} min` : `${Math.floor(h / 24)} d ${h % 24} h`;
}

let toastTimer = 0;
function toast(text, bad = false) {
  const el = $('toast');
  el.textContent = text;
  el.className = `show${bad ? ' bad' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = ''; }, 3500);
}

async function api(path, body) {
  const opts = { credentials: 'same-origin', cache: 'no-store' };
  if (body !== undefined) {
    opts.method = 'POST';
    opts.headers = { 'Content-Type': 'application/json' };
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(`/api/admin${path}`, opts);
  } catch {
    return { ok: false, error: 'No connection to the server.' };
  }
  const data = await res.json().catch(() => ({ ok: false, error: `Error ${res.status}` }));
  if (res.status === 401 && data.login) showLogin();
  if (res.status === 404 && path === '/me') data.disabled = true;
  return data;
}

// ---------- Anmeldung ----------

function showLogin(msg = '') {
  $('app').hidden = true;
  $('login').hidden = false;
  $('login-error').textContent = msg;
  $('login-pass').focus();
  stopPolling();
}

function showApp() {
  $('login').hidden = true;
  $('app').hidden = false;
  select(location.hash.slice(1) || 'overview');
}

$('login').addEventListener('submit', async (e) => {
  e.preventDefault();
  const res = await api('/login', { password: $('login-pass').value });
  $('login-pass').value = '';
  if (!res.ok) {
    $('login-error').textContent = res.error || 'Sign-in failed.';
    return;
  }
  showApp();
});

$('logout').addEventListener('click', async () => {
  await api('/logout', {});
  showLogin('Signed out.');
});

// ---------- Reiter ----------

const loaders = {
  overview: loadOverview,
  players: () => Promise.all([loadOverview(), loadAccounts()]),
  bans: () => Promise.all([loadOverview(), loadBans()]),
  reports: loadReports,
  live: loadOverview,
  log: loadLog,
};
let current = 'overview';
let pollTimer = 0;

function select(tab) {
  if (!loaders[tab]) tab = 'overview';
  current = tab;
  history.replaceState(null, '', `#${tab}`);
  for (const b of document.querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
  for (const p of document.querySelectorAll('[data-panel]')) p.hidden = p.dataset.panel !== tab;
  loaders[tab]();
  stopPolling();
  // Übersicht und Spielerliste laufend aktualisieren
  if (tab === 'overview' || tab === 'players') pollTimer = setInterval(loadOverview, 5000);
}

function stopPolling() {
  clearInterval(pollTimer);
  pollTimer = 0;
}

for (const b of document.querySelectorAll('[data-tab]')) b.addEventListener('click', () => select(b.dataset.tab));

// ---------- Übersicht ----------

let overview = null;

async function loadOverview() {
  const res = await api('/overview');
  if (!res.ok) return;
  overview = res;
  const s = res.status;
  const pill = $('state');
  pill.className = `pill ${s.state}`;
  pill.textContent = { ok: 'All systems OK', degraded: 'Degraded', down: 'Outage' }[s.state] || s.state;
  const load = s.tick?.load || 'ok';
  const tiles = [
    ['Players online', num(s.players.online)],
    ['In a match', num(s.players.inMatch)],
    ['Matches running', `${num(s.rooms.playing)} <small class="muted">+ ${num(s.rooms.lobby)} lobbies</small>`],
    ['Matches (24 h)', num(s.matches24h)],
    ['Step time avg / p95', s.tick ? `${s.tick.avg.toFixed(1)} / ${s.tick.p95.toFixed(1)} ms` : '–', load === 'overloaded' ? 'bad' : load === 'busy' ? 'warn' : ''],
    ['Memory', mb(res.memory.rss)],
    ['Uptime', dur(s.uptime)],
    ['Version', `${esc(s.version)} <small class="muted">p${esc(s.protocol)}</small>`],
    ['Region', esc(s.region?.name)],
    ['Anti-cheat', esc(res.anticheat), res.anticheat === 'off' ? 'warn' : ''],
  ];
  $('tiles').innerHTML = tiles.map(([k, v, cls]) => `<div class="tile ${cls || ''}"><b>${v}</b><span>${esc(k)}</span></div>`).join('');
  renderRooms(res.rooms);
  renderOnline(res.online);
  renderLive(res);
}

const MODE = { single: 'Single player', multi: 'Multiplayer', training: 'Training' };
const TEAM = { 1: 'Solo', 2: 'Duo', 4: 'Squad', 8: '8 vs 8' };

function renderRooms(rooms) {
  const el = $('rooms');
  if (!rooms.length) {
    el.innerHTML = '<p class="muted">No matches or lobbies right now.</p>';
    return;
  }
  const order = { playing: 0, countdown: 1, lobby: 2, ended: 3 };
  rooms.sort((a, b) => (order[a.state] ?? 9) - (order[b.state] ?? 9) || b.humans.length - a.humans.length);
  el.innerHTML = rooms.map((r) => `
    <article class="room">
      <header>
        <b>${esc(r.mapName)}</b>
        <span class="tag ${esc(r.state)}">${esc(r.state)}</span>
        <span class="tag">${esc(MODE[r.mode] || r.mode)} · ${esc(TEAM[r.teamSize] || r.teamSize)}</span>
        ${r.ranked ? '<span class="tag ranked">Ranked</span>' : ''}
        ${r.event ? `<span class="tag ranked">${esc(r.event)}</span>` : ''}
        ${r.code ? `<span class="tag">Code ${esc(r.code)}</span>` : ''}
        <span class="muted">${r.humans.length} human${r.humans.length === 1 ? '' : 's'} · ${r.players}/${r.maxPlayers} players${r.alive !== null ? ` · ${r.alive} alive` : ''}${r.runningFor !== null ? ` · ${dur(r.runningFor)}` : ''}</span>
        <span class="sp"></span>
        <span class="muted">${esc(r.id)}</span>
        <button class="small ghost" data-close="${esc(r.id)}">Close</button>
      </header>
      ${r.humans.length ? `<table class="grid"><tbody>${r.humans.map((p) => `
        <tr>
          <td>${esc(p.name)} ${p.flagged ? '<span class="tag flag">flagged</span>' : ''}</td>
          <td>${p.account ? 'Account' : '<span class="muted">Guest</span>'}</td>
          <td>${p.connected ? (p.alive ? 'alive' : 'out') : '<span class="muted">left</span>'} · ${p.kills} elim.</td>
          <td class="actions">${p.socketId ? `<button class="small ghost" data-kick="${esc(p.socketId)}" data-name="${esc(p.name)}">Kick</button><button class="small danger" data-ban-socket="${esc(p.socketId)}" data-name="${esc(p.name)}" data-guest="${p.account ? '' : '1'}">Ban</button>` : ''}</td>
        </tr>`).join('')}</tbody></table>` : ''}
    </article>`).join('');
}

const WHERE = { menu: 'Menu', lobby: 'Lobby', match: 'In match', watching: 'Watching / results' };

function renderOnline(list) {
  $('online-count').textContent = `(${list.length})`;
  $('online').innerHTML = list.length ? list.map((p) => `
    <tr>
      <td>${esc(p.name)}</td>
      <td>${p.account ? esc(p.account.name) : '<span class="muted">Guest</span>'}</td>
      <td>${esc(WHERE[p.where] || p.where)}${p.room ? ` <span class="muted">${esc(p.room)}</span>` : ''}</td>
      <td>${time(p.since)}</td>
      <td>#${esc(p.group)}</td>
      <td class="actions">${p.room ? `<button class="small ghost" data-kick="${esc(p.socketId)}" data-name="${esc(p.name)}">Kick</button>` : ''}<button class="small danger" data-ban-socket="${esc(p.socketId)}" data-name="${esc(p.name)}" data-guest="${p.account ? '' : '1'}">Ban</button></td>
    </tr>`).join('') : '<tr><td colspan="6" class="muted">Nobody is online.</td></tr>';
}

// ---------- Konten ----------

async function loadAccounts() {
  const q = $('acc-q').value.trim();
  const res = await api(`/accounts?q=${encodeURIComponent(q)}`);
  if (!res.ok) {
    $('accounts').innerHTML = `<tr><td colspan="7" class="error">${esc(res.error)}</td></tr>`;
    return;
  }
  $('accounts').innerHTML = res.accounts.length ? res.accounts.map((a) => `
    <tr>
      <td>${esc(a.name)} ${a.online ? '<span class="tag playing">online</span>' : ''}</td>
      <td>${num(a.xp)}</td>
      <td>${time(a.createdAt)}</td>
      <td>${time(a.lastLogin)}</td>
      <td>${a.cheatReports ? `<a href="#reports" data-reports="${esc(a.name)}">${a.cheatReports} report${a.cheatReports === 1 ? '' : 's'}</a>` : '–'}</td>
      <td>${a.ban ? `<span class="tag flag">until ${a.ban.expiresAt ? time(a.ban.expiresAt) : 'forever'}</span>` : '–'}</td>
      <td class="actions">${a.ban ? '' : `<button class="small danger" data-ban-name="${esc(a.name)}">Ban</button>`}</td>
    </tr>`).join('') : '<tr><td colspan="7" class="muted">No accounts found.</td></tr>';
}

$('acc-form').addEventListener('submit', (e) => {
  e.preventDefault();
  loadAccounts();
});

// ---------- Sperren ----------

async function loadBans() {
  const res = await api('/bans');
  if (!res.ok) {
    $('bans').innerHTML = `<tr><td colspan="7" class="error">${esc(res.error)}</td></tr>`;
    return;
  }
  $('bans').innerHTML = res.bans.length ? res.bans.map((b) => `
    <tr>
      <td>${esc(b.name)}${b.accountId ? '' : ' <span class="muted">(guest)</span>'}</td>
      <td>${esc(b.reason)}</td>
      <td>${time(b.createdAt)}</td>
      <td>${b.expiresAt ? time(b.expiresAt) : 'Permanent'}</td>
      <td>${b.ip ? `blocked until ${time(b.ipUntil)}` : '–'}</td>
      <td>${b.liftedAt ? `<span class="muted">lifted ${time(b.liftedAt)}</span>` : b.active ? '<span class="tag flag">active</span>' : '<span class="muted">expired</span>'}</td>
      <td class="actions">${b.active ? `<button class="small ghost" data-lift="${b.id}" data-name="${esc(b.name)}">Lift</button>` : ''}</td>
    </tr>`).join('') : '<tr><td colspan="7" class="muted">No bans yet.</td></tr>';
}

$('ban-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('ban-name').value.trim();
  const key = name.toLowerCase();
  if (name) openBan({ name, online: overview?.online?.some((p) => p.account?.name.toLowerCase() === key) });
});

let banTarget = null;

function openBan(target) {
  banTarget = target;
  $('bd-name').textContent = target.name;
  $('bd-reason').value = '';
  $('bd-error').textContent = '';
  $('bd-ip').checked = !!target.guest;
  $('bd-ip').disabled = !target.socketId && !target.online;
  $('ban-dlg').showModal();
  $('bd-reason').focus();
}

$('bd-cancel').addEventListener('click', () => $('ban-dlg').close());

$('ban-dlg-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = {
    hours: Number($('bd-hours').value),
    reason: $('bd-reason').value,
    ip: $('bd-ip').checked,
    ...(banTarget.socketId ? { socketId: banTarget.socketId } : { name: banTarget.name }),
  };
  const res = await api('/bans', body);
  if (!res.ok) {
    $('bd-error').textContent = res.error || 'Could not ban.';
    return;
  }
  $('ban-dlg').close();
  toast(`${res.ban.name} is banned${res.ipBlocked ? ' and their address is blocked' : ''}${res.kicked ? ` · ${res.kicked} connection${res.kicked === 1 ? '' : 's'} closed` : ''}.`);
  loaders[current]();
});

// ---------- Anti-Cheat ----------

const KIND = { rate: 'Speed hack (inputs)', accuracy: 'Aim: accuracy', headshots: 'Aim: headshots', snap: 'Aim: snapping', teleport: 'Position jump' };
const VERDICT = { kicked: 'Removed', flagged: 'Not counted', logged: 'Logged' };

async function loadReports() {
  const q = new URLSearchParams({ verdict: $('rep-verdict').value, name: $('rep-name').value.trim() });
  const res = await api(`/reports?${q}`);
  if (!res.ok) {
    $('reports').innerHTML = `<tr><td colspan="7" class="error">${esc(res.error)}</td></tr>`;
    return;
  }
  $('summary').innerHTML = res.summary.length ? res.summary.map((s) => `
    <tr><td>${esc(s.name)}${s.accountId ? '' : ' <span class="muted">(guest)</span>'}</td><td>${s.reports}</td><td>${s.kicks}</td><td>${time(s.lastAt)}</td>
    <td class="actions">${s.accountId ? `<button class="small danger" data-ban-name="${esc(s.name)}">Ban</button>` : ''}</td></tr>`).join('')
    : '<tr><td colspan="5" class="muted">No reports in the last 7 days.</td></tr>';
  $('reports').innerHTML = res.reports.length ? res.reports.map((r) => `
    <tr>
      <td>${time(r.at)}</td>
      <td>${esc(r.name)}${r.accountId ? '' : ' <span class="muted">(guest)</span>'}</td>
      <td>${esc(KIND[r.kind] || r.kind)}</td>
      <td>${esc(VERDICT[r.verdict] || r.verdict)}</td>
      <td>${esc(r.map || '')} ${esc(r.mode || '')}</td>
      <td class="detail">${esc(r.detail ? JSON.stringify(r.detail) : '')}</td>
      <td class="actions">${r.accountId ? `<button class="small danger" data-ban-name="${esc(r.name)}">Ban</button>` : ''}</td>
    </tr>`).join('') : '<tr><td colspan="7" class="muted">No reports.</td></tr>';
}

$('rep-form').addEventListener('submit', (e) => {
  e.preventDefault();
  loadReports();
});

// ---------- Events, Durchsagen, Hinweis ----------

let evFilled = false;

function renderLive(res) {
  if (!evFilled) {
    $('ev-id').innerHTML = res.events.map((e) => `<option value="${esc(e.id)}">${esc(e.name)}</option>`).join('');
    evFilled = true;
  }
  const ev = res.status.event;
  const cur = ev?.current;
  let text;
  if (cur) text = `<b>${esc(cur.name)}</b> is on until ${time(cur.end)}${cur.forced ? ' (started here)' : ' (weekend plan)'}.`;
  else if (ev?.stopped) text = `Events are <b>stopped</b> until ${time(ev.stopped.until)}.`;
  else text = 'No event right now.';
  if (ev?.next) text += ` Next: ${esc(ev.next.name)} on ${time(ev.next.start)}.`;
  $('ev-now').innerHTML = text;
  $('ev-reset').disabled = !res.override;
  const n = res.status.notice;
  if (document.activeElement !== $('not-text') && !$('not-text').dataset.dirty) {
    $('not-text').value = n?.text || '';
    $('not-level').value = n?.level || 'info';
  }
}

async function setEvent(body, done) {
  const res = await api('/event', body);
  if (!res.ok) return toast(res.error || 'Failed.', true);
  toast(done);
  loadOverview();
}

$('ev-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('ev-id').selectedOptions[0]?.textContent;
  setEvent({ id: $('ev-id').value, hours: Number($('ev-hours').value) }, `${name} started for ${$('ev-hours').selectedOptions[0].textContent}.`);
});
$('ev-stop').addEventListener('click', () => setEvent({ id: 'none', hours: Number($('ev-hours').value) }, 'Events stopped.'));
$('ev-reset').addEventListener('click', () => setEvent({ id: null }, 'Back to the weekend plan.'));

$('ann-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const res = await api('/announce', { text: $('ann-text').value });
  if (!res.ok) return toast(res.error || 'Failed.', true);
  $('ann-text').value = '';
  $('ann-res').textContent = `Sent to ${res.reached} connection${res.reached === 1 ? '' : 's'}.`;
});

$('not-text').addEventListener('input', () => { $('not-text').dataset.dirty = '1'; });

async function saveNotice(text) {
  const res = await api('/notice', { text, level: $('not-level').value });
  if (!res.ok) return toast(res.error || 'Failed.', true);
  delete $('not-text').dataset.dirty;
  toast(res.notice ? 'Notice saved.' : 'Notice removed.');
  loadOverview();
}
$('not-form').addEventListener('submit', (e) => {
  e.preventDefault();
  saveNotice($('not-text').value);
});
$('not-clear').addEventListener('click', () => {
  $('not-text').value = '';
  saveNotice('');
});

// ---------- Protokoll ----------

const ACTION = { login: 'Signed in', ban: 'Ban', unban: 'Ban lifted', kick: 'Kick', closeRoom: 'Closed room', event: 'Event', notice: 'Notice', announce: 'Announcement' };

async function loadLog() {
  const res = await api('/log');
  if (!res.ok) {
    $('log').innerHTML = `<tr><td colspan="4" class="error">${esc(res.error)}</td></tr>`;
    return;
  }
  $('log').innerHTML = res.log.length ? res.log.map((l) => `
    <tr><td>${time(l.at)}</td><td>${esc(ACTION[l.action] || l.action)}</td><td>${esc(l.target || '')}</td><td class="detail">${esc(l.detail ? JSON.stringify(l.detail) : '')}</td></tr>`).join('')
    : '<tr><td colspan="4" class="muted">Nothing yet.</td></tr>';
}

// ---------- Knöpfe in Tabellen ----------

document.addEventListener('click', async (e) => {
  const b = e.target.closest('button, a[data-reports]');
  if (!b) return;
  if (b.dataset.kick) {
    if (!confirm(`Remove ${b.dataset.name} from their match?`)) return;
    const res = await api('/kick', { socketId: b.dataset.kick });
    toast(res.ok ? `${b.dataset.name} was removed from the match.` : res.error, !res.ok);
    loadOverview();
  } else if (b.dataset.banSocket) {
    openBan({ name: b.dataset.name, socketId: b.dataset.banSocket, guest: !!b.dataset.guest });
  } else if (b.dataset.banName) {
    const online = overview?.online?.some((p) => p.account?.name === b.dataset.banName);
    openBan({ name: b.dataset.banName, online });
  } else if (b.dataset.lift) {
    if (!confirm(`Lift the ban for ${b.dataset.name}?`)) return;
    const res = await api(`/bans/${b.dataset.lift}/lift`, {});
    toast(res.ok ? 'Ban lifted.' : res.error, !res.ok);
    loadBans();
  } else if (b.dataset.close) {
    if (!confirm(`Close room ${b.dataset.close}? Everyone in it goes back to the menu.`)) return;
    const res = await api(`/rooms/${encodeURIComponent(b.dataset.close)}/close`, {});
    toast(res.ok ? 'Room closed.' : res.error, !res.ok);
    loadOverview();
  } else if (b.dataset.reports) {
    e.preventDefault();
    $('rep-name').value = b.dataset.reports;
    select('reports');
  }
});

// ---------- Start ----------

(async () => {
  const me = await api('/me');
  if (me.disabled) {
    document.body.innerHTML = '<p class="login">The admin panel is turned off on this server. Set ADMIN_PASSWORD (at least 12 characters) and restart the server.</p>';
    return;
  }
  if (me.signedIn) showApp();
  else showLogin();
})();
