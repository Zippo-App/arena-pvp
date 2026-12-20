import * as THREE from 'three';
import { part, toon, brushTexture } from './toon';

// Palette dipinta a mano, come gli eroi: pietra color crema calda, legno rossiccio,
// erba e muschio saturi, cielo azzurro intenso
export const PALETTE = {
  sand: 0xe0c48e,
  stone: 0xe2cfa6,
  stoneDark: 0xb0946c,
  wood: 0x9a5a32,
  woodDark: 0x5a3220,
  cloth: 0x3f6fae,
  teal: 0x3fe0c0,
  sky: 0xb8def4,
  grass: 0x6fae3c,
};

/**
 * Pietra realistica: la grana è proiettata dall'alto, di fronte e di lato (in coordinate del mondo),
 * così muri lunghi e cubi piccoli hanno la stessa scala di dettaglio.
 */
const stoneCache = new Map<number, THREE.MeshStandardMaterial>();
function stoneMat(color: number, scale = 0.35) {
  const key = color * 10 + scale;
  if (stoneCache.has(key)) return stoneCache.get(key)!;
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.95, map: brushTexture });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uScale = { value: scale };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP;\nvarying vec3 vWN;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP;\nvarying vec3 vWN;\nuniform float uScale;')
      .replace('#include <map_fragment>', `
        vec3 bw = pow(abs(vWN), vec3(4.0)); bw /= (bw.x + bw.y + bw.z);
        vec4 tx = texture2D(map, vWP.yz * uScale) * bw.x + texture2D(map, vWP.xz * uScale) * bw.y + texture2D(map, vWP.xy * uScale) * bw.z;
        diffuseColor *= tx;
        // blocchi squadrati sui muri: linee di malta orizzontali e verticali sfalsate
        float row = floor(vWP.y / 0.8);
        float u = (bw.x > bw.z ? vWP.z : vWP.x) + mod(row, 2.0) * 0.6;
        float mortar = max(1.0 - smoothstep(0.0, 0.035, abs(fract(vWP.y / 0.8) - 0.0) * 0.8), 1.0 - smoothstep(0.0, 0.035, abs(fract(u / 1.2) - 0.0) * 1.2));
        diffuseColor.rgb *= 1.0 - mortar * 0.3 * (1.0 - bw.y);
        // pittura a mano: base più scura e fredda con un velo di muschio, sommità calda e chiara
        float hgt = smoothstep(0.0, 4.0, vWP.y);
        float moss = (1.0 - smoothstep(0.0, 0.7, vWP.y)) * smoothstep(0.35, 0.75, tx.g) * (1.0 - bw.y);
        diffuseColor.rgb *= mix(vec3(0.74, 0.76, 0.86), vec3(1.07, 1.03, 0.95), hgt);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.32, 0.5, 0.16), moss * 0.7);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.08, 1.04, 0.92), bw.y);`);
  };
  m.customProgramCacheKey = () => 'stone';
  stoneCache.set(key, m);
  return m;
}

/** legno con venature per le casse */
const woodTexture = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#c9a07a';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 120; i++) {
    const y = Math.random() * 256;
    g.strokeStyle = `rgba(70,40,20,${0.05 + Math.random() * 0.18})`;
    g.lineWidth = 1 + Math.random() * 3;
    g.beginPath();
    g.moveTo(0, y);
    for (let x = 0; x <= 256; x += 16) g.lineTo(x, y + Math.sin(x * 0.03 + i) * 3);
    g.stroke();
  }
  // assi
  g.fillStyle = 'rgba(40,24,12,0.6)';
  for (const y of [0, 85, 170]) g.fillRect(0, y, 256, 3);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
})();

export interface Arena {
  group: THREE.Group;
  colliders: THREE.Box3[];
  /** mesh colpibili dai raggi (mira, telecamera) */
  solids: THREE.Object3D[];
  spawns: THREE.Vector3[];
}

/** pavimento a lastre di pietra irregolari, con fughe e grana; la stessa tela fa da rilievo */
function floorTexture() {
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.fillStyle = '#5e7a34';
  g.fillRect(0, 0, size, size);
  let seed = 4242;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const rowH = size / 6;
  for (let r = 0; r < 6; r++) {
    let x = -rnd() * 120;
    while (x < size) {
      const w = 110 + rnd() * 140;
      const v = 0.74 + rnd() * 0.16;
      // lastre di tonalità diverse: crema, ocra, rosata
      const tint = [[232, 206, 160], [222, 184, 128], [226, 190, 160], [214, 200, 168]][Math.floor(rnd() * 4)];
      const R = Math.round(tint[0] * v), G = Math.round(tint[1] * v), B = Math.round(tint[2] * v);
      g.fillStyle = `rgb(${R},${G},${B})`;
      const gap = 3;
      g.beginPath();
      g.roundRect(x + gap, r * rowH + gap, w - gap * 2, rowH - gap * 2, 10);
      g.fill();
      // bordo consumato più scuro
      g.strokeStyle = 'rgba(120,70,40,0.3)';
      g.lineWidth = 8;
      g.stroke();
      // luce dipinta sul bordo in alto
      g.strokeStyle = 'rgba(255,245,220,0.35)';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(x + 12, r * rowH + 8);
      g.lineTo(x + w - 12, r * rowH + 8);
      g.stroke();
      x += w;
    }
  }
  grain(g, size);
  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(14, 14);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const bump = map.clone();
  bump.colorSpace = THREE.NoColorSpace;
  return { map, bump };
}

/** grana fine (stesso disegno della pietra) */
function grain(g: CanvasRenderingContext2D, size: number) {
  for (let i = 0; i < 26000; i++) {
    const v = Math.random() > 0.5 ? 255 : 0;
    g.fillStyle = `rgba(${v},${v},${v},${Math.random() * 0.07})`;
    g.fillRect(Math.random() * size, Math.random() * size, 1 + Math.random() * 2.5, 1 + Math.random() * 2.5);
  }
}

export function buildArena(): Arena {
  const group = new THREE.Group();
  const colliders: THREE.Box3[] = [];
  const solids: THREE.Object3D[] = [];
  const SIZE = 36;

  const ft = floorTexture();
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(SIZE * 2, SIZE * 2), new THREE.MeshStandardMaterial({ map: ft.map, bumpMap: ft.bump, bumpScale: 1.2, roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);
  solids.push(floor);

  /** box con base a quota y */
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, color: number, outline = 0.05) => {
    const m = part(new THREE.BoxGeometry(w, h, d), color, outline);
    m.material = color === PALETTE.wood ? new THREE.MeshStandardMaterial({ color: 0xb08a68, map: woodTexture, roughness: 0.8 }) : stoneMat(color);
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
    const col = part(new THREE.CylinderGeometry(0.9, 1.1, 6, 24), PALETTE.stone, 0.05);
    col.material = stoneMat(PALETTE.stone);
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
    const banner = part(new THREE.BoxGeometry(6, 3.2, 0.2), 0xffffff, 0.03);
    banner.material = new THREE.MeshStandardMaterial({ map: bannerTexture(s > 0 ? '#3f5f8a' : '#8a3a2a', '#e8dcc4', true), roughness: 0.95 });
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
function bannerTexture(bg: string, fg: string, wide = false) {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 256;
  void wide;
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
  // un colore per elemento: terra, fuoco, aria, acqua
  const texs = ['#5f8a2e', '#c8401e', '#7fc8d8', '#2f6fc0'].map((c) => bannerTexture(c, '#fbf0d8'));
  let bi = 0;
  const geo = new THREE.PlaneGeometry(2, 4);
  for (const [nx, nz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
    for (const off of [-20, 20]) {
      const tex = texs[bi++ % texs.length];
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
  const rockGeo = (() => {
    const g0 = new THREE.IcosahedronGeometry(1, 2);
    const p = g0.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(p, i);
      v.multiplyScalar(1 + Math.sin(v.x * 5.1) * Math.sin(v.y * 4.3) * Math.sin(v.z * 3.7) * 0.25);
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g0.computeVertexNormals();
    return g0;
  })();
  const grassMat = toon(PALETTE.grass, { roughness: 1, side: THREE.DoubleSide });
  const grassGeo = new THREE.ConeGeometry(0.05, 0.6, 3);
  for (let i = 0; i < 140; i++) {
    const side = Math.floor(rnd() * 4);
    const along = (rnd() * 2 - 1) * (SIZE - 3);
    const inset = SIZE - 1.6 - rnd() * 2.5;
    const x = side < 2 ? along : (side === 2 ? inset : -inset);
    const z = side < 2 ? (side === 0 ? inset : -inset) : along;
    if (i % 3 === 0) {
      const r = part(rockGeo, rnd() > 0.5 ? 0x8e8478 : 0x9d9284, 0.03);
      r.material = stoneMat(rnd() > 0.5 ? 0x8e8478 : 0x9d9284, 0.8);
      const sc = 0.3 + rnd() * 0.6;
      r.scale.set(sc * (1 + rnd() * 0.5), sc * 0.7, sc);
      r.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
      r.position.set(x, sc * 0.3, z);
      group.add(r);
    } else {
      const tuft = new THREE.Group();
      for (let j = 0; j < 14; j++) {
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
    (cage.material as THREE.MeshStandardMaterial).transparent = true;
    (cage.material as THREE.MeshStandardMaterial).opacity = 0.55;
    (cage.material as THREE.MeshStandardMaterial).metalness = 0.8;
    lan.position.set(x + Math.sign(-x) * 1.25, 4.6, z + Math.sign(-z) * 1.25);
    group.add(lan);
  }

  // cerchio di rune attorno alla piattaforma centrale
  const runes = new THREE.Mesh(new THREE.RingGeometry(7.2, 7.6, 64), new THREE.MeshBasicMaterial({ color: 0x3fd6b0, transparent: true, opacity: 0.5 }));
  runes.rotation.x = -Math.PI / 2;
  runes.position.y = 0.02;
  group.add(runes);

  // montagne lontane, sfumate dalla nebbia
  const mountMat = new THREE.MeshStandardMaterial({ color: 0x7f9cc0, roughness: 1, flatShading: true });
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + rnd() * 0.2;
    const d = 95 + rnd() * 40;
    const h = 25 + rnd() * 30;
    // montagna con creste irregolari
    const mg = new THREE.ConeGeometry(18 + rnd() * 15, h, 16, 6);
    const mp = mg.getAttribute('position');
    for (let k = 0; k < mp.count; k++) {
      const y = mp.getY(k);
      if (y > h / 2 - 0.01) continue;
      const f = 1 + (rnd() - 0.5) * 0.35;
      mp.setX(k, mp.getX(k) * f);
      mp.setZ(k, mp.getZ(k) * f);
      mp.setY(k, y + (rnd() - 0.5) * h * 0.08);
    }
    mg.computeVertexNormals();
    const m = new THREE.Mesh(mg, mountMat);
    m.position.set(Math.cos(a) * d, h / 2 - 2, Math.sin(a) * d);
    m.rotation.y = rnd() * 3;
    group.add(m);
  }

  // alberi dalle chiome tonde e dipinte, fuori dalle mura (si vedono sopra le merlature)
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6a4026, roughness: 1 });
  const leafMats = [0x5f9e34, 0x78b83e, 0x4e8a3a, 0x8cc04a].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9, flatShading: true }));
  const blob = new THREE.IcosahedronGeometry(1, 1);
  for (let i = 0; i < 34; i++) {
    const a = (i / 34) * Math.PI * 2 + rnd() * 0.15;
    const d = SIZE + 6 + rnd() * 14;
    const tree = new THREE.Group();
    const h = 6 + rnd() * 5;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.6, h, 7), trunkMat);
    trunk.position.y = h / 2;
    tree.add(trunk);
    for (let k = 0; k < 5; k++) {
      const leaf = new THREE.Mesh(blob, leafMats[Math.floor(rnd() * leafMats.length)]);
      const r = 2 + rnd() * 1.8;
      leaf.scale.set(r, r * 0.85, r);
      leaf.position.set((rnd() - 0.5) * 3.5, h + (rnd() - 0.2) * 2.5, (rnd() - 0.5) * 3.5);
      leaf.castShadow = true;
      tree.add(leaf);
    }
    tree.position.set(Math.cos(a) * d * 1.02, 0, Math.sin(a) * d * 1.02);
    group.add(tree);
  }

  // fiorellini colorati tra l'erba
  const flowerGeo = new THREE.SphereGeometry(0.07, 6, 4);
  const flowerMats = [0xffe36a, 0xff8fb8, 0xffffff, 0x9fd0ff].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, emissive: c, emissiveIntensity: 0.12 }));
  for (let i = 0; i < 90; i++) {
    const side = Math.floor(rnd() * 4);
    const along = (rnd() * 2 - 1) * (SIZE - 3);
    const inset = SIZE - 1.5 - rnd() * 3;
    const f = new THREE.Mesh(flowerGeo, flowerMats[i % flowerMats.length]);
    f.position.set(side < 2 ? along : side === 2 ? inset : -inset, 0.12 + rnd() * 0.25, side < 2 ? (side === 0 ? inset : -inset) : along);
    group.add(f);
  }
}
