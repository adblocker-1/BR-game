// Startbildschirm: Anmelden, Registrieren oder als Gast spielen (vor dem Hauptmenü).
const $ = (id) => document.getElementById(id);

const TEXT = {
  login: { eyebrow: 'Willkommen zurück', submit: 'Anmelden', autocomplete: 'current-password' },
  register: { eyebrow: 'Neues Konto', submit: 'Konto anlegen', autocomplete: 'new-password' },
};

async function post(path, body) {
  try {
    const res = await fetch(`/api/auth/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      cache: 'no-store',
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) return { ok: false, field: data.field, error: data.error || `Fehler ${res.status}` };
    return data;
  } catch {
    return { ok: false, error: 'Server nicht erreichbar. Bitte Verbindung prüfen.' };
  }
}

export async function fetchAccount() {
  try {
    const res = await fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store' });
    const data = await res.json();
    return data.account || null;
  } catch {
    return null;
  }
}

export function logout() {
  return post('logout', {});
}

/**
 * Verdrahtet das Formular. onDone({ account }) wird nach Anmeldung/Registrierung aufgerufen,
 * onDone({ account: null }) beim Klick auf „Als Gast spielen“.
 */
export function setupAuth({ onDone }) {
  const form = $('auth-form');
  const name = $('auth-name');
  const pass = $('auth-pass');
  const submit = $('auth-submit');
  const guest = $('auth-guest');
  let tab = 'login';
  let busy = false;

  const setError = (field, text) => {
    $('auth-name-error').textContent = field === 'name' ? text : '';
    $('auth-error').textContent = field === 'name' ? '' : text;
    name.setAttribute('aria-invalid', field === 'name' && text ? 'true' : 'false');
    pass.setAttribute('aria-invalid', field === 'password' && text ? 'true' : 'false');
  };

  const setTab = (next) => {
    tab = next;
    for (const b of document.querySelectorAll('[data-auth-tab]')) b.setAttribute('aria-selected', String(b.dataset.authTab === tab));
    $('auth-eyebrow').textContent = TEXT[tab].eyebrow;
    $('auth-submit-text').textContent = TEXT[tab].submit;
    pass.autocomplete = TEXT[tab].autocomplete;
    $('auth-hint').hidden = tab !== 'register';
    setError(null, '');
  };

  const setBusy = (b) => {
    busy = b;
    submit.disabled = b;
    guest.disabled = b;
  };

  for (const b of document.querySelectorAll('[data-auth-tab]')) b.addEventListener('click', () => setTab(b.dataset.authTab));

  $('auth-show').addEventListener('click', (e) => {
    const show = pass.type === 'password';
    pass.type = show ? 'text' : 'password';
    e.currentTarget.textContent = show ? 'verbergen' : 'zeigen';
    e.currentTarget.setAttribute('aria-pressed', String(show));
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const n = name.value.trim();
    const p = pass.value;
    if (!n) return setError('name', 'Bitte einen Benutzernamen eingeben.');
    if (tab === 'register' && (n.length < 3 || n.length > 16)) return setError('name', 'Der Benutzername muss 3–16 Zeichen lang sein.');
    if (!p) return setError('password', 'Bitte ein Kennwort eingeben.');
    if (tab === 'register' && p.length < 8) return setError('password', 'Das Kennwort muss mindestens 8 Zeichen lang sein.');
    setError(null, '');
    setBusy(true);
    const res = await post(tab, { name: n, password: p, remember: $('auth-remember').checked });
    setBusy(false);
    if (!res.ok) {
      setError(res.field, res.error);
      (res.field === 'name' ? name : pass).focus();
      return;
    }
    pass.value = '';
    onDone({ account: res.account });
  });

  guest.addEventListener('click', () => {
    if (busy) return;
    pass.value = '';
    setError(null, '');
    onDone({ account: null });
  });

  return {
    show(startTab = 'login') {
      setTab(startTab);
      setBusy(false);
      setTimeout(() => (name.value ? pass : name).focus(), 0);
    },
  };
}
