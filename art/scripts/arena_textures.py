"""Arena, passo 2 (Blender): disegna con i nodi le tessiture di dettaglio ripetibili (senza cuciture)
che il gioco stende sopra il colore dipinto dell'arena: roccia, erba, terra.
Ogni tessitura è calcolata su un toro in 4D, così il bordo destro combacia col sinistro e quello alto col basso.
Uscita: DIR/{rock,grass,dirt}-{h,l}.png (rilievo e luminosità, in scala di grigi)
Uso: python arena_textures.py DIR
"""
import sys, math, os
import bpy

OUT = sys.argv[-1]
os.makedirs(OUT, exist_ok=True)
RES = 1024

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
sc.cycles.device = 'CPU'
sc.cycles.samples = 4
bpy.ops.mesh.primitive_plane_add(size=2)
plane = bpy.context.active_object
mat = bpy.data.materials.new('bake'); mat.use_nodes = True
plane.data.materials.append(mat)
nt = mat.node_tree; N = nt.nodes; L = nt.links
for n in list(N): N.remove(n)
out = N.new('ShaderNodeOutputMaterial')
emit = N.new('ShaderNodeEmission'); L.new(emit.outputs[0], out.inputs['Surface'])
img_node = N.new('ShaderNodeTexImage')

# coordinate sul toro: (cos u, sin u, cos v) + W = sin v, con circonferenza 1
uv = N.new('ShaderNodeTexCoord')
sep = N.new('ShaderNodeSeparateXYZ'); L.new(uv.outputs['UV'], sep.inputs[0])
def math_(op, a, b=None, v=None):
    m = N.new('ShaderNodeMath'); m.operation = op
    for i, x in enumerate((a, b)):
        if x is None: continue
        if isinstance(x, (int, float)): m.inputs[i].default_value = x
        else: L.new(x, m.inputs[i])
    return m.outputs[0]
R = 1 / (2 * math.pi)
au = math_('MULTIPLY', sep.outputs[0], 2 * math.pi)
av = math_('MULTIPLY', sep.outputs[1], 2 * math.pi)
comb = N.new('ShaderNodeCombineXYZ')
L.new(math_('MULTIPLY', math_('COSINE', au), R), comb.inputs[0])
L.new(math_('MULTIPLY', math_('SINE', au), R), comb.inputs[1])
L.new(math_('MULTIPLY', math_('COSINE', av), R), comb.inputs[2])
W = math_('MULTIPLY', math_('SINE', av), R)
P = comb.outputs[0]

def noise(scale, detail=6, rough=0.55, seed=0.0, dist=0.0):
    t = N.new('ShaderNodeTexNoise'); t.noise_dimensions = '4D'
    L.new(math_('ADD', P, None) if False else P, t.inputs['Vector'])
    L.new(math_('ADD', W, seed * 7.31), t.inputs['W'])
    t.inputs['Scale'].default_value = scale; t.inputs['Detail'].default_value = detail
    t.inputs['Roughness'].default_value = rough; t.inputs['Distortion'].default_value = dist
    return t.outputs['Fac']

def voronoi(scale, feature='F1', seed=0.0, out='Distance', rand=1.0):
    t = N.new('ShaderNodeTexVoronoi'); t.voronoi_dimensions = '4D'; t.feature = feature
    # deformo un po' le celle con del rumore, così le crepe non sono dritte
    warp = N.new('ShaderNodeVectorMath'); warp.operation = 'ADD'
    L.new(P, warp.inputs[0])
    nz = N.new('ShaderNodeTexNoise'); nz.noise_dimensions = '4D'
    L.new(P, nz.inputs['Vector']); L.new(math_('ADD', W, seed * 3.1 + 11), nz.inputs['W'])
    nz.inputs['Scale'].default_value = scale * 0.8; nz.inputs['Detail'].default_value = 3
    sc_ = N.new('ShaderNodeVectorMath'); sc_.operation = 'SCALE'
    sub = N.new('ShaderNodeVectorMath'); sub.operation = 'SUBTRACT'
    L.new(nz.outputs['Color'], sub.inputs[0]); sub.inputs[1].default_value = (0.5, 0.5, 0.5)
    L.new(sub.outputs[0], sc_.inputs[0]); sc_.inputs['Scale'].default_value = 0.35 / scale
    L.new(sc_.outputs[0], warp.inputs[1])
    L.new(warp.outputs[0], t.inputs['Vector']); L.new(math_('ADD', W, seed * 5.7), t.inputs['W'])
    t.inputs['Scale'].default_value = scale; t.inputs['Randomness'].default_value = rand
    o = t.outputs[out]
    if out == 'Color':
        s = N.new('ShaderNodeSeparateColor'); L.new(o, s.inputs[0]); return s.outputs[0]
    return o

def smooth(x, a, b):
    m = N.new('ShaderNodeMapRange'); m.interpolation_type = 'SMOOTHSTEP'
    L.new(x, m.inputs['Value']); m.inputs['From Min'].default_value = a; m.inputs['From Max'].default_value = b
    return m.outputs[0]

def mix(*terms):   # somma pesata: (uscita, peso), ...
    acc = None
    for o, w in terms:
        t = math_('MULTIPLY', o, w)
        acc = t if acc is None else math_('ADD', acc, t)
    return acc

def bake(value, name):
    img = bpy.data.images.new(name, RES, RES, float_buffer=True, is_data=True)
    img_node.image = img
    N.active = img_node
    L.new(value, emit.inputs['Color'])
    plane.select_set(True); bpy.context.view_layer.objects.active = plane
    bpy.ops.object.bake(type='EMIT')
    img.filepath_raw = os.path.join(OUT, name + '.png'); img.file_format = 'PNG'
    sc.view_settings.view_transform = 'Standard'
    img.save()
    print('cotta', name)

# --- ROCCIA: grana a più scale, crepe grandi e piccole, scaglie piatte
cr_big = smooth(voronoi(3.5, 'DISTANCE_TO_EDGE', 1), 0.0, 0.025)
cr_small = smooth(voronoi(9, 'DISTANCE_TO_EDGE', 2), 0.0, 0.015)
slabs = voronoi(3.5, 'F1', 1, 'Color')                      # ogni scaglia un po' più chiara o scura
rock_h = mix((noise(2.5, 8, 0.6, 1), 0.45), (noise(11, 6, 0.6, 2), 0.25), (cr_big, 0.10), (cr_small, 0.05), (slabs, 0.08))
bake(rock_h, 'rock-h')
rock_l = mix((noise(2.5, 8, 0.6, 1), 0.34), (noise(40, 3, 0.5, 3), 0.20), (cr_big, 0.08), (cr_small, 0.05), (slabs, 0.12), (noise(1.2, 3, 0.5, 4), 0.20))
bake(rock_l, 'rock-l')

# --- ERBA: tanti fili visti dall'alto (puntini allungati), ciuffi più scuri e più chiari
blades = voronoi(70, 'F1', 5, 'Color', 1.0)
blades2 = voronoi(140, 'F1', 6, 'Color', 1.0)
tufts = noise(6, 4, 0.5, 7)
grass_h = mix((blades, 0.4), (blades2, 0.3), (tufts, 0.3))
bake(grass_h, 'grass-h')
grass_l = mix((blades, 0.35), (blades2, 0.30), (tufts, 0.25), (noise(2, 3, 0.5, 8), 0.15))
bake(grass_l, 'grass-l')

# --- TERRA: sassolini (celle rotonde), grana fine, crepe secche leggere
peb = math_('SUBTRACT', 1.0, smooth(voronoi(16, 'F1', 9), 0.05, 0.42))
peb2 = math_('SUBTRACT', 1.0, smooth(voronoi(38, 'F1', 10), 0.05, 0.40))
pebc = voronoi(16, 'F1', 9, 'Color')
dry = smooth(voronoi(5, 'DISTANCE_TO_EDGE', 11), 0.0, 0.025)
dirt_h = mix((peb, 0.45), (peb2, 0.25), (noise(60, 3, 0.5, 12), 0.25), (dry, 0.05))
bake(dirt_h, 'dirt-h')
dirt_l = mix((math_('MULTIPLY', peb, pebc), 0.40), (peb2, 0.15), (noise(60, 3, 0.5, 12), 0.25), (dry, 0.05), (noise(3, 3, 0.5, 13), 0.15))
bake(dirt_l, 'dirt-l')
