"""
Sentinel-2 cover baker: repaints a map's land cover from two Sentinel-2 scenes (late spring and late summer) where
WorldCover / OSM are out of date or too coarse - earthworks and quarries, farmed strips, and the yards around
hand-placed houses. Run after bake.py, leaf_type.py and canopy.py (it rewrites the land cover in the map's data.json and
drops canopy trees standing on the new bare ground).

    python scripts/realmap/s2_cover.py scripts/realmap/petralica.json

Reads the bake config's optional "landcover.sentinelCover" block:

    "sentinelCover": {
      "spring": "S2B_34TEM_20260530_0_L2A", "summer": "S2B_34TEM_20260907_0_L2A",
      "bare": {"maxNdvi": 0.28, "minArea": 1500},
      "valley": {"box": [south, west, north, east], "swing": 0.25},
      "yards": {"file": "village.json", "radius": 16},
      "lines": [{"note": "...", "width": 45, "pts": [[lat, lon], ...]}]
    }

- bare: bright ground without vegetation in BOTH scenes (earthworks, quarries), patches of at least `minArea` m2.
- valley: inside the box, grass / scrub whose greenness swings by more than `swing` between the scenes is farmed (crop);
  other scrub is grass.
- yards: grass / scrub / farmland within `radius` m of a hand-placed house (the map folder's `file`) is built-up land.
- lines: strips of bare ground traced from the summer scene (too thin for the test above), `width` m wide.

Scenes are Sentinel-2 L2A COGs (Copernicus data, free and open) from the AWS open data bucket `sentinel-cogs`.
"""

import base64
import json
import os
import sys

import cv2
import numpy as np
from scipy.ndimage import map_coordinates

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bake import COVERS, ROOT, Proj, rle_b64  # noqa: E402
from leaf_type import S2_URL, cog_u16, utm  # noqa: E402

C = {name: i for i, name in enumerate(COVERS)}


def decode(lc):
    raw = base64.b64decode(lc['rle'])
    out = np.empty(lc['rows'] * lc['cols'], np.uint8)
    i = n = 0
    while i < len(raw):
        v = raw[i]
        i += 1
        run = shift = 0
        while True:
            b = raw[i]
            i += 1
            run |= (b & 0x7F) << shift
            shift += 7
            if b < 0x80:
                break
        out[n : n + run] = v
        n += run
    return out.reshape(lc['rows'], lc['cols'])


def bands(scene, E, N):
    """B04 (red) and B08 (near infrared) surface reflectance x 10000 at the UTM points E, N."""
    _, tile, date = scene.split('_')[:3]
    out = []
    for band in ('B04', 'B08'):
        url = S2_URL.format(z=tile[:2], b=tile[2], sq=tile[3:], y=date[:4], m=int(date[4:6]), scene=scene, band=band)
        x0, y0, px = cog_u16(url, 0, None, 0, 0)
        c0, c1 = int((E.min() - x0) // px) - 2, int((E.max() - x0) // px) + 3
        r0, r1 = int((y0 - N.max()) // px) - 2, int((y0 - N.min()) // px) + 3
        a, _ = cog_u16(url, r0, r1, c0, c1)
        out.append(map_coordinates(a.astype(np.float32), [(y0 - N) / px - r0 - 0.5, (E - x0) / px - c0 - 0.5], order=1, mode='nearest'))
    # Scenes processed with baseline 04.00+ carry a +1000 offset.
    off = 1000 if np.percentile(out[0], 0.5) >= 950 else 0
    return [np.maximum(a - off, 1) for a in out]


def main(path):
    cfg = json.load(open(path))
    sc = cfg['landcover']['sentinelCover']
    folder = os.path.dirname(os.path.join(ROOT, cfg['out']))
    data_path = os.path.join(ROOT, cfg['out'])
    data = json.load(open(data_path))
    lc = data['landcover']
    proj = Proj(*cfg['origin'])
    cell = lc['cell']
    X, Z = np.meshgrid(lc['originX'] + np.arange(lc['cols']) * cell, lc['originZ'] + np.arange(lc['rows']) * cell)
    E, N = utm(*proj.inv(X, Z), int(sc['spring'].split('_')[1][:2]))
    cover = decode(lc)
    before = cover.copy()

    def to_px(latlon):
        xz = np.array([proj.fwd(la, lo) for la, lo in latlon])
        return np.round((xz - [lc['originX'], lc['originZ']]) / cell).astype(np.int32)

    red_a, nir_a = bands(sc['spring'], E, N)
    red_b, nir_b = bands(sc['summer'], E, N)
    ndvi_a = (nir_a - red_a) / (nir_a + red_a)
    ndvi_b = (nir_b - red_b) / (nir_b + red_b)

    def patches(mask, min_area):
        n, lab, stats, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8), connectivity=8)
        big = np.flatnonzero(stats[:, cv2.CC_STAT_AREA] * cell * cell >= min_area)
        return np.isin(lab, big[big > 0])

    if 'valley' in sc:
        s, w, n, e = sc['valley']['box']
        x0, z0 = proj.fwd(n, w)
        x1, z1 = proj.fwd(s, e)
        box = (X >= x0) & (X <= x1) & (Z >= z0) & (Z <= z1)
        open_land = box & np.isin(cover, [C['grass'], C['shrub']])
        farmed = patches(open_land & (np.abs(ndvi_a - ndvi_b) > sc['valley']['swing']), 1000)
        cover[box & (cover == C['shrub'])] = C['grass']
        cover[farmed] = C['crop']

    bare = sc.get('bare')
    if bare:
        m = (ndvi_a < bare['maxNdvi']) & (ndvi_b < bare['maxNdvi']) & (red_b > 900) & (cover != C['water'])
        cover[patches(m, bare['minArea'])] = C['bare']

    for line in sc.get('lines', ()):
        m = np.zeros(cover.shape, np.uint8)
        cv2.polylines(m, [to_px(line['pts'])], False, 1, max(1, round(line['width'] / cell)))
        cover[m.astype(bool) & (cover != C['water'])] = C['bare']

    yards = sc.get('yards')
    if yards:
        rows = json.load(open(os.path.join(folder, yards['file'])))['rows']
        m = np.zeros(cover.shape, np.uint8)
        for x, z, w, d, a, *_ in rows:
            box = cv2.boxPoints(((x, z), (w + 2 * yards['radius'], d + 2 * yards['radius']), np.degrees(a)))
            cv2.fillPoly(m, [np.round((box - [lc['originX'], lc['originZ']]) / cell).astype(np.int32)], 1)
        open_land = np.isin(cover, [C[n] for n in ('grass', 'shrub', 'crop', 'orchard', 'industrial')])
        cover[m.astype(bool) & open_land] = C['urban']

    lc['rle'] = rle_b64(cover)
    note = 'Earthworks, farmed strips and village yards: Copernicus Sentinel-2 (modified data).'
    if note not in data['meta']['sources']:
        data['meta']['sources'].append(note)
    json.dump(data, open(data_path, 'w'), separators=(',', ':'))
    print(f'  {100 * float(np.mean(cover != before)):.1f} % of the cells repainted: ' +
          ', '.join(f'{c} {100 * float(np.mean(cover == C[c])):.1f} %' for c in COVERS if np.any(cover == C[c])))  # fmt: skip

    canopy_path = os.path.join(folder, 'canopy.json')
    if os.path.exists(canopy_path):
        canopy = json.load(open(canopy_path))
        t = canopy['trees']
        kept = []
        for i in range(0, len(t), 3):
            c, r = round((t[i] - lc['originX']) / cell), round((t[i + 1] - lc['originZ']) / cell)
            if not (0 <= r < lc['rows'] and 0 <= c < lc['cols'] and cover[r, c] == C['bare'] and before[r, c] != C['bare']):
                kept += t[i : i + 3]
        print(f'  {(len(t) - len(kept)) // 3} canopy trees on new bare ground dropped')
        canopy['trees'] = kept
        json.dump(canopy, open(canopy_path, 'w'), separators=(',', ':'))


if __name__ == '__main__':
    main(sys.argv[1])
