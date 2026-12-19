// Clans im Menü (1.53.0): eigener Clan mit Mitgliedern, Rollen und Chat; gründen, Einladungen, beste Clans.
// Server: server/clanService.js. Nachrichten im Clan-Chat kommen als 'chat' mit ch 'clan' (main.js leitet weiter).
import { escapeHtml, $ } from './ui.js';
import { ChatBox } from './chat.js';
import { ROLE_NAMES, sanitizeClanTag, CLAN_TAG_MIN, CLAN_TAG_MAX } from '../../shared/clans.js';

const STATUS_TEXT = { offline: 'Offline', menu: 'Online', lobby: 'In a lobby', match: 'In a match', watching: 'Watching a match' };

// Beste Clans (Liste im Clan-Fenster)
function clanBoardRows(list, mine = null) {
  if (!list?.length) return '<li class="muted">No clans yet. Be the first!</li>';
  return list.map((c) => `<li class="${mine && c.tag === mine ? 'me' : ''}"><span class="clan-tag small">${escapeHtml(c.tag)}</span> <b>${escapeHtml(c.name)}</b>`
    + ` <span>· ${c.points} pts · ${c.members} ${c.members === 1 ? 'member' : 'members'}</span></li>`).join('');
}

export class ClanUi {
  /**
   * @param {object} opts
   * @param {import('./net.js').Net} opts.net
   * @param {(text: string) => void} opts.toast
   * @param {() => boolean} opts.inMatch
   */
  constructor({ net, toast, inMatch }) {
    this.net = net;
    this.toast = toast;
    this.inMatch = inMatch;
    this.account = null;
    this.state = null; // { clan, role, invites, max }
    this.historyFor = null; // Clan-ID, deren Verlauf schon geladen ist
    this.dialog = $('clan');
    this.chat = new ChatBox($('clan-chat'), { onSend: (text) => this.send('clan:chat', { text }) });

    $('clan-tag-input').addEventListener('input', (e) => {
      e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    });
    $('clan-create-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const tag = sanitizeClanTag($('clan-tag-input').value);
      if (!tag) {
        this.say(`The tag has ${CLAN_TAG_MIN}–${CLAN_TAG_MAX} letters A–Z or digits.`, true);
        return;
      }
      this.call('clan:create', { tag, name: $('clan-name-input').value }).then((res) => {
        if (res.ok) {
          $('clan-tag-input').value = '';
          $('clan-name-input').value = '';
        }
      });
    });
    $('clan-invite-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = $('clan-invite-name').value.trim();
      if (!name) return;
      this.call('clan:invite', { name }).then((res) => {
        if (res.ok) $('clan-invite-name').value = '';
      });
    });
    $('clan-invites').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-act]');
      if (b) this.call(b.dataset.act === 'accept' ? 'clan:accept' : 'clan:decline', { id: Number(b.dataset.id) });
    });
    $('clan-members').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-act]');
      if (!b) return;
      const name = b.dataset.name;
      if (b.dataset.act === 'kick' && !b.classList.contains('sure')) {
        b.classList.add('sure');
        b.textContent = 'Sure?';
        return;
      }
      if (b.dataset.act === 'kick') this.call('clan:kick', { name });
      else this.call('clan:role', { name, role: b.dataset.role });
    });
    $('clan-leave').addEventListener('click', (e) => {
      const b = e.currentTarget;
      if (!b.classList.contains('sure')) {
        b.classList.add('sure');
        const alone = this.state?.clan?.members.length === 1;
        b.textContent = alone ? 'Sure? The clan will be disbanded' : 'Sure? Click again to leave';
        return;
      }
      b.classList.remove('sure');
      b.textContent = 'Leave clan';
      this.call('clan:leave');
    });
    document.querySelector('[data-dialog="clan"]')?.addEventListener('click', () => this.refresh());

    net.on('clan', (state) => this.setState(state));
    net.on('connect', () => {
      this.historyFor = null;
    });
  }

  setAccount(account) {
    this.account = account;
    if (!account) this.setState(null);
    this.render();
  }

  send(ev, data) {
    this.net.request(ev, data).then((res) => {
      if (!res.ok && res.error) this.say(res.error, true);
    });
  }

  async call(ev, data) {
    this.say('');
    const res = await this.net.request(ev, data);
    if (!res.ok && res.error) this.say(res.error, true);
    else if (res.text) this.say(res.text);
    if (res.ok && ev !== 'clan:history' && ev !== 'clan:chat') this.loadTop(); // Rangliste zeigt Mitgliederzahl
    return res;
  }

  say(text, bad = false) {
    const el = $('clan-msg');
    el.textContent = text || '';
    el.classList.toggle('bad', !!bad && !!text);
  }

  refresh() {
    this.say('');
    this.loadTop();
    if (!this.account) {
      this.render();
      return;
    }
    this.net.request('clan:get').then((res) => {
      if (res.ok) this.setState(res);
    });
  }

  loadTop() {
    this.net.request('clan:top').then((res) => {
      if (!res.ok) return;
      const html = clanBoardRows(res.clans, this.state?.clan?.tag);
      $('clan-top').innerHTML = html;
      $('clan-top-in').innerHTML = html;
    });
  }

  setState(state) {
    const before = this.state?.clan?.id ?? null;
    this.state = state && state.available !== undefined ? state : null;
    const now = this.state?.clan?.id ?? null;
    if (now !== before) {
      this.chat.clear();
      this.historyFor = null;
    }
    if (now != null && this.historyFor !== now) {
      this.historyFor = now;
      this.net.request('clan:history').then((res) => {
        if (!res.ok || this.state?.clan?.id !== now) return;
        this.chat.clear();
        for (const m of res.messages || []) this.chat.add(m.name ? { ch: 'clan', name: m.name, text: m.text } : { ch: 'sys', text: m.text });
      });
    }
    this.render();
  }

  get tag() {
    return this.state?.clan?.tag || null;
  }

  // Nachricht im Clan-Chat (vom Server über 'chat')
  addMessage(m) {
    this.chat.add(m.sys || !m.name ? { ch: 'sys', text: m.text } : { ch: 'clan', name: m.name, text: m.text });
  }

  render() {
    const signedIn = !!this.account;
    const st = this.state;
    const clan = st?.clan || null;
    $('clan-guest').hidden = signedIn;
    $('clan-none').hidden = !signedIn || !!clan;
    $('clan-box').hidden = !signedIn || !clan;
    const invites = st?.invites || [];
    $('clan-invites').innerHTML = invites.length
      ? invites.map((i) => `<li><span><span class="clan-tag small">${escapeHtml(i.tag)}</span> <b>${escapeHtml(i.name)}</b>`
        + ` <small>${i.from ? `from ${escapeHtml(i.from)} · ` : ''}${i.members} ${i.members === 1 ? 'member' : 'members'}</small></span>`
        + `<button type="button" class="small-btn" data-act="accept" data-id="${i.id}">Join</button>`
        + `<button type="button" class="small-btn ghost" data-act="decline" data-id="${i.id}">Decline</button></li>`).join('')
      : '<li class="muted empty">No invites. Ask a clan leader or officer to invite you.</li>';
    const badge = !clan ? invites.length : 0;
    $('clan-badge').hidden = !badge;
    $('clan-badge').textContent = badge ? String(badge) : '';
    if (!clan) return;
    const role = st.role;
    $('clan-tag').textContent = clan.tag;
    $('clan-name').textContent = clan.name;
    $('clan-stats').textContent = `Rank #${clan.rank} · ${clan.points} points · ${clan.wins} wins · ${clan.kills} eliminations`;
    $('clan-count').textContent = `${clan.members.length}/${st.max}`;
    const online = (m) => m.status !== 'offline';
    $('clan-members').innerHTML = clan.members.map((m) => {
      const acts = [];
      if (!m.you && role === 'owner') {
        if (m.role === 'member') acts.push(`<button type="button" class="small-btn ghost" data-act="role" data-role="officer" data-name="${escapeHtml(m.name)}">Make officer</button>`);
        if (m.role === 'officer') acts.push(`<button type="button" class="small-btn ghost" data-act="role" data-role="member" data-name="${escapeHtml(m.name)}">Demote</button>`);
        acts.push(`<button type="button" class="small-btn ghost" data-act="role" data-role="owner" data-name="${escapeHtml(m.name)}" title="Hand over the clan leadership">Make leader</button>`);
      }
      if (!m.you && ((role === 'owner' && m.role !== 'owner') || (role === 'officer' && m.role === 'member'))) {
        acts.push(`<button type="button" class="small-btn ghost" data-act="kick" data-name="${escapeHtml(m.name)}">Remove</button>`);
      }
      return `<li class="${online(m) ? 'on' : 'off'} role-${m.role}"><i class="dot" aria-hidden="true"></i><span><b>${escapeHtml(m.name)}</b>${m.you ? ' (you)' : ''}`
        + ` <em>${ROLE_NAMES[m.role] || ''}</em> <small>${STATUS_TEXT[m.status] || ''} · ${m.points} pts</small></span>${acts.length ? `<div class="clan-acts">${acts.join('')}</div>` : ''}</li>`;
    }).join('');
    const canInvite = role === 'owner' || role === 'officer';
    $('clan-invite-form').hidden = !canInvite;
    $('clan-invited').textContent = canInvite && clan.invited?.length ? `Invited: ${clan.invited.join(', ')}` : '';
  }
}
