"""The seven first-person weapons, with the arms that hold them.

Each gun is modelled about the game's viewmodel origin (the same frame js/weapons.js animates):
-z is down the barrel, the sight line sits where the game's aim-down-sights position expects it,
and the moving pieces (magazine, bolt, pump, slide, feed cover) are parts with their own pivots.
Attachments from the workshop are parts named att_*; the game shows or hides them.
"""
import math
from mathutils import Vector
from kit import (TAU, Asset, box, cyl, lathe, loft, profile, tube, strap, sphere, join, fuse, cut, copy, move, mat, part,
                 displace, settle, tint_by, grime, decimate, mirror_x, bend, warp)
from parts import arm, GRIP, CUP, FLAT, picatinny, red_dot, iron_sights, suppressor, muzzle_brake, flash_hider, scope, foregrip


def pins(points, r=0.0032, length=0.004, material='metal', tint=0.7):
    """Cross pins and screw heads: (x, y, z) each, lying along x."""
    with mat(material, tint=tint):
        return [cyl(r, length, p, axis='x', segs=8, name='pin') for p in points]


def pistol_grip(z, y_top, material='tan', rake=0.26, length=0.1, width=0.03):
    """A raked pistol grip whose top front corner is at (z, y_top)."""
    dz = math.tan(rake) * length
    with mat(material):
        g = profile([(z, y_top), (z + dz * 0.45, y_top - length * 0.5), (z + dz, y_top - length), (z + dz + 0.042, y_top - length - 0.004),
                     (z + 0.047 + dz * 0.5, y_top - length * 0.45), (z + 0.049, y_top - 0.012), (z + 0.056, y_top + 0.004), (z + 0.03, y_top + 0.006)],
                    width, bevel=0.007, segs=3, name='grip')
        # stippled side panels read as a slightly lighter, rougher patch
        tint_by(g, lambda p, n: 1.18 if abs(n.x) > 0.9 and p.y < y_top - 0.02 else 1.0)
    return g


def rifle():
    B = 0.024      # bore axis
    A = Asset('rifle', {'mag': (0, -0.03, -0.055), 'att_optic': (0, 0, 0), 'att_iron': (0, 0, 0), 'att_ext': (0, -0.03, -0.055),
                        'att_comp': (0, 0, 0), 'att_grip': (0, 0, 0), 'att_sup': (0, 0, 0)}, ao=0.035)
    with mat('metal'):
        # upper receiver: flat-sided above, round below, with the port, deflector and forward assist
        up = profile([(-0.09, 0.006), (-0.09, 0.0478), (0.104, 0.0478), (0.116, 0.04), (0.116, 0.012), (0.1, 0.004), (-0.085, 0.004)], 0.031, bevel=0.0035, name='upper')
        cyl(0.0182, 0.19, (0, B, 0.005), segs=20, name='upper-round')
        box((0.003, 0.017, 0.062), (0.0175, B - 0.001, -0.032), bevel=0.001, name='dust-cover')
        cyl(0.0014, 0.064, (0.0182, B - 0.0105, -0.032), segs=6, name='cover-hinge')
        profile([(0.0, 0.0), (0.018, 0.0), (0.018, 0.012), (0.006, 0.014)], 0.008, (0.0185, B - 0.004, 0.004), bevel=0.0015, name='deflector')
        cyl(0.0062, 0.03, (0.0215, B + 0.004, 0.05), rot=(0, -0.5, 0), segs=10, bevel=0.001, name='forward-assist')
        cyl(0.0078, 0.006, (0.0288, B + 0.004, 0.0635), rot=(0, -0.5, 0), segs=10, bevel=0.001, name='assist-cap')
        # lower receiver, flared magazine well
        low = profile([(-0.089, 0.006), (-0.094, -0.05), (-0.03, -0.056), (-0.022, -0.032), (0.046, -0.03), (0.062, -0.026), (0.108, -0.016), (0.12, -0.002),
                       (0.12, 0.008), (0.1, 0.006)], 0.0245, bevel=0.003, name='lower')
        profile([(-0.092, -0.03), (-0.095, -0.052), (-0.029, -0.058), (-0.026, -0.036)], 0.0285, bevel=0.003, name='magwell-flare')
        cyl(0.0172, 0.016, (0, B, 0.118), segs=18, bevel=0.0015, name='tube-ring')
        # buffer tube with its castle nut and index notches
        cyl(0.0146, 0.185, (0, B, 0.212), segs=16, name='buffer-tube')
        cyl(0.0185, 0.011, (0, B, 0.132), segs=12, bevel=0.0012, name='castle-nut')
        box((0.03, 0.036, 0.003), (0, B - 0.003, 0.1245), bevel=0.001, name='end-plate')
        # barrel: chamber end, gas block, stepped down to the muzzle
        lathe([(0.0125, -0.09), (0.0125, -0.14), (0.0112, -0.145), (0.0112, -0.235), (0.0096, -0.262), (0.0092, -0.44), (0.0086, -0.444), (0.0086, -0.47)],
              (0, B, 0), segs=14, name='barrel')
        box((0.024, 0.03, 0.026), (0, B + 0.003, -0.248), bevel=0.004, name='gas-block')
        cyl(0.0026, 0.16, (0, B + 0.0165, -0.17), segs=6, name='gas-tube')
        cyl(0.0262, 0.014, (0, B, -0.097), segs=16, bevel=0.0015, name='barrel-nut')
        # charging handle
        box((0.018, 0.0075, 0.03), (0, 0.0445, 0.118), bevel=0.0015, name='charging-handle')
        box((0.052, 0.0085, 0.011), (0, 0.0445, 0.13), bevel=0.002, name='charging-T')
        box((0.012, 0.007, 0.016), (-0.022, 0.0445, 0.124), bevel=0.0015, name='latch')
        # trigger, guard, and the controls on both sides
        strap([(0, -0.054, -0.026), (0, -0.0665, -0.016), (0, -0.068, 0.02), (0, -0.058, 0.04), (0, -0.036, 0.047)], 0.011, 0.003, name='guard')
        profile([(0.0, 0.0), (-0.006, -0.011), (-0.004, -0.022), (0.0, -0.021), (0.001, -0.01), (0.006, 0.0)], 0.0055, (0, -0.031, 0.02), bevel=0.001, name='trigger')
        box((0.004, 0.02, 0.011), (-0.0135, 0.0005, -0.018), bevel=0.001, name='bolt-catch')
        box((0.0045, 0.011, 0.014), (-0.0142, 0.011, -0.02), bevel=0.001, name='bolt-catch-paddle')
        cyl(0.0052, 0.004, (-0.0135, -0.01, 0.062), axis='x', segs=10, name='selector')
        box((0.0035, 0.0055, 0.02), (-0.0152, -0.01, 0.052), bevel=0.001, rot=(0.25, 0, 0), name='selector-lever')
        cyl(0.0042, 0.005, (0.0135, -0.012, -0.012), axis='x', segs=8, name='mag-release')
        box((0.003, 0.009, 0.016), (0.0135, -0.012, -0.018), bevel=0.001, name='mag-release-bar')
    pins([(sx * 0.0128, y, z) for sx in (-1, 1) for (y, z) in ((-0.004, -0.074), (0.0, 0.094), (-0.021, 0.022), (-0.017, 0.037))], r=0.0028, length=0.003)
    flash_hider(-0.468, B, r=0.0108, length=0.046)
    picatinny(0.1, -0.378, 0.057)
    # free-float handguard: an octagonal tube with M-LOK slots on seven faces
    with mat('tan'):
        hg = cyl(0.0268, 0.286, (0, B, -0.237), segs=8, rot=(0, 0, math.pi / 8), bevel=0.002, name='handguard')
        bore = cyl(0.021, 0.3, (0, B, -0.237), segs=16)
        slots = []
        for k in range(8):
            if k == 2:
                continue    # the top face carries the rail
            a = k * math.pi / 4
            for i in range(4):
                slots.append(box((0.016, 0.0072, 0.034), (math.cos(a) * 0.024, B + math.sin(a) * 0.024, -0.14 - i * 0.058), rot=(0, 0, a)))
        cut(hg, [bore, join(slots)])
        hg['smooth'] = 30.0
        grime(hg, 0.22, 0.03, seed=2)
        # stock: skeleton body on the buffer tube, latch underneath
        st = profile([(0.165, 0.046), (0.322, 0.046), (0.336, 0.04), (0.338, -0.082), (0.322, -0.09), (0.276, -0.048), (0.214, -0.014), (0.168, -0.006)], 0.036,
                     bevel=0.005, segs=3, name='stock')
        hole = profile([(0.262, -0.014), (0.316, -0.014), (0.316, -0.064)], 0.06, bevel=0.0)
        cut(st, hole)
        st['smooth'] = 35.0
        grime(st, 0.2, 0.04, seed=4)
        box((0.039, 0.016, 0.085), (0, 0.05, 0.25), bevel=0.006, name='cheek-weld')
        profile([(0.19, -0.012), (0.23, -0.024), (0.232, -0.034), (0.2, -0.03), (0.186, -0.02)], 0.014, bevel=0.002, name='stock-latch')
    with mat('poly'):
        pad = box((0.037, 0.128, 0.011), (0, -0.021, 0.343), bevel=0.004, name='butt-pad')
        for i in range(7):
            box((0.038, 0.0045, 0.004), (0, -0.07 + i * 0.016, 0.3495), bevel=0.001, name='pad-rib')
        cyl(0.0066, 0.006, (-0.0195, 0.006, 0.305), axis='x', segs=10, name='sling-socket')
    pistol_grip(0.046, -0.03)
    A.point('muzzle', (0, B, -0.518))

    with part('mag'):
        # local to the pivot at the mouth of the magazine well
        with mat('poly'):
            m = profile([(-0.03, 0.02), (-0.031, -0.05), (-0.04, -0.11), (-0.056, -0.165), (0.008, -0.178), (0.021, -0.11), (0.028, -0.05), (0.03, 0.02)], 0.0215,
                        bevel=0.003, name='magazine')
            for k in range(4):   # grip ribs down both sides
                t = k / 3
                box((0.0235, 0.0035, 0.05), (0, -0.07 - t * 0.075, -0.005 - t * 0.02), rot=(0.12 + t * 0.2, 0, 0), bevel=0.001, name='mag-rib')
            box((0.0255, 0.007, 0.07), (0, -0.1745, -0.0245), rot=(0.2, 0, 0), bevel=0.002, name='floor-plate')
        with mat('brass'):
            cyl(0.0046, 0.04, (0, 0.022, -0.002), segs=8, name='top-round')
            lathe([(0.0046, 0.0), (0.0028, -0.008), (0.0005, -0.016)], (0, 0.022, -0.022), segs=8, name='bullet')
    with part('att_ext'):
        with mat('poly', tint=1.1):
            profile([(-0.056, -0.165), (-0.074, -0.212), (-0.008, -0.228), (0.008, -0.178)], 0.0225, bevel=0.003, name='extension')
            box((0.026, 0.007, 0.07), (0, -0.2245, -0.0425), rot=(0.24, 0, 0), bevel=0.002, name='floor-plate')
    with part('att_optic'):
        red_dot(0.02, 0.057)
    with part('att_iron'):
        iron_sights(0.082, -0.356, 0.057, 0.09)
    with part('att_comp'):
        muzzle_brake(-0.466, B, r=0.0135, length=0.062, ports=3)
    with part('att_sup'):
        suppressor(-0.462, B, r=0.0195, length=0.175)
    with part('att_grip'):
        foregrip(-0.185, B - 0.0245)

    arm((0, 0.96, -0.28), (0, -0.28, -0.96), (0.0165, -0.085, 0.073), (0.2, -0.33, 0.43), pose=GRIP, right=True, seed=1)
    arm((-0.45, 0.2, -0.87), (0.85, 0.3, -0.42), (-0.004, B - 0.0285, -0.25), (-0.25, -0.27, 0.06), pose=CUP, right=False, seed=2)
    return A


ALL = [rifle]

# preview renders: a three-quarter view, the left side, and what the player sees from the hip
HIDE = ('att_optic', 'att_comp', 'att_sup', 'att_ext', 'att_grip')
EYE = {'rifle': (-0.17, 0.175, 0.36)}
VIEWS = {}
for fn in ALL:
    e = EYE.get(fn.__name__, (-0.17, 0.175, 0.36))
    VIEWS[fn.__name__] = [dict(yaw=-55, pitch=14, hide_parts=HIDE, margin=0.62), dict(yaw=-90, pitch=4, hide_parts=('att_iron', 'att_comp'), margin=0.62),
                          dict(eye=e, look=(e[0], e[1], e[2] - 1), fov=64, res=(1120, 630), hide_parts=HIDE),
                          dict(eye=(-0.3, 0.16, 0.12), look=(0.0, -0.03, -0.12), fov=50, hide_parts=HIDE),
                          dict(eye=(0.3, 0.1, 0.3), look=(0.0, -0.05, -0.05), fov=50, hide_parts=HIDE)]
