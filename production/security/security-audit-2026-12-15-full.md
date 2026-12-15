# Sicherheitsaudit Kumo Royale – 15.12.2026 (vollständig, mit Umsetzung)

Erstellt mit dem Skill `/security-audit` (Claude Code Game Studios). Prüfgegenstand: Server (`server/`), gemeinsamer Code (`shared/`), Client-Netzwerkcode (`client/src/net.js`, `client/src/game.js`), Deployment-Dateien (`deploy/`).

## Ergebnis

| ID | Schwere | Fund | Status |
|---|---|---|---|
| SEC-001 | Hoch | `X-Forwarded-For` wurde jedem Client geglaubt: Mit gefälschtem Header ließ sich das Verbindungslimit pro IP umgehen (Probe: 12 von 12 Verbindungen akzeptiert). | **Behoben** – Header nur von `127.0.0.1`/`::1` oder `TRUSTED_PROXIES`, es zählt der letzte (vom Proxy angehängte) Eintrag. |
| SEC-002 | Hoch | Ein einzelnes Skript konnte alle 40 Räume mit Einzelspielerpartien belegen (Denial of Service für alle anderen). | **Behoben** – `MAX_ROOMS_PER_IP` (Standard 3) begrenzt gleichzeitig eröffnete Partien je Adresse. |
| SEC-003 | Mittel | Snapshots enthielten Positionen aller Spieler: ein manipulierter Client hätte alle Gegner durch Wände sehen können (Wallhack). | **Behoben** – Sichtbarkeitsfilter je Empfänger (Nahbereich 22 m immer, bis 260 m nur mit Sichtlinie, 0,6 s Nachlauf). Lebend-Status und K.-o.-Zahlen kommen als Liste ohne Positionen. Treffer-/Schuss-Effekte nur, wenn Schütze oder Opfer sichtbar. |
| SEC-004 | Mittel | Bestenliste: Jeder konnte unter fremdem Namen spielen und dessen Statistik verändern. | **Behoben** – zufälliger Geräteschlüssel im Browser, der Server speichert nur den SHA-256-Hash. Der erste gewertete Besitzer behält den Namen; andere Geräte werden beim Beitritt abgewiesen, ihre Partien zählen nicht. |
| SEC-005 | Niedrig | Keine Ursprungsprüfung für Socket.IO (fremde Seiten konnten Verbindungen aufbauen). | **Behoben** – `allowRequest` vergleicht `Origin` mit `Host`/`X-Forwarded-Host` bzw. `ALLOWED_ORIGINS`; sonst HTTP 403. |
| SEC-006 | Niedrig | Keine Sicherheits-Header. | **Behoben** – CSP (`script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'` …), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `COOP`, `Permissions-Policy`. |
| SEC-007 | Niedrig | `/api/` ohne Anfragebegrenzung. | **Behoben** – 40 Anfragen je 10 s und IP, danach HTTP 429 mit `Retry-After`. |
| SEC-008 | Niedrig | `uncaughtException` wurde nur protokolliert; der Prozess lief in unklarem Zustand weiter. | **Behoben** – protokollieren, Datenbank sauber schließen, mit Code 1 beenden; systemd startet neu (`Restart=on-failure`). |

`npm audit`: 0 bekannte Schwachstellen.

## Nachweise

- `test/security.test.js` (8 Tests): IP-Auflösung mit/ohne vertrauenswürdigen Proxy, Ursprungsprüfung, Geräteschlüssel, Rate-Limiter, Raumlimit je IP über `RoomManager`, Namensschutz (Beitritt und Datenbank), Sichtbarkeitsfilter (ferner Bot fehlt, naher Bot enthalten, Liste vollständig, Ausgeschiedene sehen alles).
- Live-Prüfung gegen laufenden Server: Header vorhanden, Socket.IO mit fremdem `Origin` → 403, gleicher Ursprung → 200, Smoke-Test grün.
- Browser (Chromium): Einzelspieler und Mehrspieler (Browser + zweiter Client) ohne CSP- oder Konsolenfehler.

## Bewusst offen / Hinweise für den Betrieb

- Der Namensschutz hängt am Browserspeicher. Wer ihn löscht, verliert den Namen für dieses Gerät. Ein Admin kann einen Namen mit `DELETE FROM name_owners WHERE name='…'` freigeben (siehe README).
- Der Sichtbarkeitsfilter verhindert das Auslesen verdeckter Gegner. Zielhilfen (Aimbots) gegen sichtbare Gegner verhindert er nicht. Dafür wäre eine statistische Erkennung nötig (nicht umgesetzt).
- `ALLOWED_ORIGINS` muss gesetzt werden, wenn das Spiel über eine andere Domain eingebettet oder über einen Proxy ohne `Host`-Weitergabe betrieben wird.
