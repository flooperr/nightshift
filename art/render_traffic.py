"""Render the actual GLBs at twelve headings for the no-WebGL renderer.
Run blender -b -P art/render_traffic.py. The camera targets the ground line.
"""
from pathlib import Path
from math import radians, cos, tan
from mathutils import Vector, Matrix
import bpy, sys
out=Path(__file__).resolve().parent.parent/'assets'
headings=[0,10,20,32,46,62,78,90,115,140,160,180]
models=['coupe','sedan','suv','hatchback','wagon','pickup','van']
colors=[(.31,.008,.012),(.014,.044,.097),(.44,.47,.51),(.209,.286,.315),
        (.178,.042,.022),(.133,.125,.104),(.49,.494,.51)]
sport='--sport' in sys.argv
if sport:
    models=['stingray']
    colors=[(.91,.112,.008)]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
scene.render.engine='CYCLES'
scene.cycles.samples=3 if '--draft' in sys.argv else 48
scene.cycles.use_denoising=False
scene.cycles.max_bounces=2
scene.cycles.adaptive_threshold=.055
scene.cycles.adaptive_min_samples=11
scene.cycles.sample_clamp_indirect=2
scene.render.film_transparent=True
scene.view_settings.view_transform='AgX'
scene.view_settings.look='AgX - Medium High Contrast'
scene.render.image_settings.file_format='WEBP'
scene.render.image_settings.color_mode='RGBA'
scene.render.image_settings.quality=95
scene.render.resolution_percentage=100
scene.world=bpy.data.worlds.new('Dusk')
scene.world.color=(.041,.061,.095)
tw,th=(288,132) if '--draft' in sys.argv else (576,264)
scene.render.resolution_x=tw*len(headings)
scene.render.resolution_y=th*len(models)
width=5.86
height=width*th/tw
pitch=radians(3.1)
bpy.ops.object.camera_add(location=(0,-100,100*tan(pitch)),rotation=(radians(90)-pitch,0,0))
cam=scene.camera=bpy.context.object
cam.data.type='ORTHO'
cam.data.ortho_scale=width*len(headings)
cam.data.clip_end=200

def area(loc,size,depth,energy,color):
    bpy.ops.object.light_add(type='AREA',location=loc)
    obj=bpy.context.object
    obj.rotation_euler=(Vector((0,0,0))-obj.location).to_track_quat('-Z','Y').to_euler()
    obj.data.shape='RECTANGLE'
    obj.data.size=size
    obj.data.size_y=depth
    obj.data.energy=energy
    obj.data.color=color

# Reflection lighting from the actual blue hour horizon. Use one world
# environment for every viewing direction, invisible to the transparent film.
scene.world.use_nodes=True
nodes=scene.world.node_tree.nodes
links=scene.world.node_tree.links
tex=nodes.new('ShaderNodeTexEnvironment')
tex.image=bpy.data.images.load(str(out/'foothills.png'))
mapping=nodes.new('ShaderNodeMapping')
mapping.inputs['Scale'].default_value=(1,1,2.4)
mapping.inputs['Location'].default_value=(0,0,-.7)
links.new(nodes.new('ShaderNodeTexCoord').outputs['Generated'],mapping.inputs['Vector'])
links.new(mapping.outputs['Vector'],tex.inputs['Vector'])
links.new(tex.outputs['Color'],nodes.get('Background').inputs['Color'])
nodes.get('Background').inputs['Strength'].default_value=1.32
area((0,-12,17),100,4,8100,(.68,.81,1))
area((0,-15,1),98,2,2600,(.86,.89,1))
area((0,10,15),95,5,10300,(.96,.83,.67))
area((0,-6,10),108,.68,4650,(1,.72,.47))
area((0,8,5),104,.42,5100,(.55,.70,1))
if not sport:
    for obj in scene.objects:
        if obj.type=='LIGHT':
            obj.data.energy*=(.24 if obj.location.z>9 else .56 if obj.location.y<0 else .23)
    area((0,-14,16),90,1.06,2100,(1,.76,.55))
if sport:
    # The center row has no adjacent vehicles to ground its reflections.
    scene.cycles.samples=6 if '--draft' in sys.argv else 96
    scene.world.color=(.034,.055,.095)
    for obj in scene.objects:
        if obj.type=='LIGHT':
            if obj.location.z>9:
                obj.data.energy*=.38
                obj.data.size_y*=.64
            if obj.location.y==8: obj.data.energy*=.22
            if obj.location.y==-15: obj.data.energy*=.56
    area((0,-9,1.25),86,.3,650,(.98,.92,.82))
for i,name in enumerate(models):
    bpy.ops.import_scene.gltf(filepath=str(out/(name+'.glb')))
    objs=list(bpy.context.selected_objects)
    # Project rows on the camera plane so the ground line stays level.
    altitude=(((len(models)-1)*.5-i)*height-1.08)/cos(pitch)
    for obj in objs:
        if obj.type!='MESH': continue
        if obj.active_material.name.startswith('Glass'):
            glass=obj.active_material.node_tree.nodes.get('Principled BSDF')
            glass.inputs['Roughness'].default_value=.185
            glass.inputs['Specular IOR Level'].default_value=.30
        if obj.active_material.name.startswith('Paint'):
            shade=obj.active_material.node_tree.nodes.get('Principled BSDF')
            shade.inputs['Base Color'].default_value=(*colors[i],1)
            shade.inputs['Coat Weight'].default_value=.76
        transform=obj.matrix_world.copy()
        for j,angle in enumerate(headings):
            copy=obj.copy()
            bpy.context.collection.objects.link(copy)
            copy.matrix_world=Matrix.Translation(((j-5.5)*width,0,altitude))@Matrix.Rotation(radians(angle),4,'Z')@transform
        bpy.data.objects.remove(obj,do_unlink=True)
scene.render.filepath=str(out/('stingray.webp' if sport else 'traffic.webp'))
bpy.ops.render.render(write_still=True)
