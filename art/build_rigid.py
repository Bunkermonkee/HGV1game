"""
Builds the Yard Master 18-tonne rigid: the tractor unit's cab and interior
(art/build_tractor.py) on a 5.0 m wheelbase chassis with a 6.7 m box body
and a roller-shutter back. Saves art/rigid.blend and exports
src/assets/models/rigid.glb.

    blender --background --python art/build_rigid.py [-- --render out/]

Sizes match src/config/vehicle.ts (VEHICLES.rigid). Origin = centre of the
rear axle at ground level; facing +X; Z up; +Y nearside (left).
"""

import math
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
from mathutils import Vector  # noqa: E402
import build_tractor as bt  # noqa: E402
from ym_blender import (  # noqa: E402
    box, box_bm, collection, cylinder_bm, export, finish, material, new_object, preview_stage,
    reset_scene, smooth_by_angle, srgb,
)

# ---- Sizes (src/config/vehicle.ts VEHICLES.rigid) ---------------------------------

WHEELBASE = 5.0
FRONT_OVERHANG = 1.4
REAR_OVERHANG = 2.75
CAB_FRONT = WHEELBASE + FRONT_OVERHANG  # 6.4
CAB_REAR = CAB_FRONT - bt.CAB_LENGTH  # 4.05
BODY_FRONT = CAB_REAR - 0.1  # 3.95: kingpinSetback in the game
BODY_REAR = -REAR_OVERHANG
BODY_W = 2.55
BHW = BODY_W / 2
SUBFRAME_TOP = 1.22
BODY_TOP = 3.95

# Move the tractor script's cab forward to suit the longer wheelbase: its
# functions read these module values when they run.
bt.WHEELBASE = WHEELBASE
bt.FRONT_OVERHANG = FRONT_OVERHANG
bt.REAR_OVERHANG = REAR_OVERHANG
bt.CAB_FRONT = CAB_FRONT
bt.CAB_REAR = CAB_REAR
bt.EYE = Vector((CAB_FRONT - 0.95, -0.55, 2.55))
bt.MIRROR_X = CAB_FRONT - 0.45
bt.CLUSTER_X = bt.EYE.x + 0.65


def span(s, a, b):
    return tuple(sorted((s * a, s * b)))


def build_chassis(coll):
    bm = bmesh.new()
    for s in (1, -1):
        box_bm(bm, BODY_REAR + 0.1, CAB_FRONT - 0.25, *span(s, 0.38, 0.48), 0.72, 1.02)
    for x in (-2.4, -1.2, 0.9, 2.4, 3.9, 5.6):
        box_bm(bm, x, x + 0.08, -0.38, 0.38, 0.76, 0.98)
    # Body subframe runners.
    for s in (1, -1):
        box_bm(bm, BODY_REAR + 0.05, BODY_FRONT, *span(s, 0.36, 0.5), 1.02, SUBFRAME_TOP)
    new_object('chassis', bm, coll, ['chassis'])

    # Fuel tank (nearside) and battery box (offside), between the axles.
    bm = bmesh.new()
    cylinder_bm(bm, (2.6, 0.88, 0.74), 0.30, 1.5, axis='X', segments=20)
    tank = new_object('fuel_tank', bm, coll, ['steel'])
    smooth_by_angle(tank, 50)
    box('battery_box', coll, 2.0, 3.0, -1.12, -0.52, 0.48, 1.0, 'chassis', bevel=0.03)
    bm = bmesh.new()
    for y in (-0.2, 0.2):
        cylinder_bm(bm, (1.4, y, 0.6), 0.12, 0.9, axis='X', segments=12)
    new_object('air_tanks', bm, coll, ['chassis'])

    # Side guards between the axles, as on every UK rigid.
    bm = bmesh.new()
    x0, x1 = 0.75, WHEELBASE - 0.7
    for s in (1, -1):
        for z in (0.48, 0.86):
            box_bm(bm, x0, x1, *span(s, BHW - 0.1, BHW - 0.02), z, z + 0.09)
        for x in (x0 + 0.1, (x0 + x1) / 2, x1 - 0.1):
            box_bm(bm, x - 0.03, x + 0.03, *span(s, BHW - 0.12, BHW - 0.08), 0.48, 1.02)
    new_object('side_guards', bm, coll, ['trailer_frame'])

    # Body-mounted mudguards over the twin rears, front mudflaps.
    for s, tag in ((1, 'L'), (-1, 'R')):
        bm = bmesh.new()
        y0, y1 = sorted((s * 0.68, s * (BHW - 0.02)))
        box_bm(bm, -0.66, 0.66, y0, y1, 1.08, 1.13)
        box_bm(bm, -0.7, -0.66, y0, y1, 0.25, 1.13)
        box_bm(bm, 0.66, 0.7, y0, y1, 0.6, 1.13)
        new_object('mudguard_' + tag, bm, coll, ['chassis'])
        y0, y1 = sorted((s * 0.80, s * 1.20))
        box('mudflap_front_' + tag, coll, WHEELBASE - 0.64, WHEELBASE - 0.61, y0, y1, 0.30, bt.CAB_FLOOR, 'tyre')

    # Rear under-run bar and the light bar.
    bm = bmesh.new()
    box_bm(bm, BODY_REAR + 0.05, BODY_REAR + 0.17, -BHW + 0.15, BHW - 0.15, 0.42, 0.56)
    for y in (-0.7, 0.7):
        box_bm(bm, BODY_REAR + 0.07, BODY_REAR + 0.15, y - 0.04, y + 0.04, 0.56, 1.02)
    new_object('rear_bumper', bm, coll, ['trailer_frame'])
    box('rear_light_bar', coll, BODY_REAR - 0.02, BODY_REAR + 0.1, -BHW + 0.1, BHW - 0.1, 0.92, 1.2, 'chassis')
    lx0, lx1 = BODY_REAR - 0.04, BODY_REAR - 0.02
    for s, tag in ((1, 'L'), (-1, 'R')):
        box('tail_light_' + tag, coll, lx0, lx1, *span(s, 0.95, 1.15), 0.98, 1.14, 'light_tail')
        box('brake_light_' + tag, coll, lx0, lx1, *span(s, 0.78, 0.94), 0.98, 1.14, 'light_brake')
        box('reverse_light_' + tag, coll, lx0, lx1, *span(s, 0.62, 0.76), 0.98, 1.14, 'light_reverse')
        box('rear_indicator_' + tag, coll, lx0, lx1, *span(s, 1.16, 1.22), 0.98, 1.14, 'light_indicator')
    box('fog_light', coll, lx0, lx1, -0.5, -0.36, 0.98, 1.14, 'light_fog')
    box('number_plate', coll, lx0, lx1, -0.26, 0.26, 0.96, 1.08, 'number_plate')


def build_body(coll):
    z0 = SUBFRAME_TOP
    # Floor, then the box: smooth GRP sides with a UV map for a future livery.
    box('body_floor', coll, BODY_REAR, BODY_FRONT, -BHW, BHW, z0, z0 + 0.12, 'chassis')
    for s, tag in ((1, 'L'), (-1, 'R')):
        bm = bmesh.new()
        uv = bm.loops.layers.uv.new('UVMap')
        y = s * (BHW - 0.02)
        za, zb = z0 + 0.12, BODY_TOP - 0.06
        xs = (BODY_REAR + 0.08, BODY_FRONT - 0.06)
        corners = [(xs[0], y, za), (xs[1], y, za), (xs[1], y, zb), (xs[0], y, zb)]
        f = bm.faces.new([bm.verts.new(c) for c in corners])
        for loop, c in zip(f.loops, corners):
            u = (c[0] - xs[0]) / (xs[1] - xs[0])
            loop[uv].uv = (u if s < 0 else 1 - u, (c[2] - za) / (zb - za))
        ob = new_object('box_side_' + tag, bm, coll, ['box_side'])
        ob.modifiers.new('Thick', 'SOLIDIFY').thickness = 0.04
    # Front wall, roof and the aluminium corner and edge trims.
    box('body_front', coll, BODY_FRONT - 0.06, BODY_FRONT, -BHW + 0.02, BHW - 0.02, z0 + 0.12, BODY_TOP - 0.04, 'box_side')
    box('body_roof', coll, BODY_REAR + 0.02, BODY_FRONT - 0.02, -BHW + 0.02, BHW - 0.02, BODY_TOP - 0.06, BODY_TOP, 'trailer_roof')
    bm = bmesh.new()
    for s in (1, -1):
        for zz in ((z0 + 0.08, z0 + 0.2), (BODY_TOP - 0.1, BODY_TOP)):
            box_bm(bm, BODY_REAR, BODY_FRONT, *span(s, BHW - 0.05, BHW + 0.005), *zz)
        for xx in ((BODY_REAR - 0.02, BODY_REAR + 0.1), (BODY_FRONT - 0.08, BODY_FRONT + 0.01)):
            box_bm(bm, *xx, *span(s, BHW - 0.1, BHW + 0.005), z0 + 0.08, BODY_TOP)
    box_bm(bm, BODY_REAR - 0.03, BODY_REAR + 0.1, -BHW, BHW, BODY_TOP - 0.22, BODY_TOP)
    new_object('body_frame', bm, coll, ['trailer_frame'])

    # Roller shutter: horizontal slats, a bottom bar and a pull strap.
    bm = bmesh.new()
    za, zb = z0 + 0.12, BODY_TOP - 0.22
    n = int((zb - za) / 0.11)
    for i in range(n):
        z = za + i * (zb - za) / n
        box_bm(bm, BODY_REAR - 0.02, BODY_REAR, -BHW + 0.1, BHW - 0.1, z + 0.004, z + (zb - za) / n - 0.004)
    shutter = new_object('rear_doors', bm, coll, ['rear_door'])
    del shutter
    box('shutter_bar', coll, BODY_REAR - 0.05, BODY_REAR - 0.01, -BHW + 0.1, BHW - 0.1, za, za + 0.08, 'steel')
    box('shutter_strap', coll, BODY_REAR - 0.04, BODY_REAR - 0.02, -0.05, 0.05, za + 0.08, za + 0.5, 'strap')

    # Rear marker boards on the light bar and amber side markers.
    for s, tag in ((1, 'L'), (-1, 'R')):
        bm = bmesh.new()
        box_bm(bm, BODY_REAR - 0.06, BODY_REAR - 0.04, *span(s, 0.12, 0.6), z0 + 0.2, z0 + 0.4, mat=0)
        box_bm(bm, BODY_REAR - 0.065, BODY_REAR - 0.06, *span(s, 0.15, 0.57), z0 + 0.23, z0 + 0.37, mat=1)
        new_object('marker_board_' + tag, bm, coll, ['marker_red', 'marker_yellow'])
    bm = bmesh.new()
    for x in (BODY_REAR + 0.8, 0.5, 2.8):
        for s in (1, -1):
            box_bm(bm, x - 0.05, x + 0.05, *span(s, BHW, BHW + 0.02), z0 + 0.1, z0 + 0.17)
    new_object('side_markers', bm, coll, ['light_marker'])
    for s, tag in ((1, 'L'), (-1, 'R')):
        box('body_marker_' + tag, coll, BODY_REAR - 0.04, BODY_REAR - 0.01, *span(s, BHW - 0.18, BHW - 0.06), BODY_TOP - 0.18, BODY_TOP - 0.1, 'light_tail')


def make_materials():
    bt.make_materials()
    material('box_side', srgb('#eef0f2'), rough=0.4)
    material('trailer_roof', srgb('#e4e7ea'), rough=0.6)
    material('trailer_frame', srgb('#a4aab0'), rough=0.4, metal=0.6)
    material('rear_door', srgb('#d6d9dc'), rough=0.45, metal=0.3)
    material('strap', srgb('#3c3f44'), rough=0.8)
    material('marker_red', srgb('#c8141b'), rough=0.5, emit=0.05)
    material('marker_yellow', srgb('#f5c400'), rough=0.5, emit=0.05)
    material('number_plate', srgb('#f6c90e'), rough=0.4)
    material('light_fog', srgb('#e01410'), rough=0.3, emit=0.4)
    material('light_marker', srgb('#ff9a10'), rough=0.3, emit=0.5)


def render_previews(out_dir):
    shoot = preview_stage(out_dir, line_centre_x=1.8, line_length=16)
    shoot('rigid-front-three-quarter', (14.0, -9.0, 3.8), (2.0, 0, 1.8), lens=40)
    shoot('rigid-rear-three-quarter', (-11.5, 7.0, 3.6), (0.5, 0, 1.6), lens=40)
    ahead = bt.EYE + Vector((math.cos(-0.1), 0, math.sin(-0.1))) * 10
    shoot('rigid-driver-seat', tuple(bt.EYE), tuple(ahead), hfov=88, hide=('glass_',))


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    render_dir = argv[argv.index('--render') + 1] if '--render' in argv else None
    reset_scene()
    make_materials()
    body = collection('Rigid')
    interior = collection('Interior')
    bt.build_cab(body)
    bt.build_interior(interior)
    build_chassis(body)
    build_body(body)
    bt.build_wheels(body)
    finish()
    export('rigid')
    if render_dir:
        render_previews(render_dir)


if __name__ == '__main__':
    main()
