// Changelog fürs Menü („Neuigkeiten“).
//
// So pflegst du es: Für jede neue Version oben einen Eintrag einfügen, der
// neueste steht immer zuerst. `version` muss zur Version in package.json passen
// (ein Test prüft das). `type` ist 'neu', 'besser' oder 'fix'.

export const CHANGELOG = [
  {
    version: '1.36.0',
    date: '2026-12-18',
    title: 'Neue Anordnung der Anzeigen',
    changes: [
      { type: 'besser', text: 'Die Minikarte steht jetzt oben links, darunter Zone und Weg zur Zone. Oben rechts zählen kleine Felder Übrige, Teams und K. o., darunter die Abschussliste.' },
      { type: 'besser', text: 'Unten links stehen dein Team und darunter deine eigene Anzeige mit Name, Schild (vier Platten zu je 25) und Lebenspunkten.' },
      { type: 'neu', text: 'Unten rechts stehen alle Waffen untereinander, jede mit Bild, Name, Stufe und Munition. Die Klinge liegt schmal oben drüber. Die Waffe in der Hand ist größer, gelb unterstrichen und ragt nach links heraus; beim Wechseln gleitet die Markierung zur neuen Waffe. Magazin groß, Reserve klein, rot wenn das Magazin fast leer ist. Die Granaten stehen darunter.' },
      { type: 'besser', text: 'Der Höhenmesser beim Absprung ist kleiner und steht jetzt rechts.' },
    ],
  },
  {
    version: '1.35.0',
    date: '2026-12-18',
    title: 'Nur noch Ich-Perspektive',
    changes: [
      { type: 'besser', text: 'Kumo Royale spielt sich jetzt immer in der 1. Person. Die Auswahl „Sicht“ im Menü ist weg, alle Partien (Einzel- und Mehrspieler, Solo, Duo und Squad) laufen in der Ich-Perspektive, und alle Spieler landen wieder in denselben Lobbys.' },
      { type: 'neu', text: 'Auf dem Drachen siehst du deine Figur noch von hinten und hast die ganze Karte im Blick. Sobald du abspringst, fährt die Kamera in gut einer Sekunde in die Augen deiner Figur: Im freien Fall und am Schirm bist du in der Ich-Sicht, beim Blick nach oben siehst du den offenen Schirm.' },
      { type: 'neu', text: 'Höhenmesser beim Absprung: Links zeigt ein Zettel deine Höhe über dem Boden, eine Skala bis zur Flughöhe mit roter Marke bei 20 m (dort öffnet der Schirm automatisch) und deine Fallgeschwindigkeit in km/h. Er erscheint nur nach dem Absprung vom Drachen und verschwindet bei der Landung.' },
      { type: 'besser', text: 'Der Drache fliegt höher (160 statt 92 m). Der freie Fall dauert dadurch etwa doppelt so lange.' },
      { type: 'neu', text: 'Am Steuer sitzt du im Fahrzeug: im Jeep mit Lenkrad, Motorhaube und Scheibenrahmen vor dir, auf dem Motorrad mit dem Lenker im Blick.' },
      { type: 'neu', text: 'Nach dem Ausscheiden schaust du anderen Spielern direkt über die Augen zu und siehst, wohin sie blicken.' },
      { type: 'fix', text: 'Das Bild zeigte die Kamera ein Bild zu spät (fiel bei schnellen Drehungen als leichtes Nachziehen auf). Das eigene Fahrzeug blieb nach weiten Sprüngen manchmal unsichtbar.' },
    ],
  },
  {
    version: '1.34.0',
    date: '2026-12-18',
    title: 'Mehr Bilder pro Sekunde',
    changes: [
      { type: 'besser', text: 'Das Spiel rechnet pro Bild deutlich weniger: Positionen werden nur noch für sichtbare Dinge berechnet, nicht für alle bis zu 25.000 Teile der Karte (ferne Beute, Fahrzeuge außer Sicht). In Tokio sinkt die Rechenzeit fürs Zeichnen dadurch auf etwa ein Drittel.' },
      { type: 'besser', text: 'Jeep, Sportwagen, Motorrad und Beute bestehen aus deutlich weniger Einzelteilen (drei Fahrzeuge: 87 statt 484 Zeichenaufrufe). Sie sehen genau gleich aus.' },
      { type: 'neu', text: 'Dynamische Auflösung (Einstellungen > Grafik, standardmäßig an): Fällt die Bildrate unter 60, wird das 3D-Bild in Stufen bis 70 % weicher gerechnet und wieder scharf, sobald das Gerät Luft hat. Menüs und Anzeigen bleiben immer scharf. Mit „FPS anzeigen“ siehst du die aktuelle Auflösung.' },
      { type: 'neu', text: 'Neue Option Pixeldichte für hochauflösende Bildschirme (Windows-Skalierung über 100 %): Niedrig 1×, Mittel 1,25×, Hoch 1,5×, Ultra 2× (volle Schärfe). Vorher rechnete jede Stufe bis zu 2×, also bis zu viermal so viele Pixel.' },
      { type: 'neu', text: 'Beim allerersten Start wählt das Spiel die Voreinstellung passend zur Grafikkarte: eingebaute Grafik (z. B. Intel) startet auf Mittel, Software-Grafik auf Niedrig, sonst Hoch. Wer schon Einstellungen gespeichert hat, behält sie.' },
      { type: 'besser', text: 'Figuren hinter dir oder außerhalb des Bilds werden nicht mehr gezeichnet und nur noch alle 0,1 s weiteranimiert. Sobald sie ins Bild kommen, sind sie sofort wieder in der richtigen Haltung.' },
    ],
  },
  {
    version: '1.33.0',
    date: '2026-12-18',
    title: 'Magazine und Nachladen',
    changes: [
      { type: 'neu', text: 'Jede Waffe hat ein Magazin: Pistole 12, Revolver 6, MP 30, Schrotflinte 6, Sturmflinte 8, Gewehr 30, MG 45, Falkenauge 10, Präzisionsgewehr 5, Panzerfaust 1 Rakete. Die Anzeige unten zeigt Schuss im Magazin / Reserve.' },
      { type: 'neu', text: 'Nachladen mit R (in der Tastenbelegung änderbar) oder automatisch, wenn das Magazin leer ist. Ein leeres Magazin dauert länger, weil zusätzlich durchgeladen wird. Höhere Seltenheit lädt schneller (bis −15 %). Ein Balken über der Mitte zeigt den Fortschritt.' },
      { type: 'neu', text: 'Nachladeanimationen in der Ich- und Schulterperspektive: Magazin raus, neues rein, Ladehebel ziehen; beim Revolver Trommel ausschwenken und Schnelllader; bei der Schrotflinte Patrone für Patrone, dazwischen schießen bricht ab; bei der Panzerfaust neuer Gefechtskopf. Andere Spieler sehen und hören dein Nachladen.' },
      { type: 'besser', text: 'Waffenwechsel, Einsteigen als Fahrer oder Niedergeschlagenwerden bricht das Nachladen ab. Die KI lädt in ruhigen Momenten nach.' },
    ],
  },
  {
    version: '1.32.0',
    date: '2026-12-17',
    title: 'Ich-Sicht überarbeitet, echter Zoom und Repetieren',
    changes: [
      { type: 'fix', text: 'Waffen in der 1. Person sind immer gut zu sehen: Präzisionsgewehr, Falkenauge, MG, MP und Sturmflinte saßen bis zu 65 cm vor dem Auge und wirkten winzig, der Revolver verschwand aus der Hüfte fast ganz unter dem Bildrand. Jetzt liegt jede Waffe am Griff in der Hand, gleich weit vor dem Auge.' },
      { type: 'fix', text: 'Die Waffe in der Ich-Sicht hat jetzt ein eigenes, festes Sichtfeld: Sie sieht bei jedem eingestellten Sichtfeld (60–100°) und jedem Zoom gleich aus und wird nicht mehr am Bildrand oder direkt vor der Kamera abgeschnitten.' },
      { type: 'besser', text: 'Echter Zoom beim Zielen: Die Vergrößerung wird jetzt richtig berechnet (vorher teilte das Spiel nur das Sichtfeld, bei 100° Sichtfeld blieb kaum Zoom übrig) und ist spürbarer: Pistole 1,35×, Revolver 1,5×, MP 1,5×, Schrotflinte 1,3×, Sturmflinte 1,4×, Gewehr 1,8×, MG 1,7×, Panzerfaust 1,6×, Falkenauge 3,5×, Präzisionsgewehr 6×.' },
      { type: 'neu', text: 'Das Präzisionsgewehr ist ein Repetierer: Nach jedem Schuss zieht die rechte Hand den Kammerstängel hoch, zurück und wieder vor, die leere Hülse fliegt heraus, dazu das Klacken des Verschlusses. Im Zielfernrohr nimmst du dafür kurz das Auge vom Okular. Andere Spieler sehen das Durchladen an deiner Figur.' },
    ],
  },
  {
    version: '1.31.0',
    date: '2026-12-17',
    title: 'Große Karte in der Hand (M)',
    changes: [
      { type: 'neu', text: 'Mit M klappst du eine große Papierkarte auf, die deine Figur mit beiden Händen vor sich hält, in der Ich- und in der Schulterperspektive. Noch einmal M, ein Klick oder Zielen klappt sie wieder zu. Laufen geht dabei weiter, schießen nicht.' },
      { type: 'neu', text: 'Auf der Karte: Gelände und Orte mit Planquadraten A–H und 1–8, aktuelle und nächste Zone mit Restzeit, gestrichelter Laufweg in die nächste Zone, dein Pfeil mit Blickrichtung, dein Team mit Namen und Zustand, gesehene Fahrzeuge, Drachenroute, Maßstab, Kompass und Legende.' },
      { type: 'besser', text: 'Die Stumm-Taste ist weg (M gehört jetzt der Karte). Die Lautstärke stellst du wie bisher in den Einstellungen ein. Wer den Ton früher mit M abgeschaltet hatte, hört ihn wieder.' },
    ],
  },
  {
    version: '1.30.0',
    date: '2026-12-17',
    title: 'Sprenggranaten und Rauchgranaten',
    changes: [
      { type: 'neu', text: 'Sprenggranaten und Rauchgranaten liegen als Beute herum und werden im Vorbeilaufen aufgesammelt (je Fund 2). Sie haben eigene Plätze neben den Waffen: höchstens 4 Spreng- und 3 Rauchgranaten.' },
      { type: 'neu', text: 'Werfen: G (Sprenggranate) bzw. H (Rauchgranate) gedrückt halten zeigt die Flugbahn mit Landepunkt und Wirkungskreis, Loslassen wirft. Granaten fliegen im Bogen gut 30 m weit, prallen von Wänden und Boden ab und rollen aus. Beide Tasten sind in der Tastenbelegung änderbar.' },
      { type: 'neu', text: 'Sprenggranate: zündet 3 Sekunden nach dem Wurf und blinkt immer schneller. Radius 7 m, im Kern 90 Schaden, am Rand noch 20 %. Wände schützen, das eigene Team bleibt heil, dich selbst trifft der halbe Schaden. Ein roter Pfeil warnt, wenn eine Granate neben dir liegt.' },
      { type: 'neu', text: 'Rauchgranate: eine dichte Wolke (6 m Radius) für 15 Sekunden. KI-Gegner sehen und beschießen niemanden durch den Rauch, Namensschilder verschwinden darin. Kugeln fliegen trotzdem durch.' },
      { type: 'neu', text: 'Die KI wirft Sprenggranaten auf Gegner und dorthin, wo jemand gerade hinter Deckung verschwunden ist, nebelt sich bei wenig Leben ein und läuft vor liegenden Granaten weg.' },
      { type: 'besser', text: 'Leistung: Alle Rauchwolken zusammen sind ein einziger Zeichenaufruf, die Flugbahn-Vorschau ebenso.' },
    ],
  },
  {
    version: '1.29.0',
    date: '2026-12-17',
    title: 'Shinkansen über Tokio',
    changes: [
      { type: 'neu', text: 'In Tokio rast 4- bis 5-mal pro Runde ein Shinkansen mit 270 km/h über das östliche Gleis der Hochbahn, abwechselnd von Norden und von Süden. Wer auf diesem Gleis steht, wenn der Zug kommt, scheidet sofort aus (auch im Duo und Squad ohne Niederschlagen).' },
      { type: 'neu', text: 'Warnung 8 Sekunden vorher: Die Signale an den Masten der Hochbahn blinken rot, am Gleis läutet eine Glocke, und wer in der Nähe ist, bekommt einen Hinweis. Steht deine Figur auf dem Gleis, erscheint „Shinkansen kommt!“. Der Zug hupt beim Einfahren und kurz bevor er dich erreicht.' },
      { type: 'neu', text: 'Sicher bist du auf dem westlichen Gleis neben den abgestellten Zügen, auf deren Dach oder unten auf der Straße.' },
      { type: 'besser', text: 'KI-Gegner räumen bei der Warnung das Gleis und laufen nicht darauf, solange der Zug unterwegs ist.' },
    ],
  },
  {
    version: '1.28.0',
    date: '2026-12-17',
    title: 'Fallschirm im Spiel, Klettergrenze und robustere Fahrzeuge',
    changes: [
      { type: 'neu', text: 'Fallschirm auch im Spiel: Springst du von etwas Hohem, öffnet die Sprungtaste nach dem Doppelsprung den Schirm, wenn du mindestens 3,6 m über dem Boden bist (doppelte Figurenhöhe). Ein Hinweis zeigt, wann das geht. Die Landung ist immer ohne Fallschaden. Anders als beim Absprung vom Drachen bist du am Schirm treffbar und kannst nicht schießen.' },
      { type: 'besser', text: 'Klettern geht höchstens 9 m hoch (etwa drei Stockwerke). Ist die Wand höher, rutschst du ohne Schaden langsam wieder herunter. Häuser in Bergtal und Kirschhof, der Turm, kleine Läden und die Hochbahn in Tokio bleiben erkletterbar, Hochhäuser, hohe Ruinen und der Fernsehturm nicht mehr.' },
      { type: 'fix', text: 'Bots sterben nicht mehr an Fallschaden: Sie klettern nicht mehr auf Hochhäuser und fangen tiefe Stürze mit Doppelsprung und Fallschirm ab (vorher in Tokio fast jeder fünfte Bot-Tod).' },
      { type: 'fix', text: 'Fahrzeuge nehmen keinen Schaden mehr, wenn sie über Bordsteine, Kuppen, Kraterränder oder Schutt hüpfen. Vorher zählte das Tempo den Hang hinauf als Aufprall, schon ein kleiner Hüpfer kostete bis zu 128 Lebenspunkte. Landungen machen erst ab 8 m Fallhöhe Schaden.' },
      { type: 'besser', text: 'Niedrige Hindernisse bis 2 m (Schutt, Kisten, Autowracks, Mauern, Zäune) bremsen Fahrzeuge nur noch ab, ohne Schaden. Ein Crash mit hohem Tempo gegen Häuser, Ruinen, Busse oder andere Fahrzeuge macht weiter Schaden.' },
    ],
  },
  {
    version: '1.26.0',
    date: '2026-12-17',
    title: 'Impressum und Datenschutz',
    changes: [
      { type: 'neu', text: 'Impressum und Datenschutzerklärung: unten rechts auf dem Startbildschirm und im Hauptmenü verlinkt (öffnen sich in einem neuen Tab), außerdem direkt unter /impressum und /datenschutz erreichbar.' },
      { type: 'neu', text: 'Die Datenschutzerklärung erklärt kurz und vollständig, was das Spiel speichert: Konto, Rangliste, Anmelde-Cookie und Einstellungen im Browser. Kein Tracking, keine Werbung, keine Inhalte von Drittanbietern.' },
    ],
  },
  {
    version: '1.25.0',
    date: '2026-12-17',
    title: 'Jeep, Sportwagen, Mitfahren, Schießen aus Fahrzeugen und Sprünge',
    changes: [
      { type: 'neu', text: 'Das Auto ist jetzt ein Jeep: kantiger Geländewagen mit großen Stollenreifen, Hardtop, Schlitzgrill, Rundscheinwerfern und Reserverad.' },
      { type: 'neu', text: 'Neuer Sportwagen für 2 Personen (Tokio): flacher Zweisitzer mit Keilnase, Fließheck, Diffusor, großem Heckflügel, Rennstreifen und roten Bremssätteln, das schnellste Fahrzeug im Spiel. Bei Höchsttempo schlagen Flammen aus dem Auspuff. Der Beifahrer kann aus dem Fenster schießen.' },
      { type: 'besser', text: 'Fahrzeugwerte neu abgestimmt. Tempo: Motorrad 86 km/h, Jeep 101 km/h, Sportwagen 137 km/h. Haltbarkeit: Jeep 520, Sportwagen 380, Motorrad 200 Lebenspunkte.' },
      { type: 'besser', text: 'Insassen nehmen weniger Schaden, je stabiler das Fahrzeug ist: auf dem Motorrad 100 %, im Sportwagen 75 %, im Jeep 50 % (Treffer beim Hinauslehnen, Unfälle, Explosionen).' },
      { type: 'neu', text: 'Mitfahren: Auf dem Motorrad und im Sportwagen haben 2 Personen Platz, im Jeep 4. Mit F steigst du ein (ans Steuer, wenn es frei ist, sonst auf den nächsten freien Platz). Zusteigen kann nur dein eigenes Team.' },
      { type: 'neu', text: 'Mitfahrer können mit allen Schusswaffen zielen und schießen, auch mit der Panzerfaust. Im Jeep lehnst du dich dabei aus dem Fenster und bist dann am Oberkörper treffbar, sonst schützt dich die Karosserie. Auf dem Motorrad sind beide treffbar.' },
      { type: 'neu', text: 'Neue Taste „Platz wechseln“ (Standard X, in der Tastenbelegung änderbar): wechselt auf den nächsten freien Platz, auch ans Steuer.' },
      { type: 'neu', text: 'Im Duo und Squad steigen KI-Teammitglieder bei dir ein, wenn du in der Nähe hältst, schießen aus dem Fahrzeug mit und steigen mit dir aus.' },
      { type: 'besser', text: 'Fahrphysik: Fahrzeuge kleben nicht mehr am Boden. Über Kuppen und Kanten heben sie mit Schwung ab, in der Luft lenkt nichts, harte Landungen machen Schaden.' },
      { type: 'besser', text: 'Fahrzeuge neigen sich mit dem Gelände nach vorn, hinten und zur Seite, in der Luft folgt die Nase der Flugbahn, beim Aufsetzen federn sie ein.' },
      { type: 'besser', text: 'Die Scheiben des Jeeps sind getönt und durchsichtig: Man sieht Fahrer und Mitfahrer im Innenraum.' },
      { type: 'besser', text: 'Fahrbare Fahrzeuge sind auch im verwüsteten Tokio heil: kein Ruß, keine Beulen, kein Rauch mehr (Rauch nur noch bei echtem Schaden).' },
    ],
  },
  {
    version: '1.24.1',
    date: '2026-12-17',
    title: 'Waffentexturen repariert',
    changes: [
      { type: 'fix', text: 'Die neuen Waffenmodelle erschienen auf dem Server ohne Texturen, weil die Sicherheitsregeln der Seite das Laden blockierten. Jetzt sind Metall, Holz und Kunststoff wieder zu sehen.' },
    ],
  },
  {
    version: '1.24.0',
    date: '2026-12-17',
    title: 'Echte Waffenmodelle',
    changes: [
      { type: 'neu', text: 'Alle zehn Waffen sind jetzt detaillierte 3D-Modelle echter Vorbilder (Pistole, Revolver, Uzi, Pump-Flinte, Saiga, AR-Gewehr, RPK, Dragunov, Repetierer, RPG) mit Metall-, Holz- und Kunststoff-Oberflächen.' },
      { type: 'besser', text: 'Hände sitzen am echten Griff: Stützhand an Pumpe, Handschutz oder Vordergriff, beide Hände an Pistole und Revolver.' },
      { type: 'besser', text: 'Beim Zielen liegen Kimme und Korn bzw. Rotpunkt und Zielfernrohr genau auf der Schusslinie der neuen Modelle.' },
      { type: 'besser', text: 'Seltenheit bleibt sichtbar: Emblem, Leuchtringe am Lauf und Kristall bei legendären Waffen.' },
      { type: 'besser', text: 'Kleine Downloads: alle Waffen zusammen etwa 3,5 MB (komprimierte Texturen und Geometrie). Quellen und Lizenzen in models/weapons/LIZENZ.txt.' },
    ],
  },
  {
    version: '1.23.0',
    date: '2026-12-16',
    title: 'Konten und Gastzugang',
    changes: [
      { type: 'neu', text: 'Vor dem Hauptmenü gibt es jetzt einen Startbildschirm: Anmelden, Konto anlegen (nur Benutzername und Kennwort) oder als Gast spielen.' },
      { type: 'neu', text: 'Mit „Angemeldet bleiben“ geht es 30 Tage lang direkt ins Hauptmenü. Im Menü steht, als wer du spielst, dort kannst du dich auch abmelden.' },
      { type: 'besser', text: 'Die Rangliste zählt nur noch angemeldete Spieler. Jeder Name gehört genau einem Konto, niemand kann unter deinem Namen spielen.' },
      { type: 'besser', text: 'Gäste bekommen automatisch einen Namen wie „Spieler4821“ und werden nicht gewertet.' },
      { type: 'besser', text: 'Kennwörter werden nur verschlüsselt (scrypt) gespeichert. Nach zu vielen falschen Versuchen wird die Anmeldung kurz gesperrt.' },
    ],
  },
  {
    version: '1.22.0',
    date: '2026-12-16',
    title: 'Flüssigeres Spiel bei viel Betrieb',
    changes: [
      { type: 'fix', text: 'Bei weniger als 30 FPS oder kurzen Hängern gingen Bewegungen verloren, die Figur wurde dann zurückgezogen. Eingaben werden jetzt pro Bild gesammelt gesendet und zur Sicherheit wiederholt.' },
      { type: 'besser', text: 'Gegner laufen gleichmäßiger: Der Puffer passt sich dem Netz an (kürzer bei gutem Netz, länger bei Schwankungen), und kommt ein Paket zu spät, werden Bewegungen kurz weitergerechnet statt anzuhalten.' },
      { type: 'neu', text: 'Neue Anzeige „Ping anzeigen“ (Grafik › Bild): Ping, Schwankung der Pakete und aktueller Puffer.' },
      { type: 'besser', text: 'Kleinere Datenpakete: Ausgeschiedene werden nach kurzer Zeit nicht mehr mitgeschickt (in vollen Tokio-Runden etwa halb so viele Daten).' },
    ],
  },
  {
    version: '1.21.0',
    date: '2026-12-16',
    title: 'Realistische 4K-Texturen',
    changes: [
      { type: 'neu', text: 'Neue Grafik-Einstellung „Texturen“ (Grafik › Welt): Gemalt oder Realistisch in 1K, 2K oder 4K.' },
      { type: 'neu', text: 'Realistisch zeigt Gras, Erdwege, Kopfsteinpflaster, Sand, Fels, Steinmauern, Hauswände, Dächer, Holz, Baumrinde sowie in Tokio Asphalt, Gehwege und Beton als echte Fotos mit Tiefenstruktur (Normal-Maps). Figuren, Laub und Himmel bleiben im Anime-Stil.' },
      { type: 'besser', text: 'Die Voreinstellung Ultra nutzt jetzt realistische 4K-Texturen. Niedrig, Mittel und Hoch bleiben im gemalten Look.' },
      { type: 'besser', text: 'Die Texturen sind stark komprimiert (KTX2) und laden im Hintergrund, das Spiel startet ohne Wartezeit.' },
    ],
  },
  {
    version: '1.20.0',
    date: '2026-12-16',
    title: 'Neues Grafik-Menü',
    changes: [
      { type: 'neu', text: 'Die Einstellungen haben jetzt Reiter: Allgemein, Grafik, Ton und Tasten.' },
      { type: 'neu', text: 'Grafik lässt sich einzeln einstellen: Auflösungsskala, Kantenglättung, Sichtfeld, FPS-Limit, FPS-Anzeige, Schatten, Kontaktschatten, Wasserspiegelung, Leuchten, Sichtweite, Gras & Pflanzen, Gelände- und Figurendetail, Partikel & Rauch, belebte Karte, Bildschirmwackeln und Bewegungslinien.' },
      { type: 'neu', text: 'Voreinstellungen Niedrig, Mittel, Hoch und neu Ultra (schärfere Schatten). Wer einzelne Werte ändert, sieht „Eigene“. Deine bisherige Grafikstufe wird übernommen.' },
    ],
  },
  {
    version: '1.19.0',
    date: '2026-12-16',
    title: 'Nur noch PC',
    changes: [
      { type: 'besser', text: 'Kumo Royale ist jetzt ganz auf den PC mit Maus und Tastatur ausgerichtet. Die Touch-Steuerung für Handy und Tablet ist entfernt: kein Joystick, keine Bildschirmknöpfe, kein Handy-HUD und kein Hinweis zum Drehen ins Querformat mehr.' },
      { type: 'besser', text: 'Die Einstellung „Steuerung“ (Automatisch, Touch, Maus & Tastatur) gibt es nicht mehr. Alle Hinweise im Spiel zeigen immer die Tasten aus deiner Tastenbelegung.' },
      { type: 'besser', text: 'Ohne gespeicherte Einstellung startet die Grafik immer auf „Hoch“.' },
    ],
  },
  {
    version: '1.18.1',
    date: '2026-12-16',
    title: 'Aufgeräumte Installation',
    changes: [
      { type: 'besser', text: 'Die Datenbank für die Rangliste nutzt eine neuere Version. Bei der Installation auf dem Server erscheint keine Warnung mehr wegen eines veralteten Hilfspakets, und es werden weniger Pakete installiert.' },
    ],
  },
  {
    version: '1.18.0',
    date: '2026-12-16',
    title: 'Ich-Perspektive als eigener Modus',
    changes: [
      { type: 'neu', text: 'Neuer Modus „1. Person“: Im Menü unter „Sicht“ wählst du zwischen Schulterkamera und Ich-Perspektive. In einer 1.-Person-Partie bleibt die Ich-Sicht die ganze Zeit fest.' },
      { type: 'neu', text: 'In der Ich-Sicht siehst du deine Hände und Arme in den Farben deiner Figur. Die Waffe wippt beim Laufen, zieht beim Umsehen leicht nach und senkt sich beim Sprinten, die Klinge schwingt beim Zuschlagen quer durchs Bild.' },
      { type: 'neu', text: 'Im Mehrspieler kommen 1.-Person-Spieler nur in Räume mit anderen 1.-Person-Spielern. Bei privaten Räumen bestimmt die Person, die den Raum anlegt, die Sicht.' },
      { type: 'besser', text: 'Das Startmenü zeigt Karte, Modus und Sicht als kleine Fotos. Das gewählte Foto ist eingeklebt und farbig.' },
      { type: 'besser', text: 'Auf dem Drachen, im freien Fall, am Fallschirm und im Fahrzeug zeigt die Kamera dich von hinten, nach der Landung und beim Aussteigen geht es zurück in die Ich-Sicht.' },
      { type: 'fix', text: 'Beim Zielen ragt die Waffe nicht mehr in Wände oder Gegner hinein, und die Kamera schaut an Wänden nicht mehr hindurch.' },
    ],
  },
  {
    version: '1.17.0',
    date: '2026-12-16',
    title: 'Tokio in Trümmern',
    changes: [
      { type: 'neu', text: 'Tokio ist verwüstet: Viele Hochhäuser sind eingestürzt und liegen als Schuttberge auf der Straße, andere lehnen schief an ihren Nachbarn. Vielen Türmen fehlen die oberen Stockwerke, abgebrochene Turmstücke liegen quer über den Straßen.' },
      { type: 'neu', text: 'Der Boden ist an vielen Stellen aufgerissen: lange Spalten und Krater im Asphalt. Man kann hineinlaufen und kommt auch wieder heraus.' },
      { type: 'neu', text: 'Überall in der Stadt brennt es, aber nicht überall: in Schuttbergen, Autowracks, Bussen, abgestürzten Hubschraubern, auf Dächern und aus Fenstern. Wer im Feuer steht, verliert 12 Lebenspunkte pro Sekunde, das Schild hält nur die Hälfte ab.' },
      { type: 'neu', text: 'Alle Autos am Straßenrand sind ausgebrannte Wracks, manche liegen auf dem Dach. Die fahrbaren Autos und Motorräder sind verbeult, manche qualmen.' },
      { type: 'besser', text: 'Rauchschwaden und ein rauchiger Himmel liegen über der Stadt, der Fernsehturm ist abgeknickt. Nahe am Feuer hört man es brausen und knacken.' },
      { type: 'besser', text: 'Die Minikarte zeigt Trümmer, Erdspalten und Brandstellen. Die KI läuft um Feuer herum und sofort wieder heraus.' },
    ],
  },
  {
    version: '1.16.0',
    date: '2026-12-16',
    title: 'Freier Fall und Fallschirm',
    changes: [
      { type: 'neu', text: 'Nach dem Absprung vom Drachen fällt man erst frei: schnell nach unten, mit WASD lenkbar, mit Shift im Sturzflug noch schneller. So landet man früh, kommt aber nicht weit.' },
      { type: 'neu', text: 'Mit der Leertaste (am Handy mit der Taste „Schirm“) öffnet sich der Fallschirm. Spätestens 20 m über dem Boden oder einem Dach geht er von selbst auf. Unten im Bild steht die Höhe.' },
      { type: 'besser', text: 'Der Schirm klappt mit Ruck und Geräusch auf und bremst weich ab. Offen gleitet man weiter als bisher, sinkt aber langsamer. Gelandet wird immer ohne Fallschaden.' },
      { type: 'besser', text: 'Die KI öffnet ihren Schirm früh, wenn ihr Landeziel weit weg ist, und lässt sich sonst bis kurz über den Boden fallen.' },
    ],
  },
  {
    version: '1.15.0',
    date: '2026-12-16',
    title: 'Waffe fest in der Hand',
    changes: [
      { type: 'fix', text: 'Die Waffe steckt nicht mehr in der Hand: Die Schusshand umschließt jetzt den Griff, der Daumen liegt hinten herum.' },
      { type: 'besser', text: 'Die zweite Hand hält die Waffe mit: bei Pistole und Revolver beidhändig, bei Langwaffen am Handschutz, bei der Pumpgun an der Pumpe und bei der Panzerfaust am vorderen Griff. Der linke Arm geht nicht mehr durch die Waffe.' },
      { type: 'besser', text: 'Langwaffen werden näher am Körper gehalten, mit leicht eingedrehtem Oberkörper. Der Lauf zeigt wie bisher aufs Ziel.' },
    ],
  },
  {
    version: '1.14.0',
    date: '2026-12-16',
    title: 'Echte Waffenformen',
    changes: [
      { type: 'besser', text: 'Alle Schusswaffen haben neue Modelle statt Blöcken: runde Läufe mit Mündungsbremse, schräge Griffe, gebogene Magazine, Abzugsbügel, Schäfte mit Aussparung, echte Zielfernrohre. Dazu Details wie Revolvertrommel, Pumpgriff, Trommelmagazin, Zweibein und Munitionskasten.' },
      { type: 'besser', text: 'Farben, Seltenheitsfarbe, Sternmotiv und Leuchtringe bleiben. Der legendäre Kristall sitzt jetzt auf dem Sternmotiv der Flanke.' },
      { type: 'fix', text: 'Das Mündungsfeuer kommt jetzt genau aus dem Lauf, in der Ich-Sicht wie bei anderen Figuren.' },
    ],
  },
  {
    version: '1.13.0',
    date: '2026-12-15',
    title: 'Legendäre Panzerfaust',
    changes: [
      { type: 'neu', text: 'Neue Waffe, nur in Legendär: die Phönix-Panzerfaust. Sie verschießt Raketen, die sichtbar fliegen, leicht absinken und beim Aufschlag explodieren. Die Explosion trifft alle im Umkreis von 5 m (in der Mitte 120 Schaden, am Rand weniger), Wände schützen.' },
      { type: 'neu', text: 'Sehr selten: höchstens 2 (Kirschhof), 3 (Bergtal) bzw. 6 (Tokio) Panzerfäuste je Partie, am ehesten in Zentren und Türmen. 3 Raketen beim Fund, höchstens 6, Munitionskisten füllen keine Raketen nach.' },
      { type: 'neu', text: 'Auch gegen Fahrzeuge: Ein Volltreffer zerstört ein Motorrad, ein Auto braucht zwei. Wer im Auto sitzt, ist durch die Karosserie geschützt, bis es explodiert.' },
      { type: 'neu', text: 'Eigenes Modell mit Gefechtskopf, Klappvisier mit Marken für 50 und 100 m beim Zielen, Abschuss- und Explosionsgeräusch (räumlich wie alle Sounds), Rauchspur.' },
      { type: 'neu', text: 'Kein Eigenbeschuss im Team. Wer zu nah an der eigenen Explosion steht, bekommt aber selbst die Hälfte ab.' },
      { type: 'besser', text: 'Die KI nimmt die Panzerfaust auf und setzt sie auf mittlere Entfernung ein (zielt auf die Füße, hält bei Bewegung vor), aus der Nähe wechselt sie die Waffe.' },
      { type: 'fix', text: 'Wer ohne Gegner durch eine Explosion oder einen Unfall ausscheidet, sieht jetzt den richtigen Grund statt „Du hast die Partie verlassen“.' },
    ],
  },
  {
    version: '1.12.0',
    date: '2026-12-15',
    title: 'Lebendigere Karten',
    changes: [
      { type: 'neu', text: 'Vogelschwärme ziehen ihre Kreise: im Tal Schwalben und Reiher, in Tokio Krähen, Tauben und Möwen hoch über den Dächern.' },
      { type: 'neu', text: 'Unter den Kirschbäumen fallen Blüten und treiben im Wind, von den anderen Bäumen ab und zu ein Blatt. Über den Wildblumen und im Schreinpark flattern Schmetterlinge.' },
      { type: 'neu', text: 'Aus den Dächern einiger Bauernhäuser steigt Rauch auf, in Tokio dampft es aus Gullys in der Straße.' },
      { type: 'neu', text: 'Entenfamilien schwimmen auf Teichen und dem Fluss, auf den Teichen liegen Seerosen.' },
      { type: 'neu', text: 'Tokio: Leuchtschilder und Automaten pulsieren (manche flackern), Videowände wechseln die Werbung, Laternenketten schaukeln über den Seitenstraßen, rote Warnlichter blinken auf Hochhäusern und dem Fernsehturm.' },
      { type: 'neu', text: 'Umgebungsgeräusche: Wind in Böen, Vogelgezwitscher und Wasserplätschern im Tal; in Tokio Stadtrauschen, Krähen, ferne Züge und das „Piyo piyo“ der Fußgängerampel an der großen Kreuzung. Hoch in der Luft wird es windiger und stiller. Läuft über den Regler „Effekte“.' },
      { type: 'besser', text: 'Alles nur Darstellung: kein Einfluss auf Deckung, Treffer oder Beute. Auf „Niedrig“ (Handy) gibt es weniger Teilchen.' },
    ],
  },
  {
    version: '1.11.0',
    date: '2026-12-15',
    title: 'Neue Sounds und Menümusik',
    changes: [
      { type: 'neu', text: 'Menümusik „Wolkenweg“: eine eigene, ruhige Melodie mit E-Piano, Bass und Lo-Fi-Beat. Sie läuft nur im Hauptmenü, setzt nach dem ersten Klick oder Tippen ein (Browser erlauben Ton erst dann) und blendet beim Spielstart sanft aus.' },
      { type: 'neu', text: 'Lautstärkeregler in den Einstellungen: Gesamt, Effekte und Menümusik getrennt, im Browser gespeichert.' },
      { type: 'besser', text: 'Alle Sounds überarbeitet: Schüsse aus Knall, Körper, Druck und Nachhall, je Waffe eigener Klang (Repetieren beim Falkenauge, Pumpen bei der Schrotflinte), dazu Treffer, Explosion, Drache, Landung und mehr. Jeder Sound klingt jedes Mal etwas anders.' },
      { type: 'besser', text: 'Räumlicher Klang: Schüsse, Schritte, Motoren und Explosionen kommen von links oder rechts, werden mit der Entfernung leiser, dumpfer und halliger.' },
      { type: 'neu', text: 'Schritte: Man hört die eigenen und die von Figuren in der Nähe (geduckt deutlich leiser, im Wasser ein Platschen).' },
      { type: 'besser', text: 'Lautstärken aufeinander abgestimmt, Motoren leiser, ein Limiter verhindert Übersteuern bei vielen Schüssen gleichzeitig.' },
    ],
  },
  {
    version: '1.10.0',
    date: '2026-12-15',
    title: 'Duo und Squad',
    changes: [
      { type: 'neu', text: 'Neuer Modus im Startmenü: Solo, Duo (2er-Teams) oder Squad (4er-Teams), auf allen drei Karten, allein gegen KI oder online. Freie Teamplätze übernimmt die KI, Menschen spielen in der Reihenfolge des Beitritts zusammen (mit Raumcode also mit Freunden).' },
      { type: 'neu', text: 'Kein Eigenbeschuss: Kugeln fliegen durch das eigene Team, auch Explosionen und Anfahren verletzen es nicht.' },
      { type: 'neu', text: 'Niederschlagen und Wiederbeleben: Wer im Team alle Lebenspunkte verliert, geht zu Boden und kriecht, solange noch jemand aus dem Team steht. Daneben E drücken (Handy: „Helfen“) und 5 Sekunden stehen bleiben belebt mit 30 LP wieder. Ohne Hilfe blutet man nach gut 30 Sekunden aus.' },
      { type: 'neu', text: 'Das letzte Team gewinnt, alle Mitglieder bekommen den Sieg und das Siegesbild – auch wer vorher ausgeschieden ist.' },
      { type: 'neu', text: 'Team-Übersicht mit Lebenspunkten oben links, farbige Markierungen über dem Team (auch durch Wände), Team-Punkte auf der Minikarte, Teamnummern in Übersicht und Ergebnis.' },
      { type: 'neu', text: 'Sounds: Niedergeschlagen, Treffer zum Niederschlagen, Warnton wenn jemand aus dem Team am Boden liegt, Puls beim Wiederbeleben und ein Dreiklang, wenn es geklappt hat.' },
      { type: 'besser', text: 'KI-Teammitglieder springen mit dir ab, bleiben in deiner Nähe und beleben dich wieder.' },
    ],
  },
  {
    version: '1.9.1',
    date: '2026-12-15',
    title: 'Zielen in der Ich-Perspektive',
    changes: [
      { type: 'besser', text: 'Beim Zielen wechselt die Sicht in die Ich-Perspektive: Du hebst die Waffe vors Auge und schaust über Kimme und Korn, durch Rotpunkt oder Leuchtkreis.' },
      { type: 'besser', text: 'Die Waffe bleibt beim Zoomen gleich groß im Bild und federt beim Schießen zurück, Schüsse kommen aus ihrer Mündung.' },
    ],
  },
  {
    version: '1.9.0',
    date: '2026-12-15',
    title: 'Zielen mit allen Waffen',
    changes: [
      { type: 'neu', text: 'Alle Schusswaffen lassen sich zielen (PC: Rechtsklick halten, Handy: Knopf „Zielen“). Beim Zielen streuen die Schüsse deutlich weniger.' },
      { type: 'neu', text: 'Jede Waffe hat ihr eigenes Visier: Kimme und Korn bei Pistole, Revolver und Schrotflinte, Rotpunkt bei MP und Sturmflinte, Leuchtkreis bei Gewehr und MG, Zielfernrohr beim Falkenauge (2,5-fach).' },
      { type: 'besser', text: 'Das Präzisionsgewehr trifft aus der Hüfte ungenau, im Zielfernrohr dafür exakt.' },
      { type: 'besser', text: 'KI-Gegner zielen auf Distanz ebenfalls.' },
    ],
  },
  {
    version: '1.8.0',
    date: '2026-12-15',
    title: 'Autos und Motorräder',
    changes: [
      { type: 'neu', text: 'Fahrzeuge: In Tokio stehen Autos und Motorräder auf den Straßen, im Bergtal Motorräder bei Dörfern und Schreinen. Kirschhof bleibt ohne Fahrzeuge.' },
      { type: 'neu', text: 'Mit F einsteigen und aussteigen (in den Einstellungen änderbar). W Gas, S Bremse und Rückwärts, A/D lenken, Leertaste Handbremse. Auf dem Handy erscheint neben einem Fahrzeug der Knopf „Einsteigen“, der Joystick lenkt.' },
      { type: 'neu', text: 'Fahrzeuge nehmen Schaden durch Schüsse und harte Zusammenstöße, qualmen und explodieren am Ende. Wer zu Fuß überfahren wird, verliert Lebenspunkte. Im Auto schützt die Karosserie, auf dem Motorrad bleibt man treffbar. Am Steuer wird nicht geschossen.' },
      { type: 'neu', text: 'Sounds: Motor mit Gangwechseln, Tür und Anlasser beim Einsteigen, Aussteigen, Reifenquietschen, Aufprall und Explosion.' },
      { type: 'besser', text: 'Freie Fahrzeuge in der Nähe erscheinen als blaue Punkte auf der Minikarte.' },
    ],
  },
  {
    version: '1.7.2',
    date: '2026-12-15',
    title: 'Aufgeräumte Rangliste',
    changes: [
      { type: 'besser', text: 'Die Rangliste wird bei jedem Serverstart von automatisch vergebenen Namen wie „Spieler1234“ befreit. Wer gewertet werden will, gibt sich einen eigenen Namen.' },
    ],
  },
  {
    version: '1.7.1',
    date: '2026-12-15',
    title: 'Immer volle Partien',
    changes: [
      { type: 'fix', text: 'Online-Partien werden immer bis zur Teilnehmerzahl der Karte mit KI-Gegnern gefüllt (Bergtal 50, Kirschhof 32, Tokio 100). Eine alte Servereinstellung konnte das vorher auf 24 oder 40 begrenzen.' },
      { type: 'besser', text: 'Die Lobby zeigt, wie viele Menschen und wie viele KI-Gegner mitspielen.' },
    ],
  },
  {
    version: '1.7.0',
    date: '2026-12-15',
    title: 'Mehr Teilnehmer pro Karte',
    changes: [
      { type: 'neu', text: 'Bergtal hat jetzt 50 Teilnehmer, Kirschhof 32 und Tokio 100. Freie Plätze werden im Einzel- und im Mehrspieler mit KI-Gegnern aufgefüllt.' },
      { type: 'besser', text: 'Die Teilnehmerübersicht (Tab) zeigt große Runden in bis zu vier Spalten, die Lobby fasst die KI-Plätze in einer Kachel zusammen.' },
    ],
  },
  {
    version: '1.6.0',
    date: '2026-12-15',
    title: 'Doppelsprung und Fallschaden',
    changes: [
      { type: 'neu', text: 'Doppelsprung: In der Luft noch einmal Springen drücken (Handy: Springen-Knopf erneut tippen). Dabei lässt sich auch die Richtung ändern.' },
      { type: 'neu', text: 'Fallschaden: Wer tief fällt, verliert Lebenspunkte, ein Sturz aus großer Höhe ist tödlich. Der Schild schützt nicht.' },
      { type: 'besser', text: 'Gleiten landet immer sicher, Klettern und der Sprung von der Wand setzen den Fall zurück. Aiko fängt sich dank besserer Sprungkraft etwas höher ab.' },
      { type: 'besser', text: 'KI-Gegner nutzen den Doppelsprung, um auszuweichen und über Hindernisse zu kommen.' },
    ],
  },
  {
    version: '1.5.0',
    date: '2026-12-15',
    title: 'Volle Lobbys im Mehrspieler',
    changes: [
      { type: 'besser', text: 'Online-Partien werden jetzt bis zur Kartengrenze mit KI-Gegnern aufgefüllt: 40 Teilnehmer auf Bergtal und Tokio (vorher 24), 16 auf Kirschhof.' },
    ],
  },
  {
    version: '1.4.0',
    date: '2026-12-15',
    title: 'Siegesbild und Zeitlupe',
    changes: [
      { type: 'neu', text: 'Nach dem letzten Ausscheiden läuft die Partie ein paar Sekunden in Zeitlupe weiter. Wer gewonnen hat, kann sich dabei weiter bewegen.' },
      { type: 'neu', text: 'Siegesbild im Vollbild: Foto vom letzten Moment, Stempel „Sieg!“ und deine Werte der Partie, von dort geht es zu den Ergebnissen oder direkt in die nächste Runde.' },
    ],
  },
  {
    version: '1.3.0',
    date: '2026-12-15',
    title: 'Zielfernrohr für das Präzisionsgewehr',
    changes: [
      { type: 'neu', text: 'Das Mondlicht-Präzisionsgewehr hat ein Zielfernrohr mit vierfacher Vergrößerung: am PC Rechtsklick gedrückt halten (in der Tastenbelegung änderbar).' },
      { type: 'neu', text: 'Handy: Mit der Sniper in der Hand erscheint ein Knopf „Zielen“, Antippen schaltet das Zielfernrohr an und aus.' },
    ],
  },
  {
    version: '1.2.0',
    date: '2026-12-15',
    title: 'Jede Figur spielt sich anders',
    changes: [
      { type: 'neu', text: 'Figuren haben eigene Stärken und Schwächen, zu sehen in der Figurenwahl.' },
      { type: 'neu', text: 'Kaito läuft schneller, Takeshi hält mehr aus, Aiko klettert, springt und gleitet besser.' },
      { type: 'neu', text: 'Ren trifft hart mit der Klinge, Hikari schießt präziser, Yuna trägt eine dritte Waffe (Taste 4).' },
      { type: 'besser', text: 'Auch die KI-Gegner spielen mit den Werten ihrer Figur.' },
    ],
  },
  {
    version: '1.1.0',
    date: '2026-12-15',
    title: 'Zwei neue Karten, eigene Tastenbelegung und genauere Treffer',
    changes: [
      { type: 'neu', text: 'Neue Karte Kirschhof: kleine Karte für schnelle Runden mit 16 Spielern, alle starten mit einer Pistole.' },
      { type: 'neu', text: 'Neue Karte Tokio: große Stadt mit Hochhäusern, Kreuzung, Fernsehturm, Fluss und Hochbahn.' },
      { type: 'neu', text: 'Karte im Startmenü wählen. Online wird nach Karte getrennt gesucht.' },
      { type: 'neu', text: 'PC: Tastenbelegung in den Einstellungen frei anpassbar, auch mit Maustasten.' },
      { type: 'neu', text: 'Neuigkeiten im Menü zeigen, was sich in der neuesten Version geändert hat.' },
      { type: 'besser', text: 'Der Papier-Look ist jetzt das Standard-Design, der alte Anime-Stil fällt weg.' },
      { type: 'besser', text: 'Handy: HUD und Waffenfelder neu angeordnet, damit nichts mehr verdeckt wird.' },
      { type: 'besser', text: 'Flüssigere Laufanimation ohne Stolpern.' },
      { type: 'fix', text: 'Treffer werden genauer erkannt, kurze Klicks gehen nicht mehr verloren.' },
    ],
  },
  {
    version: '1.0.0',
    date: '2026-12-15',
    title: 'Größere Karte, Touch-Steuerung und Waffen-Seltenheiten',
    changes: [
      { type: 'neu', text: 'Waffen mit Seltenheit, Klettern, Hotspots und schnellere Zonen.' },
      { type: 'neu', text: 'Erster Entwurf des Papier-Looks für Welt und Figuren.' },
      { type: 'neu', text: 'Touch-Steuerung für Handy und Tablet, Hinweis fürs Querformat und Installation als Web-App.' },
      { type: 'neu', text: 'Ducken, Sliden und Drachenflug zum Partiestart.' },
      { type: 'besser', text: 'Größere Karte (900 m) mit neuen Wahrzeichen und 24 bis 32 Spielern.' },
    ],
  },
];

export const LATEST_VERSION = CHANGELOG[0].version;

const LABELS = { neu: 'Neu', besser: 'Besser', fix: 'Behoben' };
const SEEN_KEY = 'kumo.changelogSeen';

function formatDate(iso) {
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}

function renderEntry(entry) {
  const section = document.createElement('section');
  section.className = 'cl-entry';
  const head = document.createElement('h3');
  head.innerHTML = '<span class="cl-version"></span> <time></time>';
  head.querySelector('.cl-version').textContent = `Version ${entry.version}`;
  head.querySelector('time').textContent = formatDate(entry.date);
  head.querySelector('time').dateTime = entry.date;
  const title = document.createElement('p');
  title.className = 'cl-title';
  title.textContent = entry.title;
  const list = document.createElement('ul');
  for (const change of entry.changes) {
    const li = document.createElement('li');
    const tag = document.createElement('b');
    tag.className = `cl-tag cl-${change.type}`;
    tag.textContent = LABELS[change.type] || change.type;
    li.append(tag, ' ', change.text);
    list.append(li);
  }
  section.append(head, title, list);
  return section;
}

// Füllt den Dialog und zeigt am Knopf einen Punkt, bis die neueste Version gelesen wurde.
export function setupChangelog(button, dialog, storage = localStorage) {
  const body = dialog.querySelector('.cl-body');
  body.replaceChildren(renderEntry(CHANGELOG[0]));
  if (CHANGELOG.length > 1) {
    const older = document.createElement('details');
    older.className = 'cl-older';
    older.innerHTML = '<summary>Frühere Versionen</summary>';
    for (const entry of CHANGELOG.slice(1)) older.append(renderEntry(entry));
    body.append(older);
  }
  const unseen = storage.getItem(SEEN_KEY) !== LATEST_VERSION;
  button.classList.toggle('has-news', unseen);
  button.addEventListener('click', () => {
    storage.setItem(SEEN_KEY, LATEST_VERSION);
    button.classList.remove('has-news');
  });
}
