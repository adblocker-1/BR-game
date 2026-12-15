# UX Spec: Touch-Steuerung (Handy und Tablet)

> **Status**: Umgesetzt und geprüft · **Datum**: 2026-12-15 · **Dichte**: knapp (Wireframe + Stichpunkte)
> **Ziel**: Kumo Royale auf dem Handy im Browser vollständig spielbar machen, ohne die Maus-/Tastatursteuerung zu verändern.

## Purpose & Player Need

Spielende auf Handy oder Tablet sollen dieselbe Partie spielen wie am PC: laufen, umsehen, zielen, schießen, springen, ducken/sliden, vom Drachen abspringen, gleiten, Waffen aufnehmen und wechseln. Pointer Lock, Tastatur und Mausrad gibt es dort nicht.

## Player Context on Arrival

- Hält das Gerät meist im Querformat mit beiden Daumen; im Hochformat nur das Menü.
- Spielt oft unterwegs: schwächere GPU, kleiner Bildschirm, Finger verdecken Teile des Bildes.

## Navigation Position

Menü → Lobby → **Partie (Touch-HUD)** → Ergebnis. Das Touch-HUD ersetzt nur in der Partie die Tastatur-/Mausbedienung; die anderen Bildschirme sind schon tippbar.

## Entry & Exit Points

- **Erkennung**: `pointer: coarse` oder `maxTouchPoints > 0` und kein feiner Zeiger als Hauptgerät → Touch-Modus. In den Einstellungen umschaltbar (Automatisch / Touch / Maus & Tastatur).
- **Start**: Overlay „Tippen zum Spielen“ statt „Klicken für Pointer Lock“; versucht Vollbild und Querformat (scheitert still, z. B. auf dem iPhone).
- **Pause**: Taste ⏸ oben → gleiches Overlay mit „Weiterspielen“ und „Partie verlassen“.

## Layout Specification

### ASCII Wireframe (Querformat)

```
┌──────────────────────────────────────────────────────────────┐
│ Zone/Ring      ⏸  👥                              [Minikarte] │
│ Entfernung                                          X übrig   │
│                                                     Killfeed  │
│                          +  (Fadenkreuz)                      │
│  [🔫]                                                [E Nehmen]│
│                                                  [⤓]          │
│   ( Joystick, frei        Umsehen: rechte Hälfte      [⤒]     │
│     platzierbar )         ziehen                   (( 🔫 ))   │
│        LP ███████  Schild ███   [1][2][3]                     │
└──────────────────────────────────────────────────────────────┘
```

### Layout Zones

| Zone | Inhalt |
|---|---|
| Linke Hälfte (unter dem oberen Viertel) | Bewegungs-Joystick erscheint dort, wo der Daumen aufsetzt |
| Rechte Hälfte, freie Fläche | Ziehen = Kamera drehen |
| Rechts unten | Feuer (groß), Springen, Ducken/Slide, kontextabhängig Aufnehmen |
| Links Mitte | Zweite Feuertaste (Feuern und gleichzeitig mit rechts zielen) |
| Unten Mitte | Lebens-/Schildbalken und tippbare Waffenplätze 1–3 |
| Oben Mitte | Pause und Teilnehmerübersicht |

### Component Inventory

| Element | Größe | Verhalten |
|---|---|---|
| Joystick | Basis 120 px, Knopf 54 px | Totzone 18 %; 8 Richtungen; ≥ 92 % Auslenkung nach vorn = automatischer Sprint (Ring leuchtet) |
| Feuer rechts | 84 px | Halten = Dauerfeuer; Ziehen auf der Taste dreht zusätzlich die Kamera |
| Feuer links | 60 px | Halten = Dauerfeuer |
| Springen | 64 px | Halten wie Leertaste; auf dem Drachen beschriftet „Abspringen“ |
| Ducken/Slide | 60 px | Halten wie `C`; im Sprint = Slide; im Gleitflug „Sinken“ (wie Shift) |
| Aufnehmen | 60 px | Nur sichtbar, wenn eine Waffe in Reichweite ist |
| Waffenplätze | ≥ 48 px hoch | Tippen = Waffe wählen |
| Pause, Übersicht | 44 px | Umschalten |

### Information Hierarchy

1. Fadenkreuz und Ziel → 2. Leben/Schild → 3. Zone und Minikarte → 4. Waffen → 5. Killfeed.

## States & Variants

| Zustand | Änderung am Touch-HUD |
|---|---|
| Auf dem Drachen | Nur Springen („Abspringen“) und Umsehen; Joystick, Feuer und Ducken ausgeblendet |
| Gleitflug | Joystick lenkt, Ducken-Taste wird „Sinken“; Feuer, Springen ausgeblendet |
| Am Boden | Alle Tasten |
| Ausgeschieden | Touch-HUD aus; Tippen = nächste Person beobachten |
| Hochformat | Hinweis „Bitte ins Querformat drehen“ |
| Pause/Overlay | Touch-HUD aus, Eingaben werden zurückgesetzt |

## Interaction Map

| Geste | Aktion | Maus/Tastatur-Entsprechung |
|---|---|---|
| Daumen links ziehen | Laufen | WASD |
| Joystick ganz nach vorn | Sprinten | Shift |
| Rechts ziehen | Kamera/Zielen | Maus |
| Feuer halten | Angreifen | Linksklick |
| ⤒ | Springen / Abspringen | Leertaste |
| ⤓ halten | Ducken; im Sprint Slide; im Gleitflug sinken | C / Shift |
| „Nehmen“ | Waffe aufnehmen/tauschen | E |
| Waffenplatz antippen | Waffe wählen | 1/2/3, Mausrad |
| 👥 | Teilnehmerübersicht | Tab |
| ⏸ | Pause | Esc |

Mehrere Finger gleichzeitig werden einzeln verfolgt (Pointer Events mit `pointerId`).

## Data Requirements

Keine neuen Serverdaten. Der Client erzeugt dieselben Tastenbits (`KEY.*`), Blickwinkel und Waffenwahl wie am PC. Damit gelten Servervalidierung, Vorhersage und Anti-Cheat unverändert.

## Events Fired

Keine neuen Netzwerkereignisse. Vibration (falls verfügbar) bei Treffer am Gegner (kurz) und erlittenem Schaden (länger).

## Transitions & Animations

- Joystick erscheint am Aufsetzpunkt und verschwindet beim Loslassen (150 ms).
- Gedrückte Tasten werden kleiner und heller (Rückmeldung ohne Ton).

## Input Method Completeness Checklist

- [x] Bewegung, Sprint, Sprung, Ducken, Slide
- [x] Umsehen/Zielen, Feuern (auch gleichzeitig mit Zielen)
- [x] Drachen-Absprung, Gleiten, schneller Sinken
- [x] Aufnehmen, Waffenwahl
- [x] Teilnehmerübersicht, Pause, Partie verlassen, Ton (im Pause-Overlay)
- [x] Zuschauen: nächste Person durch Tippen

## Accessibility

- Touch-Ziele mindestens 44–48 px (WCAG 2.5.5 Zielgröße).
- Empfindlichkeit der Kamera über denselben Regler wie die Maus.
- Tasten mit Symbol **und** kurzer Beschriftung, nicht nur Farbe.

## Localization Considerations

Beschriftungen kurz halten (max. 9 Zeichen: „Abspringen“, „Nehmen“, „Sinken“).

## Leistung (Handy)

- Touch-Geräte starten auf Grafikstufe „Niedrig“, solange nichts gespeichert ist.
- Pixelverhältnis bleibt auf der Stufe begrenzt (Niedrig = 1).

## Acceptance Criteria

1. Auf einem emulierten Handy (Querformat) lässt sich eine Partie vom Drachen bis zum Kampf ohne Tastatur spielen.
2. Gleichzeitig laufen, zielen und feuern funktioniert (drei Finger).
3. Am PC ändert sich nichts: Pointer Lock, Tasten und Maus funktionieren wie bisher.
4. Keine Seitenfehler; Seite scrollt/zoomt beim Spielen nicht.
5. Hochformat zeigt den Drehhinweis.

## Open Questions

- Zielhilfe (Aim Assist) für Touch? Erst nach Spieltests entscheiden.
- Frei verschiebbare Tasten (HUD-Editor) – später.

## Review (/ux-review, 2026-12-15)

Geprüft auf einem emulierten Pixel 7 im Querformat (863 × 360 CSS-Pixel) mit echten Mehrfinger-Touch-Ereignissen (Chrome DevTools Protocol) und am Desktop (1280 × 720).

| Kriterium | Ergebnis |
|---|---|
| 1. Partie ohne Tastatur vom Drachen bis zum Kampf | **Bestanden.** Umsehen (+0,50 rad bei 96 px Wischen), Abspringen, Sinken bis zur Landung, Laufen mit automatischem Sprint (9,5 m/s), Slide (10,4 m/s), Pause und Fortsetzen |
| 2. Laufen, zielen und feuern gleichzeitig | **Bestanden.** Drei Finger: Tastenbits FWD+SPRINT+FIRE, gleichzeitig −0,25 rad Drehung über die Feuertaste |
| 3. PC unverändert | **Bestanden.** Touch-HUD unsichtbar, Pointer Lock, Drachenabsprung mit Leertaste, Grafikstufe „Hoch“ |
| 4. Keine Seitenfehler, kein Scrollen/Zoomen | **Bestanden.** Keine Konsolenfehler; `touch-action: none` in der Partie |
| 5. Drehhinweis im Hochformat | **Bestanden** |

**Behobene Funde während des Reviews**

- Die Springen-Taste überlagerte auf niedrigen Bildschirmen (360 px) den Killfeed. Die Tasten bilden jetzt einen Daumenbogen um die Feuertaste, und der Killfeed zeigt auf Touch-Geräten höchstens zwei Einträge.
- Ohne Daumen war nicht zu erkennen, wo der Joystick liegt. Er zeigt jetzt eine halbtransparente Ruhestellung links unten (auf dem Drachen ausgeblendet).
- Die Taste „Sinken/Ducken“ wechselte ihre Bedeutung bei der vorhergesagten Landung. Dadurch liefen Client und Server kurz auseinander. Die Bedeutung gilt jetzt für den ganzen Tastendruck.

**Leistung (/perf-profile, Handy-Emulation, Stufe Niedrig):** 505 Draw-Calls, 0,54 Mio. Dreiecke und eine Renderauflösung von 863 × 360 auf dem Drachen. Das Projekt hat keine festen Leistungsbudgets (`NOT ASSESSED`). Bildraten auf echten Geräten lassen sich hier nicht messen, weil der Testbrowser ohne GPU rendert (1–3 FPS).

**Offen:** Test auf echten Geräten (iPhone/Safari: kein Vollbild-API, Notch-Ränder über `safe-area-inset`), Zielhilfe, frei verschiebbare Tasten.
