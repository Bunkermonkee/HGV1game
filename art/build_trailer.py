"""
Builds the Yard Master trailer (13.6 m tri-axle curtainsider) in Blender,
saves art/trailer.blend and exports src/assets/models/trailer.glb.

Run it either inside Blender (Scripting tab → Open → art/build_trailer.py →
Run Script; it replaces whatever is in the scene) or headless:

    blender --background --python art/build_trailer.py
    blender --background --python art/build_trailer.py -- --render out/   # also render previews

The previews couple it to the tractor, so run build_tractor.py first.

Every size comes from src/config/vehicle.ts (TRAILER) and the deck and roof
heights in src/render3d/first-person.ts.

Origin = the kingpin, at ground level; the trailer faces +X (its front is at
+1.2 m, its rear at -12.4 m); Z up; +Y is the nearside (left), -Y the
offside (right).

Landing legs: the inner legs and feet (landing_foot_L/R) are modelled down,
standing on the ground, as when the trailer is parked. Each carries a
"travel" custom property (exported as glTF extras): raise it by that many
metres to wind the legs up once the trailer is coupled.

Livery: each curtain (curtain_L/R) is UV-mapped 0–1 along its whole length
and height, with U running left to right as you look at that side, so one
unmirrored livery image reads correctly on both.
"""

import math
import os
import sys

import bpy


def _art_dir():
    """This folder, whether run headless or from Blender's text editor."""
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
from ym_blender import (  # noqa: E402
    ART, BODY_TOP, DECK, box, box_bm, collection, cylinder_bm, export, finish, material,
    new_object, preview_stage, reset_scene, set_origin, smooth_by_angle, srgb, tube_bm,
)

# ---- Sizes (src/config/vehicle.ts TRAILER) ----------------------------------------

LENGTH = 13.6
WIDTH = 2.55
KINGPIN_SETBACK = 1.2
KINGPIN_TO_BOGIE = 7.7
AXLE_COUNT = 3
AXLE_SPACING = 1.31
TRACK = 2.05
WHEEL_D = 0.95
WHEEL_W = 0.4

FRONT = KINGPIN_SETBACK  # +1.2
REAR = -(LENGTH - KINGPIN_SETBACK)  # -12.4
HW = WIDTH / 2
AXLES = [-KINGPIN_TO_BOGIE + (i - (AXLE_COUNT - 1) / 2) * AXLE_SPACING for i in range(AXLE_COUNT)]

FLOOR_TOP = DECK + 0.15  # load bed
RAIL_TOP = DECK + 0.22  # bottom side rail, where the curtain starts
TOP_RAIL = BODY_TOP - 0.12  # cantrail, where the curtain ends
LEG_X = -2.4  # landing legs (first-person.ts)
LEG_Y = 1.0
LEG_TRAVEL = 0.5  # how far the legs wind up when coupled
STRAP_PITCH = 0.9

# Tractor: its fifth wheel is this far ahead of its rear axle (vehicle.ts TRACTOR).
FIFTH_WHEEL_AHEAD = 0.35


def make_materials():
    material('curtain', srgb('#1f2226'), rough=0.75)
    material('trailer_roof', srgb('#eef0f2'), rough=0.6)
    material('trailer_frame', srgb('#a4aab0'), rough=0.4, metal=0.6)
    material('chassis', srgb('#26282b'), rough=0.7)
    material('steel', srgb('#a3a8ae'), rough=0.35, metal=0.8)
    material('strap', srgb('#3c3f44'), rough=0.8)
    material('tyre', srgb('#151515'), rough=0.9)
    material('rim', srgb('#c9ccd0'), rough=0.3, metal=0.7)
    material('rear_door', srgb('#d9dcdf'), rough=0.5)
    material('marker_red', srgb('#c8141b'), rough=0.5, emit=0.05)
    material('marker_yellow', srgb('#f5c400'), rough=0.5, emit=0.05)
    material('number_plate', srgb('#f6c90e'), rough=0.4)
    material('air_red', srgb('#c0181a'), rough=0.5)
    material('air_yellow', srgb('#e8b800'), rough=0.5)
    material('light_tail', srgb('#c0100c'), rough=0.3, emit=0.4)
    material('light_brake', srgb('#ff1a10'), rough=0.3, emit=0.4)
    material('light_reverse', srgb('#f4f4f4'), rough=0.2, emit=0.2)
    material('light_indicator', srgb('#ff8a00'), rough=0.3, emit=0.4)
    material('light_fog', srgb('#e01410'), rough=0.3, emit=0.4)
    material('light_marker', srgb('#ff9a10'), rough=0.3, emit=0.5)
    material('light_marker_front', srgb('#f6f6f0'), rough=0.3, emit=0.3)


def sides():
    return ((1, 'L'), (-1, 'R'))


def span(s, a, b):
    """y0, y1 for a strip from |y|=a to |y|=b on side s."""
    return tuple(sorted((s * a, s * b)))


# ---- Body ------------------------------------------------------------------------------


def build_curtain(coll, s, tag):
    """Curtain on one side: tensioned flat at each strap, sagging in a touch
    between them, UV-mapped for a livery."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new('UVMap')
    x0, x1 = REAR + 0.12, FRONT - 0.1
    z0, z1 = RAIL_TOP, TOP_RAIL
    n = max(2, round((x1 - x0) / STRAP_PITCH))
    cols = []
    for i in range(n * 2 + 1):
        x = x0 + (x1 - x0) * i / (n * 2)
        sag = 0.0 if i % 2 == 0 else 0.018
        cols.append((x, s * (HW - 0.01 - sag)))
    rows = [z0, (z0 + z1) / 2, z1]
    grid = [[bm.verts.new((x, y, z)) for z in rows] for x, y in cols]
    for i in range(len(cols) - 1):
        for j in range(len(rows) - 1):
            f = bm.faces.new((grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]))
            for loop in f.loops:
                x, _, z = loop.vert.co
                # U runs left to right as you look at this side.
                u = (FRONT - x) / (x1 - x0) if s > 0 else (x - REAR) / (x1 - x0)
                loop[uv].uv = (min(max(u, 0), 1), (z - z0) / (z1 - z0))
    # Faces must point outwards, away from the trailer's centre line.
    for f in bm.faces:
        f.normal_update()
        if f.normal.y * s < 0:
            f.normal_flip()
    me = bpy.data.meshes.new('curtain_' + tag)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(bpy.data.materials['curtain'])
    ob = bpy.data.objects.new('curtain_' + tag, me)
    coll.objects.link(ob)
    smooth_by_angle(ob, 30)

    # Straps with buckles near the bottom.
    bm = bmesh.new()
    for i in range(n + 1):
        x = x0 + (x1 - x0) * i / n
        if i in (0, n):
            continue
        y0, y1 = span(s, HW - 0.012, HW + 0.004)
        box_bm(bm, x - 0.025, x + 0.025, y0, y1, z0 + 0.02, z1 - 0.02)
        y0, y1 = span(s, HW - 0.005, HW + 0.02)
        box_bm(bm, x - 0.04, x + 0.04, y0, y1, z0 + 0.12, z0 + 0.26, mat=1)
    new_object('curtain_straps_' + tag, bm, coll, ['strap', 'steel'])


def build_body(coll):
    for s, tag in sides():
        build_curtain(coll, s, tag)

    # Frame: bottom side rails, cantrails, corner posts and the headboard.
    bm = bmesh.new()
    for s, _ in sides():
        box_bm(bm, REAR, FRONT, *span(s, HW - 0.08, HW), DECK - 0.05, RAIL_TOP)
        box_bm(bm, REAR, FRONT, *span(s, HW - 0.08, HW), TOP_RAIL, BODY_TOP - 0.02)
        for x0, x1 in ((REAR, REAR + 0.12), (FRONT - 0.1, FRONT)):
            box_bm(bm, x0, x1, *span(s, HW - 0.12, HW), DECK, BODY_TOP - 0.02)
    # Rear frame header and sill.
    box_bm(bm, REAR - 0.02, REAR + 0.12, -HW, HW, TOP_RAIL - 0.12, BODY_TOP - 0.02)
    box_bm(bm, REAR - 0.04, REAR + 0.12, -HW, HW, DECK - 0.08, RAIL_TOP - 0.02)
    new_object('trailer_frame', bm, coll, ['trailer_frame'])

    # Headboard: a ribbed front wall.
    bm = bmesh.new()
    box_bm(bm, FRONT - 0.06, FRONT, -HW + 0.08, HW - 0.08, DECK, TOP_RAIL)
    for i in range(6):
        z = DECK + 0.35 + i * 0.42
        box_bm(bm, FRONT, FRONT + 0.03, -HW + 0.15, HW - 0.15, z, z + 0.06)
    new_object('headboard', bm, coll, ['trailer_frame'])

    # Roof.
    box('trailer_roof', coll, REAR + 0.02, FRONT - 0.02, -HW + 0.02, HW - 0.02, BODY_TOP - 0.04, BODY_TOP, 'trailer_roof')

    # Load bed (the floor you'd see with a curtain open) and the rubbing plate.
    box('load_bed', coll, REAR + 0.1, FRONT - 0.06, -HW + 0.08, HW - 0.08, DECK, FLOOR_TOP, 'chassis')

    # Rear doors: two leaves, each with two lock bars and handles.
    bm = bmesh.new()
    for s, _ in sides():
        box_bm(bm, REAR - 0.03, REAR - 0.01, *span(s, 0.01, HW - 0.1), RAIL_TOP - 0.02, TOP_RAIL - 0.1)
    door = new_object('rear_doors', bm, coll, ['rear_door'])
    bm = bmesh.new()
    for s, _ in sides():
        for y in (0.28, 0.95):
            cylinder_bm(bm, (REAR - 0.06, s * y, (RAIL_TOP + TOP_RAIL) / 2), 0.022, TOP_RAIL - RAIL_TOP - 0.05, axis='Z', segments=8)
            box_bm(bm, REAR - 0.1, REAR - 0.04, *span(s, y - 0.02, y + 0.14), 1.95, 2.0)
        for z in (RAIL_TOP + 0.3, (RAIL_TOP + TOP_RAIL) / 2, TOP_RAIL - 0.4):
            box_bm(bm, REAR - 0.05, REAR - 0.02, *span(s, HW - 0.22, HW - 0.06), z, z + 0.12)
    new_object('rear_door_gear', bm, coll, ['steel'])
    del door

    # Long-vehicle marker boards on the doors, red border with yellow inside.
    for s, tag in sides():
        bm = bmesh.new()
        box_bm(bm, REAR - 0.05, REAR - 0.03, *span(s, 0.18, 1.08), RAIL_TOP + 0.05, RAIL_TOP + 0.25, mat=0)
        box_bm(bm, REAR - 0.055, REAR - 0.05, *span(s, 0.21, 1.05), RAIL_TOP + 0.08, RAIL_TOP + 0.22, mat=1)
        new_object('marker_board_' + tag, bm, coll, ['marker_red', 'marker_yellow'])

    # Front marker lamps (white) at the top corners, and the air/electric couplings.
    for s, tag in sides():
        box('front_marker_' + tag, coll, FRONT + 0.0, FRONT + 0.04, *span(s, HW - 0.16, HW - 0.04), BODY_TOP - 0.18, BODY_TOP - 0.1, 'light_marker_front')
    for y, mat in ((0.45, 'air_red'), (0.3, 'air_yellow'), (-0.35, 'chassis')):
        bm = bmesh.new()
        cylinder_bm(bm, (FRONT + 0.06, y, DECK + 0.4), 0.05, 0.12, axis='X', segments=12)
        new_object('coupling_' + mat, bm, coll, [mat])


# ---- Chassis and running gear ------------------------------------------------------------


def build_chassis(coll):
    bm = bmesh.new()
    for s in (1, -1):
        box_bm(bm, REAR + 0.2, FRONT - 0.15, *span(s, 0.4, 0.52), DECK - 0.38, DECK - 0.05)
    for x in [FRONT - 0.5, -1.5, -3.5, -4.6, -5.6] + [a + d for a in AXLES for d in (-0.45,)] + [-10.3, -11.4, REAR + 0.4]:
        box_bm(bm, x, x + 0.1, -0.4, 0.4, DECK - 0.3, DECK - 0.08)
    new_object('trailer_chassis', bm, coll, ['chassis'])

    # Kingpin hanging under the rubbing plate, and the plate around it.
    box('rubbing_plate', coll, -0.9, FRONT - 0.15, -0.7, 0.7, DECK - 0.03, DECK, 'chassis')
    bm = bmesh.new()
    cylinder_bm(bm, (0, 0, DECK - 0.07), 0.045, 0.1, axis='Z', segments=12)
    cylinder_bm(bm, (0, 0, DECK - 0.115), 0.06, 0.02, axis='Z', segments=12)
    new_object('kingpin', bm, coll, ['steel'])

    # Landing legs: fixed housings, crank on the nearside, and the inner legs
    # and feet (modelled down; raised by their "travel" when coupled).
    bm = bmesh.new()
    for s in (1, -1):
        box_bm(bm, LEG_X - 0.08, LEG_X + 0.08, *span(s, LEG_Y - 0.08, LEG_Y + 0.08), 0.72, DECK - 0.05)
        box_bm(bm, LEG_X - 0.12, LEG_X + 0.12, *span(s, LEG_Y - 0.1, LEG_Y + 0.1), DECK - 0.3, DECK - 0.05)
    tube_bm(bm, (LEG_X, LEG_Y - 0.08, 0.85), (LEG_X, -LEG_Y + 0.08, 0.85), 0.03)
    tube_bm(bm, (LEG_X, LEG_Y - 0.08, 0.9), (LEG_X - 0.6, 0.5, DECK - 0.3), 0.025)
    tube_bm(bm, (LEG_X, -LEG_Y + 0.08, 0.9), (LEG_X - 0.6, -0.5, DECK - 0.3), 0.025)
    new_object('landing_gear', bm, coll, ['trailer_frame'])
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

    # Side under-run guards between the legs and the bogie.
    bm = bmesh.new()
    x0, x1 = LEG_X - 0.45, AXLES[-1] + 0.65
    for s in (1, -1):
        for z in (0.48, 0.86):
            box_bm(bm, x1, x0, *span(s, HW - 0.1, HW - 0.02), z, z + 0.09)
        for x in (x0 - 0.05, (x0 + x1) / 2, x1 + 0.05):
            box_bm(bm, x - 0.03, x + 0.03, *span(s, 0.5, HW - 0.1), DECK - 0.3, DECK - 0.24)
            box_bm(bm, x - 0.03, x + 0.03, *span(s, HW - 0.12, HW - 0.08), 0.48, DECK - 0.24)
    new_object('side_guards', bm, coll, ['trailer_frame'])

    # Rear under-run bar.
    bm = bmesh.new()
    box_bm(bm, REAR + 0.08, REAR + 0.2, -HW + 0.15, HW - 0.15, 0.42, 0.56)
    for y in (-0.7, 0.7):
        box_bm(bm, REAR + 0.1, REAR + 0.18, y - 0.04, y + 0.04, 0.56, DECK - 0.3)
    new_object('rear_bumper', bm, coll, ['trailer_frame'])

    # Amber side marker lamps along the bottom rail.
    bm = bmesh.new()
    x = REAR + 1.0
    while x < FRONT - 1.0:
        for s in (1, -1):
            box_bm(bm, x - 0.05, x + 0.05, *span(s, HW - 0.01, HW + 0.015), DECK + 0.02, DECK + 0.09)
        x += 2.6
    new_object('side_markers', bm, coll, ['light_marker'])

    # Rear lamps on a bar under the doors, the number plate between them.
    box('rear_light_bar', coll, REAR - 0.02, REAR + 0.1, -HW + 0.1, HW - 0.1, 0.95, DECK - 0.08, 'chassis')
    lx0, lx1 = REAR - 0.04, REAR - 0.02
    for s, tag in sides():
        box('tail_light_' + tag, coll, lx0, lx1, *span(s, 0.95, 1.15), 1.0, 1.16, 'light_tail')
        box('brake_light_' + tag, coll, lx0, lx1, *span(s, 0.78, 0.94), 1.0, 1.16, 'light_brake')
        box('reverse_light_' + tag, coll, lx0, lx1, *span(s, 0.62, 0.76), 1.0, 1.16, 'light_reverse')
        box('rear_indicator_' + tag, coll, lx0, lx1, *span(s, 1.16, 1.2), 1.0, 1.16, 'light_indicator')
    box('fog_light', coll, lx0, lx1, -0.5, -0.36, 1.0, 1.16, 'light_fog')
    box('number_plate', coll, lx0, lx1, -0.26, 0.26, 0.98, 1.1, 'number_plate')


def wheel_bm(bm, y, outward):
    r = WHEEL_D / 2
    cylinder_bm(bm, (0, y, 0), r, WHEEL_W, axis='Y', segments=28, mat=0)
    face_y = y + outward * (WHEEL_W / 2 + 0.004)
    cylinder_bm(bm, (0, face_y, 0), r * 0.6, 0.01, axis='Y', segments=20, mat=1)
    cylinder_bm(bm, (0, face_y + outward * 0.03, 0), r * 0.2, 0.06, axis='Y', segments=12, mat=1)
    for i in range(10):
        t = 2 * math.pi * i / 10
        cylinder_bm(bm, (math.cos(t) * r * 0.32, face_y + outward * 0.012, math.sin(t) * r * 0.32),
                    0.018, 0.025, axis='Y', segments=6, mat=1)


def build_bogie(coll):
    r = WHEEL_D / 2
    tw = TRACK / 2
    for i, ax in enumerate(AXLES, start=1):
        for s, tag in sides():
            bm = bmesh.new()
            wheel_bm(bm, 0, s)
            ob = new_object(f'wheel_{i}_{tag}', bm, coll, ['tyre', 'rim'])
            ob.location = (ax, s * tw, r)
            smooth_by_angle(ob, 30)
    # Axles, hangers and air bags.
    bm = bmesh.new()
    for ax in AXLES:
        cylinder_bm(bm, (ax, 0, r), 0.07, TRACK - WHEEL_W, axis='Y', segments=12)
        for s in (1, -1):
            box_bm(bm, ax + 0.3, ax + 0.42, *span(s, 0.4, 0.52), r - 0.05, DECK - 0.36)
            box_bm(bm, ax - 0.35, ax + 0.4, *span(s, 0.42, 0.5), r - 0.08, r + 0.02)
    new_object('axles', bm, coll, ['chassis'])
    bm = bmesh.new()
    for ax in AXLES:
        for s in (1, -1):
            cylinder_bm(bm, (ax - 0.3, s * 0.46, DECK - 0.48), 0.13, 0.2, axis='Z', segments=12)
    new_object('air_bags', bm, coll, ['tyre'])

    # One long mudguard each side over the bogie, with spray flaps.
    x0, x1 = AXLES[0] - 0.65, AXLES[-1] + 0.65
    for s, tag in sides():
        bm = bmesh.new()
        box_bm(bm, x0, x1, *span(s, tw - WHEEL_W / 2 - 0.06, HW - 0.02), r * 2 + 0.08, r * 2 + 0.13)
        box_bm(bm, x0 - 0.04, x0, *span(s, tw - WHEEL_W / 2 - 0.06, HW - 0.02), 0.2, r * 2 + 0.13, mat=1)
        for x in (x1, ):
            box_bm(bm, x, x + 0.04, *span(s, tw - WHEEL_W / 2 - 0.06, HW - 0.02), r * 2 - 0.15, r * 2 + 0.13, mat=1)
        new_object('mudguard_' + tag, bm, coll, ['chassis', 'tyre'])


# ---- Previews ------------------------------------------------------------------------------


def couple_tractor():
    """Append the tractor from art/tractor.blend, sitting on the kingpin.
    Returns its objects, or [] if it hasn't been built."""
    path = os.path.join(ART, 'tractor.blend')
    if not os.path.exists(path):
        print('No art/tractor.blend: previews show the trailer alone')
        return []
    with bpy.data.libraries.load(path, link=False) as (src, dst):
        dst.objects = list(src.objects)
    coll = collection('Tractor')
    rig = bpy.data.objects.new('tractor', None)
    coll.objects.link(rig)
    rig.location = (-FIFTH_WHEEL_AHEAD, 0, 0)
    obs = []
    for ob in dst.objects:
        if ob is None:
            continue
        coll.objects.link(ob)
        if ob.parent is None:
            ob.parent = rig
        obs.append(ob)
    return obs


def render_previews(out_dir):
    shoot = preview_stage(out_dir, line_centre_x=-4, line_length=40)
    feet = [bpy.data.objects['landing_foot_L'], bpy.data.objects['landing_foot_R']]

    # Parked: legs down, waiting to be picked up.
    shoot('trailer-front-three-quarter', (9, -9, 3.8), (-3.5, 0, 1.8), lens=32)
    shoot('trailer-rear-three-quarter', (-21, 8.5, 3.6), (-8, 0, 1.6), lens=35)

    # Coupled: legs wound up.
    for f in feet:
        f.location.z += f['travel']
    tractor = couple_tractor()
    if tractor:
        mid = (REAR + (-FIFTH_WHEEL_AHEAD + 5.25)) / 2
        shoot('rig-side', (mid, -40, 2.1), (mid, 0, 2.1), ortho=18.6, size=(1600, 560))
        shoot('rig-front-three-quarter', (14, -10, 4.5), (-2, 0, 1.8), lens=30)
        # Offside mirror, as the game's mirror camera sees it: 7° out, 5° down,
        # 26° across, then flipped left-to-right like a mirror.
        head = Vector((-FIFTH_WHEEL_AHEAD + 5.25 - 0.45, -(1.25 + 0.32), 2.35))
        out, down = math.radians(7), math.radians(5)
        look = Vector((-math.cos(out), -math.sin(out), -math.sin(down)))
        path = shoot('mirror-offside', tuple(head), tuple(head + look * 10), size=(450, 800), hfov=26,
                     hide=('mirror_R',))
        try:
            from PIL import Image
            Image.open(path).transpose(Image.FLIP_LEFT_RIGHT).save(path)
        except ImportError:
            img = bpy.data.images.load(path)
            w, h = img.size
            px = list(img.pixels)
            flipped = []
            for row in range(h):
                line = px[row * w * 4:(row + 1) * w * 4]
                for col in range(w - 1, -1, -1):
                    flipped += line[col * 4:col * 4 + 4]
            img.pixels = flipped
            img.save()


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    render_dir = argv[argv.index('--render') + 1] if '--render' in argv else None

    reset_scene()
    make_materials()
    coll = collection('Trailer')
    build_body(coll)
    build_chassis(coll)
    build_bogie(coll)
    finish()
    export('trailer')
    if render_dir:
        render_previews(render_dir)


if __name__ == '__main__':
    main()
