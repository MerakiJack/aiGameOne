"""The people (and the dog): raiders, their tier and specialist kit, the townsfolk.

Every figure stands on the rig js/enemies.js animates: two thighs pivoting at the hips, two shins
at the knees, a torso (with the arms, posed on a rifle) and a head, each a rigid part. Gear that
only some of them wear lives in its own small asset (kit_*), with parts named after the rig node
it is added to (torso, head, helmet, shield).

Material names are slots the game fills: uniform, pants, vest, pack, pad, boot, band, scarf, mask,
skin, helmet for the soldier; plate, visor, lens, hood... for the kit.
"""
import math
import bpy
from mathutils import Vector
from kit import (TAU, Asset, box, cyl, lathe, loft, profile, tube, strap, sphere, ico, join, fuse, cut, copy, move, mat, part,
                 displace, settle, tint_by, grime, decimate, mirror_x, bend, warp, apply, remove)

HIP = (0.11, 0.9, 0.0)
KNEE = (0.11, 0.43, 0.0)
TORSO = (0.0, 0.9, 0.0)
HEAD = (0.0, 1.52, 0.0)
HELMET = (0.0, 1.74, 0.0)

# the chest, as (y, half width, half depth, centre z) from the waist to the base of the neck (torso-local)
CHEST = [(-0.02, 0.172, 0.112, 0.0), (0.08, 0.166, 0.108, 0.0), (0.2, 0.16, 0.104, 0.0), (0.33, 0.182, 0.116, -0.008), (0.44, 0.194, 0.118, -0.006),
         (0.515, 0.172, 0.1, 0.002), (0.56, 0.11, 0.08, 0.012), (0.6, 0.066, 0.064, 0.016)]


def chest_at(y):
    for a, b in zip(CHEST, CHEST[1:]):
        if a[0] <= y <= b[0]:
            t = (y - a[0]) / (b[0] - a[0])
            return tuple(a[i] + (b[i] - a[i]) * t for i in range(1, 4))
    return CHEST[0][1:] if y < CHEST[0][0] else CHEST[-1][1:]


def intersect(target, cutter):
    m = target.modifiers.new('isect', 'BOOLEAN')
    m.operation = 'INTERSECT'
    m.object = cutter
    m.solver = 'EXACT'
    apply(target)
    remove(cutter)
    return target


def limb(points, radii, segs=10, sub=2):
    return tube(points, radii, segs=segs, sub=sub)


# where the hands sit on the world-model rifle (torso-local)
R_SH, R_EL, R_WR, R_HAND = (0.212, 0.49, 0.0), (0.31, 0.24, 0.06), (0.185, 0.292, -0.165), (0.152, 0.3, -0.222)
L_SH, L_EL, L_WR, L_HAND = (-0.205, 0.49, -0.03), (-0.1, 0.32, -0.33), (0.07, 0.335, -0.5), (0.128, 0.345, -0.548)


def lerp3(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))


def body(shirt='uniform', seed=0.0, tris=1700):
    """Torso and arms in one skin of cloth (torso part)."""
    with mat(shirt):
        objs = [loft([((0, y, zc), ra, rb, 2.6) for (y, ra, rb, zc) in CHEST], segs=20, sub=2)]
        for sh in (R_SH, L_SH):
            objs.append(sphere(0.076, (sh[0] * 0.97, sh[1] - 0.005, sh[2]), scale=(1.0, 0.95, 1.05)))
        objs.append(limb([R_SH, lerp3(R_SH, R_EL, 0.5), R_EL, lerp3(R_EL, R_WR, 0.5), R_WR], [0.066, 0.058, 0.052, 0.047, 0.038]))
        objs.append(limb([L_SH, lerp3(L_SH, L_EL, 0.5), L_EL, lerp3(L_EL, L_WR, 0.5), L_WR], [0.066, 0.058, 0.052, 0.047, 0.038]))
        # jacket skirt over the belt line
        objs.append(loft([((0, -0.085, 0.0), 0.196, 0.13, 2.6), ((0, -0.03, 0.0), 0.188, 0.124, 2.6), ((0, 0.05, 0.0), 0.168, 0.11, 2.6)], segs=20, sub=1))
        b = fuse(objs, voxel=0.0095, smooth_iters=3)
        displace(b, 0.009, scale=0.075, seed=seed + 1)
        decimate(b, target=tris)
        b['smooth'] = 180.0
        grime(b, 0.16, 0.12, seed=seed + 3)
    return b


def gloves():
    with mat('boot', tint=1.5):
        r = ico(0.043, R_HAND, scale=(0.88, 1.1, 1.0), sub=2, name='fist')
        tube([lerp3(R_WR, R_HAND, 0.1), R_HAND], [0.04, 0.036], segs=8, sub=0, name='wrist')
        l = ico(0.046, (L_HAND[0], L_HAND[1], L_HAND[2]), scale=(1.0, 0.62, 1.15), sub=2, name='palm')
        tube([(L_HAND[0] + 0.03, L_HAND[1] + 0.012, L_HAND[2] - 0.04), (L_HAND[0] + 0.05, L_HAND[1] + 0.05, L_HAND[2] - 0.035), (L_HAND[0] + 0.036, L_HAND[1] + 0.072, L_HAND[2] - 0.03)],
             [0.014, 0.013, 0.011], segs=6, sub=1, name='fingers')
        tube([(L_HAND[0] + 0.03, L_HAND[1] + 0.012, L_HAND[2] + 0.02), (L_HAND[0] + 0.05, L_HAND[1] + 0.05, L_HAND[2] + 0.02), (L_HAND[0] + 0.036, L_HAND[1] + 0.072, L_HAND[2] + 0.02)],
             [0.014, 0.013, 0.011], segs=6, sub=1, name='fingers')
        tube([lerp3(L_WR, L_HAND, 0.0), lerp3(L_WR, L_HAND, 0.8)], [0.04, 0.036], segs=8, sub=0, name='wrist')
    return r, l


def pelvis():
    with mat('pants'):
        p = loft([((0, -0.14, 0.0), 0.085, 0.08), ((0, -0.095, 0.0), 0.15, 0.098, 2.5), ((0, -0.04, 0.0), 0.152, 0.098, 2.5), ((0, 0.0, 0.0), 0.14, 0.09, 2.5)], segs=14, sub=1)
    with mat('boot'):
        blt = loft([((0, 0.075, 0.0), 0.176, 0.118, 2.6), ((0, 0.085, 0.0), 0.181, 0.122, 2.6), ((0, 0.12, 0.0), 0.181, 0.122, 2.6), ((0, 0.13, 0.0), 0.176, 0.118, 2.6)],
                   segs=20, sub=0, name='belt')
        blt['smooth'] = 50.0
    with mat('boot', tint=2.6):
        box((0.045, 0.04, 0.012), (0, 0.102, -0.122), bevel=0.004, name='buckle')
    return p


def leg(side=1):
    """A thigh and a shin with its boot, for the right leg (mirrored for the left)."""
    with part('thigh_r'):
        with mat('pants'):
            t = loft([((-0.014, 0.05, 0.0), 0.058, 0.078), ((-0.01, -0.04, 0.0), 0.082, 0.1), ((0, -0.16, 0.0), 0.09, 0.098), ((0, -0.32, 0.002), 0.075, 0.08),
                      ((0, -0.44, 0.004), 0.061, 0.066), ((0, -0.5, 0.004), 0.056, 0.06)], segs=14, sub=3)
            pk = box((0.03, 0.13, 0.115), (0.078, -0.21, 0.0), bevel=0.012, name='pocket')
            fl = box((0.034, 0.04, 0.12), (0.08, -0.158, 0.0), bevel=0.008, name='flap')
            t = fuse([t, pk, fl], voxel=0.008, smooth_iters=2)
            displace(t, 0.006, scale=0.06, seed=11)
            decimate(t, target=340)
            grime(t, 0.16, 0.12, seed=13)
    with part('shin_r'):
        with mat('pants'):
            s = loft([((0, 0.045, 0.004), 0.05, 0.054), ((0, 0.0, 0.0), 0.062, 0.066), ((0, -0.1, 0.01), 0.057, 0.068), ((0, -0.2, 0.012), 0.05, 0.057),
                      ((0, -0.262, 0.008), 0.055, 0.06), ((0, -0.292, 0.006), 0.05, 0.055), ((0, -0.31, 0.006), 0.036, 0.04)], segs=12, sub=3)
            displace(s, 0.005, scale=0.05, seed=21)
            decimate(s, target=230)
            s['smooth'] = 180.0
            grime(s, 0.16, 0.12, seed=22, low=(-0.3, -0.1, 0.25))
        with mat('vest'):
            # a moulded knee pad on its straps
            sphere(1.0, (0, -0.012, -0.046), scale=(0.06, 0.08, 0.034), segs=8, rings=6, name='kneepad')
            k2 = sphere(1.0, (0, -0.012, -0.062), scale=(0.042, 0.056, 0.028), segs=8, rings=5, name='cap')
            settle(k2, tint=1.5)
            for y in (0.026, -0.05):
                lathe([(0.062, -0.009), (0.066, 0.0), (0.062, 0.009)], (0, y, 0.004), axis='y', segs=10, name='pad-strap')
        with mat('boot'):
            objs = [loft([((0, -0.24, 0.008), 0.048, 0.055), ((0, -0.3, 0.008), 0.047, 0.054), ((0, -0.36, 0.004), 0.045, 0.052), ((0, -0.4, 0.0), 0.046, 0.055)], segs=12, sub=1),
                    loft([((0, -0.39, 0.07), 0.036, 0.03), ((0, -0.378, 0.03), 0.046, 0.042), ((0, -0.38, -0.06), 0.05, 0.04), ((0, -0.384, -0.13), 0.051, 0.036),
                          ((0, -0.39, -0.175), 0.045, 0.03), ((0, -0.396, -0.196), 0.03, 0.02)], segs=12, sub=2)]
            b = fuse(objs, voxel=0.006, smooth_iters=2, target=300)
            # laces and eyelets read as a paler strip up the front
            tint_by(b, lambda p, n: 1.9 if (abs(p.x) < 0.014 and n.z < -0.2 and p.y > -0.39 and p.z > -0.12) else 1.0)
        with mat('boot', tint=0.55):
            profile([(0.078, -0.43), (0.08, -0.4), (-0.195, -0.404), (-0.203, -0.414), (-0.19, -0.43), (-0.04, -0.43), (-0.02, -0.422), (0.02, -0.422), (0.03, -0.43)],
                    0.098, bevel=0.006, name='sole')


def webbing():
    """Chest rig over the shirt: carrier, pouches, straps, radio."""
    with mat('vest'):
        rings = []
        for y in (0.125, 0.16, 0.3, 0.42, 0.485, 0.5):
            ra, rb, zc = chest_at(y)
            k = 0.006 if y in (0.125, 0.5) else 0.016
            rings.append(((0, y, zc), ra + k, rb + k + 0.004, 3.2))
        c = loft(rings, segs=16, sub=0, name='carrier')
        c['smooth'] = 60.0
        grime(c, 0.15, 0.1, seed=31)
        for sx in (-1, 1):
            strap([(sx * 0.105, 0.47, -0.125), (sx * 0.112, 0.545, -0.07), (sx * 0.118, 0.572, 0.0), (sx * 0.112, 0.54, 0.08), (sx * 0.105, 0.47, 0.125)], 0.058, 0.016, name='shoulder-strap')
        # webbing rows across the front
        for y in (0.33, 0.37, 0.41):
            ra, rb, zc = chest_at(y)
            box((0.3, 0.018, 0.006), (0, y, zc - rb - 0.021), bevel=0.002, name='molle')
    with mat('vest', tint=1.25):
        for i, px in enumerate((-0.105, 0.0, 0.105)):
            ra, rb, zc = chest_at(0.22)
            z = zc - rb - 0.036 + abs(px) * 0.12
            box((0.088, 0.135, 0.046), (px, 0.215, z), rot=(0, -px * 0.9, 0), bevel=0.01, name='mag-pouch')
            box((0.092, 0.05, 0.052), (px, 0.268, z), rot=(0, -px * 0.9, 0), bevel=0.01, name='pouch-flap')
        box((0.07, 0.11, 0.042), (-0.115, 0.4, -0.142), rot=(0, 0.2, 0), bevel=0.008, name='radio')
        box((0.085, 0.09, 0.04), (0.105, 0.395, -0.142), rot=(0, -0.2, 0), bevel=0.01, name='admin-pouch')
        box((0.07, 0.12, 0.11), (-0.196, 0.1, 0.01), bevel=0.02, name='dump-pouch')
    with mat('vest', tint=0.6):
        cyl(0.004, 0.2, (-0.135, 0.55, -0.14), axis='y', segs=5, name='antenna')
        # a holstered pistol on the right hip
        box((0.04, 0.15, 0.085), (0.198, 0.02, 0.0), rot=(0.12, 0, 0), bevel=0.012, name='holster')
        box((0.03, 0.07, 0.045), (0.2, 0.12, 0.03), rot=(-0.25, 0, 0), bevel=0.01, name='pistol-grip')


def pack():
    with mat('pack'):
        objs = [box((0.3, 0.36, 0.14), (0, 0.33, 0.2), bevel=0.05, segs=3),
                box((0.26, 0.12, 0.1), (0, 0.5, 0.19), bevel=0.04, segs=3),
                box((0.2, 0.16, 0.07), (0, 0.27, 0.285), bevel=0.03, segs=2)]
        for sx in (-1, 1):
            objs.append(box((0.07, 0.2, 0.1), (sx * 0.17, 0.27, 0.2), bevel=0.03, segs=2))
        p = fuse(objs, voxel=0.011, smooth_iters=2)
        displace(p, 0.006, scale=0.06, seed=41)
        decimate(p, target=320)
        grime(p, 0.16, 0.1, seed=42)
    with mat('pack', tint=0.65):
        for sx in (-1, 1):
            box((0.028, 0.34, 0.008), (sx * 0.08, 0.33, 0.276), bevel=0.002, name='pack-strap')
        tube([(-0.13, 0.585, 0.2), (0, 0.595, 0.2), (0.13, 0.585, 0.2)], 0.036, segs=8, sub=1, name='bedroll')


# ------------------------------------------------------------------ heads
EYE_Z = -0.0665


def skull(grow=0.0, face=True):
    """The shapes of a head (head-local: the skull's centre is 0.17 up, the face looks down -z)."""
    g = grow
    o = [sphere(0.1 + g, (0, 0.186, 0.012), scale=(0.775, 0.97, 0.98), segs=20, rings=14),
         sphere(0.068 + g, (0, 0.124, -0.026), scale=(0.93, 1.03, 0.98), segs=16, rings=12),
         sphere(0.03 + g, (0, 0.072, -0.062), scale=(1.1, 0.9, 0.9), segs=10, rings=8),
         loft([((0, -0.05, 0.012), 0.058 + g, 0.058 + g), ((0, 0.03, 0.016), 0.052 + g, 0.055 + g), ((0, 0.1, 0.02), 0.055 + g, 0.058 + g)], segs=12, sub=1)]
    if face:
        o += [loft([((0, 0.192, -0.084 - g), 0.007 + g, 0.007), ((0, 0.165, -0.097 - g), 0.008 + g, 0.009), ((0, 0.147, -0.108 - g), 0.011 + g, 0.01), ((0, 0.136, -0.094 - g), 0.011 + g, 0.007)], segs=8, sub=2),
              sphere(1.0, (0, 0.2, -0.074 - g), scale=(0.06 + g, 0.011, 0.018), segs=12, rings=6),            # brow
              sphere(1.0, (0, 0.11, -0.086), scale=(0.025, 0.011, 0.012), segs=10, rings=6)]           # mouth
        for sx in (-1, 1):
            o.append(sphere(0.019 + g, (sx * 0.046, 0.152, -0.052), segs=10, rings=7))                       # cheekbone
            o.append(sphere(1.0, (sx * 0.079, 0.163, 0.014), scale=(0.009, 0.03, 0.019), rot=(0, sx * 0.3, sx * -0.12), segs=8, rings=6))   # ear
            o.append(sphere(0.008, (sx * 0.008, 0.14, -0.097 - g), segs=6, rings=5))                     # nostril wing
            o.append(sphere(1.0, (sx * 0.031, 0.1865, EYE_Z - 0.002 - g), scale=(0.016, 0.006, 0.011), segs=8, rings=5))   # upper lid
    return o


def eyes(slot='eye', k=1.0):
    with mat(slot):
        for sx in (-1, 1):
            c = Vector((sx * 0.031, 0.1775, EYE_Z))
            e = sphere(0.0112, tuple(c), rot=(math.pi / 2, 0, 0), segs=8, rings=6, name='eye')
            tint_by(e, lambda p, n, c=c: (0.09, 0.06, 0.04) if (p - c).normalized().z < -0.8 else (0.85 * k, 0.85 * k, 0.85 * k))


def masked_head():
    """Balaclava with the eyes showing, and a shemagh wound round the neck."""
    with part('head'):
        with mat('skin'):
            f = fuse(skull(-0.001), voxel=0.0045, smooth_iters=2)
            intersect(f, box((0.124, 0.038, 0.07), (0, 0.181, -0.07)))
            decimate(f, target=150)
            f['smooth'] = 180.0
        eyes('scarf', 2.2)                # the whites ride on the scarf's (pale) material: one mesh fewer
        with mat('mask'):
            m = fuse(skull(0.006), voxel=0.006, smooth_iters=1)
            cut(m, box((0.116, 0.03, 0.07), (0, 0.181, -0.085), bevel=0.012, segs=2))
            decimate(m, target=600)
            m['smooth'] = 180.0
        with mat('scarf', tint=0.5):
            s = lathe([(0.0, -0.06), (0.06, -0.06), (0.094, -0.05), (0.108, -0.015), (0.104, 0.03), (0.09, 0.062), (0.068, 0.072), (0.0, 0.07)], (0, 0, 0.012), axis='y', segs=18, name='shemagh')
            fr = loft([((0, 0.02, -0.08), 0.075, 0.03), ((0, -0.03, -0.1), 0.06, 0.03), ((0, -0.075, -0.108), 0.025, 0.014)], segs=10, sub=2)
            s = fuse([s, fr], voxel=0.007, smooth_iters=2)
            displace(s, 0.007, scale=0.035, seed=52, kind='ridged')
            decimate(s, target=260)
            grime(s, 0.3, 0.05, seed=54)


RIM = [(-0.3, 0.002), (-0.075, 0.002), (-0.045, -0.03), (-0.03, -0.052), (0.05, -0.052), (0.07, -0.1), (0.3, -0.1), (0.3, -0.5), (-0.3, -0.5)]


def helmet_shell(rx=0.113, ry=0.107, rz=0.13, rim=RIM, seed=0.0, tris=380):
    """A ballistic helmet (helmet-local: the pivot is 0.22 above the head's)."""
    d = sphere(1.0, (0, -0.036, 0.012), scale=(rx, ry, rz), segs=20, rings=14, name='shell')
    cut(d, profile(rim, 0.5))
    decimate(d, target=tris)
    d['smooth'] = 60.0
    grime(d, 0.22, 0.08, seed=seed + 1)
    return d


def helmet():
    with part('helmet'):
        with mat('helmet'):
            helmet_shell(seed=61)
        with mat('helmet', tint=0.45):
            for sx in (-1, 1):
                box((0.012, 0.02, 0.095), (sx * 0.1085, -0.036, 0.012), bevel=0.003, name='rail')
                strap([(sx * 0.098, -0.05, 0.03), (sx * 0.088, -0.11, 0.0), (sx * 0.06, -0.165, -0.045), (0, -0.182, -0.07)], 0.016, 0.005, side=(0, 0, 1), sub=1, name='chin-strap')
            box((0.042, 0.04, 0.012), (0, 0.012, -0.112), rot=(0.2, 0, 0), bevel=0.003, name='nvg-shroud')
        with mat('helmet', tint=1.45):
            box((0.07, 0.008, 0.07), (0, 0.068, 0.012), bevel=0.003, name='velcro-top')
            box((0.07, 0.045, 0.006), (0, -0.035, 0.141), rot=(0.12, 0, 0), bevel=0.002, name='velcro-back')


RIG = {'torso': TORSO, 'head': HEAD, 'helmet': HELMET, 'thigh_r': HIP, 'shin_r': KNEE,
       'thigh_l': (-HIP[0], HIP[1], HIP[2]), 'shin_l': (-KNEE[0], KNEE[1], KNEE[2])}


def soldier():
    A = Asset('soldier', RIG, ao=0.22, ground=0.0, ao_min=0.32)
    with part('torso'):
        body()
        gloves()
        pelvis()
        webbing()
        pack()
        with mat('band'):
            a, b = lerp3(L_SH, L_EL, 0.38), lerp3(L_SH, L_EL, 0.62)
            tube([a, b], [0.068, 0.065], segs=10, sub=0, name='armband')
    leg()
    for ob in list(A.objects):
        if ob['part'] in ('thigh_r', 'shin_r'):
            mirror_x(ob, ob['part'][:-1] + 'l')
    masked_head()
    helmet()
    return A


# ------------------------------------------------------------------ tier kit
def chest_plate(front=True, grow=0.03, y0=0.15, y1=0.5, hw=0.15):
    rings = []
    for y in (y0 - 0.02, y0 + 0.05, (y0 + y1) / 2, y1 - 0.04, y1 + 0.02):
        ra, rb, zc = chest_at(y)
        rings.append(((0, y, zc), ra + grow, rb + grow + 0.008, 3.0))
    p = loft(rings, segs=18, sub=0, name='plate')
    z = -0.2 if front else 0.2
    intersect(p, box((hw * 2, y1 - y0, 0.26), (0, (y0 + y1) / 2, z), bevel=0.035, segs=2))
    p['smooth'] = 50.0
    return p


def pauldron(sx, r=0.098, lames=2):
    out = []
    for i in range(lames):
        c = (sx * (0.218 + i * 0.022), 0.5 - i * 0.045, 0.0)
        s = sphere(r - i * 0.006, c, scale=(1.0, 0.8, 1.12), rot=(0, 0, sx * -0.35), segs=10, rings=8, name='pauldron')
        cut(s, box((0.4, 0.2, 0.4), (c[0] + sx * 0.02, c[1] - 0.115, 0), rot=(0, 0, sx * -0.35)))
        out.append(s)
    return out


def closed_helmet(visor='visor'):
    """A full-face helmet: shell to the jaw, a face guard and a lit visor slit (helmet part)."""
    with mat('helmet'):
        d = sphere(1.0, (0, -0.05, 0.012), scale=(0.122, 0.128, 0.14), segs=18, rings=12, name='shell')
        cut(d, [profile([(-0.3, -0.105), (0.02, -0.105), (0.06, -0.14), (0.3, -0.14), (0.3, -0.5), (-0.3, -0.5)], 0.5),
                box((0.19, 0.2, 0.1), (0, -0.11, -0.12), bevel=0.03, segs=2)])
        d['smooth'] = 60.0
        grime(d, 0.2, 0.08, seed=71)
        box((0.03, 0.012, 0.2), (0, 0.078, 0.02), bevel=0.005, name='ridge')
    with mat('plate'):
        # the face guard: a wedge of armour from the visor to the chin
        g = sphere(1.0, (0, -0.105, 0.0), scale=(0.098, 0.105, 0.128), segs=14, rings=10, name='guard')
        cut(g, [box((0.4, 0.3, 0.3), (0, -0.105, 0.132)), box((0.4, 0.2, 0.3), (0, 0.062, 0)), box((0.4, 0.1, 0.3), (0, -0.235, 0))])
        g['smooth'] = 50.0
        for sx in (-1, 1):
            cyl(0.024, 0.02, (sx * 0.07, -0.145, -0.085), axis='x', segs=8, bevel=0.004, rot=(0, sx * 0.5, 0), name='filter')
        box((0.03, 0.05, 0.02), (0, -0.13, -0.127), bevel=0.006, name='snout')
    with mat(visor):
        v = sphere(1.0, (0, -0.045, 0.0), scale=(0.102, 0.1, 0.124), segs=16, rings=12, name='visor')
        intersect(v, box((0.17, 0.03, 0.1), (0, -0.042, -0.1), bevel=0.01))


def kit_t1():
    """Enforcer: throat guard, plate and arm guards over the carrier; goggles pushed up on the helmet."""
    A = Asset('kit_t1', {'torso': TORSO, 'helmet': HELMET}, ao=0.12, ground=None)
    with part('torso'):
        with mat('vest'):
            chest_plate(True, grow=0.03, y0=0.17, y1=0.5, hw=0.13)
            # throat guard
            lathe([(0.082, -0.03), (0.092, -0.022), (0.088, 0.05), (0.08, 0.056)], (0, 0.6, 0.014), axis='y', segs=12, name='throat')
            for sx in (-1, 1):
                s = sphere(0.086, (sx * 0.222, 0.47, 0.0), scale=(0.9, 1.1, 1.05), segs=8, rings=6, name='arm-guard')
                cut(s, box((0.3, 0.2, 0.3), (sx * 0.222, 0.33, 0)))
    with part('helmet'):
        with mat('strap'):
            loft([((0, -0.03, 0.012), 0.1135, 0.1305), ((0, -0.004, 0.012), 0.111, 0.128)], segs=16, sub=0, cap=False, name='goggle-strap')
            box((0.165, 0.052, 0.03), (0, 0.006, -0.105), rot=(0.42, 0, 0), bevel=0.012, segs=2, name='goggle-frame')
        with mat('lensGlow'):
            for sx in (-1, 1):
                box((0.066, 0.036, 0.012), (sx * 0.039, 0.011, -0.119), rot=(0.42, 0, 0), bevel=0.005, name='lens')
    return A


def kit_t2():
    """Elite: hard plates front and back, pauldrons, a closed helmet with a lit visor, a radio whip."""
    A = Asset('kit_t2', {'torso': TORSO, 'helmet': HELMET}, ao=0.12, ground=None)
    with part('torso'):
        with mat('plate'):
            chest_plate(True, grow=0.034, y0=0.14, y1=0.52, hw=0.16)
            chest_plate(False, grow=0.034, y0=0.14, y1=0.52, hw=0.16)
            box((0.2, 0.09, 0.02), (0, 0.3, -0.172), bevel=0.006, name='plate-rib')
            for sx in (-1, 1):
                pauldron(sx)
            lathe([(0.084, -0.03), (0.096, -0.02), (0.09, 0.06), (0.08, 0.066)], (0, 0.6, 0.014), axis='y', segs=12, name='gorget')
        with mat('antenna'):
            box((0.07, 0.13, 0.05), (-0.1, 0.4, 0.17), bevel=0.008, name='radio')
            cyl(0.005, 0.5, (-0.115, 0.7, 0.17), axis='y', segs=5, rot=(0, 0, 0.1), name='whip')
    with part('helmet'):
        closed_helmet()
    return A


# ------------------------------------------------------------------ specialists
def kit_spec():
    """What the specialists wear over the basic raider: each part is one outfit piece, on the rig
    node its name starts with (bandana, hood -> head; heavy, cape, mantle -> torso; crest -> helmet)."""
    SH = (-0.04, 1.1, -0.5)
    A = Asset('kit_spec', {'bandana': HEAD, 'hood': HEAD, 'heavy': TORSO, 'cape': TORSO, 'mantle': TORSO, 'crest': HELMET, 'shield': SH}, ao=0.12, ground=None)
    with part('bandana'):
        with mat('bandana'):
            b = sphere(1.0, (0, 0.2, 0.012), scale=(0.088, 0.097, 0.109), segs=14, rings=10)
            cut(b, profile([(-0.3, 0.212), (0.02, 0.2), (0.3, 0.165), (0.3, -0.5), (-0.3, -0.5)], 0.5))
            k = sphere(0.02, (0, 0.2, 0.118), segs=6, rings=5, name='knot')
            t1 = strap([(0.004, 0.2, 0.125), (0.03, 0.17, 0.15), (0.045, 0.11, 0.155)], 0.034, 0.006, sub=1, name='tail')
            t2 = strap([(-0.004, 0.2, 0.125), (-0.02, 0.15, 0.15), (-0.015, 0.08, 0.15)], 0.03, 0.006, sub=1, name='tail')
            b['smooth'] = 180.0
            grime(b, 0.25, 0.05, seed=81)
    with part('hood'):
        with mat('hood'):
            h = [sphere(1.0, (0, 0.185, 0.02), scale=(0.112, 0.125, 0.135), segs=14, rings=10),
                 loft([((0, 0.16, 0.03), 0.11, 0.125), ((0, 0.06, 0.03), 0.115, 0.12), ((0, -0.02, 0.03), 0.2, 0.15), ((0, -0.09, 0.03), 0.245, 0.165)], segs=14, sub=1)]
            h = fuse(h, voxel=0.011, smooth_iters=2)
            cut(h, [sphere(1.0, (0, 0.165, -0.1), scale=(0.078, 0.085, 0.09), segs=10, rings=8), box((0.6, 0.3, 0.5), (0, -0.2, 0))])
            shag(h, 0.014, 300, seed=82)
    with part('cape'):
        with mat('hood'):
            rings = []
            for y, k in ((0.56, 0.02), (0.46, 0.06), (0.3, 0.06), (0.1, 0.075), (-0.12, 0.09), (-0.3, 0.08)):
                ra, rb, zc = chest_at(max(y, 0.0))
                rings.append(((0, y, zc + 0.06 + k * 0.5), ra + k, rb + k))
            c = loft(rings, segs=16, sub=1)
            cut(c, [box((0.7, 1.2, 0.4), (0, 0.2, -0.13)), box((0.2, 0.2, 0.2), (0, 0.62, 0.0))])
            shag(c, 0.02, 520, seed=83)
    with part('heavy'):
        with mat('plate'):
            for sx in (-1, 1):
                box((0.13, 0.25, 0.03), (sx * 0.115, -0.1, -0.118), rot=(-0.12, 0, sx * 0.05), bevel=0.012, name='tasset')
                box((0.03, 0.22, 0.14), (sx * 0.2, -0.08, 0.0), rot=(0, 0, sx * 0.08), bevel=0.012, name='hip-plate')
                s = sphere(1.0, (sx * 0.268, 0.33, 0.012), scale=(0.07, 0.11, 0.08), rot=(0.15, 0, sx * -0.42), segs=8, rings=6, name='arm-plate')
            box((0.11, 0.13, 0.03), (0, -0.07, -0.124), bevel=0.012, name='groin')
            chest_plate(True, grow=0.05, y0=0.04, y1=0.2, hw=0.13)
        with mat('pack'):
            b = box((0.25, 0.3, 0.13), (0, 0.33, 0.21), bevel=0.02, name='ammo-pack')
            cyl(0.03, 0.2, (0.1, 0.25, 0.2), axis='x', segs=8, name='belt-feed')
    with part('mantle'):
        with mat('fur'):
            pts = []
            for i in range(12):
                a = i / 12 * TAU
                pts.append(((math.sin(a) * 0.2, 0.545 + 0.035 * math.cos(a) - 0.03 * abs(math.sin(a)), 0.02 + math.cos(a) * 0.125), 0.055 + 0.012 * math.cos(a * 2), 0.05))
            f = tube([p[0] for p in pts] + [pts[0][0]], 0.056, segs=8, sub=1, name='fur-collar')
            shag(f, 0.014, 380, seed=84)
        with mat('cloak'):
            rings = []
            for y, k in ((0.5, 0.03), (0.3, 0.05), (0.05, 0.07), (-0.25, 0.09), (-0.5, 0.1)):
                ra, rb, zc = chest_at(max(y, 0.0))
                rings.append(((0, y, zc + 0.06), ra + k, rb + k + 0.05))
            c = loft(rings, segs=14, sub=1)
            cut(c, box((0.8, 1.4, 0.4), (0, 0.1, -0.09)))
            displace(c, 0.014, scale=0.09, seed=85, kind='ridged')
            decimate(c, target=260)
            c['smooth'] = 180.0
            grime(c, 0.3, 0.1, seed=86, low=(-0.5, 0.0, 0.3))
        with mat('trim'):
            for sx in (-1, 1):
                for s in pauldron(sx, r=0.102, lames=1):
                    pass
                cyl(0.014, 0.07, (sx * 0.25, 0.56, 0.0), axis='y', r2=0.002, segs=6, rot=(0, 0, sx * -0.5), name='spike')
            cyl(0.03, 0.012, (0, 0.47, -0.16), axis='z', segs=10, bevel=0.003, name='clasp')
    with part('crest'):
        with mat('trim'):
            profile([(-0.125, -0.02), (-0.14, 0.05), (-0.09, 0.105), (0.0, 0.125), (0.09, 0.105), (0.15, 0.04), (0.16, -0.06), (0.12, -0.02), (0.06, 0.03), (-0.06, 0.035)], 0.014, bevel=0.004, name='fin')
            for sx in (-1, 1):
                box((0.008, 0.03, 0.2), (sx * 0.012, 0.045, 0.01), bevel=0.002, name='fin-base')
    with part('shield'):
        R = 0.75
        n = 9
        outer = [(math.sin(a) * R, -math.cos(a) * R + R - 0.075) for a in [(-0.46 + 0.92 * i / (n - 1)) for i in range(n)]]
        inner = [(math.sin(a) * (R - 0.014), -math.cos(a) * (R - 0.014) + R - 0.075) for a in [(0.46 - 0.92 * i / (n - 1)) for i in range(n)]]
        with mat('shield'):
            s = profile(outer + inner, 1.22, pos=(0, 0.05, 0), plane='xz', name='shield')
            cut(s, [box((0.36, 0.13, 0.3), (0, 0.5, -0.05), bevel=0.02, segs=2),      # the viewport
                    box((0.2, 0.17, 0.3), (0.3, 0.17, 0.0), bevel=0.03, segs=2),      # a gun port in the right edge
                    ] + [box((0.2, 0.2, 0.3), (sx * 0.36, sy * 0.63 + 0.05, 0.0), rot=(0, 0, 0.785)) for sx in (-1, 1) for sy in (-1, 1)])
            s['smooth'] = 40.0
            grime(s, 0.25, 0.12, seed=87)
            tint_by(s, lambda p, n: 1.9 if (n.z < -0.5 and abs(p.y - 0.28) < 0.045 and abs(p.x) < 0.22) else 1.0)
        with mat('plate'):
            box((0.42, 0.016, 0.05), (0, 0.585, -0.062), bevel=0.004, name='window-frame')
            box((0.42, 0.016, 0.05), (0, 0.415, -0.062), bevel=0.004, name='window-frame')
            box((0.5, 0.07, 0.03), (0, -0.1, -0.06), bevel=0.008, name='brace')
            box((0.5, 0.05, 0.03), (0, -0.48, -0.06), bevel=0.008, name='foot')
            box((0.03, 0.2, 0.03), (-0.1, 0.1, -0.03), bevel=0.008, name='handle')
            for sy in (0.0, 0.2):
                box((0.03, 0.03, 0.05), (-0.1, sy, -0.045), bevel=0.006, name='handle-post')
        with mat('glass'):
            box((0.37, 0.14, 0.008), (0, 0.5, -0.071), name='window')
    return A


def shag(ob, strength, target, seed=0.0):
    """Ragged burlap/fur: ridged folds, then a patchy tint."""
    displace(ob, strength, scale=0.04, seed=seed, kind='ridged')
    displace(ob, strength * 0.6, scale=0.11, seed=seed + 0.5)
    decimate(ob, target=target)
    ob['smooth'] = 180.0
    grime(ob, 0.45, 0.045, seed=seed + 1)
    return ob


# ------------------------------------------------------------------ townsfolk
def civilian():
    """A bare head (with a face) and what goes on it: two heads of hair and a peaked cap."""
    A = Asset('civilian', {'head': HEAD, 'hair': HEAD, 'hair_long': HEAD, 'cap': HELMET}, ao=0.1, ground=None, ao_min=0.45)
    with part('head'):
        with mat('skin'):
            f = fuse(skull(0.0), voxel=0.004, smooth_iters=2)
            decimate(f, target=950)
            f['smooth'] = 180.0

            def face(p, n):
                if abs(p.x) < 0.024 and 0.1 < p.y < 0.117 and p.z < -0.07:
                    return (0.72, 0.5, 0.5)                         # lips
                if p.y < 0.135 and p.z < 0.02 and p.y > 0.03 and n.y < 0.5:
                    return 0.86                                     # stubble shadow
                return 1.0
            tint_by(f, face)
        with mat('uniform'):
            lathe([(0.062, -0.03), (0.074, -0.02), (0.07, 0.022), (0.06, 0.028)], (0, 0.0, 0.014), axis='y', segs=12, name='collar')
        eyes()
        with mat('hair'):
            for sx in (-1, 1):
                sphere(1.0, (sx * 0.031, 0.2025, -0.083), scale=(0.019, 0.0045, 0.008), rot=(0, sx * -0.25, sx * -0.1), segs=6, rings=4, name='eyebrow')
    with part('hair'):
        with mat('hair'):
            h = sphere(1.0, (0, 0.19, 0.016), scale=(0.0835, 0.103, 0.105), segs=16, rings=12)
            cut(h, [profile([(-0.3, 0.238), (-0.085, 0.238), (-0.06, 0.215), (-0.03, 0.17), (-0.01, 0.15), (0.03, 0.135), (0.08, 0.1), (0.3, 0.1), (0.3, -0.5), (-0.3, -0.5)], 0.5)])
            displace(h, 0.003, scale=0.015, seed=91, kind='ridged')
            decimate(h, target=260)
            h['smooth'] = 180.0
    with part('hair_long'):
        with mat('hair'):
            o = [sphere(1.0, (0, 0.19, 0.018), scale=(0.086, 0.105, 0.108), segs=16, rings=12),
                 loft([((0, 0.15, 0.06), 0.08, 0.05), ((0, 0.08, 0.075), 0.07, 0.04), ((0, 0.02, 0.085), 0.05, 0.03)], segs=10, sub=1),
                 loft([((0, 0.2, 0.11), 0.03, 0.03), ((0, 0.14, 0.15), 0.03, 0.028), ((0, 0.02, 0.16), 0.024, 0.022), ((0, -0.08, 0.15), 0.01, 0.01)], segs=8, sub=1)]
            h = fuse(o, voxel=0.006, smooth_iters=2)
            cut(h, [profile([(-0.3, 0.232), (-0.085, 0.232), (-0.062, 0.2), (-0.04, 0.12), (-0.02, 0.04), (-0.02, -0.5), (-0.3, -0.5)], 0.5)])
            displace(h, 0.003, scale=0.015, seed=92, kind='ridged')
            decimate(h, target=420)
            h['smooth'] = 180.0
    with part('cap'):
        with mat('cap'):
            d = sphere(1.0, (0, -0.03, 0.016), scale=(0.094, 0.114, 0.118), segs=14, rings=10, name='crown')
            cut(d, profile([(-0.3, 0.008), (0.0, 0.002), (0.3, -0.03), (0.3, -0.5), (-0.3, -0.5)], 0.5))
            d['smooth'] = 180.0
            grime(d, 0.2, 0.06, seed=93)
            b = sphere(1.0, (0, 0.008, -0.13), scale=(0.078, 0.007, 0.075), segs=12, rings=5, name='peak')
            bend(b, axis='x', up='y', k=-1.6)
            cyl(0.008, 0.006, (0, 0.085, 0.016), axis='y', segs=6, name='button')
    return A


# ------------------------------------------------------------------ the dog
def dog():
    """A shepherd on the dog rig: torso, head, tail and the fore and hind leg pairs (each pair is one part)."""
    T = (0, 0.52, 0)
    A = Asset('dog', {'torso': T, 'head': (0, 0.64, -0.46), 'tail': (0, 0.57, 0.37), 'upper_f': (0, 0.42, -0.26), 'lower_f': (0, 0.22, -0.26),
                      'upper_b': (0, 0.42, 0.26), 'lower_b': (0, 0.22, 0.26)}, ao=0.18, ground=0.0, ao_min=0.4)

    def coat(p, n, y0=0.0):
        """Black saddle over tan."""
        k = max(0.0, min(1.0, (p.y - y0 + 0.02) / 0.07))
        return 0.3 + (1.8 - 0.3) * (1 - k)

    with part('torso'):
        with mat('dog'):
            o = [loft([((0, 0.02, -0.37), 0.08, 0.11), ((0, -0.03, -0.28), 0.112, 0.17), ((0, -0.035, -0.12), 0.118, 0.172), ((0, 0.0, 0.06), 0.102, 0.135),
                       ((0, 0.025, 0.22), 0.098, 0.118), ((0, 0.03, 0.34), 0.085, 0.1), ((0, 0.03, 0.4), 0.045, 0.06)], segs=12, sub=2, side=(1, 0, 0)),
                 loft([((0, 0.0, -0.3), 0.09, 0.13), ((0, 0.07, -0.4), 0.075, 0.095), ((0, 0.13, -0.47), 0.064, 0.075)], segs=10, sub=1, side=(1, 0, 0))]
            for sx in (-1, 1):
                o.append(sphere(1.0, (sx * 0.085, -0.04, -0.26), scale=(0.05, 0.1, 0.075), segs=8, rings=6))      # shoulder
                o.append(sphere(1.0, (sx * 0.08, -0.03, 0.25), scale=(0.055, 0.11, 0.09), segs=8, rings=6))       # haunch
            b = fuse(o, voxel=0.011, smooth_iters=2)
            displace(b, 0.005, scale=0.03, seed=101, kind='ridged')
            decimate(b, target=620)
            b['smooth'] = 180.0
            tint_by(b, lambda p, n: coat(p, n, 0.02) * (0.6 if (p.z < -0.3 and p.y < 0.0) else 1.0))
        with mat('collar'):
            loft([((0, 0.04, -0.362), 0.095, 0.118), ((0, 0.068, -0.398), 0.089, 0.11)], segs=12, sub=0, side=(1, 0, 0), name='collar')
            box((0.03, 0.035, 0.012), (0, -0.075, -0.41), rot=(-0.6, 0, 0), bevel=0.004, name='tag')
    with part('head'):
        with mat('dog'):
            o = [sphere(1.0, (0, 0.05, -0.02), scale=(0.082, 0.08, 0.095), segs=12, rings=8),
                 loft([((0, 0.04, -0.08), 0.056, 0.055), ((0, 0.018, -0.16), 0.04, 0.04), ((0, 0.01, -0.25), 0.031, 0.03), ((0, 0.008, -0.272), 0.018, 0.018)], segs=10, sub=1, side=(1, 0, 0)),
                 loft([((0, -0.025, -0.07), 0.038, 0.022), ((0, -0.034, -0.16), 0.026, 0.015), ((0, -0.036, -0.245), 0.017, 0.011)], segs=8, sub=1, side=(1, 0, 0)),
                 sphere(1.0, (0, 0.085, -0.09), scale=(0.05, 0.022, 0.032), segs=8, rings=5)]
            h = fuse(o, voxel=0.007, smooth_iters=2, target=380)

            def mask(p, n):
                if p.z < -0.12:
                    return 0.3                                     # black muzzle
                return 1.8 if p.y < 0.09 else 0.9
            tint_by(h, mask)
        with mat('dogDark'):
            for sx in (-1, 1):
                profile([(-0.034, 0.0), (0.004, 0.105), (0.03, 0.0)], 0.016, pos=(sx * 0.05, 0.105, 0.0), rot=(0.15, sx * -0.35, sx * -0.16), bevel=0.006, plane='xy', name='ear')
            sphere(1.0, (0, 0.016, -0.274), scale=(0.018, 0.014, 0.013), segs=6, rings=5, name='nose')
            for sx in (-1, 1):
                sphere(0.011, (sx * 0.04, 0.072, -0.098), segs=6, rings=5, name='eye')
        with mat('collar', tint=(1.4, 1.0, 1.0)):
            box((0.022, 0.006, 0.06), (0, -0.02, -0.215), rot=(-0.1, 0, 0), bevel=0.002, name='tongue')
    with part('tail'):
        with mat('dog'):
            t = loft([((0, 0.0, -0.03), 0.026, 0.028), ((0, 0.0, 0.1), 0.04, 0.045), ((0, 0.0, 0.24), 0.038, 0.045), ((0, 0.0, 0.34), 0.02, 0.022), ((0, 0.0, 0.38), 0.006, 0.006)], segs=8, sub=1, side=(1, 0, 0))
            displace(t, 0.005, scale=0.025, seed=103, kind='ridged')
            tint_by(t, lambda p, n: 0.42 if (n.y > 0.1 or p.z > 0.27) else 1.5)
    for nm, zs in (('f', -1), ('b', 1)):
        with part('upper_' + nm):
            with mat('dog'):
                for sx in (-1, 1):
                    if nm == 'f':
                        l = loft([((sx * 0.09, 0.07, 0.0), 0.046, 0.07), ((sx * 0.095, -0.06, 0.008), 0.04, 0.054), ((sx * 0.095, -0.2, 0.0), 0.03, 0.034), ((sx * 0.095, -0.235, 0.0), 0.024, 0.026)],
                                 segs=8, sub=1)
                    else:
                        l = loft([((sx * 0.085, 0.09, 0.0), 0.05, 0.1), ((sx * 0.092, -0.05, -0.012), 0.046, 0.078), ((sx * 0.095, -0.17, -0.015), 0.033, 0.044), ((sx * 0.095, -0.235, 0.0), 0.024, 0.028)],
                                 segs=8, sub=1)
                    tint_by(l, lambda p, n: coat(p, n, 0.07))
        with part('lower_' + nm):
            with mat('dog'):
                for sx in (-1, 1):
                    if nm == 'f':
                        pts = [((sx * 0.095, 0.03, 0.0), 0.029, 0.032), ((sx * 0.095, -0.1, 0.004), 0.023, 0.025), ((sx * 0.095, -0.185, 0.0), 0.024, 0.027)]
                    else:
                        pts = [((sx * 0.095, 0.03, 0.0), 0.029, 0.034), ((sx * 0.095, -0.07, 0.035), 0.023, 0.028), ((sx * 0.095, -0.185, 0.012), 0.023, 0.025)]
                    l = loft(pts, segs=8, sub=1)
                    pw = sphere(1.0, (sx * 0.095, -0.198, -0.02 + (0.012 if nm == 'b' else 0)), scale=(0.034, 0.022, 0.05), segs=8, rings=5, name='paw')
                    for o in (l, pw):
                        settle(o, tint=1.75)
    return A


def _preview():
    import export
    export.PREVIEW.update({
        'pack': (0.17, 0.15, 0.1, 0.0, 0.95), 'scarf': (0.45, 0.4, 0.3, 0.0, 1.0),
        'strap': (0.03, 0.03, 0.03, 0.0, 0.8), 'antenna': (0.05, 0.052, 0.056, 0.6, 0.5), 'bandana': (0.45, 0.04, 0.03, 0.0, 0.9), 'fur': (0.2, 0.15, 0.1, 0.0, 1.0),
        'cloak': (0.2, 0.03, 0.025, 0.0, 0.95), 'trim': (0.5, 0.36, 0.1, 0.9, 0.4)})


_preview()

ALL = [soldier, kit_t1, kit_t2, kit_spec, civilian, dog]

FIG = [dict(eye=(1.6, 1.35, -3.4), look=(0, 0.92, 0), fov=30, res=(640, 1000)), dict(eye=(-1.9, 1.5, 3.2), look=(0, 0.92, 0), fov=30, res=(640, 1000)),
       dict(eye=(0.35, 1.72, -0.8), look=(0, 1.62, 0), fov=28, res=(700, 700))]
BUST = [dict(eye=(0.7, 1.6, -1.5), look=(0, 1.42, 0), fov=30, res=(800, 800)), dict(eye=(-0.9, 1.7, 1.4), look=(0, 1.42, 0), fov=30, res=(800, 800))]
VIEWS = {'soldier': FIG, 'kit_t1': BUST, 'kit_t2': BUST,
         'kit_spec': [dict(eye=(0.9, 1.5, -2.6), look=(0, 1.2, 0), fov=30, res=(800, 800)), dict(eye=(-1.2, 1.7, 2.3), look=(0, 1.2, 0), fov=30, res=(800, 800))],
         'civilian': [dict(eye=(0.28, 1.72, -0.62), look=(0, 1.68, 0), fov=28, res=(700, 700), hide_parts=('hair_long', 'cap')),
                      dict(eye=(-0.5, 1.75, -0.4), look=(0, 1.68, 0), fov=28, res=(700, 700), hide_parts=('hair',))],
         'dog': [dict(eye=(1.5, 0.75, -1.6), look=(0, 0.45, -0.05), fov=30, res=(900, 700)), dict(eye=(-1.6, 0.9, 1.4), look=(0, 0.45, -0.05), fov=30, res=(900, 700))]}
