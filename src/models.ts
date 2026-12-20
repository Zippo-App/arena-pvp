import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { HeroKind, HeroLook } from './character';
import { toon } from './toon';

/**
 * Personaggi 3D animati del pacchetto gratuito (CC0) "KayKit Adventurers" di Kay Lousberg.
 * Ogni eroe usa uno dei modelli, ricolorato con la palette del proprio elemento.
 */
interface ModelDef { file: string; tex: string; keep: string[]; height: number }

const MODELS: Record<HeroKind, ModelDef> = {
  earth: { file: 'Barbarian', tex: 'earth', keep: ['Barbarian_Round_Shield'], height: 2.0 },
  fire: { file: 'Knight', tex: 'fire', keep: [], height: 1.9 },
  air: { file: 'Mage', tex: 'air', keep: [], height: 1.9 },
  water: { file: 'Rogue', tex: 'water', keep: [], height: 1.85 },
  lightning: { file: 'Mage', tex: 'lightning', keep: ['1H_Wand'], height: 1.9 },
  shadow: { file: 'Rogue_Hooded', tex: 'shadow', keep: ['Knife', 'Knife_Offhand'], height: 1.85 },
};

/** armi e oggetti del pacchetto che non usiamo (gli eroi lanciano magie dalle mani) */
const PROPS = new Set(['1H_Axe_Offhand', 'Barbarian_Round_Shield', '1H_Axe', '2H_Axe', 'Mug', '1H_Sword_Offhand', 'Badge_Shield', 'Rectangle_Shield',
  'Round_Shield', 'Spike_Shield', '1H_Sword', '2H_Sword', 'Spellbook', 'Spellbook_open', '1H_Wand', '2H_Staff', 'Knife_Offhand', '1H_Crossbow',
  '2H_Crossbow', 'Knife', 'Throwable']);

/** ossa della parte alta del corpo: le animazioni di attacco muovono solo queste */
const UPPER = new Set(['spine', 'chest', 'head', 'upperarm.l', 'lowerarm.l', 'wrist.l', 'hand.l', 'handslot.l', 'upperarm.r', 'lowerarm.r',
  'wrist.r', 'hand.r', 'handslot.r', 'elbowIK.l', 'handIK.l', 'elbowIK.r', 'handIK.r']);

interface Loaded { gltf: GLTF; textures: Map<string, THREE.Texture>; legs: Map<string, THREE.AnimationClip>; upper: Map<string, THREE.AnimationClip> }
const cache = new Map<string, Loaded>();
let ready = false;

export const modelsReady = () => ready;

function split(clips: THREE.AnimationClip[]) {
  const legs = new Map<string, THREE.AnimationClip>();
  const upper = new Map<string, THREE.AnimationClip>();
  for (const c of clips) {
    const bone = (t: THREE.KeyframeTrack) => t.name.slice(0, t.name.lastIndexOf('.'));
    legs.set(c.name, new THREE.AnimationClip(c.name + '_legs', c.duration, c.tracks.filter((t) => !UPPER.has(bone(t)))));
    upper.set(c.name, new THREE.AnimationClip(c.name + '_upper', c.duration, c.tracks.filter((t) => UPPER.has(bone(t)))));
  }
  return { legs, upper };
}

/** carica tutti i modelli; onProgress riceve un numero da 0 a 1 */
export async function loadModels(onProgress: (k: number) => void) {
  const base = import.meta.env.BASE_URL + 'models/';
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const texLoader = new THREE.TextureLoader();
  const files = [...new Set(Object.values(MODELS).map((m) => m.file))];
  let done = 0;
  await Promise.all(files.map(async (file) => {
    const gltf = await loader.loadAsync(base + file + '.glb');
    cache.set(file, { gltf, textures: new Map(), ...split(gltf.animations) });
    onProgress(++done / (files.length + 6));
  }));
  await Promise.all((Object.keys(MODELS) as HeroKind[]).map(async (kind) => {
    const def = MODELS[kind];
    const tex = await texLoader.loadAsync(base + 'tex_' + def.tex + '.png');
    tex.flipY = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.NearestFilter;
    cache.get(def.file)!.textures.set(def.tex, tex);
    onProgress(++done / (files.length + 6));
  }));
  ready = true;
}

const outlineMat = (() => {
  const m = new THREE.MeshBasicMaterial({ color: 0x1b1418, side: THREE.BackSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = vec3(position) + normal * 0.022;');
  };
  return m;
})();

type Once = 'shoot' | 'cast' | 'hit' | 'cheer';

/** Eroe animato: le gambe seguono il movimento, il busto può lanciare magie nello stesso momento. */
export class AnimatedHero {
  root = new THREE.Group();
  muzzle = new THREE.Object3D();
  private mixer: THREE.AnimationMixer;
  private legsActs = new Map<string, THREE.AnimationAction>();
  private upperActs = new Map<string, THREE.AnimationAction>();
  private curLegs?: THREE.AnimationAction;
  private curUpper?: THREE.AnimationAction;
  private legsName = '';
  private upperOnceT = 0;
  private fullOnceT = 0;
  private wasDead = false;
  private materials: THREE.MeshToonMaterial[] = [];
  private outlines: THREE.Object3D[] = [];

  constructor(public look: HeroLook) {
    const def = MODELS[look.kind];
    const data = cache.get(def.file)!;
    const model = SkeletonUtils.clone(data.gltf.scene);
    const tex = data.textures.get(def.tex)!;
    const glow = new THREE.Color(look.glow);
    const meshes: THREE.SkinnedMesh[] = [];
    model.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.SkinnedMesh); });
    meshes.forEach((mesh) => {
      const name = mesh.name || mesh.parent?.name || '';
      if (PROPS.has(name) || PROPS.has(mesh.parent?.name ?? '')) {
        const keep = def.keep.includes(name) || def.keep.includes(mesh.parent?.name ?? '');
        mesh.visible = keep;
        if (!keep) return;
      }
      const mat = toon(0xffffff, { map: tex, emissive: glow, emissiveIntensity: 0 });
      this.materials.push(mat);
      mesh.material = mat;
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      if (mesh.isSkinnedMesh) {
        const o2 = new THREE.SkinnedMesh(mesh.geometry, outlineMat);
        o2.bind(mesh.skeleton, mesh.bindMatrix);
        o2.frustumCulled = false;
        o2.name = 'outline';
        o2.raycast = () => {};
        mesh.add(o2);
        this.outlines.push(o2);
      }
    });
    // scala il modello all'altezza giusta e lo appoggia a terra
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    const h = box.max.y - box.min.y;
    const s = def.height / (h > 0.1 ? h : 2.4);
    model.scale.setScalar(s);
    model.position.y = -box.min.y * s;
    this.root.add(model);

    // le magie partono dalla mano destra
    const hand = model.getObjectByName('handslot.r');
    (hand ?? model).add(this.muzzle);
    this.muzzle.position.set(0, 0, 0);

    this.mixer = new THREE.AnimationMixer(model);
    for (const [name, clip] of data.legs) this.legsActs.set(name, this.mixer.clipAction(clip));
    for (const [name, clip] of data.upper) this.upperActs.set(name, this.mixer.clipAction(clip));
    this.setLegs('Idle', 0);
    this.setUpper('Idle', 0);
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
    if (!a) return;
    if (a === this.curUpper && !once) return;
    this.fade(this.curUpper, a, fade, once);
    if (sync && this.curLegs) a.time = this.curLegs.time;
    this.curUpper = a;
  }

  /** animazione breve del busto (sparo, magia, colpo subito, esultanza) */
  playOnce(kind: Once) {
    const clip = { shoot: 'Spellcast_Shoot', cast: 'Spellcast_Long', hit: 'Hit_A', cheer: 'Cheer' }[kind];
    const a = this.upperActs.get(clip);
    if (!a) return;
    this.setUpper(clip, 0.08, true);
    const len = kind === 'cast' ? 0.7 : kind === 'shoot' ? 0.35 : a.getClip().duration * 0.9;
    a.setEffectiveTimeScale(kind === 'cast' ? a.getClip().duration / 0.8 : 1);
    this.upperOnceT = len;
  }

  /** animazione di tutto il corpo (schivata) */
  private playFull(clip: string, len: number, scale = 1) {
    this.setLegs(clip, 0.06, true);
    this.setUpper(clip, 0.06, true);
    this.curLegs?.setEffectiveTimeScale(scale);
    this.curUpper?.setEffectiveTimeScale(scale);
    this.fullOnceT = len;
  }

  setGhost(on: boolean) {
    for (const m of this.materials) {
      m.transparent = on;
      m.opacity = on ? 0.25 : 1;
    }
    for (const o of this.outlines) o.visible = !on;
  }

  /**
   * speed: velocità orizzontale; fwd/side: velocità avanti e di lato rispetto allo sguardo;
   * aiming: sta sparando; dead: è morto
   */
  animate(dt: number, speed: number, grounded: boolean, aiming: number, _pitch: number, fwd = 0, side = 0, dead = false) {
    if (dead) {
      if (!this.wasDead) {
        this.wasDead = true;
        this.setLegs('Death_A', 0.1, true);
        this.setUpper('Death_A', 0.1, true);
      }
      this.mixer.update(dt);
      return;
    }
    if (this.wasDead) {
      this.wasDead = false;
      this.legsName = '';
      this.fullOnceT = 0;
      this.upperOnceT = 0;
    }

    this.fullOnceT -= dt;
    this.upperOnceT -= dt;

    // scatto molto veloce a terra = schivata
    if (speed > 15 && this.fullOnceT <= 0) {
      const clip = Math.abs(side) > Math.abs(fwd) ? (side > 0 ? 'Dodge_Right' : 'Dodge_Left') : fwd >= 0 ? 'Dodge_Forward' : 'Dodge_Backward';
      this.playFull(clip, 0.35, 2.2);
    }

    if (this.fullOnceT <= 0) {
      let legs = 'Idle';
      let scale = 1;
      if (!grounded) legs = 'Jump_Idle';
      else if (speed > 0.6) {
        if (Math.abs(side) > Math.abs(fwd) * 1.2) legs = side > 0 ? 'Running_Strafe_Right' : 'Running_Strafe_Left';
        else if (fwd < -0.3) { legs = 'Walking_Backwards'; scale = 1.6; }
        else legs = 'Running_A';
        if (legs !== 'Walking_Backwards') scale = THREE.MathUtils.clamp(speed / 6.5, 0.7, 1.4);
      }
      if (this.legsName.startsWith('Dodge')) this.legsName = '';
      this.setLegs(legs);
      this.curLegs?.setEffectiveTimeScale(scale);

      if (this.upperOnceT <= 0) {
        if (aiming > 0.5) this.setUpper('Spellcast_Shoot', 0.1);
        else this.setUpper(legs, 0.2, false, true);
        this.curUpper?.setEffectiveTimeScale(aiming > 0.5 ? 1.6 : scale);
      }
    }

    // bagliore leggero dell'elemento quando si lancia una magia
    const glowK = this.upperOnceT > 0 ? 0.35 : 0;
    for (const m of this.materials) m.emissiveIntensity += (glowK - m.emissiveIntensity) * Math.min(1, dt * 10);

    this.mixer.update(dt);
  }
}
