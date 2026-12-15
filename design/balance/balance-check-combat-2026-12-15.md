# Balance-Check Kampf – 15.12.2026

Erstellt mit dem Skill `/balance-check`. Grundlage: `shared/weapons.js`, Serverlogik `server/game/Room.js`, KI `server/game/Bot.js`.

## Befund vorher

- **Himmelsgewehr dominiert:** 133 Schaden/s, präzise bis 130 m, auf jeder Entfernung bis ~90 m die beste Waffe. 43 % aller Ausschaltungen in 40 simulierten KI-Partien.
- Pistole praktisch nutzlos (2,5 % der Ausschaltungen), Klinge 0 %, Schrotflinte nur auf < 6 m knapp vorne.

## Änderungen

| Waffe | Vorher | Nachher | Rolle |
|---|---|---|---|
| Energieklinge | 28 Schaden / 0,55 s | 34 / 0,5 s, **50 % gehen am Schild vorbei** | Finisher gegen Schilde |
| Kirschpistole | 17 / 0,3 s, Streuung 0,012, Kopf ×1,5 | 21 / 0,28 s, Streuung 0,008, Kopf ×1,75, Reichweite 100 m, Abfall 40→100 m auf 75 % | Präzise Zweitwaffe für 25–90 m |
| Wirbel-MP | 10 / 0,09 s, Streuung 0,04 | 11 / 0,085 s, Streuung 0,032, Abfall 12→45 m auf 50 %, leichter Streuungszuwachs | Nahkampf 0–18 m |
| Taifun-Schrotflinte | 8×10 / 0,9 s | 8×13 / 0,9 s, Abfall 6→24 m auf 35 % | Ein Treffer aus nächster Nähe (104) |
| Himmelsgewehr | 20 / 0,15 s, Streuung 0,016 | 17 / 0,16 s, Streuung 0,01, **Streuung wächst bei Dauerfeuer** (+0,005/Schuss, max. +0,022, Abbau 3,5/s), Abfall 60→130 m auf 70 % | Mittlere Distanz 15–70 m, in Feuerstößen |
| Mondlicht-Präzisionsgewehr | 78 / 1,4 s | 80 / 1,4 s | Große Distanz, Kopftreffer ×2 = sofortiges Ausschalten |

Dazu: Das Fadenkreuz zeigt die aktuelle Streuung (Grundstreuung × Bewegung + Zuwachs), die KI wählt Waffe und Abstand nach den neuen Rollen.

## Rechnerische Prüfung (perfektes Zielen auf stehendes Ziel)

Zeit bis zum Ausschalten von 100 LP ohne Schild, in Sekunden (Median aus 300 Versuchen mit Streuung):

| Waffe | 3 m | 6 m | 10 m | 15 m | 25 m | 40 m | 60 m | 90 m | 130 m |
|---|---|---|---|---|---|---|---|---|---|
| Klinge | 1,00 | – | – | – | – | – | – | – | – |
| Pistole | 1,12 | 1,12 | 1,12 | 1,12 | 1,12 | 1,12 | 1,12 | 1,68 | – |
| MP | 0,76 | 0,76 | **0,68** | **0,68** | 1,70 | 6,54 | – | – | – |
| Schrotflinte | **0,00** | **0,00** | 0,90 | 2,70 | – | – | – | – | – |
| Gewehr | 0,80 | 0,80 | 0,80 | 0,80 | **0,80** | **0,80** | 1,44 | 4,00 | – |
| Präzisionsgewehr | 1,40 | 1,40 | 1,40 | 1,40 | 1,40 | 1,40 | 1,40 | **1,40** | **1,40** |

Fett = schnellste Waffe in dieser Entfernung. Jede Waffe außer Pistole und Klinge gewinnt einen eigenen Bereich. Die Pistole ist auf 60 m schneller als das Gewehr (Streuungszuwachs), bleibt aber durch ihre Seltenheit „Gewöhnlich“ die Einstiegswaffe.

## Simulation (40 KI-Partien, gleiche Startwerte)

| Ausscheiden durch | Vorher | Nachher |
|---|---|---|
| Himmelsgewehr | 43 % | 28,4 % |
| Wirbel-MP | 21 % | 28,6 % |
| Taifun-Schrotflinte | 15 % | 20,2 % |
| Präzisionsgewehr | 9 % | 6,8 % |
| Kirschpistole | 2,5 % | 6,4 % |
| Zone | ~10 % | 9,5 % |

Partiedauer im Median: 392 s → 398 s. Kopftreffer-Anteil 21,9 % → 19,3 %.

## Offen

- Die Klinge erzielt in KI-Partien weiterhin kaum Ausschaltungen, weil die KI sie nur ohne Munition nutzt. Ihre neue Rolle (Schilddurchschlag) wirkt vor allem für menschliche Spieler. Das sollte ein Spieltest mit Menschen bestätigen.
- Die Werte sind mit KI-Spielern simuliert. Menschliche Treffsicherheit (vor allem mit Präzisionsgewehr und Pistole) liegt anders. Nach einem Spieltest erneut prüfen.

Nachweis: `test/weapons.test.js` (5 Tests: Abfall monoton und begrenzt, beste Waffe je Entfernung, Streuungszuwachs begrenzt und abbauend, Server-Streuung und Waffenwechsel, Schilddurchschlag).
