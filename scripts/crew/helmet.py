"""
Prepares the crew's helmet from "Racing helmet" by MizuCorp (CC BY 4.0, Sketchfab b92c1426837e47778db2487f2c2d7121; the
file is not in the repository): the shell without its lining, the visor, vents and hinges, in the
game's head frame with the visor closed. The liveries are painted onto it in the game (crew-helmet.ts).

    python3 scripts/crew/helmet.py racing_helmet.glb <dir>
    node scripts/crew/pack-helmet.mjs <dir>

Needs Blender as a module (pip install bpy numpy). Writes <dir>/helmet.json + helmet.bin (per part: float32 position 3,
normal 3 per vertex, then u32 indices).
"""
import json
import math
import os
import sys

import bpy  # first: it puts Blender's own modules (mathutils) on the path
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

# The model's objects by what they are.
PARTS = dict(shell=['Cube_Material_0'], visor=['Plane_Material.003_0'],
             vents=['Cube.005_Material_0', 'Cube.006_Material_0'],
             hinges=['Cube.003_dershat_0', 'Cube.004_dershat_0'])
# The visor comes open: this much turns it shut about its hinges (degrees).
SHUT = 24
# Model units to metres across and up, and front to back.
ACROSS, DEEP = 0.04907, 0.044
# The model's height that is the head's centre, and its depth there.
CENTRE_Z, CENTRE_X = 2.46, 0.12


def head(p):
    """Model (front -x, z up) to the game's head frame (+z the face, +y up, +x the wearer's left)."""
    return (-p[1] * ACROSS, (p[2] - CENTRE_Z) * ACROSS, -(p[0] - CENTRE_X) * DEEP)


def extract(objs, turn):
    pos, nor, idx = [], [], []
    for o in objs:
        me = o.data
        me.calc_loop_triangles()
        mw = turn.get(o.name, Matrix.Identity(4)) @ o.matrix_world
        nm = mw.to_3x3().inverted().transposed()
        key = {}
        for t in me.loop_triangles:
            for li, vi in zip(t.loops, t.vertices):
                n = (nm @ me.corner_normals[li].vector).normalized()
                k = (vi, round(n.x, 1), round(n.y, 1), round(n.z, 1))
                i = key.get(k)
                if i is None:
                    i = key[k] = len(pos)
                    pos.append(head(mw @ me.vertices[vi].co))
                    # Normals go through the inverse of the squash.
                    h = Vector((-n.y / ACROSS, n.z / ACROSS, -n.x / DEEP)).normalized()
                    nor.append(tuple(h))
                idx.append(i)
    return np.array(pos, np.float32), np.array(nor, np.float32), np.array(idx, np.uint32).reshape(-1, 3)


def outer(pos, nor, idx):
    """Drops the faces of a shell that look into it: a ray from them along their normal hits the shell again."""
    bvh = BVHTree.FromPolygons([Vector(p) for p in pos], [[int(i) for i in t] for t in idx])
    keep = []
    for t in idx:
        c = Vector(pos[t].mean(0))
        n = Vector(nor[t].mean(0)).normalized()
        hits = 0
        side = n.orthogonal().normalized()
        for d in [n] + [(n + Matrix.Rotation(k * math.pi / 2, 3, n) @ side * 0.35).normalized() for k in range(4)]:
            hits += bvh.ray_cast(c + d * 0.002, d, 0.4)[0] is not None
        keep.append(hits < 3)
    idx = idx[np.array(keep)]
    used, inv = np.unique(idx, return_inverse=True)
    return pos[used], nor[used], inv.reshape(-1, 3).astype(np.uint32)


def main():
    glb, out_dir = sys.argv[1], sys.argv[2]
    os.makedirs(out_dir, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.abspath(glb))
    bpy.context.view_layer.update()
    objs = {o.name: o for o in bpy.context.scene.objects if o.type == 'MESH'}
    hinge = objs['Cube.003_dershat_0']
    at = sum((hinge.matrix_world @ Vector(c) for c in hinge.bound_box), Vector()) / 8
    # Front is -x, up z: turning about -y brings the raised visor down.
    shut = Matrix.Translation(at) @ Matrix.Rotation(math.radians(SHUT), 4, Vector((0, -1, 0))) @ Matrix.Translation(-at)
    meta, blob = {}, bytearray()
    for part, names in PARTS.items():
        pos, nor, idx = extract([objs[n] for n in names], {PARTS['visor'][0]: shut})
        if part in ('shell', 'visor'):
            pos, nor, idx = outer(pos, nor, idx)
        meta[part] = dict(verts=len(pos), tris=len(idx))
        for a in (pos, nor, idx):
            blob += a.tobytes()
        print('HELMET', part, len(idx), 'tris', np.round(pos.min(0), 3), np.round(pos.max(0), 3))
    with open(f'{out_dir}/helmet.json', 'w') as f:
        json.dump(meta, f)
    with open(f'{out_dir}/helmet.bin', 'wb') as f:
        f.write(blob)


if __name__ == '__main__':
    main()
