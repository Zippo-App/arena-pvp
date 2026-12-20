import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { computeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';
import { toon } from './toon';
import { Terrain } from './terrain';
import { setTerrain } from './physics';

// i raggi (mira, telecamera, colpi) contro il modello dell'arena passano da un albero di box: molto più veloci
THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;
declare module 'three' {
  interface BufferGeometry { computeBoundsTree: typeof computeBoundsTree }
}

// Palette dipinta a mano, come eroi e arena: pietra muschiata, terra battuta, erba satura
export const PALETTE = {
  sand: 0xd8b98a,
  stone: 0xa8a294,
  stoneDark: 0x847c6c,
  wood: 0x9a5a32,
  woodDark: 0x5a3220,
  cloth: 0x3f6fae,
  teal: 0x3fe0c0,
  sky: 0xb8def4,
  grass: 0x6fae3c,
};

export interface Arena {
  group: THREE.Group;
  /** box degli ostacoli creati dalle abilità (muri di roccia) */
  colliders: THREE.Box3[];
  /** mesh colpibili dai raggi (mira, telecamera, colpi) */
  solids: THREE.Object3D[];
  spawns: THREE.Vector3[];
  /** anteprima dei personaggi: dove sta l'eroe e dove stanno i manichini */
  gallery: { pos: THREE.Vector3; target: THREE.Vector3 };
  /** manichini dell'allenamento: x, z, ampiezza del movimento */
  dummySpots: [number, number, number][];
  terrain: Terrain | null;
}

/**
 * Arena: valle circondata da montagne (modello 3D dipinto a mano), con sentieri, rovine,
 * alture e alberi. Il modello si carica con loadArena; qui ci sono solo i dati di gioco.
 * Scala scelta sulle proporzioni del modello: gradini di ~40 cm, pilastri di 3-4 m, alberi di 6-7 m.
 * Le coordinate sono in metri; il sentiero principale è a quota 0 circa.
 */
export function buildArena(): Arena {
  const group = new THREE.Group();
  // cristallo teal sospeso sopra le rovine centrali (solo decorazione)
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.9), toon(PALETTE.teal, { emissive: PALETTE.teal, emissiveIntensity: 0.8 }));
  crystal.position.set(0, 5.6, 0);
  crystal.userData.baseY = 5.6;
  crystal.name = 'crystal';
  group.add(crystal);
  const light = new THREE.PointLight(PALETTE.teal, 25, 14, 2);
  light.position.copy(crystal.position);
  group.add(light);

  const spawns = [
    // squadra 1 (sud)
    new THREE.Vector3(0, 0.5, 16.3), new THREE.Vector3(-1.75, 0.5, 15.75), new THREE.Vector3(1.75, 0.5, 15.75),
    // squadra 2 (nord)
    new THREE.Vector3(-0.3, 0.5, -16), new THREE.Vector3(0.6, 0.5, -14.3), new THREE.Vector3(-0.3, 0.5, -12.5),
  ];
  return {
    group,
    colliders: [],
    solids: [],
    spawns,
    gallery: { pos: new THREE.Vector3(4.1, 0, 7.6), target: new THREE.Vector3(4.1, 1.3, 5.25) },
    dummySpots: [[-3.5, 7, 0], [3.5, 7, 0], [2.9, 11.7, 0], [-3.5, 11.7, 0], [-7, -2.3, 2.3], [7, -2.3, 2.3], [-10.5, 5.8, 0], [-0.3, -13.4, 1.2]],
    terrain: null,
  };
}

/** carica il modello dell'arena e la griglia delle collisioni; onProgress da 0 a 1 */
export async function loadArena(arena: Arena, onProgress: (k: number) => void) {
  const base = import.meta.env.BASE_URL + 'models/';
  const [gltf, grid] = await Promise.all([
    new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(base + 'arena.glb', (e) => { if (e.total) onProgress(e.loaded / e.total); }),
    fetch(base + 'arena-grid.bin').then((r) => r.arrayBuffer()),
  ]);
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry.computeBoundsTree();
    m.receiveShadow = true;
    m.castShadow = true;
    const mat = m.material as THREE.MeshStandardMaterial;
    mat.roughness = Math.max(mat.roughness, 0.85);
    mat.metalness = 0;
    arena.solids.push(m);
  });
  arena.group.add(gltf.scene);
  arena.terrain = new Terrain(grid);
  setTerrain(arena.terrain);
  for (const s of arena.spawns) s.y = arena.terrain.floor(s.x, s.z);
  for (const p of [arena.gallery.pos, arena.gallery.target]) p.y = arena.terrain.floor(p.x, p.z) + (p === arena.gallery.target ? 1.3 : 0);
  onProgress(1);
}
