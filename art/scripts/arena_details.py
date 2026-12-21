"""Arena, passo 3 (Blender): dettagli sparsi sull'arena (ciuffi d'erba, sassi, fiori).
Crea i modelli base e sceglie dove metterli guardando il modello dell'arena: solo dove si cammina
(griglia delle collisioni), su superfici quasi piane, sull'erba (verde dipinto) o sulla terra.
Ogni copia prende il colore del terreno sotto di sé, così si fonde con la pittura.
Uscita: DIR/details-protos.glb (modelli base) e DIR/details.json (posizioni, in coordinate del gioco: Y in alto)
Uso: python arena_details.py arena-split.blend arena-grid.bin DIR
"""
import sys, math, json, os
import bpy, bmesh, numpy as np

BLEND, GRID, OUT = sys.argv[-3:]
rng = np.random.default_rng(7)
bpy.ops.wm.open_mainfile(filepath=BLEND)
obj = bpy.data.objects['Interior']
# l'interno e i prati nuovi in un'unica mesh temporanea
tmp = obj.copy(); tmp.data = obj.data.copy(); bpy.context.collection.objects.link(tmp)
obj.data.calc_loop_triangles(); NT_INT = len(obj.data.loop_triangles)   # i triangoli dopo questi sono i prati nuovi
if 'Patches' in bpy.data.objects:
    pt = bpy.data.objects['Patches'].copy(); pt.data = bpy.data.objects['Patches'].data.copy(); bpy.context.collection.objects.link(pt)
    bpy.ops.object.select_all(action='DESELECT'); pt.select_set(True); tmp.select_set(True)
    bpy.context.view_layer.objects.active = tmp; bpy.ops.object.join()
me = tmp.data

# --- colore dipinto (texture base) come array
img = next(n.image for n in obj.material_slots[0].material.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image and n.image.colorspace_settings.name == 'sRGB')
IW, IH = img.size
px = np.empty(IW * IH * 4, np.float32); img.pixels.foreach_get(px); px = px.reshape(IH, IW, 4)[:, :, :3]
def color_at(uv):
    x = np.clip((uv[:, 0] % 1) * IW, 0, IW - 1).astype(int); y = np.clip((uv[:, 1] % 1) * IH, 0, IH - 1).astype(int)
    # media 3x3 per non prendere un pixel isolato
    acc = np.zeros((len(uv), 3), np.float32)
    for dx in (-2, 0, 2):
        for dy in (-2, 0, 2):
            acc += px[np.clip(y + dy, 0, IH - 1), np.clip(x + dx, 0, IW - 1)]
    return acc / 9

# --- triangoli dell'interno
nv = len(me.vertices); co = np.empty(nv * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
me.calc_loop_triangles()
nt = len(me.loop_triangles)
tv = np.empty(nt * 3, np.int32); me.loop_triangles.foreach_get('vertices', tv); tv = tv.reshape(-1, 3)
tl = np.empty(nt * 3, np.int32); me.loop_triangles.foreach_get('loops', tl); tl = tl.reshape(-1, 3)
uvs = np.empty(len(me.loops) * 2, np.float32); me.uv_layers.active.data.foreach_get('uv', uvs); uvs = uvs.reshape(-1, 2)
a, b, c = co[tv[:, 0]], co[tv[:, 1]], co[tv[:, 2]]
cr = np.cross(b - a, c - a); area = np.linalg.norm(cr, axis=1) / 2; nrm = cr / np.maximum(area[:, None] * 2, 1e-9)

# --- griglia: dove si cammina (in coordinate del gioco x, z = -y di Blender)
g = open(GRID, 'rb').read(); h = np.frombuffer(g[:32], np.int32)
GW, GD, GK = h[:3]; gx0, gz0, GR = h[3] / 1000, h[4] / 1000, h[5] / 1000
grid = np.frombuffer(g[32:], np.int16).reshape(GD, GW, GK)
def walk_ok(p):  # la superficie è una di quelle su cui si sta in piedi
    i = ((p[:, 0] - gx0) / GR).astype(int); j = ((-p[:, 1] - gz0) / GR).astype(int)
    ok = (i >= 0) & (j >= 0) & (i < GW) & (j < GD)
    res = np.zeros(len(p), bool)
    cell = grid[np.clip(j, 0, GD - 1), np.clip(i, 0, GW - 1)]
    for k in range(GK):
        y = np.abs(cell[:, k]) / 100 - 20
        res |= (cell[:, k] > 0) & (np.abs(y - p[:, 2]) < 0.35)
    return res & ok

def sample(n, face_ok, density_fn=None):
    w = area * face_ok
    f = rng.choice(nt, size=n * 3, p=w / w.sum())
    r1, r2 = rng.random(len(f)), rng.random(len(f))
    s = np.sqrt(r1); u, v = 1 - s, s * (1 - r2); wgt = s * r2
    p = a[f] * u[:, None] + b[f] * v[:, None] + c[f] * wgt[:, None]
    uv = uvs[tl[f, 0]] * u[:, None] + uvs[tl[f, 1]] * v[:, None] + uvs[tl[f, 2]] * wgt[:, None]
    return f, p, uv

def kind(col):
    r_, g_, b_ = col[:, 0], col[:, 1], col[:, 2]
    green = (g_ - np.maximum(r_, b_) > 0.025) & (g_ > 0.18)
    dirt = ~green & (r_ - b_ > 0.10) & (r_ > 0.35)
    return green, dirt

flat = nrm[:, 2] > 0.86

def thin(p, mind):  # niente copie troppo vicine fra loro
    keep = []; cells = {}
    for i, q in enumerate(p):
        key = (int(q[0] // mind), int(q[1] // mind))
        near = False
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for j in cells.get((key[0] + dx, key[1] + dy), ()):
                    if (p[j][0] - q[0]) ** 2 + (p[j][1] - q[1]) ** 2 < mind * mind: near = True; break
        if not near:
            keep.append(i); cells.setdefault(key, []).append(i)
    return np.array(keep, int)

# rumore a macchie per raggruppare i ciuffi (prati più folti e radure)
def patch(p, scale, seed):
    ph = np.random.default_rng(seed).random(6) * 6.28
    return (np.sin(p[:, 0] / scale + ph[0]) * np.sin(p[:, 1] / scale * 1.3 + ph[1]) + 0.6 * np.sin((p[:, 0] + p[:, 1]) / (scale * 0.6) + ph[2])) * 0.5 + 0.5

out = {}
def to_game(p):  # Blender (x, y, z) -> gioco (x, z, -y)
    return np.stack([p[:, 0], p[:, 2], -p[:, 1]], 1)
def emit(name, f, p, col, scale, tilt=1.0):
    n = nrm[f] * tilt + np.array([0, 0, 1.0]) * (1 - tilt); n /= np.linalg.norm(n, axis=1)[:, None]
    out[name] = {
        'pos': np.round(to_game(p), 3).ravel().tolist(),
        'up': np.round(to_game(n), 3).ravel().tolist(),
        'yaw': np.round(rng.random(len(p)) * 6.283, 3).tolist(),
        'scale': np.round(scale, 3).tolist(),
        'color': np.round(np.clip(col, 0, 1), 3).ravel().tolist(),
    }
    print(name, len(p))

# ciuffi d'erba (più fitti sui prati nuovi, che altrimenti sembrano lisci)
f, p, uv = sample(60000, flat * (1 + 2.0 * (np.arange(nt) >= NT_INT)))
col = color_at(uv); green, dirt = kind(col)
dens = patch(p, 3.0, 1)
keep = green & walk_ok(p) & (rng.random(len(p)) < 0.25 + 0.75 * dens)
f, p, col = f[keep], p[keep], col[keep]
k = thin(p, 0.32); f, p, col = f[k], p[k], col[k]
var = rng.integers(0, 3, len(p))
for v in range(3):
    s = var == v
    emit(f'Tuft{v}', f[s], p[s], col[s] * 1.05, 0.75 + rng.random(s.sum()) * 0.6, 0.6)

# fiori, a gruppetti sull'erba
f, p, uv = sample(9000, flat)
col = color_at(uv); green, _ = kind(col)
keep = green & walk_ok(p) & (patch(p, 2.2, 5) > 0.78)
f, p = f[keep], p[keep]
k = thin(p, 0.45); f, p = f[k][:900], p[k][:900]
var = rng.integers(0, 3, len(p))
for v in range(3):
    s = var == v
    emit(f'Flower{v}', f[s], p[s], np.ones((s.sum(), 3)), 0.8 + rng.random(s.sum()) * 0.5, 0.3)

# sassi: soprattutto ai bordi dei sentieri e sotto le rocce
f, p, uv = sample(16000, nrm[:, 2] > 0.7)
col = color_at(uv); green, dirt = kind(col)
keep = walk_ok(p) & ((dirt & (rng.random(len(p)) < 0.35)) | (~green & ~dirt & (rng.random(len(p)) < 0.5)) | (green & (rng.random(len(p)) < 0.04)))
f, p, col = f[keep], p[keep], col[keep]
k = thin(p, 0.7); f, p, col = f[k], p[k], col[k]
grey = col.mean(1, keepdims=True)
stone = np.clip(grey * 0.6 + col * 0.25 + 0.12, 0, 1)
sz = np.where(rng.random(len(p)) < 0.12, 0.35 + rng.random(len(p)) * 0.35, 0.10 + rng.random(len(p)) * 0.18)
var = rng.integers(0, 3, len(p))
for v in range(3):
    s = var == v
    emit(f'Pebble{v}', f[s], p[s], stone[s], sz[s], 0.8)

# piante a foglie larghe e felci: ai piedi delle rocce e delle pareti; fiori a spiga sparsi sul prato
def near_wall(p, rad=3):
    i = ((p[:, 0] - gx0) / GR).astype(int); j = ((-p[:, 1] - gz0) / GR).astype(int)
    res = np.zeros(len(p), bool)
    for dj in range(-rad, rad + 1):
        for di in range(-rad, rad + 1):
            jj = np.clip(j + dj, 0, GD - 1); ii = np.clip(i + di, 0, GW - 1)
            cell = grid[jj, ii]
            top = np.abs(cell).max(1) / 100 - 20
            res |= (cell[:, 0] == 0) | ((cell > 0).any(1) & (top > p[:, 2] + 1.6))
    return res
f, p, uv = sample(40000, flat)
col = color_at(uv); green, dirt = kind(col)
base_ok = walk_ok(p) & ~dirt
wall = near_wall(p)
for name, want, mind, k in (('Leafy', 260, 1.4, 0.55), ('Fern', 320, 1.1, 0.45)):
    sel = base_ok & wall & (rng.random(len(p)) < k)
    ff, pp, cc = f[sel], p[sel], col[sel]
    kk = thin(pp, mind)[:want]
    var = rng.integers(0, 2, len(kk))
    for v in range(2):
        s_ = var == v
        emit(f'{name}{v}', ff[kk][s_], pp[kk][s_], np.clip(cc[kk][s_] * 0.5 + np.array([0.30, 0.42, 0.22]), 0, 1), 0.8 + rng.random(s_.sum()) * 0.7, 0.4)
sel = base_ok & green & (patch(p, 4.0, 9) > 0.72) & (rng.random(len(p)) < 0.5)
ff, pp = f[sel], p[sel]; kk = thin(pp, 0.8)[:260]
var = rng.integers(0, 2, len(kk))
for v in range(2):
    s_ = var == v
    emit(f'Spike{v}', ff[kk][s_], pp[kk][s_], np.ones((s_.sum(), 3)), 0.8 + rng.random(s_.sum()) * 0.5, 0.2)

with open(os.path.join(OUT, 'details.json'), 'w') as fh:
    json.dump(out, fh)

# ---------------- modelli base ----------------
bpy.ops.wm.read_factory_settings(use_empty=True)
def mesh_obj(name, verts, faces, cols=None):
    m = bpy.data.meshes.new(name); m.from_pydata(verts, [], faces); m.update()
    if cols is not None:
        ca = m.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
        for poly in m.polygons:
            for li in poly.loop_indices:
                ca.data[li].color = (*cols[m.loops[li].vertex_index], 1.0)
    o = bpy.data.objects.new(name, m); bpy.context.collection.objects.link(o)
    mat = bpy.data.materials.new(name + 'Mat'); o.data.materials.append(mat)
    return o

def tuft(name, blades, h, spread, seed):
    r = np.random.default_rng(seed); V, F, C = [], [], []
    for i in range(blades):
        ang = r.random() * 6.283; d = r.random() * spread
        x0, y0 = math.cos(ang) * d, math.sin(ang) * d
        face = r.random() * 6.283; w = 0.04 + r.random() * 0.03
        bh = h * (0.6 + r.random() * 0.5); lean = 0.15 + r.random() * 0.35
        lx, ly = math.cos(ang) * lean * bh, math.sin(ang) * lean * bh
        ox, oy = math.cos(face) * w, math.sin(face) * w
        # filo a 2 segmenti: base larga, metà, punta piegata in fuori
        pts = [(x0 - ox, y0 - oy, 0), (x0 + ox, y0 + oy, 0),
               (x0 - ox * 0.6 + lx * 0.35, y0 - oy * 0.6 + ly * 0.35, bh * 0.55), (x0 + ox * 0.6 + lx * 0.35, y0 + oy * 0.6 + ly * 0.35, bh * 0.55),
               (x0 + lx, y0 + ly, bh)]
        k = len(V); V += pts
        tone = 0.85 + r.random() * 0.3
        C += [(0.42 * tone,) * 3, (0.42 * tone,) * 3, (0.75 * tone,) * 3, (0.75 * tone,) * 3, (min(1, 1.0 * tone),) * 3]
        F += [(k, k + 1, k + 3, k + 2), (k + 2, k + 3, k + 4)]
    return mesh_obj(name, V, F, C)

tuft('Tuft0', 8, 0.42, 0.10, 1)
tuft('Tuft1', 11, 0.55, 0.14, 2)
tuft('Tuft2', 6, 0.32, 0.08, 3)

def flower(name, petal, center, seed, n=5):
    r = np.random.default_rng(seed); V, F, C = [], [], []
    stem_h = 0.28 + r.random() * 0.08
    # gambo (due quadrati incrociati, sottili)
    for a in (0, math.pi / 2):
        ox, oy = math.cos(a) * 0.008, math.sin(a) * 0.008; k = len(V)
        V += [(-ox, -oy, 0), (ox, oy, 0), (ox, oy, stem_h), (-ox, -oy, stem_h)]; C += [(0.18, 0.40, 0.12)] * 4
        F += [(k, k + 1, k + 2, k + 3)]
    # foglie
    for a in (0.6, 3.6):
        k = len(V); V += [(0, 0, 0.05), (math.cos(a) * 0.09, math.sin(a) * 0.09, 0.11), (math.cos(a + 0.4) * 0.05, math.sin(a + 0.4) * 0.05, 0.13)]
        C += [(0.22, 0.45, 0.14)] * 3; F += [(k, k + 1, k + 2)]
    # corolla
    k0 = len(V); V.append((0, 0, stem_h + 0.012)); C.append(center)
    for i in range(n):
        a0 = i / n * 6.283; a1 = a0 + 6.283 / n * 0.5; a2 = a0 + 6.283 / n
        k = len(V)
        V += [(math.cos(a0) * 0.025, math.sin(a0) * 0.025, stem_h), (math.cos(a1) * 0.07, math.sin(a1) * 0.07, stem_h + 0.02), (math.cos(a2) * 0.025, math.sin(a2) * 0.025, stem_h)]
        C += [petal] * 3; F += [(k0, k, k + 1), (k0, k + 1, k + 2)]
    return mesh_obj(name, V, F, C)

flower('Flower0', (0.95, 0.95, 0.92), (0.95, 0.75, 0.15), 1)       # margherita
flower('Flower1', (0.98, 0.80, 0.18), (0.85, 0.45, 0.10), 2, 6)    # gialla
flower('Flower2', (0.62, 0.45, 0.90), (0.95, 0.90, 0.50), 3)       # lilla

def pebble(name, seed, sub=2):
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=0.5)
    r = np.random.default_rng(seed); sx, sy, sz = 1.0, 0.7 + r.random() * 0.3, 0.45 + r.random() * 0.2
    ph = r.random(6) * 6.28
    for v in bm.verts:
        x, y, z = v.co
        d = 1 + 0.10 * math.sin(x * 7 + ph[0]) * math.sin(y * 6 + ph[1]) + 0.08 * math.sin(z * 9 + ph[2]) + 0.05 * math.sin((x + y) * 13 + ph[3])
        v.co = (x * sx * d, y * sy * d, max(z, -0.15) * sz * d + 0.12 * sz)
    m = bpy.data.meshes.new(name); bm.to_mesh(m); bm.free()
    for poly in m.polygons: poly.use_smooth = False
    o = bpy.data.objects.new(name, m); bpy.context.collection.objects.link(o)
    o.data.materials.append(bpy.data.materials.new(name + 'Mat'))
    return o

def leaf_strip(V, F, C, root, ang, length, width, droop, rise, segs=6, col0=(0.35, 0.55, 0.25), col1=(0.6, 0.8, 0.4), lobes=0):
    """foglia: striscia curva con profilo a goccia (o fronda divisa in lobi), piegata verso il basso"""
    ca, sa = math.cos(ang), math.sin(ang)
    k0 = len(V)
    for i in range(segs + 1):
        t = i / segs
        prof = math.sin(math.pi * min(1, t * 1.05)) ** 0.7 * width * (1 - 0.15 * t)
        if lobes: prof *= 0.55 + 0.45 * abs(math.sin(t * math.pi * lobes))
        d = length * t
        z = rise * math.sin(t * math.pi * 0.6) - droop * t * t
        cx, cy = root[0] + ca * d, root[1] + sa * d
        V += [(cx - sa * prof, cy + ca * prof, root[2] + z + prof * 0.25), (cx, cy, root[2] + z + prof * 0.05), (cx + sa * prof, cy - ca * prof, root[2] + z + prof * 0.25)]
        c = tuple(col0[j] + (col1[j] - col0[j]) * t for j in range(3)); C += [c, tuple(x * 1.1 for x in c), c]
    for i in range(segs):
        a = k0 + i * 3; b = a + 3
        F += [(a, a + 1, b + 1, b), (a + 1, a + 2, b + 2, b + 1)]

def leafy(name, n, seed, big):
    r = np.random.default_rng(seed); V, F, C = [], [], []
    for i in range(n):
        ang = i / n * 6.283 + r.random() * 0.5
        leaf_strip(V, F, C, (0, 0, 0.02), ang, big * (0.75 + r.random() * 0.4), big * 0.22, big * 0.55, big * 0.6,
                   col0=(0.20, 0.42, 0.20), col1=(0.55, 0.78, 0.38))
    return mesh_obj(name, V, F, [(min(1, c[0]), min(1, c[1]), min(1, c[2])) for c in C])

def fern(name, n, seed, big):
    r = np.random.default_rng(seed); V, F, C = [], [], []
    for i in range(n):
        ang = i / n * 6.283 + r.random() * 0.4
        leaf_strip(V, F, C, (0, 0, 0.0), ang, big * (0.8 + r.random() * 0.3), big * 0.12, big * 0.5, big * 0.45, segs=10,
                   col0=(0.22, 0.40, 0.16), col1=(0.50, 0.70, 0.30), lobes=7)
    return mesh_obj(name, V, F, [(min(1, c[0]), min(1, c[1]), min(1, c[2])) for c in C])

def spike(name, petal, seed):
    r = np.random.default_rng(seed); V, F, C = [], [], []
    h = 0.55 + r.random() * 0.1
    for a in (0, math.pi / 2):
        ox, oy = math.cos(a) * 0.01, math.sin(a) * 0.01; k = len(V)
        V += [(-ox, -oy, 0), (ox, oy, 0), (ox, oy, h), (-ox, -oy, h)]; C += [(0.2, 0.42, 0.15)] * 4; F += [(k, k + 1, k + 2, k + 3)]
    for i in range(3):   # foglie basse
        leaf_strip(V, F, C, (0, 0, 0.0), i * 2.1, 0.22, 0.05, 0.08, 0.1, segs=4, col0=(0.2, 0.42, 0.15), col1=(0.4, 0.62, 0.28))
    for i in range(14):  # fiorellini lungo la spiga, più piccoli in cima
        t = i / 13; z = h * (0.45 + 0.55 * t); rr = 0.045 * (1 - 0.6 * t); a = i * 2.4
        cx, cy = math.cos(a) * rr * 0.6, math.sin(a) * rr * 0.6; k = len(V)
        V += [(cx - rr, cy, z), (cx, cy - rr, z + rr * 0.6), (cx + rr, cy, z), (cx, cy + rr, z + rr * 0.6), (cx, cy, z + rr * 1.3)]
        tone = tuple(min(1, x * (0.85 + 0.3 * t)) for x in petal); C += [tone] * 5
        F += [(k, k + 1, k + 4), (k + 1, k + 2, k + 4), (k + 2, k + 3, k + 4), (k + 3, k, k + 4)]
    return mesh_obj(name, V, F, C)

leafy('Leafy0', 6, 1, 0.9); leafy('Leafy1', 8, 2, 1.2)
fern('Fern0', 9, 3, 0.7); fern('Fern1', 12, 4, 0.9)
spike('Spike0', (0.72, 0.52, 0.86), 5); spike('Spike1', (0.96, 0.92, 0.95), 6)
pebble('Pebble0', 1); pebble('Pebble1', 2); pebble('Pebble2', 3, 1)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'details-protos.glb'), export_format='GLB', export_vertex_color='ACTIVE', export_all_vertex_colors=False)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'details-protos.blend'))
