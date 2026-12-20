import * as THREE from 'three';

// Mappa a 3 toni per l'illuminazione "cartoon" (luce, mezzatinta, ombra)
export const gradient = (() => {
  const data = new Uint8Array([90, 90, 90, 255, 170, 170, 170, 255, 255, 255, 255, 255]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
})();

/** Tessitura "pennellata": macchie morbide che danno un aspetto dipinto a mano. */
export const brushTexture = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 260; i++) {
    const x = Math.random() * 256, y = Math.random() * 256;
    const w = 20 + Math.random() * 60, h = 4 + Math.random() * 10;
    g.save();
    g.translate(x, y);
    g.rotate((Math.random() - 0.5) * 0.6);
    const v = 215 + Math.floor(Math.random() * 40);
    g.fillStyle = `rgba(${v},${v - 6},${v - 14},0.5)`;
    g.beginPath();
    g.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
})();

/** Luce di contorno calda (rim light) aggiunta al materiale toon, come nei render stilizzati. */
function addRim(m: THREE.MeshToonMaterial, strength: number) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.rimStrength = { value: strength };
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', 'uniform float rimStrength;\nvoid main() {')
      .replace(
        '#include <dithering_fragment>',
        `float rim = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
        gl_FragColor.rgb += vec3(1.0, 0.92, 0.8) * rim * rimStrength;
        #include <dithering_fragment>`,
      );
  };
  m.customProgramCacheKey = () => `rim${strength}`;
}

export function toon(color: THREE.ColorRepresentation, extra: THREE.MeshToonMaterialParameters = {}, rim = 0.22) {
  const m = new THREE.MeshToonMaterial({ color, gradientMap: gradient, ...extra });
  if (rim > 0) addRim(m, rim);
  return m;
}

const outlineMat = new THREE.MeshBasicMaterial({ color: 0x1b1418, side: THREE.BackSide });

/** Contorno scuro stile illustrazione ("inverted hull"): una copia ingrandita vista da dietro. */
export function addOutline(mesh: THREE.Mesh, thickness = 0.04) {
  const shell = new THREE.Mesh(mesh.geometry, outlineMat);
  shell.name = 'outline';
  const box = new THREE.Box3().setFromBufferAttribute(mesh.geometry.getAttribute('position') as THREE.BufferAttribute);
  const size = box.getSize(new THREE.Vector3());
  shell.scale.set(1 + thickness * 2 / Math.max(size.x, 0.01), 1 + thickness * 2 / Math.max(size.y, 0.01), 1 + thickness * 2 / Math.max(size.z, 0.01));
  shell.raycast = () => {};
  mesh.add(shell);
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
