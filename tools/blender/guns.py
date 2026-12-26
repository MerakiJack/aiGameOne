"""The seven first-person weapons, with the arms that hold them, and their world models.

Each gun is modelled about the game's viewmodel origin (the same frame js/weapons.js animates):
-z is down the barrel, the sight line sits where the game's aim-down-sights position expects it,
and the moving pieces (magazine, bolt, pump, slide, feed cover) are parts with their own pivots.
Attachments from the workshop are parts named att_*; the game shows or hides them.

After each viewmodel a lighter copy without the arms is made (w_rifle, w_shotgun...): the gun a
raider carries and the one lying on the ground to pick up.
"""
import math
import bpy
import bmesh
from mathutils import Matrix
from kit import (TAU, ASSETS, Asset, box, cyl, lathe, profile, tube, strap, sphere, join, cut, mat, part,
                 displace, tint_by, grime, decimate, g2b, tris)
from parts import arm, GRIP, CUP, picatinny, red_dot, iron_sights, suppressor, muzzle_brake, flash_hider, scope, foregrip

ATTS = {'att_optic': (0, 0, 0), 'att_iron': (0, 0, 0), 'att_comp': (0, 0, 0), 'att_grip': (0, 0, 0), 'att_sup': (0, 0, 0)}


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
                    width, bevel=0.007, segs=2, name='grip')
        # stippled side panels read as a slightly lighter, rougher patch
        tint_by(g, lambda p, n: 1.18 if abs(n.x) > 0.9 and p.y < y_top - 0.02 else 1.0)
    return g


def trigger_group(B, z=0.02, front=-0.026, back=0.047, material='metal'):
    """Trigger and guard hanging under a receiver whose underside is at B - 0.054."""
    with mat(material):
        strap([(0, B - 0.078, front), (0, B - 0.0905, front + 0.01), (0, B - 0.092, back - 0.027), (0, B - 0.082, back - 0.007), (0, B - 0.06, back)], 0.011, 0.003, name='guard')
        profile([(0.0, 0.0), (-0.006, -0.011), (-0.004, -0.022), (0.0, -0.021), (0.001, -0.01), (0.006, 0.0)], 0.0055, (0, B - 0.055, z), bevel=0.001, name='trigger')


def right_hand(B, z=0.073, seed=1, x=0.0165):
    """The trigger hand on a pistol grip under a receiver with its bore at B."""
    return arm((0, 0.96, -0.28), (0, -0.28, -0.96), (x, B - 0.109, z), (0.2, B - 0.354, z + 0.357), pose=GRIP, right=True, seed=seed)


def left_hand(y, z, seed=2, x=-0.004):
    """The support hand cupping a fore-end whose underside is at y."""
    return arm((-0.45, 0.2, -0.87), (0.85, 0.3, -0.42), (x, y - 0.0015, z), (x - 0.246, y - 0.268, z + 0.31), pose=CUP, right=False, seed=seed)


# ------------------------------------------------------------------ AR pattern (carbine and marksman rifle)
def ar_core(B, k=1.0, hg_front=-0.38, barrel_end=-0.47, barrel_r=0.0092, tube_stock=True, hg_r=0.0268, slots=4):
    """Upper and lower receiver, controls, barrel, free-float handguard and top rail. B: bore height;
    k stretches the receiver for the larger-calibre rifle. Returns the z of the receiver's front face."""
    f = -0.09 * k
    with mat('metal'):
        profile([(f, B - 0.018), (f, B + 0.0238), (0.104, B + 0.0238), (0.116, B + 0.016), (0.116, B - 0.012), (0.1, B - 0.02), (f + 0.005, B - 0.02)], 0.031 * k, bevel=0.0035, name='upper')
        cyl(0.0182 * k, 0.1 - f, (0, B, (0.1 + f) / 2), segs=18, name='upper-round')
        box((0.003, 0.017, 0.062 * k), (0.0175 * k, B - 0.001, -0.032 * k), bevel=0.001, name='dust-cover')
        cyl(0.0014, 0.064 * k, (0.0182 * k, B - 0.0105, -0.032 * k), segs=6, name='cover-hinge')
        profile([(0.0, 0.0), (0.018, 0.0), (0.018, 0.012), (0.006, 0.014)], 0.008, (0.0185 * k, B - 0.004, 0.004), bevel=0.0015, name='deflector')
        cyl(0.0062, 0.03, (0.0215 * k, B + 0.004, 0.05), rot=(0, -0.5, 0), segs=10, bevel=0.001, name='forward-assist')
        cyl(0.0078, 0.006, (0.0288 * k, B + 0.004, 0.0635), rot=(0, -0.5, 0), segs=10, bevel=0.001, name='assist-cap')
        profile([(f + 0.001, B - 0.018), (f - 0.004, B - 0.074), (-0.03, B - 0.08), (-0.022, B - 0.056), (0.046, B - 0.054), (0.062, B - 0.05), (0.108, B - 0.04),
                 (0.12, B - 0.026), (0.12, B - 0.016), (0.1, B - 0.018)], 0.0245 * k, bevel=0.003, name='lower')
        profile([(f - 0.002, B - 0.054), (f - 0.005, B - 0.076), (-0.029, B - 0.082), (-0.026, B - 0.06)], 0.0285 * k, bevel=0.003, name='magwell-flare')
        cyl(0.0172, 0.016, (0, B, 0.118), segs=16, bevel=0.0015, name='tube-ring')
        if tube_stock:
            cyl(0.0146, 0.185, (0, B, 0.212), segs=14, name='buffer-tube')
            cyl(0.0185, 0.011, (0, B, 0.132), segs=12, bevel=0.0012, name='castle-nut')
            box((0.03, 0.036, 0.003), (0, B - 0.003, 0.1245), bevel=0.001, name='end-plate')
        # barrel: chamber end, gas block, stepped down to the muzzle
        gb = f - 0.158 * k
        lathe([(barrel_r * 1.36, f), (barrel_r * 1.36, f - 0.05), (barrel_r * 1.22, f - 0.055), (barrel_r * 1.22, gb + 0.013), (barrel_r * 1.04, gb - 0.014),
               (barrel_r, barrel_end + 0.03), (barrel_r * 0.94, barrel_end + 0.026), (barrel_r * 0.94, barrel_end)], (0, B, 0), segs=14, name='barrel')
        box((0.024, 0.03, 0.026), (0, B + 0.003, gb), bevel=0.004, name='gas-block')
        cyl(0.0026, f - gb, (0, B + 0.0165, (f + gb) / 2), segs=6, name='gas-tube')
        cyl(hg_r * 0.98, 0.014, (0, B, f - 0.007), segs=16, bevel=0.0015, name='barrel-nut')
        box((0.018, 0.0075, 0.03), (0, B + 0.0205, 0.118), bevel=0.0015, name='charging-handle')
        box((0.052, 0.0085, 0.011), (0, B + 0.0205, 0.13), bevel=0.002, name='charging-T')
        box((0.012, 0.007, 0.016), (-0.022, B + 0.0205, 0.124), bevel=0.0015, name='latch')
        w = 0.0135 * k
        box((0.004, 0.02, 0.011), (-w, B - 0.0235, -0.018), bevel=0.001, name='bolt-catch')
        box((0.0045, 0.011, 0.014), (-w - 0.0007, B - 0.013, -0.02), bevel=0.001, name='bolt-catch-paddle')
        cyl(0.0052, 0.004, (-w, B - 0.034, 0.062), axis='x', segs=10, name='selector')
        box((0.0035, 0.0055, 0.02), (-w - 0.0017, B - 0.034, 0.052), bevel=0.001, rot=(0.25, 0, 0), name='selector-lever')
        cyl(0.0042, 0.005, (w, B - 0.036, -0.012), axis='x', segs=8, name='mag-release')
        box((0.003, 0.009, 0.016), (w, B - 0.036, -0.018), bevel=0.001, name='mag-release-bar')
    trigger_group(B)
    pins([(sx * 0.0128 * k, B + y, z) for sx in (-1, 1) for (y, z) in ((-0.028, f + 0.016), (-0.024, 0.094), (-0.045, 0.022), (-0.041, 0.037))], r=0.0028, length=0.003)
    picatinny(0.1, hg_front + 0.002, B + 0.033)
    # free-float handguard: an octagonal tube with M-LOK slots on seven faces
    with mat('tan'):
        L = (f - 0.002) - hg_front
        zc = (f - 0.002 + hg_front) / 2
        hg = cyl(hg_r, L, (0, B, zc), segs=8, rot=(0, 0, math.pi / 8), bevel=0.002, name='handguard')
        bore = cyl(hg_r * 0.78, L + 0.02, (0, B, zc), segs=14)
        cutters = []
        pitch = (L - 0.05) / slots
        for a_i in range(8):
            if a_i == 2:
                continue    # the top face carries the rail
            a = a_i * math.pi / 4
            for i in range(slots):
                cutters.append(box((0.016, 0.0072, pitch * 0.6), (math.cos(a) * hg_r * 0.9, B + math.sin(a) * hg_r * 0.9, f - 0.05 - i * pitch), rot=(0, 0, a)))
        cut(hg, [bore, join(cutters)])
        hg['smooth'] = 30.0
        grime(hg, 0.22, 0.03, seed=2)
    return f


def stanag(curved=True, length=0.165, material='poly', width=0.0215):
    """A box magazine, local to a pivot at the mouth of the magazine well."""
    L = length
    with mat(material):
        if curved:
            profile([(-0.03, 0.02), (-0.031, -0.05), (-0.04, -L * 0.67), (-0.056, -L), (0.008, -L - 0.013), (0.021, -L * 0.67), (0.028, -0.05), (0.03, 0.02)], width, bevel=0.003, name='magazine')
            for i in range(4):
                t = i / 3
                box((width + 0.002, 0.0035, 0.05), (0, -0.07 - t * (L - 0.09), -0.005 - t * 0.02), rot=(0.12 + t * 0.2, 0, 0), bevel=0.001, name='mag-rib')
            box((width + 0.004, 0.007, 0.07), (0, -L - 0.0095, -0.0245), rot=(0.2, 0, 0), bevel=0.002, name='floor-plate')
        else:
            profile([(-0.036, 0.02), (-0.037, -L), (0.034, -L - 0.004), (0.035, 0.02)], width, bevel=0.003, name='magazine')
            for i in range(3):
                box((width + 0.002, L * 0.5, 0.006), (0, -L * 0.6, -0.02 + i * 0.02), bevel=0.001, name='mag-rib')
            box((width + 0.004, 0.008, 0.078), (0, -L - 0.006, -0.001), rot=(0.05, 0, 0), bevel=0.002, name='floor-plate')
    with mat('brass'):
        cyl(0.0046, 0.04, (0, 0.022, -0.002), segs=8, name='top-round')
        lathe([(0.0046, 0.0), (0.0028, -0.008), (0.0005, -0.016)], (0, 0.022, -0.022), segs=8, name='bullet')


def rifle():
    B = 0.024      # bore axis; the rail top is 33 mm above it, the sight line 66 mm
    A = Asset('rifle', {'mag': (0, B - 0.054, -0.055), 'att_ext': (0, B - 0.054, -0.055), **ATTS}, ao=0.035)
    ar_core(B)
    flash_hider(-0.468, B, r=0.0108, length=0.046)
    with mat('tan'):
        # collapsible stock: a skeleton body on the buffer tube, latch underneath
        st = profile([(0.165, B + 0.022), (0.322, B + 0.022), (0.336, B + 0.016), (0.338, B - 0.106), (0.322, B - 0.114), (0.276, B - 0.072), (0.214, B - 0.038), (0.168, B - 0.03)],
                     0.036, bevel=0.005, segs=2, name='stock')
        cut(st, profile([(0.262, B - 0.038), (0.316, B - 0.038), (0.316, B - 0.088)], 0.06))
        st['smooth'] = 35.0
        grime(st, 0.2, 0.04, seed=4)
        box((0.039, 0.016, 0.085), (0, B + 0.026, 0.25), bevel=0.006, segs=2, name='cheek-weld')
        profile([(0.19, B - 0.036), (0.23, B - 0.048), (0.232, B - 0.058), (0.2, B - 0.054), (0.186, B - 0.044)], 0.014, bevel=0.002, name='stock-latch')
    with mat('poly'):
        box((0.037, 0.128, 0.011), (0, B - 0.045, 0.343), bevel=0.004, name='butt-pad')
        for i in range(7):
            box((0.038, 0.0045, 0.004), (0, B - 0.094 + i * 0.016, 0.3495), bevel=0.001, name='pad-rib')
        cyl(0.0066, 0.006, (-0.0195, B - 0.018, 0.305), axis='x', segs=10, name='sling-socket')
    pistol_grip(0.046, B - 0.054)
    A.point('muzzle', (0, B, -0.518))
    with part('mag'):
        stanag(True)
    with part('att_ext'):
        with mat('poly', tint=1.1):
            profile([(-0.056, -0.165), (-0.074, -0.212), (-0.008, -0.228), (0.008, -0.178)], 0.0225, bevel=0.003, name='extension')
            box((0.026, 0.007, 0.07), (0, -0.2245, -0.0425), rot=(0.24, 0, 0), bevel=0.002, name='floor-plate')
    with part('att_optic'):
        red_dot(0.02, B + 0.033)
    with part('att_iron'):
        iron_sights(0.082, -0.356, B + 0.033, B + 0.066)
    with part('att_comp'):
        muzzle_brake(-0.466, B, r=0.0135, length=0.062, ports=3)
    with part('att_sup'):
        suppressor(-0.462, B, r=0.0195, length=0.175)
    with part('att_grip'):
        foregrip(-0.165, B - 0.0245)
    right_hand(B)
    left_hand(B - 0.027, -0.25)
    A.point('grip', (0, B - 0.105, 0.075))
    A.point('fore', (0, B - 0.03, -0.25))
    return A


def dmr():
    B = 0.015      # the scope sits at y = 0.093, where the game's aim position looks for it
    k = 1.14
    A = Asset('dmr', {'mag': (0, B - 0.054, -0.062), 'att_ext': (0, B - 0.054, -0.062), 'att_comp': (0, 0, 0), 'att_grip': (0, 0, 0), 'att_sup': (0, 0, 0)}, ao=0.035)
    ar_core(B, k=k, hg_front=-0.5, barrel_end=-0.615, barrel_r=0.0104, tube_stock=False, hg_r=0.0285, slots=6)
    muzzle_brake(-0.612, B, r=0.0128, length=0.05, ports=2, tint=0.85)
    scope(-0.01, 0.093, length=0.31, r_tube=0.0155, r_obj=0.0255, r_eye=0.0215, rings_top=B + 0.033)
    with mat('tan'):
        # fixed precision stock with an adjustable cheek riser and a hook under the toe
        st = profile([(0.12, B + 0.02), (0.36, B + 0.02), (0.375, B + 0.012), (0.375, B - 0.112), (0.36, B - 0.12), (0.325, B - 0.118), (0.305, B - 0.085), (0.25, B - 0.07),
                      (0.19, B - 0.046), (0.12, B - 0.04)], 0.04, bevel=0.006, segs=2, name='stock')
        cut(st, profile([(0.2, B - 0.012), (0.3, B - 0.012), (0.3, B - 0.05), (0.215, B - 0.034)], 0.07))
        st['smooth'] = 35.0
        grime(st, 0.2, 0.04, seed=7)
        box((0.042, 0.02, 0.11), (0, B + 0.033, 0.25), bevel=0.007, segs=2, name='cheek-riser')
    with mat('metal', tint=0.8):
        for z in (0.215, 0.285):
            cyl(0.004, 0.016, (0, B + 0.02, z), axis='y', segs=8, name='riser-post')
        cyl(0.0075, 0.008, (0.0215, B - 0.03, 0.24), axis='x', segs=10, name='riser-knob')
    with mat('poly'):
        box((0.041, 0.134, 0.012), (0, B - 0.05, 0.381), bevel=0.004, name='butt-pad')
        for i in range(7):
            box((0.042, 0.0045, 0.004), (0, B - 0.1 + i * 0.017, 0.388), bevel=0.001, name='pad-rib')
    pistol_grip(0.046, B - 0.054)
    A.point('muzzle', (0, B, -0.665))
    with part('mag'):
        stanag(False, length=0.105, width=0.0245)
    with part('att_ext'):
        with mat('poly', tint=1.1):
            profile([(-0.037, -0.103), (-0.038, -0.165), (0.033, -0.169), (0.034, -0.107)], 0.025, bevel=0.003, name='extension')
            box((0.029, 0.008, 0.078), (0, -0.171, -0.002), rot=(0.05, 0, 0), bevel=0.002, name='floor-plate')
    with part('att_comp'):
        muzzle_brake(-0.61, B, r=0.0152, length=0.07, ports=3)
    with part('att_sup'):
        suppressor(-0.606, B, r=0.021, length=0.19)
    with part('att_grip'):
        foregrip(-0.2, B - 0.0262)
    right_hand(B)
    left_hand(B - 0.0285, -0.3)
    A.point('grip', (0, B - 0.105, 0.075))
    A.point('fore', (0, B - 0.03, -0.3))
    return A


# ------------------------------------------------------------------ SMG
def smg():
    B = 0.012
    top = B + 0.033
    A = Asset('smg', {'mag': (0, B - 0.07, -0.066), 'att_ext': (0, B - 0.07, -0.066), **ATTS}, ao=0.035)
    with mat('metal'):
        profile([(-0.1, B - 0.02), (-0.1, B + 0.0238), (0.108, B + 0.0238), (0.122, B + 0.012), (0.122, B - 0.02)], 0.035, bevel=0.004, name='upper')
        box((0.003, 0.014, 0.042), (0.0175, B + 0.002, -0.03), bevel=0.001, name='ejection-port')
        # barrel with a three-lug muzzle
        lathe([(0.0098, -0.1), (0.0098, -0.215), (0.0082, -0.22), (0.0082, -0.262), (0.0092, -0.264), (0.0092, -0.272), (0.0082, -0.274), (0.0082, -0.286)],
              (0, B, 0), segs=12, name='barrel')
        for i in range(3):
            a = i * TAU / 3 + 0.5
            box((0.005, 0.0045, 0.008), (math.cos(a) * 0.0095, B + math.sin(a) * 0.0095, -0.268), rot=(0, 0, a), name='lug')
        # charging handle on the left, forward of the port
        cyl(0.004, 0.022, (-0.026, B + 0.008, -0.085), axis='x', segs=8, name='charging-stem')
        cyl(0.0068, 0.012, (-0.036, B + 0.008, -0.085), axis='x', segs=10, bevel=0.0015, name='charging-knob')
        box((0.002, 0.007, 0.075), (-0.0178, B + 0.008, -0.055), name='charging-slot')
        box((0.0045, 0.008, 0.02), (-0.0165, B - 0.03, 0.05), bevel=0.001, rot=(0.3, 0, 0), name='selector')
        box((0.004, 0.014, 0.01), (-0.0165, B - 0.026, -0.02), bevel=0.001, name='bolt-release')
    with mat('poly'):
        low = profile([(-0.098, B - 0.02), (-0.1, B - 0.082), (-0.036, B - 0.086), (-0.03, B - 0.056), (0.046, B - 0.054), (0.1, B - 0.045), (0.122, B - 0.03), (0.122, B - 0.02)],
                      0.031, bevel=0.004, name='lower')
        grime(low, 0.12, 0.03, seed=3)
        cyl(0.0045, 0.006, (0.016, B - 0.04, -0.02), axis='x', segs=8, name='mag-release')
        # vented handguard round the barrel
        hg = cyl(0.0245, 0.118, (0, B, -0.16), segs=8, rot=(0, 0, math.pi / 8), bevel=0.002, name='handguard')
        bore = cyl(0.019, 0.14, (0, B, -0.16), segs=12)
        cutters = []
        for a_i in range(8):
            if a_i == 2:
                continue
            a = a_i * math.pi / 4
            for i in range(2):
                cutters.append(box((0.016, 0.0072, 0.03), (math.cos(a) * 0.022, B + math.sin(a) * 0.022, -0.135 - i * 0.05), rot=(0, 0, a)))
        cut(hg, [bore, join(cutters)])
        hg['smooth'] = 30.0
        box((0.03, 0.01, 0.03), (0, B - 0.029, -0.115), bevel=0.003, name='hand-stop')
        # folding stock: a hinge block, a skeleton strut and a butt plate
        box((0.03, 0.036, 0.014), (0, B, 0.128), bevel=0.003, name='stock-hinge')
        st = profile([(0.132, B + 0.016), (0.296, B + 0.016), (0.308, B + 0.008), (0.308, B - 0.09), (0.292, B - 0.094), (0.282, B - 0.032), (0.132, B - 0.014)], 0.02, bevel=0.004, name='stock')
        cut(st, profile([(0.146, B + 0.006), (0.28, B + 0.006), (0.272, B - 0.02), (0.146, B - 0.006)], 0.05))
        st['smooth'] = 35.0
        box((0.03, 0.118, 0.01), (0, B - 0.038, 0.313), bevel=0.004, name='butt-plate')
    pins([(sx * 0.016, B + y, z) for sx in (-1, 1) for (y, z) in ((-0.03, -0.088), (-0.03, 0.1), (-0.044, 0.024))], r=0.003, length=0.003)
    with mat('metal', tint=0.7):
        cyl(0.0045, 0.036, (0, B, 0.128), axis='y', segs=8, name='hinge-pin')
    trigger_group(B)
    picatinny(0.104, -0.216, top)
    pistol_grip(0.046, B - 0.054, material='poly')
    A.point('muzzle', (0, B, -0.29))
    with part('mag'):
        with mat('poly'):
            profile([(-0.02, 0.022), (-0.024, -0.075), (-0.032, -0.15), (0.006, -0.156), (0.014, -0.075), (0.018, 0.022)], 0.021, bevel=0.003, name='magazine')
            box((0.0245, 0.008, 0.044), (0, -0.157, -0.014), rot=(0.12, 0, 0), bevel=0.002, name='floor-plate')
            for i in range(3):
                box((0.0225, 0.05, 0.004), (0, -0.1, -0.02 + i * 0.011), rot=(0.1, 0, 0), bevel=0.001, name='mag-rib')
        with mat('brass'):
            cyl(0.0042, 0.026, (0, 0.024, -0.002), segs=8, name='top-round')
    with part('att_ext'):
        with mat('poly', tint=1.1):
            profile([(-0.032, -0.15), (-0.044, -0.215), (-0.006, -0.223), (0.006, -0.156)], 0.022, bevel=0.003, name='extension')
            box((0.0255, 0.008, 0.044), (0, -0.223, -0.027), rot=(0.18, 0, 0), bevel=0.002, name='floor-plate')
    with part('att_optic'):
        red_dot(0.0, top)
    with part('att_iron'):
        iron_sights(0.086, -0.2, top, top + 0.033)
    with part('att_comp'):
        muzzle_brake(-0.276, B, r=0.0125, length=0.05, ports=2)
    with part('att_sup'):
        suppressor(-0.27, B, r=0.019, length=0.15)
    with part('att_grip'):
        foregrip(-0.112, B - 0.034, length=0.07)
    right_hand(B)
    left_hand(B - 0.025, -0.165)
    A.point('grip', (0, B - 0.105, 0.075))
    A.point('fore', (0, B - 0.03, -0.165))
    return A


# ------------------------------------------------------------------ bolt-action sniper rifle
def sniper():
    B = 0.03       # scope axis at y = 0.088
    A = Asset('sniper', {'mag': (0, B - 0.05, -0.04), 'bolt': (0, B, 0.075), 'att_ext': (0, B - 0.05, -0.04), 'att_comp': (0, 0, 0), 'att_grip': (0, 0, 0), 'att_sup': (0, 0, 0)}, ao=0.04)
    with mat('metal'):
        act = cyl(0.0178, 0.215, (0, B, -0.0225), segs=18, name='action')
        cut(act, box((0.03, 0.016, 0.07), (0.014, B + 0.004, -0.02)))                    # ejection port
        act['smooth'] = 40.0
        box((0.026, 0.008, 0.2), (0, B + 0.016, -0.02), bevel=0.002, name='bridge')
        # heavy barrel with a recoil lug and a threaded muzzle
        lathe([(0.0165, -0.13), (0.0165, -0.15), (0.0142, -0.165), (0.0118, -0.74), (0.0105, -0.744), (0.0105, -0.775)], (0, B, 0), segs=16, name='barrel')
        trigger_group(B, z=0.035, front=-0.01, back=0.075)
    with mat('metal', tint=0.45):
        for i in range(6):   # flutes read as dark grooves
            a = i * TAU / 6
            box((0.0045, 0.0016, 0.36), (math.cos(a) * 0.0131, B + math.sin(a) * 0.0131, -0.42), rot=(0, 0, a + math.pi / 2), name='flute')
    muzzle_brake(-0.772, B, r=0.0138, length=0.058, ports=2, tint=0.8)
    picatinny(0.078, -0.118, B + 0.022, material='metal', tint=0.8)
    scope(-0.035, 0.088, length=0.35, r_tube=0.017, r_obj=0.029, r_eye=0.0235, rings_top=B + 0.022)
    with mat('tan'):
        # thumbhole chassis: fore-end, grip and butt in one piece
        st = profile([(-0.43, B - 0.048), (-0.43, B - 0.014), (-0.135, B - 0.012), (0.105, B - 0.012), (0.14, B + 0.004), (0.385, B + 0.004), (0.402, B - 0.004), (0.402, B - 0.118),
                      (0.37, B - 0.124), (0.31, B - 0.1), (0.21, B - 0.075), (0.165, B - 0.135), (0.105, B - 0.135), (0.082, B - 0.062), (0.01, B - 0.058), (-0.06, B - 0.052)],
                     0.046, bevel=0.007, segs=2, name='chassis')
        cut(st, profile([(0.148, B - 0.02), (0.3, B - 0.02), (0.286, B - 0.056), (0.2, B - 0.06), (0.168, B - 0.05)], 0.08))
        st['smooth'] = 35.0
        grime(st, 0.22, 0.05, seed=5)
    with mat('poly'):
        box((0.042, 0.026, 0.135), (0, B + 0.016, 0.265), bevel=0.008, segs=2, name='cheek-piece')
        box((0.047, 0.126, 0.013), (0, B - 0.058, 0.409), bevel=0.005, name='butt-pad')
        for sx in (-1, 1):
            cyl(0.0055, 0.006, (sx * 0.024, B + 0.004, 0.265), axis='x', segs=8, name='cheek-screw')
        # bipod folded back under the fore-end
        box((0.03, 0.014, 0.03), (0, B - 0.054, -0.395), bevel=0.003, name='bipod-block')
    with mat('metal', tint=0.8):
        for sx in (-1, 1):
            tube([(sx * 0.013, B - 0.058, -0.395), (sx * 0.02, B - 0.062, -0.3), (sx * 0.021, B - 0.062, -0.19)], [0.0052, 0.0052, 0.0046], segs=6, sub=0, name='bipod-leg')
            cyl(0.0064, 0.02, (sx * 0.021, B - 0.062, -0.178), segs=6, name='bipod-foot')
    A.point('muzzle', (0, B, -0.835))
    with part('bolt'):
        # local to the bolt axis: the shroud behind the action and the handle on the right
        with mat('metal', tint=0.9):
            cyl(0.0125, 0.05, (0, 0, 0.035), segs=12, bevel=0.002, name='bolt-shroud')
            cyl(0.0062, 0.012, (0, 0, 0.064), segs=8, name='cocking-piece')
            tube([(0.012, 0.0, 0.0), (0.03, -0.012, 0.004), (0.046, -0.03, 0.006)], [0.0052, 0.0048, 0.0045], segs=6, sub=1, name='bolt-handle')
        with mat('poly'):
            sphere(0.0105, (0.05, -0.035, 0.006), segs=10, rings=7)
    with part('mag'):
        with mat('poly'):
            box((0.031, 0.06, 0.088), (0, -0.022, 0), bevel=0.004, name='magazine')
            box((0.034, 0.008, 0.092), (0, -0.054, 0), bevel=0.002, name='floor-plate')
    with part('att_ext'):
        with mat('poly', tint=1.1):
            box((0.032, 0.045, 0.088), (0, -0.075, 0), bevel=0.004, name='extension')
            box((0.034, 0.008, 0.092), (0, -0.1, 0), bevel=0.002, name='floor-plate')
    with part('att_comp'):
        muzzle_brake(-0.77, B, r=0.0165, length=0.075, ports=3)
    with part('att_sup'):
        suppressor(-0.766, B, r=0.0225, length=0.21)
    with part('att_grip'):
        foregrip(-0.2, B - 0.048)
    arm((0, 0.97, -0.24), (0, -0.24, -0.97), (0.024, B - 0.098, 0.118), (0.21, B - 0.34, 0.47), pose=GRIP, right=True, seed=1)
    left_hand(B - 0.048, -0.27)
    A.point('grip', (0, B - 0.1, 0.12))
    A.point('fore', (0, B - 0.05, -0.27))
    return A


# ------------------------------------------------------------------ belt-fed machine gun
def lmg():
    B = 0.03
    top = 0.075    # rail on the feed cover; sights 33 mm above it
    A = Asset('lmg', {'mag': (-0.07, B - 0.1, -0.08), 'cover': (0, B + 0.024, 0.14), 'att_ext': (-0.07, B - 0.1, -0.08), 'att_optic': (0, 0, 0), 'att_iron': (0, 0, 0),
                      'att_comp': (0, 0, 0), 'att_grip': (0, 0, 0)}, ao=0.04)
    with mat('metal'):
        rc = profile([(-0.19, B - 0.046), (-0.19, B + 0.02), (0.15, B + 0.02), (0.165, B + 0.008), (0.165, B - 0.04), (0.1, B - 0.05)], 0.05, bevel=0.004, name='receiver')
        grime(rc, 0.18, 0.04, seed=6)
        box((0.054, 0.005, 0.11), (0, B + 0.021, -0.045), bevel=0.001, name='feed-tray')
        box((0.003, 0.02, 0.07), (0.0255, B - 0.01, -0.06), bevel=0.001, name='ejection-port')
        for sx in (-1, 1):   # stamped ribs along the receiver
            box((0.002, 0.006, 0.26), (sx * 0.0255, B - 0.03, -0.02), bevel=0.0008, name='rib')
        # heavy barrel, gas cylinder beneath it, flash hider
        lathe([(0.0155, -0.19), (0.0155, -0.22), (0.013, -0.235), (0.0125, -0.68), (0.011, -0.684), (0.011, -0.705)], (0, B, 0), segs=14, name='barrel')
        lathe([(0.0105, -0.19), (0.0105, -0.52), (0.0118, -0.522), (0.0118, -0.552), (0.0, -0.552)], (0, B - 0.031, 0), segs=12, name='gas-cylinder')
        box((0.02, 0.034, 0.022), (0, B - 0.016, -0.535), bevel=0.003, name='gas-port-block')
        # charging handle on the right, carrying handle offset to the right of the sight line
        box((0.014, 0.012, 0.02), (0.031, B - 0.02, 0.02), bevel=0.003, name='charging-handle')
        tube([(0.026, B + 0.012, -0.235), (0.037, B + 0.05, -0.262), (0.037, B + 0.052, -0.335), (0.026, B + 0.012, -0.362)], 0.0052, segs=6, sub=2, name='carry-handle')
        trigger_group(B, z=0.035, front=-0.012, back=0.075)
    flash_hider(-0.702, B, r=0.014, length=0.055)
    with mat('tan'):
        hg = profile([(-0.44, B - 0.056), (-0.44, B - 0.006), (-0.2, B - 0.004), (-0.2, B - 0.056), (-0.22, B - 0.062), (-0.42, B - 0.062)], 0.058, bevel=0.009, segs=2, name='handguard')
        cut(hg, join([box((0.08, 0.008, 0.03), (0, B - 0.03, -0.25 - i * 0.045)) for i in range(4)]))
        hg['smooth'] = 35.0
        grime(hg, 0.22, 0.04, seed=8)
        st = profile([(0.165, B + 0.02), (0.4, B + 0.024), (0.42, B + 0.016), (0.42, B - 0.092), (0.4, B - 0.098), (0.3, B - 0.056), (0.165, B - 0.04)], 0.046, bevel=0.009, segs=2, name='stock')
        grime(st, 0.2, 0.05, seed=9)
    with mat('poly'):
        box((0.048, 0.118, 0.013), (0, B - 0.037, 0.426), bevel=0.005, name='butt-pad')
        profile([(0.405, B + 0.03), (0.428, B + 0.03), (0.428, B + 0.052), (0.42, B + 0.056), (0.3, B + 0.03)], 0.04, bevel=0.003, name='shoulder-rest')
    with mat('metal', tint=0.8):
        for sx in (-1, 1):   # bipod folded back along the gas cylinder
            tube([(sx * 0.012, B - 0.036, -0.545), (sx * 0.022, B - 0.05, -0.46), (sx * 0.024, B - 0.052, -0.3)], [0.0052, 0.005, 0.0046], segs=6, sub=0, name='bipod-leg')
            cyl(0.0064, 0.02, (sx * 0.024, B - 0.052, -0.288), segs=6, name='bipod-foot')
    pistol_grip(0.06, B - 0.046, material='poly', length=0.098)
    A.point('muzzle', (0, B, -0.762))
    with part('cover'):
        # local to the hinge at the back of the feed cover
        with mat('metal'):
            cv = profile([(-0.25, -0.004), (-0.25, 0.008), (-0.235, 0.0115), (-0.012, 0.0115), (0.0, 0.004), (0.0, -0.004)], 0.054, bevel=0.003, name='feed-cover')
            grime(cv, 0.15, 0.03, seed=3)
            cyl(0.005, 0.058, (0, 0.0, 0.0), axis='x', segs=8, name='hinge')
            box((0.012, 0.01, 0.02), (0.0, 0.004, -0.245), bevel=0.002, name='cover-latch')
        picatinny(-0.02, -0.225, top - (B + 0.024))
    with part('mag'):
        # the belt box hangs on the left; the belt climbs out of it into the feed tray
        with mat('sleeve'):
            bag = box((0.082, 0.13, 0.15), (0, 0, 0), bevel=0.016, segs=2, name='belt-bag')
            displace(bag, 0.0035, scale=0.04, seed=3)
            bag['smooth'] = 180.0
        with mat('poly'):
            box((0.086, 0.016, 0.154), (0, 0.066, 0), bevel=0.003, name='bag-frame')
            box((0.02, 0.05, 0.05), (0.046, 0.04, 0), bevel=0.003, name='bag-hanger')
        for i in range(6):
            x = 0.035 - i * 0.0128
            y = 0.122 - (i * 0.0032 + max(0, i - 3) * 0.013)
            with mat('brass'):
                cyl(0.0056, 0.044, (x, y, 0.035), segs=8, name='round')
                lathe([(0.0056, 0.0), (0.0034, -0.01), (0.0006, -0.022)], (x, y, 0.013), segs=8, name='bullet')
            if i < 5:
                with mat('metal', tint=0.6):
                    box((0.011, 0.005, 0.016), (x - 0.0064, y - 0.0015, 0.04), name='link')
    with part('att_ext'):
        with mat('sleeve', tint=0.9):
            b2 = box((0.084, 0.05, 0.152), (0, -0.086, 0), bevel=0.014, segs=2, name='bag-extension')
            displace(b2, 0.003, scale=0.04, seed=4)
            b2['smooth'] = 180.0
    with part('att_optic'):
        red_dot(-0.0, top)
    with part('att_iron'):
        iron_sights(0.09, -0.66, top, top + 0.033, top_front=B + 0.0125)
    with part('att_comp'):
        muzzle_brake(-0.7, B, r=0.0175, length=0.072, ports=3)
    with part('att_grip'):
        foregrip(-0.26, B - 0.062)
    right_hand(B, z=0.087)
    left_hand(B - 0.062, -0.34)
    A.point('grip', (0, B - 0.105, 0.09))
    A.point('fore', (0, B - 0.06, -0.34))
    return A


# ------------------------------------------------------------------ pump shotgun
def shotgun():
    B = 0.03       # the bead on the muzzle sits at y = 0.055
    A = Asset('shotgun', {'pump': (0, B - 0.031, -0.3), 'att_ext': (0, 0, 0), 'att_choke': (0, 0, 0), 'att_grip': (0, B - 0.031, -0.3)}, ao=0.04)
    with mat('metal'):
        rc = profile([(-0.105, B - 0.048), (-0.105, B + 0.019), (0.085, B + 0.019), (0.125, B + 0.004), (0.128, B - 0.03), (0.07, B - 0.05), (-0.03, B - 0.052)], 0.036, bevel=0.006, segs=2, name='receiver')
        grime(rc, 0.16, 0.04, seed=4)
        box((0.003, 0.02, 0.075), (0.0185, B - 0.002, -0.03), bevel=0.001, name='ejection-port')
        box((0.022, 0.003, 0.08), (0, B - 0.0515, -0.03), bevel=0.001, name='loading-port')
        lathe([(0.0138, -0.105), (0.0138, -0.14), (0.0125, -0.15), (0.0125, -0.578), (0.0098, -0.578), (0.0098, -0.54), (0.0, -0.54)], (0, B, 0), segs=16, name='barrel')
        lathe([(0.0128, -0.105), (0.0128, -0.492), (0.0138, -0.494), (0.0138, -0.512), (0.011, -0.516), (0.0, -0.516)], (0, B - 0.031, 0), segs=14, name='magazine-tube')
        profile([(-0.02, -0.049), (-0.0185, -0.012), (-0.012, 0.014), (0.012, 0.014), (0.0185, -0.012), (0.02, -0.049), (0.012, -0.062), (-0.012, -0.062)], 0.014, (0, B + 0.004, -0.47), plane='xy',
                bevel=0.002, name='barrel-clamp')
        # ghost-ring rear sight on the receiver
        box((0.022, 0.006, 0.02), (0, B + 0.021, 0.085), bevel=0.0015, name='rear-sight-base')
        for sx in (-1, 1):
            box((0.004, 0.012, 0.01), (sx * 0.0075, 0.049, 0.085), bevel=0.001, name='rear-sight-ear')
        cyl(0.004, 0.007, (0.02, B - 0.03, 0.092), axis='x', segs=8, name='safety')
        strap([(0, B - 0.05, 0.03), (0, B - 0.068, 0.04), (0, B - 0.07, 0.085), (0, B - 0.05, 0.112)], 0.012, 0.003, name='guard')
        profile([(0.0, 0.0), (-0.006, -0.011), (-0.004, -0.02), (0.0, -0.019), (0.001, -0.01), (0.006, 0.0)], 0.0055, (0, B - 0.048, 0.078), bevel=0.001, name='trigger')
    with mat('brass'):
        sphere(0.003, (0, 0.052, -0.566), segs=8, rings=6)
    with mat('dot'):
        box((0.002, 0.002, 0.002), (0, 0.0535, -0.5645), name='bead-tip')
    with mat('wood'):
        st = profile([(0.122, B + 0.004), (0.19, B - 0.01), (0.26, B - 0.006), (0.41, B - 0.02), (0.418, B - 0.03), (0.418, B - 0.148), (0.4, B - 0.154), (0.3, B - 0.108), (0.235, B - 0.098),
                      (0.2, B - 0.112), (0.165, B - 0.108), (0.15, B - 0.07), (0.126, B - 0.048)], 0.04, bevel=0.013, segs=3, name='stock')
        grime(st, 0.3, 0.06, seed=11)
    with mat('poly'):
        box((0.042, 0.124, 0.014), (0, B - 0.09, 0.425), bevel=0.005, name='recoil-pad')
    A.point('muzzle', (0, B, -0.585))
    with part('pump'):
        with mat('wood'):
            ridges = [(0.0205, 0.088)]
            for i in range(8):
                z = 0.075 - i * 0.02
                ridges += [(0.0245, z), (0.0245, z - 0.012), (0.0225, z - 0.014), (0.0225, z - 0.018)]
            ridges += [(0.0205, -0.088)]
            f = lathe(ridges[::-1], (0, 0.002, 0), segs=14, name='forend')
            grime(f, 0.3, 0.05, seed=12)
            f['smooth'] = 50.0
        with mat('metal', tint=0.85):
            for sx in (-1, 1):
                box((0.003, 0.009, 0.14), (sx * 0.0155, 0.014, 0.15), name='action-bar')
    with part('att_ext'):
        with mat('metal'):
            lathe([(0.0128, -0.49), (0.0128, -0.566), (0.0142, -0.568), (0.0142, -0.586), (0.011, -0.59), (0.0, -0.59)], (0, B - 0.031, 0), segs=14, name='tube-extension')
            profile([(-0.018, -0.045), (-0.017, -0.012), (-0.011, 0.013), (0.011, 0.013), (0.017, -0.012), (0.018, -0.045), (0.011, -0.06), (-0.011, -0.06)], 0.012, (0, B + 0.004, -0.545),
                    plane='xy', bevel=0.002, name='extension-clamp')
    with part('att_choke'):
        with mat('poly', tint=1.2):
            ck = lathe([(0.0128, -0.57), (0.0152, -0.572), (0.0152, -0.615), (0.014, -0.62), (0.0102, -0.62), (0.0102, -0.58), (0.0, -0.58)], (0, B, 0), segs=16, name='choke')
            cut(ck, join([box((0.05, 0.004, 0.006), (0, B, -0.585 - i * 0.009), rot=(0, 0, i * 0.8)) for i in range(4)]))
            ck['smooth'] = 35.0
    with part('att_grip'):
        foregrip(0.012, -0.0235, length=0.07)
    arm((0, 0.9, -0.44), (0, -0.44, -0.9), (0.0215, B - 0.078, 0.172), (0.21, B - 0.33, 0.5), pose=GRIP, right=True, seed=1)
    with part('pump'):          # the support hand rides the fore-end
        left_hand(-0.025, 0.0)
    A.point('grip', (0, B - 0.08, 0.17))
    A.point('fore', (0, B - 0.056, -0.3))
    return A


# ------------------------------------------------------------------ pistol
def pistol():
    B = 0.036      # bore; the top of the sights is at y = 0.058
    A = Asset('pistol', {'slide': (0, 0, 0), 'mag': (0, -0.05, 0.058), 'att_ext': (0, 0, 0), 'att_sup': (0, 0, 0)}, ao=0.03)
    with mat('poly'):
        fr = profile([(-0.114, 0.006), (-0.114, 0.022), (0.064, 0.022), (0.08, 0.016), (0.07, -0.002), (0.094, -0.09), (0.046, -0.102), (0.026, -0.02), (-0.022, -0.004), (-0.062, 0.004)],
                     0.0275, bevel=0.0055, segs=2, name='frame')
        tint_by(fr, lambda p, n: 1.2 if abs(n.x) > 0.9 and p.y < -0.025 else 1.0)       # stippled grip panels
        strap([(0, -0.004, -0.032), (0, -0.03, -0.04), (0, -0.042, -0.024), (0, -0.042, 0.016), (0, -0.026, 0.03)], 0.0125, 0.0036, name='guard')
        for i in range(3):   # accessory rail under the dust cover
            box((0.021, 0.004, 0.006), (0, 0.004, -0.1 + i * 0.012), name='rail-tooth')
        box((0.0035, 0.006, 0.026), (-0.0148, 0.013, 0.018), bevel=0.001, name='slide-stop')
        cyl(0.004, 0.005, (-0.0142, -0.012, 0.038), axis='x', segs=8, name='mag-release')
        box((0.031, 0.006, 0.01), (0, 0.011, -0.012), bevel=0.001, name='takedown')
    with mat('metal'):
        profile([(0.0, 0.0), (-0.005, -0.01), (-0.003, -0.02), (0.001, -0.019), (0.002, -0.009), (0.006, 0.0)], 0.006, (0, -0.012, -0.002), bevel=0.001, name='trigger')
    A.point('muzzle', (0, B, -0.123))
    with part('slide'):
        with mat('metal'):
            sl = profile([(-0.119, 0.023), (-0.119, 0.045), (-0.113, 0.05), (0.062, 0.05), (0.069, 0.044), (0.069, 0.023)], 0.0262, bevel=0.0032, name='slide')
            cut(sl, box((0.02, 0.012, 0.03), (0.007, 0.047, -0.012)))                     # ejection port
            sl['smooth'] = 35.0
            grime(sl, 0.14, 0.02, seed=2)
            lathe([(0.0072, -0.1215), (0.0072, -0.09)], (0, B, 0), segs=12, name='barrel')
            lathe([(0.0046, -0.1215), (0.0046, -0.1), (0.0, -0.1)], (0, B, 0), segs=10, name='bore')
        with mat('metal', tint=1.5):
            box((0.018, 0.009, 0.028), (0.006, 0.0425, -0.012), bevel=0.001, name='barrel-hood')
        with mat('poly', tint=0.7):
            for sx in (-1, 1):
                for i in range(6):   # cocking serrations
                    box((0.0012, 0.02, 0.0028), (sx * 0.0131, 0.036, 0.03 + i * 0.006), rot=(-0.2, 0, 0), name='serration')
            box((0.004, 0.0075, 0.007), (0, 0.0535, -0.108), bevel=0.0008, name='front-sight')
            for sx in (-1, 1):
                box((0.0055, 0.008, 0.008), (sx * 0.0068, 0.054, 0.058), bevel=0.0008, name='rear-sight')
            box((0.022, 0.003, 0.009), (0, 0.0508, 0.058), name='rear-sight-base')
        with mat('dot'):
            box((0.0022, 0.0022, 0.0006), (0, 0.0552, -0.1044), name='front-dot')
    with part('mag'):
        # local to a pivot inside the grip; the magazine follows the grip's rake
        with mat('metal', tint=0.9):
            box((0.0205, 0.106, 0.031), (0, 0.002, 0), rot=(-0.262, 0, 0), bevel=0.003, name='magazine')
        with mat('poly'):
            box((0.027, 0.008, 0.044), (0, -0.053, 0.014), rot=(-0.262, 0, 0), bevel=0.003, name='base-plate')
        with mat('brass'):
            cyl(0.0044, 0.022, (0, 0.058, -0.016), segs=8, name='top-round')
    with part('att_ext'):
        with mat('poly', tint=1.15):
            box((0.0285, 0.034, 0.046), (0, -0.117, 0.076), rot=(-0.262, 0, 0), bevel=0.004, name='extension')
    with part('att_sup'):
        suppressor(-0.119, B, r=0.0165, length=0.135)
    # two-handed grip: the right hand on the grip, the left wrapped over its fingers
    arm((0, 0.966, -0.26), (0, -0.26, -0.966), (0.0152, -0.043, 0.072), (0.19, -0.3, 0.44), pose=GRIP, right=True, seed=1)
    arm((0, 0.78, -0.62), (0, -0.62, -0.78), (-0.0178, -0.05, 0.056), (-0.22, -0.31, 0.42), pose=GRIP, right=False, seed=2)
    A.point('grip', (0, -0.045, 0.07))
    A.point('fore', (0, -0.045, 0.07))
    return A


# ------------------------------------------------------------------ world models
SMALL = ('tooth', 'pin', 'serration', 'mag-rib', 'pad-rib', 'rib', 'link', 'bullet', 'round', 'top-round', 'flute', 'railbase')


def world(name, target=700):
    """A lighter copy of a viewmodel for the world: no arms, no workshop attachments but the iron
    sights, small parts dropped and the rest decimated."""
    src = ASSETS[name]
    keep = [o for o in src.objects if not o.get('arm') and (not o['part'].startswith('att_') or o['part'] == 'att_iron')]
    A = Asset('w_' + name, ao=0.05)
    A.points = dict(src.points)
    made = []
    for o in keep:
        kind = o.name.split('.')[2]
        if kind == 'railbase':      # the rail becomes a plain bar
            lo = [min(v.co[i] for v in o.data.vertices) for i in range(3)]
            hi = [max(v.co[i] for v in o.data.vertices) for i in range(3)]
            p = src.parts[o['part']]
            with mat(o['mat'], tint=tuple(o['tint'])):
                made.append(box((hi[0] - lo[0], hi[2] - lo[2], hi[1] - lo[1]), ((lo[0] + hi[0]) / 2 + p[0], (lo[2] + hi[2]) / 2 + p[1], -(lo[1] + hi[1]) / 2 + p[2]), name='rail'))
            continue
        if o.dimensions.length < 0.024 or kind in SMALL:
            continue
        me = o.data.copy()
        me.transform(Matrix.Translation(g2b(src.parts[o['part']])))
        if kind == 'handguard':     # slots do not survive decimation: a plain shell instead
            bm = bmesh.new()
            bm.from_mesh(me)
            hull = bmesh.ops.convex_hull(bm, input=bm.verts)
            bmesh.ops.delete(bm, geom=list(set(hull['geom_interior']) | set(hull['geom_unused'])), context='VERTS')
            bm.to_mesh(me)
            bm.free()
        ob = bpy.data.objects.new(o.name.replace(name + '.', 'w_' + name + '.', 1), me)
        A.coll.objects.link(ob)
        for key in ('mat', 'tint', 'smooth', 'weighted'):
            ob[key] = o[key]
        ob['part'] = 'body'
        if ob['mat'] in ('lens', 'dot', 'brass', 'sleeve'):
            ob['mat'] = 'poly'
        A.objects.append(ob)
        made.append(ob)
    now = sum(tris(o) for o in made)
    ratio = min(1.0, target / max(1, now))
    for ob in made:
        n = tris(ob)
        if n > 40 and ratio < 0.95:
            decimate(ob, ratio=max(ratio, 24 / n))
    return A


def _w(name, target):
    def f():
        return world(name, target)
    f.__name__ = 'w_' + name
    return f


GUNS = [rifle, smg, dmr, sniper, lmg, shotgun, pistol]
ALL = GUNS + [_w(n, t) for n, t in (('rifle', 800), ('smg', 650), ('dmr', 850), ('sniper', 850), ('lmg', 900), ('shotgun', 600), ('pistol', 350))]

# preview renders: a three-quarter view, the left side, what the player sees from the hip, and the hands
HIDE = ('att_optic', 'att_comp', 'att_sup', 'att_ext', 'att_grip', 'att_choke')
HIP = {'rifle': (0.14, -0.16, -0.3), 'smg': (0.14, -0.15, -0.3), 'dmr': (0.14, -0.155, -0.3), 'sniper': (0.14, -0.165, -0.3), 'lmg': (0.14, -0.175, -0.3),
       'shotgun': (0.14, -0.165, -0.3), 'pistol': (0.13, -0.15, -0.36)}
VIEWS = {}
for _fn in GUNS:
    _h = HIP[_fn.__name__]
    _e = (-_h[0], -_h[1], -_h[2])
    VIEWS[_fn.__name__] = [dict(yaw=-55, pitch=14, hide_parts=HIDE, margin=0.62), dict(yaw=-90, pitch=4, hide_parts=('att_iron', 'att_comp', 'att_choke'), margin=0.62),
                           dict(eye=_e, look=(_e[0], _e[1], _e[2] - 1), fov=64, res=(1120, 630), hide_parts=HIDE),
                           dict(eye=(-0.3, 0.16, 0.12), look=(0.0, -0.03, -0.12), fov=50, hide_parts=HIDE)]
VIEWS['w_rifle+w_smg+w_dmr+w_sniper+w_lmg+w_shotgun+w_pistol'] = [dict(yaw=-90, pitch=10, spread=0.12, margin=0.6, res=(1600, 420))]
