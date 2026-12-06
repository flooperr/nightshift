"""Build Nightshift’s seven original vehicle bodies. Run: blender -b -t 2 -P art/build_cars.py."""
from pathlib import Path
from math import cos, sin, tau, pi
import bpy

OUT = Path(__file__).resolve().parents[1] / 'assets'
OUT.mkdir(exist_ok=True)
LOW = False  # set by make(): simpler bevels and cylinders for the low-detail models

def material(name, color, metal=0, rough=.4, emission=0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (*color, 1)
    shader.inputs['Metallic'].default_value = metal
    shader.inputs['Roughness'].default_value = rough
    if emission:
        shader.inputs['Emission Color'].default_value = (*color, 1)
        shader.inputs['Emission Strength'].default_value = emission
    return mat

def mesh(name, vertices, faces, mat, smooth=False):
    data = bpy.data.meshes.new(name)
    data.from_pydata(vertices, [], faces)
    data.update()
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    for face in data.polygons:
        face.use_smooth = smooth
    return obj

def skin(name, rings, mat, smooth=False):
    n = len(rings[0])
    faces = [tuple(reversed(range(n)))]
    for i in range(len(rings)-1):
        for j in range(n):
            k = (j+1) % n
            faces.append((i*n+j, i*n+k, (i+1)*n+k, (i+1)*n+j))
    faces.append(tuple(range((len(rings)-1)*n, len(rings)*n)))
    return mesh(name, sum(rings, []), faces, mat, smooth)

# Half of a body cross-section, bottom to top: (fraction of width, fraction of
# height). The tumblehome above the shoulder line (.72) rounds into the roof.
BODY_PROFILE = [(.80,0),(.94,.05),(.99,.16),(1.0,.45),(1.0,.72),
                (.985,.82),(.95,.91),(.88,.965),(.72,1.0),(.38,1.02)]


def body_ring(y, w, bottom, top):
    h = top-bottom
    left = [(-w*a, y, bottom+h*f) for a, f in BODY_PROFILE]
    right = [(w*a, y, bottom+h*f) for a, f in reversed(BODY_PROFILE)]
    return [(0,y,bottom)] + left + [(0,y,top+.016)] + right


def catmull(p0, p1, p2, p3, t):
    return tuple(.5*((2*b)+(-a+c)*t+(2*a-5*b+4*c-d)*t*t+(-a+3*b-3*c+d)*t*t*t)
                 for a, b, c, d in zip(p0, p1, p2, p3))


def smooth_sections(sections, steps=3):
    """Resample body stations along a Catmull-Rom curve for smooth panels."""
    padded = [sections[0]] + sections + [sections[-1]]
    out = []
    for i in range(1, len(padded)-2):
        for s in range(steps):
            out.append(catmull(*padded[i-1:i+3], s/steps))
    out.append(sections[-1])
    return out


def width_at(sections, y):
    for (y0, w0, *_), (y1, w1, *_) in zip(sections, sections[1:]):
        if y0 <= y <= y1:
            return w0+(w1-w0)*(y-y0)/(y1-y0)
    return sections[-1][1]


def pipe(name, points, radius, mat, sides=1):
    data = bpy.data.curves.new(name, 'CURVE')
    data.dimensions = '3D'
    data.bevel_depth = radius
    data.bevel_resolution = sides
    data.use_fill_caps = True
    spline = data.splines.new('POLY')
    spline.points.add(len(points)-1)
    for point, value in zip(spline.points, points):
        point.co = (*value, 1)
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    data.materials.append(mat)
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target='MESH')
    for face in obj.data.polygons:
        face.use_smooth = True
    return obj

def cabin_ring(y, w, low, high, taper):
    return [(-w,y,low),(-w*taper,y,high-.035),(-w*taper*.84,y,high),
            (w*taper*.84,y,high),(w*taper,y,high-.035),(w,y,low)]

def box(name, pos, scale, mat, radius=.03, angle=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=pos)
    obj = bpy.context.object
    obj.name = name
    obj.scale = scale
    obj.rotation_euler.z = angle
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    if radius:
        bevel = obj.modifiers.new('Rounded edges', 'BEVEL')
        bevel.width, bevel.segments = radius, (1 if LOW or radius <= .015 else 2)
    return obj

def tube(name, x, y, z, radius, depth, mat, axis='X', sides=24):
    rotation = (0, pi/2, 0) if axis == 'X' else (pi/2, 0, 0)
    bpy.ops.mesh.primitive_cylinder_add(vertices=max(8, sides//2) if LOW else sides, radius=radius, depth=depth,
                                        rotation=rotation, location=(x,y,z))
    obj = bpy.context.object
    obj.name = name
    obj.data.materials.append(mat)
    for f in obj.data.polygons:
        f.use_smooth = len(f.vertices)==4
    bevel = obj.modifiers.new('Edge', 'BEVEL')
    bevel.width = min(.044, depth*.4)
    bevel.segments = 1 if LOW else 2

def make(index, name, simple=False):
    global LOW
    LOW = simple
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    for mat in list(bpy.data.materials):
        if not mat.users:
            bpy.data.materials.remove(mat)
    paint = material('Paint', (.58,.65,.72), .48, .28)
    glass = material('Glass', (.029,.05,.078), .62, .19)
    rubber = material('Rubber', (.012,.014,.019), 0, .85)
    dark = material('Trim', (.027,.032,.044), .25, .42)
    metal = material('Alloy', (.38,.43,.52), .74, .29)
    tail = material('Tail', (.82,.018,.048), 0, .30, 1.35)
    lens = material('Lens', (.09,.015,.019), .18, .21)
    signal = material('Reflector', (.51,.093,.028), .20, .25)
    head = material('Head', (.64,.80,1), 0, .22, 2.0)
    plate = material('Plate', (.68,.72,.72), .15, .54)
    length = [2.27,2.37,2.46,2.12,2.45,2.50,2.49][index]
    width = [.99,.95,1.04,.91,.96,1.04,1.03][index]
    deck = [.69,.80,1.03,.77,.83,.94,.96][index]
    roof = [1.22,1.39,1.69,1.47,1.45,1.73,1.95][index]
    arch_y = [1.40,1.44,1.48,1.33,1.50,1.54,1.52][index]
    radius = [.34,.34,.38,.32,.34,.40,.35][index]
    sections = [(-length,.79,.27,deck-.09),(-length+.10,.93,.22,deck),
                (-1.70,1.01,.23,deck+.075),(-1.29,1.02,.23,deck+.09),
                (-.74,.97,.24,deck+.066),(.72,.94,.24,deck+.065),
                (1.22,1,.24,deck+.07),(1.72,1,.23,deck+.025),
                (length-.10,.89,.25,deck-.085),(length,.77,.31,deck-.15)]
    body = skin('Sculpted body', [body_ring(y,w*width,b,t) for y,w,b,t in smooth_sections(sections, 1 if simple else 3)],
                paint, smooth=True)
    # Cut wheel wells into the body, then bevel the fender and fascia edges.
    for x in (-width, width):
        for y in (-arch_y, arch_y):
            bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=radius+.054, depth=.69,
                                                location=(x,y,radius), rotation=(0,pi/2,0))
            cutter = bpy.context.object
            cut = body.modifiers.new('Wheel arch','BOOLEAN')
            cut.object, cut.operation = cutter, 'DIFFERENCE'
            bpy.context.view_layer.objects.active = body
            bpy.ops.object.modifier_apply(modifier=cut.name)
            bpy.data.objects.remove(cutter, do_unlink=True)
    bevel = body.modifiers.new('Body panel radii', 'BEVEL')
    bevel.width, bevel.segments = .026, (1 if LOW else 3)
    bevel.harden_normals = True
    normals = body.modifiers.new('Weighted paint normals', 'WEIGHTED_NORMAL')
    normals.keep_sharp = True
    rear_glass = [-1.58,-1.48,-2.05,-1.95,-2.22,-.82,-2.36][index]
    rear_roof = [-.76,-.91,-1.62,-1.57,-1.82,-.52,-2.24][index]
    front_roof = [.25,.25,.25,.33,.28,.50,.66][index]
    front_glass = [1.03,1.03,1.03,1.01,1.06,1.10,1.37][index]
    cabin_w = width*(.91 if index==6 else .80)
    glass_rings = [cabin_ring(rear_glass,cabin_w*.95,deck+.045,deck+.125,.92),
                   cabin_ring(rear_roof,cabin_w,deck+.059,roof-.034,.84),
                   cabin_ring((rear_roof+front_roof)*.5,cabin_w,deck+.058,roof,.82),
                   cabin_ring(front_roof,cabin_w*.96,deck+.058,roof-.029,.80),
                   cabin_ring(front_glass,cabin_w*.94,deck+.047,deck+.12,.94)]
    skin('Wraparound glazing', glass_rings, glass, smooth=True)
    # Window frames: painted A and C pillars, a blacked-out B pillar and a
    # trim strip along the beltline, so the greenhouse reads as windows.
    def on_glass(point, lift=.006):
        return (point[0]*1.025, point[1], point[2]+lift)
    for low, high in ((0, 1), (5, 4)):
        pipe('A pillar', [on_glass(glass_rings[4][low]), on_glass(glass_rings[3][high])], .030, paint)
        pipe('C pillar', [on_glass(glass_rings[1][high]), on_glass(glass_rings[0][low])], .036, paint)
        if simple:
            continue
        pipe('Beltline trim', [on_glass(ring[low], .004) for ring in reversed(glass_rings)], .017, dark)
        pipe('Roof edge trim', [on_glass(ring[high], -.004) for ring in reversed(glass_rings[1:4])], .014, dark)
        mid = glass_rings[2]
        pipe('B pillar', [on_glass(mid[low]), on_glass(mid[high], -.01)], .034, dark)
    roof_rings = []
    for ring in glass_rings[1:4]:
        top = ring[2:4]
        roof_rings.append([(top[0][0]-.065,top[0][1],top[0][2]-.02),
                           (top[0][0],top[0][1],top[0][2]+.017),
                           (top[1][0],top[1][1],top[1][2]+.017),
                           (top[1][0]+.065,top[1][1],top[1][2]-.02)])
    skin('Painted roof', roof_rings, paint, smooth=True)
    if index in (2,4,6):
        for side in (-1,1):
            box('Roof rail',(side*cabin_w*.72,(rear_roof+front_roof)*.5,roof+.036),
                (.054,(front_roof-rear_roof)*.84,.064),dark,.014)
    if index==5:
        box('Bed liner',(0,-1.58,deck+.015),(1.66,1.23,.074),rubber,.029)
        for i in range(0 if simple else 8):
            box('Bed ridge',((i-3.5)*.18,-1.57,deck+.060),(.043,1.09,.013),dark,.004)
        for side in (-1,1):
            box('Bed side',(side*.88,-1.58,deck+.091),(.14,1.29,.18),paint,.043)
        box('Tailgate',(0,-2.21,deck+.081),(1.75,.12,.154),paint,.025)
    if index==6:
        box('Rear door division',(0,-2.384,deck+.285),(.030,.025,.49),dark,.005)
        box('Rear door handle',(.21,-2.429,deck+.014),(.14,.04,.034),metal,.008)
    for side in (-1,1):
        x = side*width
        box('Sill trim',(x*.936,.03,.26),(.078,1.89,.115),dark,.028)
        box('Mirror stalk',(x*.86,.52,deck+.27),(.28,.11,.055),dark)
        box('Mirror',(x*1.03,.51,deck+.296),(.23,.23,.135),paint,.047,side*.11)
        tall_lamp = index in (3,5,6)
        lamp_x, lamp_z = (x*.76,deck-.20) if tall_lamp else (x*.57,deck-.115)
        lamp_w, lamp_h = (.15,.30) if tall_lamp else (.53,.096)
        box('Smoked tail housing',(lamp_x,-length+.019,lamp_z),(lamp_w+.065,.088,lamp_h+.053),
            lens,.025,side*.05)
        for segment in ((0,) if simple else (-1,0,1)):
            shift_x = 0 if tall_lamp else segment*.16
            shift_z = segment*.088 if tall_lamp else 0
            box('Rear LED element',(lamp_x+shift_x,-length-.030,lamp_z+shift_z),
                (lamp_w*.72 if tall_lamp else .143,.046,.064 if tall_lamp else .050),tail,.012,side*.05)
        box('Rear reflector',(x*.77,-length+.01,.345),(.13,.059,.034),signal,.008)
        for handle_y in ([.36] if index==0 else [.34,-.49]):
            box('Flush door handle',(x*.991,handle_y,deck-.089),(.033,.145,.040),metal,.009)
        if index in (2,4,6):
            box('Window division',(side*cabin_w*.94,-.38,deck+(roof-deck)*.30),(.043,.059,(roof-deck)*.55),dark,.012)
        # Headlamp: smoked housing, two projector lenses and a running-light blade.
        box('Headlamp housing',(x*.645,length-.107,deck-.17),(.51,.22,.125),dark,.034,-side*.18)
        box('Front light',(x*.645,length-.050,deck-.205),(.40,.17,.030),head,.012,-side*.18)
        box('Daytime running light',(x*.645,length-.046,deck-.122),(.45,.17,.016),head,.006,-side*.18)
        if simple:
            # Low-detail model: tire, dark rim face and a hub per wheel.
            for y in (-arch_y, arch_y):
                tube('Tire',x*.91,y,radius,radius,.257,rubber,sides=24)
                tube('Recessed rim',x*1.046,y,radius,radius*.72,.041,dark,sides=24)
                tube('Hub',x*1.08,y,radius,radius*.45,.03,metal,sides=16)
            continue
        for lens_x in (.55, .74):
            tube('Projector lens',x*lens_x,length-.025-(lens_x-.55)*.10,deck-.165,
                 .036,.04,head,'Y',16)
        tube('Titanium exhaust',x*.59,-length-.045,.30,.051,.13,metal,'Y',20)
        # Panel seams follow the body surface at each door edge.
        seams = {0:[.95,-.45],5:[.95,-.10],6:[.95,-.05]}.get(index,[.95,0,-.92])
        for seam_y in seams:
            seam_x = side*width*width_at(sections, seam_y)*1.003
            box('Door seam',(seam_x,seam_y,deck-.17),(.012,.007,.42),dark,0)
        for y in (-arch_y, arch_y):
            tube('Tire',x*.91,y,radius,radius,.257,rubber,sides=24)
            tube('Recessed rim',x*1.046,y,radius,radius*.72,.041,dark,sides=24)
            lip = [(x*1.072, y+cos(t)*radius*.68, radius+sin(t)*radius*.68)
                   for t in [tau*k/28 for k in range(29)]]
            pipe('Outer alloy lip', lip, .012, metal)
            tube('Brake disc',x*1.074,y,radius,radius*.50,.010,metal,sides=20)
            box('Brake caliper',(x*1.084,y,radius+radius*.34),(.022,.12,.07),signal,.008)
            tube('Hub',x*1.107,y,radius,.052,.034,metal,sides=16)
            tube('Center cap',x*1.118,y,radius,.030,.012,dark,sides=16)
            for i in range(5):
                for twin in (-.11, .11):
                    a = tau*i/5+twin
                    spoke = box('Split spoke',(x*1.100,y+cos(a)*.142,radius+sin(a)*.142),
                                (.020,.150,.016),metal,.004)
                    spoke.rotation_euler.x = a
            # Black arch trim around the top of each wheel well.
            arc = [(x*.995, y+cos(t)*(radius+.07), radius+sin(t)*(radius+.07))
                   for t in [pi*k/14 for k in range(15)]]
            pipe('Arch trim', arc, .02, dark)
    box('Rear diffuser',(0,-length+.055,.285),(1.43,.22,.15),dark,.044)
    if index in (2,4):
        box('Full-width light bar',(0,-length-.026,deck-.105),(1.27,.034,.028),tail,.010)
    box('Rear grille',(0,-length-.005,deck-.20),(1.12,.095,.16),dark,.035)
    box('Number plate',(0,-length-.062,deck-.203),(.34,.028,.113),plate,.012)
    box('Rear badge',(0,-length-.053,deck-.070),(.086,.028,.037),metal,.010)
    box('Front intake',(0,length-.002,deck-.28),(1.26,.145,.163),dark,.042)
    for k in range(0 if simple else 3):
        box('Grille bar',(0,length+.004,deck-.33+k*.05),(1.12,.02,.012),metal,.004)
    box('Front splitter',(0,length-.12,.272),(1.69,.37,.07),dark,.029)
    if index == 0:
        for side in (-1,1):
            box('Wing riser',(side*.49,-length+.34,deck+.133),(.10,.20,.22),dark,.022)
        box('Carbon rear wing',(0,-length+.35,deck+.255),(1.71,.37,.075),dark,.032)
        for side in (-1,1):
            box('Wing end plate',(side*.84,-length+.34,deck+.264),(.048,.41,.135),paint,.02)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.object.select_all(action='SELECT')
    if not simple:
        bpy.ops.wm.save_as_mainfile(filepath=str(OUT.parent/'art'/f'{name}.blend'),compress=True)
    bpy.ops.export_scene.gltf(filepath=str(OUT/f'{name}{"-low" if simple else ""}.glb'),
                              export_format='GLB', export_apply=True, export_yup=True,
                              export_materials='EXPORT')

# Each vehicle is exported twice: full detail, and a "-low" model that the
# Performance and Ultra Low graphics modes draw instead.
for i, name in enumerate(('coupe','sedan','suv','hatchback','wagon','pickup','van')):
    make(i, name)
    make(i, name, simple=True)
