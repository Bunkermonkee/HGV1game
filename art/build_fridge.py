"""
Builds the Yard Master fridge (reefer) trailer: the curtainsider's chassis,
bogie, frame and doors (art/build_trailer.py) with smooth insulated box
sides and a fridge unit on the front wall. Saves art/fridge.blend and exports
src/assets/models/fridge.glb.

    blender --background --python art/build_fridge.py [-- --render out/]

Same origin and sizes as the trailer: the kingpin at ground level, facing +X.
"""

import os
import sys

import bpy


def _art_dir():
    places = [os.path.dirname(os.path.abspath(__file__))] if '__file__' in globals() else []
    places += [os.path.dirname(bpy.path.abspath(t.filepath)) for t in bpy.data.texts if t.filepath]
    places.append(os.path.join(os.getcwd(), 'art'))
    for d in places:
        if os.path.exists(os.path.join(d, 'ym_blender.py')):
            return d
    raise RuntimeError("Can't find ym_blender.py: open this script from the project's art folder")


sys.path.insert(0, _art_dir())

import bmesh  # noqa: E402
import build_trailer as bt  # noqa: E402
from ym_blender import (  # noqa: E402
    BODY_TOP, DECK, box, box_bm, collection, cylinder_bm, export, finish, material, new_object,
    reset_scene, smooth_by_angle, srgb,
)

FRONT, REAR, HW = bt.FRONT, bt.REAR, bt.HW
UNIT_DEPTH = 0.42  # how far the fridge unit stands proud of the front wall


def build_box(coll):
    # The curtainsider's body, minus its curtains and straps.
    bt.build_body(coll)
    for ob in list(coll.objects):
        if ob.name.startswith('curtain'):
            bpy.data.objects.remove(ob, do_unlink=True)
    # Smooth insulated panels, with a UV map (U left → right as you look at
    # each side) so a livery can go on later, as on the curtains.
    for s, tag in bt.sides():
        bm = bmesh.new()
        uv = bm.loops.layers.uv.new('UVMap')
        y = s * (HW - 0.02)
        z0, z1 = bt.RAIL_TOP, bt.TOP_RAIL
        xs = (REAR + 0.12, FRONT - 0.1)
        corners = [(xs[0], y, z0), (xs[1], y, z0), (xs[1], y, z1), (xs[0], y, z1)]
        f = bm.faces.new([bm.verts.new(c) for c in corners])
        for loop, c in zip(f.loops, corners):
            u = (c[0] - xs[0]) / (xs[1] - xs[0])
            loop[uv].uv = (u if s < 0 else 1 - u, (c[2] - z0) / (z1 - z0))
        ob = new_object('box_side_' + tag, bm, coll, ['box_side'])
        ob.modifiers.new('Thick', 'SOLIDIFY').thickness = 0.03
    # Panel joints down each side.
    bm = bmesh.new()
    x = REAR + 1.1
    while x < FRONT - 0.5:
        for s, _ in bt.sides():
            box_bm(bm, x, x + 0.03, *bt.span(s, HW - 0.005, HW + 0.005), bt.RAIL_TOP, bt.TOP_RAIL)
        x += 1.2
    new_object('box_joints', bm, coll, ['trailer_frame'])


def build_fridge_unit(coll):
    x0, x1 = FRONT, FRONT + UNIT_DEPTH
    z0, z1 = BODY_TOP - 1.55, BODY_TOP - 0.2
    box('fridge_unit', coll, x0, x1, -0.98, 0.98, z0, z1, 'fridge_unit', bevel=0.06)
    # Condenser grilles and fans on the face.
    bm = bmesh.new()
    for i in range(7):
        z = z0 + 0.12 + i * 0.07
        box_bm(bm, x1, x1 + 0.01, -0.85, 0.85, z, z + 0.035)
    new_object('fridge_grille', bm, coll, ['fridge_grille'])
    bm = bmesh.new()
    for y in (-0.45, 0.45):
        cylinder_bm(bm, (x1 + 0.005, y, z1 - 0.42), 0.3, 0.02, axis='X', segments=24)
    fans = new_object('fridge_fans', bm, coll, ['fridge_grille'])
    smooth_by_angle(fans, 30)
    # Display / control panel on the nearside of the unit.
    box('fridge_display', coll, x1, x1 + 0.015, 0.55, 0.85, z0 + 0.65, z0 + 0.8, 'light_marker_front')
    # The fridge's own diesel tank, slung under the chassis.
    bm = bmesh.new()
    cylinder_bm(bm, (-4.2, 0.85, DECK - 0.4), 0.25, 1.1, axis='X', segments=16)
    tank = new_object('fridge_tank', bm, coll, ['steel'])
    smooth_by_angle(tank, 50)


def render_previews(out_dir):
    from ym_blender import preview_stage
    shoot = preview_stage(out_dir, line_centre_x=-5.6, line_length=15)
    shoot('fridge-front-three-quarter', (9.0, -8.0, 4.2), (-3.5, 0, 2.0), lens=35)
    shoot('fridge-rear-three-quarter', (-21.0, 7.5, 3.8), (-8.0, 0, 1.8), lens=40)


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    render_dir = argv[argv.index('--render') + 1] if '--render' in argv else None
    reset_scene()
    bt.make_materials()
    material('box_side', srgb('#eceef0'), rough=0.45)
    material('fridge_unit', srgb('#d3d7db'), rough=0.5)
    material('fridge_grille', srgb('#2a2d31'), rough=0.7)
    coll = collection('Trailer')
    build_box(coll)
    build_fridge_unit(coll)
    bt.build_chassis(coll)
    bt.build_bogie(coll)
    finish()
    export('fridge')
    if render_dir:
        render_previews(render_dir)


if __name__ == '__main__':
    main()
