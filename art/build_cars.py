"""Build Nightshift’s seven original vehicle bodies. Run: blender -b -t 2 -P art/build_cars.py."""
from pathlib import Path
from math import cos, sin, tau, pi
import bpy, sys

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
BODY_PROFILE = [(.74,0),(.932,.025),(.973,.12),(.978,.5),(1,.69),
                (.994,.78),(.963,.887),(.906,.975),(.73,1.0),(.38,1.015)]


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
        bevel.width, bevel.segments = radius, (1 if LOW or radius <= .015 else 3)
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
    bpy.ops.wm.read_factory_settings(use_empty=True)
    blue = material('Enamel', (.008,.108,.43),.28,.26)
    paint = material('Paint', (.58,.65,.72), .52, .215)
    glass = material('Glass', (.006,.013,.021), .34, .118)
    rubber = material('Rubber', (.012,.014,.019), 0, .85)
    dark = material('Trim', (.027,.032,.044), .25, .42)
    metal = material('Alloy', (.48,.52,.56), .82, .28)
    tail = material('Tail', (1,.002,.004), 0, .21, 3.0)
    lens = material('Lens', (.143,.002,.006), .32, .145)
    signal = material('Reflector', (.51,.093,.028), .20, .25)
    head = material('Head', (.64,.80,1), 0, .22, 2.0)
    plate = material('Plate', (.68,.72,.72), .15, .54)
    length = [2.27,2.37,2.46,2.12,2.45,2.50,2.49][index]
    width = [.99,.95,1.04,.91,.96,1.04,1.03][index]
    deck = [.69,.80,1.03,.77,.83,.94,.96][index]
    roof = [1.22,1.39,1.69,1.47,1.45,1.73,1.95][index]
    arch_y = [1.40,1.44,1.48,1.33,1.50,1.54,1.52][index]
    radius = [.34,.34,.38,.32,.34,.40,.35][index]
    # Rear view landmarks, in body coordinates. A tall tailgate carries its
    # plate high, a coupe carries it in the bumper and a pickup below the bed.
    plate_z=[.452,.552,.724,.495,.665,.378,.674][index]
    def outline(name,path,m,thickness=.008):
        ob=mesh(name,path,[tuple(range(len(path)))],m)
        ob.modifiers.new('Pressed panel','SOLIDIFY').thickness=thickness
        if not simple:
            edge=ob.modifiers.new('Rolled edge','BEVEL')
            edge.width=.003
            edge.segments=2
    def text_detail(label,size,x,depth,z,m):
        data=bpy.data.curves.new('Tailgate script','FONT')
        data.body=label
        data.size=size
        data.align_x=data.align_y='CENTER'
        data.resolution_u=2
        data.shear=.16
        ob=bpy.data.objects.new('Lettering',data)
        bpy.context.collection.objects.link(ob)
        ob.location=(x,-length-depth,z)
        ob.rotation_euler.x=pi/2
        data.materials.append(m)
    # Raised model-specific emblems. Work in each end's local X/Z face.
    def badge(end, height):
        ry=end*(length+(.105 if end>0 else .092))
        def trace(points, r=.005, mat=metal):
            pipe('Emblem', [(-end*x,ry,h+height) for x,h in points],r,mat,0)
        def oval(x,z,rx,rz,mat=metal):
            n = 14 if LOW else 28
            trace([(x+rx*cos(tau*i/n),z+rz*sin(tau*i/n)) for i in range(n+1)],.005,mat)
        def word(text,size):
            data=bpy.data.curves.new('Lettering','FONT')
            data.body=text
            data.align_x=data.align_y='CENTER'
            data.size=size
            data.extrude=.002
            data.shear=.25
            data.resolution_u=3
            ob=bpy.data.objects.new('Lettering',data)
            bpy.context.collection.objects.link(ob)
            ob.location=(0,ry,height)
            ob.rotation_euler=(pi/2,0,pi if end>0 else 0)
            ob.data.materials.append(metal)
        if index in (0,1,3,4):
            tube('Medallion',0,ry-end*.012,height,.067,.014,dark,'Y',24)
            oval(0,0,.062,.062)
        if index==0:
            for k in range(3):
                a=tau*k/3
                trace([(0,0),(.059*sin(a),.059*cos(a))],.007)
        elif index==1:
            oval(0,0,.044,.044)
            for i in range(4):
                points=[(0,ry,height)]+[(.042*cos(pi*(i+j/6)/2),ry,height+.042*sin(pi*(i+j/6)/2)) for j in range(7)]
                mesh('Quarter enamel',points,[tuple(range(8))],plate if i%2==0 else blue)
        elif index==2:
            for i in range(4):
                oval((i-1.5)*.065,0,.043,.043)
        elif index==3:
            trace([(-.037,.045),(0,-.005),(.037,.045)])
            trace([(-.055,.022),(-.025,-.042),(0,-.010),(.025,-.042),(.055,.022)])
        elif index==4:
            trace([(.042,.042),(.077,.077),(.057,.077),(.077,.077),(.077,.057)])
            if not simple: word('VOLVO',.026)
        elif index==5:
            box('Blue oval backing',(0,ry-end*.011,height),(.183,.012,.079),blue,.006)
            oval(0,0,.101,.047)
            word('Ford',.066)
        else:
            oval(0,0,.085,.055)
            oval(0,.019,.064,.021)
            oval(0,0,.023,.053)
    badge(-1,deck-.048)
    badge(1,deck-.236)

    sections = [(-length-.042,.76,.238,deck+.014),(-length+.078,.921,.193,deck+.055),
                (-1.70,1.01,.23,deck+.075),(-1.29,1.02,.23,deck+.09),
                (-.74,.983,.20,deck+.078),(.72,.986,.198,deck+.065),
                (1.22,1,.24,deck+.07),(1.72,1,.23,deck+.025),
                (length-.10,.89,.25,deck-.085),(length,.77,.31,deck-.15)]
    # Stance, haunch width and front overhang vary independently.
    waist,hips,nose,lip=[(.962,1.021,.95,-.036),(.988,1.005,.99,-.012),
        (1.007,1.008,1.035,.026),(.99,.981,.971,-.028),(.992,1,.992,.009),
        (1,1.008,1.073,.086),(1,1.002,1.042,.032)][index]
    sections=[(y,w*(hips if y<-.9 else waist if y<1 else nose),b,
        t+lip*max(0,(y-1)/1.45)) for y,w,b,t in sections]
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
    rear_glass = [-1.80,-1.65,-2.259,-1.99,-2.27,-.82,-2.39][index]
    rear_roof = [-.548,-.801,-1.746,-1.655,-1.93,-.636,-2.28][index]
    front_roof = [.21,.24,.34,.39,.34,.48,.69][index]
    front_glass = [1.03,1.03,1.03,1.01,1.06,1.10,1.37][index]
    cabin_w = width*[.834,.867,.873,.862,.885,.895,.918][index]
    glass_rings = [cabin_ring(rear_glass,cabin_w*.95,deck+.045,deck+.125,.92),
                   cabin_ring(rear_roof,cabin_w,deck+.059,roof-.034,.84),
                   cabin_ring((rear_roof+front_roof)*.5,cabin_w,deck+.058,roof,.82),
                   cabin_ring(front_roof,cabin_w*.96,deck+.058,roof-.029,.80),
                   cabin_ring(front_glass,cabin_w*.94,deck+.047,deck+.12,.94)]
    # Crown the rear screen and windshield. The pillars return to the
    # shoulder of the body so the glass reads as recessed in the sheet metal.
    def window_section(i,t):
        a,b=glass_rings[i:i+2]
        arch=4*t*(1-t)
        return [(x*(1-t)+u*t,y*(1-t)+v*t+arch*(-.034 if i==0 else .03),
                 z*(1-t)+w*t+arch*(.038 if j not in (0,5) else .004))
                for j,((x,y,z),(u,v,w)) in enumerate(zip(a,b))]
    n=2 if LOW else 5
    rear=[window_section(0,k/n) for k in range(n)]
    front=[window_section(3,k/n) for k in range(n)]
    skin('Wraparound glazing',rear+glass_rings[1:3]+front+[glass_rings[-1]],glass,smooth=True)
    # Black ceramic perimeter and a body-color lip where the liftgate meets the glass.
    tall=index in (2,3,4,6)
    rear_edge=rear+[glass_rings[1]]
    if not simple:
        for k in [0,n]:
            a,b=rear_edge[k][1],rear_edge[k][4]
            pipe('Window seal',[(a[0],a[1]-.015,a[2]+.015),(0,a[1]-.016,a[2]+.046),
                (b[0],b[1]-.015,b[2]+.015)],.012,rubber)
        if tall:
            w=cabin_w*.76
            pipe('Liftgate wiper',[(-.14,rear_glass-.046,deck+.146),
                (.12,rear_glass-.05,deck+.158),(.53,rear_glass-.049,deck+.169)],.014,rubber)
            pipe('Blade',[(.01,rear_glass-.051,deck+.156),(.573,rear_glass-.049,deck+.166)],.006,dark)
    for side in [-1,1]:
        lower,upper=(0,1) if side==-1 else (5,4)
        rows=[]
        for k,r in enumerate(rear+[glass_rings[1]]):
            t=k/n
            x,y,z=r[upper]
            baseX,baseY,baseZ=r[lower]
            flare=.165 if index in (0,1) else .095
            rows.append([(x,y-.009,z+.006),(x+side*(.038+.025*(1-t)),y,z-.012),
                         (baseX+side*flare*(1-t),baseY+.014,baseZ-.009),
                         (baseX+side*.016,baseY+.118+.144*(1-t),baseZ-.017)])
        skin('Swept rear haunch',rows,paint,True)
        if not simple:
            belt=[(side*width*w*.998,y,t-.137) for y,w,b,t in smooth_sections(sections[2:-2],2)]
            pipe('Character crease',belt,.004,paint,0)
            pipe('Sill blade',[(side*width*.957,-1,.23),(side*width*.953,0,.22),
                                (side*width*.954,1,.23)],.011,dark,0)
    # Window frames: painted A and C pillars, a blacked-out B pillar and a
    # trim strip along the beltline, so the greenhouse reads as windows.
    def on_glass(point, lift=.006):
        return (point[0]*1.025, point[1], point[2]+lift)
    for low, high in ((0, 1), (5, 4)):
        pipe('A pillar', [on_glass(r[high]) for r in front]+[on_glass(glass_rings[4][low])], .028, paint)
        pipe('C pillar', [on_glass(r[high]) for r in rear+[glass_rings[1]]], .026, paint)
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
    if index in (0,1,2,3,4):
        box('Shark fin antenna',(0,rear_roof+.27,roof+.041),(.047,.155,.062),paint,.022)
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
        box('Mirror stalk',(x*.88,.52,deck+.201),(.28,.11,.055),dark)
        box('Mirror',(x*1.003,.51,deck+.225),(.20,.186,.098),paint,.046,side*.11)
        # Shaped quarter lamp lenses that recess into the rear panel and wrap
        # around the shoulder, with a dark perimeter below each light pipe.
        silhouettes=[
          [(.154,-.084),(.501,-.023),(.824,.004),(.916,.031),(.884,-.071),(.732,-.14),(.296,-.139)],
          [(.234,-.111),(.499,-.018),(.811,-.006),(.914,.026),(.863,-.106),(.709,-.151),(.279,-.143)],
          [(.272,-.094),(.471,-.024),(.744,-.008),(.914,-.019),(.883,-.131),(.644,-.167),(.3,-.164)],
          [(.21,-.067),(.527,-.024),(.864,-.016),(.89,-.098),(.767,-.186),(.441,-.19)],
          [(.365,-.109),(.733,-.044),(.848,.071),(.89,-.044),(.813,-.151),(.39,-.171)],
          [(.676,-.011),(.885,-.011),(.883,-.397),(.689,-.422)],
          [(.661,-.264),(.867,-.271),(.878,.011),(.807,.059),(.693,.028)]]
        def rear_uv(a,h,depth):
            return (x*a,-length-depth+max(0,a-.762)**2*2.06,deck+h)
        outline('Inset taillight',[rear_uv(a,h,.046) for a,h in silhouettes[index]],lens)
        if not simple:
            path=silhouettes[index]
            pipe('Lens gasket',[rear_uv(a,h,.054) for a,h in path+[path[0]]],.006,rubber,0)
            if index<5:
                for j in range(6):
                    u=.53+.034*j
                    pipe('Prism',[rear_uv(u,-.068,.054),rear_uv(u+.011,-.091,.054)],.005,lens,0)
            # Mirror glass, rain channels, wheel-arch hem and rocker sculpting.
            box('Mirror recess',(x*1.006,.419,deck+.221),(.174,.014,.074),glass,.006,side*.11)
            pipe('Rocker return',[(x*.985,-.976,.286),(x*.989,-.61,.254),
                (x*.976,.55,.252),(x*.984,.971,.307)],.019,paint,0)
            if index in (2,3,4,6):
                pipe('Hatch seal',[(x*.711,-length-.052,deck-.18),
                    (x*.718,-length-.049,plate_z-.121),(x*.642,-length-.055,plate_z-.153),
                    (0,-length-.051,plate_z-.153)],.006,rubber,0)
            if index in (0,1):
                pipe('Trunk seam',[(x*.645,-length-.049,deck-.132),
                    (x*.557,-length-.053,deck-.171),(x*.312,-length-.054,deck-.178),
                    (0,-length-.054,deck-.178)],.005,dark,0)
        # Individual tail signatures. Curves wrap around the rear quarter.
        def led(points,r=.014):
            path=[(x*a,-length-.049+turn,deck+h) for a,h,turn in points]
            pipe('Smoked surround',path,r*1.68,lens,0)
            pipe('LED ribbon',[(a,b-r*1.6,c) for a,b,c in path],r,tail,0)
        tall_lamp=index in (5,6)
        if index==0:
            led([(.19,-.097,0),(.39,-.056,0),(.74,-.035,.008),(.875,-.008,.08),(.94,.012,.202)])
            led([(.30,-.105,0),(.75,-.096,.01),(.855,-.061,.069)],.009)
        elif index==1:
            led([(.258,-.106,0),(.52,-.108,0),(.779,-.084,.019),(.90,-.021,.123),(.941,-.014,.234)],.021)
            led([(.489,-.042,0),(.75,-.032,0),(.867,-.002,.083)],.010)
        elif index==2:
            led([(0,-.131,0),(.445,-.131,0),(.667,-.098,.005),(.837,-.062,.047),(.94,-.041,.189)])
            for j in range(3 if LOW else 6):
                u=.46+j*.052
                led([(u,-.078,0),(u+.024,-.039,0)],.010)
        elif index==3:
            led([(.23,-.091,0),(.62,-.056,0),(.80,-.052,.013),(.88,-.073,.073),
                 (.76,-.157,.008),(.50,-.159,0),(.44,-.125,0)],.015)
        elif index==4:
            led([(.4,-.138,0),(.782,-.112,.04),(.84,-.013,.114),
                 (.782,.118,.226),(.705,.337,.435),(.672,.499,.588)],.018)
        elif index==5:
            led([(.712,-.066,0),(.835,-.066,.012),(.852,-.386,.012),(.716,-.386,0)],.024)
            led([(.738,-.126,0),(.738,-.302,0)],.014)
        else:
            led([(.689,-.229,0),(.827,-.221,.018),(.853,-.015,.06),(.80,.332,.104),(.733,.715,.206)],.021)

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
                tube('Tire',x*.85,y,radius,radius,.257,rubber,sides=24)
                tube('Recessed rim',x*.972,y,radius,radius*.72,.041,dark,sides=24)
                tube('Hub',x*.992,y,radius,radius*.45,.03,metal,sides=16)
            continue
        for lens_x in (.55, .74):
            tube('Projector lens',x*lens_x,length-.025-(lens_x-.55)*.10,deck-.165,
                 .036,.04,head,'Y',16)

        # Panel seams follow the body surface at each door edge.
        seams = {0:[.95,-.45],5:[.95,-.10],6:[.95,-.05]}.get(index,[.95,0,-.92])
        for seam_y in seams:
            seam_x = side*width*width_at(sections, seam_y)*1.003
            box('Door seam',(seam_x,seam_y,deck-.17),(.012,.007,.42),dark,0)
        for y in (-arch_y, arch_y):
            tube('Tire',x*.85,y,radius,radius,.257,rubber,sides=44)
            tube('Recessed rim',x*.972,y,radius,radius*.72,.041,dark,sides=24)
            lip = [(x*.998, y+cos(t)*radius*.68, radius+sin(t)*radius*.68)
                   for t in [tau*k/28 for k in range(29)]]
            pipe('Outer alloy lip', lip, .012, metal)
            tube('Brake disc',x*.991,y,radius,radius*.50,.010,dark,sides=20)
            box('Brake caliper',(x*.994,y,radius+radius*.34),(.022,.12,.07),signal,.008)
            tube('Hub',x*1.004,y,radius,.052,.034,metal,sides=16)
            tube('Center cap',x*1.015,y,radius,.030,.012,dark,sides=16)
            for i in range(5 if index in (0,1,4) else 6):
                for twin in (-.11, .11):
                    a = tau*i/(5 if index in (0,1,4) else 6)+twin
                    spoke = box('Split spoke',(x*.999,y+cos(a)*.142,radius+sin(a)*.142),
                                (.020,.162,.020),metal,.005)
                    spoke.rotation_euler.x = a
            # Black arch trim around the top of each wheel well.
            arc = [(x*.995, y+cos(t)*(radius+.07), radius+sin(t)*(radius+.07))
                   for t in [pi*k/14 for k in range(15)]]
            pipe('Arch trim', arc, .014, dark if index in (2,5) else paint)
    # Separate painted bumper skin, inset lamp panel, number plate and lip.
    # Continuous fascia with a waist at plate height and a rolled
    # lower bumper. Blend into the rear fenders instead of stacked blocks.
    def rear_panel():
        profile=[(.246,.745,-.013),(.291,.864,-.046),(.365,.903,-.074),
                 (.398,.897,-.068),(.431,.887,-.039),(deck-.188,.866,-.013),
                 (deck-.15,.867,-.03),(deck-.043,.845,-.038),
                 (deck+.012,.812,-.016),(deck+.045,.744,.078)]
        rows=[]
        for h,w,offset in profile:
            row=[]
            for a in [-1,-.94,-.83,-.65,-.4,0,.4,.65,.83,.94,1]:
                row.append((a*w*width,-length+offset+.165*a**6,h-.016*a*a))
            rows.append(row)
        verts=sum(rows,[])
        faces=[(j,j+1,j+12,j+11) for j in range(len(verts)-11) if j%11!=10]
        mesh('Sculpted bumper',verts,faces,paint,True)
    rear_panel()
    for side in [-1,1]:
        x=side*width
        box('Bumper outlet',(x*.721,-length-.051,.39),(.192,.044,.109),rubber,.019)
        box('Retroreflector',(x*.721,-length-.074,.408),(.14,.012,.022),lens,.006)
        if not simple:
            pipe('Shoulder return',[(x*.17,length-.036,deck-.078),
                (x*.41,length-.29,deck-.031),(x*.58,1.56,deck+.067),
                (x*.64,1.13,deck+.081)],.008,paint,0)
            pipe('White running light',[(x*.41,length+.038,deck-.127),
                (x*.76,length+.035,deck-.13),(x*.873,length-.069,deck-.087)],
                .014,head,0)
    if index==6:
        box('Liftgate spine',(0,-length-.063,deck+.272),(.024,.028,.538),rubber,.004)
        box('Liftgate grip',(.27,-length-.078,deck+.021),(.165,.033,.038),dark,.006)
    shoulder=[.287,.259,.315,.238,.298,.372,.297][index]
    outline('Recess bevel',[(-shoulder,-length-.06,plate_z+.10),(shoulder,-length-.06,plate_z+.10),
        (.188,-length-.068,plate_z-.092),(-.188,-length-.068,plate_z-.092)],dark)
    box('Plate frame',(0,-length-.075,plate_z),(.333,.021,.168),rubber,.009)
    box('Number plate',(0,-length-.09,plate_z),(.310,.013,.15),plate,.005)
    if not simple:
        text_detail('California',.036,0,.098,plate_z+.046,lens)
        for sign in [-1,1]:
            tube('Plate screw',sign*.092,-length-.098,plate_z+.058,.006,.004,dark,'Y',8)
            box('Plate lamp',(sign*.104,-length-.093,plate_z+.087),(.049,.019,.006),head,.002)
        if index not in (0,5):
            text_detail(['','330 i','Q 7','GOLF','V60','','SIENNA'][index],.044,-.494,.073,deck-.237,metal)
        if index==5:
            box('Tailgate grip',(0,-length-.066,deck-.185),(.27,.044,.072),dark,.012)
            pipe('Tailgate step',[(-.89,-length-.106,.513),(0,-length-.132,.513),(.89,-length-.106,.513)],.038,rubber)
        if index==2:
            box('Black optic strip',(0,-length-.048,deck-.118),(1.12,.018,.074),lens,.008)
    if not simple:
        data=bpy.data.curves.new('Registration','FONT')
        data.body=['8NSC053','7BMX320','8QTR075','6VWG105','9VLV060','8TRK150','5VAN370'][index]
        data.align_x='CENTER'
        data.size=.076
        data.resolution_u=2
        plate_text=bpy.data.objects.new('Registration',data)
        bpy.context.collection.objects.link(plate_text)
        plate_text.location=(0,-length-.097,plate_z-.029)
        plate_text.rotation_euler.x=pi/2
        data.materials.append(dark)
        if index in (0,1,3):
            for j in range(6):
                box('Diffuser strake',((j-2.5)*.131,-length+.004,.246),(.022,.205,.101),rubber,.008)
    lower=[.303,.285,.313,.275,.288,.261,.27][index]
    box('Vented diffuser',(0,-length+.020,lower),(width*1.69,.189,.134),rubber,.046)
    if index in (2,4,6):
        pipe('Skid lip',[(width*u,-length-.077+.082*u**4,lower-.006+.039*u**4)
            for u in [-.86,-.71,-.58,0,.58,.71,.86]],.018,metal)
    for side in [-1,1]:
        if index in (0,1,3):
            for j in range(2 if index==0 else 1):
                x=side*((.592 if index!=3 else .665)+j*.120)
                tube('Exhaust rim',x,-length-.062,.303,.056,.153,metal,'Y',16)
                tube('Exhaust bore',x,-length-.103,.303,.042,.081,rubber,'Y',16)
    if index in (2,3,4,6):
        box('Roof spoiler',(0,rear_roof-.073,roof-.037),(cabin_w*1.52,.247,.058),paint,.023)
        box('Center brake light',(0,rear_roof-.108,roof-.067),(.416,.066,.023),tail,.008)
    if index in (0,1):
        box('Trunk edge',(0,-length+.029,deck+.062),(1.49,.146,.059),paint,.025)
    if not simple:
        for i in range(1,7):
            t=i/8
            # Rear screen demister lines converge toward the roof.
            w=cabin_w*(.799-.15*t)
            y=rear_glass+(rear_roof-rear_glass)*t-.006
            z=deck+.125+t*(roof-.034-deck-.125)
            box('Window heater',(0,y,z),(2*w,.006,.003),dark,0)
    # Distinct nose proportions and grille patterns for the mirror view.
    box('Front valance',(0,length-.053,.353),(1.706,.281,.213),paint,.078)
    for side in [-1,1]:
        box('Corner air intake',(side*.686,length+.047,.364),(.266,.103,.123),rubber,.037)
    if index==1:
        for side in [-1,1]:
            box('Kidney brightwork',(side*.226,length+.005,deck-.25),(.415,.139,.196),metal,.066)
            box('Kidney mesh',(side*.226,length+.022,deck-.25),(.392,.126,.174),rubber,.059)
    else:
        box('Grille surround',(0,length-.018,deck-.264),(1.084,.165,.257),metal,.081)
        box('Grille mesh',(0,length-.002,deck-.264),(1.031,.146,.226),rubber,.064)
    if not simple:
        if index in (0,1,4):
            for j in range(-8,9):
                box('Grille vane',(j*.05,length+.080,deck-.258),(.009,.017,.148),metal,.003)
        else:
            for j in range(4):
                box('Grille louver',(0,length+.074,deck-.333+j*.048),(.949,.013,.009),dark,.002)
    box('Front splitter',(0,length-.12,.272),(1.69,.37,.065),dark,.028)

    if index==0:
        pipe('Flush lip spoiler',[(width*t,-length+.064+.12*t**4,deck+.065-.018*t*t)
                                 for t in [-.84,-.74,-.61,-.4,0,.4,.61,.74,.84]],.015,dark)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.object.select_all(action='SELECT')
    if not simple:
        bpy.ops.wm.save_as_mainfile(filepath=str(OUT.parent/'art'/f'{name}.blend'),compress=True)
    # Preserve separate editable parts in the Blend, then combine static
    # surfaces per material before export to keep instancing inexpensive.
    bpy.ops.object.convert(target='MESH')
    groups={}
    for obj in bpy.context.scene.objects:
        if obj.type=='MESH':
            groups.setdefault(obj.active_material,[]).append(obj)
    for mat,parts in groups.items():
        bpy.ops.object.select_all(action='DESELECT')
        for obj in parts:
            obj.select_set(True)
        bpy.context.view_layer.objects.active=parts[0]
        if len(parts)>1:
            bpy.ops.object.join()
        parts[0].name=mat.name
    bpy.ops.export_scene.gltf(filepath=str(OUT/f'{name}{"-low" if simple else ""}.glb'),
                              export_format='GLB', export_apply=True, export_yup=True,
                              export_materials='EXPORT')

# Each vehicle is exported twice: full detail, and a "-low" model that the
# Performance and Ultra Low graphics modes draw instead.
if __name__=='__main__':
    for i, name in enumerate(('coupe','sedan','suv','hatchback','wagon','pickup','van')):
        if '--' not in sys.argv or name in sys.argv[sys.argv.index('--')+1:]:
            make(i, name)
            make(i, name, simple=True)
