"""
Shared helpers for the Yard Master Blender build scripts (build_tractor.py,
build_trailer.py): simple mesh building, materials, export and preview renders.

Conventions for every model: metres; Z up; the vehicle faces +X; +Y is the
nearside (left), -Y the offside (right). Blender's glTF export turns this into
the game's frame (+X forwards, +Y up, +Z right).
"""

import math
import os

import bpy  # before bmesh: outside Blender, bmesh only loads once bpy has
import bmesh
from mathutils import Matrix, Vector

ART = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(ART)
MODELS = os.path.join(ROOT, 'src', 'assets', 'models')

# Shared with src/config/vehicle.ts and src/render3d/first-person.ts.
DECK = 1.3  # trailer floor underside = fifth-wheel top
BODY_TOP = 4.0  # trailer roof line


def reset_scene():
    """Empty the scene, keeping Blender's preferences, add-ons and the script itself."""
    for data in (bpy.data.objects, bpy.data.meshes, bpy.data.materials, bpy.data.cameras,
                 bpy.data.lights, bpy.data.collections, bpy.data.worlds, bpy.data.images,
                 bpy.data.libraries):
        for item in list(data):
            data.remove(item)
    MATS.clear()
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = 1.0


# ---- Materials ------------------------------------------------------------------

MATS = {}


def srgb(hex_):
    h = hex_.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def material(name, colour, rough=0.6, metal=0.0, emit=0.0):
    """Flat-colour material. Light materials get a little emission so the
    previews show which is which; the game drives the real brightness from
    the material name."""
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


# ---- Mesh building ----------------------------------------------------------------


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
        (v(0, 0, 0), v(0, 1, 0), v(0, 1, 1), v(0, 0, 1)),
        (v(1, 0, 0), v(1, 0, 1), v(1, 1, 1), v(1, 1, 0)),
        (v(0, 0, 0), v(0, 0, 1), v(1, 0, 1), v(1, 0, 0)),
        (v(0, 1, 0), v(1, 1, 0), v(1, 1, 1), v(0, 1, 1)),
        (v(0, 0, 0), v(1, 0, 0), v(1, 1, 0), v(0, 1, 0)),
        (v(0, 0, 1), v(0, 1, 1), v(1, 1, 1), v(1, 0, 1)),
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
    """Extrude a closed XZ profile between y0 and y1."""
    a = [bm.verts.new((x, y0, z)) for x, z in profile]
    b = [bm.verts.new((x, y1, z)) for x, z in profile]
    n = len(profile)
    bm.faces.new(a).material_index = mat
    bm.faces.new(list(reversed(b))).material_index = mat
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((a[i], a[j], b[j], b[i])).material_index = mat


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
    h = length / 2
    for i in range(segments):
        t = 2 * math.pi * i / segments
        u, w = math.cos(t) * radius, math.sin(t) * radius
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


def tube_bm(bm, a, b, radius, segments=8, mat=0):
    """Round bar from point a to point b."""
    a, b = Vector(a), Vector(b)
    d = (b - a).normalized()
    perp1 = Vector((1, 0, 0)).cross(d).normalized() if abs(d.x) < 0.9 else Vector((0, 0, 1))
    perp2 = d.cross(perp1)
    ring_a, ring_b = [], []
    for i in range(segments):
        t = 2 * math.pi * i / segments
        off = (perp1 * math.cos(t) + perp2 * math.sin(t)) * radius
        ring_a.append(bm.verts.new(a + off))
        ring_b.append(bm.verts.new(b + off))
    for i in range(segments):
        j = (i + 1) % segments
        bm.faces.new((ring_a[i], ring_a[j], ring_b[j], ring_b[i])).material_index = mat
    bm.faces.new(list(reversed(ring_a))).material_index = mat
    bm.faces.new(ring_b).material_index = mat


def add_bevel(ob, width, segments=2):
    mod = ob.modifiers.new('Bevel', 'BEVEL')
    mod.width = width
    mod.segments = segments
    mod.limit_method = 'ANGLE'
    mod.angle_limit = math.radians(40)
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
        # The cut faces take the cutter's material (window seals, not paint).
        mod.material_mode = 'TRANSFER'
        mod.object = c
        c.hide_render = True
        c.display_type = 'WIRE'


def apply_modifiers(ob):
    bpy.context.view_layer.objects.active = ob
    for other in bpy.context.view_layer.objects:
        other.select_set(False)
    ob.select_set(True)
    for mod in list(ob.modifiers):
        bpy.ops.object.modifier_apply(modifier=mod.name)


# ---- Finishing and export -------------------------------------------------------


def finish():
    """Apply every modifier so the glTF gets the final shapes, then remove the
    boolean cutters (objects named cut_*). Returns the triangle count."""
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


def export(name):
    """Save art/<name>.blend and export src/assets/models/<name>.glb. Custom
    properties (e.g. a landing leg's travel) go into the glTF as extras."""
    blend = os.path.join(ART, name + '.blend')
    glb = os.path.join(MODELS, name + '.glb')
    os.makedirs(MODELS, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=blend)
    bpy.ops.export_scene.gltf(
        filepath=glb,
        export_format='GLB',
        export_yup=True,
        export_apply=True,
        export_extras=True,
        export_materials='EXPORT',
        export_cameras=False,
        export_lights=False,
        use_selection=False,
    )
    print('SAVED', blend)
    print('EXPORTED', glb, os.path.getsize(glb), 'bytes')


# ---- Preview renders ---------------------------------------------------------------


def preview_stage(out_dir, line_centre_x=1.5, line_length=30):
    """Sky, sun, concrete and a pair of bay lines; returns shoot(name, ...)."""
    os.makedirs(out_dir, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 64
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 800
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

    stage = collection('Preview stage')
    ground = box('preview_ground', stage, -100, 100, -100, 100, -0.1, 0, material('preview_ground', srgb('#8c8c88'), rough=0.95).name)
    line_mat = material('preview_line', srgb('#f0f0ea'), rough=0.8).name
    for y in (-2.3, 2.3):
        box('preview_line', stage, line_centre_x - line_length / 2, line_centre_x + line_length / 2,
            y - 0.05, y + 0.05, 0, 0.002, line_mat)
    del ground

    cam_data = bpy.data.cameras.new('Cam')
    cam = bpy.data.objects.new('Cam', cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam

    def shoot(name, loc, target, lens=50, ortho=None, hide=(), size=(1280, 800), hfov=None):
        cam.location = loc
        d = Vector(target) - Vector(loc)
        cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        scene.render.resolution_x, scene.render.resolution_y = size
        cam_data.sensor_fit = 'HORIZONTAL'
        cam_data.sensor_width = 36
        if ortho:
            cam_data.type = 'ORTHO'
            cam_data.ortho_scale = ortho
        else:
            cam_data.type = 'PERSP'
            cam_data.lens = 18 / math.tan(math.radians(hfov) / 2) if hfov else lens
        hidden = [o for o in bpy.data.objects if any(o.name.startswith(h) for h in hide)]
        for o in hidden:
            o.hide_render = True
        scene.render.filepath = os.path.join(out_dir, name + '.png')
        bpy.ops.render.render(write_still=True)
        for o in hidden:
            o.hide_render = False
        print('RENDERED', scene.render.filepath)
        return scene.render.filepath

    return shoot
