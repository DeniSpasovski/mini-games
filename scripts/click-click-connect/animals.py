"""The 36 card animals: big heads and round bodies, so a face still reads on a card of 40 px. Kit and axes: kit.py."""
import numpy as np

from kit import Animal

ANIMALS = {}


def animal(fn):
    ANIMALS[fn.__name__] = fn
    return fn


def smooth(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def beast(a, color, belly=None, hair=0.08, leg=0.15, paw=None, head=0.5, body=(0.56, 0.42, 0.42), at=(-0.28, 0, 0.72), **k):
    """Standing four-legged body with a head ball; returns the fur part to add ears, muzzle and markings to."""
    f = a.fur(color, hair=hair, **k)
    f.ball(at, body)
    f.ball((0.42, 0, 1.28), (head * 0.94, head, head * 0.92), k=0.12)
    for x in (0.14, -0.62):
        f.limb((x, 0.23, 0.55), (x + 0.03, 0.25, 0.12), leg * 1.1, leg, mirror=True)
    if belly:
        f.dab((-0.1, 0, 0.4), (0.7, 0.36, 0.34), belly, soft=0.3)
    if paw:
        for x in (0.17, -0.59):
            f.dab((x, 0.25, 0.0), (0.26, 0.24, 0.24), paw, mirror=True)
    f.longer((0.88, 0, 1.2), (0.3, 0.42, 0.42), 0.45)
    return f


def nose(a, at, r=(0.07, 0.1, 0.07), color='#1b1210'):
    a.gloss(color).ball(at, r)


def mouth(a, at, w=0.12, color='#2a1512'):
    """The two curves under a nose."""
    m = a.gloss(color, step=0.008)
    x, y, z = at
    m.tube([(x, 0, z + 0.06), (x, w * 0.5, z - 0.02), (x - 0.05, w * 1.25, z + 0.03)], [0.016, 0.018, 0.012], mirror=True)


@animal
def tiger():
    a = Animal(yaw=30, pitch=10)
    f = beast(a, '#f08a24', '#fff6e8', paw='#fff6e8')
    f.ball((0.36, 0.34, 1.68), (0.09, 0.17, 0.17), mirror=True, k=0.05)
    f.ball((0.8, 0.12, 1.12), (0.16, 0.16, 0.13), '#fff8ee', mirror=True)
    f.dab((0.72, 0.36, 1.1), (0.26, 0.16, 0.22), '#fff8ee', soft=0.35, mirror=True)
    f.dab((0.78, 0.2, 1.54), (0.2, 0.12, 0.09), '#fff8ee', soft=0.4, mirror=True)
    f.dab((0.44, 0.33, 1.7), (0.08, 0.1, 0.11), '#fbe3cd', soft=0.3, mirror=True)
    f.dab((0.28, 0.34, 1.76), (0.09, 0.2, 0.14), '#2b1a12', soft=0.3, mirror=True)
    f.tube([(-0.78, 0, 0.8), (-1.05, 0, 0.9), (-1.12, 0, 1.25), (-0.98, 0, 1.5)], [0.09, 0.085, 0.08, 0.085])

    def body(p, n):
        s = np.sin((p[:, 0] + 0.1 * np.sin(p[:, 2] * 7)) * 21)
        return smooth(s, 0.25, 0.6) * smooth(p[:, 0], 0.12, 0.0) * smooth(p[:, 2], 0.5, 0.68)

    def tail(p, n):
        return smooth(np.sin(p[:, 2] * 24), 0.1, 0.4) * smooth(p[:, 0], -0.86, -0.94) + smooth(p[:, 2], 1.42, 1.46) * smooth(p[:, 0], -0.8, -0.86)

    def head(p, n):
        y, z = np.abs(p[:, 1]), p[:, 2]
        on = smooth(p[:, 0], 0.1, 0.2)
        top = smooth(np.sin(z * 34 + y * 5), 0.15, 0.5) * smooth(y, 0.17, 0.12) * smooth(z, 1.5, 1.56)
        side = smooth(np.sin((z - y * 0.5) * 30), 0.2, 0.55) * smooth(y, 0.36, 0.42) * smooth(z, 1.62, 1.55) * smooth(z, 0.95, 1.02) * smooth(p[:, 0], 0.72, 0.6)
        return on * (top + side)

    def legs(p, n):
        return smooth(np.sin(p[:, 2] * 32), 0.3, 0.6) * smooth(p[:, 2], 0.5, 0.45) * smooth(p[:, 2], 0.2, 0.26)

    for m in (body, tail, head, legs):
        f.paint(m, '#2b1a12')
    a.eyes((0.8, 0.21, 1.36), 0.1, iris='#e0a72e')
    nose(a, (0.95, 0, 1.2), (0.06, 0.09, 0.06), '#d9766d')
    mouth(a, (0.955, 0, 1.08))
    return a


@animal
def panda():
    a = Animal(yaw=24, pitch=8)
    f = a.fur('#fbf8f2', hair=0.1)
    # sitting, belly to the front
    f.ball((-0.1, 0, 0.62), (0.5, 0.54, 0.6))
    f.ball((0.12, 0, 1.36), (0.5, 0.58, 0.5), k=0.1)
    f.ball((0.02, 0.44, 1.8), (0.11, 0.17, 0.17), '#1d1a1c', mirror=True, k=0.04)
    f.limb((0.02, 0.46, 0.86), (0.42, 0.3, 0.58), 0.18, 0.16, '#1d1a1c', mirror=True, k=0.05)
    f.limb((0.1, 0.36, 0.22), (0.56, 0.42, 0.2), 0.2, 0.2, '#1d1a1c', mirror=True, k=0.05)
    f.dab((-0.1, 0, 0.92), (0.56, 0.62, 0.17), '#1d1a1c', soft=0.2)
    f.ball((0.55, 0, 1.22), (0.17, 0.2, 0.15), '#ffffff')
    f.dab((0.56, 0.25, 1.4), (0.2, 0.12, 0.17), '#1d1a1c', soft=0.15, mirror=True, turn=(0, 0, 28))
    f.longer((0.56, 0, 1.25), (0.3, 0.4, 0.4), 0.45)
    pads = a.skin('#6d5d60')
    pads.ball((0.755, 0.43, 0.2), (0.02, 0.09, 0.08), mirror=True)
    a.eyes((0.575, 0.23, 1.42), 0.088, iris='#4a2a18')
    nose(a, (0.72, 0, 1.28), (0.06, 0.09, 0.055))
    mouth(a, (0.725, 0, 1.16))
    return a


@animal
def elephant():
    a = Animal(yaw=30, pitch=8)
    s = a.skin('#9aa3b4')
    s.ball((-0.3, 0, 0.8), (0.62, 0.5, 0.5))
    s.ball((0.36, 0, 1.3), (0.44, 0.44, 0.46), k=0.15)
    for x in (0.16, -0.66):
        s.limb((x, 0.26, 0.6), (x, 0.27, 0.16), 0.2, 0.19, mirror=True)
    s.tube([(0.66, 0, 1.22), (0.94, 0, 1.0), (1.0, 0, 0.66), (1.16, 0, 0.5), (1.34, 0, 0.62)], [0.19, 0.15, 0.115, 0.095, 0.085], k=0.12)
    s.tube([(-0.88, 0, 0.9), (-1.02, 0, 0.7), (-1.02, 0, 0.5)], [0.05, 0.04, 0.05])
    s.ball((0.12, 0.62, 1.34), (0.07, 0.38, 0.44), mirror=True, turn=(38, 0, 0), k=0.06)
    s.dab((0.2, 0.64, 1.32), (0.1, 0.28, 0.33), '#eeb3b8', soft=0.2, mirror=True, turn=(38, 0, 0))
    s.dab((-0.2, 0, 0.2), (1, 0.6, 0.4), '#8089a0', soft=0.5)

    def folds(p, n):
        return 0.4 * smooth(np.sin(p[:, 2] * 44 - p[:, 0] * 12), 0.6, 1) * smooth(p[:, 0], 0.8, 0.88)

    s.paint(folds, '#6d7488')
    t = a.gloss('#fff8e6')
    t.limb((0.66, 0.2, 1.06), (0.96, 0.25, 0.98), 0.065, 0.03, mirror=True)
    nails = a.gloss('#f1e7dc')
    for x in (0.34, -0.48):
        for y in (0.16, 0.28, 0.38):
            nails.ball((x - abs(y - 0.27) * 0.3, y, 0.06), (0.03, 0.05, 0.05), mirror=True, k=0.001)
    a.eyes((0.7, 0.27, 1.42), 0.075, iris='#5a3a22')
    return a


@animal
def duck():
    a = Animal(yaw=42, pitch=10)
    f = a.fur('#9b7a55', hair=0.055, lie=1.1, spread=0.2)
    f.ball((-0.2, 0, 0.66), (0.66, 0.46, 0.4))
    f.limb((-0.7, 0, 0.76), (-0.98, 0, 1.0), 0.2, 0.07, k=0.15)
    f.limb((0.2, 0, 0.8), (0.32, 0, 1.2), 0.24, 0.24, '#17714a', k=0.12)
    f.ball((0.34, 0, 1.42), (0.38, 0.36, 0.36), '#17714a', k=0.1)
    f.dab((0.24, 0, 0.98), (0.4, 0.4, 0.07), '#ffffff', soft=0.15)
    f.dab((0.34, 0, 0.62), (0.3, 0.44, 0.33), '#6f3f27', soft=0.25)
    f.dab((-0.4, 0, 0.35), (0.7, 0.5, 0.2), '#e4d8c4', soft=0.5)
    w = a.fur('#8b8f98', hair=0.07, lie=1.3, spread=0.15)
    w.ball((-0.32, 0.42, 0.72), (0.46, 0.09, 0.26), mirror=True, turn=(-6, 12, 0))
    w.dab((-0.5, 0.48, 0.66), (0.17, 0.2, 0.12), '#2f5fd0', soft=0.15, mirror=True)
    b = a.gloss('#f8b526')
    b.ball((0.78, 0, 1.33), (0.23, 0.19, 0.055), k=0.05)
    b.ball((0.68, 0, 1.38), (0.12, 0.13, 0.1), k=0.08)
    leg = a.skin('#f08a1d')
    leg.limb((-0.1, 0.2, 0.32), (-0.08, 0.2, 0.05), 0.045, mirror=True)
    leg.ball((0.06, 0.2, 0.04), (0.2, 0.16, 0.04), mirror=True)
    a.eyes((0.55, 0.27, 1.52), 0.075)
    return a


@animal
def frog():
    a = Animal(yaw=24, pitch=14)
    s = a.gloss('#5fb832', step=0.018)
    s.ball((-0.1, 0, 0.55), (0.6, 0.56, 0.42))
    s.ball((0.24, 0, 0.92), (0.5, 0.62, 0.38), k=0.16)
    s.ball((0.24, 0.36, 1.28), 0.22, mirror=True, k=0.08)
    s.ball((-0.3, 0.52, 0.42), (0.42, 0.24, 0.3), mirror=True, k=0.06)
    s.limb((-0.3, 0.68, 0.18), (0.34, 0.76, 0.08), 0.1, 0.075, mirror=True)
    s.limb((0.3, 0.38, 0.5), (0.5, 0.42, 0.1), 0.12, 0.08, mirror=True)
    for y in (0.28, 0.42, 0.56):
        s.limb((0.5, 0.42, 0.07), (0.72, y, 0.05), 0.05, 0.055, mirror=True, k=0.03)
    s.dab((0.5, 0, 0.55), (0.42, 0.5, 0.36), '#f3f0b4', soft=0.2)
    for x, y, r in ((-0.1, 0.2, 0.1), (-0.32, -0.12, 0.12), (0.02, -0.28, 0.08), (-0.4, 0.3, 0.08)):
        s.dab((x, y, 1.0 - abs(x) * 0.3), (r, r, 0.4), '#3f8f22', soft=0.25)
    m = a.gloss('#2c5c18', step=0.01)
    m.tube([(0.745, 0, 0.84), (0.66, 0.3, 0.86), (0.44, 0.52, 0.98)], [0.018, 0.018, 0.012], mirror=True)
    c = a.skin('#f59a8a')
    c.ball((0.6, 0.42, 0.95), (0.05, 0.085, 0.055), mirror=True)
    a.eyes((0.33, 0.37, 1.32), 0.18, white=True, look=(1, 0.05, 0.05))
    return a


@animal
def bee():
    a = Animal(yaw=36, pitch=14, flies=True)
    f = a.fur('#ffc21f', hair=0.09)
    f.ball((-0.34, 0, 0.72), (0.62, 0.5, 0.5))
    f.ball((0.4, 0, 0.92), (0.42, 0.46, 0.44), k=0.06)

    def bands(p, n):
        x = p[:, 0]
        return smooth(np.sin((x + 0.42) * 13.5), -0.1, 0.15) * smooth(x, 0.02, -0.04)

    f.paint(bands, '#2a1a12')
    f.longer((0.7, 0, 0.9), (0.3, 0.5, 0.5), 0.4)
    f.dab((0.72, 0, 0.86), (0.2, 0.36, 0.32), '#ffe08a', soft=0.3)
    g = a.gloss('#2a1a12')
    g.limb((-0.92, 0, 0.7), (-1.08, 0, 0.7), 0.06, 0.012)
    g.tube([(0.5, 0.14, 1.3), (0.6, 0.2, 1.52), (0.76, 0.24, 1.6)], [0.026, 0.024, 0.024], mirror=True)
    g.ball((0.78, 0.245, 1.6), 0.06, mirror=True)
    for x in (0.2, -0.05, -0.3):
        g.tube([(x, 0.26, 0.36), (x + 0.05, 0.38, 0.22), (x + 0.1, 0.4, 0.08)], [0.04, 0.035, 0.03], mirror=True)
    w = a.part('wing', '#e8f6ff')
    w.ball((-0.32, 0.46, 1.42), (0.26, 0.05, 0.44), mirror=True, turn=(0, -18, -38))
    w.ball((-0.68, 0.36, 1.18), (0.19, 0.04, 0.3), mirror=True, turn=(0, -40, -38))
    a.eyes((0.7, 0.24, 0.98), 0.1)
    c = a.skin('#f58a6a')
    c.ball((0.74, 0.32, 0.8), (0.03, 0.07, 0.045), mirror=True)
    mouth(a, (0.83, 0, 0.78), 0.1)
    return a


# ---------------------------------------------------------------- insects and other small ones
@animal
def ladybug():
    a = Animal(yaw=38, pitch=26)
    s = a.gloss('#e0261c', step=0.018)
    s.ball((-0.25, 0, 0.42), (0.78, 0.7, 0.62))
    s.ball((-0.25, 0, -0.3), (1.2, 1.2, 0.5), k=0.03, cut=True, color='#1c1414')
    s.paint(lambda p, n: smooth(np.abs(p[:, 1]), 0.028, 0.012) * smooth(p[:, 2], 0.3, 0.4), '#1c1414')
    for x, y, r in ((0.2, 0.34, 0.14), (-0.22, 0.3, 0.17), (-0.05, 0.62, 0.15), (-0.55, 0.5, 0.16), (-0.7, 0.18, 0.13)):
        z = 0.42 + 0.62 * max(0.0, 1 - ((x + 0.25) / 0.78) ** 2 - (y / 0.7) ** 2) ** 0.5
        s.dab((x, y, z), (r, r, r * 1.1), '#1c1414', soft=0.08, mirror=True)
    h = a.gloss('#1c1414', step=0.018)
    h.ball((-0.2, 0, 0.26), (0.7, 0.6, 0.16))
    h.ball((0.56, 0, 0.44), (0.3, 0.42, 0.34), k=0.08)
    h.tube([(0.66, 0.16, 0.7), (0.76, 0.24, 0.92), (0.9, 0.28, 0.98)], [0.03, 0.026, 0.026], mirror=True)
    h.ball((0.92, 0.285, 0.98), 0.055, mirror=True)
    for x in (0.25, -0.15, -0.55):
        h.tube([(x, 0.5, 0.26), (x + 0.04, 0.74, 0.22), (x + 0.08, 0.84, 0.04)], [0.06, 0.05, 0.045], mirror=True)
    a.eyes((0.75, 0.2, 0.55), 0.13, white=True, look=(1, 0.1, 0.1))
    m = a.gloss('#f6d9c8', step=0.008)
    m.tube([(0.86, 0, 0.32), (0.84, 0.1, 0.34), (0.79, 0.17, 0.4)], [0.018, 0.018, 0.012], mirror=True)
    return a


@animal
def caterpillar():
    a = Animal(yaw=52, pitch=16)
    s = a.fur('#8fd13f', hair=0.05, lie=0.2)
    xs = [(-0.98, 0.3), (-0.62, 0.42), (-0.24, 0.62), (0.14, 0.44)]
    for i, (x, z) in enumerate(xs):
        s.ball((x, 0, z), (0.29, 0.31, 0.31), '#6fb52c' if i % 2 else '#a4dd4c', k=0.03)
        s.dab((x, 0.3, z + 0.02), (0.09, 0.08, 0.09), '#ffd84a', soft=0.15, mirror=True)
    s.ball((0.58, 0, 0.78), (0.42, 0.43, 0.42), '#a4dd4c', k=0.03)
    s.longer((0.9, 0, 0.75), (0.3, 0.4, 0.4), 0.3)
    f = a.gloss('#e8662f')
    for x, z in xs:
        f.ball((x + 0.02, 0.16, z - 0.31), (0.07, 0.07, 0.08), mirror=True, k=0.001)
    f.tube([(0.55, 0.16, 1.14), (0.55, 0.24, 1.38), (0.62, 0.3, 1.46)], [0.03, 0.026, 0.026], mirror=True)
    f.ball((0.63, 0.305, 1.47), 0.075, mirror=True)
    a.eyes((0.9, 0.18, 0.88), 0.13, white=True, look=(1, 0.05, 0.05))
    c = a.skin('#f58a6a')
    c.ball((0.88, 0.32, 0.68), (0.04, 0.07, 0.05), mirror=True)
    mouth(a, (1.0, 0, 0.66), 0.1)
    return a


@animal
def snail():
    a = Animal(yaw=66, pitch=10)
    s = a.gloss('#e6c48f', step=0.02)
    s.tube([(-1.05, 0, 0.1), (-0.5, 0, 0.16), (0.2, 0, 0.18), (0.62, 0, 0.42), (0.76, 0, 0.86)], [0.06, 0.2, 0.22, 0.22, 0.24])
    s.ball((0.8, 0, 0.98), (0.3, 0.3, 0.29), k=0.1)
    s.tube([(0.82, 0.14, 1.2), (0.88, 0.19, 1.45), (0.93, 0.21, 1.58)], [0.05, 0.042, 0.042], mirror=True)
    s.dab((0, 0, 0.0), (1.2, 0.5, 0.1), '#c99a5e', soft=0.4)
    # the shell: a tube wound round itself on each side
    c, R = np.array([-0.24, 0, 0.84]), 0.68
    shell = a.gloss('#c9743a', step=0.018)
    shell.ball(c, (R, 0.34, R))

    def spiral(p, n):
        q = p - c
        r = np.hypot(q[:, 0], q[:, 2])
        turn = (np.arctan2(q[:, 2], q[:, 0]) / 6.2832 + r / 0.235) % 1
        return smooth(np.abs(turn - 0.5), 0.3, 0.42)

    base = shell.shapes[-1].fn

    def wound(p):
        q = p - c
        r = np.hypot(q[:, 0], q[:, 2])
        turn = (np.arctan2(q[:, 2], q[:, 0]) / 6.2832 + r / 0.235) % 1
        return base(p) + 0.05 * (1 - np.sin(np.pi * turn) ** 0.6) * np.clip(r / 0.1, 0, 1)

    shell.shapes[-1].fn = wound
    shell.paint(spiral, '#7c3d1c')
    shell.dab(c + [0.05, 0, 0.3], (0.6, 0.6, 0.4), '#e09a52', soft=0.6, amount=0.4)
    a.eyes((0.95, 0.215, 1.66), 0.1, white=True, look=(1, -0.1, 0.05))
    ch = a.skin('#f0906e')
    ch.ball((0.99, 0.2, 0.92), (0.05, 0.06, 0.045), mirror=True)
    mouth(a, (1.085, 0, 0.9), 0.09)
    return a


@animal
def butterfly():
    a = Animal(yaw=8, pitch=20, flies=True)
    w = a.skin('#ff8a1f', step=0.016)

    def wing(at, r, turn):
        w.ball(at, r, mirror=True, turn=turn, k=0.03)

    wing((-0.12, 0.62, 1.28), (0.035, 0.6, 0.46), (18, 0, 24))
    wing((-0.12, 0.48, 0.52), (0.035, 0.4, 0.42), (18, 0, -20))

    def edge(p, n):
        y, z = np.abs(p[:, 1]), p[:, 2]
        up = np.hypot((y - 0.62) * 0.91 + (z - 1.28) * 0.41, ((z - 1.28) * 0.91 - (y - 0.62) * 0.41) * 1.3) / 0.57
        lo = np.hypot(y - 0.48, z - 0.52) / 0.4
        return smooth(np.minimum(up, lo), 0.76, 0.84)

    w.paint(edge, '#2b1720')
    w.dab((-0.1, 0.62, 1.32), (0.4, 0.22, 0.17), '#ffd23f', soft=0.25, mirror=True)
    w.dab((-0.1, 0.48, 0.52), (0.4, 0.15, 0.15), '#ffd23f', soft=0.25, mirror=True)
    for y, z in ((1.02, 1.62), (1.13, 1.42), (0.84, 1.72), (0.74, 0.28), (0.55, 0.17), (0.83, 0.48)):
        w.dab((-0.1, y, z), (0.4, 0.05, 0.05), '#fff7ea', soft=0.2, mirror=True)
    b = a.fur('#5a3b4e', hair=0.05)
    b.limb((0, 0, 0.3), (0.02, 0, 0.95), 0.1, 0.16)
    b.ball((0.06, 0, 1.22), (0.25, 0.27, 0.26), k=0.05)
    b.longer((0.3, 0, 1.2), (0.2, 0.3, 0.3), 0.35)
    g = a.gloss('#2b1720')
    g.tube([(0.06, 0.09, 1.44), (0.08, 0.2, 1.72), (0.1, 0.36, 1.84)], [0.022, 0.02, 0.02], mirror=True)
    g.ball((0.1, 0.38, 1.84), 0.05, mirror=True)
    a.eyes((0.25, 0.12, 1.26), 0.085, white=True, look=(1, 0.05, 0.05))
    m = a.gloss('#ffd9c8', step=0.008)
    m.tube([(0.325, 0, 1.11), (0.31, 0.05, 1.12), (0.28, 0.09, 1.15)], [0.012, 0.012, 0.008], mirror=True)
    return a


@animal
def crab():
    a = Animal(yaw=10, pitch=16)
    s = a.gloss('#e8402c', step=0.018)
    s.ball((0, 0, 0.6), (0.46, 0.66, 0.42))
    s.dab((0.2, 0, 0.3), (0.5, 0.6, 0.2), '#ffb08a', soft=0.5)
    for y, z in ((0.3, 0.98), (0.14, 0.93), (0.44, 0.88)):
        s.dab((0.06, y, z), (0.09, 0.05, 0.07), '#ff8a66', soft=0.3, mirror=True)
    s.limb((0.2, 0.2, 0.9), (0.24, 0.24, 1.2), 0.06, 0.05, mirror=True)
    # arms and open claws
    s.tube([(0.1, 0.56, 0.62), (0.2, 0.88, 0.72), (0.22, 0.94, 1.02)], [0.1, 0.1, 0.1], mirror=True)
    s.ball((0.24, 0.92, 1.3), (0.17, 0.27, 0.33), mirror=True, turn=(0, 0, 10), k=0.05)
    s.limb((0.3, 0.84, 1.72), (0.3, 0.84, 1.36), 0.05, 0.1, mirror=True, cut=True, k=0.02)
    for i, x in enumerate((0.16, -0.06, -0.28)):
        s.tube([(x, 0.5, 0.42), (x, 0.84 + 0.05 * i, 0.42), (x + 0.02, 0.98 + 0.06 * i, 0.06)], [0.08, 0.065, 0.03], mirror=True)
    a.eyes((0.28, 0.25, 1.3), 0.15, white=True, look=(1, 0, 0.02))
    m = a.gloss('#5e120c', step=0.01)
    m.tube([(0.46, 0, 0.56), (0.44, 0.12, 0.58), (0.38, 0.24, 0.66)], [0.024, 0.024, 0.014], mirror=True)
    c = a.skin('#ff9d86')
    c.ball((0.385, 0.33, 0.6), (0.03, 0.07, 0.05), mirror=True)
    return a


# ---------------------------------------------------------------- birds
def bird(a, color, belly=None, body=(0.5, 0.48, 0.56), head=0.42, up=1.32, **k):
    """Upright round bird; returns its feathers."""
    f = a.fur(color, **{'hair': 0.07, 'lie': 1.0, 'spread': 0.2, **k})
    f.ball((-0.08, 0, 0.72), body)
    f.ball((0.1, 0, up), (head * 0.95, head, head * 0.95), k=0.16)
    if belly:
        f.dab((0.34, 0, 0.62), (0.36, 0.42, 0.52), belly, soft=0.2)
    return f


def feet(a, color, x=0.05, y=0.2, top=0.3):
    s = a.skin(color)
    s.limb((x, y, top), (x + 0.02, y, 0.06), 0.045, mirror=True)
    for t in (-0.12, 0, 0.12):
        s.limb((x, y, 0.05), (x + 0.24, y + t, 0.035), 0.045, 0.035, mirror=True)
    s.limb((x, y, 0.05), (x - 0.12, y, 0.035), 0.04, 0.03, mirror=True)
    return s


@animal
def chick():
    a = Animal(yaw=28, pitch=8)
    f = bird(a, '#ffd43a', body=(0.5, 0.5, 0.48), head=0.5, up=1.24, hair=0.1, lie=0.5, spread=0.5)
    f.dab((0.3, 0, 0.6), (0.4, 0.45, 0.4), '#ffe884', soft=0.4)
    f.ball((-0.14, 0.5, 0.74), (0.26, 0.09, 0.19), '#f7bd22', mirror=True, turn=(-10, 20, 0), k=0.03)
    f.tube([(0.06, 0, 1.68), (0.0, 0, 1.84), (0.1, 0, 1.92)], [0.05, 0.03, 0.015])
    f.longer((0.6, 0, 1.24), (0.24, 0.45, 0.4), 0.45)
    b = a.gloss('#f5812a')
    b.ball((0.62, 0, 1.19), (0.17, 0.12, 0.05), turn=(0, -6, 0))
    b.ball((0.6, 0, 1.13), (0.12, 0.09, 0.04), turn=(0, 8, 0))
    feet(a, '#f5812a')
    c = a.skin('#ff9f5a')
    c.ball((0.49, 0.32, 1.13), (0.03, 0.07, 0.05), mirror=True)
    a.eyes((0.5, 0.23, 1.34), 0.09)
    return a


@animal
def rooster():
    a = Animal(yaw=48, pitch=8)
    f = a.fur('#b8481c', hair=0.08, lie=1.1, spread=0.2)
    f.ball((-0.2, 0, 0.72), (0.5, 0.4, 0.4), '#8a2f14')
    f.limb((0.08, 0, 0.86), (0.28, 0, 1.3), 0.3, 0.22, '#f2a02c', k=0.12)
    f.ball((0.32, 0, 1.44), (0.27, 0.26, 0.27), '#e8791f', k=0.08)
    f.dab((0.2, 0, 0.62), (0.32, 0.42, 0.26), '#1d4a3c', soft=0.3)
    t = a.fur('#12594a', hair=0.09, lie=1.3, spread=0.15)
    for i, (x, z, y) in enumerate(((-1.12, 1.42, 0), (-1.26, 1.16, 0.08), (-1.24, 0.9, 0.12), (-0.9, 1.56, 0.06))):
        t.tube([(-0.5, y, 0.86), (-0.84, y * 1.2, 1.24 - i * 0.05), (x, y * 2, z), (x - 0.12, y * 2, z - 0.28)], [0.12, 0.11, 0.1, 0.03],
               '#12594a' if i % 2 else '#1f3f7a', mirror=y > 0, k=0.02)
    w = a.fur('#d9691f', hair=0.07, lie=1.3, spread=0.15)
    w.ball((-0.24, 0.38, 0.76), (0.36, 0.08, 0.22), mirror=True, turn=(-4, 14, 0))
    w.dab((-0.44, 0.44, 0.68), (0.18, 0.2, 0.12), '#1f3f7a', soft=0.2, mirror=True)
    r = a.gloss('#e3211f')
    for x, z, q in ((0.5, 1.72, 0.1), (0.35, 1.8, 0.13), (0.18, 1.75, 0.12), (0.04, 1.62, 0.09)):
        r.ball((x, 0, z), (q * 0.8, 0.05, q * 1.3), k=0.06)
    r.ball((0.52, 0.06, 1.18), (0.07, 0.06, 0.13), mirror=True)
    r.ball((0.48, 0.2, 1.42), (0.12, 0.07, 0.12), mirror=True)
    b = a.gloss('#f7c14a')
    b.limb((0.54, 0, 1.42), (0.78, 0, 1.36), 0.085, 0.02)
    feet(a, '#f0b030', x=-0.12, top=0.4)
    a.eyes((0.51, 0.175, 1.53), 0.065, iris='#ffb52e')
    return a


@animal
def parrot():
    a = Animal(yaw=40, pitch=6)
    f = bird(a, '#e42a26', body=(0.42, 0.42, 0.58), head=0.42, up=1.42)
    f.tube([(-0.3, 0, 0.42), (-0.62, 0, 0.02), (-0.86, 0, -0.3)], [0.2, 0.12, 0.06], '#d3211f')
    w = a.fur('#2456c9', hair=0.08, lie=1.4, spread=0.12)
    w.ball((-0.2, 0.42, 0.74), (0.24, 0.09, 0.5), mirror=True, turn=(-8, -26, 0))
    w.dab((-0.08, 0.46, 1.08), (0.3, 0.2, 0.17), '#e42a26', soft=0.15, mirror=True)
    w.dab((-0.13, 0.48, 0.86), (0.3, 0.2, 0.13), '#ffcf2e', soft=0.2, mirror=True)
    face = a.skin('#fff6ee')
    face.ball((0.31, 0.245, 1.42), (0.15, 0.12, 0.17), mirror=True)
    b = a.gloss('#f3e4c4')
    b.tube([(0.46, 0, 1.5), (0.7, 0, 1.44), (0.74, 0, 1.2)], [0.13, 0.11, 0.025])
    lo = a.gloss('#2a2320')
    lo.tube([(0.46, 0, 1.28), (0.6, 0, 1.2)], [0.1, 0.05])
    s = a.skin('#6f6a70')
    for t in (-0.09, 0.0, 0.09):
        s.limb((0.12, 0.2 + t, 0.2), (0.24, 0.2 + t, 0.1), 0.05, 0.045, mirror=True)
    p = a.skin('#8a5a34')
    p.limb((0.16, -0.75, 0.05), (0.16, 0.75, 0.05), 0.075)
    a.eyes((0.41, 0.29, 1.49), 0.068)
    return a


@animal
def penguin():
    a = Animal(yaw=22, pitch=6)
    f = bird(a, '#262b3a', body=(0.48, 0.52, 0.66), head=0.46, up=1.4, hair=0.045)
    f.dab((0.36, 0, 0.66), (0.42, 0.42, 0.6), '#ffffff', soft=0.1)
    f.dab((0.5, 0.17, 1.38), (0.26, 0.22, 0.24), '#ffffff', soft=0.12, mirror=True)
    f.dab((0.36, 0, 1.06), (0.2, 0.36, 0.1), '#ffc93c', soft=0.5)
    f.ball((-0.08, 0.56, 0.78), (0.16, 0.07, 0.42), mirror=True, turn=(0, 0, 18), k=0.05)
    b = a.gloss('#f79a24')
    b.limb((0.5, 0, 1.33), (0.76, 0, 1.28), 0.09, 0.03)
    s = a.skin('#f79a24')
    for t in (-0.1, 0, 0.1):
        s.limb((0.2, 0.24, 0.07), (0.46, 0.25 + t, 0.05), 0.08, 0.06, mirror=True)
    a.eyes((0.485, 0.19, 1.46), 0.08)
    return a


@animal
def seagull():
    a = Animal(yaw=46, pitch=8)
    f = a.fur('#ffffff', hair=0.05, lie=1.1, spread=0.15)
    f.ball((-0.2, 0, 0.74), (0.6, 0.4, 0.38))
    f.limb((-0.6, 0, 0.8), (-1.02, 0, 0.84), 0.18, 0.08, k=0.12)
    f.limb((0.16, 0, 0.9), (0.28, 0, 1.24), 0.24, 0.22, k=0.12)
    f.ball((0.3, 0, 1.4), (0.35, 0.32, 0.32), k=0.1)
    w = a.fur('#9aa7b8', hair=0.06, lie=1.4, spread=0.12)
    w.ball((-0.36, 0.36, 0.82), (0.56, 0.08, 0.24), mirror=True, turn=(-6, 6, 0))
    w.limb((-0.7, 0.36, 0.8), (-1.16, 0.2, 0.84), 0.09, 0.03, '#22252c', mirror=True)
    b = a.gloss('#f9b81f')
    b.tube([(0.58, 0, 1.36), (0.84, 0, 1.34), (0.96, 0, 1.25)], [0.09, 0.07, 0.025])
    b.dab((0.88, 0, 1.24), (0.08, 0.1, 0.06), '#e0342a', soft=0.3)
    feet(a, '#f2a43a', x=-0.1, top=0.44)
    a.eyes((0.51, 0.22, 1.49), 0.07, iris='#f2d24a')
    return a


@animal
def owl():
    a = Animal(yaw=16, pitch=6)
    f = bird(a, '#8a5a34', '#f0dcb8', body=(0.48, 0.54, 0.64), head=0.52, up=1.36, hair=0.075)
    f.limb((0.12, 0.3, 1.7), (0.1, 0.44, 1.98), 0.13, 0.03, '#6b4124', mirror=True)
    f.dab((0.5, 0.2, 1.42), (0.3, 0.25, 0.27), '#f7e8cc', soft=0.12, mirror=True)
    f.dab((0.5, 0, 1.68), (0.3, 0.1, 0.24), '#8a5a34', soft=0.3)

    def flecks(p, n):
        row = np.round(p[:, 2] / 0.13)
        return smooth(np.cos(p[:, 1] * 30 + row * 3.14159), 0.4, 0.7) * smooth(np.cos(p[:, 2] / 0.13 * 6.2832), 0.1, 0.5) * smooth(p[:, 0], 0.15, 0.25) * smooth(p[:, 2], 1.02, 0.95)

    f.paint(flecks, '#8a5a34')
    w = a.fur('#6b4124', hair=0.08, lie=1.3, spread=0.15)
    w.ball((-0.08, 0.52, 0.74), (0.26, 0.09, 0.46), mirror=True, turn=(-6, -8, 6))
    b = a.gloss('#f2ab2e')
    b.tube([(0.56, 0, 1.36), (0.66, 0, 1.3), (0.65, 0, 1.2)], [0.075, 0.06, 0.02])
    feet(a, '#f2ab2e', x=0.16, top=0.16)
    a.eyes((0.5, 0.2, 1.43), 0.165, iris='#ffb21f', look=(1, 0.02, 0.0))
    return a


# ---------------------------------------------------------------- small furry ones
def sitter(a, color, belly=None, hair=0.08, head=0.47, up=1.26, body=(0.42, 0.44, 0.5), **k):
    """Sitting upright: round belly, hind feet forward, hands in front."""
    f = a.fur(color, hair=hair, **k)
    f.ball((-0.12, 0, 0.56), body)
    f.ball((0.12, 0, up), (head * 0.98, head, head * 0.94), k=0.1)
    f.ball((-0.02, 0.33, 0.34), (0.34, 0.2, 0.3), mirror=True, k=0.06)
    f.limb((0.12, 0.32, 0.1), (0.42, 0.34, 0.09), 0.1, 0.1, mirror=True)
    if belly:
        f.dab((0.26, 0, 0.56), (0.3, 0.3, 0.42), belly, soft=0.2)
    f.longer((0.55, 0, up - 0.05), (0.28, 0.4, 0.4), 0.45)
    return f


@animal
def mouse():
    a = Animal(yaw=28, pitch=8)
    f = sitter(a, '#a3a5b0', '#eceaf0', hair=0.06, up=1.2)
    f.limb((0.45, 0, 1.12), (0.7, 0, 1.08), 0.24, 0.1, '#c4c5ce', k=0.12)
    f.limb((0.12, 0.34, 0.78), (0.4, 0.15, 0.74), 0.1, 0.075, mirror=True)
    e = a.fur('#a3a5b0', hair=0.035)
    e.ball((0.02, 0.46, 1.62), (0.07, 0.32, 0.32), mirror=True, turn=(16, 0, 0))
    i = a.skin('#f7b3bf')
    i.ball((0.075, 0.45, 1.61), (0.045, 0.24, 0.24), mirror=True, turn=(16, 0, 0))
    t = a.skin('#f2a3ad')
    t.tube([(-0.5, 0, 0.2), (-0.8, -0.2, 0.1), (-0.76, -0.62, 0.12), (-0.4, -0.78, 0.3), (-0.42, -0.82, 0.58)], [0.05, 0.045, 0.04, 0.035, 0.025])
    a.eyes((0.5, 0.22, 1.3), 0.085)
    nose(a, (0.8, 0, 1.1), (0.055, 0.065, 0.05), '#f07f92')
    mouth(a, (0.715, 0, 0.99), 0.08)
    return a


@animal
def squirrel():
    a = Animal(yaw=42, pitch=8)
    f = sitter(a, '#e0672a', '#fbe8cf', hair=0.07, up=1.18, head=0.42)
    f.ball((0.46, 0, 1.08), (0.17, 0.16, 0.13), '#fbe8cf', k=0.08)
    f.limb((0.02, 0.24, 1.5), (-0.02, 0.32, 1.76), 0.1, 0.03, mirror=True)
    f.limb((0.12, 0.33, 0.78), (0.44, 0.12, 0.72), 0.1, 0.075, mirror=True)
    t = a.fur('#e8742c', hair=0.17, lie=0.5)
    t.tube([(-0.5, 0, 0.2), (-0.92, 0, 0.5), (-0.9, 0, 1.1), (-0.72, 0, 1.55), (-1.02, 0, 1.76)], [0.12, 0.24, 0.29, 0.27, 0.14])
    t.dab((-1.1, 0, 1.0), (0.22, 0.4, 0.8), '#ffc98a', soft=0.4)
    n = a.gloss('#8a5426')
    n.ball((0.52, 0, 0.7), (0.12, 0.13, 0.14))
    c = a.skin('#5d3517')
    c.ball((0.52, 0, 0.8), (0.14, 0.15, 0.08))
    a.eyes((0.45, 0.2, 1.27), 0.085)
    nose(a, (0.625, 0, 1.13), (0.05, 0.06, 0.045))
    mouth(a, (0.6, 0, 1.03), 0.08)
    return a


@animal
def rabbit():
    a = Animal(yaw=26, pitch=6)
    f = sitter(a, '#cdb092', '#fff7ea', hair=0.075, up=1.08, head=0.44, body=(0.42, 0.42, 0.44))
    f.ball((0.52, 0.075, 0.96), (0.12, 0.12, 0.1), '#fffaf2', mirror=True, k=0.05)
    f.tube([(0.06, 0.18, 1.4), (0.0, 0.24, 1.76), (0.02, 0.27, 2.08)], [0.11, 0.14, 0.08], mirror=True)
    f.limb((0.12, 0.3, 0.66), (0.36, 0.14, 0.56), 0.1, 0.08, mirror=True)
    f.ball((-0.58, 0, 0.32), 0.17, '#ffffff')
    f.dab((0.44, 0.34, 0.08), (0.16, 0.16, 0.14), '#fff7ea', mirror=True)
    i = a.skin('#f6b1b8')
    i.tube([(0.14, 0.19, 1.48), (0.12, 0.24, 1.76), (0.1, 0.265, 2.0)], [0.04, 0.065, 0.03], mirror=True)
    a.eyes((0.46, 0.22, 1.17), 0.092, iris='#5b3420')
    nose(a, (0.63, 0, 1.03), (0.045, 0.06, 0.04), '#ef8895')
    mouth(a, (0.605, 0, 0.94), 0.07)
    return a


@animal
def hedgehog():
    a = Animal(yaw=40, pitch=10)
    f = a.fur('#e9c9a0', hair=0.045)
    f.ball((0.1, 0, 0.56), (0.62, 0.5, 0.46))
    f.limb((0.4, 0, 0.6), (0.86, 0, 0.54), 0.32, 0.1, k=0.14)
    for x in (0.34, -0.36):
        f.limb((x, 0.28, 0.3), (x + 0.06, 0.3, 0.08), 0.12, 0.1, '#c79e74', mirror=True)
    f.ball((0.26, 0.42, 0.94), (0.06, 0.13, 0.13), '#c79e74', mirror=True)
    # spines: thick, stiff hairs
    s = a.fur('#5a3c28', hair=0.34, density=0.16, lie=0.45, spread=0.12, thick=3.4)
    s.ball((-0.24, 0, 0.72), (0.66, 0.6, 0.56))
    s.paint(lambda p, n: 0.6 * smooth(np.sin(p[:, 0] * 91) * np.sin(p[:, 1] * 83) * np.sin(p[:, 2] * 97), 0.05, 0.2), '#d9b98c')
    a.eyes((0.62, 0.21, 0.76), 0.082)
    nose(a, (0.97, 0, 0.57), (0.075, 0.085, 0.07))
    mouth(a, (0.86, 0, 0.44), 0.09)
    c = a.skin('#f0a08a')
    c.ball((0.66, 0.27, 0.6), (0.04, 0.05, 0.045), mirror=True)
    return a


@animal
def monkey():
    a = Animal(yaw=24, pitch=6)
    f = sitter(a, '#7a4a2a', '#e8bd8c', hair=0.075, up=1.28, head=0.46)
    f.tube([(-0.5, 0, 0.2), (-0.8, -0.3, 0.3), (-0.72, -0.72, 0.7), (-0.6, -0.86, 1.1), (-0.6, -0.66, 1.26), (-0.6, -0.56, 1.1)],
           [0.07, 0.065, 0.06, 0.06, 0.055, 0.05])
    f.tube([(0.02, 0.4, 0.86), (0.2, 0.56, 0.6), (0.42, 0.4, 0.4)], [0.12, 0.1, 0.09], mirror=True)
    s = a.skin('#f0c79a')
    s.ball((0.4, 0.15, 1.38), (0.17, 0.18, 0.2), mirror=True, k=0.06)
    s.ball((0.48, 0, 1.12), (0.2, 0.27, 0.19), k=0.08)
    s.ball((0.12, 0.52, 1.3), (0.07, 0.16, 0.18), mirror=True)
    s.ball((0.5, 0.36, 0.38), (0.09, 0.1, 0.08), mirror=True)
    s.ball((0.54, 0.35, 0.1), (0.1, 0.12, 0.09), mirror=True)
    s.dab((0.18, 0.53, 1.3), (0.09, 0.09, 0.11), '#d99a72', soft=0.3, mirror=True)
    a.eyes((0.535, 0.16, 1.4), 0.082)
    nose(a, (0.675, 0, 1.2), (0.03, 0.055, 0.03), '#6b3b22')
    m = a.gloss('#6b2a1c', step=0.01)
    m.tube([(0.675, 0, 1.03), (0.65, 0.11, 1.05), (0.58, 0.2, 1.12)], [0.02, 0.02, 0.012], mirror=True)
    return a


@animal
def kangaroo():
    a = Animal(yaw=46, pitch=6)
    f = a.fur('#dba06a', hair=0.055)
    f.ball((-0.24, 0, 0.62), (0.42, 0.36, 0.46))
    f.limb((-0.12, 0, 0.8), (0.06, 0, 1.2), 0.3, 0.2, k=0.12)
    f.ball((0.16, 0, 1.46), (0.3, 0.27, 0.27), k=0.1)
    f.limb((0.3, 0, 1.4), (0.56, 0, 1.34), 0.19, 0.12, k=0.08)
    f.tube([(0.02, 0.14, 1.66), (-0.04, 0.22, 1.92), (-0.02, 0.25, 2.14)], [0.08, 0.11, 0.04], mirror=True)
    f.ball((-0.2, 0.33, 0.42), (0.34, 0.16, 0.32), mirror=True, k=0.06)
    f.limb((-0.24, 0.34, 0.09), (0.44, 0.36, 0.08), 0.1, 0.085, mirror=True)
    f.tube([(-0.5, 0, 0.4), (-0.92, 0, 0.14), (-1.4, 0, 0.12)], [0.22, 0.13, 0.05])
    f.tube([(0.06, 0.25, 1.04), (0.28, 0.27, 0.86), (0.4, 0.2, 0.96)], [0.09, 0.07, 0.06], mirror=True)
    f.dab((0.16, 0, 0.7), (0.24, 0.27, 0.5), '#f6dfbe', soft=0.2)
    f.dab((0.52, 0, 1.24), (0.24, 0.2, 0.1), '#f6dfbe', soft=0.3)
    f.dab((0.5, 0.36, 0.06), (0.16, 0.2, 0.12), '#6d4327', soft=0.4, mirror=True)
    p = a.fur('#ecc497', hair=0.04)
    p.ball((0.12, 0, 0.48), (0.17, 0.25, 0.2))
    j = a.fur('#dba06a', hair=0.04)
    j.ball((0.24, 0, 0.78), (0.14, 0.13, 0.13))
    j.limb((0.18, 0.07, 0.88), (0.15, 0.11, 1.02), 0.045, 0.025, mirror=True)
    a.eyes((0.345, 0.085, 0.81), 0.034)
    nose(a, (0.385, 0, 0.77), (0.02, 0.03, 0.02))
    i = a.skin('#f2b49c')
    i.tube([(0.06, 0.165, 1.72), (0.05, 0.225, 1.92), (0.03, 0.25, 2.06)], [0.03, 0.05, 0.02], mirror=True)
    a.eyes((0.37, 0.2, 1.52), 0.082)
    nose(a, (0.67, 0, 1.38), (0.045, 0.07, 0.05))
    mouth(a, (0.655, 0, 1.26), 0.07)
    return a


@animal
def gorilla():
    a = Animal(yaw=26, pitch=6)
    f = a.fur('#34363f', hair=0.09)
    f.ball((-0.22, 0, 0.76), (0.5, 0.56, 0.56))
    f.ball((0.14, 0, 1.36), (0.42, 0.42, 0.44), k=0.12)
    f.ball((0.06, 0, 1.7), (0.3, 0.24, 0.2), k=0.12)
    f.tube([(-0.02, 0.5, 1.04), (0.22, 0.66, 0.6), (0.36, 0.54, 0.16)], [0.24, 0.2, 0.17], mirror=True)
    f.limb((-0.3, 0.32, 0.4), (-0.06, 0.36, 0.12), 0.24, 0.16, mirror=True)
    s = a.skin('#7b7480')
    s.ball((0.42, 0.13, 1.46), (0.15, 0.17, 0.14), mirror=True, k=0.06)
    s.ball((0.5, 0, 1.18), (0.2, 0.28, 0.19), k=0.08)
    s.limb((0.5, -0.2, 1.58), (0.5, 0.2, 1.58), 0.075, k=0.05)
    s.ball((0.12, 0.45, 1.4), (0.05, 0.09, 0.12), mirror=True)
    s.ball((0.28, 0, 0.86), (0.05, 0.3, 0.2), k=0.02)
    for t in (-0.12, 0, 0.12):
        s.limb((0.42, 0.52 + t, 0.1), (0.54, 0.5 + t, 0.06), 0.07, 0.06, mirror=True)
    f.dab((0.2, 0, 0.8), (0.3, 0.36, 0.28), '#565a66', soft=0.4)
    a.eyes((0.57, 0.155, 1.45), 0.085, iris='#8a4b22')
    n = a.gloss('#1d1b20')
    n.ball((0.66, 0.065, 1.27), (0.035, 0.05, 0.04), mirror=True)
    m = a.gloss('#1d1b20', step=0.01)
    m.tube([(0.705, 0, 1.1), (0.68, 0.12, 1.1), (0.6, 0.22, 1.13)], [0.018, 0.018, 0.012], mirror=True)
    return a


# ---------------------------------------------------------------- four legs
@animal
def fox():
    a = Animal(yaw=34, pitch=10)
    f = beast(a, '#ee6f1f', '#fff6ea', leg=0.12, paw='#2f1c18', head=0.46)
    f.limb((0.7, 0, 1.18), (1.0, 0, 1.1), 0.2, 0.08, '#fffaf2', k=0.1)
    f.dab((0.72, 0.32, 1.08), (0.3, 0.2, 0.2), '#fffaf2', soft=0.25, mirror=True)
    f.dab((0.95, 0, 1.24), (0.24, 0.09, 0.09), '#ee6f1f', soft=0.4)
    f.limb((0.34, 0.27, 1.62), (0.3, 0.36, 1.94), 0.17, 0.03, mirror=True)
    f.dab((0.28, 0.37, 1.93), (0.2, 0.14, 0.13), '#2f1c18', soft=0.2, mirror=True)
    i = a.fur('#fbe3cd', hair=0.05)
    i.limb((0.44, 0.28, 1.64), (0.36, 0.345, 1.82), 0.08, 0.02, mirror=True)
    t = a.fur('#ee6f1f', hair=0.15, lie=0.6)
    t.tube([(-0.78, 0, 0.74), (-1.06, 0, 0.72), (-1.3, 0, 1.0), (-1.26, 0, 1.36)], [0.12, 0.22, 0.25, 0.1])
    t.dab((-1.28, 0, 1.4), (0.3, 0.3, 0.26), '#fffaf2', soft=0.2)
    a.eyes((0.78, 0.2, 1.35), 0.095, iris='#8a4b1c')
    nose(a, (1.06, 0, 1.13), (0.06, 0.07, 0.055))
    return a


@animal
def lion():
    a = Animal(yaw=26, pitch=8)
    f = beast(a, '#f2ba58', '#f8dda6', head=0.44)
    f.ball((0.76, 0.11, 1.1), (0.16, 0.16, 0.13), '#fdf0d2', mirror=True)
    f.dab((0.78, 0, 0.98), (0.2, 0.18, 0.1), '#fdf0d2', soft=0.3)
    f.tube([(-0.78, 0, 0.8), (-1.08, 0, 0.8), (-1.2, 0, 1.12)], [0.07, 0.055, 0.05])
    m = a.fur('#b85c1e', hair=0.24, lie=0.5, spread=0.4)
    for i in range(12):
        t = i / 12 * 6.2832
        m.ball((0.24, 0.42 * np.cos(t), 1.28 + 0.42 * np.sin(t)), (0.26, 0.2, 0.2), '#b85c1e' if i % 2 else '#9a4818', k=0.1)
    m.longer((0.62, 0, 1.28), (0.24, 0.42, 0.42), 0.2)
    m.ball((-1.2, 0, 1.24), (0.1, 0.1, 0.12), k=0.01)
    e = a.fur('#e6ab4e', hair=0.05)
    e.ball((0.4, 0.4, 1.72), (0.08, 0.15, 0.15), mirror=True)
    e.dab((0.48, 0.4, 1.71), (0.06, 0.09, 0.09), '#8a3f14', soft=0.3, mirror=True)
    a.eyes((0.765, 0.18, 1.36), 0.092, iris='#c9821c')
    nose(a, (0.915, 0, 1.2), (0.06, 0.1, 0.065), '#7a3b2c')
    mouth(a, (0.91, 0, 1.06))
    return a


@animal
def bear():
    a = Animal(yaw=30, pitch=8)
    f = beast(a, '#8a5430', leg=0.19, hair=0.1, head=0.5)
    f.ball((0.34, 0.36, 1.7), (0.1, 0.16, 0.16), mirror=True, k=0.04)
    f.dab((0.45, 0.36, 1.7), (0.07, 0.09, 0.09), '#d9a878', soft=0.3, mirror=True)
    f.ball((0.84, 0, 1.12), (0.2, 0.22, 0.17), '#d9a878', k=0.06)
    f.ball((-0.86, 0, 0.86), 0.12)
    f.dab((0.2, 0, 0.0), (1.2, 0.8, 0.26), '#6d3f22', soft=0.5)
    a.eyes((0.81, 0.21, 1.36), 0.095)
    nose(a, (1.02, 0, 1.2), (0.065, 0.1, 0.065))
    mouth(a, (1.035, 0, 1.06))
    return a


@animal
def sheep():
    a = Animal(yaw=32, pitch=8)
    w = a.fur('#fffaf0', hair=0.075, curl=0.4, lie=0.2, spread=0.6, density=1.5)
    rng = np.random.default_rng(3)
    w.ball((-0.28, 0, 0.82), (0.56, 0.44, 0.44))
    for i in range(46):
        d = rng.normal(size=3)
        d /= np.linalg.norm(d)
        w.ball(np.array([-0.28, 0, 0.82]) + d * [0.56, 0.45, 0.43], 0.15, k=0.03)
    for y, z in ((0, 1.72), (0.18, 1.68), (-0.18, 1.68), (0.09, 1.78), (-0.09, 1.78), (0, 1.62)):
        w.ball((0.36, y, z), 0.15, k=0.03)
    f = a.fur('#4a4148', hair=0.03)
    f.ball((0.46, 0, 1.34), (0.34, 0.32, 0.38))
    f.ball((0.66, 0, 1.18), (0.22, 0.22, 0.2), k=0.1)
    f.ball((0.34, 0.46, 1.42), (0.09, 0.22, 0.1), mirror=True, turn=(0, 0, -22), k=0.03)
    for x in (0.06, -0.6):
        f.limb((x, 0.22, 0.5), (x, 0.23, 0.08), 0.1, 0.095, mirror=True)
    a.eyes((0.7, 0.18, 1.42), 0.09, white=True, look=(1, 0.05, 0))
    n = a.gloss('#e8a0a0')
    n.ball((0.875, 0, 1.22), (0.035, 0.06, 0.035))
    m = a.gloss('#e8c0b8', step=0.008)
    m.tube([(0.87, 0, 1.1), (0.85, 0.06, 1.09), (0.8, 0.12, 1.12)], [0.012, 0.012, 0.008], mirror=True)
    return a


def hoofed(a, color, legc=None, hoof='#4a3a34', head=(0.62, 0, 1.36), leg=0.1, top=0.62, hair=0.05, **k):
    """Longer legs with hooves, a neck and a long face."""
    f = a.fur(color, hair=hair, **k)
    f.ball((-0.26, 0, top + 0.2), (0.6, 0.38, 0.38))
    for x in (0.14, -0.62):
        f.limb((x, 0.2, top), (x, 0.2, 0.14), leg * 1.25, leg, legc or color, mirror=True)
    h = np.array(head, float)
    f.limb((0.16, 0, top + 0.3), h - [0.12, 0, 0.08], 0.26, 0.24, k=0.14)
    f.ball(h, (0.34, 0.31, 0.32), k=0.1)
    g = a.gloss(hoof)
    for x in (0.14, -0.62):
        g.limb((x, 0.2, 0.05), (x, 0.2, 0.1), leg * 1.25, leg * 1.1, mirror=True)
    return f


@animal
def cow():
    a = Animal(yaw=32, pitch=8)
    f = hoofed(a, '#fffdf8', leg=0.13, head=(0.5, 0, 1.34))
    f.ball((0.5, 0, 1.36), (0.4, 0.38, 0.4), k=0.08)
    for at, r in (((-0.45, 0.3, 0.95), (0.27, 0.3, 0.24)), ((0.05, -0.3, 0.9), (0.22, 0.3, 0.26)), ((-0.62, -0.3, 0.8), (0.2, 0.3, 0.24)),
                  ((0.5, -0.34, 1.52), (0.3, 0.26, 0.3)), ((0.14, 0.2, 0.36), (0.18, 0.2, 0.13)), ((-0.1, 0.1, 1.2), (0.2, 0.2, 0.16))):
        f.dab(at, r, '#2c2526', soft=0.1)
    f.ball((0.36, 0.52, 1.5), (0.08, 0.21, 0.11), '#2c2526', mirror=True, turn=(0, 0, -14), k=0.03)
    f.tube([(-0.84, 0, 0.98), (-1.02, 0, 0.8), (-1.04, 0, 0.5)], [0.05, 0.035, 0.035])
    t = a.fur('#2c2526', hair=0.12)
    t.ball((-1.04, 0, 0.42), (0.07, 0.07, 0.1))
    s = a.skin('#f5a9ae')
    s.ball((0.82, 0, 1.13), (0.21, 0.29, 0.19))
    s.ball((-0.38, 0, 0.5), (0.17, 0.17, 0.14))
    n = a.gloss('#b0585f')
    n.ball((1.0, 0.11, 1.18), (0.025, 0.04, 0.05), mirror=True)
    m = a.gloss('#8a3c44', step=0.01)
    m.tube([(1.0, 0, 1.05), (0.98, 0.1, 1.05), (0.9, 0.2, 1.09)], [0.014, 0.014, 0.01], mirror=True)
    h = a.gloss('#f0dcb4')
    h.tube([(0.4, 0.2, 1.7), (0.38, 0.32, 1.8), (0.4, 0.34, 1.96)], [0.075, 0.06, 0.02], mirror=True)
    a.eyes((0.79, 0.22, 1.46), 0.085)
    return a


@animal
def zebra():
    a = Animal(yaw=36, pitch=8)
    f = hoofed(a, '#fffdf8', head=(0.5, 0, 1.42), leg=0.115)
    f.ball((0.5, 0, 1.42), (0.38, 0.33, 0.36), k=0.08)
    f.limb((0.64, 0, 1.3), (0.92, 0, 1.18), 0.25, 0.19, k=0.08)
    f.limb((0.34, 0.22, 1.7), (0.3, 0.3, 1.94), 0.1, 0.045, mirror=True)

    def stripes(p, n):
        x, y, z = p[:, 0], np.abs(p[:, 1]), p[:, 2]
        body = np.sin((x + 0.12 * np.sin(z * 5)) * 27) * smooth(x, 0.22, 0.1)
        legs = np.sin(z * 34) * smooth(z, 0.55, 0.48)
        neck = np.sin((z * 0.8 - x * 0.7) * 30) * smooth(x, 0.12, 0.24) * smooth(z, 0.7, 0.85)
        on_body = smooth(z, 0.45, 0.58) * smooth(x, 0.25, 0.15)
        s = np.where(z < 0.52, legs, np.where(x < 0.2, body * on_body, neck))
        return smooth(s, 0.0, 0.3) * smooth(x - z * 0.3, 0.42, 0.34)

    f.paint(stripes, '#26232b')
    f.dab((0.98, 0, 1.12), (0.2, 0.3, 0.22), '#3a343c', soft=0.3)
    m = a.fur('#26232b', hair=0.16, lie=0.1, spread=0.15)
    m.tube([(0.56, 0, 1.76), (0.3, 0, 1.76), (0.1, 0, 1.5), (-0.02, 0, 1.2)], [0.05, 0.07, 0.07, 0.05])
    m.ball((-1.0, 0, 0.6), (0.06, 0.06, 0.12), k=0.01)
    t = a.fur('#fffdf8', hair=0.03)
    t.tube([(-0.82, 0, 0.98), (-0.98, 0, 0.86), (-1.0, 0, 0.66)], [0.045, 0.035, 0.035])
    a.eyes((0.74, 0.24, 1.48), 0.082)
    n = a.gloss('#120e12')
    n.ball((1.09, 0.09, 1.22), (0.025, 0.035, 0.03), mirror=True)
    mm = a.gloss('#120e12', step=0.008)
    mm.tube([(1.09, 0, 1.1), (1.07, 0.08, 1.1), (1.0, 0.15, 1.13)], [0.012, 0.012, 0.008], mirror=True)
    return a


@animal
def giraffe():
    a = Animal(yaw=34, pitch=6)
    f = a.fur('#f3c65f', hair=0.04)
    f.ball((-0.3, 0, 0.72), (0.44, 0.34, 0.34))
    for x in (-0.02, -0.56):
        f.limb((x, 0.18, 0.6), (x, 0.18, 0.12), 0.12, 0.095, mirror=True)
    f.limb((-0.02, 0, 0.8), (0.24, 0, 1.6), 0.22, 0.17, k=0.12)
    f.ball((0.32, 0, 1.78), (0.32, 0.3, 0.3), k=0.08)
    f.limb((0.46, 0, 1.7), (0.7, 0, 1.6), 0.21, 0.16, '#fbe6b4', k=0.08)
    f.ball((0.18, 0.38, 1.84), (0.08, 0.2, 0.09), mirror=True, turn=(0, 0, 16), k=0.03)
    f.limb((0.24, 0.12, 2.02), (0.22, 0.14, 2.2), 0.05, 0.045, mirror=True)
    rng = np.random.default_rng(5)
    seeds = rng.uniform((-0.8, -0.45, 0.35), (0.45, 0.45, 1.75), (260, 3))
    seeds = seeds[::1]
    near = [seeds[0]]
    for q in seeds:
        if min(np.linalg.norm(q - r) for r in near) > 0.215:
            near.append(q)
    near = np.array(near)

    def patches(p, n):
        d = np.sort(np.linalg.norm(p[:, None] - near[None], axis=2), axis=1)
        return smooth(d[:, 1] - d[:, 0], 0.035, 0.06) * smooth(p[:, 0] + (p[:, 2] - 1.6) * 0.4, 0.34, 0.26) * smooth(p[:, 2], 0.3, 0.4)

    f.paint(patches, '#a85a22')
    f.dab((-0.2, 0, 0.4), (0.4, 0.2, 0.12), '#fbe6b4', soft=0.4)
    m = a.fur('#8a4218', hair=0.09, lie=0.2)
    m.tube([(0.14, 0, 1.96), (0.04, 0, 1.6), (-0.18, 0, 1.0)], [0.04, 0.05, 0.04])
    m.ball((0.22, 0.142, 2.23), 0.05, mirror=True, k=0.01)
    m.longer((0.22, 0, 2.23), (0.2, 0.25, 0.1), 0.4)
    m.ball((-0.86, 0, 0.42), (0.05, 0.05, 0.09), k=0.01)
    t = a.fur('#f3c65f', hair=0.03)
    t.tube([(-0.7, 0, 0.84), (-0.84, 0, 0.7), (-0.86, 0, 0.48)], [0.04, 0.03, 0.03])
    g = a.gloss('#6b4326')
    for x in (-0.02, -0.56):
        g.limb((x, 0.18, 0.05), (x, 0.18, 0.09), 0.115, 0.105, mirror=True)
    n = a.gloss('#7a4a2a')
    n.ball((0.85, 0.075, 1.64), (0.02, 0.03, 0.025), mirror=True)
    mouth(a, (0.835, 0, 1.52), 0.07, '#7a4a2a')
    a.eyes((0.52, 0.225, 1.84), 0.08)
    return a


@animal
def camel():
    a = Animal(yaw=56, pitch=8)
    f = a.fur('#e8b874', hair=0.055)
    f.ball((-0.36, 0, 0.84), (0.62, 0.36, 0.34))
    f.ball((-0.08, 0, 1.2), (0.21, 0.2, 0.27), '#d9a054', k=0.12)
    f.ball((-0.66, 0, 1.2), (0.21, 0.2, 0.27), '#d9a054', k=0.12)
    for x in (0.0, -0.76):
        f.limb((x, 0.2, 0.7), (x, 0.2, 0.09), 0.12, 0.085, mirror=True)
        f.ball((x + 0.03, 0.2, 0.06), (0.14, 0.12, 0.07), '#b07a3c', mirror=True, k=0.04)
    f.tube([(0.1, 0, 0.86), (0.42, 0, 0.78), (0.58, 0, 1.08), (0.6, 0, 1.42)], [0.24, 0.2, 0.17, 0.18], k=0.1)
    f.ball((0.66, 0, 1.56), (0.3, 0.26, 0.26), k=0.08)
    f.limb((0.8, 0, 1.5), (1.04, 0, 1.42), 0.19, 0.16, '#f7dcae', k=0.07)
    f.ball((0.48, 0.24, 1.76), (0.06, 0.1, 0.1), mirror=True, k=0.03)
    t = a.fur('#a8702f', hair=0.13)
    t.ball((0.52, 0, 1.8), (0.13, 0.12, 0.07))
    t.ball((0.44, 0, 0.62), (0.12, 0.1, 0.1), k=0.02)
    t.ball((-0.08, 0, 1.42), (0.12, 0.11, 0.08), k=0.01)
    t.ball((-0.66, 0, 1.42), (0.12, 0.11, 0.08), k=0.01)
    t.ball((-1.08, 0, 0.6), (0.05, 0.05, 0.09), k=0.01)
    f.tube([(-0.94, 0, 0.92), (-1.06, 0, 0.82), (-1.08, 0, 0.64)], [0.05, 0.035, 0.035])
    a.eyes((0.86, 0.19, 1.62), 0.085)
    n = a.gloss('#6d4322')
    n.ball((1.185, 0.06, 1.47), (0.02, 0.035, 0.025), mirror=True)
    mouth(a, (1.185, 0, 1.33), 0.07, '#6d4322')
    return a


# ---------------------------------------------------------------- bare skin and scales
@animal
def hippo():
    a = Animal(yaw=28, pitch=10)
    s = a.skin('#9482a8')
    s.ball((-0.32, 0, 0.7), (0.64, 0.5, 0.46))
    s.ball((0.3, 0, 1.12), (0.42, 0.42, 0.4), k=0.14)
    s.ball((0.68, 0, 0.92), (0.34, 0.44, 0.3), '#b19fc0', k=0.12)
    s.ball((0.8, 0.2, 1.1), (0.13, 0.14, 0.12), '#b19fc0', mirror=True, k=0.08)
    s.ball((0.3, 0.2, 1.46), (0.13, 0.12, 0.12), mirror=True, k=0.08)
    s.ball((0.08, 0.34, 1.5), (0.06, 0.1, 0.12), mirror=True, k=0.03)
    s.dab((0.13, 0.35, 1.5), (0.06, 0.06, 0.08), '#f0a8b8', soft=0.3, mirror=True)
    for x in (0.1, -0.66):
        s.limb((x, 0.27, 0.45), (x + 0.02, 0.28, 0.14), 0.19, 0.17, mirror=True)
    s.dab((-0.2, 0, 0.3), (0.7, 0.4, 0.3), '#c9b3cc', soft=0.4)
    n = a.gloss('#4d3e60')
    n.ball((0.9, 0.2, 1.16), (0.03, 0.05, 0.045), mirror=True)
    m = a.gloss('#4d3e60', step=0.012)
    m.tube([(1.0, 0, 0.82), (0.93, 0.24, 0.82), (0.7, 0.42, 0.9)], [0.02, 0.02, 0.014], mirror=True)
    t = a.gloss('#fff8e8')
    t.ball((0.97, 0.15, 0.77), (0.04, 0.05, 0.07), mirror=True)
    c = a.gloss('#e6d6e6')
    for x in (0.28, -0.48):
        for y in (0.17, 0.29, 0.4):
            c.ball((x - abs(y - 0.28) * 0.3, y, 0.05), (0.03, 0.05, 0.045), mirror=True, k=0.001)
    a.eyes((0.42, 0.21, 1.47), 0.085, look=(1, 0.2, 0.1))
    return a


@animal
def seal():
    a = Animal(yaw=42, pitch=10)
    s = a.fur('#8f9bab', hair=0.025, lie=1.2, spread=0.1)
    s.tube([(-1.1, 0, 0.18), (-0.6, 0, 0.32), (-0.05, 0, 0.42), (0.3, 0, 0.78), (0.42, 0, 1.12)], [0.1, 0.27, 0.42, 0.38, 0.33], k=0.1)
    s.ball((0.46, 0, 1.24), (0.4, 0.4, 0.38), k=0.1)
    s.ball((-1.24, 0.17, 0.16), (0.24, 0.11, 0.05), mirror=True, turn=(-32, -14, 0), k=0.06)
    s.ball((0.16, 0.5, 0.14), (0.17, 0.32, 0.06), mirror=True, turn=(24, 0, 18), k=0.05)
    s.dab((0.5, 0, 0.6), (0.32, 0.36, 0.5), '#dfe5ea', soft=0.4)
    for x, y, z, r in ((-0.3, 0.2, 0.72, 0.09), (-0.5, -0.2, 0.55, 0.1), (-0.1, -0.28, 0.72, 0.08), (0.0, 0.3, 0.72, 0.07), (-0.7, 0.1, 0.5, 0.07), (-0.2, -0.38, 0.5, 0.07)):
        s.dab((x, y, z), r, '#66717f', soft=0.4)
    s.ball((0.8, 0.1, 1.12), (0.14, 0.14, 0.11), '#e8edf0', mirror=True, k=0.05)
    w = a.gloss('#4c545e', step=0.006)
    for z in (1.08, 1.14):
        w.tube([(0.86, 0.16, z), (0.9, 0.34, z + 0.02), (0.88, 0.48, z - 0.03)], [0.009, 0.007, 0.005], mirror=True)
    a.eyes((0.76, 0.21, 1.33), 0.115)
    nose(a, (0.93, 0, 1.2), (0.06, 0.09, 0.055))
    mouth(a, (0.93, 0, 1.08), 0.09)
    return a


@animal
def tortoise():
    a = Animal(yaw=42, pitch=14)
    s = a.skin('#8fb84a')
    s.limb((0.3, 0, 0.42), (0.7, 0, 0.78), 0.2, 0.2)
    s.ball((0.82, 0, 0.94), (0.34, 0.32, 0.31), k=0.1)
    for x in (0.36, -0.62):
        s.limb((x, 0.4, 0.34), (x + 0.08, 0.5, 0.12), 0.18, 0.16, mirror=True)
    s.limb((-0.86, 0, 0.3), (-1.08, 0, 0.18), 0.1, 0.03)
    s.dab((0.9, 0, 0.74), (0.4, 0.3, 0.14), '#d3dc8a', soft=0.4)
    c = np.array([-0.16, 0, 0.36])
    shell = a.gloss('#8a5a2c', step=0.016)
    shell.ball(c, (0.78, 0.68, 0.72))
    shell.ball((-0.16, 0, -0.24), (1.3, 1.3, 0.52), k=0.03, cut=True)
    # plates: the top one, six round it, twelve along the rim
    dirs = [(0, 0, 1)]
    for i in range(6):
        t = (i + 0.5) / 6 * 6.2832
        dirs.append((0.72 * np.cos(t), 0.72 * np.sin(t), 0.69))
    for i in range(12):
        t = i / 12 * 6.2832
        dirs.append((0.985 * np.cos(t), 0.985 * np.sin(t), 0.17))
    dirs = np.array(dirs)

    def gap(p):
        q = (p - c) / [0.78, 0.68, 0.72]
        q = q / np.maximum(np.linalg.norm(q, axis=1, keepdims=True), 1e-6)
        d = np.sort(np.linalg.norm(q[:, None] - dirs[None], axis=2), axis=1)
        return d[:, 1] - d[:, 0]

    base = shell.shapes[0].fn
    shell.shapes[0].fn = lambda p: base(p) - 0.035 * smooth(gap(p), 0.0, 0.14)
    shell.paint(lambda p, n: smooth(gap(p), 0.3, 0.42), '#d99a44')
    shell.paint(lambda p, n: smooth(gap(p), 0.06, 0.02), '#4d2f18')
    rim = a.gloss('#c98f45')
    ring = [(-0.16 + 0.77 * np.cos(t), 0.67 * np.sin(t), 0.31) for t in np.linspace(0, 6.2832, 25)]
    for i in range(24):
        rim.limb(ring[i], ring[i + 1], 0.075, k=0.02)
    a.eyes((1.03, 0.2, 1.02), 0.09)
    m = a.gloss('#4d6a22', step=0.01)
    m.tube([(1.15, 0, 0.86), (1.12, 0.12, 0.87), (1.02, 0.23, 0.93)], [0.016, 0.016, 0.01], mirror=True)
    n = a.gloss('#4d6a22')
    n.ball((1.155, 0.04, 0.98), 0.014, mirror=True)
    return a


@animal
def crocodile():
    a = Animal(yaw=46, pitch=16)
    s = a.skin('#4f9a3c', step=0.02)
    s.tube([(-1.5, 0, 0.5), (-1.24, 0, 0.24), (-0.8, 0, 0.3), (-0.3, 0, 0.4), (0.2, 0, 0.46)], [0.04, 0.12, 0.23, 0.35, 0.33])
    s.ball((0.4, 0, 0.62), (0.36, 0.36, 0.3), k=0.1)
    s.limb((0.56, 0, 0.6), (1.2, 0, 0.55), 0.24, 0.17, k=0.1)
    s.ball((1.24, 0, 0.6), (0.16, 0.21, 0.13), k=0.06)
    s.limb((0.5, 0, 0.36), (1.18, 0, 0.35), 0.2, 0.14, '#dfe39a', k=0.03)
    s.ball((0.44, 0.2, 0.9), (0.15, 0.14, 0.14), mirror=True, k=0.06)
    for x in (0.1, -0.62):
        s.limb((x, 0.3, 0.3), (x + 0.06, 0.46, 0.1), 0.12, 0.1, mirror=True)
        for t in (-0.09, 0, 0.09):
            s.limb((x + 0.08, 0.47, 0.06), (x + 0.24, 0.48 + t, 0.05), 0.055, 0.045, mirror=True, k=0.03)
    s.dab((-0.2, 0, 0.1), (0.9, 0.3, 0.2), '#dfe39a', soft=0.4)
    s.paint(lambda p, n: 0.35 * smooth(np.sin(p[:, 0] * 30) * np.sin(p[:, 1] * 28), 0.1, 0.5) * smooth(p[:, 2], 0.45, 0.6) * smooth(p[:, 0], 0.4, 0.2), '#2f6b25')
    r = a.skin('#2f7a2a')
    for i in range(9):
        x = 0.12 - i * 0.18
        z = np.interp(x, [-1.4, -1.24, -0.8, -0.3, 0.2], [0.4, 0.36, 0.52, 0.74, 0.78])
        for y in ((0.11,) if i < 6 else (0.03,)):
            r.limb((x, y, z - 0.03), (x - 0.05, y * 1.1, z + 0.11), 0.06, 0.015, mirror=True, k=0.01)
    t = a.gloss('#ffffff')
    for i in range(6):
        x = 0.72 + i * 0.1
        t.limb((x, 0.2 - i * 0.01, 0.475), (x, 0.205 - i * 0.01, 0.39), 0.034, 0.008, mirror=True, k=0.001)
    n = a.gloss('#24501c')
    n.ball((1.3, 0.09, 0.7), (0.04, 0.035, 0.03), mirror=True)
    a.eyes((0.53, 0.21, 0.94), 0.115, iris='#ffd23f', look=(1, 0.25, 0.05))
    return a
