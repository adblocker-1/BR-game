# Leistungs- und Code-Bericht – 15.12.2026

Erstellt mit den Skills `/perf-profile` und `/code-review` (Claude Code Game Studios). Messung im Container mit Chromium und Software-Grafik (SwiftShader), 1366×768. Absolute Bildraten sind dort nicht aussagekräftig; verglichen werden Draw-Calls, Dreiecke und Rechenzeit, die auf echter Hardware genauso anfallen.

## Client: Ergebnisse

### Größter Kostentreiber vorher

Im Gleitflug (alle 12 Figuren sichtbar) entfielen auf Qualitätsstufe **Niedrig** 577 von 796 Draw-Calls auf die Figuren. Jede Figur besteht aus ~60 Teilen, fast jedes mit eigener Umrisslinie (doppelte Dreiecke). Dazu kamen 346 000 Dreiecke Gelände und dichte Vegetation bis 430 m – auch auf „Niedrig“.

### Umgesetzt

| Maßnahme | Wirkung |
|---|---|
| **Detailstufen für Figuren:** Teile und Umrisse, die auf dem Bildschirm kleiner als wenige Pixel wären, werden ab 24/18/12 m (Hoch/Mittel/Niedrig) bzw. 65/50/38 m nicht mehr gezeichnet. Umsetzung über eine eigene Render-Ebene, damit die Animation Sichtbarkeiten weiter frei setzen kann. | Figuren im Gleitflug auf Niedrig: 577 → ~200 Draw-Calls. Im Bildvergleich auf 5–55 m kein sichtbarer Unterschied. |
| **Gelände-Auflösung je Stufe:** 1,5 / 2 / 3 m Punktabstand | Niedrig: 346 000 → 87 000 Dreiecke |
| **Sichtweite Vegetation** 100 / 80 / 50 % | Niedrig: deutlich weniger Baumkronen in der Ferne |
| **Sichtweite Beute** 145 / 120 / 95 m (Modell 55 / 45 / 35 m) | weniger Draw-Calls bei vielen Beutestücken |
| **Effekt-Pools:** Leuchtspuren, Mündungsfeuer, Trefferstern, Staub, Funken behalten Mesh und Material | keine neuen Materialien pro Schuss mehr, weniger Speicherumschlag |
| **Beute teilt** Lichtsäulen-/Ring-Geometrie und Material je Farbe | Geometrien im Speicher: 661 → 297 (Hoch) |

### Messwerte

Gleitflug, alle Figuren sichtbar (Kamera zufällig über der Karte, daher ±10 %):

| Stufe | Draw-Calls vorher → nachher | Dreiecke vorher → nachher |
|---|---|---|
| Niedrig | 796 → 332 | 1,61 Mio. → 0,80 Mio. |
| Mittel | 638 → 462 | 1,50 Mio. → 1,43 Mio. |
| Hoch | 823 → 623 | 1,96 Mio. → 1,77 Mio. |

JavaScript je Bild (Logik + Animation, ohne Rendern): Median 0,3 ms, unverändert.

## Server

| Wert | Vorher | Nachher |
|---|---|---|
| Tickzeit je Raum (12 Teilnehmer), Median | 0,054 ms | 0,086 ms |
| Tickzeit p95 | 0,218 ms | 0,609 ms |
| Snapshot je Spieler, Median | 838 B | 618 B |
| Download je Spieler | ~12,6 KiB/s | ~9,6 KiB/s |

Die Tickzeit steigt durch den Sichtbarkeitsfilter (Sichtlinien-Prüfungen, mit Zwischenspeicher). Auch p99 (1,0 ms) liegt weit unter dem Budget von 33 ms je Tick: rechnerisch über 50 Räume pro CPU-Kern. Dafür sinkt die Datenmenge je Spieler um ein Viertel.

## Code

| Maßnahme | Nachweis |
|---|---|
| Bewegungsvorhersage und Server-Abgleich aus `game.js` in `client/src/prediction.js` ausgelagert (ohne Three.js) | 6 neue Tests: gleiche Physik ergibt keinen Versatz, Korrektur wird weich ausgeblendet, große Sprünge sofort, Liste begrenzt |
| `Bot.think` (166 Zeilen) → `fight`, `walkToGoal`, `avoidZone`, `handleStuck`, `toInput` | 12 KI-Partien mit festen Startwerten bitgenau identisch vor/nach |
| `Bot.evaluate` (112) → `pickTarget`, `planLanding`, `planZoneEscape`, `planLoot`, `planExplore` | dito |
| `createWorld` (214) → `createPlacer`, `scatter`, `placePlaza`, `placeVillages`, `placeCoverAndNature`, `placeOpenLootAndFlowers`, `placeGroves` | SHA-256 der erzeugten Welten für 6 Startwerte identisch |
| `openDatabase` (128) → `loadDriver`, `openFile`, `prepareStatements`, `createRecorder`, gebündelte Fehlerbehandlung | Datenbank-Tests grün |

Tests gesamt: 31 → 50, alle grün (~1,5 s).

### Bewusst offen

Die großen Darstellungsfunktionen im Client sind nicht aufgeteilt: `CharacterModel.update` (333 Zeilen), `CharacterModel`-Konstruktor (219), `addInterior` (180), `uniform` (143), `buildGrass` (135). Sie erzeugen nur Bilder; ohne automatische Bildvergleiche wäre das Risiko sichtbarer Fehler beim Umbau hoch. Empfehlung: zuerst Referenz-Screenshots je Figur/Pose als Test anlegen, dann aufteilen.

### Hinweis zur Testumgebung

Zwei gleichzeitige Browser im Container blockieren sich gegenseitig (Software-Grafik auf 4 Kernen; die zweite Seite lädt ~50 s, auch auf dem unveränderten Hauptzweig). Der Mehrspielertest lief deshalb mit einem echten Browser und einem zweiten Netzwerk-Client.
