import * as THREE from 'three';
import { part, toon, brushTexture } from './toon';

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
    (m.material as THREE.MeshToonMaterial).map = brushTexture;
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

  decorate(group, SIZE);

  const spawns = [
    new THREE.Vector3(-4, 1.2, 27), new THREE.Vector3(4, 1.2, 27), new THREE.Vector3(0, 1.2, 29),
    new THREE.Vector3(-4, 1.2, -27), new THREE.Vector3(4, 1.2, -27), new THREE.Vector3(0, 1.2, -29),
  ];

  return { group, colliders, solids, spawns };
}

/** stendardo di stoffa con il simbolo a spirale */
function bannerTexture(bg: string, fg: string) {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = bg;
  g.fillRect(0, 0, 128, 256);
  g.fillStyle = 'rgba(0,0,0,0.15)';
  g.fillRect(0, 0, 128, 18);
  g.strokeStyle = fg;
  g.lineWidth = 9;
  g.lineCap = 'round';
  g.beginPath();
  for (let a = 0; a < Math.PI * 5; a += 0.1) {
    const r = 4 + a * 3.2;
    const x = 64 + Math.cos(a) * r, y = 120 + Math.sin(a) * r;
    if (a === 0) g.moveTo(x, y); else g.lineTo(x, y);
  }
  g.stroke();
  // coda a punta
  g.fillStyle = bg;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Elementi solo decorativi (senza collisioni): stendardi, rocce, ciuffi d'erba, lanterne, montagne lontane. */
function decorate(group: THREE.Group, SIZE: number) {
  const rnd = (() => { let x = 12345; return () => ((x = (x * 16807) % 2147483647) / 2147483647); })();

  // stendardi sulle mura interne, alternando i colori delle due "squadre"
  const texA = bannerTexture('#6f8fae', '#f4ead8');
  const texB = bannerTexture('#a8553c', '#f4ead8');
  const geo = new THREE.PlaneGeometry(2, 4);
  for (const [nx, nz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
    for (const off of [-20, 20]) {
      const tex = nz > 0 || nx > 0 ? texA : texB;
      const m = new THREE.Mesh(geo, toon(0xffffff, { map: tex, side: THREE.DoubleSide }, 0));
      const wall = SIZE - 1.05;
      m.position.set(nx !== 0 ? -nx * wall : off, 4.4, nz !== 0 ? -nz * wall : off);
      m.rotation.y = Math.atan2(nx, nz);
      m.castShadow = true;
      group.add(m);
      const rod = part(new THREE.CylinderGeometry(0.06, 0.06, 2.6, 6), 0x5e3426, 0.02);
      rod.rotation.z = Math.PI / 2;
      rod.position.set(0, 2.05, 0.02);
      m.add(rod);
    }
  }

  // rocce e ciuffi d'erba sparsi vicino ai bordi
  const rockGeo = new THREE.DodecahedronGeometry(1);
  const grassMat = toon(0x7f9a5a, {}, 0.15);
  const grassGeo = new THREE.ConeGeometry(0.12, 0.7, 4);
  for (let i = 0; i < 70; i++) {
    const side = Math.floor(rnd() * 4);
    const along = (rnd() * 2 - 1) * (SIZE - 3);
    const inset = SIZE - 1.6 - rnd() * 2.5;
    const x = side < 2 ? along : (side === 2 ? inset : -inset);
    const z = side < 2 ? (side === 0 ? inset : -inset) : along;
    if (i % 3 === 0) {
      const r = part(rockGeo, rnd() > 0.5 ? 0x8e8478 : 0x9d9284, 0.03);
      const sc = 0.3 + rnd() * 0.6;
      r.scale.set(sc * (1 + rnd() * 0.5), sc * 0.7, sc);
      r.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
      r.position.set(x, sc * 0.3, z);
      group.add(r);
    } else {
      const tuft = new THREE.Group();
      for (let j = 0; j < 5; j++) {
        const b = new THREE.Mesh(grassGeo, grassMat);
        b.position.set((rnd() - 0.5) * 0.4, 0.3, (rnd() - 0.5) * 0.4);
        b.rotation.set((rnd() - 0.5) * 0.6, 0, (rnd() - 0.5) * 0.6);
        tuft.add(b);
      }
      tuft.position.set(x, 0, z);
      group.add(tuft);
    }
  }

  // lanterne teal appese alle colonne centrali
  const glow = new THREE.MeshBasicMaterial({ color: 0x5ff0c8 });
  for (const [x, z] of [[-9, -9], [9, -9], [-9, 9], [9, 9]]) {
    const lan = new THREE.Group();
    const cage = part(new THREE.CylinderGeometry(0.22, 0.28, 0.5, 6), 0x5e3426, 0.02);
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), glow);
    lan.add(cage, core);
    cage.scale.set(1, 1, 1);
    (cage.material as THREE.MeshToonMaterial).transparent = true;
    (cage.material as THREE.MeshToonMaterial).opacity = 0.55;
    lan.position.set(x + Math.sign(-x) * 1.25, 4.6, z + Math.sign(-z) * 1.25);
    group.add(lan);
  }

  // cerchio di rune attorno alla piattaforma centrale
  const runes = new THREE.Mesh(new THREE.RingGeometry(7.2, 7.6, 64), new THREE.MeshBasicMaterial({ color: 0x3fd6b0, transparent: true, opacity: 0.5 }));
  runes.rotation.x = -Math.PI / 2;
  runes.position.y = 0.02;
  group.add(runes);

  // montagne lontane, sfumate dalla nebbia
  const mountMat = toon(0xb7aa9a, {}, 0);
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + rnd() * 0.2;
    const d = 95 + rnd() * 40;
    const h = 25 + rnd() * 30;
    const m = new THREE.Mesh(new THREE.ConeGeometry(18 + rnd() * 15, h, 6), mountMat);
    m.position.set(Math.cos(a) * d, h / 2 - 2, Math.sin(a) * d);
    m.rotation.y = rnd() * 3;
    group.add(m);
  }
}
