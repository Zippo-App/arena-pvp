import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { HeroKind, HeroLook } from './character';
import type { Effects } from './fx';

/**
 * Eroi realistici costruiti con modelli gratuiti (licenza CC0) di Quaternius:
 * - abiti con cappuccio "Ranger" della raccolta Modular Character Outfits - Fantasy;
 * - testa e volto dei Universal Base Characters;
 * - animazioni della Universal Animation Library 1 e 2 (stesso scheletro).
 * Ogni elemento ha i suoi colori di stoffa, cuoio e metallo e un accessorio solido
 * fatto del proprio elemento. Nessun effetto particellare sul modello di base.
 */

interface ElementStyle {
  /** stoffa chiara e scura (sostituiscono i due verdi dell'abito originale) */
  cloth: number;
  cloth2: number;
  leather: number;
  metal: number;
  metalness: number;
  /** altezza in metri e allargamento di spalle e fianchi */
  height: number;
  width: number;
  /** parti dell'abito da togliere */
  hide: RegExp | null;
}

const STYLES: Record<HeroKind, ElementStyle> = {
  earth: { cloth: 0xb08440, cloth2: 0x5c3f22, leather: 0x3e2a1a, metal: 0x8c867a, metalness: 0.15, height: 1.95, width: 1.08, hide: null },
  fire: { cloth: 0xe0381c, cloth2: 0x8a1a0c, leather: 0x2a1c18, metal: 0xd89a3a, metalness: 0.9, height: 1.85, width: 1, hide: /Acc_Pauldron/ },
  air: { cloth: 0xd8e2e8, cloth2: 0x7cc4ec, leather: 0xe2d2b8, metal: 0xe0e6ea, metalness: 0.9, height: 1.71, width: 0.96, hide: /Acc_Pauldron|Arms_Bracer/ },
  water: { cloth: 0x2aa0e8, cloth2: 0x0a3e7a, leather: 0x1a3550, metal: 0xc4e6f0, metalness: 0.9, height: 1.75, width: 1, hide: /Arms_Bracer/ },
  lightning: { cloth: 0x2a2e70, cloth2: 0xd8a810, leather: 0x18181e, metal: 0xc07a3a, metalness: 0.95, height: 1.83, width: 0.98, hide: null },
  shadow: { cloth: 0x8a3ae0, cloth2: 0x24103c, leather: 0x121014, metal: 0x4a4258, metalness: 0.8, height: 1.72, width: 0.95, hide: /Acc_Pauldron/ },
};

/** ossa del busto: queste seguono le animazioni "da sopra la vita" */
const UPPER = /^(spine_0[23]|neck_01|Head|clavicle_|upperarm_|lowerarm_|hand_|index_|middle_|pinky_|ring_|thumb_)/;

let bodies: Record<'m' | 'f', GLTF> | null = null;
let outfits: Record<'m' | 'f', GLTF> | null = null;
const legsClips = new Map<string, THREE.AnimationClip>();
const upperClips = new Map<string, THREE.AnimationClip>();
let fxRef: Effects | null = null;

export const modelsReady = () => bodies !== null;
/** effetti particellari usati durante le abilità (scatti, aure) */
export const setAvatarFx = (fx: Effects) => (fxRef = fx);

/** carica corpi, abiti e animazioni; onProgress riceve un numero da 0 a 1 */
export async function loadModels(onProgress: (k: number) => void) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const files = ['Anims.glb', 'Anims2.glb', 'Male.glb', 'Female.glb', 'MaleOutfit.glb', 'FemaleOutfit.glb'];
  const loaded = files.map(() => 0);
  const weights = [0.3, 0.38, 0.06, 0.06, 0.1, 0.1];
  const report = () => onProgress(loaded.reduce((a, k, i) => a + k * weights[i], 0));
  const [anims, anims2, male, female, maleO, femaleO] = await Promise.all(files.map((f, i) => loader.loadAsync(import.meta.env.BASE_URL + 'models/' + f, (e) => {
    if (e.total) { loaded[i] = e.loaded / e.total; report(); }
  })));
  const bone = (t: THREE.KeyframeTrack) => t.name.slice(0, t.name.lastIndexOf('.'));
  for (const c of [...anims.animations, ...anims2.animations]) {
    // niente spostamenti della radice: il movimento lo decide il gioco
    const tracks = c.tracks.filter((t) => !(bone(t) === 'root' && t.name.endsWith('.position')));
    legsClips.set(c.name, new THREE.AnimationClip(c.name + '_legs', c.duration, tracks.filter((t) => !UPPER.test(bone(t)))));
    upperClips.set(c.name, new THREE.AnimationClip(c.name + '_upper', c.duration, tracks.filter((t) => UPPER.test(bone(t)))));
  }
  for (const g of [male, female]) markSkin(g.scene);
  bodies = { m: male, f: female };
  outfits = { m: maleO, f: femaleO };
  onProgress(1);
}

/** segna quali vertici appartengono a testa e collo: del corpo base si tiene solo il volto */
function markSkin(scene: THREE.Object3D) {
  scene.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh || !(m.material as THREE.Material).name.startsWith('MI_Superhero')) return;
    const names = m.skeleton.bones.map((b) => b.name);
    const head = names.indexOf('Head'), neck = names.indexOf('neck_01');
    const si = m.geometry.getAttribute('skinIndex'), sw = m.geometry.getAttribute('skinWeight');
    const out = new Float32Array(si.count);
    for (let v = 0; v < si.count; v++) {
      let w = 0;
      for (let k = 0; k < 4; k++) {
        const idx = si.getComponent(v, k), wt = sw.getComponent(v, k);
        if (idx === head) w += wt;
        else if (idx === neck) w += wt;
      }
      out[v] = w;
    }
    m.geometry.setAttribute('aSkin', new THREE.BufferAttribute(out, 1));
  });
}

/** volto: il materiale originale, ma del corpo base resta solo testa e collo (il resto è sotto l'abito) */
function headMaterial(old: THREE.MeshStandardMaterial) {
  const m = old.clone();
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSkin;\nvarying float vSkin;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSkin = aSkin;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vSkin;')
      .replace('void main() {', 'void main() {\n  if (vSkin < 0.5) discard;');
  };
  m.customProgramCacheKey = () => 'head';
  return m;
}

/**
 * abito: i due verdi diventano le stoffe dell'elemento, il marrone il cuoio, il grigio il metallo.
 * La luminosità della texture originale resta, così pieghe e cuciture si vedono ancora.
 */
function outfitMaterial(old: THREE.MeshStandardMaterial, st: ElementStyle) {
  const m = old.clone();
  const col = (c: number) => new THREE.Color(c);
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uCloth = { value: col(st.cloth) };
    sh.uniforms.uCloth2 = { value: col(st.cloth2) };
    sh.uniforms.uLeather = { value: col(st.leather) };
    sh.uniforms.uMetal = { value: col(st.metal) };
    sh.uniforms.uMetalness = { value: st.metalness };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uCloth, uCloth2, uLeather, uMetal;\nuniform float uMetalness;\nfloat gMetal = 0.0;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec3 c = diffuseColor.rgb;
          float lum = dot(c, vec3(0.3, 0.59, 0.11));
          float sat = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
          float green = smoothstep(1.05, 1.25, c.g / max(max(c.r, c.b), 0.002));
          float brown = smoothstep(1.3, 1.8, c.r / max(c.b, 0.002)) * step(c.g, c.r * 1.05) * (1.0 - green);
          float grey = (1.0 - smoothstep(1.1, 1.35, max(c.r, max(c.g, c.b)) / max(min(c.r, min(c.g, c.b)), 0.002))) * smoothstep(0.03, 0.08, lum) * (1.0 - green) * (1.0 - brown);
          float light = smoothstep(0.08, 0.2, lum);
          vec3 cloth = mix(uCloth2 * clamp(lum / 0.035, 0.3, 1.8), uCloth * clamp(lum / 0.25, 0.3, 1.5), light);
          c = mix(c, cloth, green);
          c = mix(c, uLeather * clamp(lum / 0.06, 0.3, 1.8), brown);
          c = mix(c, uMetal * clamp(lum / 0.35, 0.4, 1.5), grey);
          gMetal = grey;
          diffuseColor.rgb = min(c, vec3(0.92));
        }`)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor = mix(metalnessFactor, uMetalness, gMetal);');
  };
  m.customProgramCacheKey = () => 'outfit';
  return m;
}

/** roccia, ossidiana, ghiaccio: superficie irregolare fatta da un poliedro deformato */
function rockGeometry(r: number, seed: number, detail = 1) {
  const g = new THREE.IcosahedronGeometry(r, detail);
  const p = g.getAttribute('position');
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = Math.sin(v.x * 37 + seed) * Math.sin(v.y * 41 + seed * 2) * Math.sin(v.z * 29 + seed * 3);
    v.multiplyScalar(1 + n * 0.18);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

type Once = 'shoot' | 'cast' | 'hit' | 'cheer';

/** movimento extra fatto a mano, sopra l'animazione */
type Overlay = 'kick' | 'flip' | 'clap' | 'reach' | 'raise' | 'charge';

type AnimSpec = { clip: string; len: number; scale: number; full?: boolean; overlay?: Overlay; olen?: number; mirror?: string; next?: string };

/**
 * Animazione di ogni abilità (la chiave è quella dei messaggi di rete).
 * full = tutto il corpo; altrimenti solo busto e braccia. overlay = ritocco fatto a mano.
 * mirror = clip usata per il colpo con l'altra mano.
 */
/** Rock Slab: quando il masso arriva in mano e quando parte (secondi dall'inizio) */
export const SLAB_TIMING = { grab: 0.24, release: 0.62 };

const ABILITY_ANIM: Record<string, AnimSpec> = {
  // Oren (terra)
  slab: { clip: 'Spell_Simple_Enter', len: 0.42, scale: 1.3, overlay: 'raise', olen: 0.42, next: 'slabthrow' },
  slabthrow: { clip: 'OverhandThrow', len: 0.5, scale: 2.4 },
  stomp: { clip: 'Sword_Attack', len: 0.7, scale: 1.5, full: true, overlay: 'clap', olen: 0.45 },
  wall: { clip: 'Crouch_Idle_Loop', len: 0.6, scale: 1, full: true },
  wallkick: { clip: 'Idle_Loop', len: 0.5, scale: 1, overlay: 'kick', olen: 0.5 },
  metal: { clip: 'Spell_Simple_Enter', len: 0.7, scale: 1.2 },
  rocktomp: { clip: 'Spell_Simple_Enter', len: 0.9, scale: 1.1, overlay: 'raise', olen: 0.9 },
  // Ignis (fuoco)
  wisp: { clip: 'Spell_Simple_Shoot', len: 0.35, scale: 1.6 },
  flame: { clip: 'Idle_Loop', len: 0.25, scale: 1, overlay: 'reach', olen: 0.25 },
  fbcharge: { clip: 'Spell_Simple_Idle_Loop', len: 0.4, scale: 1, overlay: 'charge', olen: 0.4 },
  fireball: { clip: 'OverhandThrow', len: 0.6, scale: 2.1 },
  pillar: { clip: 'Spell_Simple_Shoot', len: 0.5, scale: 1.1, overlay: 'raise', olen: 0.5 },
  meteorup: { clip: 'Jump_Start', len: 0.6, scale: 0.8, full: true, overlay: 'raise', olen: 0.6 },
  // Bree (aria)
  'base-air': { clip: 'Punch_Cross', len: 0.3, scale: 1.8, mirror: 'Punch_Jab' },
  flystep: { clip: 'NinjaJump_Start', len: 0.55, scale: 1.6, full: true, overlay: 'flip', olen: 0.55 },
  airslash: { clip: 'Idle_Loop', len: 0.45, scale: 1, overlay: 'clap', olen: 0.45 },
  stream: { clip: 'Idle_Loop', len: 0.7, scale: 1, overlay: 'reach', olen: 0.7 },
  hurricane: { clip: 'Spell_Simple_Enter', len: 0.9, scale: 1.3, overlay: 'raise', olen: 0.9 },
  // Koralia (acqua)
  'base-water': { clip: 'Sword_Regular_A', len: 0.4, scale: 1.3, mirror: 'Sword_Regular_B' },
  icespikes: { clip: 'PickUp_Table', len: 0.6, scale: 1.7, full: true },
  bubble: { clip: 'Spell_Simple_Shoot', len: 0.2, scale: 2.2 },
  healwater: { clip: 'Idle_Torch_Loop', len: 0.8, scale: 1, overlay: 'raise', olen: 0.8 },
  tsunami: { clip: 'Idle_Loop', len: 0.9, scale: 1, overlay: 'reach', olen: 0.9 },
  // Zoom (fulmine)
  'base-lightning': { clip: 'Punch_Jab', len: 0.28, scale: 2, mirror: 'Melee_Hook' },
  chain: { clip: 'Spell_Simple_Shoot', len: 0.45, scale: 1.4 },
  tbcharge: { clip: 'Spell_Simple_Idle_Loop', len: 0.35, scale: 1, overlay: 'charge', olen: 0.35 },
  thunderbolt: { clip: 'OverhandThrow', len: 0.55, scale: 2.3 },
  conduit: { clip: 'Spell_Simple_Enter', len: 0.7, scale: 1.2 },
  volt: { clip: 'Punch_Jab', len: 0.25, scale: 2 },
  tempest: { clip: 'Spell_Simple_Shoot', len: 1.0, scale: 0.8, overlay: 'raise', olen: 1.0 },
  // Lilyx (ombra)
  'base-shadow': { clip: 'Sword_Regular_A', len: 0.3, scale: 1.6, mirror: 'Sword_Regular_B' },
  hex: { clip: 'Spell_Simple_Shoot', len: 0.45, scale: 1.3 },
  backstab: { clip: 'Sword_Dash', len: 0.55, scale: 2.4, full: true },
  recall: { clip: 'Crouch_Idle_Loop', len: 0.45, scale: 1, full: true },
  night: { clip: 'Spell_Simple_Enter', len: 1.0, scale: 0.8, overlay: 'raise', olen: 1.0 },
};

export class AnimatedHero {
  root = new THREE.Group();
  /** mano destra e sinistra, da cui partono i colpi */
  muzzle = new THREE.Object3D();
  muzzleL = new THREE.Object3D();
  /** pivot all'altezza dei fianchi: serve per inclinarsi e fare capriole */
  private pivot = new THREE.Group();
  private model: THREE.Object3D;
  private mixer: THREE.AnimationMixer;
  private legsActs = new Map<string, THREE.AnimationAction>();
  private upperActs = new Map<string, THREE.AnimationAction>();
  private curLegs?: THREE.AnimationAction;
  private curUpper?: THREE.AnimationAction;
  private legsName = '';
  private upperName = '';
  private upperOnceT = 0;
  private fullOnceT = 0;
  private wasDead = false;
  private materials: THREE.Material[] = [];
  private spineBones: THREE.Object3D[] = [];
  private turn = 0;
  private t = Math.random() * 10;
  private sways: { o: THREE.Object3D; base: THREE.Euler; amt: number }[] = [];
  private boneMap = new Map<string, THREE.Object3D>();
  /** ossa ritoccate a mano nell'ultimo fotogramma, con la posa che avevano prima */
  private touched = new Map<THREE.Object3D, THREE.Quaternion>();
  private overlay: { kind: Overlay; t: number; len: number } | null = null;
  /** mano dell'ultimo colpo alternato */
  private leftNext = false;
  /** animazione che segue (es. solleva il masso -> lo lancia) */
  private nextAnim: { kind: string; t: number } | null = null;
  /** masso tenuto in mano da Oren prima del lancio */
  private heldRock: THREE.Mesh | null = null;
  private rockT = -1;
  /** stati attivi (armatura, scatti, aure…): una lettera per stato */
  private status = '';
  private armor: THREE.Object3D[] = [];
  private whirl: THREE.Group;
  private lean = new THREE.Vector2();
  private vel = new THREE.Vector2();
  private emitT = 0;
  readonly sex: 'm' | 'f';

  constructor(public look: HeroLook) {
    const kind = look.kind;
    const st = STYLES[kind];
    this.sex = look.sex;
    // scheletro e abito con cappuccio
    this.model = SkeletonUtils.clone(outfits![look.sex].scene);
    const model = this.model;
    model.traverse((o) => this.boneMap.set(o.name, o));

    const outfitMeshes: THREE.SkinnedMesh[] = [];
    model.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) outfitMeshes.push(o as THREE.SkinnedMesh); });
    for (const mesh of outfitMeshes) {
      if (st.hide?.test(mesh.name)) { mesh.visible = false; continue; }
      const old = mesh.material as THREE.MeshStandardMaterial;
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      // la pelle di mani e braccia resta com'è, il resto prende i colori dell'elemento
      const mat = old.name.startsWith('MI_Regular') ? old.clone() : outfitMaterial(old, st);
      mesh.material = mat;
      this.materials.push(mat);
    }

    // volto, occhi e sopracciglia dal corpo base, legati allo stesso scheletro
    const head = SkeletonUtils.clone(bodies![look.sex].scene);
    const heads: THREE.SkinnedMesh[] = [];
    head.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) heads.push(o as THREE.SkinnedMesh); });
    const host = outfitMeshes[0].parent!;
    for (const mesh of heads) {
      const old = mesh.material as THREE.MeshStandardMaterial;
      const bones = mesh.skeleton.bones.map((b) => this.boneMap.get(b.name) as THREE.Bone ?? b);
      const skel = new THREE.Skeleton(bones, mesh.skeleton.boneInverses);
      const mat = old.name.startsWith('MI_Superhero') ? headMaterial(old) : old.clone();
      if (old.name.startsWith('MI_Hair')) { mat.alphaTest = 0.4; mat.side = THREE.DoubleSide; (mat as THREE.MeshStandardMaterial).color.setHex(look.hair).multiplyScalar(0.6); }
      const m2 = new THREE.SkinnedMesh(mesh.geometry, mat);
      m2.name = mesh.name;
      m2.bind(skel, mesh.bindMatrix);
      m2.frustumCulled = false;
      m2.castShadow = true;
      host.add(m2);
      this.materials.push(mat);
    }

    // armatura di metallo (Metal Skin): un guscio metallico appena più grande dell'abito
    const armorMat = new THREE.MeshStandardMaterial({ color: 0x9aa2ae, metalness: 1, roughness: 0.28, transparent: true, opacity: 0.92 });
    armorMat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = vec3(position) + normal * 0.018;');
    };
    armorMat.customProgramCacheKey = () => 'armor';
    this.materials.push(armorMat);
    for (const mesh of outfitMeshes) {
      if (!/Body$|Arms$|Legs$|Hood/.test(mesh.name)) continue;
      const a = new THREE.SkinnedMesh(mesh.geometry, armorMat);
      a.bind(mesh.skeleton, mesh.bindMatrix);
      a.frustumCulled = false;
      a.visible = false;
      a.raycast = () => {};
      mesh.parent!.add(a);
      this.armor.push(a);
    }

    // dimensioni reali: l'altezza dipende da elemento e corpo
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model, true);
    const h = Math.max(1, box.max.y - box.min.y);
    const s = st.height / h;
    this.decorate(kind);
    if (kind === 'earth') {
      this.heldRock = new THREE.Mesh(rockGeometry(0.3, 5), this.std({ color: 0x8a7458, roughness: 0.95, flatShading: true }));
      this.heldRock.castShadow = true;
      this.heldRock.visible = false;
      this.root.add(this.heldRock);
    }
    model.scale.set(s * st.width, s, s * st.width);
    // pivot ai fianchi
    this.pivot.position.y = 1;
    model.position.y = -1;
    this.pivot.add(model);
    this.root.add(this.pivot);

    this.root.updateMatrixWorld(true);
    for (const [m, name, fallback] of [[this.muzzle, 'hand_r', -0.3], [this.muzzleL, 'hand_l', 0.3]] as const) {
      const hand = this.bone(name);
      if (hand) {
        m.position.copy(this.at(name)).add(new THREE.Vector3(0, -0.06, 0.06));
        this.root.add(m);
        hand.attach(m);
      } else {
        m.position.set(fallback, 1.2, 0.4);
        this.root.add(m);
      }
    }
    this.spineBones = ['spine_01', 'spine_02', 'spine_03'].map((n) => this.bone(n)).filter((b): b is THREE.Object3D => !!b);

    // mulinello d'acqua (Healing Water): compare solo durante l'abilità
    this.whirl = new THREE.Group();
    const wm = new THREE.MeshStandardMaterial({ color: 0x7fd4ff, transparent: true, opacity: 0.5, roughness: 0.1, side: THREE.DoubleSide, depthWrite: false });
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.55 + i * 0.08, 0.025, 6, 40, Math.PI * 1.3), wm);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.25 + i * 0.45;
      ring.rotation.z = i * 2;
      this.whirl.add(ring);
    }
    this.whirl.visible = false;
    this.root.add(this.whirl);
    this.materials.push(wm);

    this.mixer = new THREE.AnimationMixer(model);
    for (const [name, clip] of legsClips) this.legsActs.set(name, this.mixer.clipAction(clip));
    for (const [name, clip] of upperClips) this.upperActs.set(name, this.mixer.clipAction(clip));
    this.setLegs('Idle_Loop', 0);
    this.setUpper('Idle_Loop', 0);
  }

  private bone(name: string) {
    return this.boneMap.get(name) ?? null;
  }

  /** posizione (nella posa di partenza) di un osso */
  private at(name: string) {
    return this.bone(name)?.getWorldPosition(new THREE.Vector3()) ?? new THREE.Vector3(0, 1, 0);
  }

  /** aggancia un oggetto a un osso, posizionandolo rispetto all'osso nella posa di partenza */
  private attach(boneName: string, obj: THREE.Object3D, offset = new THREE.Vector3()) {
    const b = this.bone(boneName);
    obj.position.copy(this.at(boneName)).add(offset);
    this.model.add(obj);
    if (b) b.attach(obj);
    obj.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    return obj;
  }

  private std(params: THREE.MeshStandardMaterialParameters) {
    const m = new THREE.MeshStandardMaterial(params);
    this.materials.push(m);
    return m;
  }

  /**
   * Accessorio solido fatto del proprio elemento (nessuna particella).
   * La posa di partenza è a T: le braccia sono distese lungo l'asse X.
   */
  private decorate(kind: HeroKind) {
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const sides = [['l', 1], ['r', -1]] as const;
    switch (kind) {
      case 'earth': {
        // spallacci e ginocchiere di roccia, nocche di pietra
        const rock = this.std({ color: 0x80766a, roughness: 0.95, flatShading: true });
        const moss = this.std({ color: 0x4f6a2e, roughness: 1, flatShading: true });
        sides.forEach(([s, x], i) => {
          const pad = new THREE.Mesh(rockGeometry(0.11, i * 3 + 1), rock);
          pad.scale.set(1.25, 0.75, 1.15);
          this.attach(`upperarm_${s}`, pad, V(x * 0.03, 0.08, 0));
          const moss1 = new THREE.Mesh(rockGeometry(0.05, i + 7, 0), moss);
          moss1.scale.set(1.4, 0.4, 1.2);
          this.attach(`upperarm_${s}`, moss1, V(x * 0.02, 0.15, 0));
          const knuck = new THREE.Mesh(rockGeometry(0.045, i * 5 + 2), rock);
          knuck.scale.set(1.3, 0.8, 1.1);
          this.attach(`hand_${s}`, knuck, V(x * 0.06, 0.03, 0));
          const knee = new THREE.Mesh(rockGeometry(0.06, i * 2 + 4), rock);
          knee.scale.set(1, 1.2, 0.7);
          this.attach(`calf_${s}`, knee, V(0, 0.02, 0.07));
        });
        break;
      }
      case 'fire': {
        // bracciali e spallaccio di ossidiana con crepe di brace che pulsano piano
        const obs = this.std({ color: 0x1a1414, roughness: 0.22, metalness: 0.2, flatShading: true, emissive: 0xff4a10, emissiveIntensity: 0 });
        obs.onBeforeCompile = (sh) => {
          sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position;');
          sh.fragmentShader = sh.fragmentShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vP;')
            .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
              float k = abs(sin(vP.x * 90.0 + sin(vP.y * 70.0) * 2.0) * sin(vP.z * 80.0 + vP.y * 40.0));
              totalEmissiveRadiance = vec3(1.0, 0.32, 0.06) * (1.0 - smoothstep(0.0, 0.12, k)) * 1.6;`);
        };
        sides.forEach(([s, x], i) => {
          const br = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.05, 0.17, 7), obs);
          br.rotation.z = Math.PI / 2;
          this.attach(`lowerarm_${s}`, br, V(x * 0.13, 0, 0));
          if (s === 'l') {
            const pad = new THREE.Mesh(rockGeometry(0.11, 11 + i), obs);
            pad.scale.set(1.3, 0.7, 1.15);
            this.attach('upperarm_l', pad, V(0.03, 0.08, 0));
          }
        });
        break;
      }
      case 'air': {
        // sciarpa lunga e leggera che il vento tira indietro
        const silk = this.std({ color: 0xdff2fb, roughness: 0.6, side: THREE.DoubleSide });
        for (const [x, len] of [[0.05, 0.75], [-0.04, 0.6]] as const) {
          const g = new THREE.PlaneGeometry(0.11, len, 1, 8).translate(0, -len / 2, 0);
          const p = g.getAttribute('position');
          for (let i = 0; i < p.count; i++) { const y = -p.getY(i); p.setZ(i, -y * y * 0.6); }
          g.computeVertexNormals();
          const scarf = new THREE.Mesh(g, silk);
          this.attach('spine_03', scarf, V(x, 0.2, -0.13));
          this.sways.push({ o: scarf, base: scarf.rotation.clone(), amt: 0.12 });
        }
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.03, 8, 20), silk);
        ring.rotation.x = Math.PI / 2;
        this.attach('neck_01', ring, V(0, -0.02, 0.0));
        break;
      }
      case 'water': {
        // cristalli di ghiaccio sulle spalle e bracciali di madreperla
        const ice = this.std({ color: 0xbfeeff, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.85, flatShading: true });
        const pearl = this.std({ color: 0xe8f2f4, roughness: 0.25, metalness: 0.3 });
        sides.forEach(([s, x], i) => {
          for (let k = 0; k < 3; k++) {
            const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.035), ice);
            c.scale.set(1, 2.6 - k * 0.5, 1);
            c.rotation.z = -x * (0.3 + k * 0.35);
            this.attach(`upperarm_${s}`, c, V(x * (0.02 + k * 0.04), 0.13 - k * 0.015, -0.02 + k * 0.02));
          }
          const b = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.012, 8, 20), pearl);
          b.rotation.y = Math.PI / 2;
          this.attach(`lowerarm_${s}`, b, V(x * 0.2, 0, 0));
          void i;
        });
        break;
      }
      case 'lightning': {
        // bobine di rame sugli avambracci e una batteria sulla schiena
        const copper = this.std({ color: 0xc07a40, metalness: 1, roughness: 0.3 });
        const cell = this.std({ color: 0x2a2c34, metalness: 0.6, roughness: 0.4 });
        const glow = this.std({ color: 0x3a3000, emissive: 0xffd21f, emissiveIntensity: 1.2 });
        sides.forEach(([s, x]) => {
          for (let k = 0; k < 3; k++) {
            const c = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.011, 8, 20), copper);
            c.rotation.y = Math.PI / 2;
            this.attach(`lowerarm_${s}`, c, V(x * (0.06 + k * 0.045), 0, 0));
          }
        });
        const bat = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.26, 16), cell);
        this.attach('spine_03', bat, V(0, -0.02, -0.17));
        const band = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.03, 16), glow);
        this.attach('spine_03', band, V(0, 0.03, -0.17));
        break;
      }
      case 'shadow': {
        // maschera di stoffa sul volto: si vedono solo gli occhi
        const mask = this.std({ color: 0x18121e, roughness: 0.85, side: THREE.DoubleSide });
        const g = new THREE.SphereGeometry(0.105, 18, 10, Math.PI * 0.12, Math.PI * 0.76, Math.PI * 0.5, Math.PI * 0.3);
        const m = new THREE.Mesh(g, mask);
        m.scale.set(1, 1.15, 1.18);
        this.attach('Head', m, V(0, 0.09, 0.005));
        break;
      }
    }
  }

  private fade(cur: THREE.AnimationAction | undefined, next: THREE.AnimationAction, fade: number, once: boolean) {
    next.reset();
    next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    next.clampWhenFinished = once;
    next.enabled = true;
    next.setEffectiveTimeScale(1);
    next.setEffectiveWeight(1);
    next.play();
    if (cur && cur !== next) cur.crossFadeTo(next, fade, false);
    else if (fade > 0) next.fadeIn(fade);
  }

  private setLegs(name: string, fade = 0.15, once = false) {
    const a = this.legsActs.get(name);
    if (!a || (name === this.legsName && !once)) return;
    this.fade(this.curLegs, a, fade, once);
    this.curLegs = a;
    this.legsName = name;
  }

  private setUpper(name: string, fade = 0.12, once = false, sync = false) {
    const a = this.upperActs.get(name);
    if (!a || (name === this.upperName && !once)) return;
    this.fade(this.curUpper, a, fade, once);
    if (sync && this.curLegs) a.time = this.curLegs.time;
    this.curUpper = a;
    this.upperName = name;
  }

  playOnce(kind: Once) {
    const clip = { shoot: 'Spell_Simple_Shoot', cast: 'Spell_Simple_Shoot', hit: 'Hit_Chest', cheer: 'Dance_Loop' }[kind];
    const a = this.upperActs.get(clip);
    if (!a) return;
    if (kind === 'hit' && this.upperOnceT > 0) return; // non interrompe un'abilità
    this.setUpper(clip, 0.06, true);
    const len = kind === 'cast' ? 0.55 : kind === 'shoot' ? 0.3 : 0.35;
    a.setEffectiveTimeScale(kind === 'cast' ? 1.3 : 1.6);
    this.upperOnceT = len;
  }

  /** animazione dedicata per ogni abilità (stessa chiave dei messaggi di rete) */
  playAbility(kind: string) {
    if (kind === 'base') kind = this.look.kind === 'earth' ? 'slab' : this.look.kind === 'fire' ? 'wisp' : 'base-' + this.look.kind;
    const spec = ABILITY_ANIM[kind];
    if (!spec) return this.playOnce('cast');
    this.nextAnim = spec.next ? { kind: spec.next, t: spec.len } : null;
    if (kind === 'slab') this.rockT = 0;
    if (spec.overlay) this.overlay = { kind: spec.overlay, t: 0, len: spec.olen ?? spec.len };
    // colpi alternati: una volta la destra, una volta la sinistra (specchiando il busto)
    let clip = spec.clip;
    if (spec.mirror) {
      this.leftNext = !this.leftNext;
      if (this.leftNext) clip = spec.mirror;
    }
    if (spec.full && !this.wasDead) {
      this.playFull(clip, spec.len, spec.scale);
      this.upperOnceT = spec.len;
      return;
    }
    const a = this.upperActs.get(clip);
    if (!a) return this.playOnce('cast');
    this.setUpper(clip, 0.06, true);
    a.setEffectiveTimeScale(spec.scale);
    this.upperOnceT = spec.len;
  }

  /** mano da cui parte il prossimo colpo alternato */
  get activeHand() { return this.leftNext ? this.muzzleL : this.muzzle; }

  private playFull(clip: string, len: number, scale = 1) {
    this.setLegs(clip, 0.06, true);
    this.setUpper(clip, 0.06, true);
    this.curLegs?.setEffectiveTimeScale(scale);
    this.curUpper?.setEffectiveTimeScale(scale);
    this.fullOnceT = len;
  }

  setGhost(on: boolean) {
    if (this.root.userData.ghost === on) return;
    this.root.userData.ghost = on;
    for (const m of this.materials) {
      if (m.userData.baseOpacity === undefined) { m.userData.baseOpacity = m.opacity; m.userData.baseTransparent = m.transparent; }
      m.transparent = on || m.userData.baseTransparent;
      m.opacity = on ? 0.18 : m.userData.baseOpacity;
    }
  }

  /** contorno viola (bersaglio del Back Stab) */
  setHighlight(on: boolean) {
    if (this.root.userData.hl === on) return;
    this.root.userData.hl = on;
    for (const m of this.materials) {
      const s = m as THREE.MeshStandardMaterial;
      if (!s.emissive) continue;
      if (s.userData.baseEmissive === undefined) { s.userData.baseEmissive = s.emissive.getHex(); s.userData.baseEI = s.emissiveIntensity; }
      s.emissive.setHex(on ? 0x8a3aff : s.userData.baseEmissive);
      s.emissiveIntensity = on ? 0.7 : s.userData.baseEI;
    }
  }

  /**
   * Stati visibili anche agli altri: a = armatura di metallo, c = elettricità, w = mulinello,
   * d = scava sotto terra, v = dissolto nel fumo, r/b/s = scatti (fuoco, vento, ghiaccio), m = meteora.
   */
  setStatus(flags: string) {
    const prev = this.status;
    if (prev === flags) return;
    this.status = flags;
    const had = (f: string) => prev.includes(f), has = (f: string) => flags.includes(f);
    for (const a of this.armor) a.visible = has('a');
    this.whirl.visible = has('w');
    const hidden = has('d') || has('v');
    this.pivot.visible = !hidden;
    const fx = fxRef;
    if (!fx) return;
    const p = this.root.position.clone();
    // comparse e sparizioni
    for (const [f, el] of [['d', 'earth'], ['v', 'shadow']] as const) {
      if (has(f) !== had(f)) { fx.burst(el, p.clone().setY(p.y + (f === 'd' ? 0.2 : 1)), 1.4); }
    }
    if (has('a') && !had('a')) fx.burst('earth', p.clone().setY(p.y + 1), 1);
    if (has('r') && !had('r')) fx.burst('fire', p.clone().setY(p.y + 0.2), 1);
    if (has('b') && !had('b')) fx.burst('air', p.clone().setY(p.y + 0.8), 1);
    if (has('s') && !had('s')) fx.burst('water', p.clone().setY(p.y + 0.2), 0.8);
    if (has('c') && !had('c')) fx.burst('lightning', p.clone().setY(p.y + 1), 1.2);
  }

  /** effetti continui degli stati */
  private statusFx(dt: number) {
    const fx = fxRef;
    if (!fx || !this.status) return;
    this.emitT += dt;
    if (this.emitT < 1 / 40) return;
    const step = this.emitT;
    this.emitT = 0;
    const p = this.root.position;
    const has = (f: string) => this.status.includes(f);
    const v = new THREE.Vector3(this.vel.x, 0, this.vel.y).normalize();
    if (has('d')) {
      // talpa: terra che si solleva lungo il percorso
      fx.emit({ pool: 'solid', count: 3, pos: p.clone().setY(p.y + 0.1), spread: 0.3, speed: [2, 4], up: 0.9, life: [0.4, 0.7], size: [0.12, 0.24], grow: 0.6, color: 0x7a6650, gravity: 18 });
      fx.emit({ pool: 'smoke', count: 1, pos: p.clone().setY(p.y + 0.2), spread: 0.3, speed: [0.5, 1], life: [0.6, 0.9], size: [0.6, 0.9], grow: 1.8, color: 0xc8b08a, alpha: 0.6, drag: 2 });
    }
    if (has('r') || has('m')) {
      const feet = p.clone().setY(p.y + 0.15);
      fx.emit({ pool: 'glow', count: has('m') ? 6 : 3, pos: has('m') ? p.clone().setY(p.y + 1) : feet, spread: has('m') ? 0.6 : 0.15, vel: v.clone().multiplyScalar(-3), speed: [0.5, 2], life: [0.2, 0.4], size: [0.4, 0.7], grow: 0.2, color: 0xffd26a, color2: 0xff3a10, gravity: -2 });
      fx.emit({ pool: 'smoke', count: 1, pos: feet, spread: 0.2, speed: [0.3, 0.8], up: 1, life: [0.5, 0.8], size: [0.4, 0.6], grow: 2.2, color: 0x4a3a36, color2: 0x9a908a, alpha: 0.4, gravity: -1.5 });
    }
    if (has('b')) {
      fx.emit({ pool: 'glow', count: 3, pos: p.clone().setY(p.y + 0.9), spread: 0.6, vel: v.clone().multiplyScalar(-6), speed: [0.5, 1.5], life: [0.2, 0.35], size: [0.15, 0.3], color: 0xffffff, color2: 0x8ee8ff, drag: 2 });
      fx.emit({ pool: 'smoke', count: 1, pos: p.clone().setY(p.y + 0.5), spread: 0.4, vel: v.clone().multiplyScalar(-3), life: [0.3, 0.5], size: [0.5, 0.7], grow: 2, color: 0xffffff, alpha: 0.35, drag: 3 });
    }
    if (has('s')) {
      fx.decal(p.clone().setY(p.y + 0.03), 0xd8f4ff, 0.45, 1.6);
      fx.emit({ pool: 'glow', count: 2, pos: p.clone().setY(p.y + 0.1), spread: 0.25, speed: [1, 3], up: 0.6, life: [0.2, 0.35], size: [0.1, 0.18], color: 0xffffff, color2: 0x9fe2ff, gravity: 6 });
    }
    if (has('v')) {
      fx.emit({ pool: 'smoke', count: 2, pos: p.clone().setY(p.y + 1), spread: 0.4, speed: [0.3, 1], life: [0.4, 0.6], size: [0.7, 1], grow: 1.6, color: 0x1a1024, color2: 0x3a2050, alpha: 0.7 });
    }
    if (has('c') && Math.random() < step * 30) {
      fx.emit({ pool: 'glow', count: 2, pos: p.clone().setY(p.y + 0.4 + Math.random() * 1.4), spread: 0.4, speed: [2, 5], life: [0.08, 0.2], size: [0.1, 0.16], color: 0xffffff, color2: 0xfff06a, drag: 5 });
    }
    if (has('w')) {
      const a = this.t * 6;
      fx.emit({ pool: 'solid', count: 1, pos: p.clone().add(new THREE.Vector3(Math.cos(a) * 0.6, 0.3 + Math.random() * 1.2, Math.sin(a) * 0.6)), speed: [0.3, 1], up: 1, life: [0.3, 0.5], size: [0.08, 0.14], color: 0x9fe2ff, gravity: -1 });
      fx.emit({ pool: 'glow', count: 1, pos: p.clone().setY(p.y + 0.3), spread: 0.6, speed: [1, 2], up: 1, life: [0.5, 0.8], size: [0.15, 0.25], color: 0x9cff9c, gravity: -2 });
    }
  }

  /**
   * Rimette le ossa ritoccate (torsione del busto, calci, braccia tese) com'erano prima del ritocco.
   * Senza questo, le ossa che un'animazione non muove accumulano la rotazione a ogni fotogramma.
   */
  private restorePose() {
    for (const [b, q] of this.touched) b.quaternion.copy(q);
    this.touched.clear();
  }

  /** gira un osso attorno a un asse espresso nel mondo */
  private rotWorld(b: THREE.Object3D | null, axis: THREE.Vector3, angle: number) {
    if (!b || Math.abs(angle) < 1e-4) return;
    // ricorda la posa dell'animazione: il ritocco vale solo per questo fotogramma
    if (!this.touched.has(b)) this.touched.set(b, b.quaternion.clone());
    const pq = b.parent!.getWorldQuaternion(new THREE.Quaternion());
    const local = axis.clone().applyQuaternion(pq.clone().invert()).normalize();
    b.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(local, angle));
  }

  /** ritocchi fatti a mano dopo l'animazione (calcio, capriola, battito di mani…) */
  private applyOverlay(dt: number) {
    const o = this.overlay;
    this.pivot.rotation.x = 0;
    if (!o) return;
    o.t += dt;
    const k = Math.min(1, o.t / o.len);
    const bell = (a: number, b: number) => (k < a || k > b ? 0 : Math.sin(((k - a) / (b - a)) * Math.PI));
    this.model.updateMatrixWorld(true);
    const q = this.root.getWorldQuaternion(new THREE.Quaternion());
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
        const up = new THREE.Vector3(0, 1, 0);
    switch (o.kind) {
      case 'kick': {
        // alza il piede, lo batte a terra, poi calcia in avanti
        const lift = bell(0, 0.35) * 0.9;
        const kick = bell(0.45, 0.95) * 1.5;
        this.rotWorld(this.bone('thigh_r'), right, -(lift + kick));
        this.rotWorld(this.bone('calf_r'), right, lift * 1.3 - kick * 0.2);
        this.rotWorld(this.bone('spine_01'), right, kick * 0.18);
        break;
      }
      case 'flip':
        this.pivot.rotation.x = -k * Math.PI * 2;
        break;
      case 'clap': {
        // braccia in avanti che si chiudono al centro
        const c = bell(0, 1);
        for (const [side, s] of [['l', 1], ['r', -1]] as const) {
          this.rotWorld(this.bone(`upperarm_${side}`), right, -c * 1.35);
          this.rotWorld(this.bone(`upperarm_${side}`), up, -s * c * 0.45);
        }
        break;
      }
      case 'reach': {
        // braccia tese in avanti (lanciafiamme, corrente d'aria)
        const c = Math.min(1, k * 6) * (k > 0.8 && o.len > 0.4 ? 1 - (k - 0.8) / 0.2 : 1);
        for (const [side, s] of [['l', 1], ['r', -1]] as const) {
          this.rotWorld(this.bone(`upperarm_${side}`), right, -c * 1.45);
          this.rotWorld(this.bone(`upperarm_${side}`), up, -s * c * 0.3);
        }
        break;
      }
      case 'raise': {
        // braccio destro alzato verso il cielo
        const c = Math.min(1, k * 4) * Math.min(1, (1 - k) * 4);
        this.rotWorld(this.bone('upperarm_r'), right, -c * 2.7);
        break;
      }
      case 'charge': {
        // mano destra portata indietro mentre carica
        const c = Math.min(1, k * 3);
        this.rotWorld(this.bone('upperarm_r'), right, c * 0.8);
        this.rotWorld(this.bone('spine_02'), up, -c * 0.3);
        break;
      }
    }
    if (k >= 1) this.overlay = null;
  }

  animate(dt: number, speed: number, grounded: boolean, aiming: number, _pitch: number, fwd = 0, side = 0, dead = false) {
    this.t += dt;
    this.vel.set(side, fwd);
    if (dead) {
      if (!this.wasDead) {
        this.wasDead = true;
        this.setLegs('Death01', 0.1, true);
        this.setUpper('Death01', 0.1, true);
        this.model.rotation.y = 0;
        this.pivot.rotation.set(0, 0, 0);
        this.turn = 0;
        this.overlay = null;
        this.nextAnim = null;
        this.rockT = -1;
        if (this.heldRock) this.heldRock.visible = false;
      }
      this.restorePose();
      this.mixer.update(dt);
      return;
    }
    if (this.wasDead) {
      this.wasDead = false;
      this.legsName = '';
      this.upperName = '';
      this.fullOnceT = 0;
      this.upperOnceT = 0;
    }
    this.fullOnceT -= dt;
    this.upperOnceT -= dt;
    if (this.nextAnim && (this.nextAnim.t -= dt) <= 0) {
      const k = this.nextAnim.kind;
      this.nextAnim = null;
      this.playAbility(k);
    }

    // inclinazione durante gli scatti, nella direzione del movimento
    const leaning = /[rbsm]/.test(this.status);
    const len = Math.hypot(fwd, side) || 1;
    const tx = leaning ? (fwd / len) * (this.status.includes('m') ? 0.9 : 0.45) : 0;
    const tz = leaning ? (-side / len) * 0.45 : 0;
    this.lean.x += (tx - this.lean.x) * Math.min(1, dt * 12);
    this.lean.y += (tz - this.lean.y) * Math.min(1, dt * 12);

    // le gambe ruotano verso la direzione di corsa, il busto resta verso il mirino
    let targetTurn = 0;
    if (this.fullOnceT <= 0) {
      let legs = 'Idle_Loop';
      let scale = 1;
      if (this.status.includes('s')) legs = 'Idle_Loop';
      else if (leaning) legs = 'Jump_Loop';
      else if (!grounded) legs = 'Jump_Loop';
      else if (speed > 0.6) {
        if (fwd < -0.5) {
          legs = 'Walk_Loop';
          scale = -1.5;
          targetTurn = THREE.MathUtils.clamp(Math.atan2(-side, -fwd), -0.7, 0.7);
        } else {
          legs = speed > 7.9 ? 'Sprint_Loop' : 'Jog_Fwd_Loop';
          scale = THREE.MathUtils.clamp(speed / (legs === 'Sprint_Loop' ? 9 : 6.5), 0.7, 1.4);
          targetTurn = THREE.MathUtils.clamp(Math.atan2(-side, Math.max(fwd, 0.01)), -0.85, 0.85);
        }
      }
      this.setLegs(legs, 0.25);
      this.curLegs?.setEffectiveTimeScale(scale);

      if (this.upperOnceT <= 0) {
        if (aiming > 0.5) { this.setUpper('Spell_Simple_Idle_Loop', 0.12); this.curUpper?.setEffectiveTimeScale(1); }
        else { this.setUpper(legs, 0.25, false, true); this.curUpper?.setEffectiveTimeScale(scale); }
      }
    }
    this.turn += (targetTurn - this.turn) * Math.min(1, dt * 7);
    this.model.rotation.y = this.turn;

    this.restorePose();
    this.mixer.update(dt);

    // il busto compensa la rotazione delle gambe, così guarda sempre avanti:
    // la torsione è divisa tra le tre vertebre, come in un corpo vero
    if (this.spineBones.length && Math.abs(this.turn) > 0.01) {
      this.model.updateMatrixWorld(true);
      const share = [0.25, 0.35, 0.4];
      this.spineBones.forEach((b, i) => {
        this.rotWorld(b, new THREE.Vector3(0, 1, 0), -this.turn * share[i]);
        b.updateMatrixWorld(true);
      });
    }
    this.applyOverlay(dt);
    this.pivot.rotation.x += this.lean.x;
    this.pivot.rotation.z = this.lean.y;

    // stoffa leggera mossa dal movimento
    const wind = Math.min(1, speed / 7);
    for (const s of this.sways) {
      s.o.rotation.x = s.base.x - wind * 0.5 + Math.sin(this.t * 2.2 + s.o.id) * s.amt;
    }
    this.whirl.rotation.y += dt * 5;
    this.statusFx(dt);
    this.updateHeldRock(dt);
  }

  /** il masso segue la mano destra dalla presa fino al lancio */
  private updateHeldRock(dt: number) {
    const r = this.heldRock;
    if (!r) return;
    if (this.rockT < 0) { r.visible = false; return; }
    this.rockT += dt;
    if (this.rockT >= SLAB_TIMING.release) { this.rockT = -1; r.visible = false; return; }
    r.visible = this.rockT >= SLAB_TIMING.grab;
    if (!r.visible) return;
    this.root.updateMatrixWorld(true);
    const p = this.muzzle.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.12, 0));
    r.position.copy(this.root.worldToLocal(p));
    r.rotation.set(this.rockT * 2, this.rockT * 3, 0);
  }
}
