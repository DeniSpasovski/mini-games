"""
Surveyed trees: species and size from New York City's tree inventory (NYC Parks "Forestry Tree Points", NYC Open Data,
no restrictions on use) for the trees beside the stage road.

    python scripts/realmap/street_trees.py scripts/realmap/jackie.json [--force]

Run it after lidar_canopy.py. Reads the bake config's "streetTrees" block:

    "streetTrees": { "dataset": "hn5i-inap", "reach": 110, "clear": 10, "lines": ["westbound.json"],
                     "out": "src/games/rally/maps/jackie/street-trees.json" }

`clear`: no tree within this of a stage's line (the network's `stage`, and each of `lines` in the map's folder) counts:
the trunks a car off the road can reach stay as the lidar has them, so no stage time changes. (An added juniper is
driven through: it counts anywhere.)

The download is cached in sources/maps/<id>/nyc-trees/ (git-ignored; --force downloads it again). Writes `out`
(`RealTreesDef.surveyed`, maps/shared/types.ts) for the living, whole trees within `reach` m of the stage line:

- `types`: the game's tree types used (the inventory's genus -> the nearest of trees/species.ts, TYPES below).
- `named`: x, z, type per lidar crown (canopy*.json) that is a surveyed tree: a crown close to it and about as tall as its
  trunk says. The crown keeps its own place and height.
- `added`: x, z, height (m), type per surveyed tree the lidar has no crown for (young, small or planted since the flight),
  its height from its trunk diameter.
"""

import json
import os
import subprocess
import sys
import urllib.parse

import numpy as np
from scipy.spatial import cKDTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bake import ROOT, Proj  # noqa: E402

# Genus (or genus + species) -> tree type. A genus not listed keeps the map's own pick.
TYPES = {
    'oak_tree': ['Quercus'],
    'juniper': ['Juniperus', 'Thuja', 'Chamaecyparis', 'Taxus', 'Ilex'],
    'spruce_tree': ['Picea', 'Pseudotsuga', 'Abies', 'Larix', 'Taxodium', 'Metasequoia'],
    'white_pine': ['Pinus strobus'],
    'pine_tree': ['Pinus', 'Cedrus'],
    'hemlock_tree': ['Tsuga'],
    'beech_tree': ['Acer', 'Tilia', 'Fagus', 'Liriodendron'],
    'hornbeam_tree': ['Carpinus', 'Ostrya', 'Liquidambar', 'Prunus serotina', 'Celtis', 'Ginkgo', 'Nyssa', 'Sassafras'],
    'walnut_tree': ['Morus', 'Juglans', 'Carya', 'Aesculus', 'Catalpa', 'Paulownia'],
    'pale_tree': ['Platanus', 'Fraxinus', 'Populus'],
    'locust_tree': ['Gleditsia', 'Robinia', 'Styphnolobium', 'Ailanthus', 'Gymnocladus', 'Cladrastis', 'Zelkova', 'Ulmus'],
    'birch_tree': ['Betula'],
    'willow_tree': ['Salix'],
    # (and the small ornamentals)
    'fruit_tree': [
        'Prunus', 'Malus', 'Pyrus', 'Cercis', 'Amelanchier', 'Crataegus', 'Cornus', 'Syringa', 'Magnolia', 'Koelreuteria',
        'Cercidiphyllum', 'Lagerstroemia', 'Halesia', 'Chionanthus', 'Parrotia', 'Maackia',
    ],  # fmt: skip
}
# Trunks under YOUNG_DBH inches of these types are saplings, not a small copy of the grown tree.
CONIFERS_AND_SMALL = ('juniper', 'spruce_tree', 'white_pine', 'pine_tree', 'hemlock_tree', 'fruit_tree')
YOUNG_DBH = 5
# Height (m) by trunk diameter (inches, at 4.5 ft), and the types that stay low.
DBH = [1, 3, 6, 10, 15, 21, 28, 36, 48]
HEIGHT = [3, 4.5, 7, 10, 13, 16, 19, 21, 23]
CAP = {'fruit_tree': 8, 'juniper': 8}


def tree_type(name):
    """The game type of an inventory name "Genus species - common name", or None."""
    latin = name.split(' - ')[0]
    for t, names in TYPES.items():
        if any(latin == n or latin.startswith(n + ' ') for n in names if ' ' in n):
            return t
    genus = latin.split(' ')[0]
    return next((t for t, names in TYPES.items() if genus in names), None)


def densify(line):
    """A line's points every metre or less."""
    return np.vstack([a + (b - a) * np.linspace(0, 1, max(1, int(np.ceil(np.linalg.norm(b - a)))), endpoint=False)[:, None] for a, b in zip(line[:-1], line[1:])])  # fmt: skip


def pull(dataset, proj, line, reach, cache, force):
    """The inventory's rows around the stage line, box by box along it (cached)."""
    if os.path.exists(cache) and not force:
        return json.load(open(cache))
    rows = {}
    for i in range(0, len(line), 25):
        part = line[i : i + 26]
        (x0, z0), (x1, z1) = part.min(0) - reach, part.max(0) + reach
        ll = [proj.inv(x, z) for x, z in ((x0, z0), (x1, z1))]
        s, n = sorted(a for a, _ in ll)
        w, e = sorted(b for _, b in ll)
        query = urllib.parse.urlencode(
            {
                '$where': f'within_box(location,{n},{w},{s},{e})',
                '$limit': 50000,
                '$select': 'objectid,dbh,tpstructure,tpcondition,genusspecies,location',
            }
        )
        url = f'https://data.cityofnewyork.us/resource/{dataset}.json?{query}'
        out = subprocess.run(['curl', '-sSf', '-m', '120', url], capture_output=True, check=True)
        got = json.loads(out.stdout)
        assert len(got) < 50000, 'a box holds more rows than one request returns'
        rows.update({r['objectid']: r for r in got})
    os.makedirs(os.path.dirname(cache), exist_ok=True)
    with open(cache, 'w') as f:
        json.dump(list(rows.values()), f)
    return list(rows.values())


def main(cfg_path, force=False):
    cfg = json.load(open(cfg_path))
    tc = cfg['streetTrees']
    proj = Proj(*cfg['origin'])
    folder = os.path.join(ROOT, cfg['folder'])
    line = np.asarray(json.load(open(os.path.join(folder, 'network.json')))['stage']['cps'], float)[:, :2]
    cache = os.path.join(ROOT, 'sources', 'maps', os.path.basename(folder), 'nyc-trees', 'forestry.json')
    rows = pull(tc['dataset'], proj, line, tc['reach'], cache, force)

    stage = cKDTree(densify(line))
    others = [np.asarray(json.load(open(os.path.join(folder, f)))['stage']['cps'], float)[:, :2] for f in tc.get('lines', [])]
    driven = cKDTree(np.vstack([densify(p) for p in (line, *others)]))
    trees, unmapped = [], {}
    for r in sorted(rows, key=lambda r: int(r['objectid'])):
        if r.get('tpstructure') != 'Full' or r.get('tpcondition') == 'Dead' or 'location' not in r:
            continue
        lon, lat = r['location']['coordinates']
        x, z = proj.fwd(lat, lon)
        if stage.query((x, z))[0] > tc['reach']:
            continue
        t = tree_type(r.get('genusspecies', ''))
        if t is None:
            g = r.get('genusspecies', '?')
            unmapped[g] = unmapped.get(g, 0) + 1
            continue
        dbh = float(r.get('dbh') or 0)
        if dbh <= 0:
            continue
        if dbh < YOUNG_DBH and t not in CONIFERS_AND_SMALL:
            t = 'young_tree'
        height = min(float(np.interp(dbh, DBH, HEIGHT)), CAP.get(t, 99))
        trees.append((x, z, dbh, height, t))

    files = [cfg['lidarCanopy']['out'], *(b['out'] for b in cfg['lidarCanopy'].get('bands', {}).values())]
    crowns = np.vstack([np.asarray(json.load(open(os.path.join(ROOT, f)))['trees'], float).reshape(-1, 3) for f in files])
    kd = cKDTree(crowns[:, :2])
    used = np.zeros(len(crowns), bool)
    named, rest = {}, []
    # (the thickest trunks first: theirs are the crowns the lidar is surest of)
    for x, z, dbh, height, t in sorted(trees, key=lambda v: -v[2]):
        near = kd.query_ball_point((x, z), min(6.0, 3 + dbh / 12))
        fits = [
            i
            for i in near
            if not used[i] and 0.65 * height <= crowns[i, 2] <= (1.25 * CAP[t] if t in CAP else 1.6 * height)
        ]
        if not fits:
            rest.append((x, z, height, t))
            continue
        i = min(fits, key=lambda i: np.hypot(*(crowns[i, :2] - (x, z))))
        used[i] = True
        named[(int(crowns[i, 0]), int(crowns[i, 1]))] = t

    added = []
    for x, z, height, t in rest:
        # (a crown about here already stands for this trunk; two trunks in one spot are one tree)
        if kd.query((x, z))[0] < max(2.5, 0.15 * height):
            continue
        if any(np.hypot(x - a[0], z - a[1]) < 1.5 for a in added):
            continue
        added.append((x, z, height, t))

    clear = lambda x, z: driven.query((x, z))[0] > tc['clear']  # noqa: E731
    named = {p: t for p, t in named.items() if clear(*p)}
    added = [a for a in added if a[3] == 'juniper' or clear(a[0], a[1])]
    types = sorted({*named.values(), *(a[3] for a in added)})
    out = {
        'source': 'Tree species and sizes: NYC Parks Forestry Tree Points (NYC Open Data)',
        'types': types,
        'named': [v for (x, z), t in sorted(named.items()) for v in (x, z, types.index(t))],
        'added': [v for x, z, h, t in added for v in (round(x, 1), round(z, 1), round(h, 1), types.index(t))],
    }
    fn = os.path.join(ROOT, tc['out'])
    with open(fn, 'w', newline='\n') as f:
        json.dump(out, f, separators=(',', ':'))
    count = lambda ts: dict(sorted(((t, ts.count(t)) for t in set(ts)), key=lambda v: -v[1]))  # noqa: E731
    print(f'  {len(rows)} inventory rows, {len(trees)} living trees within {tc["reach"]} m')
    print(f'  {len(named)} lidar crowns named: {count(list(named.values()))}')
    print(f'  {len(added)} trees added: {count([a[3] for a in added])}')
    print(f'  genera left to the map: {unmapped}')
    print(f'  {os.path.relpath(fn, ROOT)}: {os.path.getsize(fn) / 1024:.0f} kB')


if __name__ == '__main__':
    main(sys.argv[1], '--force' in sys.argv[2:])
