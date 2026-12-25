"""The world's set dressing: wrecked cars, shipping containers, crates, sandbags, barriers, drums,
tyres, palms, power poles, rubble, rooftop clutter, refinery plant, loot containers and pickups.

Everything stands on y = 0 at its own origin, in the footprint the game's colliders already use
(js/level.js, js/props.js, js/destruct.js), so only the meshes change. Material names are bound to
the level's own materials by the game; the tints here multiply those colours.
"""
import math
import bmesh
import bpy
from mathutils import Vector, noise
import kit
from kit import (TAU, Asset, box, cyl, lathe, loft, profile, tube, strap, sphere, ico, raw, join, cut, copy, move, mat, part,
                 displace, settle, tint_by, grime, decimate, mirror_x, warp, subdivide, apply)


def sheet(verts, faces, facing, name='sheet', smooth=30.0):
    """A one-sided skin from explicit faces, wound so that it faces `facing`."""
    bm = bmesh.new()
    vs = [bm.verts.new(v) for v in verts]
    fs = [bm.faces.new([vs[i] for i in f]) for f in faces]
    bm.normal_update()
    if sum(f.normal.dot(Vector(facing)) for f in fs) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    return kit._obj(bm, name, smooth)


class lid:
    """The 'lid' part, modelled in place on its box (a part's own coordinates are relative to its pivot)."""

    def __init__(self, pv):
        self.p, self.off = part('lid'), tuple(-c for c in pv)

    def __enter__(self):
        self.p.__enter__()
        self.before = set(bpy.data.objects)

    def __exit__(self, *a):
        for ob in set(bpy.data.objects) - self.before:
            move(ob, self.off)
        self.p.__exit__(*a)


def dirt(ob, amount=0.3, scale=0.5, seed=0.0, low=None):
    """Weathering for big things: blotches, and dust creeping up from the ground."""
    return grime(ob, amount, scale, seed=seed, low=low)


# ------------------------------------------------------------------ car
def car():
    """A sedan left where it stopped. Length along x (front at +x), 4.3 x 1.86 m, roof at 1.45."""
    A = Asset('car', ao=0.7, ground=0.0)
    S = (0, 0, 1)

    def lean(p):    # tumblehome: the cabin narrows towards the roof
        p.z *= 1.0 - 0.2 * max(0.0, min(1.0, (p.y - 0.88) / 0.56))
        return p

    def cabin(d, segs, sub, name):
        return loft([((-1.5, 0.88, 0), 0.8 - d, 0.05, 3.5), ((-0.98, 1.12, 0), 0.82 - d, 0.325 - d, 4.5), ((-0.22, 1.125, 0), 0.82 - d, 0.33 - d, 5.0),
                     ((0.48, 1.12, 0), 0.82 - d, 0.325 - d, 4.5), ((1.12, 0.87, 0), 0.8 - d, 0.05, 3.5)], segs=segs, sub=sub, side=S, name=name)
    with mat('paint'):
        body = loft([((-2.15, 0.6, 0), 0.72, 0.15, 3.0), ((-2.02, 0.62, 0), 0.86, 0.29, 3.6), ((-1.3, 0.62, 0), 0.92, 0.33, 4.2), ((0.0, 0.61, 0), 0.93, 0.33, 4.4),
                     ((1.15, 0.6, 0), 0.92, 0.31, 4.2), ((1.9, 0.57, 0), 0.87, 0.26, 3.6), ((2.15, 0.55, 0), 0.72, 0.14, 3.0)], segs=20, sub=2, side=S, name='body')
        arches = [cyl(0.45, 0.5, (sx * 1.35, 0.33, sz * 0.8), axis='z', segs=12) for sx in (-1, 1) for sz in (-1, 1)]
        cut(body, join(arches))
        body['smooth'] = 60.0
        dirt(body, 0.35, 0.45, seed=3, low=(0.3, 0.75, 0.45))
        shell = cabin(0.0, 16, 2, 'cabin')
        holes = [profile([(0.9, 0.96), (0.52, 1.37), (-0.16, 1.37), (-0.16, 0.96)], 3.0, plane='xy'),
                 profile([(-0.3, 0.96), (-0.3, 1.37), (-0.84, 1.37), (-1.2, 0.96)], 3.0, plane='xy'),
                 box((1.2, 0.4, 1.3), (1.05, 1.175, 0)), box((1.0, 0.4, 1.3), (-1.42, 1.175, 0))]
        cut(shell, join(holes))
        shell['smooth'] = 50.0
        warp(shell, lean)
        dirt(shell, 0.3, 0.4, seed=5)
        for sz in (-1, 1):
            box((0.2, 0.1, 0.07), (0.9, 0.99, sz * 0.9), rot=(0, sz * -0.25, 0), bevel=0.02, name='mirror')
    with mat('glass'):
        warp(cabin(0.02, 12, 1, 'glass'), lean)
    with mat('darkMetal'):
        for sx in (1, -1):
            loft([((sx * 2.19, 0.43, 0), 0.74, 0.1, 3.2), ((sx * 2.1, 0.43, 0), 0.9, 0.11, 3.4), ((sx * 1.86, 0.42, 0), 0.94, 0.1, 3.6)], segs=10, sub=1, side=S, name='bumper')
        box((0.05, 0.14, 0.86), (2.155, 0.63, 0), bevel=0.01, name='grille')
        for i in range(3):
            box((0.06, 0.014, 0.82), (2.165, 0.59 + i * 0.04, 0), name='grille-bar')
        for sz in (-1, 1):
            box((1.84, 0.05, 0.03), (0, 0.33, sz * 0.9), name='sill')
            for x in (0.3, -0.7):
                box((0.13, 0.025, 0.02), (x, 0.84, sz * 0.925), name='door-handle')
        box((3.6, 0.04, 1.5), (0, 0.27, 0), name='floor-pan')
        cyl(0.03, 0.5, (-2.1, 0.27, -0.45), axis='x', segs=6, name='exhaust')
    with mat('lamp'):
        for sz in (-1, 1):
            box((0.05, 0.11, 0.3), (2.13, 0.66, sz * 0.6), rot=(0, sz * -0.3, 0), bevel=0.015, name='headlight')
    with mat('tail'):
        for sz in (-1, 1):
            box((0.05, 0.1, 0.3), (-2.14, 0.72, sz * 0.58), rot=(0, sz * 0.3, 0), bevel=0.015, name='taillight')
    for sx in (-1, 1):
        for sz in (-1, 1):
            z = sz * 0.8
            with mat('tire'):
                lathe([(0.2, -0.11), (0.31, -0.125), (0.36, -0.09), (0.36, 0.09), (0.31, 0.125), (0.2, 0.11)], (sx * 1.35, 0.36, z), axis='z', segs=12, name='tyre', smooth=50.0)
            with mat('darkMetal', tint=1.9):
                lathe([(0.0, 0.035), (0.09, 0.045), (0.19, 0.03), (0.215, 0.1)] if sz > 0 else
                      [(0.215, -0.1), (0.19, -0.03), (0.09, -0.045), (0.0, -0.035)], (sx * 1.35, 0.36, z), axis='z', segs=10, name='rim', smooth=50.0)
    return A


# ------------------------------------------------------------------ shipping container
def container():
    """A 20 ft box: 6 x 2.6 x 2.44 m, length along x, doors at +x."""
    A = Asset('container', ao=0.35, ground=0.0, ao_min=0.55)
    L, H, W = 6.0, 2.6, 2.44
    hx, hz = L / 2, W / 2

    def corrugated(along, n, a0, a1, c, out, y0, y1, depth=0.045, name='wall'):
        verts, faces = [], []
        step = (a1 - a0) / n
        pts = []
        for i in range(n):
            s = a0 + i * step
            pts += [(s, 0.0), (s + step * 0.18, 1.0), (s + step * 0.5, 1.0), (s + step * 0.68, 0.0)]
        pts.append((a1, 0.0))
        for a, k in pts:
            off = c + out * (k * depth - depth)
            for y in (y0, y1):
                verts.append((a, y, off) if along == 'x' else (off, y, a))
        for i in range(len(pts) - 1):
            faces.append((i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2))
        return sheet(verts, faces, (0, 0, out) if along == 'x' else (out, 0, 0), name=name, smooth=20.0)

    with mat('container'):
        walls = [corrugated('x', 15, -hx + 0.1, hx - 0.1, hz, 1, 0.16, H - 0.12), corrugated('x', 15, -hx + 0.1, hx - 0.1, -hz, -1, 0.16, H - 0.12),
                 corrugated('z', 6, -hz + 0.1, hz - 0.1, -hx, -1, 0.16, H - 0.12)]
        for w in walls:
            dirt(w, 0.18, 0.7, seed=2, low=(0.1, 0.7, 0.25))
        box((L - 0.1, 0.03, W - 0.1), (0, H - 0.05, 0), name='roof')
        for i in range(8):
            box((0.3, 0.03, W - 0.3), (-hx + 0.6 + i * 0.686, H - 0.03, 0), name='roof-rib')
    with mat('container', tint=0.8):
        for sz in (-1, 1):
            box((L, 0.16, 0.1), (0, 0.08, sz * (hz - 0.05)), name='bottom-rail')
            box((L, 0.12, 0.08), (0, H - 0.06, sz * (hz - 0.04)), name='top-rail')
            for sx in (-1, 1):
                box((0.12, H, 0.12), (sx * (hx - 0.06), H / 2, sz * (hz - 0.06)), name='corner-post')
        for sx in (-1, 1):
            box((0.1, 0.16, W), (sx * (hx - 0.05), 0.08, 0), name='sill')
            box((0.1, 0.12, W), (sx * (hx - 0.05), H - 0.06, 0), name='header')
    with mat('container', tint=0.6):
        for sx in (-1, 1):
            for sz in (-1, 1):
                for y in (0.06, H - 0.06):
                    box((0.19, 0.125, 0.17), (sx * (hx - 0.09), y, sz * (hz - 0.08)), name='corner-casting')
    with mat('container', tint=0.92):
        for sz in (-1, 1):
            d = box((0.04, H - 0.32, W / 2 - 0.14), (hx - 0.035, H / 2 + 0.02, sz * (W / 4 - 0.035)), name='door')
            dirt(d, 0.3, 0.6, seed=7 + sz, low=(0.1, 0.9, 0.35))
            for k in range(3):
                box((0.02, 0.5, W / 2 - 0.3), (hx - 0.012, 0.55 + k * 0.72, sz * (W / 4 - 0.035)), name='door-panel')
    with mat('container', tint=1.6):
        for z in (-0.86, -0.3, 0.3, 0.86):
            cyl(0.02, H - 0.26, (hx + 0.012, H / 2 + 0.02, z), axis='y', segs=5, cap=False, name='lock-rod')
            box((0.05, 0.06, 0.1), (hx + 0.012, 0.22, z), name='rod-keeper')
            box((0.03, 0.035, 0.34), (hx + 0.03, 1.12 + (0.1 if abs(z) > 0.5 else 0), z + (0.14 if z < 0 else -0.14)), name='handle')
        for sz in (-1, 1):
            for y in (0.5, 1.3, 2.1):
                box((0.07, 0.12, 0.04), (hx - 0.02, y, sz * (hz - 0.13)), name='hinge')
    return A


# ------------------------------------------------------------------ wooden crate
def crate():
    """A slatted shipping crate, 1.2 m cube (the game scales it)."""
    A = Asset('crate', ao=0.5, ground=0.0)
    s, h = 1.2, 0.6
    t = 0.045
    with mat('crate', tint=0.8):
        inner = box((s - 0.07, s - 0.07, s - 0.07), (0, h, 0), name='panels')
        dirt(inner, 0.2, 0.3, seed=1)
    with mat('crate'):
        w = 0.13
        for sy in (-1, 1):      # the frame: beams along each edge
            for sz in (-1, 1):
                box((s, w, t), (0, h + sy * (h - w / 2), sz * (h - t / 2)), name='rail')
                box((t, w, s - 2 * t), (sz * (h - t / 2), h + sy * (h - w / 2), 0), name='rail')
        for sx in (-1, 1):
            for sz in (-1, 1):
                box((w, s - 2 * w, t), (sx * (h - w / 2), h, sz * (h - t / 2)), name='post')
                box((t, s - 2 * w, w), (sx * (h - t / 2), h, sz * (h - t - w / 2)), name='post')
        d = math.atan2(s - 2 * w, s - 2 * w)
        ln = (s - 2 * w) * math.sqrt(2) - 0.02
        for sz in (-1, 1):      # diagonal braces on the four sides
            box((ln, w * 0.9, t * 0.8), (0, h, sz * (h - t * 0.6)), rot=(0, 0, sz * d), name='brace')
            box((t * 0.8, w * 0.9, ln), (sz * (h - t * 0.6), h, 0), rot=(sz * d, 0, 0), name='brace')
        for i in (-1, 0, 1):    # lid battens
            box((s - 0.04, t * 0.7, w), (0, s - t * 0.35 + 0.005, i * 0.36), name='lid-batten')
    return A


# ------------------------------------------------------------------ sandbags
def sandbags():
    """A sandbag wall 3 m long (x), 0.95 high, 0.8 thick. The game stretches it along x for other lengths."""
    A = Asset('sandbags', ao=0.4, ground=0.0)
    lay = 0.24
    n = [0]

    def bag(x, y, z, lx, lz, yaw=0.0):
        n[0] += 1
        k = n[0]
        b = sphere(0.5, segs=8, rings=4, name='bag')

        def pillow(p):
            # square the ends off, flatten, and let it slump over what is underneath
            q = Vector((math.copysign(abs(p.x * 2) ** 0.55, p.x) / 2, math.copysign(abs(p.y * 2) ** 0.7, p.y) / 2, math.copysign(abs(p.z * 2) ** 0.6, p.z) / 2))
            q.y -= 0.12 * (abs(q.x) * 2) ** 2 * (1 if q.y < 0 else 0.4)
            j = noise.noise(Vector((q.x * 3 + k, q.y * 3, q.z * 3 + k * 0.37)))
            return Vector((q.x * lx, q.y * lay * 1.18 * (1 + j * 0.12), q.z * lz))
        warp(b, pillow)
        move(b, (x, y, z), (0, yaw, 0))
        v = 0.86 + 0.22 * noise.noise(Vector((k * 1.7, 0.3, 0.9)))
        settle(b, tint=(v, v * 0.985, v * 0.95))
        return b

    with mat('sandbag'):
        for layer in range(4):
            y = lay * (layer + 0.5) - 0.01
            if layer % 2 == 0:
                for i in range(4):
                    bag(-1.125 + i * 0.75 + 0.02 * math.sin(i * 7 + layer), y, 0.0, 0.8, 0.8, 0.03 * math.sin(i * 3.1 + layer))
            else:
                for i in range(3):
                    bag(-0.75 + i * 0.75 + 0.02 * math.sin(i * 5 + layer), y, 0.0, 0.8, 0.78, 0.03 * math.sin(i * 2.3 + layer))
                for sx in (-1, 1):
                    bag(sx * 1.29, y, 0.0, 0.44, 0.76, 0.05 * sx)
    return A


# ------------------------------------------------------------------ jersey barrier
def barrier():
    """A concrete road barrier: 3 m long (x), 0.7 wide at the foot, 1.1 high."""
    A = Asset('barrier', ao=0.5, ground=0.0)
    with mat('concrete'):
        b = profile([(-0.35, 0.0), (-0.35, 0.09), (-0.19, 0.33), (-0.115, 1.06), (-0.085, 1.1), (0.085, 1.1), (0.115, 1.06), (0.19, 0.33), (0.35, 0.09), (0.35, 0.0)], 3.0,
                    bevel=0.025, name='barrier', smooth=30.0)
        slots = [box((0.5, 0.12, 0.9), (sx * 0.8, 0.04, 0)) for sx in (-1, 1)]
        cut(b, join(slots))
        b['smooth'] = 30.0
        b['weighted'] = False
        dirt(b, 0.28, 0.4, seed=4, low=(0.0, 0.5, 0.3))
    with mat('concrete', tint=0.45):
        for sx in (-1, 1):
            tube([(sx * 1.0 - 0.09, 1.08, 0), (sx * 1.0 - 0.07, 1.17, 0), (sx * 1.0 + 0.07, 1.17, 0), (sx * 1.0 + 0.09, 1.08, 0)], 0.014, segs=5, sub=1, name='lifting-eye')
    return A


# ------------------------------------------------------------------ drums
SIDE = [(0.274, 0.0), (0.29, 0.02), (0.278, 0.045), (0.278, 0.265), (0.291, 0.288), (0.278, 0.311), (0.278, 0.569), (0.291, 0.592), (0.278, 0.615), (0.278, 0.835), (0.29, 0.86)]
DRUM = [(0.0, 0.0)] + SIDE + [(0.283, 0.88), (0.268, 0.878), (0.264, 0.856), (0.0, 0.856)]


def drum():
    """A 200-litre steel drum: 0.58 across, 0.88 tall, with rolled hoops, a recessed lid and two bungs."""
    A = Asset('drum', ao=0.35, ground=0.0)
    with mat('paint'):
        d = lathe(DRUM, axis='y', segs=12, name='drum', smooth=40.0)

        def dent(p):
            a = math.atan2(p.z, p.x)
            k = math.exp(-((a - 0.7) / 0.35) ** 2 - ((p.y - 0.42) / 0.11) ** 2) * 0.03 + math.exp(-((a + 2.1) / 0.3) ** 2 - ((p.y - 0.7) / 0.08) ** 2) * 0.018
            r = math.hypot(p.x, p.z)
            if r > 0.2:
                p.x -= p.x / r * k
                p.z -= p.z / r * k
            return p
        warp(d, dent)
        dirt(d, 0.32, 0.22, seed=6, low=(0.0, 0.3, 0.3))
    with mat('paint', tint=0.55):
        cyl(0.034, 0.016, (0.17, 0.865, 0.0), axis='y', segs=6, name='bung')
        cyl(0.018, 0.014, (-0.15, 0.864, 0.09), axis='y', segs=6, name='vent')
    return A


def firedrum():
    """An open drum used as a brazier: no lid, scorched, holes punched round the bottom."""
    A = Asset('firedrum', ao=0.35, ground=0.0)
    with mat('paint'):
        d = lathe([(0.0, 0.0)] + SIDE + [(0.283, 0.88), (0.266, 0.878), (0.262, 0.74), (0.0, 0.74)], axis='y', segs=12, name='drum', smooth=40.0)
        tint_by(d, lambda p, n: 0.35 + 0.65 * max(0.0, min(1.0, (0.75 - p.y) / 0.5)) * (0.75 + 0.25 * noise.noise(Vector((p.x * 9, p.y * 9, p.z * 9)))))
    with mat('paint', tint=0.12):
        for k in range(6):
            a = k * TAU / 6 + 0.3
            box((0.03, 0.07, 0.05), (math.cos(a) * 0.268, 0.17, math.sin(a) * 0.268), rot=(0, -a, 0), name='vent-hole')
    return A


# ------------------------------------------------------------------ tyre
def tyre():
    """A car tyre lying flat: 0.86 across, 0.25 thick, origin at its centre."""
    A = Asset('tyre', ao=0.3)
    with mat('tire'):
        t = lathe([(0.24, -0.1), (0.3, -0.122), (0.38, -0.118), (0.418, -0.095), (0.43, -0.07), (0.43, 0.07), (0.418, 0.095), (0.38, 0.118), (0.3, 0.122), (0.24, 0.1),
                   (0.25, 0.06), (0.25, -0.06), (0.24, -0.1)], axis='y', segs=14, name='tyre', smooth=45.0)
        # tread blocks: darker and lighter bands round the running surface
        tint_by(t, lambda p, n: (0.8 + 0.5 * (0.5 + 0.5 * math.sin(math.atan2(p.z, p.x) * 14))) if abs(n.y) < 0.4 and math.hypot(p.x, p.z) > 0.4 else (1.25 if abs(n.y) > 0.8 else 1.0))
    return A






# ------------------------------------------------------------------ palms
PALM_H = 7.0


def frond(L, yaw, elev, droop, dead=False, n=11, seed=0.0, width=0.5):
    """One feather leaf: a drooping rib with a row of leaflets down each side (the crown's pivot is the origin)."""
    ca, sa = math.cos(yaw), math.sin(yaw)

    def rib(t):
        r = L * math.cos(elev) * t * (1.0 - 0.18 * t * droop)
        y = L * (math.sin(elev) * t - droop * t * t)
        return Vector((ca * r, y, sa * r))
    side = Vector((-sa, 0, ca))
    verts, faces, cols = [], [], []
    for i in range(n):
        t0, t1 = 0.06 + 0.92 * i / n, 0.06 + 0.92 * (i + 0.85) / n
        a, b = rib(t0), rib(t1)
        w = width * math.sin(math.pi * min(1.0, t0 * 0.9 + 0.12)) + 0.07
        fwd = (rib(min(1.0, t0 + 0.1)) - a)
        j = noise.noise(Vector((seed * 3.1 + i * 0.7, yaw * 2, 0.5)))
        shade = 0.82 + 0.3 * (0.5 + 0.5 * j)
        for sgn in (-1, 1):
            tip = a + fwd * 1.1 + side * (sgn * w) + Vector((0, -0.1 - w * (0.5 if dead else 0.32) + j * 0.05, 0))
            k = len(verts)
            verts += [tuple(a), tuple(b), tuple(tip)]
            faces.append((k, k + 1, k + 2) if sgn > 0 else (k + 1, k, k + 2))
            c = (1.3 * shade, 0.92 * shade, 0.55 * shade) if dead else (0.8 * shade, 0.85 * shade, 0.8 * shade)
            ct = (1.5 * shade, 1.05 * shade, 0.6 * shade) if dead else (1.12 * shade, 1.1 * shade, 0.95 * shade)
            cols += [c, c, ct]
    ob = raw(verts, faces, name='frond', smooth=0.0)
    ca_ = ob.data.color_attributes.new('Tint', 'FLOAT_COLOR', 'POINT')
    for i, c in enumerate(cols):
        ca_.data[i].color = (c[0], c[1], c[2], 1.0)
    return ob


def palm():
    """A date palm: a ringed trunk 7 m tall (the game leans and stretches it) and three different crowns."""
    A = Asset('palm', parts={'crownA': (0, PALM_H, 0), 'crownB': (0, PALM_H, 0), 'crownC': (0, PALM_H, 0)}, ao=1.2, ground=0.0, ao_min=0.45)
    with mat('trunk'):
        prof = [(0.0, -0.3), (0.36, -0.3), (0.3, 0.12), (0.235, 0.5)]
        y, k = 0.5, 0
        while y < PALM_H - 0.5:
            y += 0.52
            r = 0.225 - 0.07 * y / PALM_H
            prof += [(r + 0.028, y - 0.06), (r, y)]
            k += 1
        prof += [(0.21, PALM_H - 0.32), (0.3, PALM_H - 0.05), (0.2, PALM_H + 0.22), (0.0, PALM_H + 0.3)]
        t = lathe(prof, axis='y', segs=7, name='trunk', smooth=35.0)
        tint_by(t, lambda p, n: (0.75 + 0.3 * noise.noise(Vector((p.x * 4, p.y * 1.3, p.z * 4)))) * (0.78 if p.y > PALM_H - 0.4 else 1.0) * (1.0 - 0.25 * max(0.0, 1 - p.y / 0.8)))
    for ci, name in enumerate(('crownA', 'crownB', 'crownC')):
        with part(name):
            g = 2.399963
            with mat('frond'):
                nu, nm, nl, nd = ((6, 8, 6, 3), (5, 7, 7, 4), (7, 8, 5, 2))[ci]
                i = 0
                for tier, cnt in enumerate((nu, nm, nl, nd)):
                    for f in range(cnt):
                        i += 1
                        j = noise.noise(Vector((i * 1.37, ci * 5.1, 2.2)))
                        yaw = i * g + ci * 0.9
                        if tier == 0:
                            frond(2.5 + 0.5 * j, yaw, 1.0 + 0.2 * j, 0.5, n=9, seed=i + ci * 31, width=0.42)
                        elif tier == 1:
                            frond(3.2 + 0.5 * j, yaw, 0.52 + 0.18 * j, 0.62, n=11, seed=i + ci * 31)
                        elif tier == 2:
                            frond(3.3 + 0.4 * j, yaw, 0.12 + 0.15 * j, 0.7, n=11, seed=i + ci * 31)
                        else:
                            frond(2.6 + 0.4 * j, yaw, -0.55 + 0.2 * j, 0.55, dead=True, n=8, seed=i + ci * 31, width=0.36)
            with mat('nut'):
                for b in range(2 + ci % 2):
                    a = b * 2.3 + ci * 1.1
                    c = Vector((math.cos(a) * 0.3, -0.42, math.sin(a) * 0.3))
                    tube([(math.cos(a) * 0.12, 0.05, math.sin(a) * 0.12), tuple(c * 0.8 + Vector((0, 0.3, 0))), tuple(c + Vector((0, 0.1, 0)))], 0.018, segs=3, sub=1, name='stalk')
                    ico(0.17, tuple(c), scale=(1.0, 1.5, 1.0), sub=1, name='dates', smooth=0.0)
    return A


# ------------------------------------------------------------------ power pole
def pole():
    """A timber power pole 8.4 m tall, crossarm along x at 7.6 m with insulators at +-0.75. A pole-mounted transformer is a separate part."""
    A = Asset('pole', parts={'transformer': (0, 6.1, 0)}, ao=0.5, ground=0.0, ao_min=0.45)
    with mat('pole'):
        p = cyl(0.15, 8.6, (0, 4.2, 0), axis='y', r2=0.1, segs=7, name='pole', smooth=60.0)
        dirt(p, 0.3, 0.9, seed=3, low=(0.0, 1.2, 0.3))
        box((1.9, 0.11, 0.12), (0, 7.6, 0.1), name='crossarm')
    with mat('hardware', tint=(0.25, 0.26, 0.27)):
        for sx in (-1, 1):
            box((0.62, 0.035, 0.012), (sx * 0.27, 7.3, 0.17), rot=(0, 0, sx * 0.95), name='brace')
            cyl(0.012, 0.16, (sx * 0.75, 7.72, 0.1), axis='y', segs=4, name='pin')
        cyl(0.02, 0.36, (0, 7.6, 0.02), axis='z', segs=4, name='bolt')
        for i in range(5):
            box((0.16, 0.02, 0.02), ((-1) ** i * 0.15, 2.6 + i * 0.5, 0), name='step')
    with mat('hardware', tint=(0.5, 0.32, 0.22)):
        for sx in (-1, 1):
            lathe([(0.0, 0.0), (0.05, 0.0), (0.055, 0.03), (0.03, 0.05), (0.05, 0.075), (0.03, 0.1), (0.035, 0.14), (0.0, 0.15)], (sx * 0.75, 7.66, 0.1), axis='y', segs=6, name='insulator')
    with part('transformer'):
        with mat('hardware', tint=(0.42, 0.45, 0.46)):
            c = lathe([(0.0, -0.32), (0.21, -0.32), (0.23, -0.29), (0.23, 0.27), (0.245, 0.29), (0.245, 0.31), (0.1, 0.36), (0.0, 0.36)], (0, 0, 0.42), axis='y', segs=9, name='can')
            dirt(c, 0.35, 0.3, seed=8)
            for a in range(3):
                box((0.02, 0.44, 0.07), (math.sin(a * 0.7 - 0.7) * 0.25, 0, 0.42 + math.cos(a * 0.7 - 0.7) * 0.25), rot=(0, a * 0.7 - 0.7, 0), name='fin')
        with mat('hardware', tint=(0.2, 0.21, 0.22)):
            for y in (-0.2, 0.2):
                box((0.3, 0.05, 0.3), (0, y, 0.2), name='bracket')
            tube([(0.1, 0.5, 0.42), (0.3, 0.9, 0.3), (0.6, 1.45, 0.14), (0.75, 1.62, 0.1)], 0.012, segs=3, sub=1, name='lead')
        with mat('hardware', tint=(0.5, 0.32, 0.22)):
            for x in (-0.1, 0.1):
                lathe([(0.03, 0.0), (0.045, 0.03), (0.025, 0.05), (0.04, 0.08), (0.02, 0.1), (0.0, 0.14)], (x, 0.34, 0.42), axis='y', segs=5, name='bushing')
    return A


# ------------------------------------------------------------------ rubble
def rubble():
    """Six pieces of broken masonry, each about 0.4 m across and centred on its own origin. The game scatters and scales them."""
    A = Asset('rubble', parts={'c%d' % i: (i * 0.7, 0, 0) for i in range(6)}, ao=0.25, ao_min=0.55)

    def rough(ob, k, amt=0.16):
        def f(p):
            j = noise.noise_vector(Vector((p.x * 4 + k * 7.3, p.y * 4, p.z * 4 + k)))
            return p + j * amt * 0.4
        warp(ob, f)
        tint_by(ob, lambda p, n: 0.8 + 0.3 * noise.noise(Vector((p.x * 6 + k, p.y * 6, p.z * 6))))
        return ob
    with mat('rubble'):
        with part('c0'):    # a lump
            rough(ico(0.22, scale=(1.1, 0.7, 0.9), sub=1, smooth=0.0), 1, 0.3)
        with part('c1'):    # a slab with a broken corner, rebar sticking out
            sl = profile([(-0.26, -0.21), (0.27, -0.2), (0.19, 0.06), (0.02, 0.21), (-0.24, 0.16)], 0.13, plane='xz', name='slab', smooth=0.0)
            rough(sl, 2, 0.08)
            with mat('rubble', tint=(0.32, 0.2, 0.14)):
                tube([(0.1, 0.0, 0.05), (0.3, 0.02, 0.12), (0.42, 0.1, 0.13)], 0.011, segs=3, sub=1, name='rebar')
                tube([(-0.05, 0.0, 0.1), (0.02, 0.03, 0.3), (0.0, -0.04, 0.4)], 0.011, segs=3, sub=1, name='rebar')
        with part('c2'):    # half a cinder block
            cb = box((0.3, 0.19, 0.19), (0, 0, 0), name='block', smooth=0.0)
            cut(cb, [box((0.1, 0.3, 0.11), (-0.07, 0, 0)), box((0.14, 0.3, 0.11), (0.15, 0, 0))])
            cb['smooth'] = 0.0
            tint_by(cb, lambda p, n: 0.72 + 0.2 * noise.noise(Vector((p.x * 9, p.y * 9, p.z * 9))))
        with part('c3'):    # a wedge of wall
            rough(profile([(-0.25, -0.12), (0.25, -0.12), (0.2, 0.02), (-0.05, 0.14), (-0.22, 0.08)], 0.22, plane='xy', name='wedge', smooth=0.0), 4, 0.1)
        with part('c4'):    # bricks, two stuck together
            with mat('rubble', tint=(0.95, 0.62, 0.48)):
                rough(box((0.21, 0.065, 0.1), (0, -0.035, 0), name='brick', smooth=0.0), 5, 0.03)
                rough(box((0.15, 0.065, 0.1), (0.04, 0.035, 0.01), rot=(0, 0.2, 0), name='brick', smooth=0.0), 6, 0.03)
        with part('c5'):    # a flat shard
            rough(ico(0.24, scale=(1.2, 0.32, 0.8), sub=1, smooth=0.0), 7, 0.25)
    return A


# ------------------------------------------------------------------ rooftops
def roofkit():
    """What sits on the flat roofs: a water tank on a stand, an air-conditioning unit and a satellite dish (each its own part, on y = 0)."""
    A = Asset('roofkit', parts={'tank': (0, 0, 0), 'ac': (1.6, 0, 0), 'dish': (3.0, 0, 0)}, ao=0.5, ground=0.0, ao_min=0.4)
    with part('tank'):
        with mat('darkMetal'):
            for sx in (-1, 1):
                for sz in (-1, 1):
                    box((0.07, 0.58, 0.07), (sx * 0.42, 0.29, sz * 0.42), name='leg')
            box((1.0, 0.05, 1.0), (0, 0.565, 0), name='deck')
            tube([(0.5, 0.75, 0.2), (0.68, 0.75, 0.2), (0.7, 0.4, 0.2), (0.7, 0.02, 0.2)], 0.03, segs=4, sub=1, name='pipe')
        with mat('tank'):
            prof = [(0.0, 0.59), (0.56, 0.59), (0.58, 0.63)]
            for k in range(3):
                y = 0.85 + k * 0.3
                prof += [(0.58, y - 0.06), (0.605, y - 0.03), (0.58, y)]
            prof += [(0.58, 1.62), (0.5, 1.72), (0.2, 1.77), (0.0, 1.8)]
            t = lathe(prof, axis='y', segs=10, name='tank', smooth=50.0)
            dirt(t, 0.35, 0.5, seed=2, low=(0.59, 1.0, 0.25))
    with part('ac'):
        with mat('whiteMetal'):
            b = box((0.95, 0.56, 0.65), (0, 0.32, 0), name='housing')
            dirt(b, 0.3, 0.3, seed=4, low=(0.0, 0.3, 0.3))
        with mat('darkMetal'):
            for sx in (-1, 1):
                box((0.08, 0.05, 0.7), (sx * 0.36, 0.025, 0), name='foot')
            lathe([(0.0, 0.0), (0.05, 0.012), (0.21, 0.004), (0.23, 0.012), (0.24, 0.0)], (0.0, 0.6, 0), axis='y', segs=10, name='fan')
            for i in range(3):
                box((0.8, 0.03, 0.012), (0, 0.2 + i * 0.12, 0.328), name='louvre')
            tube([(0.3, 0.3, -0.33), (0.3, 0.3, -0.42), (0.3, 0.02, -0.45)], 0.018, segs=3, sub=1, name='line')
    with part('dish'):
        with mat('darkMetal'):
            cyl(0.03, 0.82, (0, 0.41, 0), axis='y', segs=5, name='mast')
            box((0.22, 0.02, 0.22), (0, 0.01, 0), name='foot')
            tube([(0, 0.95, 0.05), (0, 0.72, 0.42), (0, 1.02, 0.52)], 0.012, segs=3, sub=1, name='arm')
            cyl(0.035, 0.1, (0, 1.04, 0.54), axis='z', segs=5, rot=(0.6, 0, 0), name='lnb')
        with mat('whiteMetal'):
            d = lathe([(0.0, 0.0), (0.2, 0.012), (0.38, 0.05), (0.5, 0.1), (0.5, 0.115), (0.38, 0.065), (0.2, 0.027), (0.0, 0.015)], (0, 0.95, 0), axis='z', segs=10, rot=(-0.6, 0, 0), name='dish', smooth=60.0)
            dirt(d, 0.25, 0.3, seed=6)
    return A


# ------------------------------------------------------------------ the well
def well():
    """A stone well 2 m across and 0.75 high, with a timber frame, a windlass and a bucket."""
    A = Asset('well', ao=0.6, ground=0.0, ao_min=0.35)
    with mat('stone'):
        w = lathe([(1.0, 0.0), (1.0, 0.23), (0.985, 0.25), (1.0, 0.27), (1.0, 0.48), (0.985, 0.5), (1.0, 0.52), (1.03, 0.7), (1.03, 0.76), (0.7, 0.76), (0.7, 0.2)], axis='y', segs=14, name='ring', smooth=0.0)

        def blocks(p, n):
            a = math.atan2(p.z, p.x)
            row = int(p.y / 0.25)
            k = int((a + math.pi) / TAU * 8 + row * 0.5)
            return 0.78 + 0.3 * (noise.noise(Vector((k * 3.7, row * 5.1, 0.3))) * 0.5 + 0.5) - (0.2 if p.y < 0.1 else 0.0)
        tint_by(w, blocks)
    with mat('darkMetal'):
        cyl(0.7, 0.02, (0, 0.22, 0), axis='y', segs=16, name='water')
        tube([(0.95, 1.6, 0.0), (1.12, 1.6, 0.0), (1.12, 1.42, 0.0), (1.26, 1.42, 0.0)], 0.018, segs=4, sub=0, name='crank')
        tube([(0.05, 1.5, 0.0), (0.05, 1.05, 0.0)], 0.01, segs=3, sub=0, name='rope')
        lathe([(0.0, 0.0), (0.1, 0.0), (0.13, 0.24), (0.115, 0.24), (0.09, 0.02), (0.0, 0.02)], (0.05, 0.8, 0), axis='y', segs=8, name='bucket')
    with mat('wood'):
        for sx in (-1, 1):
            box((0.14, 2.1, 0.14), (sx * 0.95, 1.05, 0), bevel=0.015, name='post')
            box((0.5, 0.1, 0.1), (sx * 0.75, 1.87, 0), rot=(0, 0, sx * 0.75), name='knee')
        box((2.3, 0.14, 0.16), (0, 2.12, 0), bevel=0.015, name='beam')
        cyl(0.09, 1.76, (0, 1.6, 0), axis='x', segs=8, name='windlass')
    return A


# ------------------------------------------------------------------ refinery
def oiltank():
    """A storage tank modelled 3 m in radius and 6.5 m tall (rim to 6.75); the game scales it to each tank."""
    A = Asset('oiltank', ao=1.4, ground=0.0, ao_min=0.4)
    R, H = 3.0, 6.5
    with mat('concrete'):
        lathe([(R + 0.1, 0.0), (R + 0.1, 0.42), (R + 0.02, 0.5), (R - 0.2, 0.5)], axis='y', segs=24, name='plinth', smooth=30.0)
    with mat('steel'):
        prof = [(R, 0.3)]
        for k in range(1, 5):
            prof += [(R, k * 1.6 - 0.02), (R - 0.012, k * 1.6), ]
        prof += [(R, H), (R + 0.09, H + 0.02), (R + 0.09, H + 0.12), (R, H + 0.14), (R * 0.5, H + 0.22), (0.0, H + 0.25)]
        t = lathe(prof, axis='y', segs=24, name='shell', smooth=40.0)

        def plates(p, n):
            a = math.atan2(p.z, p.x)
            row = int(p.y / 1.6)
            v = 0.86 + 0.16 * noise.noise(Vector((int((a + 4) * 2.5 + row * 0.5) * 2.1, row * 3.3, 1.0)))
            streak = noise.noise(Vector((a * 9, 0.2, 0.7))) * 0.5 + 0.5
            return v * (1.0 - 0.25 * streak * max(0.0, min(1.0, (H - p.y) / H))) if p.y < H else 0.9
        tint_by(t, plates)
    with mat('darkMetal'):
        # a stair winding up the shell, a handrail round the top, a manhole and an outlet
        n = 26
        for i in range(n):
            a = -0.3 + i * 0.062
            y = 0.5 + (H - 0.3) * (i + 0.5) / n
            box((0.62, 0.035, 0.3), (math.cos(a) * (R + 0.33), y, math.sin(a) * (R + 0.33)), rot=(0, -a, 0), name='tread')
        rail = [(math.cos(-0.3 + i * 0.062 * 2) * (R + 0.63), 0.5 + (H - 0.3) * (i * 2 + 0.5) / n + 0.95, math.sin(-0.3 + i * 0.062 * 2) * (R + 0.63)) for i in range(n // 2 + 1)]
        tube(rail, 0.025, segs=3, sub=0, name='handrail')
        for q in rail[::3]:
            cyl(0.02, 0.95, (q[0], q[1] - 0.475, q[2]), axis='y', segs=3, cap=False, name='stanchion')
        ring = [(math.cos(i * TAU / 24) * (R + 0.02), H + 1.1, math.sin(i * TAU / 24) * (R + 0.02)) for i in range(25)]
        tube(ring, 0.025, segs=3, sub=0, name='top-rail')
        for i in range(12):
            a = i * TAU / 12
            cyl(0.02, 1.0, (math.cos(a) * (R + 0.02), H + 0.6, math.sin(a) * (R + 0.02)), axis='y', segs=3, cap=False, name='post')
        cyl(0.36, 0.14, (-R - 0.02, 1.0, 0), axis='x', segs=10, name='manhole')
        cyl(0.16, 0.7, (0, 0.75, R + 0.25), axis='z', segs=8, name='outlet')
        cyl(0.24, 0.05, (0, 0.75, R + 0.6), axis='z', segs=8, name='flange')
        cyl(0.18, 0.3, (0.6, H + 0.33, 0.4), axis='y', segs=8, name='vent')
    return A


def flare():
    """The refinery's flare stack: a 16 m steel chimney on a concrete footing, with a ladder, a platform and a burner tip."""
    A = Asset('flare', ao=0.8, ground=0.0, ao_min=0.4)
    with mat('concrete'):
        b = box((1.6, 0.5, 1.6), (0, 0.25, 0), bevel=0.04, name='footing')
        dirt(b, 0.3, 0.4, seed=2)
    with mat('steel'):
        prof = [(0.5, 0.5), (0.5, 0.56), (0.34, 0.6)]
        for k in range(1, 5):
            y = 0.5 + k * 3.1
            prof += [(0.32, y - 0.06), (0.37, y - 0.05), (0.37, y + 0.05), (0.32, y + 0.06)]
        prof += [(0.32, 15.9), (0.0, 15.9)]
        t = lathe(prof, axis='y', segs=10, name='stack', smooth=40.0)
        tint_by(t, lambda p, n: (0.8 + 0.25 * noise.noise(Vector((p.x * 3, p.y * 0.8, p.z * 3)))) * (1.0 - 0.5 * max(0.0, (p.y - 13.5) / 2.5)))
    with mat('darkMetal'):
        lathe([(0.3, 15.5), (0.5, 15.6), (0.52, 16.05), (0.42, 16.1), (0.4, 15.7), (0.0, 15.7)], axis='y', segs=10, name='tip')
        for sx in (-1, 1):
            box((0.03, 11.6, 0.03), (sx * 0.2, 6.4, 0.46), name='ladder-rail')
        for i in range(19):
            box((0.4, 0.025, 0.025), (0, 0.9 + i * 0.6, 0.46), name='rung')
        lathe([(0.34, 12.2), (1.0, 12.2), (1.0, 12.26), (0.34, 12.26)], axis='y', segs=10, name='platform')
        ring = [(math.cos(i * TAU / 10) * 0.98, 13.2, math.sin(i * TAU / 10) * 0.98) for i in range(11)]
        tube(ring, 0.02, segs=3, sub=0, name='rail')
        for i in range(10):
            a = i * TAU / 10
            cyl(0.016, 1.0, (math.cos(a) * 0.98, 12.7, math.sin(a) * 0.98), axis='y', segs=3, cap=False, name='post')
        tube([(0.5, 0.9, -0.2), (0.44, 1.4, -0.2), (0.42, 14.0, -0.2), (0.36, 15.4, -0.1)], 0.04, segs=4, sub=0, name='pilot-line')
    return A


# ------------------------------------------------------------------ loot containers
# Painted in their own colours ('flat' is a plain white material in the game). Each has a body and a lid; the game
# lifts the lid 0.25 and tips it back 0.9 rad when the crate is opened, so the lid's pivot sits 0.32 in front of
# its back edge (the back edge then stays put, like a hinge).
OLIVE, OLIVE_D, YELLOW = (0.19, 0.24, 0.12), (0.1, 0.13, 0.07), (0.75, 0.52, 0.08)
STEEL, STEEL_D, BLACK = (0.2, 0.23, 0.26), (0.09, 0.1, 0.115), (0.02, 0.02, 0.022)
TIMBER, TIMBER_D, LEATHER = (0.3, 0.2, 0.11), (0.14, 0.09, 0.05), (0.16, 0.08, 0.04)
CANVAS, CANVAS_D, ORANGE, WHITE = (0.2, 0.22, 0.14), (0.1, 0.11, 0.07), (0.62, 0.24, 0.04), (0.8, 0.78, 0.7)


def flat(c, k=1.0):
    return mat('flat', tint=(c[0] * k, c[1] * k, c[2] * k))


def lootcrate():
    """An olive military crate, 0.9 x 0.5 x 0.6."""
    w, h, d = 0.9, 0.5, 0.6
    PV = (0, h - 0.03, -d / 2 + 0.32)
    A = Asset('lootcrate', parts={'lid': PV}, ao=0.25, ground=0.0)
    with flat(OLIVE):
        b = box((w, h - 0.07, d), (0, (h - 0.07) / 2, 0), bevel=0.012, name='body')
        dirt(b, 0.3, 0.2, seed=2, low=(0.0, 0.2, 0.3))
    with flat(OLIVE_D):
        for sx in (-1, 1):
            box((0.05, h - 0.09, d + 0.03), (sx * 0.3, (h - 0.07) / 2, 0), name='batten')
            box((0.03, 0.09, 0.2), (sx * (w / 2 + 0.01), 0.3, 0), name='handle-block')
        for sx in (-1, 1):
            tube([(sx * (w / 2 + 0.02), 0.3, -0.08), (sx * (w / 2 + 0.07), 0.24, 0), (sx * (w / 2 + 0.02), 0.3, 0.08)], 0.012, segs=4, sub=1, name='rope-handle')
    with flat(STEEL_D):
        for sx in (-1, 1):
            box((0.05, 0.1, 0.015), (sx * 0.3, h - 0.09, d / 2 + 0.012), name='latch')
    with flat(YELLOW):
        box((0.22, 0.09, 0.004), (0, 0.22, d / 2 + 0.002), name='stencil')
    with lid(PV):
        with flat(OLIVE, 1.12):
            l = box((w + 0.03, 0.06, d + 0.03), (0, h - 0.03, 0), bevel=0.012, name='lid')
            dirt(l, 0.25, 0.2, seed=5)
        with flat(YELLOW):
            box((0.16, 0.064, d + 0.034), (0, h - 0.03, 0), name='stripe')
        with flat(OLIVE_D):
            for sx in (-1, 1):
                box((0.05, 0.02, d + 0.03), (sx * 0.3, h + 0.008, 0), name='lid-batten')
    return A


def lootcache():
    """A hidden cache: a dark footlocker with iron corners and leather straps, 1.1 x 0.7 x 0.6."""
    w, h, d = 1.1, 0.7, 0.6
    PV = (0, h - 0.1, -d / 2 + 0.32)
    A = Asset('lootcache', parts={'lid': PV}, ao=0.3, ground=0.0)
    with flat(TIMBER):
        b = box((w, h - 0.2, d), (0, (h - 0.2) / 2, 0), bevel=0.01, name='body')
        tint_by(b, lambda p, n: (0.8 + 0.3 * noise.noise(Vector((p.x * 2, p.y * 22, p.z * 2)))) * (1.0 - 0.3 * max(0.0, 1 - p.y / 0.15)))
    with flat(STEEL_D):
        for sx in (-1, 1):
            for sz in (-1, 1):
                box((0.09, 0.09, 0.09), (sx * (w / 2 - 0.04), 0.045, sz * (d / 2 - 0.04)), name='corner')
            box((0.025, 0.16, 0.14), (sx * (w / 2 + 0.008), 0.3, 0), name='handle-plate')
            tube([(sx * (w / 2 + 0.02), 0.34, -0.05), (sx * (w / 2 + 0.06), 0.27, 0), (sx * (w / 2 + 0.02), 0.34, 0.05)], 0.01, segs=4, sub=1, name='handle')
        box((0.1, 0.12, 0.02), (0, h - 0.26, d / 2 + 0.01), name='hasp')
    with flat(LEATHER):
        for sx in (-1, 1):
            box((0.07, h - 0.2, d + 0.016), (sx * 0.32, (h - 0.2) / 2, 0), name='strap')
    with lid(PV):
        with flat(TIMBER, 1.1):
            l = profile([(-d / 2 - 0.01, h - 0.2), (-d / 2 - 0.01, h - 0.08), (-d / 4, h - 0.01), (0, h), (d / 4, h - 0.01), (d / 2 + 0.01, h - 0.08), (d / 2 + 0.01, h - 0.2)], w + 0.02, name='lid', smooth=50.0)
            tint_by(l, lambda p, n: 0.82 + 0.3 * noise.noise(Vector((p.x * 22, p.y * 2, p.z * 2))))
        with flat(LEATHER):
            for sx in (-1, 1):
                profile([(-d / 2 - 0.018, h - 0.2), (-d / 2 - 0.018, h - 0.075), (-d / 4, h - 0.002), (0, h + 0.008), (d / 4, h - 0.002), (d / 2 + 0.018, h - 0.075), (d / 2 + 0.018, h - 0.2)], 0.07, pos=(sx * 0.32, 0, 0), name='strap', smooth=50.0)
        with flat(YELLOW):
            for sx in (-1, 1):
                box((0.05, 0.045, 0.012), (sx * 0.32, h - 0.14, d / 2 + 0.022), name='buckle')
    return A


def lootbag():
    """A rucksack lying on the ground, 0.6 x 0.32 x 0.35."""
    w, h, d = 0.6, 0.32, 0.35
    PV = (0, h - 0.04, -d / 2 + 0.32)
    A = Asset('lootbag', parts={'lid': PV}, ao=0.2, ground=0.0)
    with flat(CANVAS):
        b = loft([((-w / 2, 0.14, 0), 0.1, 0.09, 3.0), ((-w / 2 + 0.06, 0.145, 0), d / 2, 0.14, 3.2), ((0, 0.15, 0), d / 2 + 0.005, 0.15, 3.0), ((w / 2 - 0.07, 0.14, 0), d / 2 - 0.01, 0.135, 3.0),
                  ((w / 2, 0.135, 0), 0.11, 0.09, 2.6)], segs=10, sub=2, side=(0, 0, 1), name='sack')
        tint_by(b, lambda p, n: (0.8 + 0.35 * noise.noise(Vector((p.x * 9, p.y * 9, p.z * 9)))) * (1.0 - 0.3 * max(0.0, 1 - p.y / 0.08)))
    with flat(CANVAS_D):
        for sz in (-1, 1):
            loft([((-0.02, 0.13, sz * (d / 2 + 0.005)), 0.1, 0.03, 3.0), ((-0.02, 0.14, sz * (d / 2 + 0.04)), 0.09, 0.07, 3.0), ((-0.02, 0.15, sz * (d / 2 + 0.005)), 0.1, 0.03, 3.0)][::sz], segs=6, sub=1, side=(1, 0, 0), name='pouch')
        for z in (-0.08, 0.08):
            strap([(-w / 2 + 0.05, 0.28, z), (-0.1, 0.305, z), (0.12, 0.3, z), (w / 2 - 0.04, 0.255, z)], 0.035, 0.012, side=(0, 0, 1), sub=1, name='shoulder-strap')
    with flat(BLACK):
        box((0.035, 0.035, 0.02), (w / 2 - 0.08, 0.2, d / 2 + 0.002), name='buckle')
    with lid(PV):
        with flat(CANVAS, 1.25):
            f = loft([((-0.03, h - 0.085, -d / 2 + 0.03), 0.17, 0.02, 3.0), ((-0.03, h - 0.02, -0.06), 0.18, 0.025, 3.0), ((-0.03, h - 0.03, 0.08), 0.18, 0.025, 3.0), ((-0.03, h - 0.13, d / 2 + 0.012), 0.16, 0.018, 3.0)],
                     segs=8, sub=2, side=(1, 0, 0), name='flap')
            tint_by(f, lambda p, n: 0.85 + 0.3 * noise.noise(Vector((p.x * 9, p.y * 9, p.z * 9))))
        with flat(YELLOW):
            for x in (-0.12, 0.06):
                box((0.03, 0.05, 0.012), (x, h - 0.12, d / 2 + 0.025), rot=(0.3, 0, 0), name='clip')
    return A


def lootbox():
    """A steel strongbox with a combination lock, 0.9 x 0.5 x 0.6."""
    w, h, d = 0.9, 0.5, 0.6
    PV = (0, h - 0.05, -d / 2 + 0.32)
    A = Asset('lootbox', parts={'lid': PV}, ao=0.25, ground=0.0)
    with flat(STEEL):
        b = box((w, h - 0.1, d), (0, (h - 0.1) / 2, 0), bevel=0.015, name='body')
        dirt(b, 0.3, 0.18, seed=3, low=(0.0, 0.15, 0.3))
    with flat(STEEL_D):
        for sx in (-1, 1):
            box((0.06, h - 0.1, d + 0.02), (sx * 0.34, (h - 0.1) / 2, 0), name='band')
            tube([(sx * (w / 2 + 0.01), 0.3, -0.07), (sx * (w / 2 + 0.06), 0.3, -0.07), (sx * (w / 2 + 0.06), 0.3, 0.07), (sx * (w / 2 + 0.01), 0.3, 0.07)], 0.012, segs=4, sub=0, name='handle')
        box((0.2, 0.2, 0.012), (0, 0.2, d / 2 + 0.006), bevel=0.004, name='lock-plate')
        for sx in (-1, 1):
            cyl(0.02, 0.1, (sx * 0.34, h - 0.1, -d / 2 - 0.012), axis='x', segs=5, name='hinge')
    with flat((0.55, 0.55, 0.52)):
        lathe([(0.0, 0.03), (0.035, 0.03), (0.05, 0.02), (0.055, 0.0)], (0, 0.22, d / 2 + 0.012), axis='z', segs=10, name='dial')
        box((0.09, 0.02, 0.02), (0.0, 0.13, d / 2 + 0.022), name='lever')
    with lid(PV):
        with flat(STEEL, 1.2):
            l = box((w + 0.03, 0.1, d + 0.03), (0, h - 0.05, 0), bevel=0.02, name='lid')
            dirt(l, 0.25, 0.18, seed=7)
        with flat(STEEL_D):
            for sx in (-1, 1):
                box((0.06, 0.104, d + 0.04), (sx * 0.34, h - 0.05, 0), name='band')
        with flat(YELLOW):
            box((0.2, 0.05, 0.006), (0, h - 0.05, d / 2 + 0.017), name='hazard-plate')
    return A


def lootdrop():
    """An air-dropped supply crate strapped to a pallet, 1.1 x 0.7 x 0.6."""
    w, h, d = 1.1, 0.7, 0.6
    PV = (0, h - 0.035, -d / 2 + 0.32)
    A = Asset('lootdrop', parts={'lid': PV}, ao=0.3, ground=0.0)
    with flat(TIMBER, 1.5):
        for sz in (-1, 0, 1):
            box((w, 0.05, 0.1), (0, 0.025, sz * 0.24), name='skid')
        box((w, 0.025, d), (0, 0.0625, 0), name='deck')
    with flat(ORANGE):
        b = box((w - 0.06, h - 0.15, d - 0.05), (0, 0.075 + (h - 0.15) / 2, 0), bevel=0.012, name='body')
        dirt(b, 0.3, 0.25, seed=4, low=(0.07, 0.3, 0.25))
    with flat(ORANGE, 0.6):
        for sx in (-1, 1):
            for sz in (-1, 1):
                box((0.05, h - 0.16, 0.05), (sx * (w / 2 - 0.045), 0.075 + (h - 0.15) / 2, sz * (d / 2 - 0.04)), name='corner')
    with flat(BLACK, 2.0):
        for sx in (-1, 1):
            box((0.045, h - 0.07, d - 0.03), (sx * 0.3, 0.075 + (h - 0.15) / 2 - 0.02, 0), name='strap')
    with flat(WHITE):
        box((0.3, 0.12, 0.004), (0, 0.36, d / 2 - 0.022), name='stencil')
        box((0.004, 0.12, 0.2), (w / 2 - 0.028, 0.36, 0), name='stencil')
    with lid(PV):
        with flat(ORANGE, 1.15):
            l = box((w - 0.03, 0.07, d - 0.02), (0, h - 0.035, 0), bevel=0.012, name='lid')
            dirt(l, 0.25, 0.25, seed=9)
        with flat(BLACK, 2.0):
            for sx in (-1, 1):
                box((0.045, 0.074, d - 0.012), (sx * 0.3, h - 0.035, 0), name='strap')
        with flat(YELLOW):
            box((0.2, 0.074, d - 0.012), (0, h - 0.035, 0), name='stripe')
            for sx in (-1, 1):
                box((0.06, 0.03, 0.04), (sx * 0.3, h - 0.01, 0.1), name='ratchet')
    return A


# ------------------------------------------------------------------ supply drop (in the air)
def airdrop():
    """The supply drop on its way down: the crate (centred on the origin) under a round canopy."""
    A = Asset('airdrop', parts={'chute': (0, 0, 0)}, ao=0.4, ao_min=0.5)
    w, h, d = 1.1, 0.8, 0.8
    with flat(ORANGE):
        b = box((w, h, d), (0, 0, 0), bevel=0.015, name='crate')
        dirt(b, 0.3, 0.25, seed=4)
    with flat(ORANGE, 0.6):
        for sx in (-1, 1):
            for sz in (-1, 1):
                box((0.06, h + 0.01, 0.06), (sx * (w / 2 - 0.02), 0, sz * (d / 2 - 0.02)), name='corner')
    with flat(BLACK, 2.0):
        for sx in (-1, 1):
            box((0.05, h + 0.02, d + 0.02), (sx * 0.3, 0, 0), name='strap')
        box((w + 0.02, 0.05, d + 0.02), (0, 0.1, 0), name='strap')
    with flat(WHITE):
        box((0.3, 0.14, 0.004), (0, -0.12, d / 2 + 0.002), name='stencil')
        box((0.3, 0.14, 0.004), (0, -0.12, -d / 2 - 0.002), name='stencil')
    with part('chute'):
        G = 12
        with mat('cloth'):
            c = lathe([(0.12, 3.72), (0.7, 3.62), (1.25, 3.38), (1.65, 3.02), (1.86, 2.62), (1.9, 2.5)], axis='y', segs=G * 2, name='canopy', smooth=40.0)

            def gores(p):
                a = math.atan2(p.z, p.x)
                r = math.hypot(p.x, p.z)
                k = 0.5 - 0.5 * math.cos(a * G)       # 0 on a seam, 1 mid-panel
                f = 1.0 + 0.05 * k * min(1.0, r / 1.9)
                return Vector((p.x * f, p.y + 0.09 * k * (r / 1.9) ** 2, p.z * f))
            warp(c, gores)

            def stripes(p, n):
                g = int(((math.atan2(p.z, p.x) + TAU) % TAU) / TAU * G + 1e-4)
                return (1.0, 0.36, 0.1) if g % 2 else (0.95, 0.93, 0.85)
            # colour each panel by its centre so the seams stay crisp
            me = c.data
            ca = me.color_attributes.new('Tint', 'FLOAT_COLOR', 'CORNER')
            for poly in me.polygons:
                col = stripes(kit.b2g(Vector(poly.center)), None)
                for li in poly.loop_indices:
                    ca.data[li].color = (col[0], col[1], col[2], 1.0)
        with flat(WHITE, 0.8):
            for i in range(G):
                a = i * TAU / G
                tube([(math.cos(a) * 1.9, 2.5, math.sin(a) * 1.9), (math.cos(a) * 0.22, 0.75, math.sin(a) * 0.22)], 0.008, segs=3, sub=0, name='line')
            for sx in (-1, 1):
                for sz in (-1, 1):
                    tube([(0, 0.78, 0), (sx * 0.5, 0.41, sz * 0.36)], 0.012, segs=3, sub=0, name='riser')
            cyl(0.04, 0.06, (0, 0.76, 0), axis='y', segs=6, name='ring')
    return A


# ------------------------------------------------------------------ ammunition and grenades
def ammobox():
    """A steel ammunition can (centred on the origin: it hovers and turns as a pickup), 0.42 x 0.24 x 0.26."""
    A = Asset('ammobox', ao=0.12)
    w, h, d = 0.42, 0.24, 0.2
    with flat(OLIVE, 1.5):
        b = box((w, h - 0.045, d), (0, -0.0225, 0), bevel=0.008, name='can')
        dirt(b, 0.25, 0.1, seed=3)
        box((w + 0.012, 0.045, d + 0.012), (0, h / 2 - 0.0225, 0), bevel=0.008, name='lid')
    with flat(OLIVE_D, 1.5):
        box((w - 0.06, 0.006, d - 0.05), (0, h / 2 + 0.002, 0), name='lid-rib')
        tube([(-0.09, h / 2 + 0.004, 0), (-0.09, h / 2 + 0.03, 0), (0.09, h / 2 + 0.03, 0), (0.09, h / 2 + 0.004, 0)], 0.008, segs=4, sub=0, name='handle')
        box((0.012, 0.14, 0.07), (w / 2 + 0.01, 0.02, 0), name='latch')
        box((0.012, 0.05, 0.09), (-w / 2 - 0.008, h / 2 - 0.04, 0), name='hinge')
        for sz in (-1, 1):
            box((w - 0.1, 0.11, 0.004), (0, -0.03, sz * (d / 2 + 0.001)), name='panel')
    with flat(YELLOW, 1.2):
        for sz in (-1, 1):
            box((0.2, 0.035, 0.004), (0, 0.0, sz * (d / 2 + 0.004)), name='stencil')
            box((0.12, 0.02, 0.004), (-0.04, -0.045, sz * (d / 2 + 0.004)), name='stencil')
    return A


def grenades():
    """The four things you can throw, each its own part centred on the origin: frag, smoke, flash, fire."""
    A = Asset('grenades', parts={'frag': (0, 0, 0), 'smoke': (0.2, 0, 0), 'flash': (0.4, 0, 0), 'fire': (0.6, 0, 0)}, ao=0.05)

    def fuze(y, col=(0.3, 0.31, 0.3)):
        with flat(col):
            cyl(0.02, 0.035, (0, y + 0.017, 0), axis='y', segs=6, name='fuze')
            box((0.028, 0.012, 0.03), (0.0, y + 0.04, 0.004), name='fuze-head')
            # the safety lever down the side, and the pull ring
            strap([(0.0, y + 0.048, 0.0), (0.0, y + 0.045, 0.03), (0.0, y + 0.0, 0.052), (0.0, y - 0.05, 0.058)], 0.018, 0.004, side=(1, 0, 0), sub=1, name='lever')
        with flat((0.6, 0.6, 0.58)):
            ring = [(-0.022 - 0.018 + math.cos(i * TAU / 6) * 0.018, y + 0.036 + math.sin(i * TAU / 6) * 0.018, 0.0) for i in range(7)]
            tube(ring, 0.003, segs=3, sub=0, name='ring')
    with part('frag'):
        with flat(OLIVE, 1.2):
            b = sphere(0.065, scale=(1, 1.1, 1), segs=8, rings=6, name='body')
            tint_by(b, lambda p, n: 1.0 - 0.3 * (1 if abs(p.y) < 0.008 else 0))
        fuze(0.066)
    with part('smoke'):
        with flat((0.36, 0.4, 0.42)):
            lathe([(0.0, -0.075), (0.042, -0.075), (0.045, -0.07), (0.045, 0.062), (0.04, 0.07), (0.0, 0.072)], axis='y', segs=10, name='can')
        with flat((0.75, 0.74, 0.7)):
            cyl(0.0455, 0.022, (0, 0.03, 0), axis='y', segs=10, cap=False, name='band')
        with flat(YELLOW):
            cyl(0.0455, 0.012, (0, -0.045, 0), axis='y', segs=10, cap=False, name='band')
        fuze(0.07)
    with part('flash'):
        with flat((0.62, 0.63, 0.6)):
            lathe([(0.0, -0.075), (0.047, -0.075), (0.047, -0.058), (0.036, -0.055), (0.036, 0.05), (0.047, 0.053), (0.047, 0.07), (0.0, 0.07)], axis='y', segs=6, name='body', smooth=20.0)
        with flat(BLACK):
            for i in range(6):
                a = (i + 0.5) * TAU / 6
                for y in (-0.02, 0.02):
                    box((0.012, 0.02, 0.006), (math.cos(a) * 0.0315, y, math.sin(a) * 0.0315), rot=(0, math.pi / 2 - a, 0), name='port')
        with flat((0.15, 0.3, 0.6)):
            cyl(0.0372, 0.012, (0, 0.042, 0), axis='y', segs=6, cap=False, name='band')
        fuze(0.07)
    with part('fire'):
        with flat((0.25, 0.4, 0.2)):
            lathe([(0.0, -0.11), (0.036, -0.11), (0.04, -0.1), (0.04, 0.0), (0.03, 0.035), (0.014, 0.06), (0.014, 0.1), (0.017, 0.105), (0.0, 0.105)], axis='y', segs=8, name='bottle', smooth=50.0)
        with flat((0.75, 0.5, 0.2)):
            cyl(0.0405, 0.06, (0, -0.05, 0), axis='y', segs=8, cap=False, name='label')
        with flat((0.8, 0.76, 0.66)):
            strap([(0, 0.09, 0), (0.004, 0.125, 0.004), (0.02, 0.15, 0.01), (0.045, 0.14, 0.02)], 0.022, 0.012, side=(0, 0, 1), sub=1, name='rag')
        with flat((1.9, 0.9, 0.2)):
            ico(0.012, (0.046, 0.142, 0.02), sub=1, name='ember', smooth=0.0)
    return A


# ------------------------------------------------------------------ the operator's kit in town
def opstation():
    """A buy station: a ruggedised field terminal, 0.9 wide, 0.55 deep, 1.82 tall, screen facing +z."""
    A = Asset('opstation', ao=0.35, ground=0.0)
    G1, G2 = (0.13, 0.19, 0.14), (0.06, 0.085, 0.065)
    with flat(G1):
        b = box((0.9, 1.62, 0.55), (0, 0.89, 0), bevel=0.02, name='cabinet')
        dirt(b, 0.3, 0.3, seed=2, low=(0.08, 0.5, 0.3))
        box((1.0, 0.1, 0.66), (0, 1.75, 0), bevel=0.02, name='top')
        profile([(0.27, 0.92), (0.5, 0.86), (0.5, 0.8), (0.27, 0.8)], 0.8, name='shelf')
    with flat(G2):
        for sx in (-1, 1):
            box((0.1, 0.08, 0.5), (sx * 0.36, 0.04, 0), name='foot')
            box((0.03, 1.5, 0.03), (sx * 0.445, 0.9, 0.27), name='corner-rail')
        box((0.78, 0.58, 0.03), (0, 1.25, 0.277), bevel=0.01, name='bezel')
        for i in range(4):
            box((0.6, 0.02, 0.012), (0, 0.35 + i * 0.07, 0.278), name='vent')
        box((0.62, 0.02, 0.17), (0, 0.9, 0.39), rot=(0.25, 0, 0), name='keyboard')
        cyl(0.012, 0.7, (0.4, 2.14, -0.2), axis='y', segs=4, name='antenna')
        cyl(0.03, 0.06, (0.4, 1.81, -0.2), axis='y', segs=5, name='antenna-base')
        tube([(-0.3, 0.3, -0.28), (-0.36, 0.1, -0.36), (-0.5, 0.02, -0.42), (-0.75, 0.015, -0.4)], 0.018, segs=4, sub=1, name='cable')
    with flat(YELLOW):
        box((0.3, 0.05, 0.006), (0, 1.62, 0.278), name='label')
        for i in range(3):
            box((0.05, 0.022, 0.03), (-0.2 + i * 0.07, 0.915, 0.42), rot=(0.25, 0, 0), name='key')
    with mat('screen'):
        box((0.7, 0.5, 0.012), (0, 1.25, 0.29), name='screen')
    return A


def opphone():
    """A contract phone: a weatherproof field telephone on a steel post, with a beacon on top (its own part)."""
    A = Asset('opphone', parts={'light': (0, 1.45, 0)}, ao=0.2, ground=0.0)
    with flat((0.05, 0.05, 0.055)):
        cyl(0.035, 1.1, (0, 0.55, 0), axis='y', segs=6, name='post')
        box((0.22, 0.02, 0.22), (0, 0.01, 0), name='base')
        tube([(-0.1, 1.08, 0.1), (-0.14, 0.95, 0.12), (-0.1, 0.86, 0.11), (-0.13, 0.78, 0.1), (-0.05, 1.02, 0.04)], 0.008, segs=3, sub=1, name='cord')
    with flat((0.3, 0.22, 0.05)):
        b = box((0.32, 0.42, 0.16), (0, 1.2, 0), bevel=0.015, name='housing')
        dirt(b, 0.3, 0.15, seed=4)
        profile([(-0.1, 1.41), (0.16, 1.37), (0.16, 1.4), (-0.1, 1.44)], 0.36, name='hood')
    with flat((0.03, 0.03, 0.035)):
        # the handset hanging in its cradle, and the keypad
        box((0.05, 0.24, 0.035), (-0.085, 1.21, 0.1), bevel=0.01, name='handset')
        box((0.065, 0.06, 0.05), (-0.085, 1.31, 0.105), bevel=0.012, name='earpiece')
        box((0.065, 0.06, 0.05), (-0.085, 1.11, 0.105), bevel=0.012, name='mouthpiece')
        box((0.03, 0.03, 0.05), (-0.085, 1.27, 0.085), name='cradle')
    with flat((0.5, 0.5, 0.48)):
        for r in range(4):
            for c in range(3):
                box((0.03, 0.03, 0.01), (0.02 + c * 0.045, 1.3 - r * 0.045, 0.083), name='key')
        box((0.14, 0.04, 0.006), (0.065, 1.06, 0.082), name='plate')
    with part('light'):
        with flat(WHITE):
            lathe([(0.0, -0.035), (0.07, -0.035), (0.07, -0.02), (0.055, -0.015), (0.05, 0.035), (0.03, 0.055), (0.0, 0.06)], axis='y', segs=8, name='beacon')
    return A


ALL = [car, container, crate, sandbags, barrier, drum, firedrum, tyre, palm, pole, rubble, roofkit, well, oiltank, flare,
       lootcrate, lootcache, lootbag, lootbox, lootdrop, airdrop, ammobox, grenades, opstation, opphone]

V = dict(yaw=38, pitch=16)
VIEWS = {fn.__name__: [V, dict(yaw=-142, pitch=12)] for fn in ALL}
VIEWS['palm'] = [dict(yaw=30, pitch=4, hide_parts=['crownB', 'crownC'])]
VIEWS['grenades'] = [dict(yaw=20, pitch=14)]
VIEWS['rubble'] = [dict(yaw=20, pitch=28)]
VIEWS['roofkit'] = [dict(yaw=25, pitch=16)]
