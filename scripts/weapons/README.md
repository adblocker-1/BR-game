# Waffenmodelle bauen

Die Modelle in `client/public/models/weapons` stammen aus freien Quellen (CC0 / CC BY),
siehe `client/public/models/weapons/LIZENZ.txt` für Links und Autoren.

1. Quellen herunterladen und entpacken, je Modell ein Ordner im Quellordner, so wie die
   Pfade `src` und `imgmap` in `weapons.json` es erwarten (z. B. `low-poly-rpg7/RPG7_x/RPG7.fbx`).
   Poly-Haven-Modelle als glTF 1K (`ph_service_pistol/`, `ph_bolt_action_rifle_7_62/`),
   die Holztextur ambientCG Wood049 1K-JPG nach `acg/Wood049/`.
2. Blender als Python-Modul: `python3.13 -m venv venv && venv/bin/pip install bpy`
3. `venv/bin/python scripts/weapons/build_all.py <Quellordner> <tmp-Ordner> [waffe ...]`
4. `node scripts/weapons/pack-weapons.mjs <tmp-Ordner>` (KTX2 über basisu aus `basis_universal`,
   evtl. `chmod +x node_modules/basis_universal/bin/basisu`, dann Meshopt).

Felder in `weapons.json`: `rot` (Grad, Blender-Achsen), `length` (Gesamtlänge in m), `shift`
(Verschiebung in three-Koordinaten, Griff am Ursprung), `cut` (Kisten zum Wegschneiden),
`classes` (Material → kumo-Material), `tris` (Dreieck-Budget), `uv` (Würfelprojektion).
Griffpunkte, Lauf und Visier je Waffe stehen in `client/src/scene/weapons.js` (Tabelle `REAL`).
