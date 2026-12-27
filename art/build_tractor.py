"""
Builds the Yard Master tractor unit in Blender, saves art/tractor.blend and
exports public/models/tractor.glb.

Run it from the project folder, either inside Blender (Scripting tab → open
this file → Run Script) or headless:

    blender --background --python art/build_tractor.py
    blender --background --python art/build_tractor.py -- --render out/   # also render previews

Every size comes from src/config/vehicle.ts (TRACTOR) and the eye/mirror
positions in src/render3d/first-person.ts, so the model sits exactly where
the game's physics thinks the truck is.

Conventions: metres; origin = centre of the rear axle at ground level; the
truck faces +X; Z up; +Y is the nearside (left), -Y the offside (driver's
side, right-hand drive). The glTF export turns this into the game's frame
(+X forwards, +Y up, +Z right).
"""

import math
import os
import sys

import bpy  # before bmesh: outside Blender, bmesh only loads once bpy has
import bmesh
from mathutils import Matrix, Vector

# ---- Sizes (src/config/vehicle.ts TRACTOR) ------------------------------------

WHEELBASE = 3.8
FRONT_OVERHANG = 1.45
REAR_OVERHANG = 0.8
WIDTH = 2.5
CAB_LENGTH = 2.35
FIFTH_WHEEL_AHEAD = 0.35
TRACK = 2.05
WHEEL_D = 1.0
WHEEL_W = 0.32
MIRROR_REACH = 0.32

CAB_FRONT = WHEELBASE + FRONT_OVERHANG  # 5.25
CAB_REAR = CAB_FRONT - CAB_LENGTH  # 2.90
HW = WIDTH / 2
DECK = 1.3  # trailer floor / fifth-wheel top
CAB_FLOOR = 1.05
CAB_TOP = 3.78
ROOF_TOP = 4.0  # roof fairing meets the trailer's 4.0 m roof line

# first-person.ts: EYE = (CAB_FRONT - 0.95, 2.55, 0.55 right); mirror heads at
# x CAB_FRONT - 0.45, 2.35 m up, HW + mirrorReach out.
EYE = Vector((CAB_FRONT - 0.95, -0.55, 2.55))
MIRROR_X = CAB_FRONT - 0.45
MIRROR_Y = HW + MIRROR_REACH
MIRROR_Z = 2.35

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BLEND_PATH = os.path.join(ROOT, 'art', 'tractor.blend')
GLB_PATH = os.path.join(ROOT, 'public', 'models', 'tractor.glb')


# ---- Helpers ------------------------------------------------------------------


def reset_scene():
    # Start from an empty scene (without resetting Blender's preferences or add-ons).
    bpy.ops.wm.read_homefile(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = 1.0


MATS = {}


def material(name, colour, rough=0.6, metal=0.0, emit=0.0):
    """Flat-colour material. Light materials get a little emission so the
    game (and the previews) can see which is which; the game drives the
    real brightness from the material name."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (*colour, 1)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    if emit:
        bsdf.inputs['Emission Color'].default_value = (*colour, 1)
        bsdf.inputs['Emission Strength'].default_value = emit
    m.diffuse_color = (*colour, 1)
    MATS[name] = m
    return m


def srgb(hex_):
    h = hex_.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def make_materials():
    material('cab_paint', srgb('#f2f2f0'), rough=0.35)
    material('cab_trim', srgb('#3a3d42'), rough=0.6)
    material('cab_interior', srgb('#2b2d31'), rough=0.85)
    material('dashboard', srgb('#1c1e21'), rough=0.8)
    material('chassis', srgb('#26282b'), rough=0.7)
    material('steel', srgb('#a3a8ae'), rough=0.35, metal=0.8)
    material('tyre', srgb('#151515'), rough=0.9)
    material('rim', srgb('#c9ccd0'), rough=0.3, metal=0.7)
    material('glass', srgb('#1e2a33'), rough=0.05)
    material('mirror_glass', srgb('#9fb0bd'), rough=0.02, metal=1.0)
    material('light_head', srgb('#fff6dc'), rough=0.2, emit=0.6)
    material('light_tail', srgb('#c0100c'), rough=0.3, emit=0.4)
    material('light_brake', srgb('#ff1a10'), rough=0.3, emit=0.4)
    material('light_reverse', srgb('#f4f4f4'), rough=0.2, emit=0.2)
    material('light_indicator', srgb('#ff8a00'), rough=0.3, emit=0.4)


def collection(name):
    c = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(c)
    return c


def new_object(name, bm, coll, mats):
    # Outward normals everywhere: booleans need them, and the game culls back faces.
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(MATS[m])
    ob = bpy.data.objects.new(name, me)
    coll.objects.link(ob)
    return ob


def box_bm(bm, x0, x1, y0, y1, z0, z1, mat=0):
    """Axis-aligned box into an existing bmesh."""
    vs = [bm.verts.new((x, y, z)) for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)]
    v = lambda i, j, k: vs[i * 4 + j * 2 + k]
    faces = [
        (v(0, 0, 0), v(0, 1, 0), v(0, 1, 1), v(0, 0, 1)),  # -x
        (v(1, 0, 0), v(1, 0, 1), v(1, 1, 1), v(1, 1, 0)),  # +x
        (v(0, 0, 0), v(0, 0, 1), v(1, 0, 1), v(1, 0, 0)),  # -y
        (v(0, 1, 0), v(1, 1, 0), v(1, 1, 1), v(0, 1, 1)),  # +y
        (v(0, 0, 0), v(1, 0, 0), v(1, 1, 0), v(0, 1, 0)),  # -z
        (v(0, 0, 1), v(0, 1, 1), v(1, 1, 1), v(1, 0, 1)),  # +z
    ]
    for f in faces:
        bm.faces.new(f).material_index = mat


def box(name, coll, x0, x1, y0, y1, z0, z1, mat, bevel=0.0, origin=None):
    bm = bmesh.new()
    box_bm(bm, x0, x1, y0, y1, z0, z1)
    ob = new_object(name, bm, coll, [mat])
    if bevel:
        add_bevel(ob, bevel)
    if origin is not None:
        set_origin(ob, origin)
    return ob


def prism_bm(bm, profile, y0, y1, mat=0):
    """Extrude a closed XZ profile (anticlockwise seen from +Y) between y0 and y1."""
    a = [bm.verts.new((x, y0, z)) for x, z in profile]
    b = [bm.verts.new((x, y1, z)) for x, z in profile]
    n = len(profile)
    bm.faces.new(a).material_index = mat
    bm.faces.new(list(reversed(b))).material_index = mat
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((a[i], a[j], b[j], b[i])).material_index = mat
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])


def prism(name, coll, profile, y0, y1, mat, bevel=0.0):
    bm = bmesh.new()
    prism_bm(bm, profile, y0, y1)
    ob = new_object(name, bm, coll, [mat])
    if bevel:
        add_bevel(ob, bevel)
    return ob


def cylinder_bm(bm, centre, radius, length, axis='Y', segments=24, mat=0, cap_mat=None):
    """Cylinder along X, Y or Z into an existing bmesh."""
    cx, cy, cz = centre
    ring_a, ring_b = [], []
    for i in range(segments):
        t = 2 * math.pi * i / segments
        u, w = math.cos(t) * radius, math.sin(t) * radius
        h = length / 2
        if axis == 'Y':
            pa, pb = (cx + u, cy - h, cz + w), (cx + u, cy + h, cz + w)
        elif axis == 'X':
            pa, pb = (cx - h, cy + u, cz + w), (cx + h, cy + u, cz + w)
        else:
            pa, pb = (cx + u, cy + w, cz - h), (cx + u, cy + w, cz + h)
        ring_a.append(bm.verts.new(pa))
        ring_b.append(bm.verts.new(pb))
    cm = mat if cap_mat is None else cap_mat
    bm.faces.new(ring_a).material_index = cm
    bm.faces.new(list(reversed(ring_b))).material_index = cm
    for i in range(segments):
        j = (i + 1) % segments
        bm.faces.new((ring_a[i], ring_a[j], ring_b[j], ring_b[i])).material_index = mat
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])


def add_bevel(ob, width, segments=2):
    mod = ob.modifiers.new('Bevel', 'BEVEL')
    mod.width = width
    mod.segments = segments
    mod.limit_method = 'ANGLE'
    mod.angle_limit = math.radians(40)
    mod.harden_normals = False
    return mod


def set_origin(ob, point):
    """Move the object's origin to `point` without moving the geometry."""
    p = Vector(point)
    ob.data.transform(Matrix.Translation(-p))
    ob.location = p


def smooth_by_angle(ob, degrees=35):
    for poly in ob.data.polygons:
        poly.use_smooth = True
    # Edges sharper than the angle keep flat shading.
    ob.data.set_sharp_from_angle(angle=math.radians(degrees))


def boolean_cut(target, cutters):
    for c in cutters:
        mod = target.modifiers.new('Cut_' + c.name, 'BOOLEAN')
        mod.operation = 'DIFFERENCE'
        mod.solver = 'EXACT'
        mod.object = c
        c.hide_render = True
        c.hide_viewport = True
        c.display_type = 'WIRE'


def apply_modifiers(ob):
    bpy.context.view_layer.objects.active = ob
    for ob2 in bpy.context.view_layer.objects:
        ob2.select_set(False)
    ob.select_set(True)
    for mod in list(ob.modifiers):
        bpy.ops.object.modifier_apply(modifier=mod.name)


# ---- The cab ------------------------------------------------------------------


def build_cab(coll, cutters):
    # Side profile: flat front with a slight rake above the bumper line.
    profile = [
        (CAB_REAR, CAB_FLOOR),
        (CAB_FRONT - 0.06, CAB_FLOOR),
        (CAB_FRONT, 1.95),  # top of the grille
        (CAB_FRONT - 0.12, 3.50),  # top of the windscreen
        (CAB_FRONT - 0.30, CAB_TOP),
        (CAB_REAR, CAB_TOP),
    ]
    bm = bmesh.new()
    prism_bm(bm, profile, -HW, HW)
    for v in bm.verts:
        if v.co.z > 3.0:
            v.co.y *= (HW - 0.07) / HW
    cab = new_object('cab_body', bm, coll, ['cab_paint', 'cab_interior'])
    add_bevel(cab, 0.07, segments=3)
    # Hollow it, the inside face in the interior colour, so the driver can look
    # out through real window openings.
    sol = cab.modifiers.new('Shell', 'SOLIDIFY')
    sol.thickness = 0.06
    sol.offset = -1
    sol.material_offset = 1
    sol.material_offset_rim = 0
    sol.use_even_offset = True

    # Window openings.
    cutters.append(box('cut_windscreen', coll, CAB_FRONT - 0.45, CAB_FRONT + 0.3, -HW + 0.16, HW - 0.16, 2.08, 3.36, 'glass'))
    for s, tag in ((1, 'L'), (-1, 'R')):
        y0, y1 = sorted((s * (HW - 0.2), s * (HW + 0.2)))
        cutters.append(box('cut_side_' + tag, coll, CAB_REAR + 1.12, CAB_FRONT - 0.24, y0, y1, 2.05, 3.30, 'glass'))
    cutters.append(box('cut_rear', coll, CAB_REAR - 0.2, CAB_REAR + 0.2, -0.45, 0.45, 2.75, 3.10, 'glass'))
    boolean_cut(cab, cutters[-4:])
    smooth_by_angle(cab)

    # Glass panes sitting in the openings (the game hides them from the driver's seat).
    glass = bmesh.new()
    # Windscreen: a thin slab following the raked front.
    zs = (2.08, 3.36)
    xs = [CAB_FRONT - 0.12 * (z - 1.95) / (3.50 - 1.95) - 0.03 for z in zs]
    a = [glass.verts.new((xs[0], y, zs[0])) for y in (-HW + 0.16, HW - 0.16)]
    b = [glass.verts.new((xs[1], y, zs[1])) for y in (HW - 0.16, -HW + 0.16)]
    glass.faces.new((a[0], a[1], b[0], b[1]))
    ob = new_object('glass_windscreen', glass, coll, ['glass'])
    ob.modifiers.new('Thick', 'SOLIDIFY').thickness = 0.01
    for s, tag in ((1, 'L'), (-1, 'R')):
        y = s * (HW - 0.03)
        box('glass_side_' + tag, coll, CAB_REAR + 1.12, CAB_FRONT - 0.24, min(y, y - s * 0.01), max(y, y - s * 0.01), 2.05, 3.30, 'glass')
    box('glass_rear', coll, CAB_REAR + 0.02, CAB_REAR + 0.03, -0.45, 0.45, 2.75, 3.10, 'glass')

    # Roof fairing: rises behind the windscreen to the trailer's roof line.
    prism('cab_roof', coll, [
        (CAB_FRONT - 0.40, CAB_TOP - 0.02),
        (CAB_REAR + 0.05, CAB_TOP - 0.02),
        (CAB_REAR + 0.05, ROOF_TOP),
        (CAB_REAR + 0.85, ROOF_TOP),
    ], -HW + 0.06, HW - 0.06, 'cab_paint', bevel=0.05)

    # Grille: dark panel with a few bright slats.
    bm = bmesh.new()
    box_bm(bm, CAB_FRONT - 0.03, CAB_FRONT + 0.015, -0.92, 0.92, 1.18, 1.88, mat=0)
    for i in range(4):
        z = 1.30 + i * 0.16
        box_bm(bm, CAB_FRONT + 0.01, CAB_FRONT + 0.035, -0.88, 0.88, z, z + 0.035, mat=1)
    new_object('grille', bm, coll, ['cab_trim', 'steel'])

    # Door shut lines, and dark corner trims either side of the windscreen.
    bm = bmesh.new()
    for sd in (1, -1):
        y0, y1 = sorted((sd * (HW + 0.002), sd * (HW - 0.01)))
        for x in (CAB_REAR + 1.08, CAB_FRONT - 0.20):
            box_bm(bm, x, x + 0.015, y0, y1, CAB_FLOOR + 0.05, 3.32)
        box_bm(bm, CAB_REAR + 1.08, CAB_FRONT - 0.20, y0, y1, 1.95, 1.965)
    new_object('door_lines', bm, coll, ['cab_trim'])
    for sd, tag in ((1, 'L'), (-1, 'R')):
        y0, y1 = sorted((sd * (HW - 0.17), sd * (HW + 0.005)))
        prism('corner_trim_' + tag, coll, [
            (CAB_FRONT - 0.16, 1.95),
            (CAB_FRONT + 0.01, 1.95),
            (CAB_FRONT - 0.10, 3.40),
            (CAB_FRONT - 0.26, 3.40),
        ], y0, y1, 'cab_trim', bevel=0.02)

    # Exterior sun visor above the windscreen.
    box('sun_visor', coll, CAB_FRONT - 0.22, CAB_FRONT + 0.18, -HW + 0.08, HW - 0.08, 3.46, 3.52, 'cab_trim', bevel=0.015)

    # Bumper, with headlights and indicators set into it.
    box('bumper', coll, CAB_FRONT - 0.22, CAB_FRONT + 0.06, -HW, HW, 0.42, CAB_FLOOR + 0.02, 'cab_trim', bevel=0.04)
    for s, tag in ((1, 'L'), (-1, 'R')):
        y0, y1 = sorted((s * 0.70, s * 1.08))
        box('headlight_' + tag, coll, CAB_FRONT + 0.05, CAB_FRONT + 0.075, y0, y1, 0.80, 0.96, 'light_head', bevel=0.01)
        y0, y1 = sorted((s * 1.10, s * 1.22))
        box('indicator_' + tag, coll, CAB_FRONT + 0.05, CAB_FRONT + 0.075, y0, y1, 0.80, 0.96, 'light_indicator')
        y0, y1 = sorted((s * 0.45, s * 0.62))
        box('foglight_' + tag, coll, CAB_FRONT + 0.05, CAB_FRONT + 0.075, y0, y1, 0.55, 0.65, 'light_head')

    # Cab steps under each door, and the step well.
    for s, tag in ((1, 'L'), (-1, 'R')):
        bm = bmesh.new()
        yo, yi = s * HW, s * (HW - 0.32)
        y0, y1 = sorted((yo, yi))
        box_bm(bm, CAB_REAR + 1.25, CAB_FRONT - 0.3, y0, y1, 0.48, 0.53)
        box_bm(bm, CAB_REAR + 1.25, CAB_FRONT - 0.3, y0, y1, 0.80, 0.85)
        box_bm(bm, CAB_REAR + 1.22, CAB_REAR + 1.27, y0, y1, 0.45, CAB_FLOOR)
        box_bm(bm, CAB_FRONT - 0.33, CAB_FRONT - 0.28, y0, y1, 0.45, CAB_FLOOR)
        new_object('steps_' + tag, bm, coll, ['cab_trim'])

    # Mirrors: arms from the A-pillar, heads where the game's mirror cameras are.
    for s, tag in ((1, 'L'), (-1, 'R')):
        bm = bmesh.new()
        for z0 in (2.95, 1.85):
            a = Vector((CAB_FRONT - 0.30, s * (HW - 0.02), z0))
            b = Vector((MIRROR_X + 0.02, s * (MIRROR_Y - 0.06), MIRROR_Z + (0.27 if z0 > 2 else -0.27)))
            d = b - a
            n = 8
            ring_a, ring_b = [], []
            perp1 = Vector((1, 0, 0)).cross(d).normalized() if abs(d.normalized().x) < 0.9 else Vector((0, 0, 1))
            perp2 = d.normalized().cross(perp1)
            for i in range(n):
                t = 2 * math.pi * i / n
                off = (perp1 * math.cos(t) + perp2 * math.sin(t)) * 0.025
                ring_a.append(bm.verts.new(a + off))
                ring_b.append(bm.verts.new(b + off))
            for i in range(n):
                j = (i + 1) % n
                bm.faces.new((ring_a[i], ring_a[j], ring_b[j], ring_b[i]))
            bm.faces.new(list(reversed(ring_a)))
            bm.faces.new(ring_b)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        new_object('mirror_arm_' + tag, bm, coll, ['cab_trim'])

        # Head with its glass facing backwards, down the side of the trailer;
        # origin where the game's mirror camera sits.
        bm = bmesh.new()
        y0, y1 = sorted((s * (MIRROR_Y - 0.14), s * (MIRROR_Y + 0.14)))
        box_bm(bm, MIRROR_X - 0.02, MIRROR_X + 0.12, y0, y1, MIRROR_Z - 0.30, MIRROR_Z + 0.30, mat=0)
        y0, y1 = sorted((s * (MIRROR_Y - 0.12), s * (MIRROR_Y + 0.12)))
        box_bm(bm, MIRROR_X - 0.035, MIRROR_X - 0.015, y0, y1, MIRROR_Z - 0.27, MIRROR_Z + 0.27, mat=1)
        head = new_object('mirror_' + tag, bm, coll, ['cab_trim', 'mirror_glass'])
        set_origin(head, (MIRROR_X, s * MIRROR_Y, MIRROR_Z))


def build_interior(coll):
    """What the driver sees: dashboard, binnacle, sun visor, floor, seats."""
    glass_x = CAB_FRONT - 0.10
    # Dashboard: a wedge from the screen base sloping back towards the driver.
    prism('dashboard', coll, [
        (glass_x - 0.70, 1.55),
        (glass_x - 0.02, 1.55),
        (glass_x - 0.02, 2.06),
        (glass_x - 0.45, 2.10),
        (glass_x - 0.70, 2.00),
    ], -HW + 0.07, HW - 0.07, 'dashboard', bevel=0.03)
    # Instrument binnacle in front of the driver, and the centre stack.
    box('dash_binnacle', coll, glass_x - 0.82, glass_x - 0.55, -0.92, -0.22, 1.98, 2.20, 'dashboard', bevel=0.04)
    box('dash_centre', coll, glass_x - 0.78, glass_x - 0.40, -0.15, 0.25, 1.40, 2.07, 'dashboard', bevel=0.03)
    # Steering column (the wheel itself is drawn by the game).
    bm = bmesh.new()
    cylinder_bm(bm, (0, 0, 0), 0.06, 0.55, axis='X', segments=10)
    col = new_object('steering_column', bm, coll, ['dashboard'])
    col.location = (glass_x - 0.85, EYE.y, 1.85)
    col.rotation_euler = (0, math.radians(-35), 0)
    # Interior sun visors.
    for tag, (y0, y1) in (('R', (-1.05, -0.15)), ('L', (0.15, 1.05))):
        box('interior_visor_' + tag, coll, CAB_FRONT - 0.45, CAB_FRONT - 0.15, y0, y1, 3.30, 3.33, 'cab_interior', bevel=0.01)
    # Floor and engine tunnel.
    box('cab_floor', coll, CAB_REAR + 0.06, glass_x - 0.02, -HW + 0.06, HW - 0.06, CAB_FLOOR + 0.06, CAB_FLOOR + 0.10, 'cab_interior')
    # Seats.
    for tag, y in (('driver', EYE.y), ('passenger', -EYE.y)):
        box('seat_base_' + tag, coll, EYE.x - 0.40, EYE.x + 0.10, y - 0.27, y + 0.27, 1.62, 1.75, 'cab_interior', bevel=0.04)
        box('seat_back_' + tag, coll, EYE.x - 0.55, EYE.x - 0.40, y - 0.25, y + 0.25, 1.75, 2.55, 'cab_interior', bevel=0.04)
    # Bunk across the back wall.
    box('bunk', coll, CAB_REAR + 0.06, CAB_REAR + 0.75, -HW + 0.06, HW - 0.06, 1.15, 1.70, 'cab_interior', bevel=0.03)


# ---- Chassis ------------------------------------------------------------------


def build_chassis(coll):
    bm = bmesh.new()
    x0, x1 = -REAR_OVERHANG, CAB_FRONT - 0.25
    for s in (1, -1):
        y0, y1 = sorted((s * 0.38, s * 0.48))
        box_bm(bm, x0, x1, y0, y1, 0.72, 1.02)
    for x in (-0.7, 1.05, 2.75, 4.55):
        box_bm(bm, x, x + 0.08, -0.38, 0.38, 0.76, 0.98)
    # Catwalk plate behind the cab.
    box_bm(bm, 1.0, CAB_REAR - 0.05, -0.6, 0.6, 1.02, 1.06)
    ob = new_object('chassis', bm, coll, ['chassis'])

    # Fuel tank on the nearside, battery box and AdBlue on the offside.
    bm = bmesh.new()
    cylinder_bm(bm, (2.05, 0.88, 0.74), 0.30, 1.4, axis='X', segments=20)
    tank = new_object('fuel_tank', bm, coll, ['steel'])
    smooth_by_angle(tank, 50)
    box('battery_box', coll, 1.45, 2.45, -1.12, -0.52, 0.48, 1.0, 'chassis', bevel=0.03)
    bm = bmesh.new()
    cylinder_bm(bm, (2.75, -0.85, 0.72), 0.22, 0.45, axis='X', segments=16)
    new_object('adblue_tank', bm, coll, ['steel'])
    # Air tanks under the catwalk.
    bm = bmesh.new()
    for y in (-0.2, 0.2):
        cylinder_bm(bm, (1.6, y, 0.6), 0.12, 0.9, axis='X', segments=12)
    new_object('air_tanks', bm, coll, ['chassis'])

    # Fifth wheel: mounting plate and the coupling plate with its throat.
    box('fifth_wheel_mount', coll, FIFTH_WHEEL_AHEAD - 0.45, FIFTH_WHEEL_AHEAD + 0.45, -0.5, 0.5, 1.02, DECK - 0.1, 'chassis')
    bm = bmesh.new()
    cylinder_bm(bm, (FIFTH_WHEEL_AHEAD, 0, DECK - 0.05), 0.72, 0.10, axis='Z', segments=32)
    fw = new_object('fifth_wheel', bm, coll, ['chassis'])
    throat = prism('cut_throat', coll, [
        (FIFTH_WHEEL_AHEAD, DECK - 0.2),
        (FIFTH_WHEEL_AHEAD - 0.9, DECK - 0.2),
        (FIFTH_WHEEL_AHEAD - 0.9, DECK + 0.1),
        (FIFTH_WHEEL_AHEAD, DECK + 0.1),
    ], -0.06, 0.06, 'chassis')
    vee = prism('cut_vee', coll, [
        (FIFTH_WHEEL_AHEAD - 0.45, DECK - 0.2),
        (FIFTH_WHEEL_AHEAD - 0.9, DECK - 0.2),
        (FIFTH_WHEEL_AHEAD - 0.9, DECK + 0.1),
        (FIFTH_WHEEL_AHEAD - 0.45, DECK + 0.1),
    ], -0.06, 0.06, 'chassis')
    # Widen the vee towards the back of the plate.
    for v in vee.data.vertices:
        if v.co.x < FIFTH_WHEEL_AHEAD - 0.6:
            v.co.y *= 6
    boolean_cut(fw, [throat, vee])
    set_origin(fw, (FIFTH_WHEEL_AHEAD, 0, DECK))

    # Mudguards over the drive axle, with flaps.
    for s, tag in ((1, 'L'), (-1, 'R')):
        bm = bmesh.new()
        y0, y1 = sorted((s * 0.68, s * 1.34))
        box_bm(bm, -0.62, 0.62, y0, y1, 1.10, 1.15)
        box_bm(bm, -0.70, -0.66, y0, y1, 0.22, 1.15)
        ob = new_object('mudguard_' + tag, bm, coll, ['cab_trim'])
        y0, y1 = sorted((s * 0.80, s * 1.20))
        box('mudflap_front_' + tag, coll, WHEELBASE - 0.64, WHEELBASE - 0.61, y0, y1, 0.30, CAB_FLOOR, 'tyre')

    # Rear light bar on the back of the chassis.
    box('rear_light_bar', coll, -REAR_OVERHANG - 0.04, -REAR_OVERHANG + 0.02, -1.05, 1.05, 0.74, 0.96, 'chassis')
    for s, tag in ((1, 'L'), (-1, 'R')):
        x0, x1 = -REAR_OVERHANG - 0.06, -REAR_OVERHANG - 0.04
        y0, y1 = sorted((s * 0.80, s * 1.00))
        box('tail_light_' + tag, coll, x0, x1, y0, y1, 0.78, 0.92, 'light_tail')
        y0, y1 = sorted((s * 0.62, s * 0.78))
        box('brake_light_' + tag, coll, x0, x1, y0, y1, 0.78, 0.92, 'light_brake')
        y0, y1 = sorted((s * 0.46, s * 0.60))
        box('reverse_light_' + tag, coll, x0, x1, y0, y1, 0.78, 0.92, 'light_reverse')
        y0, y1 = sorted((s * 1.00, s * 1.05))
        box('rear_indicator_' + tag, coll, x0, x1, y0, y1, 0.78, 0.92, 'light_indicator')


# ---- Wheels -------------------------------------------------------------------


def wheel_bm(bm, y, width, outward):
    r = WHEEL_D / 2
    cylinder_bm(bm, (0, y, 0), r, width, axis='Y', segments=28, mat=0)
    # Rim and hub on the outer face.
    face_y = y + outward * (width / 2 + 0.004)
    cylinder_bm(bm, (0, face_y, 0), r * 0.62, 0.01, axis='Y', segments=20, mat=1)
    cylinder_bm(bm, (0, face_y + outward * 0.03, 0), r * 0.2, 0.06, axis='Y', segments=12, mat=1)
    # Wheel nuts.
    for i in range(10):
        t = 2 * math.pi * i / 10
        cylinder_bm(bm, (math.cos(t) * r * 0.32, face_y + outward * 0.012, math.sin(t) * r * 0.32),
                    0.018, 0.025, axis='Y', segments=6, mat=1)


def build_wheels(coll):
    r = WHEEL_D / 2
    tw = TRACK / 2
    for s, tag in ((1, 'L'), (-1, 'R')):
        # Each wheel's origin is its centre, so the game can steer and spin it.
        bm = bmesh.new()
        wheel_bm(bm, 0, WHEEL_W, s)
        ob = new_object('wheel_front_' + tag, bm, coll, ['tyre', 'rim'])
        ob.location = (WHEELBASE, s * tw, r)
        smooth_by_angle(ob, 30)
        # Twin rears: two tyres per side, centred on the track.
        bm = bmesh.new()
        twin_w, gap = 0.28, 0.30
        wheel_bm(bm, s * gap / 2, twin_w, s)
        cylinder_bm(bm, (0, -s * gap / 2, 0), r, twin_w, axis='Y', segments=28, mat=0)
        ob = new_object('wheel_rear_' + tag, bm, coll, ['tyre', 'rim'])
        ob.location = (0, s * tw, r)
        smooth_by_angle(ob, 30)


# ---- Export and previews -------------------------------------------------------


def finish(cutters):
    # Apply every modifier so the glTF gets the final shapes, then remove the cutters.
    for ob in list(bpy.data.objects):
        if ob.type == 'MESH' and ob.modifiers and not ob.name.startswith('cut_'):
            apply_modifiers(ob)
    for ob in list(bpy.data.objects):
        if ob.name.startswith('cut_'):
            bpy.data.objects.remove(ob, do_unlink=True)
    tris = 0
    for ob in bpy.data.objects:
        if ob.type == 'MESH':
            ob.data.calc_loop_triangles()
            tris += len(ob.data.loop_triangles)
    print(f'TRIANGLES {tris}')
    return tris


def export():
    os.makedirs(os.path.dirname(GLB_PATH), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)
    bpy.ops.export_scene.gltf(
        filepath=GLB_PATH,
        export_format='GLB',
        export_yup=True,
        export_apply=True,
        export_materials='EXPORT',
        export_cameras=False,
        export_lights=False,
        use_selection=False,
    )
    print('SAVED', BLEND_PATH)
    print('EXPORTED', GLB_PATH, os.path.getsize(GLB_PATH), 'bytes')


def render_previews(out_dir):
    os.makedirs(out_dir, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 64
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 800
    scene.render.film_transparent = False
    scene.view_settings.view_transform = 'AgX'

    world = bpy.data.worlds.new('Sky')
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (0.62, 0.72, 0.85, 1)
    bg.inputs['Strength'].default_value = 0.9

    sun = bpy.data.lights.new('Sun', 'SUN')
    sun.energy = 3.5
    sun.angle = math.radians(3)
    sun_ob = bpy.data.objects.new('Sun', sun)
    scene.collection.objects.link(sun_ob)
    sun_ob.rotation_euler = (math.radians(50), math.radians(15), math.radians(-40))

    ground_mat = material('preview_ground', srgb('#8c8c88'), rough=0.95)
    bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, 0))
    ground = bpy.context.active_object
    ground.data.materials.append(ground_mat)
    # Bay lines, for scale.
    line_mat = material('preview_line', srgb('#f0f0ea'), rough=0.8)
    for y in (-2.3, 2.3):
        bpy.ops.mesh.primitive_plane_add(size=1, location=(1.5, y, 0.002))
        ln = bpy.context.active_object
        ln.scale = (30, 0.1, 1)
        ln.data.materials.append(line_mat)

    cam_data = bpy.data.cameras.new('Cam')
    cam = bpy.data.objects.new('Cam', cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam

    def shoot(name, loc, target, lens=None, ortho=None, hide=()):
        cam.location = loc
        d = Vector(target) - Vector(loc)
        cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        if ortho:
            cam_data.type = 'ORTHO'
            cam_data.ortho_scale = ortho
        else:
            cam_data.type = 'PERSP'
            cam_data.lens = lens or 50
        hidden = [o for o in bpy.data.objects if any(o.name.startswith(h) for h in hide)]
        for o in hidden:
            o.hide_render = True
        scene.render.filepath = os.path.join(out_dir, name + '.png')
        bpy.ops.render.render(write_still=True)
        for o in hidden:
            o.hide_render = False
        print('RENDERED', scene.render.filepath)

    shoot('front-three-quarter', (11.5, -7.5, 3.4), (2.3, 0, 1.6), lens=45)
    shoot('rear-three-quarter', (-7.5, 6.5, 4.2), (1.5, 0, 1.2), lens=40)
    shoot('side', (2.2, -30, 2.0), (2.2, 0, 2.0), ortho=7.6)
    # Driver's seat: the game's eye, 88° horizontal field of view, looking
    # slightly down (pitch -0.1 rad). The glass is hidden, as in the game.
    cam_data.sensor_fit = 'HORIZONTAL'
    cam_data.sensor_width = 36
    lens = 18 / math.tan(math.radians(88) / 2)
    ahead = EYE + Vector((math.cos(-0.1), 0, math.sin(-0.1))) * 10
    shoot('driver-seat', tuple(EYE), tuple(ahead), lens=lens, hide=('glass_',))


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    render_dir = argv[argv.index('--render') + 1] if '--render' in argv else None

    reset_scene()
    make_materials()
    body = collection('Tractor')
    interior = collection('Interior')
    cutters = []
    build_cab(body, cutters)
    build_interior(interior)
    build_chassis(body)
    build_wheels(body)
    finish(cutters)
    export()
    if render_dir:
        render_previews(render_dir)


if __name__ == "__main__":
    main()
