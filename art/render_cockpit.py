"""Bake the two Canvas fallback layers from the same editable cockpit.
blender -b art/cockpit.blend -P art/render_cockpit.py
"""
from math import radians
from pathlib import Path
import bpy, sys
from mathutils import Vector

output = Path(__file__).resolve().parent.parent/'assets'
scene = bpy.context.scene
camera = scene.camera
scene.render.engine='CYCLES'
draft='--draft' in sys.argv
scene.cycles.samples=7 if draft else 52
scene.cycles.use_adaptive_sampling=True
scene.cycles.adaptive_threshold=.036
scene.cycles.adaptive_min_samples=12 if not draft else 3
scene.cycles.max_bounces=5
scene.cycles.use_denoising=False
scene.cycles.sample_clamp_indirect=1.15
scene.render.film_transparent=True
scene.render.resolution_percentage=100
scene.render.image_settings.file_format='WEBP'
scene.render.image_settings.quality=95
scene.render.image_settings.color_mode='RGBA'
scene.view_settings.view_transform='AgX'
scene.view_settings.look='AgX - Medium High Contrast'
scene.world=bpy.data.worlds.new('Night sky')
scene.world.color=(.012,.023,.042)
for o in scene.objects:
    if o.type=='LIGHT':
        o.hide_render=True


def strip(pos, size, color, energy, target=(.08,-.48,-1.0)):
    x,y,z=pos
    bpy.ops.object.light_add(type='AREA', location=(x,-z,y))
    lamp=bpy.context.object
    lamp.data.shape='RECTANGLE'
    lamp.data.size,lamp.data.size_y=size
    lamp.data.energy=energy
    lamp.data.color=color
    x,y,z=target
    lamp.rotation_euler=(Vector((x,-z,y))-lamp.location).to_track_quat('-Z','Y').to_euler()


# Cool indirect sky entering through the windshield and driver's window.
# Avoid a head-on softbox. Light grazes the leather instead.
strip((-.31,.38,-1.24),(2.70,.83),(.41,.62,1),9.5,(.24,-.42,-.90))
strip((-.99,-.10,-.45),(.64,.53),(.41,.62,1),3.7,(-.36,-.49,-.76))
strip((1.12,.05,-.72),(.72,.23),(1,.63,.36),2.4,(.46,-.56,-1))
strip((-.12,-.03,.04),(1.4,.7),(.78,.82,1),1.32)
# Emission caught by the rim and console, including the concealed lights
# immediately below the dash. Units here are Blender radiant watts.
strip((-.218,-.392,-.93),(.33,.133),(.10,.38,1),.86,(-.19,-.46,-.65))
strip((.32,-.545,-.849),(.253,.214),(.065,.34,1),.56,(.095,-.55,-.56))
strip((.313,-.457,-.962),(1.7,.068),(.028,.13,1),.94,(.3,-.482,-1.06))
strip((.32,-.61,-.966),(1.8,.105),(.125,.035,1),1.47,(.3,-.68,-1.15))
strip((-.682,-.495,-.80),(.054,.37),(.035,.145,1),.94,(-.85,-.592,-.87))
strip((-.69,-.77,-.79),(.049,.46),(.089,.026,1),.63,(-.86,-.70,-.71))
strip((-.215,-.702,-1.004),(.54,.033),(.13,.24,1),1.65,(-.24,-1.065,-1.14))
strip((.90,-.757,-.894),(.52,.053),(.13,.12,1),1.38,(.91,-1.045,-1.14))
strip((.125,-.72,-.62),(.028,.30),(.023,.175,1),.43,(.086,-.9,-.80))
strip((.510,-.72,-.62),(.028,.30),(.047,.12,1),.49,(.54,-.90,-.80))
for name,color,power in [('Ambient light',(.015,.22,1,1),4.2),('Ambient accent',(.089,.026,.87,1),2.3)]:
    shader=bpy.data.materials[name].node_tree.nodes.get('Principled BSDF')
    shader.inputs['Emission Color'].default_value=color
    shader.inputs['Emission Strength'].default_value=power
for name in ['Bordeaux leather','Nappa leather','Soft dash leather','Microfiber','Carbon fiber']:
    mat=bpy.data.materials[name]
    nodes=mat.node_tree.nodes
    links=mat.node_tree.links
    shader=nodes.get('Principled BSDF')
    tex=nodes.new('ShaderNodeTexCoord')
    leather=name!='Carbon fiber'
    if leather:
        noise=nodes.new('ShaderNodeTexNoise')
        noise.inputs['Scale'].default_value=630
        links.new(tex.outputs['Object'],noise.inputs['Vector'])
    else:
        noise=nodes.new('ShaderNodeTexChecker')
        noise.inputs['Scale'].default_value=290
        noise.inputs['Color1'].default_value=(.014,.016,.023,1)
        noise.inputs['Color2'].default_value=(.037,.041,.053,1)
        links.new(tex.outputs['Object'],noise.inputs['Vector'])
        links.new(noise.outputs['Color'],shader.inputs['Base Color'])
        shader.inputs['Coat Weight'].default_value=.38
        shader.inputs['Coat Roughness'].default_value=.29
    bump=nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value=.16 if leather else .09
    bump.inputs['Distance'].default_value=.00034
    links.new(noise.outputs['Fac'],bump.inputs['Height'])
    links.new(bump.outputs['Normal'],shader.inputs['Normal'])


def render(name,w,h):
    scene.render.resolution_x=w
    scene.render.resolution_y=h
    scene.render.filepath=str(output/(name+'.webp'))
    bpy.ops.render.render(write_still=True)


for obj in scene.objects:
    if obj.type in {'MESH','CURVE','FONT'}:
        obj.hide_render=(obj.parent!=bpy.data.objects['CabinShell'] or
            any(word in obj.name.lower() for word in ('glass',)))
camera.data.sensor_fit='HORIZONTAL'
camera.data.lens=camera.data.sensor_width/3.6
camera.data.shift_y=-.60/3.6
# Render a matching warm key through the windshield for the passing lamp.
under='--lamp' in sys.argv
if under:
    strip((-.53,.58,-1.64),(.82,.24),(1,.677,.36),24,(-.07,-.409,-.887))
    strip((-.99,-.02,-.755),(.26,.45),(1,.632,.323),5.2,(-.31,-.48,-.90))
    strip((1.14,.17,-.939),(.59,.15),(1,.76,.5),8,(.46,-.518,-.79))
suffix='Lamp' if under else ''
render('fascia'+suffix,1440 if draft else 2520,864 if draft else 1512)

for obj in scene.objects:
    if obj.type in {'MESH','CURVE','FONT'}:
        obj.hide_render=obj.parent!=bpy.data.objects['SteeringWheel']
# Orthographic so the rotating layer stays concentric through tight corners.
base=bpy.data.objects['SteeringColumn']
camera.rotation_euler=(radians(78),0,0)
camera.location=base.location+camera.rotation_euler.to_matrix()@Vector((0,0,1))
camera.data.type='ORTHO'
camera.data.ortho_scale=.52
camera.data.shift_y=0
strip((.162,-.142,-.375),(.18,.59),(1,.78,.56),1.58,(-.17,-.485,-.72))
strip((-.475,-.319,-.277),(.125,.375),(.56,.71,1),1.28,(-.19,-.417,-.717))
render('wheel'+suffix,400 if draft else 768,400 if draft else 768)
