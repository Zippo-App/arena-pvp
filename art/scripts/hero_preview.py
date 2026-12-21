"""Anteprima di un eroe: render con luce del pomeriggio e cielo azzurro (Cycles).
Uso: python hero_preview.py EROE.blend USCITA.png [toon]"""
import sys, math, bpy
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[-3:]
SRC, OUT = args[0], args[1]
bpy.ops.wm.open_mainfile(filepath=SRC)
for o in list(bpy.data.objects):
    if o.type == 'MESH' and not o.parent: bpy.data.objects.remove(o)
mesh = next(o for o in bpy.data.objects if o.type == 'MESH')
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 48; sc.cycles.use_denoising = True
sc.render.resolution_x, sc.render.resolution_y = 520, 820
sc.render.film_transparent = False
sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (0.45, 0.65, 0.95, 1); bg.inputs[1].default_value = 0.9
# pavimento erboso
bpy.ops.mesh.primitive_plane_add(size=20, location=(0, 0, 0))
fl = bpy.context.active_object; m = bpy.data.materials.new('fl'); m.use_nodes = True
m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.25, 0.42, 0.12, 1)
m.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 1
fl.data.materials.append(m)
# appoggia i piedi a terra
import mathutils
bb = [mesh.matrix_world @ mathutils.Vector(c) for c in mesh.bound_box]
zmin = min(v.z for v in bb); zmax = max(v.z for v in bb)
fl.location.z = zmin
H = zmax - zmin
sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 3.2; sun.color = (1.0, 0.9, 0.78); sun.angle = math.radians(6)
so = bpy.data.objects.new('sun', sun); sc.collection.objects.link(so); so.rotation_euler = (math.radians(50), 0, math.radians(-35))
rim = bpy.data.lights.new('rim', 'AREA'); rim.energy = 120 * H; rim.size = 2; rim.color = (0.8, 0.9, 1.0)
ro = bpy.data.objects.new('rim', rim); sc.collection.objects.link(ro); ro.location = (-1.5, 2.5, zmin + H * 1.3)
ro.rotation_euler = (mathutils.Vector((0, 0, zmin + H * 0.6)) - ro.location).to_track_quat('-Z', 'Y').to_euler()
cam = bpy.data.cameras.new('cam'); cam.lens = 50
co = bpy.data.objects.new('cam', cam); sc.collection.objects.link(co); sc.camera = co
co.location = (H * 0.9, -H * 2.6, zmin + H * 0.62)
co.rotation_euler = (mathutils.Vector((0, 0, zmin + H * 0.5)) - co.location).to_track_quat('-Z', 'Y').to_euler()
sc.render.filepath = OUT
bpy.ops.render.render(write_still=True)
