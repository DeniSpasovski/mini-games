"""
Night sky data for the rally (engine/night-sky/): the naked-eye stars, the moon's colour map and the Milky Way.

usage: python3 -I scripts/rally/night-sky-data.py <bsc5-short.json> <lroc_color_2k.jpg> <milkyway_2020_4k.exr> <out dir>

- Stars: the Yale Bright Star Catalogue, 5th edition (J2000 positions, V magnitude, colour temperature), as the
  `bsc5-short.json` of github.com/brettonw/YaleBrightStarCatalog. -> stars.bin, 8 bytes a star: int16 x, y, z (unit
  vector in J2000 equatorial axes x -> RA 0h, y -> RA 6h, z -> north pole, x 32767), uint8 (V + 2) x 20, uint8 (K - 2000) / 160.
- Moon: NASA SVS CGI Moon Kit (svs.gsfc.nasa.gov/4720), LRO WAC colour map -> moon.webp 512 x 256.
- Milky Way: NASA SVS Deep Star Maps 2020 (svs.gsfc.nasa.gov/4851), diffuse galaxy light -> milky-way.webp 1024 x 512,
  grey, square-root encoded (celestial equirectangular, 0h at the centre, right ascension increasing to the left).
"""
import json, re, struct, sys, math
import numpy as np
from PIL import Image

bsc, moon, mw, out = sys.argv[1:5]

def dms(s, hours):
    n = [float(x) for x in re.findall(r'[\d.]+', s)]
    v = n[0] + n[1] / 60 + n[2] / 3600
    if not hours and s.strip().startswith('-'):
        v = -v
    return v * 15 if hours else v

rows = []
for st in json.load(open(bsc, encoding='utf-8')):
    if 'V' not in st or 'RA' not in st:
        continue
    # HR 5958 = T Coronae Borealis, a recurrent nova listed at its 1946 outburst (V 2.0); normally ~10th magnitude.
    if st.get('HR') == '5958':
        continue
    v = float(st['V'])
    if v > 6.8:
        continue
    ra = math.radians(dms(st['RA'], True))
    de = math.radians(dms(st['Dec'], False))
    k = float(st.get('K') or 5800)
    rows.append((v, ra, de, k))
rows.sort()
buf = bytearray()
for v, ra, de, k in rows:
    x, y, z = math.cos(de) * math.cos(ra), math.cos(de) * math.sin(ra), math.sin(de)
    buf += struct.pack('<hhhBB', round(x * 32767), round(y * 32767), round(z * 32767),
                       max(0, min(255, round((v + 2) * 20))), max(0, min(255, round((k - 2000) / 160))))
open(f'{out}/stars.bin', 'wb').write(buf)
print('stars', len(rows), 'brightest', rows[0][0], 'bytes', len(buf))

Image.open(moon).convert('RGB').resize((512, 256), Image.LANCZOS).save(f'{out}/moon.webp', quality=88, method=6)

import OpenEXR
with OpenEXR.File(mw) as f:
    a = f.channels()['RGB'].pixels.astype(np.float32)
lum = a @ np.array([0.2126, 0.7152, 0.0722], np.float32)
img = Image.fromarray(lum).resize((1024, 512), Image.BOX)
g = np.sqrt(np.clip(np.asarray(img), 0, 1)) * 255
Image.fromarray(np.round(g).astype(np.uint8), 'L').convert('RGB').save(f'{out}/milky-way.webp', quality=82, method=6)
print('ok')
