"""Mid-engine sport coupe, in metres. blender -b -P art/build_stingray.py"""
from pathlib import Path
from math import cos,sin,tau,pi
import bpy,sys
sys.path.insert(0,str(Path(__file__).resolve().parent))
import build_cars as cars
from build_cars import material,pipe,box,tube,mesh,skin,smooth_sections,OUT

def build(low):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    cars.LOW=low
    paint=material('Paint',(.86,.102,.007),.43,.226)
    glass=material('Glass',(.008,.016,.026),.33,.125)
    tire=material('Rubber',(.008,.009,.012),0,.80)
    black=material('Trim',(.019,.021,.023),.30,.29)
    rim=material('Alloy',(.35,.38,.41),.80,.24)
    lens=material('Lens',(.088,.002,.005),.26,.21)
    tail=material('Tail',(.96,.001,.002),0,.2,3.5)
    head=material('Head',(.65,.8,1),0,.2,3)
    plate=material('Plate',(.74,.74,.70),.08,.52)
    red=material('Caliper',(.56,.009,.005),.32,.33)
    def foil(name,points,mat,thick=.008,bevel=.002):
        o=mesh(name,points,[tuple(range(len(points)))],mat)
        o.modifiers.new('Lip','SOLIDIFY').thickness=thick
        if bevel and not low:
            b=o.modifiers.new('Edge catch','BEVEL')
            b.width=bevel;b.segments=2
        return o
    def curve(name,p,r,m):pipe(name,p,r,m,0 if low else 1)
    # Wide rear shoulders, narrow waist, forward cabin, low nose. Each station
    # controls the shoulder height and the center panel separately.
    stations=[(-2.276,.818,.279,.828,.83),(-2.18,.926,.202,.862,.858),
      (-1.94,.973,.175,.887,.87),(-1.36,1.005,.162,.91,.843),
      (-.94,.977,.155,.886,.816),(-.72,.951,.146,.844,.782),
      (-.38,.907,.137,.798,.737),(.32,.89,.134,.747,.701),
      (.87,.918,.145,.749,.715),(1.32,.967,.144,.782,.69),
      (1.59,.946,.142,.738,.639),(1.98,.854,.142,.602,.537),
      (2.185,.752,.147,.477,.442),(2.303,.376,.178,.402,.407)]
    rings=[]
    for y,w,b,h,c in smooth_sections(stations,2 if low else 5):
        flank=[(.84*w,b),(.966*w,b+.032),(.97*w,b+.13),(.959*w,.51*h+.49*b),
               (w,.765*h+.235*b),(.998*w,h-.058),(.965*w,h-.021),
               (.898*w,h),(.796*w,h-.009),(.59*w,c+.012),(.31*w,c+.003)]
        rings.append([(0,y,b)]+[(-u,y,z) for u,z in flank]+[(0,y,c)]+[(u,y,z) for u,z in reversed(flank)])
    body=skin('Stingray clamshell',rings,paint,True)
    axles=[(-1.37,.356,.938),(1.35,.337,.909)]
    for side in [-1,1]:
        for y,r,track in axles:
            bpy.ops.mesh.primitive_cylinder_add(vertices=32 if low else 64,radius=r+.026,depth=.76,
                location=(side*track,y,r),rotation=(0,pi/2,0))
            cut=bpy.context.object
            mod=body.modifiers.new('Wheel opening','BOOLEAN')
            mod.object=cut;mod.operation='DIFFERENCE'
            bpy.context.view_layer.objects.active=body
            bpy.ops.object.modifier_apply(modifier=mod.name)
            bpy.data.objects.remove(cut,do_unlink=True)
    b=body.modifiers.new('Fold radii','BEVEL');b.width=.011;b.segments=1 if low else 3
    b.harden_normals=True
    body.modifiers.new('Smooth highlights','WEIGHTED_NORMAL').keep_sharp=True
    # Glasshouse and targa panel.
    windows=[(-1.775,.57,.855,.884,.48),(-1.22,.64,.833,1.008,.52),
        (-.625,.741,.807,1.193,.55),(-.423,.766,.789,1.219,.566),
        (.115,.792,.756,1.214,.605),(.298,.79,.748,1.166,.607),
        (.675,.775,.728,.973,.63),(1.126,.71,.70,.73,.658)]
    skin('Rear hatch and glazing',[[(-w,y,z),(-v,y,h-.037),(-v*.83,y,h),
         (0,y,h+.009),(v*.83,y,h),(v,y,h-.037),(w,y,z)]
         for y,w,z,h,v in smooth_sections(windows,1 if low else 4)],glass,True)
    skin('Removable roof',[[(-v-.027,y,h-.041),(-v,y,h-.013),(-v*.82,y,h+.011),
          (0,y,h+.021),(v*.82,y,h+.011),(v,y,h-.013),(v+.027,y,h-.041)]
          for y,w,z,h,v in smooth_sections(windows[2:6],3)],black,True)
    for s in [-1,1]:
        def xy(points):return [(s*x,y,z) for x,y,z in points]
        def panel(label,points,mat):return foil(label,xy(points),mat)
        def line(label,points,r,mat):curve(label,xy(points),r,mat)
        skin('Rear flying buttress',[xy([(w+.048,y,z-.023),(w+.057,y,z+.025),(v+.105,y,h-.062),
              (v+.014,y,h+.008),(v-.041,y,h-.006),(v-.039,y,z-.024)])
              for y,w,z,h,v in smooth_sections(windows[:4],2 if low else 4)],paint,True)
        line('A pillar',[(.602,.252,1.154),(.645,.662,.967),(.722,1.102,.72)],.027,paint)
        line('Roof rail',[(.578,-.57,1.18),(.605,-.34,1.19),(.625,.11,1.184),(.612,.281,1.146)],.024,paint)
        line('Door glass gasket',[(.782,-.443,.811),(.802,.13,.775),(.794,.667,.75),(.751,1.061,.716)],.012,black)
        # Deep spear-shaped side intake and its polished leading blade.
        panel('Side air inlet',[(.986,-.926,.821),(.972,-.777,.84),(.914,.15,.754),
              (.905,.20,.729),(.913,-.29,.608),(.944,-.62,.305),(.974,-.858,.456)],tire)
        panel('Side intake blade',[(.988,-.926,.828),(.971,-.714,.871),(.902,.249,.739),
              (.922,-.235,.674),(.95,-.588,.667),(.972,-.733,.792)],black)
        line('Bodyside fold',[(.955,-.65,.237),(.926,-.42,.41),(.907,.122,.712),(.908,.38,.755)],.012,paint)
        line('Side sill',[(.976,-1.01,.158),(.935,-.45,.139),(.924,.54,.132),(.954,1.01,.15)],.034,black)
        line('Mirror stem',[(.79,.64,.733),(.875,.621,.845),(.958,.642,.856)],.025,black)
        box('Mirror housing',(s*.989,.649,.879),(.193,.158,.089),paint,.037,s*.17)
        box('Mirror glass',(s*.99,.573,.878),(.161,.012,.065),glass,.005,s*.17)
        if not low:
            for k in range(8):
                y=-1.593+k*.097
                z=.922+k*.021
                line('Hatch vent',[(.444,y,z),(.532,y+.013,z-.005)],.012,black)
            line('Hood strake',[(.363,2.178,.467),(.465,1.92,.584),(.526,1.436,.728),(.647,1.079,.736)],.009,paint)
        # Angular quad lamps and slashed vents below.
        def aft(label,pts,mat,depth=-2.292):
            panel(label,[(u,depth,v) for u,v in pts],mat)
        aft('Outer housing',[(.296,.752),(.534,.764),(.651,.783),(.849,.785),(.806,.656),
             (.622,.603),(.411,.609),(.339,.66)],black)
        for ix,path in enumerate([[(.338,.727),(.541,.731),(.582,.668),(.523,.649),(.41,.658)],
                                   [(.581,.748),(.819,.763),(.773,.686),(.645,.664)]]):
            aft('Ruby lens',path,lens,-2.304)
            line('LED lightpipe',[(x,-2.315,z) for x,z in path+[path[0]]],.012,tail)
            if not low:
                a=.413+ix*.219
                line('Lens highlight',[(a,-2.316,.702+ix*.016),(a+.106,-2.316,.708+ix*.016)],.006,tail)
        aft('Tail air outlet',[(.819,.683),(.87,.698),(.794,.405),(.686,.45),(.757,.611)],tire)
        aft('Diffuser corner',[(.424,.377),(.694,.425),(.84,.367),(.847,.22),(.416,.194)],black)
        line('Red reflector',[(.49,-2.307,.386),(.722,-2.307,.418)],.009,lens)
        for j in range(2):
            x=s*(.558+.143*j)
            tube('Polished exhaust',x,-2.274,.284,.067,.166,rim,'Y',24)
            tube('Exhaust bore',x,-2.328,.284,.054,.076,tire,'Y',24)
        if not low:
            line('Intake bridge',[(.231,2.346,.342),(.404,2.317,.141)],.022,paint)
            line('Cheek fin',[(.588,2.27,.347),(.695,2.263,.175)],.018,paint)
            line('Hatch panel gap',[(.49,-1.802,.899),(.54,-1.213,1.017),(.563,-.615,1.205)],.006,tire)
            line('Rear pinstripe',[(.18,-2.304,.785),(.665,-2.302,.806),(.84,-2.267,.811)],.004,black)
        # Face, splitter and swept projectors.
        panel('Headlamp lens',[(.498,2.186,.477),(.737,2.145,.551),(.882,1.784,.695),
              (.756,1.89,.654),(.626,1.969,.588)],black)
        line('Running light',[(.522,2.19,.489),(.736,2.15,.565),(.858,1.823,.686)],.012,head)
        line('Projector',[(.65,2.094,.572),(.807,1.931,.657)],.024,head)
        panel('Front radiator intake',[(.026,2.33,.162),(.748,2.244,.164),(.843,2.128,.418),
                (.584,2.266,.333),(.413,2.326,.34),(.23,2.334,.334)],tire)
        line('Splitter',[(0,2.336,.133),(.525,2.30,.134),(.853,2.128,.132),(.91,1.80,.136)],.028,black)
        for y,r,x in axles:
            x*=s
            tube('Tire',x*.88,y,r,r,.27,tire,sides=40)
            tube('Wheel barrel',x*1.008,y,r,r*.758,.062,black,sides=36)
            tube('Hub',x*1.032,y,r,.058,.048,rim,sides=20)
            if not low:
                tube('Rotor',x*1.021,y,r,.199,.015,rim,sides=32)
                box('Red caliper',(x*1.038,y-.144,r),(.031,.069,.161),red,.015)
                curve('Alloy rim',[(x*1.047,y+.734*r*cos(k*tau/42),r+.734*r*sin(k*tau/42)) for k in range(43)],.008,rim)
            for k in range(5):
                a=tau*k/5
                for split in (-.153,.153) if not low else (0,):
                    points=[(x*1.054,y+dist*cos(a+off),r+dist*sin(a+off)) for dist,off in [(.036,0),(.12,.062),(.728*r,split+.076)]]
                    curve('Y spoke',points,.012 if not low else .021,rim)
    box('Rear valance',(0,-2.151,.251),(1.503,.337,.185),black,.048)
    box('Registration surround',(0,-2.281,.52),(.429,.039,.202),black,.019)
    box('Number plate',(0,-2.309,.513),(.311,.013,.152),plate,.005)
    box('Third brake light',(0,-2.295,.817),(.4,.017,.015),tail,.005)
    for s in (-1,1):
        box('Spoiler tower',(s*.52,-2.127,.893),(.084,.142,.080),black,.013)
    curve('Shallow ducktail',[(x,-2.214+.104*x*x,.926+.038*x*x) for x in [-.9,-.68,-.45,0,.45,.68,.9]],.029,black)
    if not low:
        for x in (-.385,-.215,.215,.385):
            box('Diffuser fin',(x,-2.192,.173),(.022,.314,.128),tire,.009)
        for label,size,y,z,mat in [('C O R V E T T E',.046,-2.31,.703,rim),('8CVE 008',.058,-2.32,.492,black)]:
            data=bpy.data.curves.new('Lettering','FONT')
            data.body=label;data.size=size;data.extrude=.0018;data.align_x='CENTER';data.resolution_u=2
            obj=bpy.data.objects.new('Raised script',data)
            bpy.context.collection.objects.link(obj);obj.location=(0,y,z);obj.rotation_euler.x=pi/2
            data.materials.append(mat)
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.object.select_all(action='SELECT')
    if not low:bpy.ops.wm.save_as_mainfile(filepath=str(OUT.parent/'art'/'stingray.blend'),compress=True)
    bpy.ops.object.convert(target='MESH')
    groups={}
    for obj in bpy.context.scene.objects:groups.setdefault(obj.active_material,[]).append(obj)
    for mat,parts in groups.items():
        bpy.ops.object.select_all(action='DESELECT')
        for obj in parts:obj.select_set(True)
        bpy.context.view_layer.objects.active=parts[0]
        if len(parts)>1:bpy.ops.object.join()
        parts[0].name=mat.name
    bpy.ops.export_scene.gltf(filepath=str(OUT/('stingray-low.glb' if low else 'stingray.glb')),
        export_format='GLB',export_apply=True,export_yup=True,export_materials='EXPORT')

build(False)
build(True)
