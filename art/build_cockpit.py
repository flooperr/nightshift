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
chrome = material('Chrome', (.80, .81, .83), .16, .86)
aluminum = material('Brushed aluminum', (.45, .47, .51), .30, .72)
alcantara = material('Microfiber', (.040, .041, .046), .96)
headliner = material('Black headliner', (.030, .031, .035), .94)
pillar_trim = material('Windshield trim', (.034, .037, .043), .79)
window_seal = material('Window seals', (.031, .035, .042), .63)
glazing = material('Windshield glazing', (.27, .38, .51), .11)
rubber = material('Switch rubber', (.030, .032, .037), .58)
thread = material('Red stitch', (.46, .039, .025), .78)
# Two ambient-light colors: the game can retint both at load time.
ambient = material('Ambient light', (.011, .18, 1.0), .34, glow=2.6)
ambient_accent = material('Ambient accent', (.061, .020, .58), .34, glow=2.6)
icon = material('Button icon', (.78, .84, .90), .4, glow=.65)
bordeaux = material('Bordeaux leather', (.219,.009,.015), .53)
hazard = material('Hazard red', (.90, .06, .05), .35, glow=1.0)


def empty(name, position, parent=None):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    obj.location = coords(*position)
    return obj


shell = empty('CabinShell', (0, 0, 0))
wheel_base = empty('SteeringColumn', (-.172, -.455, -.741))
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
        data.resolution_u = 2 if LOW else 5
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
# the right pillar and door sit RIGHT_WIDEN farther out.
RIGHT_WIDEN = .65


# Sweep the dashboard in transverse sections. The fascia rolls toward the
# driver at the doors, dips at the center stack and rises over the instruments.
def surface(name, rows, mat, parent=shell, invert=False, smooth=True):
    count = len(rows[0])
    faces = []
    for r in range(len(rows)-1):
        for j in range(count-1):
            i = r*count+j
            face = (i, i+1, i+1+count, i+count)
            faces.append(face[::-1] if invert else face)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([coords(*p) for row in rows for p in row], [], faces)
    for poly in mesh.polygons:
        poly.use_smooth = smooth
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return finish(obj, name, mat, parent)


def cross_section(x, height, depth):
    wing = min(1, max(0, (abs(x-.31)-.44)/.94))
    shoulder = exp(-((x+.16)/.31)**4)
    valley = exp(-((x-.36)/.34)**2)
    # Roll the end caps inboard and down to meet the window sills.
    end = max(0, abs(x-.326)-.995)/.265
    return (x, height+.046*wing**2+.032*shoulder-.014*valley-.101*end**2,
            depth+.152*wing**2-.028*shoulder-.025*valley+.25*end**2)


steps = 36 if LOW else 88
stations = [-.932+2.516*i/steps for i in range(steps+1)]


def sweep(name, profile, mat):
    surface(name, [[cross_section(x,y,z) for y,z in profile] for x in stations], mat)


def welt(name, y, z, radius, mat):
    pipe(name, [cross_section(x,y,z) for x in stations], radius, mat, sides=0 if LOW else 1)


sweep('Dash roll', [(-.471,-1.77),(-.400,-1.41),(-.374,-1.23),(-.368,-1.153),
                    (-.371,-1.110),(-.380,-1.076),(-.392,-1.058),(-.406,-1.056),
                    (-.415,-1.068)], dash_leather)
sweep('Undercut', [(-.411,-1.058),(-.421,-1.088),(-.446,-1.073)], piano)
sweep('Wraparound twill', [(-.419,-1.079),(-.437,-1.055),(-.483,-1.032),
                           (-.545,-1.017),(-.564,-1.019),(-.572,-1.027)], carbon)
# The lower edge of the leather fascia terminates over open footwells.
# A separate floor and firewall prevent the outside road showing through.
sweep('Knee bolster',[(-.562,-1.030),(-.589,-1.06),(-.63,-1.14),(-.64,-1.24)],leather)
box('Footwell firewall',(.21,-.945,-1.435),(2.50,.84,.13),headliner,.06)
box('Carpet',(.22,-1.155,-.65),(2.50,.075,1.65),headliner,.025)
for x in [-.217,.876]:
    box('Floor mat',(x,-1.103,-.92),(.681,.023,.79),rubber,.011)
    for side in [-1,1]:
        pipe('Overlocked border',[(x+side*.31,-1.089,z) for z in (-1.29,-.59)],.003,alcantara)
    for i in range(0 if LOW else 12):
        box('Carpet rib',(x+.038*(i-5.5),-1.089,-.851),(.012,.004,.36),headliner,.001)
    pipe('Footwell LED',[(x-.22,-.648,-1.197),(x+.22,-.648,-1.197)],.002,ambient_accent)
box('Glove compartment',(.99,-.677,-1.151),(1.014,.222,.214),leather,.052,-8)
pipe('Glove box shut line',[(.509,-.603,-1.031),(.94,-.604,-1.031),(1.43,-.574,-1.025)],.0025,piano)
box('Glove latch',(.89,-.641,-1.025),(.156,.028,.016),piano,.006)
box('Glove release',(.89,-.640,-1.013),(.098,.006,.008),aluminum,.002)
# Stamped pedals with rubber traction buttons and suspended arms.
for label,x,w,h,y,z in [('Foot rest',-.520,.115,.255,-.948,-1.154),
                        ('Brake',-.268,.156,.101,-.926,-1.071),
                        ('Throttle',-.068,.084,.199,-.971,-1.114)]:
    if label!='Foot rest':
        pipe(label+' lever',[(x,-.63,-1.235),(x,-.77,-1.213),(x,y,z-.017)],.017,rubber)
    box(label+' pad',(x,y,z),(w+.012,h+.012,.030),rubber,.012,-16)
    box(label+' face',(x,y+.005,z+.017),(w,h,.009),aluminum,.004,-16)
    rows=3 if label=='Brake' else 6
    cols=5 if label=='Brake' else 3
    for j in range(rows):
        dy=h*.79*(j/(rows-1)-.5)
        for i in range(cols):
            dx=w*.75*(i/(cols-1)-.5)
            box(label+' grip',(x+dx,y+.007+dy*.961,z+.023-dy*.276),
                (.013,.012,.005),rubber,0 if LOW else .002,-16)


welt('Upper piping',-.403,-1.055,.0025,leather)
welt('Ambient diffuser',-.416,-1.061,.005,ambient_accent)
welt('Light guide',-.415,-1.056,.0023,ambient)
welt('Fascia lower return',-.568,-1.019,.005,aluminum)
welt('Trim highlight',-.566,-1.014,.0015,chrome)
welt('Footwell illumination',-.579,-1.027,.002,ambient_accent)
welt('Glovebox seam',-.625,-1.054,.0018,piano)
if not LOW:
    for y,z in [(-.376,-1.089),(-.379,-1.081)]:
        for j in range(121):
            x=-.9+.020*j
            pipe('Saddle thread', [cross_section(x,y,z),cross_section(x+.012,y,z)],
                 .00092,thread,sides=0)
    for j in range(4):
        welt('Defrost louver',-.383-.004*j,-1.292-.026*j,.005,piano)


def ring(name,x,y,z,radius,thickness,mat,parent=shell,n=48):
    count = min(n,20) if LOW else n
    pipe(name,[(x+radius*cos(tau*i/count),y+radius*sin(tau*i/count),z)
               for i in range(count)],thickness,mat,parent,closed=True,sides=0 if LOW else 1)


# Unbroken carbon insert. The ignition and headlight controls sit
# below the stitched upper roll. The center of the dash has no outlets.
cylinder('Ignition recess',(.085,-.503,-1.014),.030,.042,piano)
ring('Ignition bezel',.085,-.503,-.990,.024,.003,aluminum)
cylinder('Ignition',(.085,-.503,-.989),.019,.006,hazard)
for y,w in [(-.499,.018),(-.505,.012)]:
    box('Start inlay',(.085,y,-.985),(w,.002,.001),icon,0)
for j in range(3):
    x=-.625+j*.046
    box('Light switch',(x,-.513,-.956),(.044,.039,.03),piano,.005)
    ring('Backlit symbol',x,-.513,-.940,.006,.001,icon,n=12)
    box('Key chrome',(x,-.527,-.939),(.031,.003,.002),aluminum,0)
# Inlaid passenger-side performance script and satin trim.
for j in range(5):
    box('Speed inlay',(.782+j*.013,-.484,-1.026),(.008,.026,.004),aluminum,.001,roll=-25)
for i, word in enumerate(['A','M','G']):
    font=bpy.data.curves.new('Sport script','FONT')
    font.body=word
    font.size=.035
    font.shear=.24
    font.extrude=.0006
    letter=bpy.data.objects.new('Sport script',font)
    bpy.context.collection.objects.link(letter)
    letter.location=coords(.851+.029*i,-.496,-1.019+i*.005)
    letter.rotation_euler.x=radians(90)
    finish(letter,'Sport script',aluminum,shell)


# ---------------------------------------------------------------------------
# Windshield, pillars and doors; the right side is widened by RIGHT_WIDEN.
# Keep the glass object names: the game shades
# WindshieldGlass, LeftDoorGlass and RightDoorGlass with its own refraction.
# A low, steeply raked screen: the base sits far out over the dash and the
# top comes back over the driver's head, so the roof line stays low.
GLASS_BASE = (.936, -.47, -1.45)
GLASS_TOP = (.658, .282, -.51)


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
    # Tucked felt seam at the windshield edge, with the rubber seal above it.
    pipe('Pillar gasket',[(x-side*.040,y,z+.020) for x,y,z in points],
         .007,window_seal,sides=1)
    if not LOW:
        pipe('Pillar return',[(x+side*.033,y,z+.030) for x,y,z in points],
             .005,headliner,sides=2)
    x = points[0][0]
    # Tapering door caps, upholstered inserts and machined seat controls.
    edge=x-side*.111
    box('Corner infill',(x-side*.032,-.575,-1.25),(.204,.263,.436),dash_leather,.073)
    box('Side panel',(x,-.802,-.686),(.172,.713,1.68),leather,.059)
    box('Beltline',(x-side*.040,-.463,-.704),(.15,.115,1.513),dash_leather,.045)
    def along(y,z,inset=0):
        return (edge-side*inset,y,z)
    for label,dy,r,m in [('Door blade',0,.012,piano),('Ice blue edge',.009,.003,ambient),
                         ('Violet line',-.101,.003,ambient_accent)]:
        pipe(label,[along(y+dy,z,.018) for y,z in
             [(-.49,-1.41),(-.485,-1.13),(-.496,-.89),(-.55,-.47),(-.564,.13)]],r,m,smooth_path=True)
    box('Bordeaux door insert',along(-.598,-.739),(.027,.186,1.045),bordeaux,.012)
    box('Seat switch recess',along(-.583,-.955,.022),(.019,.109,.30),piano,.009)
    box('Seat base switch',along(-.604,-.954,.037),(.014,.020,.102),aluminum,.006)
    box('Seat back switch',along(-.577,-.891,.037),(.014,.074,.019),aluminum,.006,-19)
    for j in range(3):
        box('Memory preset',along(-.604,-1.076+j*.024,.038),(.012,.018,.019),chrome,.004)
    pipe('Handle surround',[along(-.586,-.786,.030),along(-.549,-.734,.065),
         along(-.557,-.592,.068),along(-.614,-.536,.034)],.012,aluminum,smooth_path=True)
    box('Elbow rest',along(-.745,-.640,.031),(.177,.115,.90),leather,.052,-7)
    box('Switch bank',along(-.663,-.872,.069),(.116,.027,.258),piano,.012,-7)
    for j in range(2):
        for i in range(2):
            box('Window rocker',along(-.648-j*.009,-.925+j*.073,.045+i*.043),(.032,.014,.054),rubber,.006,-7)
            box('Window edge',along(-.638-j*.009,-.947+j*.073,.045+i*.043),(.029,.004,.007),aluminum,.001)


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
# Recessed binnacle, short eyebrow and shadow gap around the digital cluster.
CX = -.218
box('Binnacle', (CX,-.421,-1.133), (.48,.218,.256), dash_leather, .053)
box('Instrument surround',(CX,-.404,-.996),(.421,.188,.042),aluminum,.018)
box('Cluster black mask',(CX,-.404,-.982),(.415,.182,.023),piano,.011)
driver_screen = empty('DriverDisplay', (CX,-.404,-.969), shell)
brow = [(CX+x, -.304-.067*(x/.23)**6,-.958-.041*(x/.23)**2)
        for x in [i*.0115 for i in range(-20,21)]]
pipe('Instrument hood',brow,.011,dash_leather)
pipe('Hood edge',[(x,y-.007,z+.006) for x,y,z in brow],.0018,aluminum,sides=0)

# Portrait display runs down into the tunnel. Tilted about the horizontal axis.
SCREEN = (.317,-.546,-.898)
box('Console bridge',(.317,-.673,-1.173),(.414,.56,.36),leather,.071,-21)
box('Polished perimeter',(.317,-.554,-.923),(.308,.364,.038),aluminum,.016,-21)
box('Center screen case',(.317,-.550,-.911),(.301,.357,.021),piano,.010,-21)
console_screen=empty('ConsoleDisplay', SCREEN, shell)
console_screen.rotation_euler.x=radians(-21)
for side in [-1,1]:
    x=.317+side*.162
    pipe('Console stitching rail',[(x,-.405,-.989),(x,-.484,-.946),
         (x+side*.011,-.715,-.836),(x+side*.048,-1.02,-.47)],.012,leather,smooth_path=True)
    pipe('Tunnel light guide',[(x,-.410,-.977),(x,-.484,-.930),
         (x+side*.011,-.715,-.82),(x+side*.048,-1.02,-.456)],.002,ambient_accent,smooth_path=True)
box('Haptic strip',(.317,-.713,-.828),(.292,.032,.024),piano,.006,-21)
for i in range(7):
    x=.317+(i-3)*.039
    if i==3:
        pipe('Hazard triangle',[(x-.008,-.718,-.814),(x,-.705,-.819),(x+.008,-.718,-.814)],
             .0016,hazard,closed=True)
    else:
        box('Key inlay',(x,-.712,-.815),(.013,.002,.002),icon,0)


# Continuous carbon center tunnel with sliding lid, handrest and twin seams.
box('Transmission tunnel',(.317,-.966,-.477),(.421,.387,1.106),leather,.064)
box('Covered storage',(.317,-.805,-.637),(.334,.098,.455),carbon,.040,-5)
box('Lid inset',(.317,-.751,-.614),(.292,.012,.322),piano,.005,-5)
box('Sliding lid',(.317,-.745,-.614),(.281,.011,.309),carbon,.005,-5)
box('Lid pull',(.317,-.729,-.700),(.159,.013,.022),aluminum,.006,-5)
box('Padded armrest',(.317,-.760,-.202),(.368,.166,.409),leather,.066)
for side in [-1,1]:
    xx=.317+side*.175
    for dx,mat,r in [(0,aluminum,.004),(.014,ambient_accent,.0025),(.027,leather,.013)]:
        pipe('Console edge',[(xx+side*dx,y,z) for y,z in [(-.678,-.839),(-.738,-.788),
             (-.770,-.53),(-.743,-.349),(-.697,-.24)]],r,mat,smooth_path=True)
    box('Seat cushion',(.317+.58*side,-.877,-.312),(.667,.206,.692),bordeaux,.086,-8)
    for d in [-1,1]:
        box('Seat bolster',(.317+.58*side+.276*d,-.809,-.307),(.149,.185,.728),leather,.068,-8)
    if not LOW:
        for j in range(7):
            box('Quilted bolster',(.317+.58*side+(j-3)*.058,-.779,-.325),(.056,.040,.516),bordeaux,.018,-8)


# ---------------------------------------------------------------------------
# Sport steering wheel: round top, flat bottom, nappa rim with microfiber
# grips, twin spokes with touch-control pads, two drive-mode dials, aluminum
# paddles and a leather airbag cover.
RIM = .218
BOTTOM = -.172


def rim_point(a):
    x,y = RIM*cos(a),RIM*sin(a)
    # A continuous tangent through the transition onto the flat bottom.
    y = log(exp(72*y)+exp(72*BOTTOM))/72
    return (x,y,.004+.011*sin(a))


def grip_section(a, phase, extra=0):
    # Palm bulges and sculpted thumb rests at ten and two o'clock.
    thumb = exp(-((sin(a)-.38)/.19)**2)
    palm = cos(a)**8
    radial = .021+.005*palm+.008*thumb+extra
    x,y,z=rim_point(a)
    nx,ny=cos(a),sin(a)
    if ny<-.70:
        nx*=max(.0,1-(abs(ny)-.70)*9)
        ny=-1
    normal=(nx*nx+ny*ny)**.5
    return (x+nx/normal*(radial*cos(phase)-thumb*.006),
            y+ny/normal*(radial*cos(phase)-thumb*.006),
            z+(.023+.004*palm+extra)*sin(phase))


for start,end,mat in [(-34,41,alcantara),(41,139,leather),(139,214,alcantara),(214,326,carbon)]:
    segments=18 if LOW else 46
    sides=10 if LOW else 22
    surface('Hand-formed rim',[[grip_section(radians(start+(end-start)*i/segments),tau*j/sides)
            for j in range(sides+1)] for i in range(segments+1)],mat,wheel,invert=True)
    pipe('Rim seam',[grip_section(radians(start),tau*j/sides,.0006)
         for j in range(sides)],.0013,piano,wheel,closed=True,sides=0)
    if not LOW:
        for deg in range(start+2,end-1,3):
            pipe('Rim cross stitch',[grip_section(radians(deg),2.46,.001),
                 grip_section(radians(deg+1.6),2.23,.001)],.0011,thread,wheel,sides=0)
for a in (88,92):
    pipe('Center marker edge',[grip_section(radians(a),tau*j/16,.0008)
         for j in range(16)],.001,thread,wheel,closed=True,sides=0)
surface('Twelve oclock stripe',[[grip_section(radians(a),tau*j/16,.0007)
        for j in range(17)] for a in (88,90,92)],thread,wheel,invert=True)


def spoke(name, points, depth, thickness, mat, bevel=.003):
    # Extrude a shaped face and bevel the perimeter for a narrow specular rim.
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata([coords(x,y,depth) for x,y in points],[],[tuple(range(len(points)))])
    if mesh.polygons[0].normal.y>0:
        mesh.flip_normals()
    obj=bpy.data.objects.new(name,mesh)
    bpy.context.collection.objects.link(obj)
    finish(obj,name,mat,wheel)
    obj.modifiers.new('Thickness','SOLIDIFY').thickness=thickness
    lip=obj.modifiers.new('Roundover','BEVEL')
    lip.width=bevel
    lip.segments=1 if LOW else 3
    obj.modifiers.new('Edge normals','WEIGHTED_NORMAL').keep_sharp=True


for side in [-1,1]:
    def mirror(points):
        return [(x*side,y) for x,y in points]
    # Two separate tapering spokes with a slender air gap between them.
    for edge in [[(.047,.034),(.204,.042),(.197,.010),(.048,-.002)],
                 [(.044,-.009),(.197,.004),(.187,-.027),(.050,-.045)]]:
        spoke('Spoke trim',mirror(edge),.028,.029,aluminum)
        spoke('Piano key',mirror([(x,.5*(edge[0][1]+edge[-1][1])+
              (y-.5*(edge[0][1]+edge[-1][1]))*.78) for x,y in edge]),.032,.010,piano)
    # Trackpad in a small metal bezel and paired backlit switches.
    box('Thumb control frame',(side*.146,.022,.034),(.026,.022,.004),aluminum,.002,parent=wheel)
    box('Thumb control',(side*.146,.022,.036),(.021,.018,.004),rubber,.002,parent=wheel)
    for x in (.092,.119,.171):
        px=side*x
        if x==.119:
            pipe('Return symbol',[(px+.004,.026,.034),(px-.002,.022,.034),
                 (px+.004,.018,.034)],.0012,icon,wheel,sides=0)
        else:
            ring('Thumb icon',px,.022,.034,.004,.0011,icon,wheel,n=10)
    box('Rocker switch',(side*.143,-.012,.035),(.029,.009,.007),aluminum,.003,parent=wheel)
    for x in (.094,.117,.172):
        box('Rocker icon',(side*x,-.014,.034),(.009,.002,.001),icon,0,parent=wheel)
    if not LOW:
        for i in range(-4,5):
            box('Rocker knurl',(side*.143+i*.0027,-.012,.039),(.001,.007,.0008),piano,0,parent=wheel)
    spoke('Shift paddle',mirror([(.132,-.049),(.155,-.061),(.177,-.005),
          (.162,.091),(.138,.100),(.145,.025)]),-.032,.010,aluminum)
    box('Paddle mark',(side*.153,.074,-.031),(.014,.003,.001),piano,0,parent=wheel)
    if side>0:
        box('Upshift mark',(.153,.074,-.031),(.003,.014,.001),piano,0,parent=wheel)
    spoke('Dial stem',mirror([(.074,-.023),(.134,-.014),(.129,-.080),(.101,-.082)]),.016,.018,piano)
    x,y=side*.118,-.077
    cylinder('Drive mode selector',(x,y,.022),.030,.028,aluminum,wheel)
    cylinder('Dial face',(x,y,.036),.026,.006,piano,wheel)
    ring('Mode light',x,y,.040,.022,.0016,hazard if side>0 else ambient,wheel)
    if side>0:
        pipe('Sport symbol',[(x+dx,y+dy,.040) for dx,dy in
             [(.008,.009),(-.005,.009),(-.009,.003),(.009,-.003),(.005,-.009),(-.008,-.009)]],
             .002,icon,wheel,sides=0)
    else:
        for i in range(3):
            box('Drive settings',(x-.007+i*.007,y,.040),(.003,.013+i*.003,.001),icon,0,parent=wheel,roll=-22)
    spoke('Lower fork',mirror([(.004,-.056),(.050,-.043),(.032,-.171),(.008,-.171)]),.015,.021,aluminum)
    spoke('Fork cutout',mirror([(.013,-.052),(.040,-.052),(.025,-.150),(.015,-.150)]),.018,.009,piano)


# Separate floating, round airbag with leather crown and faceted metal inlay.
cylinder('Horn pad base',(0,0,.029),.077,.037,piano,wheel,vertices=64)
ring('Horn pad bezel',0,0,.046,.073,.0032,aluminum,wheel)
count=28 if LOW else 72
profile=[(.071,.041),(.070,.051),(.068,.056),(.063,.060),(.055,.062),(.034,.064),(.001,.064)]
surface('Airbag', [[(r*cos(tau*i/count),r*sin(tau*i/count),z) for i in range(count+1)]
        for r,z in profile],leather,wheel)
ring('Airbag welt',0,0,.061,.059,.0011,rubber,wheel)
cylinder('Medallion',(0,.003,.064),.044,.002,piano,wheel,vertices=64)
ring('Badge surround',0,.003,.066,.042,.0025,chrome,wheel)
for i in range(3):
    a=tau*i/3
    def badge(x,y,z):
        return (x*cos(a)-y*sin(a),.003+x*sin(a)+y*cos(a),z)
    for side in [-1,1]:
        surface('Faceted emblem',[[badge(0,0,.072),badge(.005*side,.003,.066)],
                [badge(0,.041,.067),badge(.0005*side,.041,.066)]],
                chrome if side>0 else aluminum,wheel,invert=side<0,smooth=False)


cylinder('Column shroud', (0, 0, -.15), .048, .20, leather, wheel_base)
# Indicator stalk on the left, gear selector stalk on the right.
pipe('Indicator stalk', [(-.040, .015, -.080), (-.175, -.004, -.070)], .007, piano, wheel_base, sides=2)
cylinder('Indicator tip', (-.180, -.005, -.070), .010, .016, piano, wheel_base, vertices=16)
pipe('Gear selector stalk', [(.040, .022, -.085), (.150, .010, -.075)], .007, piano, wheel_base, sides=2)
box('Gear selector tip', (.157, .010, -.075), (.030, .016, .016), aluminum, .006, parent=wheel_base)

# ---------------------------------------------------------------------------
KEEP_SEPARATE = ('Glass',)
TEXTURED = {'Carbon fiber', 'Nappa leather', 'Soft dash leather', 'Microfiber'}


def join_for_export():
    """Batch static and rotating meshes separately by material."""
    batches = defaultdict(list)
    for obj in list(bpy.context.scene.objects):
        if obj.type in {'CURVE', 'MESH', 'FONT'} and not any(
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


def bake_contacts():
    """Bake short-range occlusion into vertex colors with no runtime pass.

    Keep the rotating wheel in its own light field so its shadow cannot
    get stuck to the dash when it turns. Exclude light guides and glass.
    """
    from math import sqrt
    from mathutils.bvhtree import BVHTree
    bpy.context.view_layer.update()
    for group in [shell, wheel]:
        parts = [o for o in group.children if o.type == 'MESH' and 'Glass' not in o.name]
        vertices = []
        faces = []
        for obj in parts:
            base = len(vertices)
            vertices.extend(obj.matrix_world @ v.co for v in obj.data.vertices)
            faces.extend(tuple(base+i for i in poly.vertices) for poly in obj.data.polygons)
        tree = BVHTree.FromPolygons(vertices, faces)
        samples = []
        for i in range(20):
            a = i*2.399963
            r = sqrt((i+.5)/20)
            samples.append(Vector((r*cos(a),r*sin(a),sqrt(1-r*r))))
        for obj in parts:
            if obj.active_material.name not in TEXTURED | {'Microfiber','Chrome','Brushed aluminum','Piano black'}:
                continue
            mesh = obj.data
            colors = mesh.color_attributes.new(name='Contact', type='BYTE_COLOR', domain='POINT')
            mat = obj.matrix_world
            normal_matrix = mat.to_3x3().inverted().transposed()
            for v in mesh.vertices:
                normal = (normal_matrix @ v.normal).normalized()
                point = mat @ v.co + normal*.0003
                orient = normal.to_track_quat('Z','Y')
                blocked = 0
                for direction in samples:
                    dist = tree.ray_cast(point, orient @ direction, .065)[3]
                    if dist is not None:
                        blocked += (1-dist/.065)**2
                light = max(.19, 1-1.05*blocked/len(samples))
                colors.data[v.index].color = (light,light,light,1)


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
if not LOW:
    bake_contacts()
bpy.ops.export_scene.gltf(filepath=str(ART.parent/'assets'/('cockpit-low.glb' if LOW else 'cockpit.glb')),
                          export_format='GLB', export_vertex_color='ACTIVE')
