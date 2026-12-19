// HTTP-Schnittstelle für Fortschritt und Statistikseite:
//   GET  /api/profile          eigenes Profil (angemeldet)
//   GET  /api/player/:name     Profil einer Person (öffentlich: Level, Statistik, Erfolge, Ranked)
//   POST /api/profile/skins    gewählte Skins, Rahmen und Titel speichern { character, weapon, frame, title }
//   POST /api/profile/rewards/seen  neue Saison-Belohnungen als gesehen markieren
//   GET  /api/ranked           Ranked-Rangliste der laufenden Saison
//   GET  /api/quests           tägliche und wöchentliche Aufgaben (angemeldet)
//   GET  /api/events           laufendes und nächstes Wochenend-Event (öffentlich)
import express from 'express';
import { eventSchedule } from '../shared/events.js';
import { nameKey, readCookie, hashSessionToken, SESSION_COOKIE } from './auth.js';
import { originAllowed } from './security.js';

export function createProfileRouter({ db, allowedOrigins = [] }) {
  const router = express.Router();
  const body = express.json({ limit: '1kb', strict: true });

  const sessionOf = (req) => db.sessionAccount(hashSessionToken(readCookie(req.headers.cookie, SESSION_COOKIE)));

  router.get('/profile', (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!db.available) return res.json({ ok: false, db: false });
    const account = sessionOf(req);
    if (!account) return res.status(401).json({ ok: false, error: 'Not signed in.' });
    const profile = db.profile(account.id);
    if (!profile) return res.status(500).json({ ok: false, error: 'Could not load your profile.' });
    res.json({ ok: true, profile });
  });

  router.get('/player/:name', (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!db.available) return res.json({ ok: false, db: false });
    const name = String(req.params.name || '').slice(0, 32);
    const profile = name ? db.publicProfile(nameKey(name)) : null;
    if (!profile) return res.status(404).json({ ok: false, error: 'No player with this name.' });
    res.json({ ok: true, profile });
  });

  router.post('/profile/skins', body, (req, res) => {
    if (!originAllowed(req.headers, allowedOrigins)) return res.status(403).json({ ok: false, error: 'Request from another site rejected.' });
    if (!req.is('application/json')) return res.status(415).json({ ok: false, error: 'Invalid request.' });
    const account = sessionOf(req);
    if (!account) return res.status(401).json({ ok: false, error: 'Sign in to choose skins.' });
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    const wanted = {};
    if (typeof b.character === 'string') wanted.character = b.character.slice(0, 32);
    if (typeof b.weapon === 'string') wanted.weapon = b.weapon.slice(0, 32);
    if (typeof b.frame === 'string') wanted.frame = b.frame.slice(0, 32);
    if (typeof b.title === 'string') wanted.title = b.title.slice(0, 32);
    const skins = db.setSkins(account.id, account.name, wanted);
    if (!skins) return res.status(500).json({ ok: false, error: 'Could not save your skins.' });
    res.json({ ok: true, skins });
  });

  router.post('/profile/rewards/seen', body, (req, res) => {
    if (!originAllowed(req.headers, allowedOrigins)) return res.status(403).json({ ok: false, error: 'Request from another site rejected.' });
    const account = sessionOf(req);
    if (!account) return res.status(401).json({ ok: false, error: 'Not signed in.' });
    db.seenRewards(account.id);
    res.json({ ok: true });
  });

  router.get('/ranked', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ db: db.available, ...db.rankedLeaderboard(10) });
  });

  router.get('/quests', (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!db.available) return res.json({ ok: false, db: false });
    const account = sessionOf(req);
    if (!account) return res.status(401).json({ ok: false, error: 'Sign in to get daily and weekly quests.' });
    const quests = db.quests(account.id);
    if (!quests) return res.status(500).json({ ok: false, error: 'Could not load your quests.' });
    res.json({ ok: true, now: Date.now(), ...quests });
  });

  router.get('/events', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const now = Date.now();
    res.json({ ok: true, now, ...eventSchedule(now) });
  });

  return router;
}
