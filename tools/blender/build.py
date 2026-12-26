"""Build every Blender model, export them for the game, and (optionally) render previews.

    pip install bpy numpy                # Blender as a Python module (or run with Blender's own Python)
    python tools/blender/build.py        # writes js/modeldata.js and tools/blender/iron-vanguard.blend
    python tools/blender/build.py --render out/               also renders previews of each model
    python tools/blender/build.py --only rifle,soldier --render out/     work on a few: nothing is exported
"""
import argparse
import os
import sys
import time
import traceback

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy  # noqa: E402
import kit  # noqa: E402
import export  # noqa: E402

MODULES = ('guns', 'characters', 'environment')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--only', default='', help='comma-separated builder names; skips the export and the .blend')
    ap.add_argument('--render', default='', help='folder for preview renders')
    ap.add_argument('--export', default='', help='write the model data here instead of js/modeldata.js')
    ap.add_argument('--samples', type=int, default=24)
    args = ap.parse_args()
    only = [s for s in args.only.split(',') if s]

    bpy.ops.wm.read_factory_settings(use_empty=True)
    mods, failed = [], []
    for name in MODULES:
        if os.path.exists(os.path.join(HERE, name + '.py')):
            mods.append(__import__(name))
    t0 = time.time()
    for m in mods:
        for fn in m.ALL:
            if only and fn.__name__ not in only:
                continue
            t = time.time()
            try:
                fn()
                print(f'built {fn.__name__} in {time.time() - t:.1f}s', flush=True)
            except Exception:
                traceback.print_exc()
                failed.append(fn.__name__)
    js = args.export or (None if only else os.path.join(HERE, '..', '..', 'js', 'modeldata.js'))
    if failed:
        print('FAILED: ' + ', '.join(failed))
        if not only:
            sys.exit(1)
    report = export.export_all(js)
    tot = tris = 0
    for name, tri, nv, nbytes, nm in report:
        tot += nbytes
        tris += tri
        print(f'  {name:16s} {tri:6d} tris {nv:6d} verts {nbytes / 1024:7.1f} KB  {nm} meshes')
    print(f'total {tris} tris, {tot / 1024:.0f} KB, {time.time() - t0:.0f}s', flush=True)
    if args.render:
        os.makedirs(args.render, exist_ok=True)
        export.setup_render(samples=args.samples)
        for m in mods:
            views = getattr(m, 'VIEWS', {})
            for name, vs in views.items():
                names = name.split('+')
                if not all(n in kit.ASSETS for n in names):
                    continue
                for i, v in enumerate(vs):
                    export.render(names if len(names) > 1 else name, os.path.join(args.render, f'{name}{"-" + str(i) if i else ""}.png'), **v)
    if not only and not args.export:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'iron-vanguard.blend'), compress=True)


if __name__ == '__main__':
    main()
