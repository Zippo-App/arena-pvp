"""Arena, passo 1 (Blender): importa il modello dipinto originale, lo porta alla scala del gioco
e lo divide in due parti:
  - Interior: valle, rovine e pareti interne delle montagne (tutto ciò che si vede giocando)
  - Exterior: versanti esterni delle montagne oltre la cresta e fondo del modello (non si vedono da dentro)
Uso: python arena_split.py SORGENTE.glb USCITA.blend
"""
import sys, math
import bpy, numpy as np

SRC, OUT = sys.argv[-2], sys.argv[-1]
S = 48.0                               # stessa scala del gioco
OFF = (0.0206, -0.0960, 7.225)         # in coordinate Blender (Z in alto): uguale alla versione precedente

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
obj = next(o for o in bpy.context.scene.objects if o.type == 'MESH')
bpy.context.view_layer.objects.active = obj
obj.select_set(True)
obj.scale = (S, S, S)
obj.location = OFF
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
me = obj.data
n = len(me.polygons)
cen = np.empty(n * 3, np.float32); me.polygons.foreach_get('center', cen); cen = cen.reshape(-1, 3)
nor = np.empty(n * 3, np.float32); me.polygons.foreach_get('normal', nor); nor = nor.reshape(-1, 3)
print('facce', n)

# cresta delle montagne: per ogni settore angolare, il raggio dove il terreno è più alto
r = np.hypot(cen[:, 0], cen[:, 1])
ang = (np.arctan2(cen[:, 1], cen[:, 0]) + math.pi) / (2 * math.pi)
NB = 180
b = np.minimum((ang * NB).astype(int), NB - 1)
ridge = np.zeros(NB)
for k in range(NB):
    sel = (b == k) & (r > 26)
    z = cen[sel, 2]
    top = z >= np.percentile(z, 97)          # i punti più alti del settore
    ridge[k] = np.median(r[sel][top])
ridge = np.convolve(np.r_[ridge[-3:], ridge, ridge[:3]], np.ones(7) / 7, 'valid')  # liscia
rr = ridge[b]
radial = (cen[:, 0] * nor[:, 0] + cen[:, 1] * nor[:, 1]) / np.maximum(r, 1e-6)  # >0: guarda verso l'esterno
outer = (r > rr + 1.5) | ((r > rr - 1.0) & (radial > 0.35)) | (cen[:, 2] < -3.0) | (nor[:, 2] < -0.7) & (r > 30)
print('cresta (m): min %.1f media %.1f max %.1f' % (ridge.min(), ridge.mean(), ridge.max()))
print('esterne', outer.sum(), 'interne', (~outer).sum())

# separa
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='DESELECT'); bpy.ops.object.mode_set(mode='OBJECT')
me.polygons.foreach_set('select', outer)
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.separate(type='SELECTED'); bpy.ops.object.mode_set(mode='OBJECT')
parts = [o for o in bpy.context.scene.objects if o.type == 'MESH']
for o in parts:
    o.name = o.data.name = 'Exterior' if o is not obj else 'Interior'
np.save(OUT.replace('.blend', '-ridge.npy'), ridge)
bpy.ops.wm.save_as_mainfile(filepath=OUT, compress=False)
