"""Eroi in stile illustrato morbido (colori pieni e caldi, superfici pulite, forme lisce).
Lavora su una copia del .blend dell'eroe: scheletro, pesi e animazioni restano identici.
  - tessitura: toglie il rumore e la luce "cotta" del modello, uniforma le zone di colore
    (filtro che conserva i bordi), scalda e satura leggermente i colori
  - mappa normale: tiene solo le pieghe grandi
  - mesh: ombreggiatura morbida
Uso: python hero_style.py EROE.blend USCITA.blend
"""
import sys, numpy as np, cv2, bpy, bmesh

SRC, OUT = sys.argv[-2:]
bpy.ops.wm.open_mainfile(filepath=SRC)
mesh = next(o for o in bpy.data.objects if o.type == 'MESH' and o.parent and o.parent.type == 'ARMATURE')
me = mesh.data

def img_np(img):
    w, h = img.size; a = np.empty(w * h * 4, np.float32); img.pixels.foreach_get(a)
    return a.reshape(h, w, 4)
def np_img(img, a):
    img.pixels.foreach_set(a.astype(np.float32).ravel()); img.update(); img.pack()

# zona della tessitura usata dagli UV
def uv_mask(w, h):
    m = np.zeros((h, w), np.uint8)
    uv = np.empty(len(me.loops) * 2, np.float32); me.uv_layers.active.data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
    for p in me.polygons:
        pts = np.array([[uv[l][0] * w, uv[l][1] * h] for l in p.loop_indices], np.int32)
        cv2.fillPoly(m, [pts], 255)
    return cv2.dilate(m, np.ones((5, 5), np.uint8))

def fill_outside(rgb, mask):
    """allarga i colori oltre i bordi delle isole, così i filtri non tirano dentro il nero"""
    out = rgb.copy(); known = mask > 0
    small = [(rgb, known)]
    while small[-1][0].shape[0] > 8:
        c, k = small[-1]
        kf = k.astype(np.float32)
        s = cv2.resize(c * kf[..., None], (c.shape[1] // 2, c.shape[0] // 2), interpolation=cv2.INTER_AREA)
        ks = cv2.resize(kf, (c.shape[1] // 2, c.shape[0] // 2), interpolation=cv2.INTER_AREA)
        small.append((s / np.maximum(ks[..., None], 1e-4), ks > 0.01))
    for lvl in range(len(small) - 2, -1, -1):
        c, k = small[lvl]; up = cv2.resize(small[lvl + 1][0], (c.shape[1], c.shape[0]), interpolation=cv2.INTER_LINEAR)
        small[lvl] = (np.where(k[..., None], c, up), np.ones_like(k))
    return small[0][0]

mat = mesh.material_slots[0].material
texs = {n.image.name: n for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE'}
base = next(n.image for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE' and n.outputs['Color'].links and n.outputs['Color'].links[0].to_node.type == 'BSDF_PRINCIPLED')
normal = next((n.image for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE' and n.outputs['Color'].links and n.outputs['Color'].links[0].to_node.type == 'NORMAL_MAP'), None)

# --- colore
a = img_np(base); h, w = a.shape[:2]
mask = uv_mask(w, h)
rgb = fill_outside(a[..., :3], mask)
u8 = (np.clip(rgb, 0, 1) ** (1 / 2.2) * 255).astype(np.uint8)   # i pixel di Blender sono lineari
# toglie la grana e il rumore, tiene i contorni (filtro bilaterale leggero, due passate)
ms = u8
for _ in range(2): ms = cv2.bilateralFilter(ms, 7, 18, 3)
f = ms.astype(np.float32) / 255
# meno contrasto "dipinto" nel dettaglio (luci e ombre disegnate nella tessitura), stesse zone di colore
low = cv2.GaussianBlur(f, (0, 0), 6)
f = low + (f - low) * 0.5
# colori: un po' più caldi e saturi, ombre cotte schiarite
hsv = cv2.cvtColor((f * 255).astype(np.uint8), cv2.COLOR_RGB2HSV).astype(np.float32)
hsv[..., 1] = np.clip(hsv[..., 1] * 1.12, 0, 255)
hsv[..., 2] = np.clip(255 * (hsv[..., 2] / 255) ** 0.9, 0, 255)
f = cv2.cvtColor(hsv.astype(np.uint8), cv2.COLOR_HSV2RGB).astype(np.float32) / 255
f = f * np.array([1.03, 1.0, 0.95])
a[..., :3] = np.clip(f, 0, 1) ** 2.2
np_img(base, a)

# --- normali: solo le forme grandi
if normal is not None:
    n = img_np(normal); nh, nw = n.shape[:2]
    nm = fill_outside(n[..., :3], uv_mask(nw, nh))
    nm = cv2.GaussianBlur(nm, (0, 0), 2)
    v = nm * 2 - 1; v[..., :2] *= 0.6; v /= np.linalg.norm(v, axis=-1, keepdims=True)
    n[..., :3] = v * 0.5 + 0.5
    np_img(normal, n)

# --- mesh: ombreggiatura morbida (la sagoma non si tocca: i vertici sulle cuciture UV sono doppi e si aprirebbero)
for p in me.polygons: p.use_smooth = True
bsdf = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
# superfici opache e morbide: niente riflessi metallici, un velo di "sheen" come stoffa e pelle illustrate
for l in list(bsdf.inputs['Metallic'].links) + list(bsdf.inputs['Roughness'].links): mat.node_tree.links.remove(l)
bsdf.inputs['Metallic'].default_value = 0.0
bsdf.inputs['Roughness'].default_value = 0.8
if 'Sheen Weight' in bsdf.inputs: bsdf.inputs['Sheen Weight'].default_value = 0.35
bpy.ops.wm.save_as_mainfile(filepath=OUT, compress=True)
print('ok', OUT)
