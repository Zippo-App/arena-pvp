import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { HeroKind, HeroLook } from './character';
import type { Effects } from './fx';

/**
 * Eroi in stile dipinto a mano (Oren, Ignis, Bree, Koralia): un modello per eroe,
 * con scheletro aggiunto automaticamente (lo stesso dei Universal Base Characters di Quaternius)
 * e animazioni della Universal Animation Library 1 e 2 (CC0).
 */

interface ElementStyle {
  /** file del modello in public/models/heroes */
  file: string;
  /** altezza in metri */
  height: number;
}

const STYLES: Record<HeroKind, ElementStyle> = {
  earth: { file: 'oren', height: 1.95 },
  fire: { file: 'ignis', height: 1.86 },
  air: { file: 'bree', height: 1.74 },
  water: { file: 'koralia', height: 1.78 },
};

/** ossa del busto: queste seguono le animazioni "da sopra la vita" */
const UPPER = /^(spine_0[23]|neck_01|Head|clavicle_|upperarm_|lowerarm_|hand_|index_|middle_|pinky_|ring_|thumb_)/;

let heroes: Record<HeroKind, GLTF> | null = null;
const legsClips = new Map<string, THREE.AnimationClip>();
const upperClips = new Map<string, THREE.AnimationClip>();
let fxRef: Effects | null = null;

export const modelsReady = () => heroes !== null;
/** effetti particellari usati durante le abilità (scatti, aure) */
export const setAvatarFx = (fx: Effects) => (fxRef = fx);

/** carica eroi e animazioni; onProgress riceve un numero da 0 a 1 */
export async function loadModels(onProgress: (k: number) => void) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const kinds: HeroKind[] = ['earth', 'fire', 'air', 'water'];
  const files = ['Anims.glb', 'Anims2.glb', ...kinds.map((k) => 'heroes/' + STYLES[k].file + '.glb')];
  const loaded = files.map(() => 0);
  const weights = [0.15, 0.25, 0.15, 0.15, 0.15, 0.15];
  const report = () => onProgress(loaded.reduce((a, k, i) => a + k * weights[i], 0));
  const [anims, anims2, ...models] = await Promise.all(files.map((f, i) => loader.loadAsync(import.meta.env.BASE_URL + 'models/' + f, (e) => {
    if (e.total) { loaded[i] = e.loaded / e.total; report(); }
  })));
  const bone = (t: THREE.KeyframeTrack) => t.name.slice(0, t.name.lastIndexOf('.'));
  for (const c of [...anims.animations, ...anims2.animations]) {
    // solo rotazioni (le proporzioni restano quelle dell'eroe); il bacino tiene l'altezza.
    // Nessuno spostamento della radice: il movimento lo decide il gioco
    const tracks = c.tracks.filter((t) => !t.name.endsWith('.position') || bone(t) === 'pelvis');
    legsClips.set(c.name, new THREE.AnimationClip(c.name + '_legs', c.duration, tracks.filter((t) => !UPPER.test(bone(t)))));
    upperClips.set(c.name, new THREE.AnimationClip(c.name + '_upper', c.duration, tracks.filter((t) => UPPER.test(bone(t)))));
  }
  heroes = Object.fromEntries(kinds.map((k, i) => [k, models[i]])) as Record<HeroKind, GLTF>;
  onProgress(1);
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

type AnimSpec = { clip: string; len: number; scale: number; full?: boolean; overlay?: Overlay; olen?: number; mirror?: string; next?: string; from?: number };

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
  stomp: { clip: 'Jump_Land', len: 0.7, scale: 1.4, full: true, overlay: 'kick', olen: 0.5 },
  wall: { clip: 'Farm_PlantSeed', len: 0.6, scale: 1.8, full: true, from: 0.7 },
  wallkick: { clip: 'Idle_Loop', len: 0.5, scale: 1, overlay: 'kick', olen: 0.5 },
  metal: { clip: 'Sword_Block', len: 0.8, scale: 1.2 },
  rocktomp: { clip: 'Spell_Simple_Enter', len: 0.9, scale: 1.1, overlay: 'raise', olen: 0.9 },
  // Ignis (fuoco)
  wisp: { clip: 'Spell_Simple_Shoot', len: 0.35, scale: 1.6 },
  flame: { clip: 'Push_Loop', len: 0.25, scale: 1, from: 0.9 },
  fbcharge: { clip: 'Spell_Simple_Idle_Loop', len: 0.4, scale: 1, overlay: 'charge', olen: 0.4 },
  fireball: { clip: 'OverhandThrow', len: 0.6, scale: 2.1 },
  pillar: { clip: 'Shield_OneShot', len: 0.5, scale: 1.3, overlay: 'raise', olen: 0.5 },
  meteorup: { clip: 'NinjaJump_Start', len: 0.6, scale: 1.2, full: true, overlay: 'raise', olen: 0.6 },
  // Bree (aria)
  'base-air': { clip: 'Punch_Cross', len: 0.3, scale: 1.8, mirror: 'Punch_Jab' },
  flystep: { clip: 'NinjaJump_Start', len: 0.55, scale: 1.6, full: true, overlay: 'flip', olen: 0.55 },
  airslash: { clip: 'Melee_Hook', len: 0.45, scale: 1.1 },
  stream: { clip: 'Push_Loop', len: 0.7, scale: 1, from: 0.9 },
  hurricane: { clip: 'Sword_Regular_C', len: 0.9, scale: 1.4, full: true },
  // Koralia (acqua)
  'base-water': { clip: 'Sword_Regular_A', len: 0.4, scale: 1.3, mirror: 'Sword_Regular_B' },
  icespikes: { clip: 'Farm_PlantSeed', len: 0.6, scale: 2, full: true, from: 0.6 },
  bubble: { clip: 'Spell_Simple_Shoot', len: 0.2, scale: 2.2 },
  healwater: { clip: 'Consume', len: 0.8, scale: 1.3 },
  tsunami: { clip: 'Push_Loop', len: 0.9, scale: 1.2, from: 0.5 },
};

const FLASH_COLOR = new THREE.Color(0xfff2e0);

/** da dove partono le clip usate durante gli scatti (secondi) */
const DASH_FROM: Record<string, number> = { Shield_Dash: 0.35, Sword_Dash: 0.4 };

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
  private flashT = 0;
  private flashing = false;
  private armorMat: THREE.Material | null = null;

  constructor(public look: HeroLook) {
    const kind = look.kind;
    const st = STYLES[kind];
    // modello dell'eroe con il suo scheletro
    this.model = SkeletonUtils.clone(heroes![kind].scene);
    const model = this.model;
    model.traverse((o) => this.boneMap.set(o.name, o));
    const meshes: THREE.SkinnedMesh[] = [];
    model.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o as THREE.SkinnedMesh); });
    for (const mesh of meshes) {
      const mat = (mesh.material as THREE.MeshStandardMaterial).clone();
      mat.metalness = Math.min(mat.metalness, 0.6);
      mesh.material = mat;
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      this.materials.push(mat);
    }

    // armatura di metallo (Metal Skin): un guscio metallico appena più grande del corpo
    const armorMat = new THREE.MeshStandardMaterial({ color: 0xa8b0bc, metalness: 1, roughness: 0.25, transparent: true, opacity: 0.9 });
    armorMat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = vec3(position) + normal * 0.022;');
    };
    armorMat.customProgramCacheKey = () => 'armor';
    this.armorMat = armorMat;
    this.materials.push(armorMat);
    for (const mesh of meshes) {
      const a = new THREE.SkinnedMesh(mesh.geometry, armorMat);
      a.bind(mesh.skeleton, mesh.bindMatrix);
      a.frustumCulled = false;
      a.visible = false;
      a.raycast = () => {};
      mesh.parent!.add(a);
      this.armor.push(a);
    }

    // dimensioni reali: ogni eroe ha la sua altezza
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model, true);
    const h = Math.max(1, box.max.y - box.min.y);
    const s = st.height / h;
    if (kind === 'earth') {
      this.heldRock = new THREE.Mesh(rockGeometry(0.3, 5), this.std({ color: 0x9a7a52, roughness: 0.9, flatShading: true }));
      this.heldRock.castShadow = true;
      this.heldRock.visible = false;
      this.root.add(this.heldRock);
    }
    model.scale.setScalar(s);
    model.position.y = -1 - box.min.y * s;
    // pivot ai fianchi
    this.pivot.position.y = 1;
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

  /** centro della testa nel mondo (per i colpi alla testa) */
  headPos(out: THREE.Vector3) {
    const h = this.bone('Head');
    if (!h) return this.root.getWorldPosition(out).add(new THREE.Vector3(0, 1.65, 0));
    h.getWorldPosition(out);
    return out.add(new THREE.Vector3(0, 0.1, 0));
  }

  private bone(name: string) {
    return this.boneMap.get(name) ?? null;
  }

  /** posizione (nella posa di partenza) di un osso */
  private at(name: string) {
    return this.bone(name)?.getWorldPosition(new THREE.Vector3()) ?? new THREE.Vector3(0, 1, 0);
  }

  private std(params: THREE.MeshStandardMaterialParameters) {
    const m = new THREE.MeshStandardMaterial(params);
    this.materials.push(m);
    return m;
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
    // scatti: si parte già dalla posa in slancio
    if (name in DASH_FROM) a.time = DASH_FROM[name];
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
    const clip = { shoot: 'Spell_Simple_Shoot', cast: 'Spell_Simple_Shoot', hit: Math.random() < 0.5 ? 'Hit_Chest' : 'Hit_Knockback', cheer: 'Yes' }[kind];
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
      if (spec.from) { if (this.curLegs) this.curLegs.time = spec.from; if (this.curUpper) this.curUpper.time = spec.from; }
      this.upperOnceT = spec.len;
      return;
    }
    const a = this.upperActs.get(clip);
    if (!a) return this.playOnce('cast');
    this.setUpper(clip, 0.06, true);
    if (spec.from) a.time = spec.from;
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

  /** lampo bianco quando l'eroe viene colpito */
  flash(power = 1) {
    this.flashT = Math.max(this.flashT, 0.14 * power);
  }

  private updateFlash(dt: number) {
    if (this.flashT <= 0 && !this.flashing) return;
    this.flashT = Math.max(0, this.flashT - dt);
    const k = Math.min(1, this.flashT / 0.14);
    this.flashing = k > 0;
    for (const m of this.materials) {
      const sm = m as THREE.MeshStandardMaterial;
      if (!sm.emissive || sm === this.armorMat) continue;
      if (sm.userData.baseEmissive === undefined) sm.userData.baseEmissive = sm.emissive.getHex();
      sm.emissive.setHex(sm.userData.baseEmissive).lerp(FLASH_COLOR, k);
          }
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

  /**
   * Stati visibili anche agli altri: a = armatura di metallo, w = mulinello,
   * d = scava sotto terra, r/b/s = scatti (fuoco, vento, ghiaccio), m = meteora.
   */
  setStatus(flags: string) {
    const prev = this.status;
    if (prev === flags) return;
    this.status = flags;
    const had = (f: string) => prev.includes(f), has = (f: string) => flags.includes(f);
    for (const a of this.armor) a.visible = has('a');
    this.whirl.visible = has('w');
    const hidden = has('d');
    this.pivot.visible = !hidden;
    const fx = fxRef;
    if (!fx) return;
    const p = this.root.position.clone();
    // comparse e sparizioni
    if (has('d') !== had('d')) fx.burst('earth', p.clone().setY(p.y + 0.2), 1.4);
    if (has('a') && !had('a')) fx.burst('earth', p.clone().setY(p.y + 1), 1);
    if (has('r') && !had('r')) fx.burst('fire', p.clone().setY(p.y + 0.2), 1);
    if (has('b') && !had('b')) fx.burst('air', p.clone().setY(p.y + 0.8), 1);
    if (has('s') && !had('s')) fx.burst('water', p.clone().setY(p.y + 0.2), 0.8);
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
    const tx = leaning ? (fwd / len) * (this.status.includes('m') ? 0.9 : /[rs]/.test(this.status) ? 0.12 : 0.45) : 0;
    const tz = leaning ? (-side / len) * 0.45 : 0;
    this.lean.x += (tx - this.lean.x) * Math.min(1, dt * 12);
    this.lean.y += (tz - this.lean.y) * Math.min(1, dt * 12);

    // le gambe ruotano verso la direzione di corsa, il busto resta verso il mirino
    let targetTurn = 0;
    if (this.fullOnceT <= 0) {
      let legs = 'Idle_Loop';
      let scale = 1;
      if (this.status.includes('s')) legs = 'Shield_Dash';
      else if (this.status.includes('r')) legs = 'Sword_Dash';
      else if (this.status.includes('b')) legs = 'NinjaJump_Idle_Loop';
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

    this.whirl.rotation.y += dt * 5;
    this.statusFx(dt);
    this.updateHeldRock(dt);
    this.updateFlash(dt);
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
