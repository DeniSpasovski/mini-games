#!/usr/bin/env python3
"""Bake Blender-made Hole Island models into src/games/hole/items/models/<set>.bin.

usage:  pip install bpy          (Blender as a Python module, Python 3.11+)
        python3 scripts/hole/models/bake.py <set> [<set> ...]      set = shared | city | toy | animal | construction
        python3 scripts/hole/models/bake.py --out <file> <script.py>   (bake one set script into another file)

in:     scripts/hole/models/<set>.py, which defines
            MODELS = {"<item id>": build, "<item id>#1": build_variant_1, ...}
        `build(lod)` creates mesh objects in the (empty) scene. lod 0 = full detail, 1 = simple: unless the model
        is in KEEP_LOD1 (it handles lod itself) the simple one is the full build put through a Decimate modifier.
        A set without a script bakes to an empty file.
out:    the .bin the game loads (src/games/hole/items/models.ts).

Coordinates in the scripts are Blender's: +Z up, the front of a facade / figure faces -Y, vehicles face +X. The
game scales every model to its catalog size, so only proportions matter.

Parts get their look from `look()` below: import it with `from bake import look`.

File format "HMD1": magic, u32 header length, JSON header (padded to 4 bytes), data.
header  {"models": {"<id>#<variant>": {"min": [x,y,z], "max": [..], "lods": [level, level]}}}
level   {"n": vertices, "tris": T, "pos": off, "nrm": off, "col": off, "part": off, "idx": off}  (offsets in data)
pos u16 x3 (within min..max), nrm i8 x3, col u8 x3 sRGB, part u8 x3 (paint, material, surface), idx u16 x 3T.
"""
import importlib.util
import json
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / "src/games/hole/items/models"
SETS = ["shared", "city", "toy", "animal", "construction"]
# same order as MATERIALS (items/kit.ts) and SURFACES (items/surfaces.ts)
MATERIALS = ["matte", "plastic", "metal", "glass", "plush", "foliage"]
SURFACES = ["none", "grass", "asphalt", "paving", "dirt", "sand", "wood", "brick", "roof", "fabric"]
DECIMATE = 0.25


def look(obj, color, mat="plastic", surf="none", paint=False, glow=False):
    """Give a mesh object (or one slot of it) its colour (0xRRGGBB) and look; returns the Blender material."""
    import bpy

    name = f"{color:06x}-{mat}-{surf}-{int(paint)}-{int(glow)}"
    m = bpy.data.materials.get(name)
    if m is None:
        m = bpy.data.materials.new(name)
        m["rgb"] = 0xFFFFFF if paint else color
        m["mat"] = MATERIALS.index(mat)
        m["surf"] = SURFACES.index(surf)
        m["paint"] = 2 if glow else 3 if mat == "glass" and obj.get("see_through") else 1 if paint else 0
    if obj is not None:
        obj.data.materials.clear()
        obj.data.materials.append(m)
    return m


def mesh_of_scene():
    """Every triangle corner as (position, normal, rgb, (paint, material, surface)), in the game's Y-up axes."""
    import bpy

    depsgraph = bpy.context.evaluated_depsgraph_get()
    corners = []
    for obj in bpy.context.scene.objects:
        if obj.type not in {"MESH", "CURVE", "META", "FONT", "SURFACE"} or obj.hide_render:
            continue
        ev = obj.evaluated_get(depsgraph)
        mesh = ev.to_mesh()
        if not mesh.polygons:
            ev.to_mesh_clear()
            continue
        mesh.calc_loop_triangles()
        world = obj.matrix_world
        normals = world.to_3x3().inverted_safe().transposed()
        flip = world.determinant() < 0
        corner_normals = mesh.corner_normals
        for tri in mesh.loop_triangles:
            slot = mesh.materials[tri.material_index] if mesh.materials else None
            if slot is None or "rgb" not in slot:
                raise SystemExit(f"{obj.name}: a face has no look() material")
            # plain numbers: the next build resets the scene, and its materials with it
            rgb = (slot["rgb"] >> 16 & 255, slot["rgb"] >> 8 & 255, slot["rgb"] & 255)
            part = (slot["paint"], slot["mat"], slot["surf"])
            order = (0, 2, 1) if flip else (0, 1, 2)
            for k in order:
                p = world @ mesh.vertices[tri.vertices[k]].co
                n = (normals @ corner_normals[tri.loops[k]].vector).normalized()
                corners.append(((p.x, p.z, -p.y), (n.x, n.z, -n.y), rgb, part))
        ev.to_mesh_clear()
    return corners


def build_corners(build, lod, keep):
    import bpy

    bpy.ops.wm.read_factory_settings(use_empty=True)
    build(0 if not keep else lod)
    if lod == 1 and not keep:
        for obj in list(bpy.context.scene.objects):
            if obj.type == "MESH":
                mod = obj.modifiers.new("simple", "DECIMATE")
                mod.ratio = DECIMATE
    bpy.context.view_layer.update()
    return mesh_of_scene()


class Blob:
    def __init__(self):
        self.data = bytearray()

    def add(self, payload):
        while len(self.data) % 4:
            self.data.append(0)
        at = len(self.data)
        self.data += payload
        return at


def bake_model(build, keep, blob):
    levels = [build_corners(build, lod, keep) for lod in (0, 1)]
    points = [c[0] for c in levels[0]]
    lo = [min(p[k] for p in points) for k in range(3)]
    hi = [max(p[k] for p in points) for k in range(3)]
    size = [max(1e-6, hi[k] - lo[k]) for k in range(3)]
    out = []
    for corners in levels:
        index, verts, idx = {}, [], []
        for p, n, rgb, part in corners:
            q = tuple(max(0, min(65535, round((p[k] - lo[k]) / size[k] * 65535))) for k in range(3))
            nq = tuple(max(-127, min(127, round(n[k] * 127))) for k in range(3))
            key = (q, nq, rgb, part)
            i = index.get(key)
            if i is None:
                i = index[key] = len(verts)
                verts.append(key)
            idx.append(i)
        if len(verts) > 65535:
            raise SystemExit(f"{len(verts)} vertices: over 65535, make the model lighter")
        out.append(
            {
                "n": len(verts),
                "tris": len(idx) // 3,
                "pos": blob.add(b"".join(struct.pack("<3H", *v[0]) for v in verts)),
                "nrm": blob.add(b"".join(struct.pack("<3b", *v[1]) for v in verts)),
                "col": blob.add(b"".join(bytes(v[2]) for v in verts)),
                "part": blob.add(b"".join(bytes(v[3]) for v in verts)),
                "idx": blob.add(struct.pack(f"<{len(idx)}H", *idx)),
            }
        )
    return {"min": lo, "max": hi, "lods": out}


def bake(script, out):
    blob = Blob()
    models = {}
    if script and script.exists():
        sys.path.insert(0, str(script.parent))
        spec = importlib.util.spec_from_file_location(f"models_{script.stem}", script)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        keep = set(getattr(mod, "KEEP_LOD1", ()))
        for key, build in mod.MODELS.items():
            full = key if "#" in key else f"{key}#0"
            models[full] = bake_model(build, key in keep, blob)
            print(f"  {full}: {models[full]['lods'][0]['tris']} / {models[full]['lods'][1]['tris']} triangles")
    head = json.dumps({"models": models}, separators=(",", ":")).encode()
    head += b" " * (-(8 + len(head)) % 4)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(b"HMD1" + struct.pack("<I", len(head)) + head + bytes(blob.data))
    print(f"{out}: {len(models)} models, {out.stat().st_size / 1024:.1f} KB")


def main(args):
    sys.modules.setdefault("bake", sys.modules[__name__])
    if args[:1] == ["--out"]:
        bake(Path(args[2]).resolve(), Path(args[1]).resolve())
        return
    for name in args or SETS:
        if name not in SETS:
            raise SystemExit(f"unknown set {name}: {', '.join(SETS)}")
        bake(Path(__file__).parent / f"{name}.py", OUT / f"{name}.bin")


if __name__ == "__main__":
    main(sys.argv[1:])
