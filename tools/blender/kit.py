"""Modelling kit for Iron Vanguard's Blender assets.

Everything here runs inside Blender's Python (`pip install bpy`, or Blender's own interpreter).
The asset scripts (guns.py, characters.py, environment.py) describe each model with the helpers
below; build.py then bakes ambient occlusion into vertex colours, writes js/modeldata.js for the
game, saves a .blend and renders previews.

Coordinates: every helper takes GAME coordinates (three.js: x right, y up, -z forward, metres),
so the numbers match the JavaScript that places the models. They are converted to Blender's
z-up space when the mesh is written, and back again on export.

An asset is a set of rigid PARTS (the game animates them: a magazine, a thigh, a head). Each part
has a pivot in the asset's rest pose; geometry is given relative to that pivot. Within a part,
geometry is grouped by MATERIAL name: the game binds its own materials to those names, and the
vertex colours written here (a tint times baked occlusion) multiply the material's colour.
"""
import math
import bpy
import bmesh
from mathutils import Matrix, Vector, noise

TAU = math.pi * 2

# game <-> Blender axes: (x, y, z) -> (x, -z, y)
G2B = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
B2G = G2B.inverted()


def g2b(v):
    return Vector((v[0], -v[2], v[1]))


def b2g(v):
    return Vector((v[0], v[2], -v[1]))


def euler(rx=0.0, ry=0.0, rz=0.0):
    """three.js Euler 'XYZ' as a matrix (game space)."""
    return Matrix.Rotation(rx, 4, 'X') @ Matrix.Rotation(ry, 4, 'Y') @ Matrix.Rotation(rz, 4, 'Z')


def xform(pos=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    if isinstance(scale, (int, float)):
        scale = (scale, scale, scale)
    return Matrix.Translation(Vector(pos)) @ euler(*rot) @ Matrix.Diagonal(Vector((*scale, 1)))


def aim(a, b):
    """Rotation matrix (game space) that turns +Y onto the direction a -> b."""
    d = (Vector(b) - Vector(a))
    if d.length < 1e-9:
        return Matrix.Identity(4)
    return Vector((0, 1, 0)).rotation_difference(d.normalized()).to_matrix().to_4x4()


# ------------------------------------------------------------------ assets and parts
ASSETS = {}


class Asset:
    def __init__(self, name, parts=None, ao=0.12, ground=None, ao_min=0.3):
        """parts: {name: pivot (x, y, z)} in the asset's rest pose. ao: how far occlusion reaches (m).
        ground: height of a floor that also occludes (None for things held in the air)."""
        self.name = name
        self.parts = {'body': (0, 0, 0)}
        self.parts.update(parts or {})
        self.points = {}
        self.objects = []
        self.ao = ao
        self.ao_min = ao_min
        self.ground = ground
        self.coll = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(self.coll)
        ASSETS[name] = self
        Asset.current = self

    def point(self, name, pos, part='body'):
        """A named locator (muzzle, hand position...), relative to its part's pivot."""
        self.points[name] = (part, tuple(pos))


Asset.current = None
_part = ['body']
_mat = ['metal']
_tint = [(1.0, 1.0, 1.0)]
_n = [0]


class part:
    """with part('mag'): ... everything inside goes into that part."""

    def __init__(self, name):
        self.name = name

    def __enter__(self):
        assert self.name in Asset.current.parts, f'no part {self.name}'
        _part.append(self.name)

    def __exit__(self, *a):
        _part.pop()


class mat:
    """with mat('poly', tint=0.8): ... material name and a colour multiplier (grey or rgb)."""

    def __init__(self, name, tint=None):
        self.name = name
        self.tint = tint

    def __enter__(self):
        _mat.append(self.name)
        t = self.tint
        if t is not None:
            _tint.append((t, t, t) if isinstance(t, (int, float)) else tuple(t))
        else:
            _tint.append(_tint[-1] if False else (1.0, 1.0, 1.0))

    def __exit__(self, *a):
        _mat.pop()
        _tint.pop()


def _obj(bm, name='m', smooth=40.0, weighted=False):
    """Write a bmesh (game coordinates, relative to the current part's pivot) as an object."""
    A = Asset.current
    bm.normal_update()
    bmesh.ops.transform(bm, matrix=G2B, verts=bm.verts)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    _n[0] += 1
    ob = bpy.data.objects.new(f'{A.name}.{_part[-1]}.{name}.{_n[0]}', me)
    ob.location = g2b(A.parts[_part[-1]])
    A.coll.objects.link(ob)
    ob['part'] = _part[-1]
    ob['mat'] = _mat[-1]
    ob['tint'] = _tint[-1]
    ob['smooth'] = smooth
    ob['weighted'] = weighted
    A.objects.append(ob)
    return ob


def apply(ob):
    """Apply the object's modifiers in place."""
    if not ob.modifiers:
        return ob
    dg = bpy.context.evaluated_depsgraph_get()
    dg.update()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    old = ob.data
    ob.modifiers.clear()
    ob.data = me
    if old.users == 0:
        bpy.data.meshes.remove(old)
    return ob


def remove(ob):
    A = Asset.current
    for a in ASSETS.values():
        if ob in a.objects:
            a.objects.remove(ob)
    me = ob.data
    bpy.data.objects.remove(ob)
    if me and me.users == 0:
        bpy.data.meshes.remove(me)


def settle(ob, *, part_name=None, material=None, tint=None, smooth=None, weighted=None):
    if part_name is not None:
        A = next(a for a in ASSETS.values() if ob in a.objects)
        shift = g2b(A.parts[ob['part']]) - g2b(A.parts[part_name])
        ob.data.transform(Matrix.Translation(shift))
        ob.location = g2b(A.parts[part_name])
        ob['part'] = part_name
    if material is not None:
        ob['mat'] = material
    if tint is not None:
        ob['tint'] = (tint, tint, tint) if isinstance(tint, (int, float)) else tuple(tint)
    if smooth is not None:
        ob['smooth'] = smooth
    if weighted is not None:
        ob['weighted'] = weighted
    return ob


# ------------------------------------------------------------------ primitives
def _bevel(bm, amount, segments=2, min_angle=25.0):
    if amount <= 0:
        return
    bm.normal_update()
    edges = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(min_angle)]
    if edges:
        bmesh.ops.bevel(bm, geom=edges, offset=amount, offset_type='OFFSET', segments=segments, profile=0.5, affect='EDGES', clamp_overlap=True)


def box(size, pos=(0, 0, 0), rot=(0, 0, 0), bevel=0.0, segs=1, taper=None, name='box', smooth=40.0, weighted=True):
    """A box (w, h, d). taper=(tx, tz): scale of the top face in x and z (a wedge or a pyramid frustum)."""
    w, h, d = size
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(w, h, d), verts=bm.verts)
    if taper:
        for v in bm.verts:
            if v.co.y > 0:
                v.co.x *= taper[0]
                v.co.z *= taper[1]
    bevel = min(bevel, min(w, h, d) * 0.45)
    _bevel(bm, bevel, segs)
    bmesh.ops.transform(bm, matrix=xform(pos, rot), verts=bm.verts)
    return _obj(bm, name, smooth, weighted and bevel > 0)


def cyl(r, length, pos=(0, 0, 0), axis='z', r2=None, segs=16, bevel=0.0, rot=(0, 0, 0), cap=True, name='cyl', smooth=40.0, arc=None):
    """A cylinder centred on pos, along a game axis ('x', 'y' or 'z'). r2: the radius at the +axis end."""
    bm = bmesh.new()
    r2 = r if r2 is None else r2
    bmesh.ops.create_cone(bm, cap_ends=cap, cap_tris=False, segments=segs, radius1=r, radius2=r2, depth=length)
    # create_cone builds along z with radius1 at -z
    if axis == 'y':
        bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Matrix.Rotation(-math.pi / 2, 3, 'X'), verts=bm.verts)
    elif axis == 'x':
        bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'Y'), verts=bm.verts)
    _bevel(bm, min(bevel, r * 0.5, r2 * 0.5 if r2 > 0 else bevel, length * 0.45), 1, 50)
    bmesh.ops.transform(bm, matrix=xform(pos, rot), verts=bm.verts)
    return _obj(bm, name, smooth, bevel > 0)


def sphere(r, pos=(0, 0, 0), scale=(1, 1, 1), rot=(0, 0, 0), segs=16, rings=10, name='sph'):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=r)
    bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Matrix.Rotation(-math.pi / 2, 3, 'X'), verts=bm.verts)   # poles on y
    bmesh.ops.transform(bm, matrix=xform(pos, rot, scale), verts=bm.verts)
    return _obj(bm, name, 180.0)


def ico(r, pos=(0, 0, 0), scale=(1, 1, 1), rot=(0, 0, 0), sub=2, name='ico', smooth=180.0):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
    bmesh.ops.transform(bm, matrix=xform(pos, rot, scale), verts=bm.verts)
    return _obj(bm, name, smooth)


def profile(pts, width, pos=(0, 0, 0), rot=(0, 0, 0), bevel=0.0, segs=1, plane='zy', width2=None, name='prof', smooth=40.0, weighted=True):
    """A side silhouette extruded across the model. pts are (z, y) pairs (plane='zy': seen from the
    right-hand side, extruded along x), (x, y) ('xy': seen from the front, extruded along z) or
    (x, z) ('xz': seen from above, extruded along y). width2 narrows the far side (xy/xz) or is ignored."""
    bm = bmesh.new()
    half = width / 2
    def P(a, b, s):
        if plane == 'zy':
            return (s, b, a)
        if plane == 'xy':
            return (a, b, s)
        return (a, s, b)
    lo = [bm.verts.new(P(a, b, -half)) for a, b in pts]
    hi = [bm.verts.new(P(a, b, half)) for a, b in pts]
    n = len(pts)
    try:
        bm.faces.new(lo)
        bm.faces.new(hi[::-1])
    except ValueError:
        pass
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((lo[j], lo[i], hi[i], hi[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    # n-gon caps: triangulate so bevels and booleans behave
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4], quad_method='BEAUTY', ngon_method='BEAUTY')
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(1), verts=bm.verts, edges=bm.edges)
    _bevel(bm, min(bevel, width * 0.45), segs)
    bmesh.ops.transform(bm, matrix=xform(pos, rot), verts=bm.verts)
    return _obj(bm, name, smooth, weighted and bevel > 0)


def lathe(prof, pos=(0, 0, 0), axis='z', segs=20, rot=(0, 0, 0), name='lathe', smooth=40.0, arc=TAU, bevel=0.0):
    """A surface of revolution. prof: (radius, t) pairs along the axis, from one end to the other;
    ends with radius 0 close the shape. Positive t runs along +axis."""
    bm = bmesh.new()
    rings = []
    closed = arc >= TAU - 1e-6
    n = segs if closed else segs + 1
    for r, t in prof:
        if r <= 1e-7:
            rings.append([bm.verts.new((0, 0, t))])
        else:
            rings.append([bm.verts.new((math.cos(arc * i / segs) * r, math.sin(arc * i / segs) * r, t)) for i in range(n)])
    for a, b in zip(rings, rings[1:]):
        if len(a) == 1 and len(b) == 1:
            continue
        m = n if closed else n - 1
        for i in range(m):
            j = (i + 1) % n
            if len(a) == 1:
                bm.faces.new((a[0], b[i], b[j]))
            elif len(b) == 1:
                bm.faces.new((a[i], a[j], b[0]))
            else:
                bm.faces.new((a[i], a[j], b[j], b[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    _bevel(bm, bevel, 2, 50)
    if axis == 'y':
        bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Matrix.Rotation(-math.pi / 2, 3, 'X'), verts=bm.verts)
    elif axis == 'x':
        bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'Y'), verts=bm.verts)
    bmesh.ops.transform(bm, matrix=xform(pos, rot), verts=bm.verts)
    return _obj(bm, name, smooth, bevel > 0)


def _catmull(p0, p1, p2, p3, t):
    t2, t3 = t * t, t * t * t
    return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)


def loft(rings, segs=12, sub=3, cap=True, side=(1, 0, 0), name='loft', smooth=180.0, sq=2.0, closed=False):
    """An organic tube through cross-sections. Each ring is (centre, ra, rb[, sq]) : ra is the half
    width along `side`, rb the half depth across it; sq > 2 squares the section off. Rings are
    joined with a smooth (Catmull-Rom) curve, `sub` extra sections between each pair."""
    R = []
    for r in rings:
        c = Vector(r[0])
        R.append((c, float(r[1]), float(r[2]), float(r[3]) if len(r) > 3 else sq))
    # interpolate
    dense = []
    n = len(R)
    for i in range(n - 1):
        a, b = R[max(i - 1, 0)], R[min(i + 2, n - 1)]
        for k in range(sub + 1):
            t = k / (sub + 1)
            c = _catmull(a[0], R[i][0], R[i + 1][0], b[0], t)
            ra = max(1e-5, _catmull(a[1], R[i][1], R[i + 1][1], b[1], t))
            rb = max(1e-5, _catmull(a[2], R[i][2], R[i + 1][2], b[2], t))
            s = R[i][3] + (R[i + 1][3] - R[i][3]) * t
            dense.append((c, ra, rb, s))
    dense.append(R[-1])
    bm = bmesh.new()
    side = Vector(side).normalized()
    loops = []
    m = len(dense)
    for i, (c, ra, rb, s) in enumerate(dense):
        tan = (dense[min(i + 1, m - 1)][0] - dense[max(i - 1, 0)][0])
        tan = tan.normalized() if tan.length > 1e-9 else Vector((0, 1, 0))
        u = side - tan * side.dot(tan)
        if u.length < 1e-4:
            u = Vector((0, 0, 1)) - tan * tan.z
        u.normalize()
        v = tan.cross(u).normalized()
        ring = []
        for k in range(segs):
            a = TAU * k / segs
            ca, sa = math.cos(a), math.sin(a)
            e = 2.0 / s
            px = math.copysign(abs(ca) ** e, ca) * ra
            py = math.copysign(abs(sa) ** e, sa) * rb
            ring.append(bm.verts.new(c + u * px + v * py))
        loops.append(ring)
    for a, b in zip(loops, loops[1:]):
        for k in range(segs):
            j = (k + 1) % segs
            bm.faces.new((a[k], a[j], b[j], b[k]))
    if cap:
        for ring, c in ((loops[0], dense[0][0]), (loops[-1], dense[-1][0])):
            ctr = bm.verts.new(c)
            for k in range(segs):
                j = (k + 1) % segs
                bm.faces.new((ring[k], ring[j], ctr))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _obj(bm, name, smooth)


def tube(points, r, segs=8, sub=2, name='tube', cap=True, smooth=180.0):
    """A round tube through points; r is one radius or one per point."""
    rs = r if isinstance(r, (list, tuple)) else [r] * len(points)
    return loft([(p, rr, rr) for p, rr in zip(points, rs)], segs=segs, sub=sub, cap=cap, name=name, smooth=smooth)


def strap(points, width, thick, side=(1, 0, 0), sub=2, name='strap'):
    """A flat strap (webbing, a sling) through points."""
    return loft([(p, width / 2, thick / 2, 8.0) for p in points], segs=8, sub=sub, side=side, name=name, smooth=50.0)


def raw(verts, faces, name='raw', smooth=40.0):
    bm = bmesh.new()
    vs = [bm.verts.new(v) for v in verts]
    for f in faces:
        try:
            bm.faces.new([vs[i] for i in f])
        except ValueError:
            pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _obj(bm, name, smooth)


# ------------------------------------------------------------------ operations on objects
def cut(target, cutters, keep=False, solver='EXACT'):
    """Boolean difference: carve the cutters out of the target."""
    cutters = cutters if isinstance(cutters, (list, tuple)) else [cutters]
    for c in cutters:
        m = target.modifiers.new('cut', 'BOOLEAN')
        m.operation = 'DIFFERENCE'
        m.object = c
        m.solver = solver
    apply(target)
    if not keep:
        for c in cutters:
            remove(c)
    return target


def join(objs, name=None):
    """Join objects (same part) into the first."""
    objs = [o for o in objs if o is not None]
    base = objs[0]
    bm = bmesh.new()
    for o in objs:
        tmp = bmesh.new()
        tmp.from_mesh(o.data)
        bmesh.ops.transform(tmp, matrix=Matrix.Translation(o.location - base.location), verts=tmp.verts)
        me = bpy.data.meshes.new('tmp')
        tmp.to_mesh(me)
        tmp.free()
        bm.from_mesh(me)
        bpy.data.meshes.remove(me)
    me = bpy.data.meshes.new(base.data.name)
    bm.to_mesh(me)
    bm.free()
    old = base.data
    base.data = me
    if old.users == 0:
        bpy.data.meshes.remove(old)
    for o in objs[1:]:
        remove(o)
    return base


def fuse(objs, voxel=0.008, smooth_iters=2, target=None, ratio=None, adaptivity=0.0):
    """Organic union: join, voxel-remesh into one skin, relax it, and decimate to `target` triangles."""
    ob = join(objs)
    m = ob.modifiers.new('remesh', 'REMESH')
    m.mode = 'VOXEL'
    m.voxel_size = voxel
    m.adaptivity = adaptivity
    m.use_smooth_shade = True
    apply(ob)
    if smooth_iters:
        m = ob.modifiers.new('smooth', 'CORRECTIVE_SMOOTH')
        m.factor = 0.6
        m.iterations = smooth_iters
        m.smooth_type = 'SIMPLE'
        m.use_only_smooth = True
        apply(ob)
    if target or ratio:
        decimate(ob, target=target, ratio=ratio)
    ob['smooth'] = 180.0
    ob['weighted'] = False
    return ob


def decimate(ob, target=None, ratio=None):
    apply(ob)
    tris = sum(len(p.vertices) - 2 for p in ob.data.polygons)
    if target:
        ratio = min(1.0, target / max(1, tris))
    if ratio is None or ratio >= 1.0:
        return ob
    m = ob.modifiers.new('dec', 'DECIMATE')
    m.ratio = ratio
    m.use_collapse_triangulate = True
    return apply(ob)


def subdivide(ob, levels=1, simple=False):
    m = ob.modifiers.new('sub', 'SUBSURF')
    m.levels = levels
    m.subdivision_type = 'SIMPLE' if simple else 'CATMULL_CLARK'
    return apply(ob)


def bevel_mod(ob, amount, segments=2, angle=35.0):
    m = ob.modifiers.new('bev', 'BEVEL')
    m.width = amount
    m.segments = segments
    m.limit_method = 'ANGLE'
    m.angle_limit = math.radians(angle)
    m.harden_normals = False
    apply(ob)
    ob['weighted'] = True
    return ob


def solidify(ob, thick, offset=-1.0):
    m = ob.modifiers.new('sol', 'SOLIDIFY')
    m.thickness = thick
    m.offset = offset
    return apply(ob)


def displace(ob, strength, scale=0.05, kind='fbm', seed=0.0, axis=None, mask=None):
    """Push vertices along their normals by procedural noise (cloth folds, dents, rough stone).
    scale: feature size in metres. mask(co_game) -> 0..1 scales the effect per vertex."""
    apply(ob)
    me = ob.data
    off = Vector((seed * 13.1, seed * 7.7, seed * 3.3))
    # vertex normals (area weighted)
    me.update()
    for v in me.vertices:
        p = Vector(v.co) / scale + off
        if kind == 'fbm':
            n = noise.fractal(p, 1.0, 2.0, 4, noise_basis='PERLIN_ORIGINAL')
        elif kind == 'ridged':
            n = 1.0 - abs(noise.noise(p)) * 2.0
        elif kind == 'cell':
            n = noise.cell(p) * 2 - 1
        else:
            n = noise.noise(p)
        k = strength * n
        if mask:
            k *= mask(b2g(Vector(v.co)))
        d = Vector(v.normal) if axis is None else g2b(axis)
        v.co = Vector(v.co) + d * k
    me.update()
    return ob


def warp(ob, fn):
    """Move every vertex: fn(game-space Vector relative to the part pivot) -> new position."""
    apply(ob)
    for v in ob.data.vertices:
        v.co = g2b(fn(b2g(Vector(v.co))))
    ob.data.update()
    return ob


def bend(ob, axis='z', up='y', k=0.0, origin=0.0):
    """Curve an object along `axis`: points are lifted in `up` by k * (distance from origin)^2."""
    ia, iu = 'xyz'.index(axis), 'xyz'.index(up)

    def f(p):
        d = p[ia] - origin
        p[iu] += k * d * d
        return p
    return warp(ob, f)


def mirror_x(ob, part_name=None):
    """A mirrored copy across x = 0 of the asset (the part pivot is mirrored too when it differs)."""
    A = next(a for a in ASSETS.values() if ob in a.objects)
    apply(ob)
    me = ob.data.copy()
    pn = part_name or ob['part']
    src = Vector(A.parts[ob['part']])
    dst = Vector(A.parts[pn])
    # vertex in asset space (game): p + src ; mirrored: (-x, y, z) ; relative to dst
    bm = bmesh.new()
    bm.from_mesh(me)
    for v in bm.verts:
        g = b2g(Vector(v.co)) + src
        g.x = -g.x
        v.co = g2b(g - dst)
    bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    _n[0] += 1
    o2 = bpy.data.objects.new(f'{A.name}.{pn}.mir.{_n[0]}', me)
    o2.location = g2b(dst)
    A.coll.objects.link(o2)
    for k in ('mat', 'tint', 'smooth', 'weighted'):
        o2[k] = ob[k]
    o2['part'] = pn
    A.objects.append(o2)
    return o2


def copy(ob, pos=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), part_name=None):
    """A transformed copy (the transform is in game space, about the part pivot)."""
    A = next(a for a in ASSETS.values() if ob in a.objects)
    apply(ob)
    me = ob.data.copy()
    me.transform(G2B @ xform(pos, rot, scale) @ B2G)
    _n[0] += 1
    pn = part_name or ob['part']
    o2 = bpy.data.objects.new(f'{A.name}.{pn}.copy.{_n[0]}', me)
    o2.location = g2b(A.parts[pn])
    A.coll.objects.link(o2)
    for k in ('mat', 'tint', 'smooth', 'weighted'):
        o2[k] = ob[k]
    o2['part'] = pn
    A.objects.append(o2)
    return o2


def move(ob, pos=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    apply(ob)
    ob.data.transform(G2B @ xform(pos, rot, scale) @ B2G)
    if any(s < 0 for s in ((scale,) * 3 if isinstance(scale, (int, float)) else scale)):
        ob.data.flip_normals()
    return ob


def tint_by(ob, fn):
    """Per-vertex tint: fn(game-space position relative to the pivot, normal) -> grey or (r, g, b).
    Stored in a colour attribute and multiplied with the object's tint on export."""
    apply(ob)
    me = ob.data
    ca = me.color_attributes.get('Tint') or me.color_attributes.new('Tint', 'FLOAT_COLOR', 'POINT')
    for v in me.vertices:
        c = fn(b2g(Vector(v.co)), b2g(Vector(v.normal)))
        if isinstance(c, (int, float)):
            c = (c, c, c)
        ca.data[v.index].color = (c[0], c[1], c[2], 1.0)
    return ob


def grime(ob, amount=0.25, scale=0.08, seed=0.0, low=None):
    """Blotchy wear: darkens by up to `amount` with soft noise (and toward `low` game-y if given)."""
    off = Vector((seed * 5.3, seed * 9.1, seed * 2.7))

    def f(p, n):
        k = noise.fractal(g2b(p) / scale + off, 1.0, 2.0, 3, noise_basis='PERLIN_ORIGINAL') * 0.5 + 0.5
        v = 1.0 - amount * k
        if low is not None:
            v *= 1.0 - max(0.0, min(1.0, (low[1] - p.y) / max(1e-6, low[1] - low[0]))) * low[2]
        return v
    return tint_by(ob, f)


def tris(ob):
    apply(ob)
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)
