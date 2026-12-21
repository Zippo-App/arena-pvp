"""Arena in stile illustrato morbido: ritocca il colore dipinto dell'arena (passo 1c, dopo arena_reshape.py).
  - toglie la grana fine e il rumore (filtro che conserva i bordi)
  - attenua le luci e le ombre dipinte nel dettaglio, lascia le zone di colore
  - colori un po' più caldi e pieni, verdi più freschi
Uso: python arena_style.py arena-reshaped.blend USCITA.blend
"""
import sys, numpy as np, cv2, bpy
SRC, OUT = sys.argv[-2:]
bpy.ops.wm.open_mainfile(filepath=SRC)
mat = bpy.data.objects['Interior'].material_slots[0].material
img = next(n.image for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image and n.image.colorspace_settings.name == 'sRGB')
w, h = img.size
a = np.empty(w * h * 4, np.float32); img.pixels.foreach_get(a); a = a.reshape(h, w, 4)
u8 = (np.clip(a[..., :3], 0, 1) * 255).astype(np.uint8)
f = u8
for _ in range(2): f = cv2.bilateralFilter(f, 9, 22, 4)
f = f.astype(np.float32) / 255
low = cv2.GaussianBlur(f, (0, 0), 10)
f = low + (f - low) * 0.55
hsv = cv2.cvtColor((np.clip(f, 0, 1) * 255).astype(np.uint8), cv2.COLOR_RGB2HSV).astype(np.float32)
hue = hsv[..., 0]
green = (hue > 25) & (hue < 85)
hsv[..., 1] = np.clip(hsv[..., 1] * np.where(green, 1.08, 1.0), 0, 255)
hsv[..., 0] = np.where(green, hue + 4, hue)                       # verdi un filo più freschi (verso il turchese)
hsv[..., 2] = np.clip(255 * (hsv[..., 2] / 255) ** 0.88, 0, 255)  # ombre dipinte più chiare
f = cv2.cvtColor(hsv.astype(np.uint8), cv2.COLOR_HSV2RGB).astype(np.float32) / 255
grey = ~green & (cv2.cvtColor((f * 255).astype(np.uint8), cv2.COLOR_RGB2HSV)[..., 1] < 50)
f = np.where(grey[..., None], f * np.array([1.04, 1.0, 0.93]), f)  # rocce grigie verso il beige caldo
a[..., :3] = np.clip(f, 0, 1)
img.pixels.foreach_set(a.ravel()); img.update(); img.pack()
bpy.ops.wm.save_as_mainfile(filepath=OUT, compress=False)
print('ok')
