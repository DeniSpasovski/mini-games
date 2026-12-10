"""
Road survey of a gravel stage (road engine v2 maps with `NetworkDef.surveyed`): a per-metre table measured from lidar
ground along the stage's centre line -> the map's `road-survey.json`, which the engine reads for the stage road's
height line, the fall of each half, its width and where water stands (world/v2/relief.ts).

    python scripts/realmap/road_survey.py scripts/realmap/rattler.json

Config `roadSurvey`: {"csv": per-metre table, "features": features JSON, "out": "src/games/rally/maps/<id>/road-survey.json",
"shoulder": m of the measured flat bench that is verge, not driven gravel (both sides together), "gravel": [[from, to,
median m], ...] the driven gravel per stretch (videos): the bench's shape scaled to it, "minWidth" / "maxWidth",
"crown": true = measure the cross shape from the lidar (below), "brush": true = the brush beside the road (below)}.

The table (one row per metre from the time control): z_m (ground height on the centre line), fall_left_pct /
fall_right_pct (each half's fall to its edge, %), width_m (the flat bench between the breaks), canopy_over_road (0..1).
The features JSON: closed_low_spots (s0, s1, t, depth_cm, area_m2), draws_both_sides (likely culverts),
profile_low_points. Both come from the USGS 3DEP lidar (public domain).

Crown (config `crown`): the driven gravel's own cross shape, rounded, not two flat halves of the wider bench: a parabola
fitted every metre to the lidar's ground returns (the survey's `lidar` EPT, `survey.lidar`) within CROWN_ALONG m along
and the driven gravel across, outliers refitted -> `tilt` (its slope, + = left higher: the bank in a bend) and `crown`
(its middle over the chord between the edges: + = crowned, - = dished), each held over CROWN_SMOOTH m and clamped; the
falls are then those to the parabola's edges. The points are cached in the lidar
`cache` (git-ignored); needs laspy + lazrs.

Brush (config `brush`): per BRUSH_STEP m and side, the share (%) of 1 m cells BRUSH_BAND m from the gravel's edge
holding a lidar return (not ground) BRUSH_HAG m above the ground: shrubs, saplings, young growth -> `brushL` /
`brushR`. The flight was leaf-off (March - May 2019): bare deciduous brush returns less than it shows in summer, so
the map reads it as where, not how much.

Written: heights in cm over `datum` (the first row's height), falls in 0.1 %, widths in cm, canopy in %.
"""

import csv
import json
import os
import sys

import numpy as np
from scipy.ndimage import gaussian_filter1d, median_filter, uniform_filter1d
from scipy.spatial import cKDTree

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
sys.path.insert(0, HERE)

CROWN_ALONG = 1.5  # m along each side of a station
CROWN_MIN = 25  # ground returns at least
CROWN_OUT = 0.06  # m off the first fit (a stone, a tyre groove): dropped
CROWN_SMOOTH = 9  # m
CROWN_MAX = 0.12  # m
CROWN_TILT = 0.15  # m per m
CROWN_CHUNK = 250  # stations per fetched box
CROWN_GROUND = 2
BRUSH_STEP = 10  # m
BRUSH_BAND = (1, 10)  # m from the gravel's edge
BRUSH_HAG = (0.5, 2.5)  # m above the ground
BRUSH_REACH = 18  # m from the centre line: points kept


def crown(rows, width, cfg):
    """The lidar's cross shape over the driven gravel per station: (tilt, + = the left edge higher (m per m); middle over
    the chord between the edges (m, + = crowned))."""
    from bake import Proj
    from network_survey import lidar_points

    lc = cfg['survey']['lidar']
    proj = Proj(*cfg['origin'])
    xz = np.array([proj.fwd(float(r['lat']), float(r['lon'])) for r in rows])
    # the survey's own line (one row per metre), every 0.5 m; east / north, + = left of travel
    e, n = xz[:, 0], -xz[:, 1]
    d = np.concatenate([[0], np.cumsum(np.hypot(np.diff(e), np.diff(n)))])
    q = np.arange(0, d[-1] + 1e-6, 0.5)
    st = np.interp(q, d, np.arange(len(rows)))
    e, n = np.interp(q, d, e), np.interp(q, d, n)
    te, tn = np.gradient(e), np.gradient(n)
    tl = np.hypot(te, tn)
    te, tn = te / tl, tn / tl
    tree = cKDTree(np.c_[e, n])
    cache = os.path.join(ROOT, lc['cache'])
    os.makedirs(cache, exist_ok=True)
    pts = []
    for i0 in range(0, len(rows), CROWN_CHUNK):
        i1 = min(len(rows), i0 + CROWN_CHUNK)
        fn = os.path.join(cache, f'crown-{i0}-{i1}.npz')
        if not os.path.exists(fn):
            a, b = max(0, i0 - 10), min(len(rows), i1 + 10)
            x0, z0 = xz[a:b].min(0) - 10
            x1, z1 = xz[a:b].max(0) + 10
            p = lidar_points(lc['ept'], proj, (x0, x1, z0, z1))
            p = p[p[:, 3] == CROWN_GROUND][:, :3]
            near, _ = cKDTree(xz[a:b]).query(p[:, :2])
            np.savez_compressed(fn, p=p[near < 9])
        pts.append(np.load(fn)['p'])
    p = np.unique(np.concatenate(pts).round(3), axis=0)
    pe, pn, y = p[:, 0], -p[:, 1], p[:, 2]
    _, j = tree.query(np.c_[pe, pn])
    de, dn = pe - e[j], pn - n[j]
    s = st[j] + de * te[j] + dn * tn[j]
    t = te[j] * dn - tn[j] * de
    o = np.argsort(s)
    s, t, y = s[o], t[o], y[o]
    out = np.full((len(rows), 2), np.nan)
    for i in range(len(rows)):
        a, b = np.searchsorted(s, i - CROWN_ALONG), np.searchsorted(s, i + CROWN_ALONG)
        hw = width[i] / 2
        m = np.abs(t[a:b]) <= hw
        if m.sum() < CROWN_MIN:
            continue
        tt, ds, yy = t[a:b][m], s[a:b][m] - i, y[a:b][m]
        A = np.c_[np.ones(len(tt)), tt, tt * tt, ds]
        c = np.linalg.lstsq(A, yy, rcond=None)[0]
        k = np.abs(yy - A @ c) < CROWN_OUT
        if k.sum() >= CROWN_MIN:
            c = np.linalg.lstsq(A[k], yy[k], rcond=None)[0]
        out[i] = c[1], -c[2] * hw * hw
    ok = np.isfinite(out[:, 0])
    print(f'crown: {ok.sum()} of {len(out)} stations fitted from {len(p)} ground returns')
    for k in range(2):
        v = out[:, k]
        v[~ok] = np.interp(np.flatnonzero(~ok), np.flatnonzero(ok), v[ok])
        out[:, k] = uniform_filter1d(v, CROWN_SMOOTH, mode='nearest')
    return np.clip(out[:, 0], -CROWN_TILT, CROWN_TILT), np.clip(out[:, 1], -CROWN_MAX, CROWN_MAX)


def brush(rows, width, cfg):
    """Share of the cells beside the gravel with brush in them, per BRUSH_STEP m: (left, right) in 0..1."""
    from bake import Proj
    from network_survey import lidar_points

    lc = cfg['survey']['lidar']
    proj = Proj(*cfg['origin'])
    xz = np.array([proj.fwd(float(r['lat']), float(r['lon'])) for r in rows])
    cache = os.path.join(ROOT, lc['cache'])
    os.makedirs(cache, exist_ok=True)
    pts = []
    for i0 in range(0, len(rows), CROWN_CHUNK):
        i1 = min(len(rows), i0 + CROWN_CHUNK)
        fn = os.path.join(cache, f'veg-{i0}-{i1}.npz')
        if not os.path.exists(fn):
            a, b = max(0, i0 - 10), min(len(rows), i1 + 10)
            x0, z0 = xz[a:b].min(0) - BRUSH_REACH - 2
            x1, z1 = xz[a:b].max(0) + BRUSH_REACH + 2
            p = lidar_points(lc['ept'], proj, (x0, x1, z0, z1))
            near, _ = cKDTree(xz[a:b]).query(p[:, :2])
            np.savez_compressed(fn, p=p[near < BRUSH_REACH].astype(np.float32))
        pts.append(np.load(fn)['p'].astype(np.float64))
    p = np.unique(np.concatenate(pts), axis=0)
    # station / offset of each point (+ = left of travel; world +z is south)
    e, n = xz[:, 0], -xz[:, 1]
    te, tn = np.gradient(e), np.gradient(n)
    tl = np.hypot(te, tn)
    te, tn = te / tl, tn / tl
    _, j = cKDTree(np.c_[e, n]).query(np.c_[p[:, 0], -p[:, 1]])
    de, dn = p[:, 0] - e[j], -p[:, 1] - n[j]
    s = j + de * te[j] + dn * tn[j]
    t = te[j] * dn - tn[j] * de
    y, cl = p[:, 2], p[:, 3]
    # the ground per 1 m cell (median of its ground returns), the nearest cell's where a cell has none
    si = np.round(s).astype(int)
    ti = np.round(t).astype(int) + BRUSH_REACH + 2
    key = si * 64 + ti
    g = cl == CROWN_GROUND
    o = np.argsort(key[g], kind='stable')
    gk, gy = key[g][o], y[g][o]
    uk, first = np.unique(gk, return_index=True)
    gmed = np.array([np.median(a) for a in np.split(gy, first[1:])])
    _, gi = cKDTree(np.c_[uk // 64, uk % 64]).query(np.c_[si, ti])
    hag = y - gmed[gi]
    off = np.abs(t) - width[np.clip(si, 0, len(width) - 1)] / 2
    band = (off >= BRUSH_BAND[0]) & (off < BRUSH_BAND[1])
    bush = band & (cl == 1) & (hag > BRUSH_HAG[0]) & (hag < BRUSH_HAG[1])
    n_out = (len(rows) + BRUSH_STEP - 1) // BRUSH_STEP
    out = np.zeros((2, n_out))
    for k, side in enumerate((t > 0, t < 0)):
        b = si // BRUSH_STEP
        for i in range(n_out):
            m = side & (b == i)
            cells = len(np.unique(key[m & band]))
            if cells:
                out[k, i] = len(np.unique(key[m & bush])) / cells
    print(f'brush: {len(p)} returns, median {np.median(out) * 100:.0f} % of the cells beside the road')
    return out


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
    shape = crown(rows, width, cfg) if rc.get('crown') else None
    if shape:
        # the falls to the driven gravel's own edges (the parabola's), not the bench's breaks: the verge goes on from there
        hw = width / 2
        fl = (shape[1] / hw - shape[0]) * 100
        fr = (shape[1] / hw + shape[0]) * 100
    bush = brush(rows, width, cfg) if rc.get('brush') else None
    feats = json.load(open(os.path.join(ROOT, rc['features'])))
    out = {
        'meta': {
            'generated': 'scripts/realmap/road_survey.py ' + os.path.relpath(sys.argv[1], ROOT).replace(os.sep, '/'),
            'source': 'USGS 3D Elevation Program (3DEP) lidar point cloud, ground returns (public domain)',
            'units': 'h cm over datum, falls and tilt 0.1 %, width cm, crown mm, canopy %; one value per metre from station 0; brush % per brushStep m',
        },
        'step': 1,
        'datum': round(datum, 3),
        'h': [int(round((v - datum) * 100)) for v in z],
        'fallL': [int(round(v * 10)) for v in fl],
        'fallR': [int(round(v * 10)) for v in fr],
        'rough': rc.get('rough', []),
        'width': [int(round(v * 100)) for v in width],
        **(
            {'tilt': [int(round(v * 1000)) for v in shape[0]], 'crown': [int(round(v * 1000)) for v in shape[1]]}
            if shape
            else {}
        ),
        'canopy': [int(round(v * 100)) for v in can],
        **(
            {'brushStep': BRUSH_STEP, 'brushL': [int(round(v * 100)) for v in bush[0]], 'brushR': [int(round(v * 100)) for v in bush[1]]}
            if bush is not None
            else {}
        ),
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
