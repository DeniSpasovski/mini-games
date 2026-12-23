"""
Builds the spectator cast from MakeHuman (CC0 core; the clothes and hair are CC0 or CC BY, see THIRD-PARTY.md) for
pack-cast.mjs: one mesh per person in the rest pose, skin weights on the game's bones, and one texture atlas.

    python3 scripts/people/cast.py <out dir> [name ...]

Needs Blender as a module (pip install bpy pillow numpy scipy) with the MPFB add-on enabled and these MakeHuman asset
packs unpacked into its user data: makehuman_system_assets, shirts01-03, pants01-02, shoes01-02, hair01, hats01,
glasses01. None of those files are in the repository. Point BLENDER_USER_RESOURCES at that Blender profile.

Writes <out>/<name>.json (joints, parts), <name>.bin (float32 position 3, normal 3, uv 2, weights 15 per vertex, then
u32 indices, part by part) and <name>.webp (the atlas), for staff also <name>.mask.webp (where the game puts the
team's or vest's colours: uniform.py).
"""
import json
import math
import os
import sys

import bpy  # first: it puts Blender's own modules (addon_utils, mathutils) on the path
import addon_utils
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import barycentric_transform
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

from cast_list import CAST
import uniform

# The game's bones (engine/people-cast.ts), and which MakeHuman bones move with each.
BONES = ['pelvis', 'spine', 'head', 'upL', 'upR', 'foreL', 'foreR', 'thighL', 'thighR', 'shinL', 'shinR', 'footL',
         'footR', 'clavL', 'clavR']
ATLAS = 1024
# Where an outfit's texture holds what a tint leaves alone (the jeans under the field jacket).
KEEP = {'male_casualsuit05': (0, 0.55, 0.61, 1)}
PAD = 4


def bone_shares(name):
    side = 'L' if name.endswith('_l') else 'R'
    stem = name.rsplit('_', 1)[0] if name.endswith(('_l', '_r')) else name
    if stem in ('Root', 'pelvis'):
        return {'pelvis': 1}
    if name == 'spine_01':
        return {'pelvis': 0.5, 'spine': 0.5}
    if name.startswith('spine') or stem == 'breast':
        return {'spine': 1}
    if name == 'neck_01':
        return {'head': 0.6, 'spine': 0.4}
    if name == 'head':
        return {'head': 1}
    if stem == 'clavicle':
        return {f'clav{side}': 1}
    if stem == 'upperarm':
        return {f'up{side}': 1}
    if stem in ('lowerarm', 'hand') or stem.split('_')[0] in ('thumb', 'index', 'middle', 'ring', 'pinky'):
        return {f'fore{side}': 1}
    if stem == 'thigh':
        return {f'thigh{side}': 1}
    if stem == 'calf':
        return {f'shin{side}': 1}
    if stem in ('foot', 'ball'):
        return {f'foot{side}': 1}
    return {}


def one(folder, ext):
    return os.path.join(folder, next(x for x in sorted(os.listdir(folder)) if x.endswith(ext)))


def build(spec):
    """The person in Blender: body, skin, face parts, hair, clothes, rigged."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    addon_utils.enable('bl_ext.user_default.mpfb', default_set=True)
    from bl_ext.user_default.mpfb.services import HumanService, LocationService
    data = LocationService.get_user_data()
    race = dict(caucasian=0.0, asian=0.0, african=0.0)
    race[spec['race']] = 1.0
    macro = dict(cupsize=0.5, firmness=0.6, proportions=0.6, race=race, **spec['macro'])
    base = HumanService.create_human(macro_detail_dict=macro)
    rig = HumanService.add_builtin_rig(base, 'game_engine')
    HumanService.set_character_skin(one(f"{data}/skins/{spec['skin']}", '.mhmat'), base, skin_type='GAMEENGINE')
    parts = [(base, 'skin')]

    def add(folder, name, kind, role):
        o = HumanService.add_mhclo_asset(one(f'{data}/{folder}/{name}', '.mhclo'), base, asset_type=kind,
                                         subdiv_levels=0, material_type='GAMEENGINE')
        parts.append((o, role))
        return o

    add('eyes', 'low-poly', 'Eyes', 'eyes')
    add('eyebrows', spec['brows'], 'Eyebrows', 'brows')
    add('eyelashes', 'eyelashes01', 'Eyelashes', 'lashes')
    add('hair', spec['hair'], 'Hair', 'hair')
    for c in spec['clothes']:
        role = 'shoes' if 'shoes' in c or 'boots' in c or 'sneakers' in c or 'flats' in c else 'cloth'
        if 'glasses' in c:
            role = 'glasses'
        elif 'fedora' in c or 'cloche' in c:
            role = 'hat'
        add('clothes', c, 'Clothes', role)
    eye = f"{data}/eyes/materials/{spec['eyes']}_eye.png"
    return base, rig, parts, eye


# A Mediterranean olive tan over a light skin texture (r, g, b).
TAN = (0.88, 0.77, 0.65)


def tuck(lower, upper, lift=False):
    """Pushes the lower garment just under the upper one where they overlap, so it cannot poke through. `lift`: the
    upper one also stands clear of what still shows under it (a waistband cutting a ragged line through a hem)."""
    co = [v.co.copy() for v in upper.data.vertices]
    polys = [list(f.vertices) for f in upper.data.polygons]
    bvh = BVHTree.FromPolygons(co, polys)

    for v in lower.data.vertices:
        loc, nor, _, _ = bvh.find_nearest(v.co, 0.045)
        if loc is None:
            continue
        away = v.co - loc
        out = away.dot(nor)
        # Deep inside already, or past the upper garment's hem (the nearest point is off to the side).
        if out < -0.006 or (away - nor * out).length > 0.008:
            continue
        v.co = loc - nor * 0.008
    if not lift:
        return
    under = BVHTree.FromPolygons([v.co.copy() for v in lower.data.vertices],
                                 [list(f.vertices) for f in lower.data.polygons])
    for v in upper.data.vertices:
        loc, nor, _, _ = under.find_nearest(v.co, 0.02)
        if loc is None:
            continue
        away = v.co - loc
        out = away.dot(nor)
        if out < 0.007 and (away - nor * out).length < 0.008:
            v.co = loc + nor * 0.007


def slim_socks(part):
    """Draws the socks that come with some shoes in round the ankle: they show through a folded trouser hem."""
    pos = part['pos']
    floor = pos[:, 1].min()
    for side in (pos[:, 0] > 0, pos[:, 0] <= 0):
        high = np.flatnonzero(side & (pos[:, 1] > floor + 0.085))
        if not len(high):
            continue
        ring = pos[np.ix_(high, (0, 2))]
        centre = (ring.min(0) + ring.max(0)) / 2
        k = np.clip((pos[high, 1] - floor - 0.085) / 0.02, 0, 1)[:, None]
        pos[np.ix_(high, (0, 2))] = centre + (ring - centre) * (1 - 0.3 * k)


def texture_of(obj):
    for m in obj.data.materials:
        for n in m.node_tree.nodes:
            if n.type == 'TEX_IMAGE' and n.image and any(l.to_socket.name == 'Base Color' for l in n.outputs[0].links):
                return bpy.path.abspath(n.image.filepath)
    return None


def game(v):
    """Blender (Z up, facing -Y) to the game's frame (Y up, facing +Z)."""
    return (v[0], v[2], -v[1])


def extract(obj, role):
    """Triangles of the evaluated rest mesh: vertices split where the uv or the normal differ."""
    for md in list(obj.modifiers):
        if md.type == 'SUBSURF':
            obj.modifiers.remove(md)
    dg = bpy.context.evaluated_depsgraph_get()
    e = obj.evaluated_get(dg)
    me = e.to_mesh()
    me.calc_loop_triangles()
    uvs = me.uv_layers.active.data
    nors = me.corner_normals
    names = [g.name for g in obj.vertex_groups]
    mw = e.matrix_world
    nm = mw.to_3x3().inverted().transposed()
    key, pos, nor, uv, weights, idx = {}, [], [], [], [], []
    for t in me.loop_triangles:
        for li, vi in zip(t.loops, t.vertices):
            n = (nm @ nors[li].vector).normalized()
            u = uvs[li].uv
            k = (vi, round(u[0], 5), round(u[1], 5), round(n[0], 2), round(n[1], 2), round(n[2], 2))
            i = key.get(k)
            if i is None:
                i = key[k] = len(pos)
                pos.append(game(mw @ me.vertices[vi].co))
                nor.append(game(n))
                uv.append((u[0], 1 - u[1]))
                w = [0.0] * len(BONES)
                for g in me.vertices[vi].groups:
                    for b, share in bone_shares(names[g.group]).items():
                        w[BONES.index(b)] += g.weight * share
                if not sum(w):
                    w[BONES.index('head')] = 1.0
                weights.append(w)
            idx.append(i)
    e.to_mesh_clear()
    return dict(role=role, pos=np.array(pos, np.float32), nor=np.array(nor, np.float32), uv=np.array(uv, np.float32),
                w=np.array(weights, np.float32), idx=np.array(idx, np.uint32).reshape(-1, 3))


def take(part, keep):
    """The part with only the triangles `keep`."""
    idx = part['idx'][keep]
    used, inv = np.unique(idx, return_inverse=True)
    out = {k: (part[k][used] if k in ('pos', 'nor', 'uv', 'w') else part[k]) for k in part}
    out['idx'] = inv.reshape(-1, 3).astype(np.uint32)
    return out


def cull_hidden(part, covers):
    """Drops the triangles that sit under `covers`: every ray round the normal hits cloth within 6 cm."""
    verts, polys = [], []
    for c in covers:
        n = len(verts)
        verts += [Vector(v) for v in c['pos']]
        polys += [[int(i) + n for i in t] for t in c['idx']]
    if not polys:
        return part
    bvh = BVHTree.FromPolygons(verts, polys)
    hidden = np.zeros(len(part['pos']), bool)
    for i, (p, n) in enumerate(zip(part['pos'], part['nor'])):
        n = Vector(n).normalized()
        side = n.orthogonal().normalized()
        rays = [n] + [(n + Matrix.Rotation(k * math.pi / 3, 3, n) @ side * 0.7).normalized() for k in range(6)]
        o = Vector(p) - n * 0.004
        hidden[i] = all(bvh.ray_cast(o, d, 0.065)[0] is not None for d in rays)
    return take(part, ~hidden[part['idx']].all(1))


def trim_hair(part, edge, any_of=False):
    """Removes the hair a hat covers: the triangles of a hair part above `edge(vertices)`, wholly unless `any_of`."""
    if part['role'] != 'hair':
        return part
    above = part['pos'][:, 1] > edge(part['pos'])
    tri = above[part['idx']]
    return take(part, ~(tri.any(1) if any_of else tri.all(1)))


def headwear(kind, color, parts):
    """A baseball cap or a beanie fitted round the head and hair; the hair above its edge is removed."""
    body = next(p for p in parts if p['role'] == 'skin')
    eyes = next(p for p in parts if p['role'] == 'eyes')
    eye_y = float(eyes['pos'][:, 1].mean())
    near = [p for p in parts if p['role'] in ('skin', 'hair')]
    verts, polys = [], []
    for p in near:
        n = len(verts)
        verts += [Vector(v) for v in p['pos']]
        polys += [[int(i) + n for i in t] for t in p['idx']]
    bvh = BVHTree.FromPolygons(verts, polys)
    skull = body['pos'][body['pos'][:, 1] > eye_y]
    cz = float((skull[:, 2].max() + skull[:, 2].min()) / 2)
    c = Vector((0, eye_y + 0.015, cz))
    lift = dict(cap=(0.052, 0.035, 0.008), beanie=(0.045, 0.012, -0.022))[kind]
    gap = dict(cap=0.008, beanie=0.012)[kind]

    def line(az):
        front = math.cos(az)
        f, s, b = lift
        return eye_y + (s + (f - s) * front if front > 0 else s + (s - b) * front)

    def ray(az, el):
        d = Vector((math.sin(az) * math.cos(el), math.sin(el), math.cos(az) * math.cos(el)))
        r, o = 0.0, c.copy()
        for _ in range(8):
            hit = bvh.ray_cast(o, d, 0.2)[0]
            if hit is None:
                break
            r = max(r, (hit - c).length)
            o = hit + d * 0.001
        return c + d * (min(r, 0.155) + gap)

    seg, rings = 20, 6
    grid = []
    for j in range(seg):
        az = j / seg * math.tau
        lo, hi = -0.6, 1.2
        for _ in range(18):
            mid = (lo + hi) / 2
            lo, hi = (mid, hi) if ray(az, mid).y < line(az) else (lo, mid)
        grid.append([ray(az, lo + (math.pi / 2 - lo) * k / rings) for k in range(rings)])
    top = ray(0, math.pi / 2)
    pos, idx, uv = [], [], []
    cuff = 0.82 if kind == 'beanie' else 1.0

    def vert(p, shade):
        pos.append(tuple(p))
        uv.append((0.25 if shade < 1 else 0.75, 0.5))
        return len(pos) - 1

    def quad(a, b, c_, d):
        idx.extend([(a, b, c_), (a, c_, d)])

    for k in range(rings):
        shade = cuff if k == 0 else 1.0
        for j in range(seg):
            a, b = grid[j][k], grid[(j + 1) % seg][k]
            if k == rings - 1:
                idx.append((vert(a, shade), vert(b, shade), vert(top, shade)))
            else:
                quad(vert(a, shade), vert(b, shade), vert(grid[(j + 1) % seg][k + 1], shade),
                     vert(grid[j][k + 1], shade))
    if kind == 'cap':
        arc = [j % seg for j in range(-4, 5)]
        inner = [grid[j][0] for j in arc]
        outer = []
        for n, p in enumerate(inner):
            t = (n - 4) / 4
            outer.append(p + Vector((p.x * 0.05, -0.012 - 0.012 * t * t, 0.085 * (1 - 0.7 * t * t))))
        for n in range(len(arc) - 1):
            quad(vert(inner[n], 0.9), vert(outer[n], 0.9), vert(outer[n + 1], 0.9), vert(inner[n + 1], 0.9))
            quad(vert(inner[n + 1] - Vector((0, 0.004, 0)), 0.8), vert(outer[n + 1] - Vector((0, 0.004, 0)), 0.8),
                 vert(outer[n] - Vector((0, 0.004, 0)), 0.8), vert(inner[n] - Vector((0, 0.004, 0)), 0.8))
    pos = np.array(pos, np.float32)
    idx = np.array(idx, np.uint32)
    nor = np.zeros_like(pos)
    for t in idx:
        n = np.cross(pos[t[1]] - pos[t[0]], pos[t[2]] - pos[t[0]])
        nor[t] += n
    # Smooth across the split vertices.
    keys = {}
    for i, p in enumerate(pos):
        keys.setdefault(tuple(np.round(p, 4)), []).append(i)
    for ids in keys.values():
        nor[ids] = nor[ids].sum(0)
    nor /= np.linalg.norm(nor, axis=1, keepdims=True) + 1e-9
    w = np.zeros((len(pos), len(BONES)), np.float32)
    w[:, BONES.index('head')] = 1
    swatch = np.zeros((32, 64, 4), np.uint8)
    rng = np.random.default_rng(7)
    rgb = np.array([int(color[i:i + 2], 16) for i in (1, 3, 5)], np.float32)
    noise = rng.normal(1, 0.035, (32, 64, 1))
    swatch[..., :3] = np.clip(rgb * noise, 0, 255)
    swatch[:, :32, :3] = swatch[:, :32, :3] * 0.72
    swatch[..., 3] = 255
    out = [trim_hair(p, lambda v: np.array([line(a) for a in np.arctan2(v[:, 0], v[:, 2] - cz)]) + 0.004)
           for p in parts]
    out.append(dict(role='headwear', pos=pos, nor=nor, uv=np.array(uv, np.float32), w=w, idx=idx,
                    image=Image.fromarray(swatch)))
    return out


def islands(part, size):
    """Connected uv islands of a part as pixel rectangles with their triangle lists and texel density."""
    uv, idx, pos = part['uv'], part['idx'], part['pos']
    _, weld = np.unique(np.round(uv, 4), axis=0, return_inverse=True)
    parent = np.arange(weld.max() + 1)

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for t in weld[idx]:
        r = find(t[0])
        for v in t[1:]:
            parent[find(v)] = r
    root = np.array([find(weld[t[0]]) for t in idx])
    out = []
    for r in np.unique(root):
        tris = np.where(root == r)[0]
        p = uv[idx[tris]].reshape(-1, 2) * size
        x0, y0 = np.floor(p.min(0)).astype(int)
        x1, y1 = np.ceil(p.max(0)).astype(int)
        out.append([x0, y0, max(x1, x0 + 2), max(y1, y0 + 2), list(tris)])
    # Islands that share texture (mirrored pairs, stacked shells) become one rectangle.
    merged = True
    while merged:
        merged = False
        for i in range(len(out)):
            for j in range(len(out) - 1, i, -1):
                a, b = out[i], out[j]
                w = min(a[2], b[2]) - max(a[0], b[0])
                h = min(a[3], b[3]) - max(a[1], b[1])
                small = min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1]))
                if w > 0 and h > 0 and w * h > 0.3 * small:
                    out[i] = [min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3]), a[4] + b[4]]
                    del out[j]
                    merged = True
    rects = []
    for x0, y0, x1, y1, tris in out:
        t = idx[tris]
        world = np.linalg.norm(np.cross(pos[t[:, 1]] - pos[t[:, 0]], pos[t[:, 2]] - pos[t[:, 0]]), axis=1).sum() / 2
        p = uv[t] * size
        a, b = p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]
        texel = np.abs(a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]).sum() / 2
        rects.append(dict(box=(x0, y0, x1, y1), tris=np.array(tris), density=max(1.0, math.sqrt(texel / max(world, 1e-6)))))
    return rects


def shelves(sizes):
    """Places (w, h) boxes in shelves of an ATLAS square; None when they do not fit."""
    order = sorted(range(len(sizes)), key=lambda i: -sizes[i][1])
    at = [None] * len(sizes)
    x = y = h = 0
    for i in order:
        w, hh = sizes[i]
        if w > ATLAS:
            return None
        if x + w > ATLAS:
            x, y, h = 0, y + h, 0
        if y + hh > ATLAS:
            return None
        at[i] = (x, y)
        x += w
        h = max(h, hh)
    return at


# Texels per metre relative to the clothes: the face is what one looks at.
DENSITY = dict(skin=0.8, head=1.9, eyes=1.6, brows=1.0, lashes=0.8, hair=0.8, cloth=1.0, shoes=0.7, glasses=0.5,
               hat=0.8)
CUTOUT = ('hair', 'brows', 'lashes', 'glasses')


def source(part):
    """The part's texture, cloth with its ambient occlusion multiplied in."""
    if 'image' in part:
        return part['image']
    if 'painted' in part:
        return part['painted']
    img = Image.open(part['texture']).convert('RGBA')
    if part.get('blank'):
        img = blank(img, part['blank'])
    if part['role'] not in CUTOUT:
        img.putalpha(255)
    elif part['role'] == 'hair':
        # Fuller: thin strand ends fall under the alpha cut, more so in the smaller mips seen from further off.
        img.putalpha(img.getchannel('A').point(lambda a: min(255, int(a * 1.7))))
    elif part['role'] == 'brows':
        # Softer: cut out at half alpha, a solid brow reads as a painted bar.
        img.putalpha(img.getchannel('A').point(lambda a: int(a * 0.88)))
    elif part['role'] == 'glasses':
        # Clear lenses, the frame stays.
        img.putalpha(img.getchannel('A').point(lambda a: 255 if a > 230 else 0))
    ao = part['texture'].replace('_diffuse.png', '_ao.png')
    if ao != part['texture'] and os.path.exists(ao):
        a = np.asarray(Image.open(ao).convert('L').resize(img.size), np.float32) / 255
        rgb = np.asarray(img, np.float32).copy()
        rgb[..., :3] *= (0.35 + 0.65 * a)[..., None]
        img = Image.fromarray(rgb.astype(np.uint8))
    if part.get('tint'):
        img = tint(img, *part['tint'])
    if part.get('cotton'):
        img = cotton(img)
    if part.get('tan'):
        a = np.array(img, np.float32)
        a[..., :3] *= TAN
        img = Image.fromarray(a.astype(np.uint8))
    return img


def cotton(img):
    """White cloth as a warm, pearly cotton: a paint white glares flat on a figure in the sun."""
    a = np.array(img, np.float32)
    rgb = a[..., :3]
    lo, hi = rgb.min(-1), rgb.max(-1)
    white = np.clip((lo - 150) / 60, 0, 1) * np.clip((40 - (hi - lo)) / 20, 0, 1)
    rgb *= 1 - white[..., None] * (1 - np.array((222, 211, 190), np.float32) / 255)
    return Image.fromarray(a.astype(np.uint8))


def blank(img, box):
    """Paints the print (a logo) out of the plain light cloth in the `box` (u0, v0, u1, v1) of a texture."""
    a = np.array(img)
    h, w = a.shape[:2]
    area = a[int(box[1] * h):int(box[3] * h), int(box[0] * w):int(box[2] * w)]
    rgb = area[..., :3].astype(np.int16)
    print_ = (rgb.max(-1) - rgb.min(-1) > 8) | (rgb.sum(-1) < 3 * 190)
    print_ = ndimage.binary_dilation(print_, iterations=4)
    near = ndimage.distance_transform_edt(print_, return_distances=False, return_indices=True)
    area[...] = area[near[0], near[1]]
    return Image.fromarray(a)


def tint(img, colour, keep=None):
    """The garment's cloth in another colour, its weave and shading kept: the unsaturated or very dark texels (a
    jacket), not the shirt under it, nor whatever lies in the `keep` box (u0, v0, u1, v1: the jeans of an outfit)."""
    a = np.asarray(img, np.float32).copy()
    rgb = a[..., :3]
    cloth = ((rgb.max(-1) - rgb.min(-1) < 30) | (rgb.max(-1) < 70)) & (rgb.max(-1) > 3)
    if keep:
        h, w = cloth.shape
        cloth[int(keep[1] * h):int(keep[3] * h), int(keep[0] * w):int(keep[2] * w)] = False
    lum = rgb @ (0.299, 0.587, 0.114)
    # (the ribbed hem and cuffs stay close to the body of the garment)
    shade = np.clip(lum[cloth] / np.median(lum[cloth]), 0.35, 1.2)
    want = np.array([int(colour[i:i + 2], 16) for i in (1, 3, 5)], np.float32)
    rgb[cloth] = np.clip(want * shade[:, None], 0, 255)
    return Image.fromarray(a.astype(np.uint8))


def bleed(tile, part, tris, box, scale):
    """Spreads the used texels of an opaque tile over the rest of it, so mipmaps do not pull in the background."""
    from PIL import ImageDraw
    mask = Image.new('L', tile.size, 0)
    draw = ImageDraw.Draw(mask)
    size = np.array(part['size'])
    for t in part['idx'][tris]:
        p = (part['uv'][t] * size - box[:2]) * scale + PAD
        draw.polygon([tuple(v) for v in p], fill=255, outline=255)
    used = np.asarray(mask) > 0
    if not used.any():
        return tile
    near = ndimage.distance_transform_edt(~used, return_distances=False, return_indices=True)
    a = np.asarray(tile)
    return Image.fromarray(a[near[0], near[1]])


def paint_head(parts, hairline):
    """Puts into the skin what would be lost as thin cards: the eyebrows (returns the parts without their meshes), and
    a hair-coloured scalp so a gap between the hair's cards shows no bald patch. `hairline`: its height over the eyes
    (m); behind the ears it comes down to the nape."""
    hair = [p for p in parts if p['role'] == 'hair']
    brows = [p for p in parts if p['role'] == 'brows']
    eyes = next(p for p in parts if p['role'] == 'eyes')['pos'].mean(0)

    def texels(p):
        return np.asarray(source(p).convert('RGBA'))

    def colour(group, shade):
        px = np.concatenate([texels(p).reshape(-1, 4) for p in group])
        return (*(int(v) for v in px[px[:, 3] > 128, :3].mean(0) * shade), 255)

    for skin in (p for p in parts if p['role'] == 'skin'):
        img = source(skin).convert('RGBA')
        size = np.array(img.size)
        if hair:
            y, z = skin['pos'][:, 1] - eyes[1], skin['pos'][:, 2] - eyes[2]
            scalp = (y > hairline) | ((z < -0.09) & (y > 0.025)) | ((z < -0.13) & (y > -0.05))
            mask = Image.new('L', img.size, 0)
            draw = ImageDraw.Draw(mask)
            for t in skin['idx'][scalp[skin['idx']].any(1)]:
                draw.polygon([tuple(v) for v in skin['uv'][t] * size], fill=int(235 * scalp[t].mean()))
            mask = mask.filter(ImageFilter.GaussianBlur(img.width / 220))
            img = Image.composite(Image.new('RGBA', img.size, colour(hair, 0.85)), img, mask)
        if brows:
            tris = skin['idx']
            near = BVHTree.FromPolygons([Vector(v) for v in skin['pos']], [[int(i) for i in t] for t in tris])
            mask = Image.new('L', img.size, 0)
            draw = ImageDraw.Draw(mask)
            n = 40
            grid = np.array([(i, j, n - i - j) for i in range(n + 1) for j in range(n + 1 - i)], np.float32) / n
            for p in brows:
                alpha = texels(p)[..., 3]
                h, w = alpha.shape
                for t in p['idx']:
                    at = grid @ p['uv'][t]
                    a = alpha[np.clip((at[:, 1] * h).astype(int), 0, h - 1), np.clip((at[:, 0] * w).astype(int), 0, w - 1)]
                    for point, v in zip((grid @ p['pos'][t])[a > 60], a[a > 60]):
                        loc, _, face, _ = near.find_nearest(Vector(point), 0.03)
                        if loc is None:
                            continue
                        corners = [Vector(skin['pos'][i]) for i in tris[face]]
                        uvs = [Vector((*(skin['uv'][i] * size), 0)) for i in tris[face]]
                        x, y = barycentric_transform(loc, *corners, *uvs)[:2]
                        draw.ellipse((x - 1, y - 1, x + 1, y + 1), fill=int(v))
            mask = mask.filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.GaussianBlur(img.width / 1024))
            img = Image.composite(Image.new('RGBA', img.size, colour(brows, 0.9)), img, mask.point(lambda v: v * 4 // 5))
        skin['painted'] = img
    return [p for p in parts if p['role'] != 'brows']


def atlas(parts, neck_y):
    """One square texture for all parts (and one for their colour masks, when they have any); rewrites their uvs."""
    jobs = []
    for part in parts:
        img = source(part)
        part['size'] = img.size
        if 'image' in part:
            # A plain swatch: taken whole.
            jobs.append((part, img, dict(box=(0, 0, *img.size), tris=np.arange(len(part['idx'])), density=1.0), 0))
            continue
        for r in islands(part, np.array(img.size)):
            role = part['role']
            if role == 'skin' and part['pos'][part['idx'][r['tris']]][..., 1].mean() > neck_y:
                role = 'head'
            jobs.append((part, img, r, DENSITY[role]))
    lo, hi = 20.0, 4000.0
    for _ in range(30):
        mid = (lo + hi) / 2
        scales = [min(1.0, mid * k / r['density']) if k else 1.0 for _, _, r, k in jobs]
        sizes = [(int(math.ceil((r['box'][2] - r['box'][0]) * s)) + 2 * PAD,
                  int(math.ceil((r['box'][3] - r['box'][1]) * s)) + 2 * PAD) for (_, _, r, _), s in zip(jobs, scales)]
        if shelves(sizes):
            lo, best = mid, (scales, sizes, shelves(sizes))
        else:
            hi = mid
    scales, sizes, at = best
    out = Image.new('RGBA', (ATLAS, ATLAS), (0, 0, 0, 0))
    masks = Image.new('RGB', (ATLAS, ATLAS), (0, 0, 0))
    new_uv = {id(p): p['uv'].copy() for p in parts}
    for (part, img, r, _), s, (w, h), (x, y) in zip(jobs, scales, sizes, at):
        x0, y0, x1, y1 = r['box']
        m = PAD / s
        tile = img.transform((w, h), Image.Transform.EXTENT,
                             (x0 - m, y0 - m, x0 - m + w / s, y0 - m + h / s), Image.Resampling.BILINEAR)
        if s < 0.6:
            big = img.crop((int(x0 - m), int(y0 - m), int(x0 - m + w / s), int(y0 - m + h / s)))
            tile = big.resize((w, h), Image.Resampling.LANCZOS)
        if part['role'] not in CUTOUT:
            tile = bleed(tile, part, r['tris'], np.array((x0, y0)), s)
        out.paste(tile, (x, y))
        if 'mask' in part:
            mask = part['mask'].transform((w, h), Image.Transform.EXTENT,
                                          (x0 - m, y0 - m, x0 - m + w / s, y0 - m + h / s), Image.Resampling.BILINEAR)
            masks.paste(bleed(mask, part, r['tris'], np.array((x0, y0)), s), (x, y))
        ids = np.unique(part['idx'][r['tris']])
        px = (part['uv'][ids] * np.array(img.size) - (x0, y0)) * s + PAD + (x, y)
        new_uv[id(part)][ids] = px / ATLAS
    for p in parts:
        p['uv'] = new_uv[id(p)].astype(np.float32)
    return out, masks if any('mask' in p for p in parts) else None


def colours(parts, tex, joints):
    """What the far stand-ins wear: the median atlas colour of each region (pelvis frame heights)."""
    px = np.asarray(tex.convert('RGBA'))
    fore = [BONES.index('foreL'), BONES.index('foreR')]
    seen = {k: [] for k in ('skin', 'torso', 'legs', 'hair', 'shoes', 'hat')}
    bare = covered = 0
    for p in parts:
        mid = p['uv'][p['idx']].mean(1)
        c = px[np.clip((mid[:, 1] * ATLAS).astype(int), 0, ATLAS - 1),
               np.clip((mid[:, 0] * ATLAS).astype(int), 0, ATLAS - 1)]
        y = p['pos'][p['idx']].mean(1)[:, 1]
        arm = p['w'][p['idx']].mean(1)[:, fore].sum(1) > 0.8
        # The forearm below the elbow, hands excluded: it tells short sleeves from long ones.
        elbow, wrist = np.array(joints['elbow']), np.array(joints['wrist'])
        at = p['pos'][p['idx']].mean(1) * np.where(p['pos'][p['idx']].mean(1)[:, :1] < 0, (-1, 1, 1), (1, 1, 1))
        t = (at - elbow) @ (wrist - elbow) / np.dot(wrist - elbow, wrist - elbow)
        sleeve = arm & (t > 0.1) & (t < 0.6)
        role = p['role']
        solid = c[:, 3] > 128
        if role == 'skin':
            seen['skin'].extend(c[solid & (y > 0.6)][:, :3])
            bare += sleeve.sum()
            seen['legs_skin'] = c[solid & (y < -0.25) & (y > -0.6)][:, :3]
        elif role == 'cloth':
            covered += sleeve.sum()
            seen['torso'].extend(c[solid & ~arm & (y > 0.2) & (y < 0.45)][:, :3])
            seen['legs'].extend(c[solid & ~arm & (y < -0.15) & (y > -0.55)][:, :3])
        elif role == 'hair':
            seen['hair'].extend(c[solid][:, :3])
        elif role == 'shoes':
            # The uppers, not the soles.
            seen['shoes'].extend(c[solid & (y > y.min() + 0.035)][:, :3])
        elif role in ('headwear', 'hat'):
            seen['hat'].extend(c[solid][:, :3])

    def hex_of(values):
        r, g, b = np.median(np.array(values), 0).astype(int)
        return f'#{r:02x}{g:02x}{b:02x}'

    if len(seen['legs']) < 8:
        seen['legs'] = list(seen.get('legs_skin', [])) or seen['torso']
    out = {k: hex_of(v) for k, v in seen.items() if k != 'legs_skin' and len(v)}
    out['shortSleeves'] = bool(bare > covered)
    return out


def person(name, out_dir):
    spec = CAST[name]
    base, rig, objs, eye = build(spec)
    named = {o.name.split('.', 1)[-1]: o for o, _ in objs}
    for lower, upper in spec.get('tuck', ()):
        tuck(named[lower], named[upper], upper in spec.get('lift', ()))
    # A shoe's sock or collar stays inside the trouser leg.
    for shoe in (o for o, role in objs if role == 'shoes'):
        for cloth_ in (o for o, role in objs if role == 'cloth'):
            tuck(shoe, cloth_)
    rig.data.pose_position = 'REST'
    bpy.context.view_layer.update()
    parts = []
    for o, role in objs:
        p = extract(o, role)
        p['texture'] = eye if role == 'eyes' else texture_of(o)
        p['name'] = o.name.split('.', 1)[-1]
        colour = spec.get('tint', {}).get(p['name'])
        p['tint'] = colour and (colour, KEEP.get(p['name']))
        p['blank'] = spec.get('blank', {}).get(p['name'])
        p['cotton'] = role in ('cloth', 'shoes') and not spec.get('paint')
        p['tan'] = role == 'skin' and spec.get('tan', False)
        parts.append(p)
    bone = rig.data.bones
    origin = Vector((0, bone['thigh_l'].head_local.y, bone['thigh_l'].head_local.z))

    def joint(n, at='head'):
        return list(game((rig.matrix_world @ getattr(bone[n], f'{at}_local')) - origin))

    cloth = [p for p in parts if p['role'] == 'cloth']
    parts = [cull_hidden(p, cloth) if p['role'] == 'skin' else p for p in parts]
    under = {i for i, (o, _) in enumerate(objs) for lower, _ in spec.get('tuck', ()) if o is named[lower]}
    over = {i: [p for p, (o, _) in zip(parts, objs) for lower, upper in spec.get('tuck', ())
                if o is named[upper] and objs[i][0] is named[lower]] for i in under}
    parts = [cull_hidden(p, over[i]) if i in under else p for i, p in enumerate(parts)]
    for p in parts:
        if p['name'] in ('shoes02', 'shoes06'):
            slim_socks(p)
    shift = np.array(game(origin), np.float32)
    low = min(float(p['pos'][:, 1].min()) for p in parts)
    for p in parts:
        p['pos'] = p['pos'] - shift
    parts = paint_head(parts, 0.062 if spec['macro']['age'] < 0.3 else 0.068)
    if spec.get('headwear'):
        parts = headwear(*spec['headwear'], parts)
    if any(p['role'] == 'hat' for p in parts):
        brim = float(next(p for p in parts if p['role'] == 'eyes')['pos'][:, 1].mean()) + 0.055
        parts = [trim_hair(p, lambda v: np.full(len(v), brim), any_of=True) for p in parts]
    joints = dict(
        hip=float(shift[1]) - low,
        clav=joint('clavicle_l'), shoulder=joint('upperarm_l'), elbow=joint('lowerarm_l'), wrist=joint('hand_l'),
        hipJ=joint('thigh_l'), kneeJ=joint('calf_l'), ankleJ=joint('foot_l'), neck=joint('neck_01'),
        head=[(a + b) / 2 for a, b in zip(joint('head'), joint('head', 'tail'))],
    )
    if spec.get('paint'):
        parts = uniform.dress(spec, parts, joints, source)
    tex, masks = atlas(parts, joints['neck'][1] + 0.02)
    if masks:
        masks.save(f'{out_dir}/{name}.mask.webp', lossless=True, method=6)
    tex.save(f'{out_dir}/{name}.webp', quality=90, method=6)
    meta = dict(name=name, female=spec['macro']['gender'] < 0.5, joints=joints, colors=colours(parts, tex, joints),
                headwear=spec['headwear'][0] if spec.get('headwear') else None, parts=[])
    with open(f'{out_dir}/{name}.bin', 'wb') as f:
        for p in parts:
            meta['parts'].append(dict(role=p['role'], verts=len(p['pos']), tris=len(p['idx'])))
            for k in ('pos', 'nor', 'uv', 'w'):
                f.write(np.ascontiguousarray(p[k], np.float32).tobytes())
            f.write(np.ascontiguousarray(p['idx'], np.uint32).tobytes())
    with open(f'{out_dir}/{name}.json', 'w') as f:
        json.dump(meta, f)
    print('CAST', name, sum(len(p['idx']) for p in parts), 'tris', os.path.getsize(f'{out_dir}/{name}.webp') // 1024,
          'KB atlas')


if __name__ == '__main__':
    out_dir, names = sys.argv[1], sys.argv[2:]
    os.makedirs(out_dir, exist_ok=True)
    for n in names or CAST:
        person(n, out_dir)
