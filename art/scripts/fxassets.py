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
# stesse misure del muro vecchio (5 x 3,2 x 0,9): colonne a tutta altezza, attaccate, chiuse sopra
cols = []
n = 6
ws = [random.uniform(0.85, 1.15) for _ in range(n)]
ws = [w * W / sum(ws) for w in ws]
x = -W / 2
for i, w in enumerate(ws):
    h = Hh + random.uniform(-0.08, 0.12)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x + w / 2, 0, h / 2))
    o = bpy.context.object
    o.scale = (w + 0.04, D * random.uniform(0.98, 1.04), h)
    bpy.ops.object.transform_apply(scale=True)
    bev = o.modifiers.new('b', 'BEVEL'); bev.width = 0.05; bev.segments = 1
    bpy.ops.object.modifier_apply(modifier='b')
    sub = o.modifiers.new('s', 'SUBSURF'); sub.levels = 2; sub.subdivision_type = 'SIMPLE'
    bpy.ops.object.modifier_apply(modifier='s')
    off = Vector((random.random() * 50, random.random() * 50, random.random() * 50))
    tilt = random.uniform(-0.08, 0.08)
    cx = x + w / 2
    for v in o.data.vertices:
        # superficie irregolare solo verso l'esterno: niente facce rovesciate, niente buchi
        nx = 1 if v.co.y > 0 else -1
        bump = (noise.noise(v.co * 1.6 + off) * 0.5 + 0.5) * 0.06
        if abs(v.co.y) > D * 0.4:
            v.co.y += nx * bump
        if v.co.z > h - 0.06:  # cima un po' inclinata, ma sempre piatta e chiusa
            v.co.z += tilt * (v.co.x - cx)
    cols.append(o)
    x += w
for o in cols: o.select_set(True)
bpy.context.view_layer.objects.active = cols[0]
bpy.ops.object.join()
wall = bpy.context.object
bpy.context.scene.cursor.location = (0, 0, 0)
bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
finish(wall, 'Wall')
# striscia di muschio continua in cima (come il muro vecchio: 5,2 x 0,3 x 1,1)
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, Hh + 0.08))
mo = bpy.context.object
mo.scale = (W + 0.2, D + 0.2, 0.26)
bpy.ops.object.transform_apply(scale=True)
bev = mo.modifiers.new('b', 'BEVEL'); bev.width = 0.1; bev.segments = 2
bpy.ops.object.modifier_apply(modifier='b')
sub = mo.modifiers.new('s', 'SUBSURF'); sub.levels = 2; sub.subdivision_type = 'SIMPLE'
bpy.ops.object.modifier_apply(modifier='s')
for v in mo.data.vertices:
    if v.co.z > Hh + 0.1:
        v.co.z += (noise.noise(v.co * 1.5 + Vector((4, 4, 4))) * 0.5 + 0.5) * 0.12
bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
finish(mo, 'WallMoss', smooth=True)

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
import bmesh as _bm
for nm in ['Wall', 'WallMoss', 'Rock', 'Boulder', 'Mound']:
    bm = _bm.new(); bm.from_mesh(bpy.data.objects[nm].data)
    print('CHECK', nm, 'bordi aperti:', sum(1 for e in bm.edges if not e.is_manifold), 'dim', [round(x, 2) for x in bpy.data.objects[nm].dimensions])
    bm.free()
print('OK', [o.name for o in bpy.data.objects])
