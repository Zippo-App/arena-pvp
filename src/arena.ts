import * as THREE from 'three';
import { part, toon } from './toon';

// Palette ispirata alla reference: pietra calda, legno rossiccio, blu polvere, accenti teal
export const PALETTE = {
  sand: 0xcdb99a,
  stone: 0xa89c8c,
  stoneDark: 0x7d7268,
  wood: 0x8a4f38,
  woodDark: 0x5e3426,
  cloth: 0x6f8fae,
  teal: 0x3fd6b0,
  sky: 0xd9cfc2,
};

export interface Arena {
  group: THREE.Group;
  colliders: THREE.Box3[];
  /** mesh colpibili dai raggi (mira, telecamera) */
  solids: THREE.Object3D[];
  spawns: THREE.Vector3[];
}

function floorTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#cdb99a';
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = 'rgba(90,70,55,0.35)';
  g.lineWidth = 4;
  for (let i = 0; i <= 256; i += 64) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 256); g.stroke();
    g.beginPath(); g.moveTo(0, i); g.lineTo(256, i); g.stroke();
  }
  for (let i = 0; i < 40; i++) {
    g.fillStyle = `rgba(120,95,70,${0.05 + Math.random() * 0.08})`;
    g.fillRect(Math.floor(Math.random() * 4) * 64 + 2, Math.floor(Math.random() * 4) * 64 + 2, 60, 60);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(18, 18);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function buildArena(): Arena {
  const group = new THREE.Group();
  const colliders: THREE.Box3[] = [];
  const solids: THREE.Object3D[] = [];
  const SIZE = 36;

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(SIZE * 2, SIZE * 2), toon(0xffffff, { map: floorTexture() }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);
  solids.push(floor);

  /** box con base a quota y */
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, color: number, outline = 0.05) => {
    const m = part(new THREE.BoxGeometry(w, h, d), color, outline);
    m.position.set(x, y + h / 2, z);
    group.add(m);
    solids.push(m);
    colliders.push(new THREE.Box3(new THREE.Vector3(x - w / 2, y, z - d / 2), new THREE.Vector3(x + w / 2, y + h, z + d / 2)));
    return m;
  };

  /** scalinata che sale lungo la direzione (dx,dz) */
  const stairs = (x: number, z: number, dirX: number, dirZ: number, width: number, topH: number, color: number) => {
    const n = Math.ceil(topH / 0.4);
    const sh = topH / n;
    for (let i = 0; i < n; i++) {
      const cx = x + dirX * i * 0.8;
      const cz = z + dirZ * i * 0.8;
      const w = dirX !== 0 ? 0.8 : width;
      const d = dirZ !== 0 ? 0.8 : width;
      box(cx, 0, cz, w, sh * (i + 1), d, color, 0.03);
    }
  };

  // Mura esterne
  const H = 7;
  box(0, 0, -SIZE, SIZE * 2 + 2, H, 2, PALETTE.stone);
  box(0, 0, SIZE, SIZE * 2 + 2, H, 2, PALETTE.stone);
  box(-SIZE, 0, 0, 2, H, SIZE * 2, PALETTE.stone);
  box(SIZE, 0, 0, 2, H, SIZE * 2, PALETTE.stone);
  // merlature
  for (let i = -SIZE + 2; i <= SIZE - 2; i += 4) {
    box(i, H, -SIZE, 2, 1, 2, PALETTE.stoneDark, 0.03);
    box(i, H, SIZE, 2, 1, 2, PALETTE.stoneDark, 0.03);
    box(-SIZE, H, i, 2, 1, 2, PALETTE.stoneDark, 0.03);
    box(SIZE, H, i, 2, 1, 2, PALETTE.stoneDark, 0.03);
  }

  // Piattaforma centrale con scale su due lati
  const PH = 2.4;
  box(0, 0, 0, 9, PH, 9, PALETTE.stone);
  stairs(-4.5 - 0.4 - 0.8 * (Math.ceil(PH / 0.4) - 1), 0, 1, 0, 3, PH, PALETTE.stoneDark);
  stairs(4.5 + 0.4 + 0.8 * (Math.ceil(PH / 0.4) - 1), 0, -1, 0, 3, PH, PALETTE.stoneDark);
  // cristallo teal sopra la piattaforma (solo decorazione)
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.9), toon(PALETTE.teal, { emissive: PALETTE.teal, emissiveIntensity: 0.6 }));
  crystal.position.set(0, PH + 3.2, 0);
  crystal.name = 'crystal';
  group.add(crystal);
  const light = new THREE.PointLight(PALETTE.teal, 25, 14, 2);
  light.position.copy(crystal.position);
  group.add(light);

  // Colonne attorno al centro
  for (const [x, z] of [[-9, -9], [9, -9], [-9, 9], [9, 9]]) {
    const col = part(new THREE.CylinderGeometry(0.9, 1.1, 6, 10), PALETTE.stone, 0.05);
    col.position.set(x, 3, z);
    group.add(col);
    solids.push(col);
    colliders.push(new THREE.Box3(new THREE.Vector3(x - 0.9, 0, z - 0.9), new THREE.Vector3(x + 0.9, 6, z + 0.9)));
    box(x, 6, z, 2.6, 0.6, 2.6, PALETTE.stoneDark, 0.04);
  }

  // Basi delle due squadre (rialzate) a nord e sud
  for (const s of [-1, 1]) {
    const z = s * 27;
    box(0, 0, z, 16, 1.2, 8, PALETTE.stoneDark);
    stairs(0, s * 21, 0, s, 10, 1.2, PALETTE.stone);
    // tendone di stoffa
    const banner = part(new THREE.BoxGeometry(6, 3.2, 0.2), PALETTE.cloth, 0.03);
    banner.position.set(0, 4.4, s * 33.8);
    group.add(banner);
  }

  // Coperture simmetriche: casse di legno e muretti
  const crates: [number, number, number][] = [
    [-14, 0, -14], [14, 0, 14], [-15.5, 0, -12], [15.5, 0, 12], [-14, 1.4, -14], [14, 1.4, 14],
    [14, 0, -16], [-14, 0, 16], [22, 0, 0], [-22, 0, 0], [22, 0, 1.6], [-22, 0, -1.6],
  ];
  for (const [x, y, z] of crates) {
    const c = box(x, y, z, 1.4, 1.4, 1.4, PALETTE.wood, 0.04);
    const band = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.18, 1.44), toon(PALETTE.woodDark));
    c.add(band);
  }
  for (const s of [-1, 1]) {
    box(s * 6, 0, s * 17, 7, 1.6, 1, PALETTE.stone, 0.04);
    box(s * -17, 0, s * 6, 1, 1.6, 7, PALETTE.stone, 0.04);
    box(s * 27, 0, s * -18, 6, 3.2, 6, PALETTE.stoneDark);
    stairs(s * 18, s * -18, s, 0, 3, 3.2, PALETTE.stone);
  }

  const spawns = [
    new THREE.Vector3(-4, 1.2, 27), new THREE.Vector3(4, 1.2, 27), new THREE.Vector3(0, 1.2, 29),
    new THREE.Vector3(-4, 1.2, -27), new THREE.Vector3(4, 1.2, -27), new THREE.Vector3(0, 1.2, -29),
  ];

  return { group, colliders, solids, spawns };
}
