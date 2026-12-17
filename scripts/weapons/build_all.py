"""Baut alle Waffen-GLBs aus den Quellmodellen (siehe README.md).

Aufruf:  python build_all.py <Quellordner> <Ausgabeordner> [waffe ...]
Braucht Blender als Python-Modul (pip install bpy, Python 3.13). Danach mit
  node scripts/weapons/pack-weapons.mjs <Ausgabeordner>
nach client/public/models/weapons packen (KTX2 + Meshopt).
"""
import json, os, subprocess, sys

here = os.path.dirname(os.path.abspath(__file__))
srcdir, outdir, only = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2]), sys.argv[3:]
os.makedirs(outdir, exist_ok=True)
cfg = json.load(open(os.path.join(here, 'weapons.json')))
for name, c in cfg.items():
    if only and name not in only:
        continue
    c = dict(c, name=name, srcdir=srcdir, out=os.path.join(outdir, f'{name}.glb'))
    r = subprocess.run([sys.executable, os.path.join(here, 'build_weapon.py'), '--', json.dumps(c)], capture_output=True, text=True)
    errs = [l for l in (r.stdout + r.stderr).splitlines() if 'Error' in l]
    print(name, 'ok' if r.returncode == 0 and not errs else 'FEHLER', *errs[:3])
