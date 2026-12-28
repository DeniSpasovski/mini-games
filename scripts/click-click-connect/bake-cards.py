"""
Renders the Click Click Connect card animals (animals.py) with Blender's path tracer into src/games/click-click-connect/assets/animals/.
Every animal is our own model, made here from code; nothing is downloaded.

    python3 scripts/click-click-connect/bake-cards.py [id ...]      [--size 256] [--samples 64] [--out <dir>]

No ids = all. Needs Blender as a module: pip install bpy numpy scipy scikit-image pillow. About 30 s an animal on 4 cores.
"""
import argparse
import math
import os
import sys
import tempfile
import time

import bpy  # first: it puts Blender's own modules on the path
import numpy as np
from mathutils import Matrix, Vector
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from animals import ANIMALS  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument('ids', nargs='*')
ap.add_argument('--size', type=int, default=256)
ap.add_argument('--samples', type=int, default=64)
ap.add_argument('--out', default=os.path.join(HERE, '../../src/games/click-click-connect/assets/animals'))
args = ap.parse_args()


def node_material(name, build):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    out = t.nodes.new('ShaderNodeOutputMaterial')
    t.links.new(build(t).outputs[0], out.inputs[0])
    return m


def painted(rough, coat=0.0, sheen=0.0, subsurface=0.0, dark=1.0):
    def build(t):
        a = t.nodes.new('ShaderNodeAttribute')
        a.attribute_name = 'col'
        b = t.nodes.new('ShaderNodeBsdfPrincipled')
        col = a.outputs['Color']
        if dark != 1:
            g = t.nodes.new('ShaderNodeVectorMath')
            g.operation = 'SCALE'
            g.inputs['Scale'].default_value = dark
            t.links.new(col, g.inputs[0])
            col = g.outputs[0]
        t.links.new(col, b.inputs['Base Color'])
        b.inputs['Roughness'].default_value = rough
        b.inputs['Coat Weight'].default_value = coat
        b.inputs['Coat Roughness'].default_value = 0.08
        b.inputs['Sheen Weight'].default_value = sheen
        b.inputs['Specular IOR Level'].default_value = 0.35
        if subsurface:
            b.inputs['Subsurface Weight'].default_value = subsurface
            b.inputs['Subsurface Scale'].default_value = 0.06
        return b

    return build


def glow(t):
    e = t.nodes.new('ShaderNodeEmission')
    e.inputs['Strength'].default_value = 1.6
    return e


def glass(t):
    """Insect wings: pale, mostly see-through."""
    mix = t.nodes.new('ShaderNodeMixShader')
    mix.inputs[0].default_value = 0.62
    a = t.nodes.new('ShaderNodeBsdfTransparent')
    b = painted(0.15, coat=0.6)(t)
    t.links.new(a.outputs[0], mix.inputs[1])
    t.links.new(b.outputs[0], mix.inputs[2])
    return mix


def setup():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.samples = args.samples
    s.cycles.use_denoising = True
    s.cycles.max_bounces = 6
    s.cycles.transparent_max_bounces = 16
    s.cycles.seed = 1
    s.render.film_transparent = True
    s.render.resolution_x = s.render.resolution_y = args.size * 2
    s.render.image_settings.file_format = 'PNG'
    s.render.image_settings.color_mode = 'RGBA'
    s.view_settings.view_transform = 'Standard'
    w = bpy.data.worlds.new('w')
    s.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes.get('Background') or w.node_tree.nodes.new('ShaderNodeBackground')
    bg.inputs[0].default_value = (0.86, 0.93, 1, 1)
    bg.inputs[1].default_value = 0.72
    return s


def area(name, at, size, power, color, target=(0, 0, 0.9)):
    l = bpy.data.lights.new(name, 'AREA')
    l.size, l.energy, l.color = size, power, color
    o = bpy.data.objects.new(name, l)
    o.location = at
    o.rotation_euler = (Vector(target) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.collection.objects.link(o)


def add_mesh(name, v, n, f, col, mat):
    me = bpy.data.meshes.new(name)
    me.from_pydata(v.tolist(), [], f.tolist())
    a = me.attributes.new('col', 'FLOAT_COLOR', 'POINT')
    a.data.foreach_set('color', np.c_[col, np.ones(len(col))].astype(np.float32).ravel())
    me.polygons.foreach_set('use_smooth', np.ones(len(f), bool))
    me.normals_split_custom_set_from_vertices(n.tolist())
    me.materials.append(mat)
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)


def add_fur(part, v, n, f, mat, rng):
    """Hair curves: rooted evenly over the skin, combed back and down, in small uneven tufts."""
    a, b, c = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]
    ar = np.linalg.norm(np.cross(b - a, c - a), axis=1) / 2
    count = int(ar.sum() * 16000 * part.density)
    t = rng.choice(len(f), count, p=ar / ar.sum())
    u = rng.random((count, 2))
    u[u.sum(1) > 1] = 1 - u[u.sum(1) > 1]
    w = np.c_[1 - u.sum(1), u]
    p = (v[f[t]] * w[:, :, None]).sum(1)
    nn = (n[f[t]] * w[:, :, None]).sum(1)
    nn /= np.linalg.norm(nn, axis=1, keepdims=True)
    length = part.hair_at(p) * rng.uniform(0.65, 1.15, count)
    keep = length > 0.006
    p, nn, length = p[keep], nn[keep], length[keep]
    count = len(p)
    col = part.colors(p, nn)
    # hairs shade each other, so they start lighter than the painted colour
    col = col * np.minimum(1.32, 0.97 / col.max(1, keepdims=True).clip(1e-3)) * rng.normal(1.0, 0.12, (count, 1)).clip(0.6, 1.4)
    comb = np.array([-0.75, 0, -0.65]) - nn * (nn @ np.array([-0.75, 0, -0.65]))[:, None]
    # hairs near each other lean the same way: a smooth random field
    k = rng.normal(0, 7, (3, 6, 3))
    ph = rng.uniform(0, 6.28, (3, 6))
    wave = np.stack([np.sin(p @ k[i].T + ph[i]).sum(1) for i in range(3)], 1) / 2.4
    lean = comb * part.lie + wave * part.spread + rng.normal(0, 0.16, (count, 3))
    segs = 5
    s = np.linspace(0, 1, segs)[None, :, None]
    along = nn[:, None] * (s * 0.75) + lean[:, None] * (s * (0.35 + 0.65 * s))
    pts = p[:, None] - nn[:, None] * 0.01 + along * length[:, None, None]
    if part.curl:
        side = np.cross(nn, lean + 1e-6)
        side /= np.linalg.norm(side, axis=1, keepdims=True)
        up = np.cross(side, nn)
        ang = s * 8 + rng.uniform(0, 6.28, (count, 1, 1))
        pts += (np.cos(ang) * side[:, None] + np.sin(ang) * up[:, None]) * part.curl * length[:, None, None] * s
    cu = bpy.data.hair_curves.new('fur')
    cu.add_curves([segs] * count)
    cu.position_data.foreach_set('vector', pts.astype(np.float32).ravel())
    r = (0.0085 * part.thick * np.array([1, 1, 0.9, 0.65, 0.15]))[None].repeat(count, 0)
    cu.attributes.new('radius', 'FLOAT', 'POINT').data.foreach_set('value', r.astype(np.float32).ravel())
    cu.attributes.new('col', 'FLOAT_COLOR', 'CURVE').data.foreach_set('color', np.c_[col, np.ones(count)].astype(np.float32).ravel())
    cu.materials.append(mat)
    bpy.context.collection.objects.link(bpy.data.objects.new('fur', cu))
    return pts.reshape(-1, 3)


def ground_shadow(pts, mid, right, up, half):
    """A soft shadow where the animal stands (kept off the picture's edges)."""
    n = args.size
    foot = pts[pts[:, 2] < pts[:, 2].min() + 0.16] - mid
    px = lambda v: np.percentile(v / half * n / 2 + n / 2, (2, 98))  # noqa: E731
    (x0, x1), (y0, y1) = px(foot @ right), px(-(foot @ up))
    y, x = np.mgrid[0:n, 0:n]
    rx, ry = (x1 - x0) * 0.62 + n * 0.03, (y1 - y0) * 0.6 + n * 0.02
    d = np.hypot((x - (x0 + x1) / 2) / rx, (y - (y0 + y1) / 2 - n * 0.01) / ry)
    edge = np.minimum.reduce([x, n - 1 - x, y, n - 1 - y]) / (n * 0.05)
    a = np.clip(1.15 - d, 0, 1) ** 1.3 * 0.42 * np.clip(edge, 0, 1)
    out = np.zeros((n, n, 4), np.uint8)
    out[..., :3] = (46, 34, 52)
    out[..., 3] = a * 255
    return Image.fromarray(out)


def render(name, animal):
    scene = setup()
    mats = {
        'under': node_material('under', painted(0.9, dark=0.75)),
        'fur': node_material('fur', painted(0.62, sheen=0.25)),
        'skin': node_material('skin', painted(0.5, subsurface=0.12)),
        'gloss': node_material('gloss', painted(0.25, coat=1.0)),
        'glow': node_material('glow', glow),
        'wing': node_material('wing', glass),
    }
    rng = np.random.default_rng(7)
    seen = []
    for i, part in enumerate(animal.parts):
        v, n, f, col = part.mesh()
        add_mesh(f'part{i}', v, n, f, col, mats['under' if part.surface == 'fur' else part.surface])
        seen.append(v)
        if part.surface == 'fur':
            seen.append(add_fur(part, v, n, f, mats['fur'], rng))
    pts = np.concatenate(seen)

    yaw, pitch = math.radians(-animal.yaw), math.radians(animal.pitch)
    d = np.array([math.cos(yaw) * math.cos(pitch), math.sin(yaw) * math.cos(pitch), math.sin(pitch)])
    right = np.array([-math.sin(yaw), math.cos(yaw), 0])
    up = np.cross(d, right)
    mid = (pts.min(0) + pts.max(0)) / 2
    # frame what the camera sees (a long lens, so close to flat)
    x, y = pts @ right, pts @ up
    cx, cy = (x.min() + x.max()) / 2, (y.min() + y.max()) / 2
    half = max(np.ptp(x), np.ptp(y)) / 2 * 1.05
    mid = mid + right * (cx - mid @ right) + up * (cy - mid @ up)
    dist = 14
    cam = bpy.data.cameras.new('cam')
    cam.type = 'PERSP'
    cam.angle = 2 * math.atan(half * 1.03 / dist)
    o = bpy.data.objects.new('cam', cam)
    o.matrix_world = Matrix((*[(right[i], up[i], d[i], (mid + d * dist)[i]) for i in range(3)], (0, 0, 0, 1)))
    bpy.context.collection.objects.link(o)
    scene.camera = o

    def at(r, u, f):
        return tuple(mid + right * r + up * u + d * f)

    area('key', at(-3.2, 4.2, 4.5), 2.6, 470, (1, 0.95, 0.86), mid)
    area('fill', at(4.5, 0.5, 4), 4, 90, (0.85, 0.92, 1), mid)
    area('rim', at(2.6, 3.6, -4), 2.5, 420, (1, 0.97, 0.92), mid)

    with tempfile.TemporaryDirectory() as tmp:
        scene.render.filepath = os.path.join(tmp, 'a.png')
        bpy.ops.render.render(write_still=True)
        im = Image.open(scene.render.filepath).convert('RGBA')
        # shrink with the colour weighted by alpha, so no dark edge appears
        im = im.convert('RGBa').resize((args.size, args.size), Image.LANCZOS).convert('RGBA')
    if not animal.flies:
        im = Image.alpha_composite(ground_shadow(pts, mid, right, up, half * 1.03), im)
    os.makedirs(args.out, exist_ok=True)
    im.save(os.path.join(args.out, f'{name}.webp'), quality=88, alpha_quality=90, method=6)


for name in args.ids or ANIMALS:
    t = time.time()
    render(name, ANIMALS[name]())
    print(f'baked {name} {time.time() - t:.1f} s', flush=True)
