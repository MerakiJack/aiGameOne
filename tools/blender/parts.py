"""Pieces shared by several models: gloved hands and sleeves, rails, sights, muzzle devices."""
import math
from mathutils import Matrix, Vector
from kit import (TAU, Asset, box, cyl, lathe, loft, profile, tube, strap, sphere, join, fuse, cut, copy, move, mat, part,
                 displace, settle, tint_by, grime, decimate, warp, xform, G2B, B2G)


def basis(o, x, y):
    """A placement matrix from an origin and two directions (x is squared up against y)."""
    y = Vector(y).normalized()
    x = Vector(x)
    x = (x - y * x.dot(y)).normalized()
    z = x.cross(y)
    m = Matrix.Identity(4)
    for i in range(3):
        m[i][0], m[i][1], m[i][2], m[i][3] = x[i], y[i], z[i], o[i]
    return m


# ------------------------------------------------------------------ hands
# The hand is modelled as a left hand in its own frame: wrist at the origin, fingers along +y,
# thumb on +x, back of the hand +z, palm -z. A right hand is its mirror.
FINGERS = [  # x at the knuckle, length, radius  (index .. little)
    (0.031, 0.078, 0.0105), (0.0105, 0.088, 0.0108), (-0.0105, 0.082, 0.0102), (-0.030, 0.064, 0.0093)]

GRIP = dict(curl=[(40, 55, 25), (80, 88, 35), (84, 90, 35), (88, 92, 35)],
            thumb=[(0.03, 0.022, -0.006), (0.05, 0.05, -0.024), (0.046, 0.082, -0.046), (0.036, 0.108, -0.052)])
CUP = dict(curl=[(62, 58, 30), (66, 62, 30), (68, 64, 30), (70, 66, 30)],
           thumb=[(0.03, 0.022, -0.004), (0.054, 0.034, -0.018), (0.066, 0.042, -0.038), (0.07, 0.05, -0.056)])
FLAT = dict(curl=[(8, 10, 6), (10, 12, 8), (10, 12, 8), (12, 14, 8)],
            thumb=[(0.03, 0.022, -0.004), (0.058, 0.045, -0.004), (0.074, 0.075, -0.006), (0.082, 0.1, -0.008)])


def hand(thumb_dir, finger_dir, palm_at, pose=GRIP, right=True, spread=0.0):
    """A gloved hand. thumb_dir / finger_dir point where the thumb side and the fingers go;
    palm_at is where the middle of the palm touches. Returns (palm object, wrist position, forearm direction)."""
    sx = -1.0 if right else 1.0
    M = basis((0, 0, 0), Vector(thumb_dir) * sx, finger_dir)
    palm_local = Vector((0.0, 0.058, -0.016))
    o = Vector(palm_at) - (M.to_3x3() @ Vector((palm_local.x * sx, palm_local.y, palm_local.z)))
    M = Matrix.Translation(o) @ M
    side = M.to_3x3() @ Vector((sx, 0, 0))

    def L(p):   # local (left-hand) point -> part space
        return M @ Vector((p[0] * sx, p[1], p[2]))

    def place(ob, pos, rot=(0, 0, 0)):
        ob.data.transform(G2B @ (M @ Matrix.Diagonal((sx, 1, 1, 1)) @ xform(pos, rot)) @ B2G)
        if sx < 0:
            ob.data.flip_normals()
        return ob

    with mat('glove'):
        # palm: wrist -> knuckles, flattened, thicker toward the thumb
        h = loft([(L((0, -0.014, 0)), 0.026, 0.0195), (L((0.001, 0.012, 0.0005)), 0.032, 0.019, 2.4), (L((0.003, 0.045, 0.0)), 0.0425, 0.0172, 2.8),
                  (L((0.001, 0.082, 0.0005)), 0.0435, 0.0145, 3.0), (L((0, 0.1, 0.0)), 0.041, 0.0115, 2.8), (L((0, 0.106, -0.001)), 0.036, 0.008, 2.4)],
                 segs=12, sub=1, side=side, name='palm')
        for i, (fx, ln, r) in enumerate(FINGERS):
            a1, a2, a3 = (math.radians(a) for a in pose['curl'][i])
            fx += spread * (1.5 - i) * 0.004
            p = Vector((fx, 0.097, 0.0005))
            d = Vector((0, 1, 0))
            pts = [Vector((fx, 0.076, 0.002)), p.copy()]
            rs = [r * 1.0, r * 1.12]
            for seg, a, k0, k1 in zip((0.45, 0.3, 0.25), (a1, a2, a3), (0.96, 0.9, 0.84), (1.04, 0.95, 0.55)):
                d = Matrix.Rotation(-a, 3, 'X') @ d
                pts.append(p + d * ln * seg * 0.5)
                rs.append(r * k0)
                p = p + d * ln * seg
                pts.append(p.copy())
                rs.append(r * k1)
            tube([L(q) for q in pts], rs, segs=6, sub=1, name='finger')
        th = pose['thumb']
        tube([L(q) for q in th], [0.0142, 0.0128, 0.0116, 0.0082], segs=7, sub=2, name='thumb')
        loft([(L((0.01, 0.0, -0.004)), 0.019, 0.016), (L((0.024, 0.028, -0.008)), 0.0225, 0.017), (L((0.03, 0.052, -0.012)), 0.015, 0.012)],
             segs=10, sub=1, side=side, name='thumb-base')
    # the moulded knuckle guard, finger armour and wrist strap of a tactical glove: paler, harder pieces
    with mat('glove', tint=2.1):
        place(box((0.076, 0.02, 0.007), bevel=0.003, name='knuckle-guard'), (0, 0.09, 0.0112), (-0.12, 0, 0))
        place(box((0.05, 0.03, 0.004), bevel=0.0015, name='back-panel'), (-0.002, 0.05, 0.0152))
        place(box((0.056, 0.017, 0.005), bevel=0.002, name='wrist-strap'), (0, 0.004, 0.0172))
    wrist = L((0, -0.012, 0))
    return h, wrist, (M.to_3x3() @ Vector((0, -1, 0)))


def sleeve(elbow, wrist, r0=0.05, r1=0.033, seed=0.0, tris=520):
    """A forearm in a field-shirt sleeve, with soft folds and a snug glove cuff at the wrist."""
    a, b = Vector(elbow), Vector(wrist)
    d = (b - a)
    n = d.normalized()
    side = Vector((1, 0, 0))
    with mat('sleeve'):
        rings = []
        for t, r in ((0.0, r0), (0.3, r0 * 0.98), (0.6, (r0 + r1) / 2 * 1.06), (0.82, r1 * 1.2), (0.9, r1 * 1.14), (0.95, r1 * 0.92)):
            rings.append((a + d * t, r, r * 0.9))
        s = loft(rings, segs=18, sub=5, side=side, cap=True, name='sleeve')
        L = d.length

        def fold(p):   # folds gather toward the cuff
            t = max(0.0, min(1.0, (p - a).dot(n) / L))
            return 0.25 + 0.75 * t * t
        # rings of gathered cloth round the arm, then broader creases
        def gather(p):
            t = (p - a).dot(n)
            radial = (p - a) - n * t
            k = math.sin(t * 95.0 + math.sin(math.atan2(radial.y, radial.x) * 2.0 + seed) * 1.6) * 0.5 + 0.5
            if radial.length > 1e-6:
                p = p + radial.normalized() * (k * k * 0.0042 * fold(p))
            return p
        warp(s, gather)
        displace(s, 0.004, scale=0.045, seed=seed + 5)
        decimate(s, target=tris)
        s['smooth'] = 180.0
    with mat('glove', tint=1.6):
        c = loft([(b - n * 0.04, r1 * 1.16, r1 * 1.08), (b - n * 0.022, r1 * 1.2, r1 * 1.12), (b - n * 0.006, r1 * 1.1, r1 * 1.02), (b + n * 0.006, r1 * 0.95, r1 * 0.88)],
                 segs=14, sub=1, side=side, name='cuff')
    return s, c


def arm(thumb_dir, finger_dir, palm_at, elbow, pose=GRIP, right=True, seed=0.0, spread=0.0):
    A = Asset.current
    n = len(A.objects)
    h, wrist, _ = hand(thumb_dir, finger_dir, palm_at, pose, right, spread=spread)
    sleeve(elbow, wrist, seed=seed)
    for ob in A.objects[n:]:
        ob['arm'] = True      # world models leave the arms out
    return h


# ------------------------------------------------------------------ rails and sights
def picatinny(z0, z1, top, material='poly', tint=1.0, pitch=0.0105, slot=0.0052):
    """A Picatinny rail along z, its top face at y = top."""
    lo, hi = min(z0, z1), max(z0, z1)
    with mat(material, tint=tint):
        base = box((0.0158, 0.0066, hi - lo), ((0), top - 0.0061, (lo + hi) / 2), name='railbase')
        teeth = []
        n = int((hi - lo - 0.004) / pitch)
        start = lo + ((hi - lo) - (n * pitch - slot)) / 2
        pr = [(-0.0079, -0.0054), (-0.0106, -0.0028), (-0.0106, 0.0), (0.0106, 0.0), (0.0106, -0.0028), (0.0079, -0.0054)]
        for i in range(n):
            z = start + i * pitch + (pitch - slot) / 2
            teeth.append(profile(pr, pitch - slot, (0, top, z), plane='xy', name='tooth'))
        r = join([base] + teeth)
        r['smooth'] = 30.0
    return r


def red_dot(z, top):
    """A micro tube red dot on a riser; the dot floats 33 mm above the rail (y = top + 0.033)."""
    cy = top + 0.033
    with mat('poly', tint=1.15):
        box((0.03, 0.007, 0.046), (0, top + 0.0035, z), bevel=0.0015)                    # clamp base
        box((0.036, 0.011, 0.012), (0, top - 0.001, z + 0.012), bevel=0.002)             # cross bolt
        cyl(0.0045, 0.042, (0, top - 0.001, z + 0.012), axis='x', segs=8)
        box((0.02, 0.013, 0.036), (0, top + 0.012, z), bevel=0.003)                      # riser
        body = lathe([(0.0145, -0.031), (0.0185, -0.031), (0.0195, -0.028), (0.0195, -0.02), (0.018, -0.018), (0.018, 0.018), (0.0195, 0.02),
                      (0.0195, 0.028), (0.0185, 0.031), (0.0145, 0.031), (0.0145, -0.031)], (0, cy, z), segs=20, name='tube')
        body['smooth'] = 35.0
        cyl(0.0085, 0.012, (0.0235, cy, z + 0.002), axis='x', segs=12, bevel=0.0012)     # brightness dial
        cyl(0.0075, 0.008, (0, cy + 0.022, z + 0.002), axis='y', segs=12, bevel=0.001)   # elevation cap
        cyl(0.007, 0.009, (-0.0225, cy - 0.002, z - 0.004), axis='x', segs=10, bevel=0.001)  # battery cap
    with mat('lens'):
        cyl(0.0146, 0.0012, (0, cy, z - 0.024), segs=18, name='lens')
    with mat('dot'):
        sphere(0.0012, (0, cy, z - 0.02), segs=8, rings=6)


def iron_sights(z_rear, z_front, top, sight_y, top_front=None):
    """Flip-up sights: a rear aperture and a winged front post whose tip is at y = sight_y."""
    h = sight_y - top
    tf = top if top_front is None else top_front    # the front base may sit lower, on a barrel
    hf = sight_y - tf
    with mat('poly', tint=1.1):
        # rear: base, hinge, and a plate with the aperture cut through it
        box((0.026, 0.0075, 0.03), (0, top + 0.0037, z_rear), bevel=0.0015)
        cyl(0.0042, 0.03, (0, top + 0.0085, z_rear + 0.009), axis='x', segs=8)
        plate = profile([(-0.011, 0.0), (-0.011, h - 0.002), (-0.007, h + 0.0075), (0.007, h + 0.0075), (0.011, h - 0.002), (0.011, 0.0)], 0.004,
                        (0, top + 0.006, z_rear + 0.004), plane='xy', bevel=0.0008)
        hole = cyl(0.0034, 0.02, (0, sight_y, z_rear + 0.004), segs=12)
        cut(plate, hole)
        cyl(0.0045, 0.007, (0.0145, top + 0.021, z_rear + 0.004), axis='x', segs=10)      # windage knob
        # front: base, two protective wings and the post
        box((0.022, 0.0075, 0.026), (0, tf + 0.0037, z_front), bevel=0.0015)
        cyl(0.0042, 0.026, (0, tf + 0.0085, z_front - 0.008), axis='x', segs=8)
        for sx in (-1, 1):
            profile([(-0.008, 0.0), (-0.0085, hf * 0.6), (-0.004, hf + 0.006), (0.003, hf + 0.006), (0.0075, hf * 0.6), (0.008, 0.0)], 0.0028,
                    (sx * 0.0085, tf + 0.006, z_front), plane='zy', bevel=0.0006)
        cyl(0.0011, hf - 0.004, (0, tf + 0.004 + (hf - 0.004) / 2, z_front), axis='y', segs=6)
        cyl(0.0032, 0.004, (0, tf + 0.008, z_front), axis='y', segs=8)


def suppressor(z_mouth, y, r=0.02, length=0.17, material='poly'):
    """A sound suppressor whose rear end sits at z_mouth, running forward (-z)."""
    z0, z1 = z_mouth, z_mouth - length
    with mat(material, tint=1.05):
        s = lathe([(0.0, z0), (r * 0.72, z0), (r * 0.8, z0 - 0.004), (r * 0.8, z0 - 0.022), (r, z0 - 0.026), (r, z1 + 0.012), (r * 0.94, z1 + 0.003),
                   (r * 0.8, z1), (r * 0.3, z1), (r * 0.3, z1 + 0.012), (0.0, z1 + 0.012)], (0, y, 0), segs=20, name='can')
        s['smooth'] = 35.0
    with mat('metal'):
        # wrench flats behind the tube and a row of engraved rings
        cyl(r * 0.86, 0.01, (0, y, z0 - 0.013), segs=6, bevel=0.0012)
        for k in range(3):
            lathe([(r * 1.0, -0.0012), (r * 1.025, -0.0006), (r * 1.025, 0.0006), (r * 1.0, 0.0012)], (0, y, z0 - 0.05 - k * 0.012), segs=20, name='ring')
    return z1


def muzzle_brake(z0, y, r=0.0125, length=0.05, ports=3, material='metal', tint=0.85):
    """A ported brake: rear at z0, running forward."""
    with mat(material, tint=tint):
        b = lathe([(0.0, z0), (r * 0.8, z0), (r * 0.8, z0 - 0.006), (r, z0 - 0.009), (r, z0 - length + 0.003), (r * 0.9, z0 - length),
                   (r * 0.42, z0 - length), (r * 0.42, z0 - length + 0.01), (0.0, z0 - length + 0.01)], (0, y, 0), segs=14, name='brake')
        cutters = []
        for i in range(ports):
            z = z0 - 0.016 - i * (length - 0.024) / max(1, ports - 1) if ports > 1 else z0 - length / 2
            cutters.append(box((r * 3, r * 0.95, (length - 0.02) / ports * 0.5), (0, y, z)))
        cut(b, join(cutters))
        b['smooth'] = 35.0
    return z0 - length


def flash_hider(z0, y, r=0.011, length=0.045, material='metal', tint=0.85):
    """A birdcage flash hider with slots round the top."""
    with mat(material, tint=tint):
        b = lathe([(0.0, z0), (r * 0.82, z0), (r * 0.82, z0 - 0.007), (r, z0 - 0.01), (r, z0 - length + 0.002), (r * 0.9, z0 - length),
                   (r * 0.6, z0 - length), (r * 0.6, z0 - 0.014), (0.0, z0 - 0.014)], (0, y, 0), segs=16, name='hider')
        cutters = []
        for k in range(5):
            a = math.radians(-72 + k * 36 + 90)
            cutters.append(box((0.0028, r * 1.2, length - 0.022), (math.cos(a) * r * 0.9, y + math.sin(a) * r * 0.9, z0 - length / 2 - 0.004), rot=(0, 0, a - math.pi / 2)))
        cut(b, join(cutters))
        b['smooth'] = 35.0
    return z0 - length


def scope(z, y, length=0.3, r_tube=0.015, r_obj=0.025, r_eye=0.021, rings_top=None, material='metal'):
    """A rifle scope centred at (0, y, z): tube, objective bell (front), eyepiece (rear), turrets, mounts."""
    f, b = z - length / 2, z + length / 2
    with mat(material, tint=0.75):
        s = lathe([(r_obj * 0.9, f), (r_obj, f), (r_obj, f + 0.05), (r_tube, f + 0.085), (r_tube, b - 0.1), (r_eye * 0.95, b - 0.075), (r_eye, b - 0.065),
                   (r_eye, b - 0.012), (r_eye * 1.06, b - 0.012), (r_eye * 1.06, b), (r_eye * 0.86, b), (r_eye * 0.86, b - 0.01), (0.0, b - 0.01)],
                  (0, y, 0), segs=20, name='scope')
        s['smooth'] = 35.0
        lathe([(r_obj * 0.9, f), (r_obj * 0.9, f + 0.012), (0.0, f + 0.012)], (0, y, 0), segs=20, name='objective-inner')
        box((r_tube * 2.5, r_tube * 2.3, 0.03), (0, y, z - 0.006), bevel=0.003)          # turret saddle
        for ax, p in (('y', (0, y + r_tube + 0.012, z - 0.006)), ('x', (r_tube + 0.012, y, z - 0.006))):
            cyl(0.0095, 0.016, p, axis=ax, segs=14, bevel=0.0012)
        cyl(0.0105, 0.014, (-r_tube - 0.011, y, z - 0.006), axis='x', segs=14, bevel=0.0012)   # parallax knob
        lathe([(r_eye * 1.09, -0.007), (r_eye * 1.12, -0.004), (r_eye * 1.12, 0.004), (r_eye * 1.09, 0.007)], (0, y, b - 0.05), segs=20, name='zoom-ring')
    with mat('lens'):
        cyl(r_obj * 0.9, 0.001, (0, y, f + 0.011), segs=18, name='lens')
    if rings_top is not None:
        with mat('poly', tint=1.1):
            for rz in (z - length * 0.2, z + length * 0.17):
                profile([(-0.011, rings_top - y), (-0.011, -0.004), (-r_tube - 0.005, 0.0), (-r_tube - 0.005, r_tube * 0.5), (-r_tube * 0.6, r_tube + 0.005),
                         (r_tube * 0.6, r_tube + 0.005), (r_tube + 0.005, r_tube * 0.5), (r_tube + 0.005, 0.0), (0.011, -0.004), (0.011, rings_top - y)],
                        0.016, (0, y, rz), plane='xy', bevel=0.001, name='ring')
                cyl(0.0035, 0.012, (r_tube + 0.003, y + 0.002, rz), axis='y', segs=6)
    return f, b


def foregrip(z, y_top, length=0.075):
    """A stubby vertical grip hanging under the handguard at z."""
    with mat('poly', tint=1.1):
        box((0.022, 0.008, 0.034), (0, y_top - 0.004, z), bevel=0.002)
        g = loft([((0, y_top - 0.006, z), 0.013, 0.0145), ((0, y_top - 0.03, z + 0.002), 0.0135, 0.015), ((0, y_top - length + 0.008, z + 0.006), 0.014, 0.0155),
                  ((0, y_top - length, z + 0.007), 0.0125, 0.014)], segs=12, sub=2, sq=2.6)
        for k in range(3):
            lathe([(0.0146, -0.0015), (0.0152, 0), (0.0146, 0.0015)], (0, y_top - 0.028 - k * 0.012, z + 0.003 + k * 0.0012), axis='y', segs=12, name='rib')
    return g
