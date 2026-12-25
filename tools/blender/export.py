"""Bake, export, render and save the assets built with kit.py."""
import base64
import json
import math
import os
import struct
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from kit import ASSETS, apply, b2g, g2b

# what each material name looks like in the preview renders: (r, g, b, metallic, roughness).
# The game binds its own materials to these names; this table only serves Blender.
PREVIEW = {
    'flat': (1.0, 1.0, 1.0, 0.0, 0.7), 'hardware': (1.0, 1.0, 1.0, 0.3, 0.6), 'rubble': (0.6, 0.55, 0.47, 0.0, 0.95), 'stone': (0.5, 0.45, 0.38, 0.0, 0.95),
    'tank': (0.1, 0.25, 0.45, 0.2, 0.6), 'whiteMetal': (0.7, 0.7, 0.68, 0.2, 0.6),
    'metal': (0.10, 0.105, 0.11, 0.85, 0.42), 'poly': (0.035, 0.036, 0.04, 0.0, 0.6), 'tan': (0.42, 0.33, 0.2, 0.0, 0.7),
    'wood': (0.3, 0.16, 0.07, 0.0, 0.55), 'brass': (0.75, 0.55, 0.2, 1.0, 0.35), 'sleeve': (0.2, 0.22, 0.13, 0.0, 0.95),
    'glove': (0.05, 0.045, 0.04, 0.0, 0.8), 'lens': (0.02, 0.05, 0.09, 0.9, 0.05), 'dot': (1.0, 0.1, 0.05, 0.0, 0.5),
    'uniform': (0.25, 0.22, 0.15, 0.0, 0.95), 'pants': (0.14, 0.13, 0.09, 0.0, 0.95), 'vest': (0.07, 0.075, 0.055, 0.0, 0.9),
    'skin': (0.42, 0.26, 0.17, 0.0, 0.55), 'mask': (0.03, 0.03, 0.03, 0.0, 0.95), 'helmet': (0.13, 0.15, 0.1, 0.0, 0.6),
    'boot': (0.025, 0.022, 0.02, 0.0, 0.6), 'gun': (0.05, 0.052, 0.056, 0.75, 0.45), 'band': (0.45, 0.03, 0.02, 0.0, 0.9),
    'plate': (0.1, 0.11, 0.12, 0.5, 0.45), 'visor': (1.0, 0.08, 0.03, 0.0, 0.2), 'lensGlow': (1.0, 0.5, 0.1, 0.0, 0.3),
    'hair': (0.03, 0.022, 0.015, 0.0, 0.6), 'cap': (0.3, 0.35, 0.4, 0.0, 0.9), 'eye': (0.9, 0.9, 0.88, 0.0, 0.2),
    'shield': (0.03, 0.035, 0.04, 0.4, 0.45), 'glass': (0.02, 0.03, 0.04, 0.9, 0.06), 'hood': (0.32, 0.27, 0.16, 0.0, 1.0),
    'dog': (0.2, 0.13, 0.07, 0.0, 0.8), 'dogDark': (0.03, 0.022, 0.015, 0.0, 0.8), 'collar': (0.4, 0.03, 0.02, 0.0, 0.7),
    'trunk': (0.33, 0.25, 0.17, 0.0, 0.95), 'frond': (0.2, 0.33, 0.08, 0.0, 0.7), 'nut': (0.2, 0.12, 0.05, 0.0, 0.8),
    'paint': (0.3, 0.32, 0.3, 0.3, 0.6), 'rust': (0.3, 0.14, 0.07, 0.3, 0.8), 'tire': (0.02, 0.02, 0.02, 0.0, 0.9),
    'concrete': (0.5, 0.48, 0.44, 0.0, 0.95), 'sandbag': (0.55, 0.47, 0.33, 0.0, 1.0), 'crate': (0.45, 0.32, 0.18, 0.0, 0.85),
    'container': (0.45, 0.12, 0.08, 0.3, 0.7), 'darkMetal': (0.05, 0.055, 0.06, 0.5, 0.6), 'lamp': (1.0, 0.95, 0.7, 0.0, 0.3),
    'tail': (0.5, 0.03, 0.02, 0.0, 0.4), 'pole': (0.25, 0.19, 0.13, 0.0, 0.9), 'chrome': (0.6, 0.6, 0.6, 1.0, 0.25),
    'cloth': (0.6, 0.57, 0.47, 0.0, 1.0), 'olive': (0.13, 0.17, 0.07, 0.1, 0.7), 'stripe': (0.7, 0.55, 0.1, 0.0, 0.6),
    'steel': (0.5, 0.51, 0.5, 0.5, 0.5), 'screen': (0.1, 0.5, 0.35, 0.0, 0.3), 'white': (0.8, 0.8, 0.78, 0.2, 0.5),
}

_HEMI = None


def _hemi(k):
    """k cosine-weighted directions about +z."""
    global _HEMI
    if _HEMI is None or len(_HEMI) != k:
        d = []
        for i in range(k):
            u = (i + 0.5) / k
            phi = i * 2.399963229728653
            r = math.sqrt(u)
            d.append((r * math.cos(phi), r * math.sin(phi), math.sqrt(max(0.0, 1 - u))))
        _HEMI = np.array(d)
    return _HEMI


def _finish(ob):
    """Apply modifiers and shading so the mesh carries its final normals."""
    apply(ob)
    me = ob.data
    ang = float(ob.get('smooth', 40.0))
    me.shade_smooth()
    if ang < 179.0:
        me.set_sharp_from_angle(angle=math.radians(ang))
    if ob.get('weighted'):
        m = ob.modifiers.new('wn', 'WEIGHTED_NORMAL')
        m.keep_sharp = True
        m.weight = 60
        apply(ob)
    me = ob.data
    me.calc_loop_triangles()
    return me


def gather(asset):
    """-> {(part, mat): dict(pos, nrm, tint)} per-corner arrays in game space, relative to the part pivot."""
    groups = {}
    for ob in asset.objects:
        me = _finish(ob)
        nl = len(me.loops)
        if not len(me.loop_triangles):
            continue
        co = np.empty(len(me.vertices) * 3)
        me.vertices.foreach_get('co', co)
        co = co.reshape(-1, 3)
        ln = np.empty(nl * 3)
        me.corner_normals.foreach_get('vector', ln)
        ln = ln.reshape(-1, 3)
        lv = np.empty(nl, dtype=np.int32)
        me.loops.foreach_get('vertex_index', lv)
        tl = np.empty(len(me.loop_triangles) * 3, dtype=np.int32)
        me.loop_triangles.foreach_get('loops', tl)
        pos = co[lv[tl]]
        nrm = ln[tl]
        tint = np.tile(np.array(ob.get('tint', (1, 1, 1)), dtype=np.float64), (len(tl), 1))
        ca = me.color_attributes.get('Tint')
        if ca is not None:
            if ca.domain == 'POINT':
                c = np.empty(len(me.vertices) * 4)
                ca.data.foreach_get('color', c)
                tint = tint * c.reshape(-1, 4)[lv[tl], :3]
            else:
                c = np.empty(nl * 4)
                ca.data.foreach_get('color', c)
                tint = tint * c.reshape(-1, 4)[tl, :3]
        # Blender -> game axes
        pos = np.stack([pos[:, 0], pos[:, 2], -pos[:, 1]], axis=1)
        nrm = np.stack([nrm[:, 0], nrm[:, 2], -nrm[:, 1]], axis=1)
        key = (ob['part'], ob['mat'])
        g = groups.setdefault(key, {'pos': [], 'nrm': [], 'tint': []})
        g['pos'].append(pos)
        g['nrm'].append(nrm)
        g['tint'].append(tint)
    for g in groups.values():
        for k in g:
            g[k] = np.concatenate(g[k])
    return groups


def bake(asset, groups, rays=24):
    """Ambient occlusion per corner, from every part of the asset in its rest pose."""
    verts, tris, n = [], [], 0
    for (pn, _), g in groups.items():
        p = g['pos'] + np.array(asset.parts[pn])
        verts.append(p)
        tris.append(np.arange(n, n + len(p)).reshape(-1, 3))
        n += len(p)
    V = np.concatenate(verts)
    T = np.concatenate(tris)
    vl = [tuple(v) for v in V]
    tl = [tuple(int(i) for i in t) for t in T]
    if asset.ground is not None:
        y, s, b = asset.ground, 50.0, len(vl)
        vl += [(-s, y, -s), (s, y, -s), (s, y, s), (-s, y, s)]
        tl += [(b, b + 2, b + 1), (b, b + 3, b + 2)]
    bvh = BVHTree.FromPolygons(vl, tl)
    hemi = _hemi(rays)
    D = asset.ao
    for (pn, _), g in groups.items():
        P = g['pos'] + np.array(asset.parts[pn])
        N = g['nrm']
        # one sample per distinct (position, normal)
        keys = np.round(np.concatenate([P * 2000, N * 8], axis=1)).astype(np.int64)
        _, first, inv = np.unique(keys, axis=0, return_index=True, return_inverse=True)
        ao = np.ones(len(first))
        for ui, i in enumerate(first):
            nrm = Vector(N[i])
            if nrm.length < 1e-6:
                continue
            nrm.normalize()
            t = nrm.orthogonal().normalized()
            b = nrm.cross(t)
            o = Vector(P[i]) + nrm * (D * 0.012 + 0.0004)
            occ = 0.0
            for h in hemi:
                d = t * h[0] + b * h[1] + nrm * h[2]
                hit = bvh.ray_cast(o, d, D)
                if hit[0] is not None and hit[1].dot(d) < 0.0:      # back faces mean we started inside something
                    occ += 1.0 - (hit[3] / D) ** 2
            ao[ui] = 1.0 - occ / rays
        g['ao'] = ao[inv.reshape(-1)]
    return groups


def pack(asset, groups):
    """Index and quantise each (part, material) group. -> (meta list, bytes)."""
    meta, blob = [], bytearray()
    lo = asset.ao_min
    for (pn, mn), g in sorted(groups.items()):
        P, N = g['pos'], g['nrm']
        ao = lo + (1 - lo) * np.clip(g['ao'], 0, 1) ** 1.3
        C = np.clip(g['tint'] * ao[:, None], 0, 1.99)      # stored at half scale, so tints can brighten as well as darken
        pmin, pmax = P.min(axis=0), P.max(axis=0)
        size = np.maximum(pmax - pmin, 1e-6)
        qp = np.round((P - pmin) / size * 65535).astype(np.uint16)
        qn = np.clip(np.round(N * 127), -127, 127).astype(np.int8)
        qc = np.round(C * 127.5).astype(np.uint8)
        # weld identical corners
        rec = np.concatenate([qp.astype(np.int64), qn.astype(np.int64) // 2, qc.astype(np.int64) // 4], axis=1)
        _, first, inv = np.unique(rec, axis=0, return_index=True, return_inverse=True)
        inv = inv.reshape(-1)
        nv, ni = len(first), len(inv)
        # drop degenerate triangles
        it = inv.reshape(-1, 3)
        ok = (it[:, 0] != it[:, 1]) & (it[:, 1] != it[:, 2]) & (it[:, 0] != it[:, 2])
        it = it[ok]
        ni = it.size
        big = nv > 65535
        o = len(blob)
        blob += qp[first].tobytes()
        blob += it.astype(np.uint32 if big else np.uint16).tobytes()
        blob += qn[first].tobytes() + qc[first].tobytes()
        if len(blob) % 2:
            blob += b'\0'
        meta.append({'p': pn, 'm': mn, 'nv': int(nv), 'ni': int(ni), 'o': o, 'b': 1 if big else 0,
                     'min': [round(float(x), 5) for x in pmin], 'size': [round(float(x), 5) for x in size]})
        g['final'] = (P, N, C)
    return meta, bytes(blob)


def write_colors(asset, groups):
    """Store the baked colours back on the Blender meshes (attribute 'Col'), for the .blend and the previews."""
    for ob in asset.objects:
        me = ob.data
        ca = me.color_attributes.get('Col') or me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
        g = groups.get((ob['part'], ob['mat']))
        if g is None or 'final' not in g:
            continue
        P, N, C = g['final']
        # look colours up by (position, normal)
        table = {}
        K = np.round(np.concatenate([P * 20000, N * 8], axis=1)).astype(np.int64)
        for k, c in zip(map(tuple, K), C):
            table[k] = c
        me.calc_loop_triangles()
        cn = me.corner_normals
        out = np.ones((len(me.loops), 4))
        for l in me.loops:
            p = b2g(me.vertices[l.vertex_index].co)
            n = b2g(cn[l.index].vector)
            k = tuple(int(round(x)) for x in (p[0] * 20000, p[1] * 20000, p[2] * 20000, n[0] * 8, n[1] * 8, n[2] * 8))
            c = table.get(k)
            if c is not None:
                out[l.index, :3] = c
        ca.data.foreach_set('color', out.reshape(-1))
        me.color_attributes.active_color = ca
        me.color_attributes.render_color_index = list(me.color_attributes).index(ca)


def materials(asset):
    for ob in asset.objects:
        name = ob['mat']
        m = bpy.data.materials.get(name)
        if m is None:
            m = bpy.data.materials.new(name)
            m.use_nodes = True
            nt = m.node_tree
            bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
            r, g, b, metal, rough = PREVIEW.get(name, (0.5, 0.5, 0.5, 0.0, 0.7))
            col = nt.nodes.new('ShaderNodeVertexColor')
            col.layer_name = 'Col'
            mul = nt.nodes.new('ShaderNodeMixRGB')
            mul.blend_type = 'MULTIPLY'
            mul.inputs[0].default_value = 1.0
            mul.inputs[1].default_value = (r, g, b, 1)
            nt.links.new(col.outputs['Color'], mul.inputs[2])
            nt.links.new(mul.outputs['Color'], bsdf.inputs['Base Color'])
            bsdf.inputs['Metallic'].default_value = metal
            bsdf.inputs['Roughness'].default_value = rough
            if name in ('visor', 'lensGlow', 'dot', 'lamp', 'screen'):
                bsdf.inputs['Emission Color'].default_value = (r, g, b, 1)
                bsdf.inputs['Emission Strength'].default_value = 3.0
        ob.data.materials.clear()
        ob.data.materials.append(m)


def export_all(js_path, only=None):
    """Bake and pack every asset; write js/modeldata.js. Returns a report."""
    header, blobs, off, report = {}, [], 0, []
    for name, A in ASSETS.items():
        if only and name not in only:
            continue
        groups = bake(A, gather(A))
        meta, blob = pack(A, groups)
        write_colors(A, groups)
        materials(A)
        for m in meta:
            m['o'] += off
        header[name] = {
            'pivots': {k: [round(float(x), 5) for x in v] for k, v in A.parts.items()},
            'points': {k: [p, *[round(float(x), 5) for x in v]] for k, (p, v) in A.points.items()},
            'meshes': meta,
        }
        blobs.append(blob)
        off += len(blob)
        tri = sum(m['ni'] for m in meta) // 3
        report.append((name, tri, sum(m['nv'] for m in meta), len(blob), len(meta)))
        if os.environ.get('IV_STATS'):
            for ob in sorted(A.objects, key=lambda o: -len(o.data.loop_triangles))[:14]:
                print(f'      {len(ob.data.loop_triangles):6d}  {ob.name}')
    data = b''.join(blobs)
    if js_path:
        with open(js_path, 'w') as f:
            f.write("// Generated by tools/blender/build.py from the Blender models in tools/blender/. Do not edit by hand.\n")
            f.write("// MODEL_INDEX describes each mesh; MODEL_DATA is their vertex data (base64). js/models.js decodes them.\n")
            f.write("import './util.js';   // load order: see main.js\n")
            f.write('export const MODEL_INDEX = ' + json.dumps(header, separators=(',', ':')) + ';\n')
            f.write("export const MODEL_DATA = '" + base64.b64encode(data).decode('ascii') + "';\n")
    return report


# ------------------------------------------------------------------ previews
def setup_render(samples=24, res=(900, 700)):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.film_transparent = False
    sc.view_settings.view_transform = 'Filmic' if 'Filmic' in [i.identifier for i in type(sc.view_settings).bl_rna.properties['view_transform'].enum_items] else sc.view_settings.view_transform
    w = bpy.data.worlds.get('World') or bpy.data.worlds.new('World')
    sc.world = w
    w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs[0].default_value = (0.75, 0.8, 0.9, 1)
    bg.inputs[1].default_value = 0.9
    if 'PreviewSun' not in bpy.data.objects:
        sun = bpy.data.lights.new('PreviewSun', 'SUN')
        sun.energy = 3.5
        sun.angle = math.radians(4)
        so = bpy.data.objects.new('PreviewSun', sun)
        sc.collection.objects.link(so)
        so.rotation_euler = (math.radians(52), 0, math.radians(35))
        cam = bpy.data.cameras.new('PreviewCam')
        co = bpy.data.objects.new('PreviewCam', cam)
        sc.collection.objects.link(co)
        sc.camera = co
        # a floor to catch shadows
        fm = bpy.data.meshes.new('PreviewFloor')
        s = 60
        fm.from_pydata([(-s, -s, 0), (s, -s, 0), (s, s, 0), (-s, s, 0)], [], [(0, 1, 2, 3)])
        fo = bpy.data.objects.new('PreviewFloor', fm)
        sc.collection.objects.link(fo)
        m = bpy.data.materials.new('PreviewFloor')
        m.use_nodes = True
        b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        b.inputs['Base Color'].default_value = (0.42, 0.4, 0.37, 1)
        b.inputs['Roughness'].default_value = 0.9
        fm.materials.append(m)


def render(names, path, yaw=35.0, pitch=18.0, floor=None, fov=30.0, margin=0.8, spread=None, hide_parts=(), eye=None, look=None, res=None, nofloor=False):
    """Render the named assets (side by side if several) to a PNG."""
    sc = bpy.context.scene
    names = [names] if isinstance(names, str) else list(names)
    for A in ASSETS.values():
        A.coll.hide_render = A.name not in names
    lo, hi = Vector((1e9,) * 3), Vector((-1e9,) * 3)
    x = 0.0
    shifted = []
    for n in names:
        A = ASSETS[n]
        a_lo, a_hi = Vector((1e9,) * 3), Vector((-1e9,) * 3)
        for ob in A.objects:
            ob.hide_render = ob['part'] in hide_parts
            if ob.hide_render:
                continue
            for c in ob.bound_box:
                w = ob.matrix_world @ Vector(c) if False else Vector(c) + ob.location
                for i in range(3):
                    a_lo[i] = min(a_lo[i], w[i])
                    a_hi[i] = max(a_hi[i], w[i])
        dx = 0.0
        if spread is not None and len(names) > 1:
            dx = x - a_lo.x
            x += (a_hi.x - a_lo.x) + spread
            for ob in A.objects:
                ob.location.x += dx
            shifted.append((A, dx))
        for i in range(3):
            lo[i] = min(lo[i], a_lo[i] + (dx if i == 0 else 0))
            hi[i] = max(hi[i], a_hi[i] + (dx if i == 0 else 0))
    ctr = (lo + hi) / 2
    rad = (hi - lo).length / 2
    cam = sc.camera
    cam.data.angle = math.radians(fov)
    dist = rad * margin / math.sin(math.radians(fov) / 2)
    yw, pt = math.radians(yaw), math.radians(pitch)
    # the models face Blender +y (game -z); look at them from the front right
    d = Vector((math.sin(yw) * math.cos(pt), math.cos(yw) * math.cos(pt), math.sin(pt)))
    cam.location = ctr + d * dist
    cam.rotation_euler = (ctr - cam.location).to_track_quat('-Z', 'Y').to_euler()
    cam.data.clip_start = max(0.001, dist * 0.02)
    cam.data.clip_end = dist * 10 + 100
    cam.data.sensor_fit = 'AUTO'
    old_res = (sc.render.resolution_x, sc.render.resolution_y)
    if res:
        sc.render.resolution_x, sc.render.resolution_y = res
    if eye is not None:   # an explicit camera, in game coordinates (vertical field of view, as in the game)
        cam.location = g2b(eye)
        cam.rotation_euler = (g2b(look) - cam.location).to_track_quat('-Z', 'Y').to_euler()
        cam.data.sensor_fit = 'VERTICAL'
        cam.data.angle_y = math.radians(fov)
        cam.data.clip_start = 0.005
    fl = bpy.data.objects['PreviewFloor']
    fl.location.z = (lo.z - 0.001) if floor is None else floor
    fl.hide_render = nofloor or eye is not None
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    sc.render.resolution_x, sc.render.resolution_y = old_res
    for A, dx in shifted:
        for ob in A.objects:
            ob.location.x -= dx
    for A in ASSETS.values():
        A.coll.hide_render = False
        for ob in A.objects:
            ob.hide_render = False
