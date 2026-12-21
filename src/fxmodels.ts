import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

/**
 * Modelli 3D degli effetti (fatti in Blender, sorgente in art/fx/oren-fx.blend):
 * Rock, Chunk0-2, Spike0-1, Boulder, BoulderMoss, Wall, WallMoss, Mound.
 * Finché non sono caricati (o se il file manca) si usano forme semplici al loro posto.
 */
const geos = new Map<string, THREE.BufferGeometry>();

export async function loadFxModels() {
  const g = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(import.meta.env.BASE_URL + 'models/fx/oren-fx.glb');
  g.scene.updateMatrixWorld(true);
  g.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const geo = toFloat(m.geometry);
    geo.applyMatrix4(m.matrixWorld); // posizione, rotazione e scala come in Blender (il file compresso le tiene nei nodi)
    boxUV(geo, 0.5);
    geo.computeBoundingSphere();
    geos.set(o.name, geo);
  });
}

/**
 * Il file compresso salva le posizioni come interi "normalizzati" (tra -1 e 1) e mette la scala nel nodo:
 * prima di applicare la scala bisogna passare a numeri normali, altrimenti i valori oltre 1 vengono tagliati.
 */
function toFloat(src: THREE.BufferGeometry) {
  const geo = new THREE.BufferGeometry();
  for (const name of ['position', 'normal'] as const) {
    const a = src.getAttribute(name);
    if (!a) continue;
    const out = new Float32Array(a.count * 3);
    for (let i = 0; i < a.count; i++) { out[i * 3] = a.getX(i); out[i * 3 + 1] = a.getY(i); out[i * 3 + 2] = a.getZ(i); }
    geo.setAttribute(name, new THREE.BufferAttribute(out, 3));
  }
  if (src.index) geo.setIndex(Array.from(src.index.array));
  return geo;
}

/** coordinate di tessitura "a scatola": ogni faccia prende i due assi su cui è più piatta, in metri (scale = ripetizioni al metro) */
function boxUV(geo: THREE.BufferGeometry, scale: number) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) { geo.copy(g); }
  const pos = geo.getAttribute('position');
  const uv = new Float32Array(pos.count * 2);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2);
    n.subVectors(c, b).cross(a.clone().sub(b));
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    for (let k = 0; k < 3; k++) {
      const v = k === 0 ? a : k === 1 ? b : c;
      const [u, w] = ax >= ay && ax >= az ? [v.z, v.y] : ay >= az ? [v.x, v.z] : [v.x, v.y];
      uv[(i + k) * 2] = u * scale;
      uv[(i + k) * 2 + 1] = w * scale;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.computeVertexNormals();
}

const fallback: Record<string, () => THREE.BufferGeometry> = {
  Rock: () => new THREE.DodecahedronGeometry(0.3),
  Chunk: () => new THREE.DodecahedronGeometry(0.13),
  Spike: () => new THREE.ConeGeometry(0.45, 1.6, 5).translate(0, 0.8, 0),
  Boulder: () => new THREE.DodecahedronGeometry(2.2),
  BoulderMoss: () => new THREE.DodecahedronGeometry(1.2).translate(0.8, 1.2, 0.3),
  Wall: () => new THREE.BoxGeometry(5, 3.2, 0.9).translate(0, 1.6, 0),
  WallMoss: () => new THREE.BoxGeometry(5.2, 0.3, 1.1).translate(0, 3.2, 0),
  Mound: () => new THREE.SphereGeometry(0.75, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.45, 1.25),
};

/** geometria per nome; per Chunk e Spike si può dare un indice (varianti) */
export function fxGeo(name: string, variant = 0): THREE.BufferGeometry {
  const key = name === 'Chunk' ? `Chunk${variant % 3}` : name === 'Spike' ? `Spike${variant % 2}` : name;
  return geos.get(key) ?? fallback[name]();
}
