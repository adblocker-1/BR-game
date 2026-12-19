// Regionen und Ping (1.54.0). Heute gibt es einen Server, die Liste ist für weitere vorbereitet.
//
// Jeder Server kennt seine eigene Region (REGION, REGION_NAME) und optional alle Regionen (REGIONS):
//   REGIONS=eu|Europe (Frankfurt)|https://kumo.example.de,us|North America|https://us.kumo.example.de
// Der Client misst den Ping zu jeder Region (GET <url>/api/ping) und wechselt per Link dorthin.
// Konten, Rangliste und Freunde gehören zum jeweiligen Server (jede Region hat ihre eigene Datenbank).

export const REGION_ID_RE = /^[a-z0-9-]{1,16}$/;
export const REGION_MAX = 12;

// Ping-Stufen in Millisekunden (Anzeige im Menü und auf der Statusseite)
export const PING_GOOD = 60;
export const PING_OK = 120;

// Lesbare Namen für übliche Kürzel (wenn REGION_NAME fehlt)
export const REGION_NAMES = Object.freeze({ eu: 'Europe', na: 'North America', us: 'North America', sa: 'South America', asia: 'Asia', oce: 'Oceania', me: 'Middle East', af: 'Africa' });

function cleanId(raw) {
  const id = String(raw || '').trim().toLowerCase();
  return REGION_ID_RE.test(id) ? id : null;
}

function cleanName(raw, fallback) {
  const name = String(raw || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40);
  return name || fallback;
}

// Nur http(s)-Adressen ohne Pfad, Anfrage oder Zugangsdaten; Ergebnis ist der Ursprung (https://host[:port])
export function cleanOrigin(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (u.username || u.password) return null;
    return u.origin;
  } catch {
    return null;
  }
}

/**
 * Liest die Regionsliste. self = { id, name } dieses Servers.
 * Ergebnis: [{ id, name, url, self }] mit dieser Region (url '' = dieselbe Seite) an erster Stelle,
 * fehlerhafte Einträge werden übersprungen (errors nennt sie).
 */
export function parseRegions(raw, self = {}) {
  const selfId = cleanId(self.id) || 'main';
  const selfName = cleanName(self.name, REGION_NAMES[selfId] || (selfId === 'main' ? 'Main server' : selfId.toUpperCase()));
  const list = [{ id: selfId, name: selfName, url: '', self: true }];
  const errors = [];
  const parts = typeof raw === 'string' ? raw.split(',').map((s) => s.trim()).filter(Boolean) : [];
  for (const part of parts) {
    const [idRaw, nameRaw, urlRaw] = part.split('|').map((s) => s?.trim());
    const id = cleanId(idRaw);
    if (!id) {
      errors.push(`"${part}": invalid id (a–z, 0–9, -)`);
      continue;
    }
    if (id === selfId) {
      // Eigene Region: Name aus der Liste darf REGION_NAME ergänzen
      if (!self.name && nameRaw) list[0].name = cleanName(nameRaw, list[0].name);
      continue;
    }
    const url = cleanOrigin(urlRaw);
    if (!url) {
      errors.push(`"${part}": missing or invalid URL`);
      continue;
    }
    if (list.some((r) => r.id === id)) {
      errors.push(`"${part}": id used twice`);
      continue;
    }
    if (list.length >= REGION_MAX) {
      errors.push(`"${part}": more than ${REGION_MAX} regions`);
      continue;
    }
    list.push({ id, name: cleanName(nameRaw, REGION_NAMES[id] || id.toUpperCase()), url, self: false });
  }
  return { regions: list, errors };
}

// 'good' | 'ok' | 'bad' | 'none' (nicht erreichbar)
export function pingQuality(ms) {
  if (!Number.isFinite(ms) || ms < 0) return 'none';
  if (ms < PING_GOOD) return 'good';
  if (ms < PING_OK) return 'ok';
  return 'bad';
}

// Mittel der besseren Hälfte mehrerer Messungen (einzelne Ausreißer durch Bildaufbau zählen nicht)
export function robustPing(samples) {
  const s = (samples || []).filter((v) => Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
  if (!s.length) return null;
  const half = s.slice(0, Math.max(1, Math.ceil(s.length / 2)));
  return Math.round(half.reduce((a, b) => a + b, 0) / half.length);
}
