"""Arena, passo 1b (Blender): nuova conformazione interna.
  - toglie le collinette e le rovine sparse in mezzo alla valle (meno alture, più spazio aperto)
    e chiude il buco con un pezzo di prato raccordato al terreno intorno;
  - al centro costruisce un tempio più imponente: basamento a gradoni, otto colonne con architrave, altare;
  - controlla sulla griglia delle collisioni quali alture non si raggiungono a piedi
    e aggiunge scalinate di pietra finché sono tutte raggiungibili;
  - scrive la nuova griglia delle collisioni (arena-grid.bin) per il gioco.
Coordinate: Blender (x, y, z) con z in alto; nel gioco x = x, y = z, z = -y.
Uso: python arena_reshape.py arena-split.blend arena-grid-vecchia.bin USCITA.blend USCITA-grid.bin
"""
import sys, math
from collections import deque
import bpy, bmesh, numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

BLEND, OLDGRID, OUT, OUTGRID = sys.argv[-4:]
STEP = 0.6           # gradino massimo che si sale camminando (src/terrain.ts)
CLIMB = 1.2          # dislivello superabile con un salto (salto degli eroi: circa 1,5 m)
CENTER = (1.0, 0.0)
# manichini dell'allenamento, anteprima dei personaggi e partenze (src/arena.ts): niente scale lì sopra
AVOID = [(-6, 12), (6, 12), (5, 20), (-6, 20), (-12, -4), (12, -4), (-18, 10), (-0.5, -23), (7, 13), (7, 9), (7, 16.5),
         (0, 28), (-3, 27), (3, 27), (-0.5, -27.5), (1, -24.5), (-0.5, -21.5)]  # centro del tempio, coordinate del gioco (x, z)
GROUND = -0.25       # quota del prato attorno al centro
# collinette e rovine da togliere: (x, z) nel gioco, raggio
REMOVE = [(-4.2, -25.8, 4.2), (2.3, -16.0, 4.0), (13.3, -8.0, 4.6), (-12.2, -7.3, 3.2),
          (-12.3, 6.2, 4.0), (0.3, 14.5, 4.4), (CENTER[0], CENTER[1], 10.0)]

bpy.ops.wm.open_mainfile(filepath=BLEND)
inte = bpy.data.objects['Interior']; exte = bpy.data.objects['Exterior']
mat = inte.material_slots[0].material
img = next(n.image for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image and n.image.colorspace_settings.name == 'sRGB')
IW, IH = img.size
px = np.empty(IW * IH * 4, np.float32); img.pixels.foreach_get(px); px = px.reshape(IH, IW, 4)[:, :, :3]
def col_uv(u, v): return px[min(IH - 1, int((v % 1) * IH)), min(IW - 1, int((u % 1) * IW))]

def g2b(x, z): return (x, -z)

# ---------------------------------------------------------------- 1. togliere
bm = bmesh.new(); bm.from_mesh(inte.data)
uvl = bm.loops.layers.uv.active
bm.faces.ensure_lookup_table()
fc = np.array([f.calc_center_median() for f in bm.faces])
gone = np.zeros(len(fc), bool)
site_of = np.full(len(fc), -1)
for k, (x, z, r) in enumerate(REMOVE):
    bx, by = g2b(x, z)
    d = np.hypot(fc[:, 0] - bx, fc[:, 1] - by)
    sel = (d < r) & (fc[:, 2] < 14)
    gone |= sel; site_of[sel] = k
# colore e UV del prato attorno a ogni zona: mediana dei bordi verdi/bruni
site_uv = []
for k, (x, z, r) in enumerate(REMOVE):
    bx, by = g2b(x, z)
    d = np.hypot(fc[:, 0] - bx, fc[:, 1] - by)
    ring = np.where((d > r) & (d < r + 1.5) & (fc[:, 2] < GROUND + 1.0 + (0 if k == len(REMOVE) - 1 else 1.5)))[0]
    cands = []
    for i in ring[:4000]:
        l = bm.faces[int(i)].loops[0]; u, v = l[uvl].uv
        c = col_uv(u, v)
        if c[1] - max(c[0], c[2]) > 0.02 or c[0] - c[2] > 0.08: cands.append((c, (u, v)))
    cs = np.array([c for c, _ in cands]); med = np.median(cs, 0)
    best = min(cands, key=lambda t: np.sum((t[0] - med) ** 2))
    site_uv.append(best[1]); print('zona', k, 'colore prato', np.round(med, 2), len(cands))
bmesh.ops.delete(bm, geom=[bm.faces[i] for i in np.where(gone)[0]], context='FACES')
bm.to_mesh(inte.data); bm.free()
print('facce tolte', gone.sum())

# BVH del terreno rimasto (interno + esterno), per raccordare i pezzi nuovi
def build_bvh(objs):
    verts, polys = [], []
    for o in objs:
        me = o.data; n = len(me.vertices)
        co = np.empty(n * 3, np.float32); me.vertices.foreach_get('co', co)
        me.calc_loop_triangles()
        t = np.empty(len(me.loop_triangles) * 3, np.int32); me.loop_triangles.foreach_get('vertices', t)
        off = sum(len(v) for v in verts)
        verts.append(co.reshape(-1, 3)); polys.append(t.reshape(-1, 3) + off)
    V = np.concatenate(verts); P = np.concatenate(polys)
    return BVHTree.FromPolygons(V.tolist(), P.tolist(), all_triangles=True), V
bvh, _ = build_bvh([inte])

def surface_below(x, y, top=30.0, maxz=99.0):
    loc, nrm, idx, dist = bvh.ray_cast(Vector((x, y, top)), Vector((0, 0, -1)))
    while loc is not None and loc.z > maxz:
        loc, nrm, idx, dist = bvh.ray_cast(loc + Vector((0, 0, -0.01)), Vector((0, 0, -1)))
    return loc.z if loc is not None else None

# ---------------------------------------------------------------- 2. chiudere i buchi
new = bmesh.new()
nuv = new.loops.layers.uv.new('UVMap')
def add_face(vs, uv):
    f = new.faces.new(vs)
    for l in f.loops: l[nuv].uv = uv
    return f

me = inte.data
co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
for k, (x, z, r) in enumerate(REMOVE):
    bx, by = g2b(x, z)
    d = np.hypot(co[:, 0] - bx, co[:, 1] - by)
    ring = co[(d > r - 0.2) & (d < r + 0.8) & (co[:, 2] < GROUND + 3)]
    R = r + 1.2; dr = 0.5
    rings = []
    for ri in range(int(R / dr) + 1):
        rr = ri * dr; n = max(1, int(2 * math.pi * rr / dr)) if rr > 0 else 1
        row = []
        for s in range(n):
            a = s / n * 2 * math.pi
            vx, vy = bx + math.cos(a) * rr, by + math.sin(a) * rr
            w = 1 / (np.hypot(ring[:, 0] - vx, ring[:, 1] - vy) ** 2 + 0.3)
            zi = float(np.sum(w * ring[:, 2]) / np.sum(w)) - 0.03
            h = surface_below(vx, vy, zi + 2.5)
            if h is not None and abs(h - zi) < 1.2: zi = min(zi, h - 0.05)
            row.append(new.verts.new((vx, vy, zi)))
        rings.append(row)
    uv = site_uv[k]
    for ri in range(1, len(rings)):
        a, b = rings[ri - 1], rings[ri]
        # unisce due anelli con numero diverso di punti
        i = 0; j = 0 if len(a) > 1 else len(a)
        while i < len(b) or j < len(a):
            ta, tb = (j / len(a)), (i / len(b))
            if (tb <= ta and i < len(b)) or j >= len(a):
                add_face([a[j % len(a)], b[i % len(b)], b[(i + 1) % len(b)]], uv); i += 1
            else:
                add_face([a[j % len(a)], b[i % len(b)], a[(j + 1) % len(a)]], uv); j += 1
print('prati nuovi', len(new.faces))
patches = new
new = bmesh.new(); nuv = new.loops.layers.uv.new('UVMap')

# ---------------------------------------------------------------- 3. il tempio al centro
# UV su una pietra grigia chiara e su una muschiata, prese dal modello dipinto
def find_uv(pred):
    me = inte.data; uvd = me.uv_layers.active.data
    n = len(uvd); idx = np.random.default_rng(1).choice(n, 60000)
    best = None
    for i in idx:
        u, v = uvd[int(i)].uv
        # il gioco legge le pareti con il colore sfocato: serve una zona uniforme attorno, senza bordi neri
        cx_, cy_ = int((u % 1) * IW), int((v % 1) * IH)
        blk = px[max(0, cy_ - 24):cy_ + 25, max(0, cx_ - 24):cx_ + 25].reshape(-1, 3)
        if blk.min() < 0.12 or blk.std(0).max() > 0.07: continue
        c = blk.mean(0)
        s = pred(c)
        if s is not None and (best is None or s > best[0]): best = (s, (u, v), c)
    print('pietra', np.round(best[2], 2)); return best[1]
grey = lambda c: (-abs(c.mean() - 0.62) - 3 * (c.max() - c.min())) if c.max() - c.min() < 0.06 else None
STONE = find_uv(grey)
STONE_D = find_uv(lambda c: (-abs(c.mean() - 0.45) - 3 * (c.max() - c.min())) if c.max() - c.min() < 0.06 else None)

def prism(cx, cy, z0, z1, r, sides, uv, rot=0.0, top_scale=1.0, uv_top=None):
    """prisma (o tronco) regolare chiuso"""
    lo, hi = [], []
    for s in range(sides):
        a = rot + s / sides * 2 * math.pi
        lo.append(new.verts.new((cx + math.cos(a) * r, cy + math.sin(a) * r, z0)))
        hi.append(new.verts.new((cx + math.cos(a) * r * top_scale, cy + math.sin(a) * r * top_scale, z1)))
    for s in range(sides):
        t = (s + 1) % sides
        add_face([lo[s], lo[t], hi[t], hi[s]], uv)
    add_face(hi, uv_top or uv); add_face(list(reversed(lo)), uv)

def box(p0, p1, uv, uv_top=None):
    (x0, y0, z0), (x1, y1, z1) = p0, p1
    v = [new.verts.new(c) for c in [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]]
    for q in [(0, 3, 2, 1), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]: add_face([v[i] for i in q], uv)
    add_face([v[4], v[5], v[6], v[7]], uv_top or uv)

def obox(cx, cy, z0, z1, ux, uy, hl, hw, uv, uv_top=None):
    """box orientato: centro, direzione (ux, uy), mezza lunghezza, mezza larghezza"""
    px_, py_ = -uy, ux
    cs = [(cx + ux * a * hl + px_ * b * hw, cy + uy * a * hl + py_ * b * hw) for a, b in [(-1, -1), (1, -1), (1, 1), (-1, 1)]]
    v = [new.verts.new((x, y, z0)) for x, y in cs] + [new.verts.new((x, y, z1)) for x, y in cs]
    for q in [(0, 3, 2, 1), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]: add_face([v[i] for i in q], uv)
    add_face([v[4], v[5], v[6], v[7]], uv_top or uv)

cx, cy = g2b(*CENTER)
B = GROUND - 1.0
rot8 = math.pi / 8
# basamento: tre gradini tutto attorno, poi secondo e terzo livello, sempre a gradini da 30 cm
levels = [(9.6, 0.3), (9.1, 0.6), (8.6, 0.9),            # primo livello (colonnato)
          (5.9, 1.2), (5.5, 1.5), (5.1, 1.8),            # secondo livello
          (3.3, 2.1), (3.0, 2.4), (2.7, 2.7)]            # terzo livello (altare)
for i, (r, h) in enumerate(levels):
    prism(cx, cy, B, GROUND + h, r, 8, STONE_D if i % 3 == 0 else STONE, rot8)
# altare con il cristallo sopra
prism(cx, cy, GROUND + 2.7, GROUND + 3.3, 1.3, 8, STONE_D, rot8)
prism(cx, cy, GROUND + 3.3, GROUND + 4.1, 0.9, 8, STONE, rot8, 0.8)
prism(cx, cy, GROUND + 4.1, GROUND + 4.3, 1.15, 8, STONE_D, rot8)
# otto colonne sul primo livello, con base e capitello; architrave ad anello (due campate crollate)
COLR, COLH = 7.2, 7.6
broken = {2: 4.2, 6: 2.6}   # colonne spezzate: altezza rimasta
tops = []
for s in range(8):
    a = s / 8 * 2 * math.pi
    x, y = cx + math.cos(a) * COLR, cy + math.sin(a) * COLR
    z0 = GROUND + 0.9
    prism(x, y, z0, z0 + 0.35, 0.75, 8, STONE_D, rot8)                    # base
    h = broken.get(s, COLH)
    prism(x, y, z0 + 0.35, z0 + h, 0.5, 12, STONE, 0, 0.88)  # fusto rastremato
    if s not in broken:
        prism(x, y, z0 + h, z0 + h + 0.45, 0.72, 8, STONE_D, rot8)         # capitello
    else:
        # pezzi caduti ai piedi della colonna spezzata
        for j, (dx, dy, l) in enumerate([(1.3, 0.4, 1.4), (2.4, -0.6, 1.1)]):
            ox, oy = math.cos(a) * dx - math.sin(a) * dy, math.sin(a) * dx + math.cos(a) * dy
            ang = a + 1.2 + j
            obox(x + ox * 0.6, y + oy * 0.6, z0, z0 + 0.8, math.cos(ang), math.sin(ang), l / 2, 0.4, STONE)
    tops.append((x, y, s in broken))
ZA0, ZA1 = GROUND + 0.9 + COLH + 0.45, GROUND + 0.9 + COLH + 1.15
for s in range(8):
    x0, y0, b0 = tops[s]; x1, y1, b1 = tops[(s + 1) % 8]
    if b0 or b1: continue
    L = math.hypot(x1 - x0, y1 - y0)
    obox((x0 + x1) / 2, (y0 + y1) / 2, ZA0, ZA1, (x1 - x0) / L, (y1 - y0) / L, L / 2 + 0.6, 0.55, STONE_D, STONE)
print('tempio pronto')

# ---------------------------------------------------------------- 4. griglia delle collisioni
og = open(OLDGRID, 'rb').read(); hd = np.frombuffer(og[:32], np.int32).copy()
GW, GD, GK = hd[:3]; gx0, gz0, GR = hd[3] / 1000, hd[4] / 1000, hd[5] / 1000
old = np.frombuffer(og[32:], np.int16).reshape(GD, GW, GK)
inside = old[:, :, 0] != 0

def make_grid(objs, bms):
    tmps = []
    for b_ in bms:
        tmp = bpy.data.meshes.new('tmp'); b_.to_mesh(tmp)
        o = bpy.data.objects.new('tmp', tmp); bpy.context.collection.objects.link(o); tmps.append(o)
    tree, _ = build_bvh(objs + tmps)
    for o in tmps:
        me_ = o.data; bpy.data.objects.remove(o); bpy.data.meshes.remove(me_)
    out = np.zeros((GD, GW, GK), np.int16)
    for j in range(GD):
        for i in range(GW):
            if not inside[j, i]: continue
            x = gx0 + (i + 0.5) * GR; z = gz0 + (j + 0.5) * GR
            bx, by = g2b(x, z)
            hits = []; o_ = Vector((bx, by, 40.0))
            while len(hits) < 24:
                loc, nrm, idx, dist = tree.ray_cast(o_, Vector((0, 0, -1)))
                if loc is None: break
                up = nrm.z > 0
                if not hits or abs(hits[-1][0] - loc.z) > 0.04 or hits[-1][1] != up: hits.append((loc.z, up))
                o_ = loc + Vector((0, 0, -0.005))
            hits = sorted(hits)[:GK]
            for k, (y, up) in enumerate(hits):
                v = max(1, int(round((y + 20) * 100)))
                out[j, i, k] = v if up else -v
    return out

def standable(cell, H=1.8):
    res = []
    vals = [(abs(int(v)) / 100 - 20, v > 0) for v in cell if v != 0]
    for n, (y, up) in enumerate(vals):
        if not up: continue
        nx = [yy for yy, _ in vals[n + 1:]]
        if nx and nx[0] < y + H: continue
        res.append(y)
    return res

def reach(grid, maxup=CLIMB):
    st = {(j, i): standable(grid[j, i]) for j in range(GD) for i in range(GW) if inside[j, i]}
    i0 = int((0 - gx0) / GR); j0 = int((28 - gz0) / GR)
    y0 = min(st[(j0, i0)], key=lambda y: abs(y))
    seen = {(j0, i0, round(y0, 2))}; q = deque([(j0, i0, y0)])
    while q:
        j, i, y = q.popleft()
        for dj, di in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            c = (j + dj, i + di)
            for yy in st.get(c, ()):
                if yy <= y + maxup:
                    key = (c[0], c[1], round(yy, 2))
                    if key not in seen: seen.add(key); q.append((c[0], c[1], yy))
    return st, seen

def canopy(cell, y):
    """chioma d'albero: sotto la superficie c'è un vuoto (faccia rivolta in basso, poi aria, poi terreno)"""
    vals = sorted([(abs(int(v)) / 100 - 20, v > 0) for v in cell if v != 0])
    below = [(yy, up) for yy, up in vals if yy < y - 0.05]
    for n in range(len(below) - 1, 0, -1):
        yd, upd = below[n]
        if not upd and below[n - 1][1] and yd - below[n - 1][0] > 1.5: return True
    return False

def unreachable_tops(st, seen):
    """gruppi di celle in quota non raggiungibili: (celle, quota media)"""
    cells = {(j, i, round(y, 2)) for (j, i), v in st.items() for y in v if 1.5 < y < 11.5 and not canopy(grid_now[j, i], y)} - seen
    groups = []
    while cells:
        s = cells.pop(); comp = [s]; q = deque([s])
        while q:
            j, i, y = q.popleft()
            for dj, di in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                for yy in st.get((j + dj, i + di), ()):
                    key = (j + dj, i + di, round(yy, 2))
                    if key in cells and abs(yy - y) <= CLIMB:
                        cells.discard(key); comp.append(key); q.append(key)
        groups.append(comp)
    return sorted(groups, key=len, reverse=True)

def stair_to(comp, st, seen, valley=False):
    """scala dritta dal bordo del gruppo fino al prato raggiungibile (gradini da 30 cm, pedata 45 cm)"""
    seen2 = {}
    for (j, i, y) in seen: seen2.setdefault((j, i), []).append(y)
    def cell(x, z): return (int((z - gz0) / GR), int((x - gx0) / GR))
    best = None
    cset = {(j, i) for j, i, _ in comp}
    ymed = float(np.median([c[2] for c in comp]))
    rim = [(j, i, y) for j, i, y in comp if y >= ymed - 0.6 and any((j + dj, i + di) not in cset for dj, di in ((1, 0), (-1, 0), (0, 1), (0, -1)))]
    for (j, i, y) in rim[::2]:
        x = gx0 + (i + 0.5) * GR; z = gz0 + (j + 0.5) * GR
        if math.hypot(x - CENTER[0], z - CENTER[1]) < 11: continue
        for a in np.linspace(0, 2 * math.pi, 24, endpoint=False):
            ux, uz = math.cos(a), math.sin(a)
            # primo punto oltre il bordo con un prato raggiungibile più in basso
            d0 = None
            for dd in np.arange(0.5, 4.0, 0.5):
                if [yy for yy in seen2.get(cell(x + ux * dd, z + uz * dd), []) if yy < y - 1.0]: d0 = dd; break
            if d0 is None: continue
            k, ok, foot = 0, True, None
            while k < 45:
                top = y - 0.3 * (k + 1); t = d0 + k * 0.45 + 0.225
                ex, ez = x + ux * t, z + uz * t
                lw = [yy for yy in seen2.get(cell(ex, ez), []) if yy < top + 0.3]
                side = all(seen2.get(cell(ex - uz * 1.2 * di, ez + ux * 1.2 * di)) for di in (-1, 1))
                if not lw or not side or math.hypot(ex - CENTER[0], ez - CENTER[1]) < 11: ok = False; break
                if any(math.hypot(ex - ax, ez - az) < 2.2 for ax, az in AVOID): ok = False; break
                g = max(lw)
                if top <= g + 0.32:                  # arrivati al prato
                    foot = (ex, ez, g); break
                k += 1
            if not ok or foot is None: continue
            if valley and foot[2] > 0.8: continue
            if math.hypot(foot[0] - 0, foot[1] - 28) < 4 or math.hypot(foot[0] + 0.5, foot[1] + 25) < 4: continue  # partenze
            score = k * 0.45 + d0 * 2
            if best is None or score < best[0]: best = (score, x, z, y, ux, uz, d0, k, foot[2])
    if best is None: return False
    _, x, z, y, ux, uz, d0, n, yg = best
    bx, by = g2b(x, z); bux, buy = ux, -uz
    obox(bx + bux * (d0 * 0.5 - 0.3), by + buy * (d0 * 0.5 - 0.3), min(yg, y - 3) - 1.0, y, bux, buy, d0 * 0.5 + 0.6, 1.25, STONE_D, STONE)
    for k in range(n + 1):
        top = y - 0.3 * (k + 1); t0 = d0 + k * 0.45
        obox(bx + bux * (t0 + 0.225), by + buy * (t0 + 0.225), yg - 1.0, top, bux, buy, 0.225, 1.25, STONE_D, STONE)
    print('scala: da (%.1f, %.1f) quota %.1f giù fino a %.1f, %d gradini, verso (%.2f, %.2f)' % (x, z, y, yg, n + 1, ux, uz))
    STAIRS.append((x, z, ux, uz, d0, n))
    return True

STAIRS = []
grid = make_grid([inte, exte], [patches, new])
for it in range(10):
    st, seen = reach(grid)
    grid_now = grid
    groups = [g for g in unreachable_tops(st, seen) if len(g) * GR * GR >= 6.0]
    print('giro', it, 'alture non raggiungibili:', [(len(g), round(float(np.mean([c[2] for c in g])), 1)) for g in groups[:8]])
    if not groups: break
    done = False
    for g in groups:
        if stair_to(g, st, seen): done = True; break
    if not done: print('nessuna scala possibile per le alture rimaste'); break
    grid = make_grid([inte, exte], [patches, new])

# ogni altipiano grande ha anche una scalinata dal fondo valle, così ci si sale camminando
for it in range(8):
    st, walk = reach(grid, STEP)
    grid_now = grid
    cells = {(j, i, round(y, 2)) for (j, i), v in st.items() for y in v if 2.5 < y < 11.5 and not canopy(grid[j, i], y)}
    seen_low = {c for c in walk if c[2] < 0.8}
    # gruppi in quota (collegati anche saltando) senza nessuna cella raggiunta a piedi
    groups = []
    while cells:
        s0 = cells.pop(); comp = [s0]; q = deque([s0])
        while q:
            j, i, y = q.popleft()
            for dj, di in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                for yy in st.get((j + dj, i + di), ()):
                    key = (j + dj, i + di, round(yy, 2))
                    if key in cells and abs(yy - y) <= CLIMB:
                        cells.discard(key); comp.append(key); q.append(key)
        if len(comp) * GR * GR >= 40 and not any(c in walk for c in comp): groups.append(comp)
    groups.sort(key=len, reverse=True)
    print('altipiani senza scala:', [(len(g), round(float(np.median([c[2] for c in g])), 1)) for g in groups])
    if not groups: break
    if STAIRS:
        x, z, ux, uz, d0, n = STAIRS[-1]
        for t in np.arange(-1.0, d0 + n * 0.45 + 1.0, 0.5):
            ex, ez = x + ux * t, z + uz * t
            c = (int((ez - gz0) / GR), int((ex - gx0) / GR))
            print('  t %.1f' % t, [round(v, 2) for v in st.get(c, [])], 'a piedi' if any((c[0], c[1], round(v, 2)) in walk for v in st.get(c, [])) else '')
    if not any(stair_to(g, st, seen_low | walk, valley=True) for g in groups):
        print('scala dal fondo valle impossibile'); break
    grid = make_grid([inte, exte], [patches, new])

# ---------------------------------------------------------------- 5. salva
for name, b_ in (('Patches', patches), ('Structures', new)):
    m_ = bpy.data.meshes.new(name); b_.to_mesh(m_)
    o = bpy.data.objects.new(name, m_); bpy.context.collection.objects.link(o)
    m_.materials.append(mat)
    for p in m_.polygons: p.use_smooth = name == 'Patches'
with open(OUTGRID, 'wb') as fh:
    fh.write(hd.tobytes()); fh.write(grid.tobytes())
bpy.ops.wm.save_as_mainfile(filepath=OUT, compress=False)
print('salvato')
