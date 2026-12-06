"""Build Nightshift's cockpit, inspired by modern sporty-luxury coupe cabins,
in camera-local meters (x right, y up, z toward the driver)."""
from collections import defaultdict
from math import cos, sin, tau, radians, degrees, log, exp
from pathlib import Path
import sys

import bpy
from mathutils import Vector

ART = Path(__file__).resolve().parent
# "-- --low" builds assets/cockpit-low.glb for the Performance and Ultra Low
# graphics modes: the same cabin with fewer bevels, sides and stitches.
LOW = "--low" in sys.argv
bpy.ops.wm.read_factory_settings(use_empty=True)


def coords(x, y, z):
    return (x, -z, y)


def material(name, color, roughness, metallic=0, glow=0):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    for key, value in {
        'Base Color': (*color, 1), 'Roughness': roughness, 'Metallic': metallic,
        'Emission Color': (*color, 1), 'Emission Strength': glow,
    }.items():
        bsdf.inputs[key].default_value = value
    return mat


# The game adds a grain texture to the leathers and a woven texture to the
# carbon at load time, so those get even cube-projected UVs (join_for_export).
leather = material('Nappa leather', (.034, .033, .035), .52)
dash_leather = material('Soft dash leather', (.030, .030, .033), .66)
carbon = material('Carbon fiber', (.16, .165, .18), .38, .25)
piano = material('Piano black', (.006, .007, .009), .10, .15)
chrome = material('Chrome', (.80, .81, .83), .07, 1)
aluminum = material('Brushed aluminum', (.56, .57, .59), .30, 1)
alcantara = material('Microfiber', (.040, .041, .046), .96)
headliner = material('Black headliner', (.030, .031, .035), .94)
pillar_trim = material('Windshield trim', (.034, .037, .043), .79)
window_seal = material('Window seals', (.031, .035, .042), .63)
glazing = material('Windshield glazing', (.27, .38, .51), .11)
rubber = material('Switch rubber', (.030, .032, .037), .58)
thread = material('Red stitch', (.62, .040, .035), .78)
# Two ambient-light colors: the game can retint both at load time.
ambient = material('Ambient light', (.25, .80, 1.0), .34, glow=2.6)
ambient_accent = material('Ambient accent', (.55, .32, 1.0), .34, glow=2.6)
icon = material('Button icon', (.78, .84, .90), .4, glow=.65)
hazard = material('Hazard red', (.90, .06, .05), .35, glow=1.0)


def empty(name, position, parent=None):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    obj.location = coords(*position)
    return obj


shell = empty('CabinShell', (0, 0, 0))
wheel_base = empty('SteeringColumn', (-.243, -.520, -.98))
wheel_base.rotation_euler.x = radians(-12)
wheel = empty('SteeringWheel', (0, 0, 0), wheel_base)


def finish(obj, name, mat, parent):
    obj.name = name
    obj.data.materials.append(mat)
    obj.parent = parent
    return obj


def box(name, pos, dims, mat, bevel=.012, angle=0, parent=shell, roll=0):
    """dims are (x, y, z) sizes; angle tilts about x, roll spins about z."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=coords(*pos))
    obj = bpy.context.object
    obj.dimensions = (dims[0], dims[2], dims[1])
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.rotation_euler = (radians(angle), radians(roll), 0)
    if bevel:
        mod = obj.modifiers.new('Soft edges', 'BEVEL')
        mod.width = bevel
        mod.segments = 1 if LOW else 3
        mod = obj.modifiers.new('Corner normals', 'WEIGHTED_NORMAL')
        mod.keep_sharp = True
    return finish(obj, name, mat, parent)


def cylinder(name, pos, radius, depth, mat, parent=shell, vertices=32, angle=0):
    """A cylinder whose axis points at the driver (game z)."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=min(vertices, 12) if LOW else vertices,
                                        radius=radius, depth=depth,
                                        location=coords(*pos), rotation=(radians(90+angle), 0, 0))
    obj = bpy.context.object
    for face in obj.data.polygons:
        face.use_smooth = len(face.vertices) == 4
    mod = obj.modifiers.new('Machined lip', 'BEVEL')
    mod.width = min(.002, depth*.2)
    mod.segments = 1 if LOW else 2
    mod = obj.modifiers.new('Corner normals', 'WEIGHTED_NORMAL')
    mod.keep_sharp = True
    return finish(obj, name, mat, parent)


def pipe(name, points, radius, mat, parent=shell, closed=False, sides=2, smooth_path=False):
    data = bpy.data.curves.new(name, 'CURVE')
    data.dimensions = '3D'
    data.bevel_depth = radius
    data.bevel_resolution = min(sides, 1) if LOW else sides
    data.use_fill_caps = True
    if smooth_path:
        spline = data.splines.new('BEZIER')
        spline.bezier_points.add(len(points)-1)
        for point, value in zip(spline.bezier_points, points):
            point.co = coords(*value)
            point.handle_left_type = point.handle_right_type = 'AUTO'
    else:
        spline = data.splines.new('POLY')
        spline.points.add(len(points)-1)
        for point, value in zip(spline.points, points):
            point.co = (*coords(*value), 1)
    spline.use_cyclic_u = closed
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    return finish(obj, name, mat, parent)


# ---------------------------------------------------------------------------
# Dashboard: a stitched leather top, a full-width carbon trim band with chrome
# edges and an ambient light line above it, and a leather lower dash.
# The driver sits left of center, so the passenger side of the cabin is wider:
# the right pillar and door sit RIGHT_WIDEN farther out. Every dash piece ends
# at DASH_RIGHT, inside the right door, so none shows past the pillar.
RIGHT_WIDEN = .30
DASH_RIGHT = 1.76


def span(left, right=DASH_RIGHT):
    return (left+right)/2, right-left


x, w = span(-.96)
box('Dash top', (x, -.551, -1.53), (w, .264, .69), dash_leather, .092, -5)
x, w = span(-.99)
box('Dash face', (x, -.612, -1.26), (w, .31, .53), leather, .060, -5)
x, w = span(-1.015)
box('Lower dash', (x, -.828, -1.16), (w, .31, .54), leather, .074)
x, w = span(-.97, DASH_RIGHT-.02)
box('Trim band', (x, -.535, -.985), (w, .070, .030), carbon, .010, -5)
for y in (-.4995, -.5705):
    pipe('Trim chrome edge', [(-.97, y, -.972), (DASH_RIGHT-.03, y, -.972)], .0018, chrome, sides=1)
pipe('Dash ambient line', [(-.97,-.4905,-.986),(-.40,-.4905,-.983),(.30,-.4905,-.983),
     (1.10,-.4905,-.985),(DASH_RIGHT-.04,-.4905,-.99)], .0022, ambient, smooth_path=True)
for n in range(0 if LOW else 72):
    x = -.81+n*.027
    z = -1.037-.09*(x-.17)**2
    pipe('Dash stitching', [(x,-.472,z),(x+.012,-.474,z+.001)], .00125, thread, sides=0)
box('Console bridge', (.44, -.825, -.975), (.41, .44, .36), dash_leather, .085, -21)


def turbine_vent(label, x, y, z, radius=.050):
    """Round jet-turbine vent: chrome bezel, a lit ring, radial vanes, hub."""
    cylinder(label+' vent bezel', (x, y, z), radius, .030, chrome, angle=-5)
    cylinder(label+' vent glow ring', (x, y, z+.002), radius*.90, .032, ambient, angle=-5)
    cylinder(label+' vent throat', (x, y, z+.004), radius*.82, .034, piano, angle=-5)
    vanes = 6 if LOW else 10
    for i in range(vanes):
        a = tau*i/vanes
        r = radius*.45
        box(label+' vent vane', (x+cos(a)*r, y+sin(a)*r, z+.016), (radius*.72, .0035, .009),
            aluminum, .0008, -5, roll=degrees(a)+12)
    cylinder(label+' vent hub', (x, y, z+.022), radius*.24, .016, aluminum, angle=-5)
    cylinder(label+' vent hub cap', (x, y, z+.031), radius*.15, .004, piano, angle=-5)


turbine_vent('Outer left', -.72, -.535, -.962)
turbine_vent('Center left', .245, -.535, -.962)
turbine_vent('Center right', .695, -.535, -.962)
turbine_vent('Outer right', 1.12, -.535, -.962)

# Light switch panel left of the wheel: four backlit buttons in piano black.
box('Light switch panel', (-.585, -.536, -.966), (.120, .052, .010), piano, .006, -5)
for i, (bx, by) in enumerate(((-.611, -.524), (-.559, -.524), (-.611, -.548), (-.559, -.548))):
    box('Light switch', (bx, by, -.960), (.040, .019, .006), rubber, .003, -5)
    box('Light switch icon', (bx, by, -.9565), (.012, .003, .001), icon, 0, -5)

# ---------------------------------------------------------------------------
# Windshield, pillars and doors; the right side is widened by RIGHT_WIDEN.
# Keep the glass object names: the game shades
# WindshieldGlass, LeftDoorGlass and RightDoorGlass with its own refraction.
# A low, steeply raked screen: the base sits far out over the dash and the
# top comes back over the driver's head, so the roof line stays low.
GLASS_BASE = (1.40, -.608, -1.45)
GLASS_TOP = (.84, .330, -.49)


def glass_station(t):
    x, y, z = (a+(b-a)*t for a, b in zip(GLASS_BASE, GLASS_TOP))
    # Slight convex curve along the rake, like a real laminated screen.
    return (x+.03*sin(t*3.1416), y, z-.045*sin(t*3.1416))


windshield = [
    [(side * x + (RIGHT_WIDEN if side > 0 else 0),y,z) for side in (-1,1)]
    for x,y,z in (glass_station(i/4) for i in range(5))
]
columns = 11
vertices = []
for left, right in windshield:
    for col in range(columns):
        u = col/(columns-1)
        x,y,z = (a+(b-a)*u for a,b in zip(left,right))
        vertices.append(coords(x,y,z-.085*4*u*(1-u)))
glass_faces = [(i,i+1,i+columns+1,i+columns)
               for i in range(columns*(len(windshield)-1)) if i % columns != columns-1]
mesh = bpy.data.meshes.new('Curved windshield')
mesh.from_pydata(vertices, [], glass_faces)
uv = mesh.uv_layers.new(name='Glass UV')
for poly in mesh.polygons:
    poly.use_smooth = True
    for i in poly.loop_indices:
        vertex = mesh.loops[i].vertex_index
        uv.data[i].uv = ((vertex%columns)/(columns-1), (vertex//columns)/(len(windshield)-1))
glass = bpy.data.objects.new('WindshieldGlass', mesh)
bpy.context.collection.objects.link(glass)
finish(glass,'WindshieldGlass',glazing,shell)

for column,side in enumerate((-1,1)):
    points = [row[column] for row in windshield]
    verts = []
    for i,(x,y,z) in enumerate(points):
        half_width = [.061,.051,.043,.042,.056][i]
        verts.extend([coords(x-half_width*side,y,z+.008),
                      coords(x+half_width*side,y,z+.024)])
    mesh = bpy.data.meshes.new('Tapered pillar')
    faces = [(2*i,2*i+1,2*i+3,2*i+2) for i in range(len(points)-1)]
    mesh.from_pydata(verts, [], [face[::-1] for face in faces] if side>0 else faces)
    pillar = bpy.data.objects.new('Pillar', mesh)
    bpy.context.collection.objects.link(pillar)
    finish(pillar,'Windshield pillar',pillar_trim,shell)
    solid = pillar.modifiers.new('Molded thickness','SOLIDIFY')
    solid.thickness=.031
    roundover = pillar.modifiers.new('Soft edge','BEVEL')
    roundover.width=.009
    roundover.segments=1 if LOW else 3
    x = points[0][0]
    box('Door upper trim', (x,-.61,-.72), (.23,.15,1.1), carbon, .043)
    pipe('Door ambient strip', [(x-side*.10,-.578,-.19),(x-side*.105,-.552,-.66),(x-side*.145,-.518,-1.08)],
         .0035, ambient_accent, smooth_path=True)


def close_panel(name, points, mat, thickness):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([coords(*p) for p in points], [], [tuple(range(len(points)))])
    panel = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(panel)
    finish(panel, name, mat, shell)
    solidify = panel.modifiers.new('Solid trim', 'SOLIDIFY')
    solidify.thickness = thickness
    bevel = panel.modifiers.new('Soft edge', 'BEVEL')
    bevel.width = thickness*.34
    bevel.segments = 1 if LOW else 3


def side_pane(name, points):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([coords(*p) for p in points], [], [(0, 1, 3), (1, 2, 3)])
    uv = mesh.uv_layers.new(name='Glass UV')
    pattern = [(0, 0), (0, 1), (1, 1), (1, 0)]
    for poly in mesh.polygons:
        poly.use_smooth = True
        for i in poly.loop_indices:
            uv.data[i].uv = pattern[mesh.loops[i].vertex_index]
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    finish(obj, name, glazing, shell)


front_roof = [row for row in windshield[-1]]
rear_roof = []
for column, side in enumerate((-1, 1)):
    label = 'Left' if side < 0 else 'Right'
    lower_front, upper_front = windshield[0][column], front_roof[column]
    upper_rear = (upper_front[0]+side*.10,.375,.46)
    lower_rear = (lower_front[0]+side*.076,-.505,.48)
    belt_x=lower_front[0]-side*.077
    # Brushed aluminum door pull.
    pipe(label+' door pull strap', [(belt_x-side*.02,-.66,-.95),(belt_x-side*.07,-.73,-.80),
         (belt_x-side*.02,-.66,-.62)], .009, aluminum, smooth_path=True)
    rear_roof.append(upper_rear)
    outline = [lower_front,upper_front,upper_rear,lower_rear]
    side_pane(label+'DoorGlass', outline)
    pipe(label+' window upper seal', [upper_front,upper_rear], .024, window_seal)
    pipe(label+' window sill', [lower_front,lower_rear], .025, window_seal)
    pipe(label+' window rear seal', [upper_rear,lower_rear], .041, pillar_trim)
    close_panel(label+' door card', [
        lower_front, lower_rear, (lower_rear[0],-.84,.48),
        (lower_front[0],-.89,-1.34),
    ], leather, .045)

header = []
for col in range(columns):
    u=col/(columns-1)
    x=front_roof[0][0]+(front_roof[1][0]-front_roof[0][0])*u
    y=front_roof[0][1]+(front_roof[1][1]-front_roof[0][1])*u
    z=front_roof[0][2]+(front_roof[1][2]-front_roof[0][2])*u
    header.append((x,y,z-.085*4*u*(1-u)))
close_panel('Full headliner', header+[rear_roof[1],rear_roof[0]],headliner,.046)
pipe('Padded windshield header', header, .031, pillar_trim, sides=3)


# ---------------------------------------------------------------------------
# Freestanding widescreen driver display in a slim piano-black frame, with a
# low leather cowl behind it. DriverDisplay keeps its name: the game mounts
# the live cluster canvas on it.
box('Cluster cowl', (-.243,-.452,-1.16), (.48,.19,.30), dash_leather, .050)
box('Cluster frame', (-.243,-.420,-1.006), (.396,.170,.016), piano, .010, 4)
pipe('Cluster frame chrome', [(-.443,-.334,-.999),(-.043,-.334,-.999)], .0016, chrome, sides=1)
driver_screen = empty('DriverDisplay', (-.243,-.420,-.997), shell)
driver_screen.rotation_euler.x = radians(4)

# Portrait center touchscreen leaning toward the driver, with a physical
# button bar along its top edge: climate, hazard lights, defrost, volume.
SCREEN = (.470, -.505, -.935)
box('Center screen case', (SCREEN[0], SCREEN[1], SCREEN[2]-.014), (.244, .344, .022), piano, .012, -14)
box('Screen stand', (SCREEN[0], -.66, -1.00), (.12, .20, .10), piano, .030, -14)
console_screen = empty('ConsoleDisplay', (SCREEN[0], SCREEN[1], SCREEN[2]-.002), shell)
console_screen.rotation_euler.x = radians(-14)
bar_y, bar_z = -.318, -.978
box('Button bar', (SCREEN[0], bar_y, bar_z), (.244, .030, .040), piano, .008, -14)
pipe('Button bar chrome', [(SCREEN[0]-.12, bar_y-.0155, bar_z+.018),
     (SCREEN[0]+.12, bar_y-.0155, bar_z+.018)], .0014, chrome, sides=1)
for i, offset in enumerate((-.095, -.060, -.025, .025, .060, .095)):
    box('Climate key', (SCREEN[0]+offset, bar_y, bar_z+.017), (.030, .016, .006), rubber, .003, -14)
    box('Climate key icon', (SCREEN[0]+offset, bar_y, bar_z+.0205), (.010, .003, .001), icon, 0, -14)
box('Hazard button', (SCREEN[0], bar_y, bar_z+.019), (.020, .018, .008), piano, .004, -14)
box('Hazard triangle', (SCREEN[0], bar_y, bar_z+.0235), (.011, .009, .001), hazard, 0, -14)
cylinder('Volume roller', (SCREEN[0]+.132, bar_y, bar_z+.010), .011, .024, aluminum, vertices=20)

# ---------------------------------------------------------------------------
# Sport steering wheel: round top, flat bottom, nappa rim with microfiber
# grips, twin spokes with touch-control pads, two drive-mode dials, aluminum
# paddles and a leather airbag cover.
RIM = .215
BOTTOM = -.168


def smooth_max(a, b, k=60):
    return log(exp(k*a)+exp(k*b))/k


def rim_point(a, lift=0):
    x, y = RIM*cos(a), RIM*sin(a)
    return (x, smooth_max(y, BOTTOM), .006+.016*sin(a)+lift)


rim = [rim_point(i*tau/96) for i in range(96)]
pipe('Wheel rim', rim, .022, leather, wheel, closed=True, sides=4)
for side in (-1, 1):
    grip = [rim_point(radians(a)) for a in range(-30, 34, 3)]
    grip = [(side*abs(x), y, z) for x, y, z in grip]
    pipe('Microfiber grip', grip, .0236, alcantara, wheel, sides=4, smooth_path=True)
    for n in range(0 if LOW else 12):
        a = radians(-27+n*5)
        x, y, z = rim_point(a)
        x = side*abs(x)*.905
        pipe('Wheel stitching', [(x, y, z+.023), (x-side*.004, y+.006, z+.022)],
             .0012, thread, wheel, sides=0)
    # Twin spokes in piano black with chrome edges, a touch pad between them.
    for y0, y1 in ((.030, .045), (-.030, -.028)):
        pipe('Wheel spoke', [(side*.060, y0, .022), (side*.200, y1, .010)], .010, piano, wheel, sides=2)
        pipe('Spoke chrome', [(side*.070, y0+.011*(1 if y0 > 0 else -1), .028),
             (side*.195, y1+.011*(1 if y0 > 0 else -1), .016)], .0018, chrome, wheel, sides=1)
    box('Touch pad', (side*.130, .006, .026), (.074, .046, .007), piano, .008, parent=wheel)
    for row in range(3):
        box('Touch pad icon', (side*.130, .022-row*.016, .0305), (.016-row*.004, .003, .001),
            icon, 0, parent=wheel)
    # Drive-mode dial with a small lit display, hanging below each spoke.
    cylinder('Drive dial ring', (side*.118, -.078, .020), .024, .016, aluminum, wheel, vertices=28)
    cylinder('Drive dial face', (side*.118, -.078, .029), .018, .004, piano, wheel, vertices=24)
    box('Drive dial display', (side*.118, -.078, .0315), (.016, .008, .001),
        hazard if side < 0 else ambient, 0, parent=wheel)
    pipe('Dial stem', [(side*.080, -.032, .018), (side*.110, -.060, .018)], .007, piano, wheel, sides=1)
    # Carbon shift paddles sit behind the rim and turn with the wheel.
    box('Paddle shifter', (side*.172, .020, -.030), (.036, .080, .005), carbon, .004, parent=wheel)
box('Lower spoke', (0, -.100, .016), (.056, .100, .012), piano, .006, parent=wheel)
box('Lower spoke insert', (0, -.104, .0225), (.018, .074, .002), aluminum, .0008, parent=wheel)
box('Airbag cover', (0, -.004, .030), (.114, .092, .034), leather, .016, parent=wheel)
box('Airbag badge', (0, .006, .048), (.030, .016, .003), chrome, .004, parent=wheel)
cylinder('Column shroud', (0, 0, -.15), .048, .20, leather, wheel_base)
# Indicator stalk on the left, gear selector stalk on the right.
pipe('Indicator stalk', [(-.040, .015, -.080), (-.175, -.004, -.070)], .007, piano, wheel_base, sides=2)
cylinder('Indicator tip', (-.180, -.005, -.070), .010, .016, piano, wheel_base, vertices=16)
pipe('Gear selector stalk', [(.040, .022, -.085), (.150, .010, -.075)], .007, piano, wheel_base, sides=2)
box('Gear selector tip', (.157, .010, -.075), (.030, .016, .016), aluminum, .006, parent=wheel_base)

# ---------------------------------------------------------------------------
KEEP_SEPARATE = ('Glass',)
TEXTURED = {'Carbon fiber', 'Nappa leather', 'Soft dash leather'}


def join_for_export():
    """Batch static and rotating meshes separately by material."""
    batches = defaultdict(list)
    for obj in list(bpy.context.scene.objects):
        if obj.type in {'CURVE', 'MESH'} and not any(
                key in obj.name for key in KEEP_SEPARATE):
            batches[(obj.parent, obj.data.materials[0])].append(obj)
    for (parent, mat), objects in batches.items():
        bpy.ops.object.select_all(action='DESELECT')
        for obj in objects:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = objects[0]
        bpy.ops.object.convert(target='MESH')
        mesh_objects = bpy.context.selected_objects
        bpy.context.view_layer.objects.active = mesh_objects[0]
        if len(mesh_objects)>1:
            bpy.ops.object.join()
        joined = bpy.context.object
        joined.name = f'{parent.name} – {mat.name}'
        if mat.name in TEXTURED:
            # Even texel density for the carbon weave and leather grain maps.
            bpy.ops.object.mode_set(mode='EDIT')
            bpy.ops.mesh.select_all(action='SELECT')
            bpy.ops.uv.cube_project(cube_size=.12)
            bpy.ops.object.mode_set(mode='OBJECT')


def add_preview():
    bpy.ops.object.camera_add(location=coords(0, 0, .14), rotation=(radians(90), 0, 0))
    camera = bpy.context.object
    camera.name = 'Driver view preview'
    camera.data.sensor_fit = 'VERTICAL'
    camera.data.angle_y = radians(64)
    scene = bpy.context.scene
    scene.camera = camera
    scene.render.resolution_x = 1200
    scene.render.resolution_y = 750
    lights = []
    for name, pos, energy, size, color in [
        ('Soft windshield light', (-.52,.72,-.34), 120, 1.2, (.70,.78,1)),
        ('Cyan side light', (1,.28,-.55), 36, .8, (.45,.80,1)),
    ]:
        bpy.ops.object.light_add(type='AREA', location=coords(*pos))
        obj = bpy.context.object
        obj.name = name
        obj.data.energy = energy
        obj.data.size = size
        obj.data.color = color
        obj.rotation_euler = (Vector(coords(.25,-.5,-1.1))-obj.location).to_track_quat('-Z', 'Y').to_euler()
        lights.append(obj)
    bpy.ops.object.select_all(action='DESELECT')
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == 'VIEW_3D':
                area.spaces.active.region_3d.view_perspective = 'CAMERA'
    return [camera,*lights]


preview = add_preview()
bpy.context.preferences.filepaths.save_version = 0
if not LOW:
    bpy.ops.wm.save_as_mainfile(filepath=str(ART/'cockpit.blend'), compress=True)
for obj in preview:
    bpy.data.objects.remove(obj, do_unlink=True)
join_for_export()
bpy.ops.export_scene.gltf(filepath=str(ART.parent/'assets'/('cockpit-low.glb' if LOW else 'cockpit.glb')),
                          export_format='GLB')
