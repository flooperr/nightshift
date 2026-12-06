"""Build Nightshift's CLE 53-inspired cockpit in camera-local meters."""
from collections import defaultdict
from math import cos, sin, tau, radians
from pathlib import Path

import bpy
from mathutils import Vector

ART = Path(__file__).resolve().parent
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


leather = material('Cabin leather', (.009, .010, .013), .56)
wheel_leather = material('Wheel leather', (.022, .027, .036), .57)
pillar_trim = material('Windshield trim', (.020, .025, .032), .79)
headliner = material('Black headliner', (.012, .017, .023), .94)
window_seal = material('Window seals', (.031, .039, .049), .63)
glazing = material('Windshield glazing', (.27, .38, .51), .11)
suede = material('Microfiber grip', (.034, .038, .049), .86)
soft = material('Soft touch dash', (.026, .032, .044), .72)
lower = material('Lower dash', (.012, .017, .026), .68)
carbon = material('Satin carbon trim', (.033, .042, .059), .29, .27)
silver = material('Brushed dark aluminum', (.23, .27, .32), .36, .7)
buttons = material('Black glass', (.013, .019, .028), .23, .18)
rubber = material('Switch rubber', (.024, .031, .041), .58)
light = material('Cabin ambient strip', (.016, .105, .152), .34, glow=1.6)
thread = material('Burgundy stitch', (.23, .041, .058), .78)
edge = material('Graphite accent', (.088, .103, .126), .34, .45)
inset = material('Recessed trim', (.010, .014, .021), .62)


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


def box(name, pos, dims, mat, bevel=.012, angle=0, parent=shell):
    bpy.ops.mesh.primitive_cube_add(size=1, location=coords(*pos))
    obj = bpy.context.object
    obj.dimensions = (dims[0], dims[2], dims[1])
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.rotation_euler.x = radians(angle)
    if bevel:
        mod = obj.modifiers.new('Soft edges', 'BEVEL')
        mod.width = bevel
        mod.segments = 3
        mod = obj.modifiers.new('Corner normals', 'WEIGHTED_NORMAL')
        mod.keep_sharp = True
    return finish(obj, name, mat, parent)


def cylinder(name, pos, radius, depth, mat, parent=shell):
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=radius, depth=depth,
                                       location=coords(*pos), rotation=(radians(90), 0, 0))
    obj = bpy.context.object
    for face in obj.data.polygons:
        face.use_smooth = len(face.vertices) == 4
    mod = obj.modifiers.new('Machined lip', 'BEVEL')
    mod.width = .002
    mod.segments = 2
    mod = obj.modifiers.new('Corner normals', 'WEIGHTED_NORMAL')
    mod.keep_sharp = True
    return finish(obj, name, mat, parent)


def pipe(name, points, radius, mat, parent=shell, closed=False, sides=2, smooth_path=False):
    data = bpy.data.curves.new(name, 'CURVE')
    data.dimensions = '3D'
    data.bevel_depth = radius
    data.bevel_resolution = sides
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


# Car-wide cabin surfaces and contrast stitching along the dash and doors.
box('Windshield shelf', (.60, -.551, -1.53), (3.12, .264, .69), soft, .092, -5)
box('Padded instrument panel', (.57, -.612, -1.26), (3.18, .31, .53), leather, .074, -5)
box('Lower panel', (.62, -.828, -1.16), (3.27, .31, .54), lower, .074)
box('Contrast trim', (.61, -.525, -1.005), (2.79, .091, .037), carbon, .016)
box('Console bridge', (.44, -.825, -.975), (.41, .44, .36), lower, .105, -21)
box('Passenger trim', (1.25, -.592, -1.003), (1.24, .065, .018), carbon, .012)
box('Passenger glovebox', (1.40, -.726, -.934), (1.16, .197, .078), lower, .041)
box('Passenger glovebox latch', (1.37, -.700, -.891), (.18, .014, .012), edge, .004)
box('Passenger trim recess', (1.28, -.588, -.986), (1.20, .050, .020), inset, .011)
box('Satin dash inlay', (1.28, -.589, -.973), (1.14, .024, .012), edge, .006)
pipe('Passenger upper dash piping', [(.77,-.522,-1.016),(1.13,-.515,-1.026),
     (1.49,-.505,-1.055),(1.79,-.499,-1.104)], .0024, edge, smooth_path=True)
box('Passenger dash end', (1.93, -.572, -1.20), (.52, .289, .65), leather, .088, -8)
box('Driver dash end', (-1.19, -.620, -1.30), (.58, .255, .67), leather, .068, -5)
pipe('Dashboard light blade', [(-.97,-.515,-1.09),(-.76,-.535,-1.002),(-.39,-.558,-.988),
     (.12,-.562,-.984),(.87,-.558,-.987),(1.29,-.539,-1.022),(1.70,-.511,-1.04),(1.94,-.505,-1.08)],
     .0045, light, smooth_path=True)
pipe('Dash lower seam', [(-.98,-.567,-1.10),(-.69,-.59,-.995),(.0,-.611,-.978),
     (.94,-.609,-.989),(1.50,-.579,-1.03),(1.93,-.56,-1.09)], .0023, silver, smooth_path=True)
# One continuous windshield opening. The padded, tapered trim follows the
# glass perimeter and connects to the dashboard and roof at both ends.
# Center the aperture on the cockpit camera. Mirror each station so both
# pillars have the same rake and width, while the dash stays driver-focused.
windshield = [
    [(side * x,y,z) for side in (-1,1)]
    for x,y,z in [
        (1.43,-.608,-1.39),
        (1.31,-.30,-1.30),
        (1.18,.04,-1.18),
        (1.055,.297,-1.035),
        (.945,.502,-.91),
    ]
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
    roundover.segments=3
    x = points[0][0]
    box('Door upper trim', (x,-.61,-.72), (.23,.15,1.1), leather, .043)
    pipe('Door ambient strip', [(x-side*.10,-.578,-.19),(x-side*.105,-.552,-.66),(x-side*.145,-.518,-1.08)],
         .0045, light, smooth_path=True)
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
    bevel.segments = 3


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
    upper_rear = (upper_front[0]+side*.084,.553,.46)
    lower_rear = (lower_front[0]+side*.076,-.505,.48)
    belt_x=lower_front[0]-side*.077
    box(label+' padded door pull', (belt_x,-.698,-.56), (.105,.074,.44), soft, .027)
    box(label+' door handle pocket', (belt_x-side*.053,-.644,-.76), (.029,.047,.192), inset, .012)
    pipe(label+' satin door release', [(belt_x-side*.064,-.644,-.833),
         (belt_x-side*.069,-.634,-.780),(belt_x-side*.064,-.643,-.708)], .0065, edge, sides=2)
    for n in range(15):
        z = -.83+n*.019
        pipe(label+' armrest stitching', [(belt_x-side*.052,-.657,z),
             (belt_x-side*.052,-.657,z+.009)], .00095, thread, sides=0)
    if side > 0:
        box('Passenger door armrest', (1.43,-.671,-.52), (.28,.103,.91), soft, .033)
        pipe('Passenger door light', [(1.32,-.587,-1.16),(1.43,-.563,-.66),(1.50,-.542,.14)],
             .0038, light, smooth_path=True)
    rear_roof.append(upper_rear)
    outline = [lower_front,upper_front,upper_rear,lower_rear]
    side_pane(label+'DoorGlass', outline)
    pipe(label+' window upper seal', [upper_front,upper_rear], .024, window_seal)
    pipe(label+' window sill', [lower_front,lower_rear], .025, window_seal)
    pipe(label+' window rear seal', [upper_rear,lower_rear], .041, pillar_trim)
    # The beltline closes the space between the side glass and the door below it.
    close_panel(label+' interior door', [
        lower_front, lower_rear, (lower_rear[0],-.84,.48),
        (lower_front[0],-.89,-1.34),
    ], leather, .045)

# The closed headliner shares the front and side window edges.
header = []
for col in range(columns):
    u=col/(columns-1)
    x=front_roof[0][0]+(front_roof[1][0]-front_roof[0][0])*u
    y=front_roof[0][1]+(front_roof[1][1]-front_roof[0][1])*u
    z=front_roof[0][2]+(front_roof[1][2]-front_roof[0][2])*u
    header.append((x,y,z-.085*4*u*(1-u)))
close_panel('Full headliner', header+[rear_roof[1],rear_roof[0]],headliner,.046)
pipe('Padded windshield header', header, .031, pillar_trim, sides=3)
for n in range(72):
    x = -.81+n*.027
    z = -1.037-.09*(x-.17)**2
    pipe('Dash stitching', [(x,-.472,z),(x+.012,-.474,z+.001)], .00115, thread, sides=0)

# Freestanding instrument display and the driver-oriented portrait screen.
box('Molded instrument brow', (-.246,-.431,-1.175), (.635,.245,.310), soft, .064)
box('Recessed cluster surround', (-.246,-.409,-1.022), (.463,.203,.029), inset, .025, 3)
box('Cluster gasket', (-.246,-.409,-1.001), (.427,.182,.012), edge, .015, 3)
driver_screen = empty('DriverDisplay', (-.246,-.409,-.993), shell)
driver_screen.rotation_euler.x = radians(3)
box('Portrait console case', (.437,-.586,-.891), (.331,.468,.072), lower, .033, -20)
box('Portrait console frame', (.437,-.576,-.854), (.308,.439,.029), edge, .028, -20)
box('Console control bezel', (.437,-.803,-.786), (.305,.051,.025), inset, .013, -20)
for i in range(5):
    box('Console key', (.437+(i-2)*.044,-.798,-.770), (.034,.019,.009), buttons, .005, -20)
box('Console center marker', (.437,-.797,-.762), (.010,.002,.002), thread, .00065, -20)
console_screen = empty('ConsoleDisplay', (.437,-.571,-.829), shell)
console_screen.rotation_euler.x = radians(-20)

# Extend the upper rim to frame the instrument display from the driver's seat.
def wheel_height(angle):
    height=sin(angle)
    return .219*height+.03*max(0,height)


rim = []
for i in range(72):
    a = i*tau/72
    x, y = .231*cos(a), wheel_height(a)
    rim.append((x, max(y,-.176), .006+.022*sin(a)))
pipe('Flat-bottom wheel rim', rim, .027, wheel_leather, wheel, closed=True, sides=4)
for side in (-1, 1):
    grip = [(side*.231*cos(a), wheel_height(a), .008+.022*sin(a))
            for a in [radians(-37+i*3.1) for i in range(26)]]
    pipe('Microfiber wheel grip', grip, .0284, suede, wheel, sides=4)
    for n in range(19):
        a = radians(-34+n*4)
        x, y = side*.218*cos(a), wheel_height(a)*.945
        pipe('Wheel stitching', [(x,y,.030+.022*sin(a)),(x-side*.004,y+.006,.029+.022*sin(a))],
             .0012, thread, wheel, sides=0)
    pipe('Upper spoke', [(side*.056,.04,.015),(side*.139,.043,.012),(side*.209,.075,.01)],
         .015, silver, wheel, smooth_path=True)
    pipe('Lower spoke', [(side*.051,-.033,.014),(side*.149,-.005,.018),(side*.21,.028,.01)],
         .013, silver, wheel, smooth_path=True)
    box('Steering switch pod', (side*.147,.037,.029), (.102,.058,.029), buttons, .012, parent=wheel)
    for n in range(3):
        box('Switch key', (side*.152+(n-1)*.025,.039,.046), (.017,.021,.007),
            rubber, .004, parent=wheel)
    cylinder('Drive mode selector', (side*.121,-.09,.021), .024, .027, silver, wheel)
    cylinder('Selector face', (side*.121,-.09,.037), .018, .008, buttons, wheel)
    box('Selector indicator', (side*.121,-.09,.044), (.023,.003,.004), light, .001, parent=wheel)
    box('Paddle shifter', (side*.185,.061,-.061), (.034,.158,.019), silver, .007)
# Parent stationary paddles to the column rather than spinning them with the rim.
for obj in list(shell.children):
    if obj.name.startswith('Paddle shifter'):
        obj.parent = wheel_base
pipe('Lower spoke', [(0,-.039,.011),(0,-.133,.004),(0,-.179,-.004)], .022, silver, wheel)
cylinder('Leather horn pad', (0,-.013,.042), .066, .064, soft, wheel)
cylinder('Horn pad inset', (0,-.013,.078), .036, .007, carbon, wheel)
for i, size in enumerate((.014,.011,.008)):
    box('Horn pad detail', ((i-1)*.013,-.015,.084), (size,.005,.004), silver, .0014,
        parent=wheel)
for side in (-1,1):
    box('Lower spoke accent', (side*.013,-.134,.025), (.005,.039,.006), edge, .002,
        parent=wheel)


def join_for_export():
    """Batch static and rotating meshes separately by material."""
    batches = defaultdict(list)
    for obj in list(bpy.context.scene.objects):
        if obj.type in {'CURVE', 'MESH'} and not obj.name.endswith('Glass'):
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
        bpy.context.object.name = f'{parent.name} – {mat.name}'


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
        ('Soft windshield light', (-.52,.72,-.34), 120, 1.2, (.53,.70,1)),
        ('Warm side light', (1,.28,-.55), 42, .8, (1,.66,.48)),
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
bpy.ops.wm.save_as_mainfile(filepath=str(ART/'cockpit.blend'), compress=True)
for obj in preview:
    bpy.data.objects.remove(obj, do_unlink=True)
join_for_export()
bpy.ops.export_scene.gltf(filepath=str(ART.parent/'assets'/'cockpit.glb'), export_format='GLB')
