import * as THREE from 'three';

// Mappa a 3 toni (rimasta per i pochi materiali cartoon che la usano ancora)
export const gradient = (() => {
  const data = new Uint8Array([90, 90, 90, 255, 170, 170, 170, 255, 255, 255, 255, 255]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
})();

/** rumore a più scale disegnato su una tela: grana della pietra, venature, piccole crepe */
function grain(g: CanvasRenderingContext2D, size: number, strength: number, seed = 1) {
  let x = seed * 9973;
  const rnd = () => ((x = (x * 16807) % 2147483647) / 2147483647);
  for (const [n, r0, r1, a] of [[90, 30, 90, 0.08], [700, 4, 14, 0.1], [9000, 0.6, 2, 0.16]] as const) {
    for (let i = 0; i < n; i++) {
      const v = rnd() > 0.5 ? 255 : 0;
      g.fillStyle = `rgba(${v},${v},${v},${a * strength * rnd()})`;
      g.beginPath();
      g.arc(rnd() * size, rnd() * size, r0 + rnd() * (r1 - r0), 0, Math.PI * 2);
      g.fill();
    }
  }
  // piccole crepe
  g.strokeStyle = `rgba(0,0,0,${0.25 * strength})`;
  g.lineWidth = 1;
  for (let i = 0; i < 14; i++) {
    let px = rnd() * size, py = rnd() * size;
    g.beginPath();
    g.moveTo(px, py);
    for (let k = 0; k < 6; k++) { px += (rnd() - 0.5) * 30; py += (rnd() - 0.5) * 30; g.lineTo(px, py); }
    g.stroke();
  }
}

function canvasTex(c: HTMLCanvasElement, color: boolean) {
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  if (color) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Tessitura di pietra (chiara, si moltiplica per il colore del materiale) e la sua mappa di rilievo. */
export const { brushTexture, stoneBump } = (() => {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.fillStyle = '#d8d8d8';
  g.fillRect(0, 0, size, size);
  grain(g, size, 1, 7);
  return { brushTexture: canvasTex(c, true), stoneBump: canvasTex(c, false) };
})();

/** Materiale realistico (il nome resta per compatibilità): superficie opaca con riflessi morbidi dell'ambiente. */
export function toon(color: THREE.ColorRepresentation, extra: THREE.MeshStandardMaterialParameters = {}, _rim = 0) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...extra });
}

/** Nessun contorno: lo stile ora è realistico. */
export function addOutline(mesh: THREE.Mesh, _thickness = 0.04) {
  return mesh;
}

/** Crea una mesh con materiale toon, ombre e contorno. */
export function part(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, outline = 0.035) {
  const m = new THREE.Mesh(geo, toon(color));
  m.castShadow = true;
  m.receiveShadow = true;
  if (outline > 0) addOutline(m, outline);
  return m;
}
