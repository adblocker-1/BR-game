# Quick Design Spec: Größere, detailreichere Karte und 24 Spieler

**Type**: Addition (mehrere Systeme: Welt, Zone, Partiegröße, Darstellung)
**System**: Weltgenerator (`shared/world.js`, `shared/districts.js`), Zone (`shared/constants.js`, `server/game/Zone.js`), Partie (`server/game/Room.js`), Darstellung (`client/src/scene/`)
**GDD Reference**: Kein GDD vorhanden (workflow: minimal). Grundlage: README „Funktionen“ und der bestehende Code.
**Date**: 2026-12-15

## Change Summary

Die Arena wächst von 600 × 600 m auf 900 × 900 m (2,25-fache Fläche) und bekommt mehr Orte und neue Objektarten. Eine Partie hat standardmäßig 24 Teilnehmer (vorher 12), einstellbar bis 32. Menschen werden wie bisher mit KI aufgefüllt.

## Motivation

Mehr Spieler brauchen mehr Raum, sonst kämpfen alle schon in der ersten Minute. Die Fläche pro Teilnehmer bleibt etwa gleich (vorher 30 000 m², jetzt 33 750 m²). Damit die größere Fläche nicht leer wirkt, steigt die Zahl der Orte und Objekte mit, und es kommen neue Objektarten dazu.

## New Rules / Values

### Arena und Gelände
| Parameter | Alt | Neu | Begründung |
|---|---|---|---|
| `ARENA_HALF` | 300 | 450 | 900 m Kantenlänge, Fläche ×2,25 |
| Gelände | sanfte Wellen (±6 m) | zusätzlich breite Hügel im Außenbereich (ab 140 m vom Zentrum, bis ~8 m) | Aussichtspunkte für Präzisionsgewehre, Deckung durch Kuppen |
| Bezirke (große Gebäude) | 3 | 7 (4 neue im Außenring) | jeder Kartenteil hat ein Ziel mit sicherer Beute |
| Dörfer | 19 auf 3 Ringen (68/148/240 m) | 34 auf 4 quadratischen Ringen (4/7/10/13 Dörfer, auf den Achsen ~80/170/260/350 m, in den Diagonalen bis ~490 m) | gleichmäßige Abdeckung bis in die Kartenecken |
| Kistenstapel / Mauern / Felsen / Bäume | 85 / 69 / 124 / 416 | 190 / 155 / 280 / 940 | Dichte bleibt gleich |
| Offene Beutepunkte / Blumen | 125 / 715 | 280 / 1600 | dito |

### Neue Objektarten (mit Kollision, auf Server und Client identisch)
| Typ | Anzahl | Spielwirkung |
|---|---|---|
| Brunnen (`well`) | 1 in jedem Dorf | Deckung in der Dorfmitte, Beutepunkt daneben |
| Schrein (`shrine`) | 28, frei verteilt | kleiner Orientierungspunkt mit sicherem Beutepunkt (Spawnchance 90 %) |
| Wachturm (`tower`) | 12 | weithin sichtbares Wahrzeichen; vier Pfosten als Deckung, darunter Beute |
| Heukarren (`cart`) | 48 | halbhohe Deckung im offenen Gelände (überspringbar) |

### Zone
Startradius `ceil(450·√2) = 637 m`. Radien und Zeiten wachsen mit der Karte; Gesamtdauer ~9,8 statt ~8,75 Minuten:

| Phase | Warten | Schrumpfen | Radius | Schaden/s |
|---|---|---|---|---|
| 1 | 95 s | 65 s | 380 m | 2 |
| 2 | 70 s | 50 s | 275 m | 3 |
| 3 | 55 s | 45 s | 180 m | 4 |
| 4 | 42 s | 38 s | 100 m | 6 |
| 5 | 30 s | 28 s | 45 m | 8 |
| 6 | 20 s | 22 s | 15 m | 12 |
| 7 | 12 s | 15 s | 0 m | 15 |

### Partiegröße
| Parameter | Alt | Neu |
|---|---|---|
| `DEFAULT_MAX_PLAYERS` | 12 | 24 |
| `MAX_PLAYERS_LIMIT` | 12 | 32 |
| KI-Namen | 20 | 32 (keine „Bot17“-Namen bei voller Partie) |
| Mindestabstand der Startpunkte | 102 m | 120 m (gleiche Suche mit 48 Versuchen) |

### Darstellung (Leistung)
- Gelände in Kacheln (Sichtkegel-Ausschnitt), Punktabstand Hoch/Mittel/Niedrig 1,75 / 2,5 / 3,5 m
- Gebäude-/Objekt-Batches räumlich in 300-m-Kacheln, feine Details nur bis 160 m
- Landschaftskarte 1536 → 2048 px, Grasmaske 768 → 1024 px (gleiche Auflösung pro Meter wie vorher)

## Affected Systems

| System | Impact | Action Required |
|---|---|---|
| Weltgenerator | mehr Objekte, neue Typen, Hügel | `shared/world.js`, `shared/districts.js` |
| Gelände-Shader | GLSL-Kopie der Höhenfunktion | identisch zu `terrainHeight` halten |
| Zone | neue Phasen | `shared/constants.js`, Test anpassen |
| Partie / KI | 24–32 Teilnehmer | Limits, Namen, Startpunkte |
| Netzwerk | größere Spielerliste je Snapshot | messen, Sichtfilter begrenzt Positionen |
| Client-Darstellung | größere Welt, neue Meshes | Kacheln, neue Objekte |
| UI | Lobby, Tabelle, Ergebnisliste mit 24–32 Zeilen | prüfen/scrollbar |

## Acceptance Criteria

- [x] Eine Partie startet mit 24 Teilnehmern (Einzelspieler: 1 Mensch + 23 KI) und endet mit genau einem Sieger.
- [x] `MAX_PLAYERS=32` funktioniert ebenfalls.
- [x] Die Welt ist für jeden Startwert auf Server und Client identisch (gleiche Funktion), alle 7 Bezirke sind begehbar.
- [x] Neue Objekte haben Kollision und erscheinen im Client.
- [x] Simulation: mittlere Partiedauer zwischen 7 und 11 Minuten, Zonen-Tode höchstens ~15 % aller Ausscheidungen.
- [x] Server: Tickzeit p95 für 24 Teilnehmer unter 3 ms; Snapshot je Spieler unter 2 KiB im Median.
- [x] Client „Niedrig“: Draw-Calls im Gleitflug höchstens auf dem Niveau vor der Änderung mit 12 Spielern (~800).
- [x] Keine Regression: alle bestehenden Tests, Smoke-Test, Browser-Partie ohne Fehler.

Ergebnisse: `production/polish/grosse-karte-report-2026-12-15.md`.

## GDD Update Required?

Nein (kein GDD). README (Funktionen, Konfiguration `MAX_PLAYERS`) wird aktualisiert.
