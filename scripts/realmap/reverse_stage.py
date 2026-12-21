"""
The reverse of a v2 map: the stage moved onto the other carriageway, driven the other way. No OSM fetch: the forward
map's baked network.json is rewritten as a second stage of the same map.

    python scripts/realmap/reverse_stage.py scripts/realmap/jackie-westbound.json

Config: {"from": forward map folder, "out": edits file, "route": menu outline file, "origin", "chain": [edge ids of the new stage in driving
order], "runout": m, "surveyWidthsFrom", "templateWidth": the parkway template's pavement (m; the survey's end tapers to it), "routeSmoothSigma", "routeTolerance", "minCornerRadius"}.

- The chain's edges become the stage (control points smoothed as network.py does, bridge / under spans, surveyed
  widths per station); their nodes get their stage metres.
- The forward stage becomes plain edges again (`<id base + k>.0`, cut at its junction nodes), sampled on its centripetal
  Catmull-Rom line (the engine's): a motorway_link up to the first junction (the forward start ramp), the parkway past
  it, with its bridge / under spans and surveyed widths; the other tags from the nearest chain segment.
- Written as edits of the forward network.json (`out`: the new stage block, edges / nodes dropped and added, new tag
  sets), applied by the map when that stage is loaded, and the stage's control points for the menus (`route`).
"""

import json
import math
import os
import sys

import numpy as np
from scipy.spatial import cKDTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bake  # noqa: E402
from network import ROOT, extend_stage  # noqa: E402

WIDE = 99.0  # a surveyed width wider than any template: the template's own
WIDTH_TAPER = 160.0  # m over which a surveyed stretch widens back to the template's width (no sudden jog)
STEP = 8.0  # m between the forward stage's sampled points on its new edges


def taper_widths(rows, tpl_w, length=WIDTH_TAPER):
    """`rows` ([m, width] by station) with WIDE rows next to a surveyed stretch easing from its width to `tpl_w` over
    `length` m: the edges move out gradually where the survey ends instead of jumping to the template's."""
    surveyed = [(m, w) for m, w in rows if w < WIDE]
    if not surveyed:
        return
    for row in rows:
        if row[1] < WIDE:
            continue
        for m, w in surveyed:
            d = abs(row[0] - m)
            if d < length and w < tpl_w:
                row[1] = min(row[1], round(w + (tpl_w - w) * d / length, 2))


def centripetal(cps, step=1.0):
    """Centripetal Catmull-Rom through `cps` (end points duplicated), sampled ~`step` m apart (the engine's line)."""
    p = np.array(cps, float)
    p = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    out = [p[1]]
    for i in range(1, len(p) - 2):
        p0, p1, p2, p3 = p[i - 1], p[i], p[i + 1], p[i + 2]

        def tj(ti, a, b):
            return ti + max(np.linalg.norm(b - a), 1e-6) ** 0.5

        t0 = 0.0
        t1 = tj(t0, p0, p1)
        t2 = tj(t1, p1, p2)
        t3 = tj(t2, p2, p3)
        n = max(2, int(math.ceil(np.linalg.norm(p2 - p1) / step)))
        for t in np.linspace(t1, t2, n + 1)[1:]:
            a1 = (t1 - t) / (t1 - t0) * p0 + (t - t0) / (t1 - t0) * p1
            a2 = (t2 - t) / (t2 - t1) * p1 + (t - t1) / (t2 - t1) * p2
            a3 = (t3 - t) / (t3 - t2) * p2 + (t - t2) / (t3 - t2) * p3
            b1 = (t2 - t) / (t2 - t0) * a1 + (t - t0) / (t2 - t0) * a2
            b2 = (t3 - t) / (t3 - t1) * a2 + (t - t1) / (t3 - t1) * a3
            out.append((t2 - t) / (t2 - t1) * b1 + (t - t1) / (t2 - t1) * b2)
    return np.array(out)


def cum(p):
    return np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])


def seg_tags(e):
    """Tag set index per segment of edge e."""
    n = len(e['pts']) // 2 - 1
    out = []
    for k, (s0, ti) in enumerate(e['tags']):
        s1 = e['tags'][k + 1][0] if k + 1 < len(e['tags']) else n
        out += [ti] * (s1 - s0)
    return out


def width_at(st, m):
    """[[m, width]] table -> width at m (clamped)."""
    if not st:
        return None
    a = np.array(st, float)
    return float(np.interp(m, a[:, 0], a[:, 1]))


def main():
    cfg = json.load(open(sys.argv[1]))
    src = os.path.join(ROOT, cfg['from'])
    net = json.load(open(os.path.join(src, 'network.json')))
    sets = net['tagSets']
    edges = {e['id']: e for e in net['edges']}
    nodes = {n[0]: n for n in net['nodes']}
    old = net['stage']
    # the forward map's hand edits that move the routes' structures (network-patches.json `setStructure`): on `stage`
    # they cut / lay the forward stage's spans (its new edges get them), on a chain edge the new stage's own
    pp = os.path.join(src, 'network-patches.json')
    patches = [q for q in (json.load(open(pp)) if os.path.exists(pp) else []) if q.get('op') == 'setStructure']
    for q in patches:
        if q['edge'] != 'stage':
            continue
        cut = [
            r
            for sp in old['spans']
            for r in (
                [sp]
                if sp['to'] <= q['from'] or sp['from'] >= q['to']
                else ([{**sp, 'to': q['from']}] if sp['from'] < q['from'] else [])
                + ([{**sp, 'from': q['to']}] if sp['to'] > q['to'] else [])
            )
        ]
        if q['kind'] != 'ground':
            cut.append({'kind': 'bridge' if q['kind'] == 'bridge' else 'under', 'from': q['from'], 'to': q['to']})
        old = {**old, 'spans': sorted(cut, key=lambda sp: sp['from'])}
    edge_patch = {}
    for q in patches:
        if q['edge'] != 'stage':
            edge_patch.setdefault(q['edge'], []).append(q)

    def tag_id(t):
        key = json.dumps(t, sort_keys=True)
        for i, s in enumerate(sets):
            if json.dumps(s, sort_keys=True) == key:
                return i
        sets.append(t)
        return len(sets) - 1

    # --- 1. the chain: raw polyline, per-segment tags, per-vertex edge metres ----------------------------------------
    chain = [edges[c] for c in cfg['chain']]
    for a, b in zip(chain, chain[1:]):
        assert a['nodes'][1] == b['nodes'][0], f'chain broken between {a["id"]} and {b["id"]}'
    raw, rtag, redge, rem = [], [], [], []  # points, tag of the segment starting here, edge, metres along that edge
    for e in chain:
        p = np.array(e['pts'], float).reshape(-1, 2)
        acc = cum(p)
        tg = seg_tags(e)
        for i in range(len(p) - (0 if e is chain[-1] else 1)):
            raw.append(p[i])
            rtag.append(tg[min(i, len(tg) - 1)])
            redge.append(e['id'])
            rem.append(acc[i])
    raw = np.array(raw)
    cps, smooth = bake.control_points(raw, cfg['routeSmoothSigma'], cfg['routeTolerance'], cfg['minCornerRadius'])
    sacc = cum(smooth)
    length = float(sacc[-1])
    skd = cKDTree(smooth)

    def along_new(x, z):
        return float(sacc[skd.query([x, z])[1]])

    # spans
    spans = []
    for i in range(len(raw) - 1):
        t = sets[rtag[i]]
        layer = t.get('layer', 0)
        kind = 'bridge' if t.get('bridge') else ('under' if layer < 0 else None)
        mid = (rem[i] + rem[i + 1]) / 2 if redge[i + 1] == redge[i] else rem[i]
        for q in edge_patch.get(redge[i], []):
            if q['from'] <= mid <= q['to']:
                kind = None if q['kind'] == 'ground' else ('bridge' if q['kind'] == 'bridge' else 'under')
                layer = 1 if kind == 'bridge' else (-1 if kind else 0)
        if not kind:
            continue
        lo, hi = sorted((along_new(*raw[i]), along_new(*raw[i + 1])))
        if spans and spans[-1]['kind'] == kind and lo - spans[-1]['to'] < 4:
            spans[-1]['to'] = max(spans[-1]['to'], hi)
        else:
            spans.append({'kind': kind, 'from': lo, 'to': hi, 'layer': layer or 1})
    spans = [{**s, 'from': round(s['from']), 'to': round(s['to'])} for s in spans if s['to'] - s['from'] >= 3]

    # surveyed widths every 20 m: the chain edge's own table (or its surveyWidth)
    ralong = np.array([along_new(*q) for q in raw])
    widths = []
    for m in np.arange(0, length, 20.0):
        i = int(np.clip(np.searchsorted(ralong, m) - 1, 0, len(raw) - 1))
        e = edges[redge[i]]
        w = width_at(e.get('widths'), rem[i] + (m - ralong[i])) or e.get('surveyWidth')
        if w:
            widths.append([round(float(m), 1), round(float(w), 2)])

    # --- 2. the forward stage as plain edges ---------------------------------------------------------------------
    fwd_line = list(old['cps']) + [list(q) for q in (old.get('runout') or {}).get('pts', [])]
    fl = centripetal(old['cps'], 1.0)
    if old.get('runout'):
        fl = np.vstack([fl, centripetal([old['cps'][-1]] + old['runout']['pts'], 1.0)[1:]])
    facc = cum(fl)
    fkd = cKDTree(fl)
    fscale = (old['length'] + (old.get('runout') or {}).get('length', 0)) / facc[-1]
    stage_nodes = sorted((n for n in net['nodes'] if n[4] >= 0), key=lambda n: n[4])
    cut_idx = [int(np.argmin(np.abs(facc * fscale - n[4]))) for n in stage_nodes]
    cut_idx[0], cut_idx[-1] = 0, len(fl) - 1
    chain_kd = cKDTree(raw)
    base = cfg.get('idBase', 9900000001)
    new_edges = []
    for k in range(len(stage_nodes) - 1):
        a, b = cut_idx[k], cut_idx[k + 1]
        if b <= a:
            continue
        seg = fl[a : b + 1]
        sacc_e = cum(seg)
        nstep = max(1, int(round(sacc_e[-1] / STEP)))
        pick = np.unique(np.searchsorted(sacc_e, np.linspace(0, sacc_e[-1], nstep + 1)).clip(0, len(seg) - 1))
        pts = seg[pick].copy()
        pts[0] = stage_nodes[k][1:3]
        pts[-1] = stage_nodes[k + 1][1:3]
        # tags per segment: base tags from the nearest chain segment, bridge / under from the forward spans
        m0 = facc[a] * fscale
        pacc = m0 + cum(pts) * fscale
        runs = []
        for s in range(len(pts) - 1):
            mid = (pts[s] + pts[s + 1]) / 2
            near = sets[rtag[min(chain_kd.query(mid)[1], len(rtag) - 1)]]
            t = {k2: v for k2, v in near.items() if k2 not in ('bridge', 'tunnel', 'layer')}
            mm = (pacc[s] + pacc[s + 1]) / 2
            for sp in old['spans']:
                if sp['from'] <= mm <= sp['to']:
                    if sp['kind'] == 'bridge':
                        t.update(bridge=True, layer=sp.get('layer', 1))
                    else:
                        t['layer'] = -1
                        if near.get('tunnel'):
                            t['tunnel'] = True
            ti = tag_id(t)
            if not runs or runs[-1][1] != ti:
                runs.append([s, ti])
        e = {
            'id': f'{base + k}.0',
            'kind': 'motorway_link' if k == 0 else 'motorway',
            'pts': [round(float(v), 2) for v in pts.reshape(-1)],
            'nodes': [stage_nodes[k][0], stage_nodes[k + 1][0]],
            'tags': runs,
            'oneway': True,
        }
        if k > 0:
            e.update(name='Jackie Robinson Parkway', ref='JR')
        if old.get('widths'):
            e['widths'] = [
                [round(float(m - m0), 1), w] for m, w in old['widths'] if m0 - 20 <= m <= pacc[-1] + 20
            ]
            e['surveyWidth'] = round(float(np.median([w for _, w in e['widths']] or [old.get('surveyWidth', 7)])), 2)
        new_edges.append(e)

    # The forward map's `surveyWidthsFrom` (its stage metres): the survey narrows the parkway only from there on, the
    # template's lanes before it. Baked in here (a width over the template's = the template's), the reverse map sets none.
    wf = cfg.get('surveyWidthsFrom')
    if wf is not None:
        def fwd_m(x, z):
            return float(facc[fkd.query([x, z])[1]] * fscale)

        sl = centripetal(cps, 1.0)
        sl_acc = cum(sl)
        for row in widths:
            q = sl[int(np.searchsorted(sl_acc, row[0]).clip(0, len(sl) - 1))]
            if fwd_m(*q) < wf:
                row[1] = WIDE
        for e in new_edges:
            p = np.array(e['pts'], float).reshape(-1, 2)
            pa = cum(p)
            for row in e.get('widths', []):
                q = p[int(np.searchsorted(pa, row[0]).clip(0, len(p) - 1))]
                if fwd_m(*q) < wf:
                    row[1] = WIDE
        tpl_w = cfg.get('templateWidth')
        if tpl_w:
            taper_widths(widths, tpl_w)
            for e in new_edges:
                taper_widths(e.get('widths', []), tpl_w)

    # --- 3. assemble ---------------------------------------------------------------------------------------------
    chain_ids = {e['id'] for e in chain}
    chain_nodes = {n for e in chain for n in e['nodes']}
    rest = [e for e in net['edges'] if e['id'] not in chain_ids] + new_edges
    used = {n for e in rest for n in e['nodes']}
    out_nodes = []
    for n in net['nodes']:
        nid = n[0]
        if nid in chain_nodes:
            if nid not in used and nid not in (chain[0]['nodes'][0], chain[-1]['nodes'][1]):
                continue  # (a joint between two chain edges: the stage runs through it)
            out_nodes.append([nid, n[1], n[2], n[3], round(along_new(n[1], n[2]), 2)])
        elif nid in used:
            out_nodes.append([nid, n[1], n[2], n[3], -1.0])
    first, last = chain[0]['nodes'][0], chain[-1]['nodes'][1]
    for n in out_nodes:
        if n[0] == first:
            n[4] = 0.0
        if n[0] == last:
            n[4] = round(length, 2)
    stage = {
        'cps': [[round(float(x), 2), round(float(z), 2)] for x, z in cps],
        'spans': spans,
        'length': round(length, 1),
    }
    if widths:
        stage['surveyWidth'] = round(float(np.median([w for _, w in widths if w < WIDE] or [7.0])), 2)
        stage['widths'] = widths
    if old.get('boreWidths'):
        stage['boreWidths'] = True
    res = {**net, 'stage': stage, 'nodes': out_nodes, 'edges': rest, 'tagSets': sets}
    if res.get('survey', {}).get('wallsUntil'):
        res['survey'] = {**res['survey'], 'wallsUntil': round(length, 1)}
    extend_stage(res, cfg.get('runout', 0))

    # --- 4. what differs from the forward network.json (the map applies it on load: one network, two stages) -------
    def by_id(items, key):
        return {key(x): x for x in items}

    orig = json.load(open(os.path.join(src, 'network.json')))
    fe, re_ = by_id(orig['edges'], lambda e: e['id']), by_id(res['edges'], lambda e: e['id'])
    fn, rn = by_id(orig['nodes'], lambda n: n[0]), by_id(res['nodes'], lambda n: n[0])
    n_sets = len(orig['tagSets'])
    delta = {
        'note': f'scripts/realmap/reverse_stage.py {sys.argv[1]}: the stage on the other carriageway, as edits of network.json',
        'stage': res['stage'],
        'dropEdges': [i for i in fe if i not in re_],
        'edges': [e for i, e in re_.items() if fe.get(i) != e],
        'dropNodes': [i for i in fn if i not in rn],
        'nodes': [n for i, n in rn.items() if fn.get(i) != n],
        'tagSets': res['tagSets'][n_sets:],
        'survey': {'wallsUntil': res['survey']['wallsUntil']} if res.get('survey', {}).get('wallsUntil') else {},
    }
    with open(os.path.join(ROOT, cfg['out']), 'w') as f:
        json.dump(delta, f, separators=(',', ':'))
    # the menus' light route outline (the stage's info must not import the big file)
    with open(os.path.join(ROOT, cfg['route']), 'w') as f:
        json.dump({'route': res['stage']['cps']}, f, separators=(',', ':'))

    print(f'reverse stage {length:.0f} m (+ run-out {res["stage"].get("runout", {}).get("length", 0)} m), '
          f'{len(cps)} control points, spans: ' + ', '.join(f'{s["kind"]} {s["from"]}-{s["to"]}' for s in spans))  # fmt: skip
    print(f'forward stage -> {len(new_edges)} edges; nodes {len(out_nodes)} (was {len(net["nodes"])})')


if __name__ == '__main__':
    main()
