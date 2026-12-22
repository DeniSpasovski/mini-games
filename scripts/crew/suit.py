"""
Bakes the crew's race suit from a MakeHuman garment (CC0): a long-sleeved shirt and trousers, moved from the MakeHuman
skeleton onto the game's male body (people-body.ts), so crew.ts seats, poses and paints it like its own cloth.

    python3 scripts/crew/suit.py <dir>
    node scripts/crew/pack-suit.mjs <dir>

Needs Blender as a module (pip install bpy numpy pillow) with the MPFB add-on enabled and the makehuman_system_assets
pack unpacked into its user data (point BLENDER_USER_RESOURCES at that profile). Neither is in the repository.
Writes <dir>/suit.json + suit.bin (float32 position 3, normal 3, uv 2, weights 13 per vertex, then u32 indices; pelvis
frame), suit-normal.webp (the garment's folds) and suit-shade.webp (its ambient occlusion and seams, white = plain; the crew's name patches in an unused corner).
"""
import json
import os
import sys

import bpy  # first: it puts Blender's own modules (addon_utils, mathutils) on the path
import addon_utils
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

# The game's male rig (assets/builders/people-body.ts): left side, y up from the soles, +z forward.
OURS = dict(hip=0.895, hipJ=(0.092, 0.895, 0), kneeJ=(0.121, 0.485, 0.008), ankleJ=(0.142, 0.095, -0.02),
            neck=(0, 1.545, -0.02), shoulder=(0.235, 1.4, -0.1), elbow=(0.352, 1.2, -0.082),
            wrist=(0.484, 1.045, 0.095))
SHADE = 512
# Name patches, drawn into unused room of the shading map: (name and blood group, left, top, width, height), in
# fractions of the map. The driver's, the co-driver's; both invented.
NAMES = [('K. ARDEN  A+', 0.752, 0.022, 0.234, 0.043), ('M. SOLVEN  0+', 0.752, 0.072, 0.234, 0.043)]
# The yoke and collar's own piece of the maps, where the garment has shoes we leave out: left, top, width, height.
COLLAR = (0.02, 0.02, 0.28, 0.27)
# How far up it the yoke reaches; the collar is above.
YOKE = 0.7
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
BONES = ['pelvis', 'spine', 'head', 'upL', 'upR', 'foreL', 'foreR', 'thighL', 'thighR', 'shinL', 'shinR', 'footL',
         'footR']


def shares(name):
    """MakeHuman game_engine bone -> the game's bones."""
    side = 'L' if name.endswith('_l') else 'R'
    stem = name.rsplit('_', 1)[0] if name.endswith(('_l', '_r')) else name
    if stem in ('Root', 'pelvis'):
        return {'pelvis': 1}
    if name == 'spine_01':
        return {'pelvis': 0.5, 'spine': 0.5}
    if name.startswith('spine') or stem == 'breast':
        return {'spine': 1}
    if name == 'neck_01':
        return {'head': 0.4, 'spine': 0.6}
    if name == 'head':
        return {'head': 1}
    # The game has no collarbones: what they carry goes with the chest and a little with the arm.
    if stem == 'clavicle':
        return {'spine': 0.7, f'up{side}': 0.3}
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


def game(v):
    """Blender (Z up, facing -Y) to the game's frame (Y up, facing +Z)."""
    return np.array((v[0], v[2], -v[1]))


def one(folder, ext):
    return os.path.join(folder, next(x for x in sorted(os.listdir(folder)) if x.endswith(ext)))


def build(garment):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    addon_utils.enable('bl_ext.user_default.mpfb', default_set=True)
    from bl_ext.user_default.mpfb.services import HumanService, LocationService
    data = LocationService.get_user_data()
    macro = dict(gender=1.0, age=0.5, muscle=0.55, weight=0.5, height=0.55, cupsize=0.5, firmness=0.6,
                 proportions=0.6, race=dict(caucasian=1.0, asian=0.0, african=0.0))
    base = HumanService.create_human(macro_detail_dict=macro)
    rig = HumanService.add_builtin_rig(base, 'game_engine')
    o = HumanService.add_mhclo_asset(one(f'{data}/clothes/{garment}', '.mhclo'), base, asset_type='Clothes',
                                     subdiv_levels=0, material_type='GAMEENGINE')
    rig.data.pose_position = 'REST'
    bpy.context.view_layer.update()
    return rig, o, f'{data}/clothes/{garment}'


def extract(obj):
    for md in list(obj.modifiers):
        if md.type == 'SUBSURF':
            obj.modifiers.remove(md)
    e = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    me = e.to_mesh()
    me.calc_loop_triangles()
    uvs = me.uv_layers.active.data
    nors = me.corner_normals
    names = [g.name for g in obj.vertex_groups]
    mw = e.matrix_world
    nm = mw.to_3x3().inverted().transposed()
    key, pos, nor, uv, w, vert, idx = {}, [], [], [], [], [], []
    for t in me.loop_triangles:
        for li, vi in zip(t.loops, t.vertices):
            n = (nm @ nors[li].vector).normalized()
            u = uvs[li].uv
            k = (vi, round(u[0], 5), round(u[1], 5))
            i = key.get(k)
            if i is None:
                i = key[k] = len(pos)
                pos.append(game(mw @ me.vertices[vi].co))
                nor.append(game(n))
                uv.append((u[0], u[1]))
                weights = np.zeros(len(BONES))
                for g in me.vertices[vi].groups:
                    for b, s in shares(names[g.group]).items():
                        weights[BONES.index(b)] += g.weight * s
                w.append(weights / (weights.sum() or 1))
                vert.append(vi)
            idx.append(i)
    e.to_mesh_clear()
    return dict(pos=np.array(pos), nor=np.array(nor), uv=np.array(uv), w=np.array(w), vert=np.array(vert),
                idx=np.array(idx).reshape(-1, 3))


def without_collar(mesh):
    """Drops the shirt's fold-down collar, the small island of the uv map round the neck: a race suit has none, and
    its leaves stood out through the helmet and the belts."""
    first = {}
    weld = [first.setdefault((tuple(np.round(p, 4)), tuple(np.round(u, 4))), i)
            for i, (p, u) in enumerate(zip(mesh['pos'], mesh['uv']))]
    up = list(range(len(weld)))

    def find(x):
        while up[x] != x:
            up[x] = up[up[x]]
            x = up[x]
        return x

    for tri in mesh['idx']:
        roots = [find(weld[v]) for v in tri]
        for r in roots[1:]:
            up[find(r)] = find(roots[0])
    island = np.array([find(weld[t[0]]) for t in mesh['idx']])
    pos = mesh['pos'][mesh['idx']]
    top = pos[:, :, 1].max()
    collar = [i for i in np.unique(island)
              if pos[island == i][:, :, 1].min() > top - 0.2 and np.abs(pos[island == i][:, :, 0]).max() < 0.2]
    assert len(collar) == 1, f'collar islands: {len(collar)}'
    idx = mesh['idx'][island != collar[0]]
    used, inverse = np.unique(idx, return_inverse=True)
    out = {k: v[used] for k, v in mesh.items() if k != 'idx'}
    return dict(out, idx=inverse.reshape(-1, 3))


def clipped(mesh, f):
    """The part of the mesh where f (per vertex) is >= 0, its triangles cut along f = 0."""
    keys = ('pos', 'nor', 'uv', 'w')
    data, f, cuts, out = {k: [*mesh[k]] for k in keys}, list(f), {}, []

    def cut(a, b):
        a, b = min(a, b), max(a, b)
        if (a, b) not in cuts:
            t = f[a] / (f[a] - f[b])
            cuts[a, b] = len(f)
            for k in keys:
                data[k].append(data[k][a] * (1 - t) + data[k][b] * t)
            f.append(0)
        return cuts[a, b]

    for tri in mesh['idx']:
        poly = []
        for a, b in zip(tri, np.roll(tri, -1)):
            if f[a] >= 0:
                poly.append(a)
            if (f[a] >= 0) != (f[b] >= 0):
                poly.append(cut(a, b))
        out += [(poly[0], poly[i], poly[i + 1]) for i in range(1, len(poly) - 1)]
    used, inverse = np.unique(np.array(out), return_inverse=True)
    return dict({k: np.array(data[k])[used] for k in keys}, idx=inverse.reshape(-1, 3))


def neck_edge(mesh):
    """The open edge round the neck: vertices in order, from the middle of the back round to it again."""
    first = {}
    weld = np.array([first.setdefault(tuple(np.round(p, 5)), i) for i, p in enumerate(mesh['pos'])])
    edges = {(t[i], t[(i + 1) % 3]) for t in weld[mesh['idx']] for i in range(3)}
    after = {a: b for a, b in edges if a != b and (b, a) not in edges}
    loops = []
    while after:
        v, loop = next(iter(after)), []
        while v in after:
            loop.append(v)
            v = after.pop(v)
        loops.append(loop)
    loop = np.array(max((x for x in loops if len(x) > 8), key=lambda x: mesh['pos'][x][:, 1].mean()))
    p = mesh['pos'][loop]
    loop = np.roll(loop, -np.argmin(np.abs(p[:, 0]) + (p[:, 2] > -0.05)))
    if mesh['pos'][loop[len(loop) // 4], 0] > 0:
        loop = np.r_[loop[0], loop[:0:-1]]
    return np.r_[loop, loop[0]]


def with_collar(mesh):
    """Closes the shirt's open neck like a race suit's: cut clean round the opening, a yoke from there up to the neck,
    flush with the cloth where it starts, and a stand-up collar on it with a turned edge. Both take their shading from
    the COLLAR corner of the maps: across it once round the neck (the front in its middle), up it the yoke to YOKE,
    then the collar."""
    x, y, z = mesh['pos'].T
    # Outside a tube down through the opening from the front and above, or below a plane at the back of the neck.
    tube = np.hypot(x / 0.168, (0.8 * y - 0.6 * z - 0.473) / 0.108) - 1
    mesh = clipped(mesh, np.maximum(tube, (0.468 - y - 1.8 * z) * 4))
    edge = neck_edge(mesh)
    p, n = mesh['pos'][edge], mesh['nor'][edge]
    for _ in range(8):
        n[:-1] = np.roll(n[:-1], 1, 0) + 2 * n[:-1] + np.roll(n[:-1], -1, 0)
        n[-1] = n[0]
        n /= np.linalg.norm(n, axis=1, keepdims=True)
    front = np.argmin(np.abs(p[:, 0]) + (p[:, 2] < -0.05))
    far = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    u = np.interp(far, [0, far[front], far[-1]], [0, 0.5, 1])
    a = 2 * np.pi * (u - 0.5)

    def ring(up, out):
        """Round the neck at a height of the collar (0 its foot, 1 its top), `out` from its cloth (m)."""
        f = (1 + np.cos(a)) / 2
        foot, top = (np.polyval(np.polyfit([0, 0.5, 1], h, 2), f) for h in ((0.650, 0.640, 0.583), (0.670, 0.664, 0.624)))
        h = foot + (top - foot) * up
        return np.c_[np.sin(a) * (0.080 - 0.006 * up + out), h,
                     -0.030 + 0.1 * (h - 0.6) + np.cos(a) * (0.064 - 0.004 * up + out)]

    q = ring(0, 0)
    rise = ring(1, 0) - q
    d = q - p
    size = np.linalg.norm(d, axis=1, keepdims=True)
    leave = d - n * (d * n).sum(1, keepdims=True)
    leave *= 0.9 * size / np.linalg.norm(leave, axis=1, keepdims=True)
    arrive = d * 0.5 + rise / np.linalg.norm(rise, axis=1, keepdims=True) * size * 0.55
    yoke = [((2 * t**3 - 3 * t * t + 1) * p + (t**3 - 2 * t * t + t) * leave + (3 * t * t - 2 * t**3) * q
             + (t**3 - t * t) * arrive, t * YOKE) for t in np.linspace(0, 1, 10)]
    collar = [(ring(up, out), v) for up, out, v in (
        (0, 0, YOKE), (0.06, 0.003, YOKE + 0.02), (0.5, 0.004, 0.82), (0.93, 0.0035, 0.92), (1, 0.001, 0.94),
        (1, -0.003, 0.95), (0.9, -0.005, 0.96), (0.2, -0.005, 1))]
    neck = np.zeros(len(BONES))
    neck[BONES.index('spine')], neck[BONES.index('head')] = 0.92, 0.08
    k = len(edge)
    for rows in (yoke, collar):
        pos = np.concatenate([r for r, _ in rows])
        i = np.add.outer(np.arange(len(rows) - 1) * k, np.arange(k - 1)).ravel()
        idx = np.concatenate([np.c_[i, i + 1, i + k + 1], np.c_[i, i + k + 1, i + k]])
        face = np.cross(pos[idx[:, 1]] - pos[idx[:, 0]], pos[idx[:, 2]] - pos[idx[:, 0]])
        nor = np.zeros_like(pos)
        for c in range(3):
            np.add.at(nor, idx[:, c], face)
        nor = nor.reshape(len(rows), k, 3)
        nor[:, 0] = nor[:, -1] = nor[:, 0] + nor[:, -1]
        nor = nor.reshape(-1, 3) / (np.linalg.norm(nor.reshape(-1, 3), axis=1, keepdims=True) + 1e-12)
        if (nor[k:2 * k] * (rows[1][0] - rows[1][0].mean(0))).sum() < 0:
            idx, nor = idx[:, ::-1], -nor
        if rows is yoke:
            nor[:k] = n
        part = dict(pos=pos, nor=nor)
        left, top, w, h = COLLAR
        part['uv'] = np.concatenate([np.c_[left + w * u, np.full(k, 1 - top - h * (1 - v))] for _, v in rows])
        part['w'] = np.concatenate([mesh['w'][edge] * (1 - min(1, v / YOKE)) + neck * min(1, v / YOKE) for _, v in rows])
        mesh = dict({m: np.concatenate([mesh[m], part[m]]) for m in part},
                    idx=np.concatenate([mesh['idx'], idx + len(mesh['pos'])]))
    return mesh


def seated(mesh):
    """The front of the crotch goes along with the thighs: left on the pelvis it hung under a sitting figure as a flap."""
    x, y, z = mesh['pos'].T
    ease = lambda t: np.clip(t, 0, 1) ** 2 * (3 - 2 * np.clip(t, 0, 1))
    part = ease((-0.045 - y) / 0.075) * ease((0.09 - np.abs(x)) / 0.04) * ease((z + 0.02) / 0.03)
    w = mesh['w'].copy()
    trunk = BONES.index('pelvis')
    left = np.clip(0.5 + x / 0.04, 0, 1)
    moved = w[:, trunk] * part
    w[:, trunk] -= moved
    w[:, BONES.index('thighL')] += moved * left
    w[:, BONES.index('thighR')] += moved * (1 - left)
    return dict(mesh, w=w)


def turn_to(a, b):
    """The smallest rotation taking direction a to direction b."""
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b)
    v, c = np.cross(a, b), a @ b
    k = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + k + k @ k / (1 + c)


def retarget(mesh, joints):
    """Each bone carries its share of a vertex from the MakeHuman joints onto the game's: turned onto our limb's
    direction and stretched along it; the trunk is widened from the hips up to the shoulders."""
    ours = {k: np.array(v, float) - (0, OURS['hip'], 0) for k, v in OURS.items() if k != 'hip'}
    theirs = joints
    pos, w = mesh['pos'], mesh['w']
    out = np.zeros_like(pos)
    nor = np.zeros_like(pos)

    def trunk(p):
        y0, y1 = theirs['hipJ'][1], theirs['shoulder'][1]
        t = np.clip((p[:, 1] - y0) / (y1 - y0), 0, 1)
        kx = (ours['hipJ'][0] / theirs['hipJ'][0]) * (1 - t) + (ours['shoulder'][0] / theirs['shoulder'][0]) * t
        q = p.copy()
        q[:, 0] *= kx
        ys = [theirs['hipJ'][1], theirs['shoulder'][1], theirs['neck'][1]]
        yo = [ours['hipJ'][1], ours['shoulder'][1], ours['neck'][1]]
        q[:, 1] = np.where(p[:, 1] < ys[0], p[:, 1] - ys[0] + yo[0], np.interp(p[:, 1], ys, yo))
        q[:, 1] = np.where(p[:, 1] > ys[2], p[:, 1] - ys[2] + yo[2], q[:, 1])
        q[:, 2] += np.interp(p[:, 1], ys, [0, ours['shoulder'][2] - theirs['shoulder'][2],
                                           ours['neck'][2] - theirs['neck'][2]])
        return q, np.tile(np.eye(3), (len(p), 1, 1))

    def limb(p, a, b, side):
        flip = np.array((side, 1, 1))
        am, bm = theirs[a] * flip, theirs[b] * flip
        ao, bo = ours[a] * flip, ours[b] * flip
        r = turn_to(bm - am, bo - ao)
        d = (bm - am) / np.linalg.norm(bm - am)
        k = np.linalg.norm(bo - ao) / np.linalg.norm(bm - am)
        rel = p - am
        rel = rel + np.outer(rel @ d, d) * (k - 1)
        return rel @ r.T + ao, np.tile(r, (len(p), 1, 1))

    moves = dict(pelvis=trunk, spine=trunk, head=trunk)
    for s, side in (('L', 1), ('R', -1)):
        moves[f'up{s}'] = lambda p, side=side: limb(p, 'shoulder', 'elbow', side)
        moves[f'fore{s}'] = lambda p, side=side: limb(p, 'elbow', 'wrist', side)
        moves[f'thigh{s}'] = lambda p, side=side: limb(p, 'hipJ', 'kneeJ', side)
        moves[f'shin{s}'] = lambda p, side=side: limb(p, 'kneeJ', 'ankleJ', side)
        moves[f'foot{s}'] = lambda p, side=side: (p - theirs['ankleJ'] * (side, 1, 1) + ours['ankleJ'] * (side, 1, 1),
                                                   np.tile(np.eye(3), (len(p), 1, 1)))
    for b, name in enumerate(BONES):
        use = w[:, b] > 0
        if not use.any():
            continue
        q, r = moves[name](pos[use])
        out[use] += q * w[use, b:b + 1]
        nor[use] += np.einsum('nij,nj->ni', r, mesh['nor'][use]) * w[use, b:b + 1]
    nor /= np.linalg.norm(nor, axis=1, keepdims=True) + 1e-9
    return dict(mesh, pos=out, nor=nor)


def maps(folder, garment, out_dir):
    """The folds as a normal map, and a grey multiplier: ambient occlusion with the seams of the colour map."""
    normal = Image.open(f'{folder}/{garment}_normal.png').convert('RGB').resize((1024, 1024), Image.Resampling.LANCZOS)
    # The garment maps carry their maker's address in one corner, where no cloth is unwrapped: blank it with the shoes.
    left, top, w, h = COLLAR
    normal.paste((128, 128, 255), (0, 0, round((left + w + 0.02) * 1024), round((top + h + 0.02) * 1024)))
    normal.save(f'{out_dir}/suit-normal.webp', quality=92, method=6)
    size = (SHADE, SHADE)
    ao = np.asarray(Image.open(f'{folder}/{garment}_ao.png').convert('L').resize(size, Image.Resampling.LANCZOS),
                    np.float32) / 255
    colour = Image.open(f'{folder}/{garment}_diffuse.png').convert('L').resize(size, Image.Resampling.LANCZOS)
    local = np.asarray(colour.filter(ImageFilter.GaussianBlur(SHADE / 90)), np.float32)
    # Stitching, buttons and pocket edges: what stands out from the cloth round it, not the cloth's own colour.
    seams = np.clip(1 + (np.asarray(colour, np.float32) - local) / (local + 24) * 0.45, 0.8, 1.12)
    shade = np.clip((0.45 + 0.55 * ao) * seams, 0, 1)
    out = Image.fromarray((shade * 255).astype(np.uint8))
    left, top, w, h = (round(x * SHADE) for x in COLLAR)
    out.paste(255, (0, 0, left + w + 10, top + h + 10))
    out.paste(collar_shade(w, h), (left, top))
    for name, *rect in NAMES:
        out.paste(label(name, round(rect[2] * SHADE), round(rect[3] * SHADE)),
                  (round(rect[0] * SHADE), round(rect[1] * SHADE)))
    out.save(f'{out_dir}/suit-shade.webp', quality=92, method=6)


def collar_shade(w, h):
    """The yoke and the collar: the seam between them with its shade, stitching, the front fastening, the dark inside."""
    k = 6
    im = Image.new('L', (w * k, h * k), 255)
    draw = ImageDraw.Draw(im)

    def across(v, tone, thick):
        draw.line((0, (1 - v) * h * k, w * k, (1 - v) * h * k), fill=tone, width=round(thick * k))

    for i in range(20):
        across(YOKE - i * 0.006, 185 + round(3.5 * i), 1)
    across(YOKE, 120, 1)
    across(YOKE + 0.05, 215, 0.6)
    across(0.89, 215, 0.6)
    draw.line((w * k / 2, h * k * 0.08, w * k / 2, h * k), fill=150, width=k)
    draw.line((w * k * 0.522, h * k * 0.08, w * k * 0.522, h * k * 0.98), fill=215, width=k // 2)
    draw.rectangle((0, 0, w * k, 0.045 * h * k), fill=95)
    return im.resize((w, h), Image.Resampling.LANCZOS)


def label(text, w, h):
    """A stitched name patch: dark letters and a border on white, drawn large and reduced."""
    k = 6
    im = Image.new('L', (w * k, h * k), 255)
    draw = ImageDraw.Draw(im)
    draw.rectangle((k, k, w * k - k - 1, h * k - k - 1), outline=90, width=k)
    size = h * k
    while draw.textlength(text, ImageFont.truetype(FONT, size)) > w * k * 0.9 or size > h * k * 0.72:
        size -= 1
    draw.text((w * k / 2, h * k / 2), text, fill=25, font=ImageFont.truetype(FONT, size), anchor='mm')
    return im.resize((w, h), Image.Resampling.LANCZOS)


def main():
    out_dir = sys.argv[1]
    garment = sys.argv[2] if len(sys.argv) > 2 else 'male_casualsuit01'
    os.makedirs(out_dir, exist_ok=True)
    rig, obj, folder = build(garment)
    mesh = extract(obj)
    bone = rig.data.bones
    mw = rig.matrix_world
    origin = game(mw @ bone['thigh_l'].head_local)
    origin[0] = 0

    def joint(n):
        return game(mw @ bone[n].head_local) - origin

    joints = dict(shoulder=joint('upperarm_l'), elbow=joint('lowerarm_l'), wrist=joint('hand_l'), hipJ=joint('thigh_l'),
                  kneeJ=joint('calf_l'), ankleJ=joint('foot_l'), neck=joint('neck_01'))
    mesh['pos'] = mesh['pos'] - origin
    print('MH joints', {k: [round(float(x), 3) for x in v] for k, v in joints.items()})
    mesh = seated(with_collar(without_collar(retarget(mesh, joints))))
    maps(folder, garment, out_dir)
    with open(f'{out_dir}/suit.bin', 'wb') as f:
        for k in ('pos', 'nor', 'uv', 'w'):
            f.write(np.ascontiguousarray(mesh[k], np.float32).tobytes())
        f.write(np.ascontiguousarray(mesh['idx'], np.uint32).tobytes())
    with open(f'{out_dir}/suit.json', 'w') as f:
        json.dump(dict(garment=garment, verts=len(mesh['pos']), tris=len(mesh['idx']),
                       labels=[[x, y, w, h] for _, x, y, w, h in NAMES]), f)
    print('SUIT', garment, len(mesh['idx']), 'tris', len(mesh['pos']), 'verts')


if __name__ == '__main__':
    main()
