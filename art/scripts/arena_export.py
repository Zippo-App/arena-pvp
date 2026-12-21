"""Arena, passo 4 (Blender): esporta Interior ed Exterior (a piena risoluzione) in un .glb
che lo script build-arena.mjs alleggerisce per il gioco.
Uso: python arena_export.py arena-split.blend USCITA.glb
"""
import sys, bpy
BLEND, OUT = sys.argv[-2:]
bpy.ops.wm.open_mainfile(filepath=BLEND)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_image_format='AUTO', export_tangents=False,
                          export_texcoords=True, export_normals=True, export_apply=True)
