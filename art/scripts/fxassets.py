"""Modelli 3D per gli effetti di Oren: rocce, spuntoni, macigno, muro, cumulo di terra.
Ogni oggetto ha UV (per la grana della pietra del gioco). I colori li mette il gioco."""
import bpy, bmesh, math, random
from mathutils import Vector, noise

random.seed(7)
bpy.ops.wm.read_factory_settings(use_empty=True)


def finish(obj, name, smooth=False):
    obj.name = name
    obj.data.name = name
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.cube_project(cube_size=1.0)
    bpy.ops.object.mode_set(mode='OBJECT')
    for p in obj.data.polygons:
        p.use_smooth = smooth
    obj.select_set(False)
    return obj


def rock(name, size, seed, squash=(1, 1, 1), detail=2, rough=0.35, flat_bottom=False):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=detail, radius=1)
    o = bpy.context.object
    off = Vector((seed * 3.1, seed * 1.7, seed * 2.3))
    for v in o.data.vertices:
        p = v.co.copy()
        n = noise.noise(p * 1.3 + off) * rough + noise.noise(p * 3.1 + off) * rough * 0.35
        v.co = p * (1 + n)
        v.co.x *= squash[0]; v.co.y *= squash[1]; v.co.z *= squash[2]
        if flat_bottom and v.co.z < -0.55 * squash[2]:
            v.co.z = -0.55 * squash[2]
    o.scale = (size, size, size)
    # sfaccettature nette: stile pietra scolpita
    mod = o.modifiers.new('d', 'DECIMATE'); mod.ratio = 0.55
    bpy.ops.object.modifier_apply(modifier='d')
    return finish(o, name)


# --- rocce ---
rock('Rock', 0.32, 1, squash=(1.0, 0.9, 0.85))
for i in range(3):
    rock(f'Chunk{i}', 0.14, 10 + i, squash=(1, 0.8 + 0.2 * i, 0.7), detail=1, rough=0.5)

# --- spuntone (scossa sismica): punta irregolare alta 1 m, base al punto 0 ---
def spike(name, seed):
    bpy.ops.mesh.primitive_cone_add(vertices=5, radius1=0.45, radius2=0.04, depth=1.6, location=(0, 0, 0.8))
    o = bpy.context.object
    bpy.ops.object.transform_apply(location=True)
    me = o.data
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=2, use_grid_fill=True)
    bm.to_mesh(me); bm.free()
    off = Vector((seed, seed * 2, seed * 3))
    for v in me.vertices:
        k = 1 - v.co.z / 1.6
        v.co.x += noise.noise(v.co * 3.5 + off) * 0.22 * k + 0.15 * (v.co.z / 1.6) ** 2
        v.co.y += noise.noise(v.co * 3.5 + off + Vector((5, 0, 0))) * 0.22 * k
        v.co.z += noise.noise(v.co * 4 + off + Vector((0, 5, 0))) * 0.08
    return finish(o, name)

spike('Spike0', 1.0)
spike('Spike1', 4.0)

# --- macigno di Rock Tomp con cappello di muschio ---
rock('Boulder', 2.2, 3, squash=(1.05, 1.0, 0.9), detail=3, rough=0.3)
bo = bpy.data.objects['Boulder']
moss = bo.copy(); moss.data = bo.data.copy(); bpy.context.collection.objects.link(moss)
bm = bmesh.new(); bm.from_mesh(moss.data)
top = max(v.co.z for v in bm.verts)
bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().z < top * 0.45 + noise.noise(f.calc_center_median() * 1.5) * 0.35], context='FACES')
bm.to_mesh(moss.data); bm.free()
mod = moss.modifiers.new('s', 'SOLIDIFY'); mod.thickness = 0.14; mod.offset = 1
bpy.context.view_layer.objects.active = moss
bpy.ops.object.modifier_apply(modifier='s')
finish(moss, 'BoulderMoss')

# --- muro di roccia: 5 x 3.2 x 0.9, base al punto 0, lungo X ---
W, Hh, D = 5.0, 3.2, 0.9
cols, caps = [], []
n = 7
x = -W / 2
ws = [random.uniform(0.8, 1.2) for _ in range(n)]
ws = [w * W / sum(ws) for w in ws]
for i, w in enumerate(ws):
    h = Hh * random.uniform(0.86, 1.04)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x + w / 2, random.uniform(-0.06, 0.06), h / 2))
    o = bpy.context.object
    o.scale = (w * 0.98, D * random.uniform(0.85, 1.1), h)
    o.rotation_euler = (random.uniform(-0.04, 0.04), random.uniform(-0.05, 0.05), random.uniform(-0.06, 0.06))
    bpy.ops.object.transform_apply(scale=True, rotation=True)
    bev = o.modifiers.new('b', 'BEVEL'); bev.width = 0.06; bev.segments = 1
    bpy.ops.object.modifier_apply(modifier='b')
    sub = o.modifiers.new('s', 'SUBSURF'); sub.levels = 2; sub.subdivision_type = 'SIMPLE'
    bpy.ops.object.modifier_apply(modifier='s')
    off = Vector((random.random() * 50, random.random() * 50, random.random() * 50))
    tilt = random.uniform(-0.35, 0.35)
    for v in o.data.vertices:
        v.co += Vector((noise.noise(v.co * 1.8 + off), noise.noise(v.co * 1.8 + off + Vector((3, 0, 0))), 0)) * 0.09
        if v.co.z > h * 0.9:  # cima spezzata e inclinata
            v.co.z += tilt * (v.co.x - (x + w / 2)) + noise.noise(v.co * 3 + off) * 0.15
    deci = o.modifiers.new('d', 'DECIMATE'); deci.ratio = 0.5
    bpy.ops.object.modifier_apply(modifier='d')
    cols.append(o)
    if random.random() < 0.6:  # ciuffo di muschio sulla cima
        top = max(v.co.z for v in o.data.vertices)
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=1, location=(x + w / 2, 0, top - 0.05))
        c = bpy.context.object
        c.scale = (w * 0.42, D * 0.5, 0.14)
        bpy.ops.object.transform_apply(scale=True)
        caps.append(c)
    x += w
for o in cols: o.select_set(True)
bpy.context.view_layer.objects.active = cols[0]
bpy.ops.object.join()
finish(bpy.context.object, 'Wall')
bpy.ops.object.select_all(action='DESELECT')
for o in caps: o.select_set(True)
bpy.context.view_layer.objects.active = caps[0]
bpy.ops.object.join()
finish(bpy.context.object, 'WallMoss', smooth=True)

# --- cumulo di terra della talpa: base al punto 0 ---
bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=8, radius=1)
mound = bpy.context.object
bm = bmesh.new(); bm.from_mesh(mound.data)
bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -0.01], context='VERTS')
bm.to_mesh(mound.data); bm.free()
for v in mound.data.vertices:
    v.co.z *= 0.45
    v.co *= 1 + noise.noise(v.co * 2.2 + Vector((2, 3, 4))) * 0.25
mound.scale = (0.75, 0.95, 0.75)
finish(mound, 'Mound')

# il gioco usa Y in alto: l'esportatore glTF converte da solo
bpy.ops.export_scene.gltf(filepath='/home/claude/anim/oren-fx.glb', export_format='GLB', export_materials='NONE',
                          export_normals=True, export_texcoords=True)
bpy.ops.wm.save_as_mainfile(filepath='/home/claude/anim/oren-fx.blend')
print('OK', [o.name for o in bpy.data.objects])
