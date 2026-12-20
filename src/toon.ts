import * as THREE from 'three';

// Mappa a 3 toni per l'illuminazione "cartoon" (luce, mezzatinta, ombra)
const gradient = (() => {
  const data = new Uint8Array([90, 90, 90, 255, 170, 170, 170, 255, 255, 255, 255, 255]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
})();

export function toon(color: THREE.ColorRepresentation, extra: THREE.MeshToonMaterialParameters = {}) {
  return new THREE.MeshToonMaterial({ color, gradientMap: gradient, ...extra });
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
