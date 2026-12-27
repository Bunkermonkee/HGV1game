"""
Builds the Yard Master low loader: a step-frame semi-low loader with a raised
gooseneck over the fifth wheel, a timber well deck on small wheels, folded
rear ramps and a 13-tonne tracked digger chained down on the deck. Saves
art/lowloader.blend and exports src/assets/models/lowloader.glb.

    blender --background --python art/build_lowloader.py [-- --render out/]

Sizes match src/config/vehicle.ts (VEHICLES.lowloader). Origin = the kingpin
at ground level; facing +X; Z up; +Y nearside (left). The wheels, landing
feet and lamps follow the trailer's naming (see build_trailer.py), so the
game drives them the same way.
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
import build_trailer as bt  # noqa: E402
from ym_blender import (  # noqa: E402
    DECK, box, box_bm, collection, cylinder_bm, export, finish, material, new_object, preview_stage,
    prism, reset_scene, set_origin, smooth_by_angle, srgb, tube_bm,
)

# ---- Sizes (src/config/vehicle.ts VEHICLES.lowloader) --------------------------------

LENGTH = 14.6
WIDTH = 2.55
KINGPIN_SETBACK = 1.4
KINGPIN_TO_BOGIE = 10.0
AXLE_COUNT = 3
AXLE_SPACING = 1.36
WHEEL_D = 0.75
WHEEL_W = 0.3

FRONT = KINGPIN_SETBACK  # +1.4
REAR = -(LENGTH - KINGPIN_SETBACK)  # -13.2
HW = WIDTH / 2
AXLES = [-KINGPIN_TO_BOGIE + (i - (AXLE_COUNT - 1) / 2) * AXLE_SPACING for i in range(AXLE_COUNT)]
NECK_REAR = FRONT - 3.3  # where the gooseneck steps down to the deck
NECK_TOP = DECK + 0.5
DECK_TOP = 1.0
DECK_BOTTOM = 0.8
LEG_X = -1.5
LEG_Y = 0.95
LEG_TRAVEL = 0.5
DIGGER_X = (REAR + 1.4 + NECK_REAR - 0.7) / 2 - 0.1

# The trailer script's bogie and wheel code, with this trailer's small wheels.
bt.WHEEL_D = WHEEL_D
bt.WHEEL_W = WHEEL_W
bt.AXLES = AXLES
bt.HW = HW
bt.DECK = DECK_BOTTOM + 0.45  # bogie hangers and air bags end under the deck


def span(s, a, b):
    return tuple(sorted((s * a, s * b)))


def sides():
    return ((1, 'L'), (-1, 'R'))


def build_frame(coll):
    # Gooseneck: a box over the fifth wheel, its underside at fifth-wheel height.
    box('gooseneck', coll, NECK_REAR, FRONT, -HW, HW, DECK, NECK_TOP, 'lowloader_paint', bevel=0.03)
    # The swan-neck step down to the deck, as a side profile across the width.
    prism('neck_step', coll, [
        (NECK_REAR + 0.05, DECK),
        (NECK_REAR + 0.05, NECK_TOP),
        (NECK_REAR - 0.75, DECK_TOP),
        (NECK_REAR - 0.75, DECK_BOTTOM),
        (NECK_REAR - 0.2, DECK_BOTTOM),
    ], -HW + 0.05, HW - 0.05, 'lowloader_paint', bevel=0.02)
    # Main deck: outer beams and cross members, painted; the timber laid on top.
    bm = bmesh.new()
    for s, _ in sides():
        box_bm(bm, REAR, NECK_REAR - 0.7, *span(s, HW - 0.14, HW), DECK_BOTTOM, DECK_TOP)
    box_bm(bm, REAR, REAR + 0.16, -HW, HW, DECK_BOTTOM - 0.05, DECK_TOP)
    new_object('deck_frame', bm, coll, ['lowloader_paint'])
    bm = bmesh.new()
    n = 10
    for i in range(n):
        y0 = -HW + 0.14 + i * (WIDTH - 0.28) / n
        box_bm(bm, REAR + 0.16, NECK_REAR - 0.7, y0 + 0.006, y0 + (WIDTH - 0.28) / n - 0.006, DECK_TOP - 0.06, DECK_TOP - 0.01)
    new_object('deck_timber', bm, coll, ['deck_timber'])
    box('deck_floor', coll, REAR + 0.16, NECK_REAR - 0.7, -HW + 0.14, HW - 0.14, DECK_BOTTOM + 0.02, DECK_TOP - 0.06, 'chassis')
    # Neck top plate (chequer plate) and the headboard rail.
    box('neck_plate', coll, NECK_REAR + 0.05, FRONT - 0.05, -HW + 0.05, HW - 0.05, NECK_TOP, NECK_TOP + 0.02, 'steel')
    bm = bmesh.new()
    box_bm(bm, FRONT - 0.12, FRONT - 0.04, -HW + 0.05, HW - 0.05, NECK_TOP + 0.02, NECK_TOP + 0.55)
    for y in (-HW + 0.1, 0, HW - 0.1):
        box_bm(bm, FRONT - 0.12, FRONT - 0.04, y - 0.04, y + 0.04, NECK_TOP, NECK_TOP + 0.55)
    new_object('neck_headboard', bm, coll, ['lowloader_paint'])

    # Lashing rings along the deck edges.
    bm = bmesh.new()
    x = REAR + 1.2
    while x < NECK_REAR - 0.9:
        for s, _ in sides():
            box_bm(bm, x, x + 0.1, *span(s, HW - 0.1, HW - 0.02), DECK_TOP, DECK_TOP + 0.03)
        x += 1.2
    new_object('lashing_points', bm, coll, ['steel'])

    # Kingpin under the neck.
    bm = bmesh.new()
    cylinder_bm(bm, (0, 0, DECK - 0.07), 0.045, 0.1, axis='Z', segments=12)
    cylinder_bm(bm, (0, 0, DECK - 0.115), 0.06, 0.02, axis='Z', segments=12)
    new_object('kingpin', bm, coll, ['steel'])
    box('rubbing_plate', coll, -1.0, FRONT - 0.15, -0.7, 0.7, DECK - 0.03, DECK, 'chassis')


def build_ramps(coll):
    # Two loading ramps hinged at the back of the deck, folded up (about 70°).
    tilt = math.radians(70)
    for s, tag in sides():
        bm = bmesh.new()
        box_bm(bm, 0, 0.08, -0.4, 0.4, 0, 1.7)
        for i in range(8):
            z = 0.15 + i * 0.2
            box_bm(bm, -0.025, 0, -0.38, 0.38, z, z + 0.04)
        ramp = new_object('ramp_' + tag, bm, coll, ['lowloader_paint'])
        ramp.location = (REAR + 0.05, s * 0.72, DECK_TOP)
        ramp.rotation_euler = (0, math.pi / 2 - tilt, 0)  # leaning forwards over the deck
        # Long-vehicle marker board on the back of each ramp.
        bm = bmesh.new()
        box_bm(bm, -0.035, -0.025, -0.36, 0.36, 0.9, 1.35, mat=0)
        box_bm(bm, -0.04, -0.035, -0.33, 0.33, 0.93, 1.32, mat=1)
        board = new_object('marker_board_' + tag, bm, coll, ['marker_red', 'marker_yellow'])
        board.location = ramp.location
        board.rotation_euler = ramp.rotation_euler
    # Hydraulic rams that hold them.
    bm = bmesh.new()
    for s, _ in sides():
        tube_bm(bm, (REAR + 1.4, s * 0.72, DECK_TOP + 0.05), (REAR + 0.5, s * 0.72, DECK_TOP + 0.9), 0.04)
    new_object('ramp_rams', bm, coll, ['steel'])


def build_running_gear(coll):
    # Landing legs under the neck: housings, crank and the feet that wind up.
    bm = bmesh.new()
    for s, _ in sides():
        box_bm(bm, LEG_X - 0.08, LEG_X + 0.08, *span(s, LEG_Y - 0.08, LEG_Y + 0.08), 0.72, DECK)
    tube_bm(bm, (LEG_X, LEG_Y - 0.08, 0.85), (LEG_X, -LEG_Y + 0.08, 0.85), 0.03)
    new_object('landing_gear', bm, coll, ['lowloader_paint'])
    bm = bmesh.new()
    tube_bm(bm, (LEG_X, LEG_Y + 0.08, 0.95), (LEG_X, HW - 0.02, 0.95), 0.02)
    tube_bm(bm, (LEG_X, HW - 0.02, 0.95), (LEG_X, HW - 0.02, 0.72), 0.018)
    new_object('landing_crank', bm, coll, ['steel'])
    for s, tag in sides():
        bm = bmesh.new()
        box_bm(bm, LEG_X - 0.06, LEG_X + 0.06, *span(s, LEG_Y - 0.06, LEG_Y + 0.06), 0.06, 0.9)
        box_bm(bm, LEG_X - 0.16, LEG_X + 0.16, *span(s, LEG_Y - 0.16, LEG_Y + 0.16), 0.0, 0.06)
        foot = new_object('landing_foot_' + tag, bm, coll, ['steel'])
        set_origin(foot, (LEG_X, s * LEG_Y, 0))
        foot['travel'] = LEG_TRAVEL

    bt.build_bogie(coll)
    # Side under-run guards between the neck and the bogie.
    bm = bmesh.new()
    x0, x1 = NECK_REAR - 0.9, AXLES[-1] + 0.6
    for s, _ in sides():
        box_bm(bm, x1, x0, *span(s, HW - 0.1, HW - 0.02), 0.42, 0.5)
        for x in (x0, (x0 + x1) / 2, x1):
            box_bm(bm, x - 0.03, x + 0.03, *span(s, HW - 0.12, HW - 0.06), 0.42, DECK_BOTTOM)
    new_object('side_guards', bm, coll, ['trailer_frame'])

    # Amber side markers along the deck edge, front markers on the neck.
    bm = bmesh.new()
    x = REAR + 1.0
    while x < FRONT - 0.6:
        z = NECK_TOP - 0.15 if x > NECK_REAR else DECK_BOTTOM + 0.05
        for s in (1, -1):
            box_bm(bm, x - 0.05, x + 0.05, *span(s, HW - 0.01, HW + 0.015), z, z + 0.07)
        x += 2.4
    new_object('side_markers', bm, coll, ['light_marker'])
    for s, tag in sides():
        box('front_marker_' + tag, coll, FRONT - 0.02, FRONT + 0.02, *span(s, HW - 0.16, HW - 0.04), NECK_TOP - 0.15, NECK_TOP - 0.05, 'light_marker_front')
    for y, mat in ((0.45, 'air_red'), (0.3, 'air_yellow'), (-0.35, 'chassis')):
        bm = bmesh.new()
        cylinder_bm(bm, (FRONT + 0.04, y, DECK + 0.25), 0.05, 0.12, axis='X', segments=12)
        new_object('coupling_' + mat, bm, coll, [mat])

    # Rear lamps in the back of the deck beam, under the ramps.
    lx0, lx1 = REAR - 0.03, REAR - 0.005
    z0, z1 = DECK_BOTTOM + 0.0, DECK_BOTTOM + 0.15
    for s, tag in sides():
        box('tail_light_' + tag, coll, lx0, lx1, *span(s, 0.95, 1.15), z0, z1, 'light_tail')
        box('brake_light_' + tag, coll, lx0, lx1, *span(s, 0.78, 0.94), z0, z1, 'light_brake')
        box('reverse_light_' + tag, coll, lx0, lx1, *span(s, 0.62, 0.76), z0, z1, 'light_reverse')
        box('rear_indicator_' + tag, coll, lx0, lx1, *span(s, 1.16, 1.22), z0, z1, 'light_indicator')
    box('fog_light', coll, lx0, lx1, -0.5, -0.36, z0, z1, 'light_fog')
    box('number_plate', coll, lx0, lx1, -0.26, 0.26, z0 - 0.02, z1 - 0.02, 'number_plate')
    # Under-run bar below the deck.
    bm = bmesh.new()
    box_bm(bm, REAR + 0.1, REAR + 0.22, -HW + 0.15, HW - 0.15, 0.36, 0.5)
    for y in (-0.7, 0.7):
        box_bm(bm, REAR + 0.12, REAR + 0.2, y - 0.04, y + 0.04, 0.5, DECK_BOTTOM)
    new_object('rear_bumper', bm, coll, ['trailer_frame'])


def build_digger(coll):
    """A 13-tonne tracked excavator facing the rear, arm folded, bucket on the deck."""
    x, z = DIGGER_X, DECK_TOP
    # Tracks and the undercarriage.
    bm = bmesh.new()
    for s, _ in sides():
        y0, y1 = span(s, 0.62, 1.2)
        box_bm(bm, x - 1.75, x + 1.75, y0, y1, z, z + 0.72)
        for xx in (x - 1.6, x + 1.6):
            cylinder_bm(bm, (xx, s * 0.91, z + 0.36), 0.36, 0.6, axis='Y', segments=16)
    new_object('digger_tracks', bm, coll, ['digger_track'])
    bm = bmesh.new()
    for s, _ in sides():
        box_bm(bm, x - 1.5, x + 1.5, *span(s, 1.2, 1.205), z + 0.15, z + 0.6)
    box_bm(bm, x - 1.3, x + 1.3, -0.62, 0.62, z + 0.25, z + 0.65)
    cylinder_bm(bm, (x, 0, z + 0.78), 0.55, 0.25, axis='Z', segments=20)
    new_object('digger_undercarriage', bm, coll, ['digger_dark'])

    # Upper house, counterweight, engine cover.
    zh = z + 0.9
    box('digger_house', coll, x - 0.9, x + 1.45, -1.15, 1.15, zh, zh + 0.95, 'digger_paint', bevel=0.08)
    box('digger_counterweight', coll, x + 1.45, x + 1.95, -1.12, 1.12, zh, zh + 0.85, 'digger_dark', bevel=0.18)
    box('digger_exhaust', coll, x + 0.8, x + 0.9, -0.75, -0.65, zh + 0.95, zh + 1.3, 'digger_dark')

    # Cab on the nearside front of the house: frame and glass.
    cx0, cx1 = x - 0.95, x + 0.45
    cy0, cy1 = 0.12, 1.12
    box('digger_cab', coll, cx0 + 0.04, cx1, cy0, cy1, zh + 0.95, zh + 1.0, 'digger_paint')
    box('digger_cab_roof', coll, cx0, cx1 + 0.05, cy0 - 0.03, cy1 + 0.03, zh + 2.55, zh + 2.62, 'digger_paint', bevel=0.02)
    bm = bmesh.new()
    for px in (cx0, cx1 - 0.06):
        for py in (cy0, cy1 - 0.06):
            box_bm(bm, px, px + 0.06, py, py + 0.06, zh + 0.95, zh + 2.55)
    new_object('digger_cab_frame', bm, coll, ['digger_dark'])
    box('glass_digger', coll, cx0 + 0.02, cx1 - 0.02, cy0 + 0.02, cy1 - 0.02, zh + 1.0, zh + 2.53, 'glass')
    box('digger_seat', coll, x - 0.35, x + 0.05, 0.42, 0.82, zh + 0.95, zh + 1.55, 'digger_dark')

    # Boom: up and back from the front of the house, then the dipper arm down to
    # the bucket resting on the deck, all on the offside of the cab.
    by = -0.45
    root = (x - 0.85, by, zh + 0.5)
    knee = (x - 3.1, by, zh + 1.95)
    tip = (x - 3.9, by, z + 0.55)
    bm = bmesh.new()
    for a, b, w in ((root, knee, 0.22), (knee, tip, 0.15)):
        tube_bm(bm, a, b, w)
    arm = new_object('digger_boom', bm, coll, ['digger_paint'])
    smooth_by_angle(arm, 40)
    bm = bmesh.new()
    tube_bm(bm, (x - 0.9, by, zh + 0.25), (x - 2.3, by, zh + 1.6), 0.07)
    tube_bm(bm, (x - 3.0, by, zh + 2.05), (x - 3.85, by, z + 0.85), 0.06)
    new_object('digger_rams', bm, coll, ['steel'])
    bm = bmesh.new()
    box_bm(bm, x - 4.25, x - 3.55, by - 0.42, by + 0.42, z, z + 0.55)
    for i in range(5):
        yy = by - 0.36 + i * 0.18
        box_bm(bm, x - 4.4, x - 4.25, yy - 0.03, yy + 0.03, z, z + 0.08)
    new_object('digger_bucket', bm, coll, ['digger_dark'])

    # Chains from the tracks to the deck's lashing points.
    bm = bmesh.new()
    for s, _ in sides():
        for dx in (-1.9, 1.9):
            tube_bm(bm, (x + dx * 0.85, s * 1.05, z + 0.4), (x + dx, s * (HW - 0.06), z + 0.02), 0.015)
    new_object('digger_chains', bm, coll, ['steel'])


def make_materials():
    bt.make_materials()
    material('lowloader_paint', srgb('#2f3237'), rough=0.55, metal=0.2)
    material('deck_timber', srgb('#8a6a48'), rough=0.9)
    material('digger_paint', srgb('#f2b705'), rough=0.45)
    material('digger_dark', srgb('#26282b'), rough=0.7)
    material('digger_track', srgb('#151617'), rough=0.9)
    material('glass', srgb('#1e2a33'), rough=0.05)


def render_previews(out_dir):
    shoot = preview_stage(out_dir, line_centre_x=-6.0, line_length=16)
    shoot('lowloader-front-three-quarter', (8.5, -9.0, 4.8), (-5.0, 0, 1.4), lens=32)
    shoot('lowloader-rear-three-quarter', (-21.5, 8.0, 4.2), (-8.0, 0, 1.4), lens=38)
    shoot('lowloader-side', (-5.9, -32, 1.8), (-5.9, 0, 1.8), ortho=15.5)


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    render_dir = argv[argv.index('--render') + 1] if '--render' in argv else None
    reset_scene()
    make_materials()
    coll = collection('Trailer')
    build_frame(coll)
    build_ramps(coll)
    build_running_gear(coll)
    build_digger(collection('Load'))
    finish()
    export('lowloader')
    if render_dir:
        render_previews(render_dir)


if __name__ == '__main__':
    main()
