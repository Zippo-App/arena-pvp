import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { computeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';
import { toon } from './toon';
import { Terrain } from './terrain';
import { setTerrain } from './physics';
import { applyArenaDetail, loadDetailTextures, setupDetails } from './arenadetail';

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
 * Le coordinate sono in metri; il sentiero principale è a quota 0 circa.
 */
export function buildArena(): Arena {
  const group = new THREE.Group();
  // cristallo teal sospeso sopra l'altare del tempio centrale (solo decorazione)
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.9), toon(PALETTE.teal, { emissive: PALETTE.teal, emissiveIntensity: 0.8 }));
  crystal.position.set(1, 6, 0);
  crystal.userData.baseY = 6;
  crystal.name = 'crystal';
  group.add(crystal);
  const light = new THREE.PointLight(PALETTE.teal, 25, 14, 2);
  light.position.copy(crystal.position);
  group.add(light);

  const spawns = [
    // squadra 1 (sud)
    new THREE.Vector3(0, 0.5, 28), new THREE.Vector3(-3, 0.5, 27), new THREE.Vector3(3, 0.5, 27),
    // squadra 2 (nord)
    new THREE.Vector3(-0.5, 0.5, -27.5), new THREE.Vector3(1, 0.5, -24.5), new THREE.Vector3(-0.5, 0.5, -21.5),
  ];
  return {
    group,
    colliders: [],
    solids: [],
    spawns,
    gallery: { pos: new THREE.Vector3(7, 0, 13), target: new THREE.Vector3(7, 1.3, 9) },
    dummySpots: [[-6, 12, 0], [6, 12, 0], [5, 20, 0], [-6, 20, 0], [-12, -4, 4], [12, -4, 4], [-18, 10, 0], [-0.5, -23, 2]],
    terrain: null,
  };
}

/** carica il modello dell'arena e la griglia delle collisioni; onProgress da 0 a 1 */
export async function loadArena(arena: Arena, onProgress: (k: number) => void) {
  const base = import.meta.env.BASE_URL + 'models/';
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [gltf, details, grid] = await Promise.all([
    loader.loadAsync(base + 'arena.glb', (e) => { if (e.total) onProgress(e.loaded / e.total); }),
    loader.loadAsync(base + 'arena-details.glb'),
    fetch(base + 'arena-grid.bin').then((r) => r.arrayBuffer()),
    loadDetailTextures(base + 'arena-detail/'),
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
    // l'interno dell'arena riceve la grana nitida; i versanti esterni delle montagne no (non si vedono da dentro)
    if (mat.name === 'ArenaNear') applyArenaDetail(mat);
    arena.solids.push(m);
  });
  arena.group.add(gltf.scene);
  // ciuffi d'erba, fiori e sassi: solo decorazione (niente collisioni né raggi)
  setupDetails(details.scene);
  arena.group.add(details.scene);
  arena.terrain = new Terrain(grid);
  setTerrain(arena.terrain);
  for (const s of arena.spawns) s.y = arena.terrain.floor(s.x, s.z);
  for (const p of [arena.gallery.pos, arena.gallery.target]) p.y = arena.terrain.floor(p.x, p.z) + (p === arena.gallery.target ? 1.3 : 0);
  onProgress(1);
}
