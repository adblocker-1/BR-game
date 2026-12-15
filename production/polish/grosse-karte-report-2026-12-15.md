# Bericht: Größere Karte und 24 Spieler (2026-12-15)

Umsetzung der Spezifikation `design/quick-specs/grosse-karte-24-spieler-2026-12-15.md`.
Messungen auf dem Cloud-Container (Node 22, Chromium mit SwiftShader, also ohne Grafikkarte).

## Was sich geändert hat

| Bereich | Vorher | Jetzt |
|---|---|---|
| Arena | 600 × 600 m | 900 × 900 m, Hügel im Außenbereich (bis ~10 m) |
| Große Gebäude | 3 | 7 (Speicher, Teehaus, Bibliothek und Halle in den Ecken) |
| Dörfer / Häuser | 19 / ~55–65 | 34 / ~115–130, auf quadratischen Ringen bis in die Ecken |
| Neue Objekte | – | ~31 Brunnen, 12 Wachtürme (Plattform zum Landen), 28 Schreine, 48 Heukarren |
| Beutepunkte | ~350–375 | ~820–880 |
| Teilnehmer | 12 (max. 12) | 24 (einstellbar 2–32), 32 KI-Namen |
| Zone | 7 Phasen, 525 s | 7 Phasen, 587 s, Startradius 637 m |
| Dunst | 50 % Sicht bei ~200 m | 50 % Sicht bei ~250 m |

## Leistung Server (`server-perf`, Tickzeit je Raum)

| Szenario | Tick Median | Tick p95 | Snapshot Median | Download je Spieler |
|---|---|---|---|---|
| 24 Teilnehmer, 1 Mensch | 0,13 ms | 0,37 ms | 890 B | ~14,6 KiB/s |
| 24 Teilnehmer, 24 Menschen | 0,27 ms | 1,72 ms | 630 B | ~10,2 KiB/s |
| 32 Teilnehmer, 32 Menschen | 0,40 ms | 3,08 ms | 717 B | ~12,0 KiB/s |

Vor der Optimierung lag 24/24 bei p95 8,3 ms und 32/32 bei 15,9 ms. Ursache laut CPU-Profil: Jeder
Sichtlinien-Strahl prüfte alle ~2 450 Hindernisse. Jetzt läuft der Strahl über das 16-m-Raster und prüft nur die
Felder entlang seines Wegs (exakt gleiches Ergebnis, Test vergleicht 8 000 zufällige Strahlen mit der alten
Prüfung). Der Geländestrahl springt mit einer sicheren Schrittweite (Steigungsgrenze 1,5, per Test geprüft).
Partiestart (Welt + Beute + Startpunkte): ~21 ms.

## Balance (Simulation, 20 Partien × 24 KI)

- Partiedauer: Median 466 s (416–562 s), Ziel 7–11 min erfüllt. `scripts/round-times.js`: Median 447 s.
- Ausscheiden durch die Zone: 6,5 % (1,5 je Partie), Ziel ≤ 15 %.
- Waffenanteile: Himmelsgewehr 34,6 %, Wirbel-MP 25,4 %, Schrotflinte 23,0 %, Präzisionsgewehr 5,4 %,
  Pistole 4,1 %, Klinge 0,9 %. Kopftreffer 19,5 %.
- Beobachtung: Das Himmelsgewehr bleibt auf der größeren Karte die häufigste Ausscheidungsursache.
  Kein Handlungsbedarf für diese Änderung, aber ein Kandidat für die nächste Balance-Runde.

## Leistung Client (Draw-Calls im Gleitflug kurz nach dem Start, 24 Figuren in der Luft)

| Stufe | Draw-Calls gesamt | davon Welt | davon Figuren | Dreiecke |
|---|---|---|---|---|
| Niedrig | 633 | 299 | 318 | 0,89 Mio. |
| Mittel | 842 | 407 | 322 | 1,43 Mio. |
| Hoch | 698 | 411 | 151 | 1,69 Mio. |

(Kamerapositionen unterscheiden sich je Lauf, daher schwanken die Figurenanteile.) Gelände in 6 × 6 Kacheln,
Gebäude in 300-m-Kacheln, feine Details in 150-m-Kacheln bis 160 m Entfernung. Ziel „Niedrig ≤ ~800“ erfüllt.

## Prüfungen

- `npm test`: 61 von 61 bestanden (neu: `test/bigmap.test.js` mit Strahl-Vergleich, Steigung, Wahrzeichen,
  Landen auf dem Wachturm, KI-Namen und kompletten Partien mit 24 und 32 Teilnehmern).
- Smoke-Test gegen laufenden Server: bestanden (1 Mensch + 23 KI; Mehrspieler 2 Menschen + 22 KI).
- Browser + zweiter Socket-Client in einem Mehrspieler-Raum: beide sehen 24 Teilnehmer, keine Fehler.
- Tab-Übersicht zeigt 24 Zeilen zweispaltig ohne Scrollen; die Ergebnisliste scrollt innerhalb des Fensters.
