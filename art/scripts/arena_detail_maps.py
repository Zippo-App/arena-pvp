"""Arena, passo 2b: dalle tessiture cotte in Blender prepara i file del gioco.
  lum.webp           R = roccia, G = erba, B = terra (luminosità, media 0.5)
  {rock,grass,dirt}-n.webp  mappe normali calcolate dal rilievo (ripetibili)
Uso: python arena_detail_maps.py DIR_TEXTURE DIR_USCITA
"""
import sys, os, numpy as np
from PIL import Image
SRC, OUT = sys.argv[-2:]
os.makedirs(OUT, exist_ok=True)
STRENGTH = {'rock': 4.5, 'grass': 2.5, 'dirt': 3.0}   # rilievo morbido, stile illustrato
CONTRAST = {'rock': 0.11, 'grass': 0.09, 'dirt': 0.09}   # deviazione standard della luminosità
lum = []
for n in ['rock', 'grass', 'dirt']:
    h = np.asarray(Image.open(f'{SRC}/{n}-h.png').convert('L')).astype(np.float32) / 255
    l = np.asarray(Image.open(f'{SRC}/{n}-l.png').convert('L')).astype(np.float32) / 255
    l = 0.5 + (l - l.mean()) / l.std() * CONTRAST[n]
    lum.append(np.clip(l, 0.02, 0.98))
    k = STRENGTH[n] * h.shape[0] / 1024
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / 2 * k
    dy = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) / 2 * k   # riga 0 = in alto: v cresce verso l'alto
    nn = np.stack([-dx, -dy, np.ones_like(h)], -1); nn /= np.linalg.norm(nn, axis=-1, keepdims=True)
    Image.fromarray(((nn * 0.5 + 0.5) * 255 + 0.5).astype(np.uint8)).save(f'{OUT}/{n}-n.webp', quality=88, method=6)
Image.fromarray((np.stack(lum, -1) * 255 + 0.5).astype(np.uint8)).save(f'{OUT}/lum.webp', quality=90, method=6)
print('ok', [round(float(x.mean()), 3) for x in lum])
