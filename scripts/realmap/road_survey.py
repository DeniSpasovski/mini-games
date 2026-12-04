"""
Road survey of a gravel stage (road engine v2 maps with `NetworkDef.surveyed`): a per-metre table measured from lidar
ground along the stage's centre line -> the map's `road-survey.json`, which the engine reads for the stage road's
height line, the fall of each half, its width and where water stands (world/v2/relief.ts).

    python scripts/realmap/road_survey.py scripts/realmap/rattler.json

Config `roadSurvey`: {"csv": per-metre table, "features": features JSON, "out": "src/games/rally/maps/<id>/road-survey.json",
"shoulder": m of the measured flat bench that is verge, not driven gravel (both sides together), "gravel": [[from, to,
median m], ...] the driven gravel per stretch (videos): the bench's shape scaled to it, "minWidth" / "maxWidth"}.

The table (one row per metre from the time control): z_m (ground height on the centre line), fall_left_pct /
fall_right_pct (each half's fall to its edge, %), width_m (the flat bench between the breaks), canopy_over_road (0..1).
The features JSON: closed_low_spots (s0, s1, t, depth_cm, area_m2), draws_both_sides (likely culverts),
profile_low_points. Both come from the USGS 3DEP lidar (public domain).

Written: heights in cm over `datum` (the first row's height), falls in 0.1 %, widths in cm, canopy in %.
"""

import csv
import json
import os
import sys

import numpy as np
from scipy.ndimage import gaussian_filter1d, median_filter, uniform_filter1d

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))


def main():
    cfg = json.load(open(sys.argv[1]))
    rc = cfg['roadSurvey']
    rows = list(csv.DictReader(open(os.path.join(ROOT, rc['csv']))))
    col = lambda k: np.array([float(r[k]) for r in rows])  # noqa: E731
    z = col('z_m')
    fl = col('fall_left_pct')
    fr = col('fall_right_pct')
    bench = col('width_m')
    can = col('canopy_over_road')
    # (a gap in the table: the neighbours' values)
    for a in (z, fl, fr, bench, can):
        bad = ~np.isfinite(a)
        if bad.any():
            a[bad] = np.interp(np.flatnonzero(bad), np.flatnonzero(~bad), a[~bad])
    # height: only the lidar's noise off (config `heightSigma` m: the sharpest metre or two of a brow is noise of the
    # flat road's size, and a tyre's footprint bridges it; the 3 to 20 m bumps stay)
    datum = float(z[0])
    raw = z
    if rc.get('heightSigma'):
        z = gaussian_filter1d(raw, rc['heightSigma'], mode='nearest')
    # (config `heightSigmaAt` [[from, to, sigma, blend]]: a stronger filter on a stretch where the lidar's noise is as big
    # as the shape itself, blended in and out over `blend` m)
    st = np.arange(len(z))
    for a, b, sg, bl in rc.get('heightSigmaAt', []):
        zs = gaussian_filter1d(raw, sg, mode='nearest')
        w = np.clip(np.minimum((st - (a - bl)) / bl, ((b + bl) - st) / bl), 0, 1)
        w = w * w * (3 - 2 * w)
        z = z * (1 - w) + zs * w
    # driven gravel: the bench less its shoulders, held over 21 m (a bench pinches where a bank's toe reaches it)
    width = median_filter(bench, 21, mode='nearest') - rc.get('shoulder', 1.2)
    width = uniform_filter1d(width, 15, mode='nearest')
    if rc.get('gravel'):
        # the driven gravel by the onboard videos ([from, to, median m] per stretch): the bench's shape, scaled to it (the
        # rest of the bench is a flat grass shoulder)
        st = np.arange(len(width))
        for a, b, med in rc['gravel']:
            m = (st >= a) & (st < b)
            width[m] *= med / np.median(width[m])
    width = np.clip(width, rc.get('minWidth', 4.6), rc.get('maxWidth', 8.4))
    # falls: metre-to-metre noise held over 5 m (the lidar's 0.7 cm noise over a 3 m half is 0.25 %)
    fl = uniform_filter1d(fl, 5, mode='nearest')
    fr = uniform_filter1d(fr, 5, mode='nearest')
    feats = json.load(open(os.path.join(ROOT, rc['features'])))
    out = {
        'meta': {
            'generated': 'scripts/realmap/road_survey.py ' + os.path.relpath(sys.argv[1], ROOT).replace(os.sep, '/'),
            'source': 'USGS 3D Elevation Program (3DEP) lidar point cloud, ground returns (public domain)',
            'units': 'h cm over datum, falls 0.1 %, width cm, canopy %; one value per metre from station 0',
        },
        'step': 1,
        'datum': round(datum, 3),
        'h': [int(round((v - datum) * 100)) for v in z],
        'fallL': [int(round(v * 10)) for v in fl],
        'fallR': [int(round(v * 10)) for v in fr],
        'rough': rc.get('rough', []),
        'width': [int(round(v * 100)) for v in width],
        'canopy': [int(round(v * 100)) for v in can],
        'lowSpots': [
            {'s0': p['s0'], 's1': p['s1'], 't': p['t'], 'depth': round(p['depth_cm'] / 100, 3), 'area': p['area_m2']}
            for p in feats.get('closed_low_spots', [])
        ],
        'draws': feats.get('draws_both_sides', []),
        'lowPoints': feats.get('profile_low_points', []),
    }
    fn = os.path.join(ROOT, rc['out'])
    with open(fn, 'w') as f:
        json.dump(out, f, separators=(',', ':'))
    print(f'wrote {rc["out"]}: {len(z)} m, {os.path.getsize(fn) / 1024:.0f} KB; width {width.min():.1f}..{width.max():.1f} m '
          f'(median {np.median(width):.1f}), {len(out["lowSpots"])} low spots')


if __name__ == '__main__':
    main()
