#!/usr/bin/env python3
"""Erzeugt die realistischen Umgebungstexturen (client/public/textures/hd/).

Quelle: ambientCG (https://ambientcg.com), alle Materialien CC0 1.0.
Für jede Oberfläche wird das 4K-Paket geladen, die Umgebungsverdeckung (AO) in die
Farbe eingerechnet und Farbe + Normal-Map als KTX2 (Basis Universal, ETC1S, mit Mipmaps)
in 1K, 2K und 4K gespeichert. KTX2 bleibt auch im Grafikspeicher komprimiert
(4K-Farbtextur ca. 11 MB statt 85 MB).

Aufruf:  python3 scripts/textures/build_textures.py [--only grass,rock] [--cache /tmp/acg]
Braucht: Python 3 mit Pillow, das Programm basisu (npm-Paket basis_universal, Pfad per
         BASISU=/pfad/zu/basisu oder im PATH) und Internet für den ersten Download.
"""
import argparse, io, json, os, shutil, subprocess, sys, tempfile, urllib.request, zipfile
from PIL import Image, ImageChops

Image.MAX_IMAGE_PIXELS = None
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'client', 'public', 'textures', 'hd')
SIZES = {'1k': 1024, '2k': 2048, '4k': 4096}

# Oberfläche -> ambientCG-Material. Bei Änderungen auch client/src/scene/surfaces.js anpassen.
SURFACES = {
    'grass': 'Grass004',
    'dirt': 'Ground103',
    'sand': 'Ground079S',
    'rock': 'Rock030',
    'cobble': 'PavingStones070',
    'stonewall': 'Bricks100',
    'plaster': 'Plaster001',
    'roof': 'RoofingTiles013A',
    'wood': 'WoodFloor043',
    'bark': 'Bark014',
    'asphalt': 'Asphalt025C',
    'sidewalk': 'PavingStones128',
    'concrete': 'Concrete034',
}
AO_STRENGTH = 0.65


def basisu():
    exe = os.environ.get('BASISU') or shutil.which('basisu')
    if not exe:
        cand = os.path.join(ROOT, 'node_modules', 'basis_universal', 'bin', 'basisu')
        exe = cand if os.path.exists(cand) else None
    if not exe:
        sys.exit('basisu nicht gefunden (BASISU=/pfad/zu/basisu setzen)')
    return exe


def fetch(asset, cache):
    os.makedirs(cache, exist_ok=True)
    path = os.path.join(cache, f'{asset}_4K-JPG.zip')
    if not os.path.exists(path):
        url = f'https://ambientcg.com/get?file={asset}_4K-JPG.zip'
        print('  lade', url)
        req = urllib.request.Request(url, headers={'User-Agent': 'texture-build'})
        with urllib.request.urlopen(req) as r, open(path + '.part', 'wb') as f:
            shutil.copyfileobj(r, f)
        os.replace(path + '.part', path)
    return zipfile.ZipFile(path)


def layer(z, suffix, mode):
    name = next((n for n in z.namelist() if n.endswith(f'_{suffix}.jpg')), None)
    if not name:
        return None
    return Image.open(io.BytesIO(z.read(name))).convert(mode)


def encode(exe, src, dst, normal):
    args = [exe, '-ktx2', '-y_flip', '-mipmap', '-comp_level', '1', '-q', '190' if normal else '150']
    if normal:
        args += ['-normal_map', '-mip_renorm']
    args += [src, '-output_file', dst]
    subprocess.run(args, check=True, stdout=subprocess.DEVNULL)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--only', default='')
    ap.add_argument('--cache', default=os.path.join(tempfile.gettempdir(), 'ambientcg'))
    a = ap.parse_args()
    exe = basisu()
    only = [s for s in a.only.split(',') if s]
    manifest_path = os.path.join(OUT, 'manifest.json')
    manifest = json.load(open(manifest_path)) if os.path.exists(manifest_path) else {}
    for sid, asset in SURFACES.items():
        if only and sid not in only:
            continue
        print(sid, '<-', asset)
        z = fetch(asset, a.cache)
        color = layer(z, 'Color', 'RGB')
        normal = layer(z, 'NormalGL', 'RGB')
        ao = layer(z, 'AmbientOcclusion', 'L')
        if ao is not None:
            k = AO_STRENGTH
            lut = [round(255 * ((1 - k) + k * v / 255)) for v in range(256)]
            shade = ao.point(lut)
            color = Image.merge('RGB', [ImageChops.multiply(c, shade) for c in color.split()])
        # mittlere Farbe (linear) zum Abgleich mit den bisherigen Farbtönen
        small = color.resize((64, 64), Image.BOX)
        px = list(small.get_flattened_data()) if hasattr(small, "get_flattened_data") else list(small.getdata())
        lin = [sum(((p[i] / 255) ** 2.2) for p in px) / len(px) for i in range(3)]
        manifest[sid] = {'source': f'ambientCG {asset}', 'url': f'https://ambientcg.com/view?id={asset}', 'license': 'CC0 1.0', 'mean': [round(v, 4) for v in lin]}
        with tempfile.TemporaryDirectory() as tmp:
            for tag, size in SIZES.items():
                d = os.path.join(OUT, tag)
                os.makedirs(d, exist_ok=True)
                for kind, img in (('color', color), ('normal', normal)):
                    im = img if img.size[0] == size else img.resize((size, size), Image.LANCZOS)
                    p = os.path.join(tmp, f'{sid}-{kind}-{tag}.png')
                    im.save(p, compress_level=1)
                    encode(exe, p, os.path.join(d, f'{sid}-{kind}.ktx2'), kind == 'normal')
        json.dump(manifest, open(manifest_path, 'w'), indent=1, sort_keys=True)
    print('fertig')


if __name__ == '__main__':
    main()
