"""
Builds the yard's props in Blender, saves art/yard.blend and exports
src/assets/models/yard.glb: the loading dock round each bay's door, the dock
buffers, lamp posts, palisade fencing, a gatehouse and barrier, pallets, roll
cages, skips, bins, a parked car, trees and signs.

Run it inside Blender (Scripting tab → Open → Run Script) or headless:

    blender --background --python art/build_yard.py
    blender --background --python art/build_yard.py -- --render out/   # also render previews

Every prop is built at the origin, all in the one file, and its objects are
named "<prop>__<part>": the game groups them by the part before the "__" and
places each prop itself (src/render3d/yard-models.ts). Frames as for the
trucks: +X forwards (for the dock, out of the building into the yard), +Y
left, Z up; the origin is on the ground.

The dock is built for a 3.8 m bay and stretched sideways to fit each bay.
The game draws the door itself (a sectional-door texture) and the bay
number board, and lights the dock lamp and the red/green signal from their
material names.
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
from mathutils import Matrix, Vector  # noqa: E402
from ym_blender import (  # noqa: E402
    add_bevel, box_bm, collection, cylinder_bm, export, finish, material, new_object,
    preview_stage, prism_bm, reset_scene, smooth_by_angle, srgb, tube_bm,
)

# ---- Sizes shared with the game -------------------------------------------------

BAY = 3.8  # the dock is built for this bay width (src/levels/parse.ts default)
DOOR_W = 3.0  # door opening, centred; the game's door quad fills it
DOOR_Z0, DOOR_Z1 = 1.3, 4.3
DOCK_FLOOR = 1.22  # leveller top
SHELTER_OUT = 0.6  # how far the shelter stands out from the wall
HEADER_Z0, HEADER_Z1 = 4.0, 4.45  # the game puts the bay number board on the header's face
# src/game/yard.ts BUFFER: depth 0.28 (along the bay), width 0.4, 0.95 either side of centre.
BUFFER_DEPTH, BUFFER_WIDTH = 0.28, 0.4
BUFFER_Z0, BUFFER_Z1 = 0.93, 1.37
PALISADE_PANEL = 2.75
PALISADE_H = 2.4
LAMP_POST_H = 8.0
LAMP_REACH = 1.2


def make_materials():
    m = material
    m('rubber', srgb('#16171a'), rough=0.95)
    m('shelter_stripe', srgb('#f2c200'), rough=0.6)
    m('steel_dark', srgb('#3b3f45'), rough=0.5, metal=0.6)
    m('steel', srgb('#9aa0a7'), rough=0.4, metal=0.8)
    m('galvanised', srgb('#b9bdc0'), rough=0.45, metal=0.7)
    m('hazard_yellow', srgb('#f2c200'), rough=0.6)
    m('hazard_black', srgb('#151515'), rough=0.6)
    m('concrete', srgb('#9c9a94'), rough=0.95)
    m('concrete_dark', srgb('#6f6d68'), rough=0.95)
    m('signal_housing', srgb('#1b1c1f'), rough=0.6)
    m('signal_red', srgb('#e0241a'), rough=0.3, emit=0.3)
    m('signal_green', srgb('#19c25a'), rough=0.3, emit=0.3)
    m('lamp_led', srgb('#fff4dc'), rough=0.2, emit=0.6)
    m('lamp_body', srgb('#2a2d31'), rough=0.5, metal=0.4)
    m('palisade', srgb('#2e5a3c'), rough=0.6, metal=0.3)
    m('cabin_wall', srgb('#e6e7e4'), rough=0.7)
    m('cabin_trim', srgb('#3a5a7a'), rough=0.6)
    m('glass', srgb('#1e2a33'), rough=0.05)
    m('red_paint', srgb('#d22a22'), rough=0.5)
    m('white_paint', srgb('#f2f2ee'), rough=0.5)
    m('timber', srgb('#b58a57'), rough=0.9)
    m('timber_dark', srgb('#8a6640'), rough=0.9)
    m('shrink_wrap', srgb('#dfe3e6'), rough=0.25)
    m('cardboard', srgb('#b98f5f'), rough=0.9)
    m('skip_yellow', srgb('#e8b400'), rough=0.6)
    m('bin_green', srgb('#2f6b3a'), rough=0.7)
    m('bin_grey', srgb('#5d6166'), rough=0.7)
    m('tyre', srgb('#151515'), rough=0.9)
    m('car_paint', srgb('#c9ccd0'), rough=0.3, metal=0.4)
    m('car_trim', srgb('#1d1f22'), rough=0.6)
    m('light_head', srgb('#fff6dc'), rough=0.2, emit=0.4)
    m('light_tail', srgb('#c0100c'), rough=0.3, emit=0.3)
    m('bark', srgb('#5a4330'), rough=0.95)
    m('leaves', srgb('#3f6b2e'), rough=0.9)
    m('leaves_dark', srgb('#2c5226'), rough=0.9)
    m('needles', srgb('#24452a'), rough=0.9)
    m('sign_white', srgb('#f4f4f0'), rough=0.6)
    m('sign_red', srgb('#c8231c'), rough=0.6)
    m('sign_blue', srgb('#1d4f91'), rough=0.6)
    m('sign_black', srgb('#141414'), rough=0.6)
    m('exit_sign', srgb('#1fa652'), rough=0.4, emit=0.6)
    m('door_grey', srgb('#6c7177'), rough=0.6)
    m('wall_light', srgb('#fff1cf'), rough=0.3, emit=0.5)


def obj(name, coll, mats, build):
    """New object from a bmesh filled by build(bm)."""
    bm = bmesh.new()
    build(bm)
    return new_object(name, bm, coll, mats)


def boxes(name, coll, mat, *specs, bevel=0.0):
    def b(bm):
        for s in specs:
            box_bm(bm, *s)
    ob = obj(name, coll, [mat], b)
    if bevel:
        add_bevel(ob, bevel)
    return ob


# ---- The dock round one bay's door ------------------------------------------------


def build_dock(coll):
    hw = DOOR_W / 2
    side0, side1 = hw + 0.05, BAY / 2 - 0.05  # shelter side curtains
    # Shelter: two side pads and a header, standing out from the wall.
    boxes('dock__shelter', coll, 'rubber',
          (0, SHELTER_OUT, side0, side1, DOCK_FLOOR - 0.15, HEADER_Z1),
          (0, SHELTER_OUT, -side1, -side0, DOCK_FLOOR - 0.15, HEADER_Z1),
          (0, SHELTER_OUT, -side1, side1, HEADER_Z0, HEADER_Z1), bevel=0.03)
    # Top curtain hanging inside the header, slit into strips.
    def curtain(bm):
        n = 10
        w = (2 * side0) / n
        for i in range(n):
            y0 = -side0 + i * w + 0.01
            box_bm(bm, SHELTER_OUT - 0.04, SHELTER_OUT - 0.01, y0, y0 + w - 0.02, HEADER_Z0 - 0.42, HEADER_Z0)
    obj('dock__curtain', coll, ['rubber'], curtain)
    # Yellow guide stripes on the side pads' faces.
    boxes('dock__stripes', coll, 'shelter_stripe',
          (SHELTER_OUT, SHELTER_OUT + 0.008, side0 + 0.02, side0 + 0.1, DOCK_FLOOR, HEADER_Z0 - 0.05),
          (SHELTER_OUT, SHELTER_OUT + 0.008, -side0 - 0.1, -side0 - 0.02, DOCK_FLOOR, HEADER_Z0 - 0.05))
    # Steel frame round the door opening.
    t = 0.08
    boxes('dock__frame', coll, 'steel_dark',
          (0, 0.05, hw, hw + t, DOOR_Z0, DOOR_Z1 + t),
          (0, 0.05, -hw - t, -hw, DOOR_Z0, DOOR_Z1 + t),
          (0, 0.05, -hw - t, hw + t, DOOR_Z1, DOOR_Z1 + t))
    # Concrete dock face below the door, with a darker scuffed band where trailers meet it.
    boxes('dock__face', coll, 'concrete', (0, 0.06, -BAY / 2, BAY / 2, 0, DOCK_FLOOR - 0.15))
    boxes('dock__scuff', coll, 'concrete_dark', (0.06, 0.065, -BAY / 2 + 0.2, BAY / 2 - 0.2, 0.75, DOCK_FLOOR - 0.15))
    # Leveller: a steel plate at floor height with a hinged lip, hazard-striped edge.
    boxes('dock__leveller', coll, 'steel', (-0.4, 0.22, -1.05, 1.05, DOCK_FLOOR - 0.07, DOCK_FLOOR))
    n = 12
    w = 2.1 / n
    yellow = [(0.22, 0.25, -1.05 + i * w, -1.05 + (i + 1) * w, DOCK_FLOOR - 0.12, DOCK_FLOOR) for i in range(0, n, 2)]
    black = [(0.22, 0.25, -1.05 + i * w, -1.05 + (i + 1) * w, DOCK_FLOOR - 0.12, DOCK_FLOOR) for i in range(1, n, 2)]
    boxes('dock__lip_y', coll, 'hazard_yellow', *yellow)
    boxes('dock__lip_b', coll, 'hazard_black', *black)
    # Red / green signal on the right-hand shelter pad (the driver's side).
    sy = -(side0 + side1) / 2
    boxes('dock__signal', coll, 'signal_housing', (SHELTER_OUT, SHELTER_OUT + 0.1, sy - 0.11, sy + 0.11, 1.95, 2.65), bevel=0.015)
    for name, mat, z in (('dock__signal_red', 'signal_red', 2.45), ('dock__signal_green', 'signal_green', 2.15)):
        def lens(bm, z=z):
            cylinder_bm(bm, (SHELTER_OUT + 0.11, sy, z), 0.075, 0.02, axis='X', segments=16)
        obj(name, coll, [mat], lens)
    # Dock lamp on a swing arm from the left pad, aimed into the trailer.
    ly = (side0 + side1) / 2
    def arm(bm):
        tube_bm(bm, (SHELTER_OUT, ly, 3.55), (SHELTER_OUT + 0.75, ly - 0.35, 3.5), 0.025)
        cylinder_bm(bm, (SHELTER_OUT + 0.02, ly, 3.55), 0.05, 0.12, axis='Z', segments=10)
    obj('dock__lamp_arm', coll, ['lamp_body'], arm)
    boxes('dock__lamp_head', coll, 'lamp_body', (SHELTER_OUT + 0.68, SHELTER_OUT + 0.98, ly - 0.52, ly - 0.2, 3.4, 3.55), bevel=0.02)
    boxes('dock__lamp_led', coll, 'lamp_led', (SHELTER_OUT + 0.7, SHELTER_OUT + 0.96, ly - 0.5, ly - 0.22, 3.39, 3.4))


def build_buffer(coll):
    """A laminated rubber dock buffer on a steel plate; origin at its centre on the ground."""
    d, w = BUFFER_DEPTH, BUFFER_WIDTH
    boxes('buffer__plate', coll, 'steel_dark', (-d / 2, -d / 2 + 0.03, -w / 2 - 0.06, w / 2 + 0.06, BUFFER_Z0 - 0.08, BUFFER_Z1 + 0.08))
    layers = 6
    h = (BUFFER_Z1 - BUFFER_Z0) / layers
    boxes('buffer__rubber', coll, 'rubber',
          *[(-d / 2 + 0.03, d / 2, -w / 2, w / 2, BUFFER_Z0 + i * h + 0.006, BUFFER_Z0 + (i + 1) * h - 0.006) for i in range(layers)])
    def bolts(bm):
        for y in (-w / 2 - 0.035, w / 2 + 0.035):
            for z in (BUFFER_Z0 - 0.04, BUFFER_Z1 + 0.04):
                cylinder_bm(bm, (-d / 2 + 0.04, y, z), 0.014, 0.025, axis='X', segments=8)
    obj('buffer__bolts', coll, ['steel'], bolts)


# ---- Around the yard ------------------------------------------------------------


def build_lamp_post(coll):
    """Column at the origin, the head reaching LAMP_REACH along +X."""
    def column(bm):
        cylinder_bm(bm, (0, 0, LAMP_POST_H / 2), 0.075, LAMP_POST_H, axis='Z', segments=12)
        cylinder_bm(bm, (0, 0, 0.6), 0.11, 1.2, axis='Z', segments=12)
        tube_bm(bm, (0, 0, LAMP_POST_H - 0.1), (LAMP_REACH, 0, LAMP_POST_H + 0.1), 0.04)
    obj('lamp_post__column', coll, ['galvanised'], column)
    boxes('lamp_post__base', coll, 'concrete', (-0.25, 0.25, -0.25, 0.25, 0, 0.12))
    boxes('lamp_post__head', coll, 'lamp_body', (LAMP_REACH - 0.15, LAMP_REACH + 0.5, -0.17, 0.17, LAMP_POST_H + 0.02, LAMP_POST_H + 0.14), bevel=0.02)
    boxes('lamp_post__led', coll, 'lamp_led', (LAMP_REACH - 0.12, LAMP_REACH + 0.47, -0.14, 0.14, LAMP_POST_H + 0.01, LAMP_POST_H + 0.02))


def build_palisade(coll):
    """One panel of steel palisade fencing from x 0 to PALISADE_PANEL (posts are a separate prop)."""
    pales = 15
    step = PALISADE_PANEL / pales
    def pale_bm(bm):
        for i in range(pales):
            x = (i + 0.5) * step
            box_bm(bm, x - 0.035, x + 0.035, -0.012, 0.012, 0.05, PALISADE_H - 0.12)
            # Triple-pointed top, as a flat spike.
            prism_bm(bm, [(x - 0.035, PALISADE_H - 0.12), (x + 0.035, PALISADE_H - 0.12), (x, PALISADE_H)], -0.012, 0.012)
        for z in (0.35, PALISADE_H - 0.45):
            box_bm(bm, 0, PALISADE_PANEL, 0.012, 0.05, z - 0.025, z + 0.025)
    obj('palisade__panel', coll, ['palisade'], pale_bm)
    def post(bm):
        box_bm(bm, -0.05, 0.05, -0.04, 0.06, 0, PALISADE_H + 0.05)
    obj('palisade_post__post', coll, ['palisade'], post)


def build_gatehouse(coll):
    """Security cabin, door on its +X face, window band all round; origin at its centre."""
    L, W, H = 3.6, 2.6, 2.7
    boxes('gatehouse__walls', coll, 'cabin_wall', (-L / 2, L / 2, -W / 2, W / 2, 0.15, H))
    boxes('gatehouse__plinth', coll, 'concrete', (-L / 2 - 0.15, L / 2 + 0.15, -W / 2 - 0.15, W / 2 + 0.15, 0, 0.15))
    boxes('gatehouse__roof', coll, 'cabin_trim', (-L / 2 - 0.3, L / 2 + 0.3, -W / 2 - 0.3, W / 2 + 0.3, H, H + 0.22))
    g = 0.01
    boxes('gatehouse__windows', coll, 'glass',
          (-L / 2 + 0.3, L / 2 - 0.3, W / 2, W / 2 + g, 1.1, 2.2),
          (-L / 2 + 0.3, L / 2 - 0.3, -W / 2 - g, -W / 2, 1.1, 2.2),
          (-L / 2 - g, -L / 2, -W / 2 + 0.3, W / 2 - 0.3, 1.1, 2.2),
          (L / 2, L / 2 + g, -W / 2 + 0.3, 0.1, 1.1, 2.2))
    boxes('gatehouse__door', coll, 'cabin_trim', (L / 2, L / 2 + 0.02, 0.3, 1.2, 0.15, 2.25))
    boxes('gatehouse__ac', coll, 'white_paint', (-L / 2 - 0.35, -L / 2, -0.4, 0.4, 1.6, 2.2), bevel=0.02)
    boxes('gatehouse__light', coll, 'wall_light', (L / 2, L / 2 + 0.08, 1.3, 1.5, 2.35, 2.5))


def build_barrier(coll):
    """Rising-arm barrier: cabinet at the origin, the 6 m arm along +X, down."""
    boxes('barrier__cabinet', coll, 'hazard_yellow', (-0.2, 0.2, -0.2, 0.2, 0, 1.1), bevel=0.02)
    boxes('barrier__stripe', coll, 'hazard_black', (-0.205, 0.205, -0.205, 0.205, 0.85, 0.95))
    seg = 0.5
    n = 12
    boxes('barrier__arm_r', coll, 'red_paint', *[(0.2 + i * seg, 0.2 + (i + 1) * seg, -0.04, 0.04, 0.95, 1.05) for i in range(0, n, 2)])
    boxes('barrier__arm_w', coll, 'white_paint', *[(0.2 + i * seg, 0.2 + (i + 1) * seg, -0.04, 0.04, 0.95, 1.05) for i in range(1, n, 2)])
    boxes('barrier__rest', coll, 'galvanised', (6.15, 6.25, -0.05, 0.05, 0, 1.0), (6.1, 6.3, -0.08, 0.08, 0.95, 0.98))


def pallet_bm(bm, z):
    """One 1.2 × 1.0 m pallet, 0.144 m tall, standing at height z."""
    for y in (-0.45, 0, 0.45):
        box_bm(bm, -0.6, 0.6, y - 0.05, y + 0.05, z + 0.022, z + 0.122)  # stringers / blocks
    for i in range(7):
        x = -0.55 + i * (1.1 / 6)
        box_bm(bm, x - 0.05, x + 0.05, -0.5, 0.5, z + 0.122, z + 0.144)  # top boards
    for x in (-0.55, 0, 0.55):
        box_bm(bm, x - 0.05, x + 0.05, -0.5, 0.5, z, z + 0.022)  # bottom boards


def build_pallets(coll):
    obj('pallets__stack', coll, ['timber'], lambda bm: [pallet_bm(bm, i * 0.144) for i in range(6)])
    obj('pallet_load__pallet', coll, ['timber_dark'], lambda bm: pallet_bm(bm, 0))
    boxes('pallet_load__wrap', coll, 'shrink_wrap', (-0.6, 0.6, -0.5, 0.5, 0.144, 1.35), bevel=0.04)
    boxes('pallet_load__boxes', coll, 'cardboard', (-0.62, 0.62, -0.3, 0.3, 1.0, 1.3))


def build_roll_cage(coll):
    L, W, H = 0.8, 0.7, 1.75
    def frame(bm):
        for x in (-L / 2, L / 2):
            for y in (-W / 2, W / 2):
                tube_bm(bm, (x, y, 0.18), (x, y, H), 0.015, segments=6)
        for z in (0.2, 0.7, 1.2, H):
            tube_bm(bm, (-L / 2, -W / 2, z), (-L / 2, W / 2, z), 0.01, segments=6)
            tube_bm(bm, (L / 2, -W / 2, z), (L / 2, W / 2, z), 0.01, segments=6)
            tube_bm(bm, (-L / 2, W / 2, z), (L / 2, W / 2, z), 0.01, segments=6)
        for i in range(1, 6):
            y = -W / 2 + i * W / 6
            tube_bm(bm, (-L / 2, y, 0.2), (-L / 2, y, H), 0.006, segments=4)
            tube_bm(bm, (L / 2, y, 0.2), (L / 2, y, H), 0.006, segments=4)
        box_bm(bm, -L / 2, L / 2, -W / 2, W / 2, 0.16, 0.2)
    obj('roll_cage__frame', coll, ['galvanised'], frame)
    def wheels(bm):
        for x in (-L / 2 + 0.06, L / 2 - 0.06):
            for y in (-W / 2 + 0.06, W / 2 - 0.06):
                cylinder_bm(bm, (x, y, 0.07), 0.07, 0.04, axis='Y', segments=10)
    obj('roll_cage__wheels', coll, ['tyre'], wheels)
    boxes('roll_cage__load', coll, 'cardboard', (-L / 2 + 0.05, L / 2 - 0.05, -W / 2 + 0.05, W / 2 - 0.05, 0.2, 1.1))


def build_skip(coll):
    """An 8-yard skip, long axis along X."""
    # Wide at the top, narrow at the base.
    def trapezoid(bm):
        prism_bm(bm, [(-1.3, 0.1), (1.3, 0.1), (1.85, 1.3), (-1.85, 1.3)], -0.85, 0.85)
    obj('skip__body', coll, ['skip_yellow'], trapezoid)
    boxes('skip__rubble', coll, 'concrete_dark', (-1.7, 1.7, -0.8, 0.8, 1.2, 1.31))
    def lugs(bm):
        for x in (-1.0, 1.0):
            for y in (-0.88, 0.88):
                cylinder_bm(bm, (x, y, 1.0), 0.06, 0.08, axis='Y', segments=8)
        box_bm(bm, -1.2, 1.2, -0.8, 0.8, 0, 0.1)
    obj('skip__lugs', coll, ['steel_dark'], lugs)


def build_bin(coll):
    """A 1100-litre wheelie bin."""
    boxes('bin__body', coll, 'bin_green', (-0.62, 0.62, -0.5, 0.5, 0.2, 1.3), bevel=0.04)
    boxes('bin__lid', coll, 'bin_grey', (-0.66, 0.66, -0.54, 0.54, 1.3, 1.38), bevel=0.02)
    def wheels(bm):
        for x in (-0.5, 0.5):
            for y in (-0.4, 0.4):
                cylinder_bm(bm, (x, y, 0.1), 0.1, 0.06, axis='Y', segments=10)
    obj('bin__wheels', coll, ['tyre'], wheels)


def build_car(coll):
    """A small hatchback, facing +X; the game picks the paint colour."""
    L, W = 4.1, 1.78
    # Lower body to the waist, a glass greenhouse on it, and a roof panel.
    body = [(-L / 2, 0.32), (L / 2, 0.32), (L / 2, 0.75), (L / 2 - 0.35, 0.92), (0.75, 1.0), (-L / 2 + 0.05, 1.02), (-L / 2, 0.85)]
    ob = obj('car__body', coll, ['car_paint'], lambda bm: prism_bm(bm, body, -W / 2, W / 2))
    add_bevel(ob, 0.05)
    greenhouse = [(0.75, 1.0), (0.12, 1.4), (-1.45, 1.4), (-1.95, 1.02)]
    obj('car__glass', coll, ['glass'], lambda bm: prism_bm(bm, greenhouse, -W / 2 + 0.07, W / 2 - 0.07))
    roof = [(0.12, 1.4), (-1.45, 1.4), (-1.42, 1.46), (0.1, 1.46)]
    obj('car__roof', coll, ['car_paint'], lambda bm: prism_bm(bm, roof, -W / 2 + 0.08, W / 2 - 0.08))
    boxes('car__trim', coll, 'car_trim', (-L / 2 - 0.02, L / 2 + 0.02, -W / 2 - 0.01, W / 2 + 0.01, 0.3, 0.45))
    def wheels(bm):
        for x in (-1.3, 1.3):
            for y in (-W / 2 + 0.12, W / 2 - 0.12):
                cylinder_bm(bm, (x, y, 0.32), 0.32, 0.22, axis='Y', segments=16)
    obj('car__wheels', coll, ['tyre'], wheels)
    boxes('car__head', coll, 'light_head', (L / 2, L / 2 + 0.01, -W / 2 + 0.12, -W / 2 + 0.45, 0.68, 0.8), (L / 2, L / 2 + 0.01, W / 2 - 0.45, W / 2 - 0.12, 0.68, 0.8))
    boxes('car__tail', coll, 'light_tail', (-L / 2 - 0.01, -L / 2, -W / 2 + 0.1, -W / 2 + 0.35, 0.85, 1.0), (-L / 2 - 0.01, -L / 2, W / 2 - 0.35, W / 2 - 0.1, 0.85, 1.0))


def icosphere_bm(bm, centre, radius, subdiv=1, squash=1.0):
    m = Matrix.Translation(Vector(centre)) @ Matrix.Diagonal((radius, radius, radius * squash, 1.0))
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0, matrix=m)


def cone_bm(bm, base_z, top_z, radius, segments=10):
    m = Matrix.Translation(Vector((0, 0, (base_z + top_z) / 2)))
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segments, radius1=radius, radius2=0.0, depth=top_z - base_z, matrix=m)


def build_trees(coll):
    # Broadleaf: a trunk and a lumpy crown of a few squashed balls.
    def trunk(bm):
        cylinder_bm(bm, (0, 0, 1.6), 0.18, 3.2, axis='Z', segments=8)
        tube_bm(bm, (0, 0, 2.6), (0.9, 0.4, 3.9), 0.08, segments=6)
        tube_bm(bm, (0, 0, 2.8), (-0.7, -0.6, 4.1), 0.07, segments=6)
    obj('tree_broadleaf__trunk', coll, ['bark'], trunk)
    def crown(bm):
        for c, r in (((0, 0, 4.8), 2.2), ((1.2, 0.5, 4.3), 1.6), ((-1.0, -0.7, 4.4), 1.6), ((0.2, -1.1, 5.3), 1.4), ((-0.3, 1.0, 5.4), 1.3)):
            icosphere_bm(bm, c, r, subdiv=1, squash=0.85)
    ob = obj('tree_broadleaf__crown', coll, ['leaves'], crown)
    del ob
    # Conifer: trunk and three stacked cones.
    obj('tree_conifer__trunk', coll, ['bark'], lambda bm: cylinder_bm(bm, (0, 0, 1.2), 0.15, 2.4, axis='Z', segments=8))
    def tiers(bm):
        cone_bm(bm, 1.2, 5.2, 2.0)
        cone_bm(bm, 3.0, 6.6, 1.6)
        cone_bm(bm, 4.6, 8.0, 1.1)
    obj('tree_conifer__needles', coll, ['needles'], tiers)


def text_mesh(name, coll, body, size, mat, at, align='CENTER'):
    """Blender text converted to a mesh, standing in the YZ plane facing +X."""
    cu = bpy.data.curves.new(name, 'FONT')
    cu.body = body
    cu.size = size
    cu.resolution_u = 2  # coarse curves: signs are seen from metres away
    cu.align_x = align
    cu.align_y = 'CENTER'
    tmp = bpy.data.objects.new(name + '_tmp', cu)
    coll.objects.link(tmp)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(tmp.evaluated_get(dg))
    bpy.data.objects.remove(tmp, do_unlink=True)
    bpy.data.curves.remove(cu)
    # Text is laid out in XY facing +Z: stand it up to face +X.
    me.transform(Matrix.Rotation(math.radians(90), 4, 'Y') @ Matrix.Rotation(math.radians(90), 4, 'Z'))
    me.transform(Matrix.Translation(Vector(at)))
    me.materials.append(bpy.data.materials[mat])
    ob = bpy.data.objects.new(name, me)
    coll.objects.link(ob)
    return ob


def build_signs(coll):
    # 5 mph roundel on a post, facing +X.
    obj('sign_5mph__post', coll, ['galvanised'], lambda bm: cylinder_bm(bm, (0, 0, 1.25), 0.03, 2.5, axis='Z', segments=8))
    obj('sign_5mph__ring', coll, ['sign_red'], lambda bm: cylinder_bm(bm, (0.04, 0, 2.25), 0.3, 0.02, axis='X', segments=24))
    obj('sign_5mph__disc', coll, ['sign_white'], lambda bm: cylinder_bm(bm, (0.052, 0, 2.25), 0.23, 0.01, axis='X', segments=24))
    text_mesh('sign_5mph__five', coll, '5', 0.3, 'sign_black', (0.058, 0, 2.29))
    text_mesh('sign_5mph__mph', coll, 'mph', 0.09, 'sign_black', (0.058, 0, 2.12))
    # "GOODS IN" board on two posts, facing +X.
    obj('sign_goods__posts', coll, ['galvanised'],
        lambda bm: [cylinder_bm(bm, (0, y, 1.2), 0.035, 2.4, axis='Z', segments=8) for y in (-0.8, 0.8)])
    boxes('sign_goods__board', coll, 'sign_blue', (0.04, 0.07, -1.0, 1.0, 1.55, 2.35))
    text_mesh('sign_goods__text', coll, 'GOODS IN', 0.26, 'sign_white', (0.075, 0, 2.08))
    text_mesh('sign_goods__text2', coll, 'ALL DRIVERS REPORT\nTO GATEHOUSE', 0.1, 'sign_white', (0.075, 0, 1.76))


def build_personnel_door(coll):
    """A steel door in a building's wall with a canopy, light and exit sign; faces +X."""
    boxes('door__frame', coll, 'steel_dark', (0, 0.06, -0.6, 0.6, 0, 2.3))
    boxes('door__leaf', coll, 'door_grey', (0.06, 0.08, -0.5, 0.5, 0.02, 2.2))
    boxes('door__handle', coll, 'steel', (0.08, 0.12, 0.3, 0.42, 1.0, 1.04))
    boxes('door__canopy', coll, 'steel_dark', (0, 0.45, -0.8, 0.8, 2.5, 2.58))
    boxes('door__light', coll, 'wall_light', (0.06, 0.14, -0.12, 0.12, 2.32, 2.45))
    boxes('door__exit', coll, 'exit_sign', (0.06, 0.08, -0.3, 0.3, 2.62, 2.8))
    boxes('door__step', coll, 'concrete', (0, 0.6, -0.8, 0.8, 0, 0.12))


def render_previews(out_dir):
    shoot = preview_stage(out_dir, line_centre_x=6, line_length=12)
    # Lay the props out in a row for the preview (the export has already been written).
    spots = {
        'dock': (0, 0, 0), 'buffer': (0.14, 0.95, 0), 'palisade': (-3, 6, 0), 'palisade_post': (-3, 6, 0),
        'lamp_post': (-1.5, -5, 0), 'gatehouse': (-6, -9, 0), 'barrier': (-4, -12, 0), 'pallets': (6, 5, 0),
        'pallet_load': (7.6, 5, 0), 'roll_cage': (9, 5, 0), 'skip': (10, -5, 0), 'bin': (8, -3, 0), 'car': (12, 1, 0),
        'tree_broadleaf': (-10, 3, 0), 'tree_conifer': (-12, -2, 0), 'sign_5mph': (5, -7, 0), 'sign_goods': (3, -9, 0),
        'door': (0, 4.5, 0),
    }
    for ob in bpy.data.objects:
        prop = ob.name.split('__')[0]
        if prop in spots:
            ob.location = Vector(ob.location) + Vector(spots[prop])
    # A short wall behind the dock and the door.
    wall = material('preview_wall', srgb('#c9ccd0'), rough=0.8)
    del wall
    bm = bmesh.new()
    box_bm(bm, -3, 0, -3, 7, 0, 6)
    new_object('preview_wall', bm, bpy.data.collections['Preview stage'], ['preview_wall'])
    shoot('yard-dock', (9, -6, 4.5), (0, 0.5, 2.4), lens=35)
    shoot('yard-props', (22, -20, 12), (2, -2, 1.5), lens=30)


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    render_dir = argv[argv.index('--render') + 1] if '--render' in argv else None

    reset_scene()
    make_materials()
    coll = collection('Yard')
    build_dock(coll)
    build_buffer(coll)
    build_lamp_post(coll)
    build_palisade(coll)
    build_gatehouse(coll)
    build_barrier(coll)
    build_pallets(coll)
    build_roll_cage(coll)
    build_skip(coll)
    build_bin(coll)
    build_car(coll)
    build_trees(coll)
    build_signs(coll)
    build_personnel_door(coll)
    for ob in coll.objects:
        if ob.name.startswith(('tree_', 'car__body', 'bin__body')):
            smooth_by_angle(ob, 40)
    finish()
    export('yard')
    if render_dir:
        render_previews(render_dir)


if __name__ == "__main__":
    main()
