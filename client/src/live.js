// Wochenend-Events und Aufgaben im Menü (1.48.0).
// - Schalter „Weekend event“ über den Startknöpfen: am Wochenende spielbar, sonst Hinweis aufs nächste Event.
// - Dialog „Quests“: tägliche und wöchentliche Aufgaben mit Fortschritt und Zeit bis zum Wechsel.
// - Nach der Partie: Fortschritt der Aufgaben im Ergebnis (questBlock).
import { EVENTS, eventSchedule, eventTimeLabel } from '../../shared/events.js';
import { questProgressText } from '../../shared/quests.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const num = (n) => Number(n || 0).toLocaleString('en-US');

// Restzeit grob: „5 h 12 min“, „2 d 4 h“, „12 min“
export function untilText(ms) {
  const min = Math.max(1, Math.ceil(ms / 60000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `${h} h ${min % 60} min`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}

export class LiveContent {
  constructor({ getAccount, onSignIn }) {
    this.getAccount = getAccount;
    this.onSignIn = onSignIn;
    this.schedule = null; // { current, next } vom Server
    this.offset = 0; // Serverzeit − eigene Uhr
    this.quests = null;
    const input = $('event-input');
    input.checked = localStorage.getItem('kumo.event') === 'on';
    input.addEventListener('change', () => {
      localStorage.setItem('kumo.event', input.checked ? 'on' : 'off');
      // Event und Ranked schließen sich aus
      if (input.checked && $('ranked-input').checked) {
        $('ranked-input').checked = false;
        $('ranked-input').dispatchEvent(new Event('change'));
      }
      this.render();
    });
    $('ranked-input').addEventListener('change', () => {
      if ($('ranked-input').checked && input.checked) {
        input.checked = false;
        localStorage.setItem('kumo.event', 'off');
        this.render();
      }
    });
    document.addEventListener('kumo:event-hints', () => this.renderHints());
    document.querySelector('[data-dialog="quests"]').addEventListener('click', () => this.loadQuests());
    // Lokal gerechnet, bis der Server antwortet
    this.applySchedule(eventSchedule(Date.now()), Date.now());
    this.refresh();
    setInterval(() => this.render(), 30000);
  }

  now() {
    return Date.now() + this.offset;
  }

  async refresh() {
    try {
      const res = await fetch('/api/events', { cache: 'no-store', credentials: 'same-origin' });
      const data = await res.json();
      if (data.ok) this.applySchedule({ current: data.current, next: data.next }, data.now);
    } catch {
      /* lokal gerechneter Plan bleibt */
    }
    this.refreshQuests();
  }

  applySchedule(schedule, serverNow) {
    this.schedule = schedule;
    this.offset = serverNow - Date.now();
    this.render();
  }

  // Laufendes Event (oder null), wenn es noch nicht vorbei ist
  current() {
    const c = this.schedule?.current;
    return c && this.now() < c.end ? c : null;
  }

  // Gewähltes Event für Einzelspieler und Mehrspieler (null = normales Battle Royale)
  event() {
    const c = this.current();
    return c && $('event-input').checked ? c.id : null;
  }

  render() {
    const strip = $('event-strip');
    const input = $('event-input');
    const c = this.current();
    let next = this.schedule?.next;
    if (next && this.now() >= next.start) next = eventSchedule(this.now()).next;
    strip.hidden = false;
    if (c) {
      const ev = EVENTS[c.id];
      input.disabled = false;
      $('event-name').textContent = `Event: ${ev.name}`;
      // Admin-Event (forced) endet zu beliebiger Zeit, das Wochenende um 24:00
      const until = c.forced ? eventTimeLabel(c.end) : eventTimeLabel(c.end - 60000).replace(/\d\d:\d\d$/, '24:00');
      $('event-hint').textContent = `${ev.short} · until ${until}`;
      strip.title = `${ev.desc} Ends in ${untilText(c.end - this.now())}.`;
    } else {
      input.disabled = true;
      const ev = next ? EVENTS[next.id] : null;
      $('event-name').textContent = ev ? `Next event: ${ev.name}` : 'Weekend event';
      $('event-hint').textContent = ev ? `${eventTimeLabel(next.start)} · try it now in a private lobby` : '';
      strip.title = ev ? `${ev.desc} Weekend events run Friday 18:00 to Sunday 24:00 (German time). In a private lobby you can pick any event at any time.` : '';
    }
    strip.classList.toggle('on', !!this.event());
    $('btn-single').classList.toggle('event', !!this.event());
    $('btn-multi').classList.toggle('event', !!this.event());
    this.renderHints();
  }

  renderHints() {
    const id = this.event();
    if (!id) {
      if (!$('ranked-input').checked) document.dispatchEvent(new CustomEvent('kumo:hints'));
      return;
    }
    const ev = EVENTS[id];
    $('multi-hint').textContent = id === 'tdm' ? '8 vs 8 online · AI fills up' : `${ev.short} · online`;
    $('single-hint').textContent = id === 'tdm' ? '8 vs 8 with AI' : `${ev.short} · against AI`;
  }

  // ---------- Aufgaben ----------

  async refreshQuests() {
    if (!this.getAccount()) {
      this.quests = null;
      this.renderBadge();
      return null;
    }
    try {
      const res = await fetch('/api/quests', { cache: 'no-store', credentials: 'same-origin' });
      const data = await res.json();
      this.quests = data.ok ? data : null;
      if (data.ok) this.offset = data.now - Date.now();
    } catch {
      this.quests = null;
    }
    this.renderBadge();
    return this.quests;
  }

  // Punkt am Knopf: so viele Aufgaben sind heute bzw. diese Woche noch offen
  renderBadge() {
    const badge = $('quests-badge');
    const q = this.quests;
    const open = q ? [...q.daily.quests, ...q.weekly.quests].filter((x) => !x.done).length : 0;
    badge.hidden = !open;
    badge.textContent = String(open);
  }

  async loadQuests() {
    const body = $('quests-body');
    if (!this.getAccount()) {
      body.innerHTML = '<p class="pf-guest">Quests are for signed-in players. <a href="#" id="quests-signin">Sign in</a> to get 3 daily and 3 weekly quests that give bonus XP.</p>';
      $('quests-signin')?.addEventListener('click', (e) => {
        e.preventDefault();
        $('quests').close();
        this.onSignIn?.();
      });
      return;
    }
    if (!this.quests) body.innerHTML = '<p class="muted">loading …</p>';
    const q = await this.refreshQuests();
    if (!q) {
      body.innerHTML = '<p class="pf-error">Could not load your quests.</p>';
      return;
    }
    const list = (kind, title) => {
      const part = q[kind];
      const items = part.quests.map((x) => {
        const pct = Math.round((Math.min(x.progress, x.goal) / x.goal) * 100);
        return `<li class="${x.done ? 'done' : ''}"><div class="q-line"><span>${x.done ? '✓ ' : ''}${esc(x.text)}</span><b>+${num(x.xp)} XP</b></div>`
          + `<div class="q-bar"><i style="width:${pct}%"></i><small>${x.done ? 'Done' : esc(questProgressText(x, x.progress))}</small></div></li>`;
      }).join('');
      return `<section class="q-group"><h3 class="set-sub">${title} <small class="muted">new in ${untilText(part.resetsAt - this.now())}</small></h3><ul class="q-list">${items}</ul></section>`;
    };
    const c = this.current();
    const evLine = c
      ? `<p class="q-event">Weekend event: <b>${esc(EVENTS[c.id].name)}</b> · ${esc(EVENTS[c.id].desc)}</p>`
      : '';
    body.innerHTML = `${list('daily', 'Daily quests')}${list('weekly', 'Weekly quests')}${evLine}`
      + '<p class="muted small">Every match except training counts. Daily quests change at midnight, weekly quests on Monday at midnight (German time). The XP is added as soon as a quest is done.</p>';
  }
}

// Fortschritt der Aufgaben im Ergebnis einer Partie: nur die Aufgaben, die sich bewegt haben
export function questBlock(d) {
  const list = d?.quests || [];
  if (!list.length) return '';
  const items = list.map((x) => {
    const pct = Math.round((Math.min(x.after, x.goal) / x.goal) * 100);
    const label = x.kind === 'weekly' ? 'Weekly' : 'Daily';
    return `<li class="${x.done ? 'done' : ''}"><div class="q-line"><span><em>${label}</em> ${x.done ? '✓ ' : ''}${esc(x.text)}</span>`
      + `<b>${x.done ? `+${num(x.xp)} XP` : esc(questProgressText(x, x.after))}</b></div><div class="q-bar"><i style="width:${pct}%"></i></div></li>`;
  }).join('');
  return `<ul class="q-list q-result">${items}</ul>`;
}
