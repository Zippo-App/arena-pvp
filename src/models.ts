import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { HeroKind, HeroLook } from './character';
import type { Effects } from './fx';
import { fxGeo } from './fxmodels';
import { fireMaterial, windMaterial, waterMaterial } from './firefx';

/**
 * Eroi in stile dipinto a mano (Oren, Ignis, Bree, Koralia): ogni file contiene il modello,
 * il suo scheletro (ossa con i nomi di Mixamo) e le sue animazioni: corsa, camminata e una per abilità.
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
const UPPER = /^(mixamorigSpine[12]|mixamorigNeck|mixamorigHead|headfront|mixamorig(Left|Right)(Shoulder|Arm|ForeArm|Hand))/;
/** nomi delle osse usate dal codice (Mixamo) */
const B = {
  hips: 'mixamorigHips', spine: ['mixamorigSpine', 'mixamorigSpine1', 'mixamorigSpine2'], head: 'mixamorigHead',
  handR: 'mixamorigRightHand', handL: 'mixamorigLeftHand', armR: 'mixamorigRightArm', armL: 'mixamorigLeftArm',
  footL: 'mixamorigLeftFoot', footR: 'mixamorigRightFoot',
};

let heroes: Record<HeroKind, GLTF> | null = null;
/** clip di ogni eroe, divise in gambe e busto */
const legsClips: Record<string, Map<string, THREE.AnimationClip>> = {};
const upperClips: Record<string, Map<string, THREE.AnimationClip>> = {};
let fxRef: Effects | null = null;

export const modelsReady = () => heroes !== null;
/** effetti particellari usati durante le abilità (scatti, aure) */
export const setAvatarFx = (fx: Effects) => (fxRef = fx);

/** carica eroi e animazioni; onProgress riceve un numero da 0 a 1 */
export async function loadModels(onProgress: (k: number) => void) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const kinds: HeroKind[] = ['earth', 'fire', 'air', 'water'];
  const loaded = kinds.map(() => 0);
  const report = () => onProgress(loaded.reduce((a, k) => a + k / kinds.length, 0));
  const models = await Promise.all(kinds.map((k, i) => loader.loadAsync(import.meta.env.BASE_URL + 'models/heroes/' + STYLES[k].file + '.glb', (e) => {
    if (e.total) { loaded[i] = e.loaded / e.total; report(); }
  })));
  const bone = (t: THREE.KeyframeTrack) => t.name.slice(0, t.name.lastIndexOf('.'));
  kinds.forEach((k, i) => {
    const g = models[i];
    const hips = g.scene.getObjectByName(B.hips)!;
    const legs = (legsClips[k] = new Map()), upper = (upperClips[k] = new Map());
    const clips = [...g.animations, restClip(g.scene, 'Idle', true), restClip(g.scene, 'Rest', false)];
    // in aria: la posa a metà falcata della corsa, ferma
    const run = g.animations.find((c) => c.name === 'Running');
    if (run) clips.push(THREE.AnimationUtils.subclip(run, 'Air', 9, 10, 30));
    for (const c of clips) {
      // solo rotazioni; il bacino tiene l'altezza ma non si sposta in avanti o di lato (il movimento lo decide il gioco)
      const tracks = c.tracks.filter((t) => !t.name.endsWith('.position') || bone(t) === B.hips).map((t) => {
        if (!t.name.endsWith('.position')) return t;
        const v = t.values.slice();
        for (let j = 0; j < v.length; j += 3) { v[j] = hips.position.x; v[j + 2] = hips.position.z; }
        return new THREE.VectorKeyframeTrack(t.name, t.times, v);
      });
      legs.set(c.name, new THREE.AnimationClip(c.name + '_legs', c.duration, tracks.filter((t) => !UPPER.test(bone(t)))));
      upper.set(c.name, new THREE.AnimationClip(c.name + '_upper', c.duration, tracks.filter((t) => UPPER.test(bone(t)))));
    }
  });
  heroes = Object.fromEntries(kinds.map((k, i) => [k, models[i]])) as Record<HeroKind, GLTF>;
  onProgress(1);
}

/**
 * Posa di riposo come animazione (i file non hanno una clip "fermo").
 * breathe = respiro lento del busto e braccia leggermente staccate dai fianchi.
 */
function restClip(scene: THREE.Object3D, name: string, breathe: boolean) {
  const tracks: THREE.KeyframeTrack[] = [];
  const x = new THREE.Vector3(1, 0, 0), z = new THREE.Vector3(0, 0, 1);
  scene.traverse((o) => {
    if (!(o as THREE.Bone).isBone) return;
    const q0 = o.quaternion.clone();
    let q1 = q0.clone();
    if (breathe && /Spine[12]$/.test(o.name)) q1 = q0.clone().multiply(new THREE.Quaternion().setFromAxisAngle(x, -0.025));
    if (breathe && /(Left|Right)Arm$/.test(o.name)) q1 = q0.clone().multiply(new THREE.Quaternion().setFromAxisAngle(z, 0.04 * (o.name.includes('Left') ? 1 : -1)));
    tracks.push(new THREE.QuaternionKeyframeTrack(o.name + '.quaternion', [0, 1.6, 3.2], [...q0.toArray(), ...q1.toArray(), ...q0.toArray()]));
  });
  return new THREE.AnimationClip(name, breathe ? 3.2 : 0.1, tracks);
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
type Overlay = 'flinch';

/**
 * clip = animazione del file dell'eroe; from = da che secondo parte; len = quanto dura nel gioco;
 * scale = velocità; full = tutto il corpo (altrimenti solo busto e braccia);
 * mirrorFrom = per i colpi alternati, la seconda volta parte da qui (l'altra mano).
 */
type AnimSpec = { clip: string; len: number; scale: number; full?: boolean; from?: number; mirrorFrom?: number; hold?: boolean; altClip?: string };

/** Rock Slab: quando il piede pesta il suolo (la roccia salta su) e quando il pugno la colpisce (secondi dall'inizio) */
export const SLAB_TIMING = { kick: 0.2, release: 0.43 };
/** punto (nel riferimento dell'eroe) in cui il pugno colpisce la roccia, misurato sull'animazione Oren_Slab */
const SLAB_HIT = new THREE.Vector3(-0.3, 1.48, 0.98);
/** punto in cui il piede pesta il suolo */
const SLAB_STOMP = new THREE.Vector3(-0.3, 0.05, 0.45);
/** Dig Dash: durata del tuffo e della risalita */
const DIG_IN = 0.2, DIG_OUT = 0.4;

interface HeroAnims {
  /** clip usata durante gli scatti (schivata) */
  dash?: string;
  dashFrom?: number;
  /** posa in volo durante la meteora (al posto di 'Air') */
  meteorFly?: string;
  abilities: Record<string, AnimSpec>;
}

/** Animazione di ogni abilità (la chiave è quella dei messaggi di rete), per eroe */
const HERO_ANIM: Record<HeroKind, HeroAnims> = {
  earth: {
    abilities: {
      // animazioni fatte in Blender apposta per Oren (sorgente: art/heroes/oren.blend)
      slab: { clip: 'Oren_Slab', len: 0.75, scale: 1, full: true },
      stomp: { clip: 'Oren_Stomp', len: 0.75, scale: 1, full: true },
      wall: { clip: 'Oren_Wall', len: 0.85, scale: 1, full: true },
      wallkick: { clip: 'Oren_WallKick', len: 0.6, scale: 1, full: true },
      metal: { clip: 'Oren_Metal', len: 0.8, scale: 1 },
      rocktomp: { clip: 'Oren_RockTomp', len: 1.1, scale: 1, full: true },
    },
  },
  fire: {
    // animazioni fatte in Blender apposta per Ignis (sorgente: art/heroes/ignis.blend)
    dash: 'Ignis_Dash',
    meteorFly: 'Ignis_MeteorFly',
    abilities: {
      wisp: { clip: 'Ignis_Wisp', len: 0.4, scale: 1 },
      // il lanciafiamme richiama l'animazione a ogni soffio: la posa resta, non riparte
      flame: { clip: 'Ignis_Flame', len: 0.25, scale: 1, full: true, hold: true },
      fbcharge: { clip: 'Ignis_FbCharge', len: 0.45, scale: 1 },
      fireball: { clip: 'Ignis_Fireball', len: 0.6, scale: 1 },
      pillar: { clip: 'Ignis_Pillar', len: 0.55, scale: 1 },
      meteorup: { clip: 'Ignis_MeteorUp', len: 0.6, scale: 1, full: true },
    },
  },
  air: {
    // animazioni fatte in Blender apposta per Bree (sorgente: art/heroes/bree.blend)
    dash: 'Bree_Dash',
    abilities: {
      // pugno destro e pugno sinistro, alternati (il getto parte dalla mano giusta: activeHand)
      'base-air': { clip: 'Bree_PunchR', altClip: 'Bree_PunchL', len: 0.3, scale: 1 },
      flystep: { clip: 'Bree_FlyStep', len: 0.55, scale: 1, full: true },
      airslash: { clip: 'Bree_Slash', len: 0.55, scale: 1, full: true },
      stream: { clip: 'Bree_Stream', len: 0.75, scale: 1 },
      hurricane: { clip: 'Bree_Hurricane', len: 0.9, scale: 1, full: true },
    },
  },
  water: {
    // animazioni fatte in Blender apposta per Koralia (sorgente: art/heroes/koralia.blend)
    dash: 'Koralia_Skate',
    abilities: {
      // frustata con la destra e con la sinistra, alternate (la frusta parte dalla mano giusta: activeHand)
      'base-water': { clip: 'Koralia_WhipR', altClip: 'Koralia_WhipL', len: 0.45, scale: 1 },
      icespikes: { clip: 'Koralia_IceSpikes', len: 0.65, scale: 1, full: true },
      bubble: { clip: 'Koralia_BubbleR', altClip: 'Koralia_BubbleL', len: 0.16, scale: 1 },
      healwater: { clip: 'Koralia_Heal', len: 0.95, scale: 1 },
      tsunami: { clip: 'Koralia_Tsunami', len: 1.05, scale: 1, full: true },
    },
  },
};

const FLASH_COLOR = new THREE.Color(0xfff2e0);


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
  private anims!: HeroAnims;
  /** caduta a terra quando l'eroe viene eliminato (0 = in piedi, 1 = a terra) */
  private fall = 0;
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
  /** Metal Skin: quanto è comparsa l'armatura (0 = niente, 1 = tutta), dai piedi alla testa */
  private armorReveal = 0;
  private armorU = { uReveal: { value: 0 }, uBaseY: { value: 0 }, uH: { value: 2 } };
  /** Dig Dash: tempo dall'inizio del tuffo e dall'inizio della risalita (-1 = fermo) */
  private digInT = -1;
  private digOutT = -1;
  private digYaw = 0;
  private mound: THREE.Mesh | null = null;
  /** Ignis: palla di fuoco in carica nella mano destra, getti sotto i piedi, guscio della meteora */
  private fireOrb: THREE.Group | null = null;
  private orbT = -1;
  private jets: THREE.Mesh[] = [];
  private comet: THREE.Group | null = null;
  /** Bree: guscio di vento durante il Breath Dash */
  private windShell: THREE.Mesh | null = null;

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
      Object.assign(sh.uniforms, this.armorU);
      sh.vertexShader = 'varying float vArmorY;\n' + sh.vertexShader
        .replace('#include <begin_vertex>', 'vec3 transformed = vec3(position) + normal * 0.022;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvArmorY = (modelMatrix * vec4(transformed, 1.0)).y;');
      // sopra la linea di comparsa l'armatura non c'è ancora; sulla linea brilla
      sh.fragmentShader = 'uniform float uReveal;\nuniform float uBaseY;\nuniform float uH;\nvarying float vArmorY;\n' + sh.fragmentShader
        .replace('void main() {', 'void main() {\n  float armorEdge = uReveal * (uH + 0.3) - (vArmorY - uBaseY);\n  if (armorEdge < 0.0) discard;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += vec3(0.75, 1.0, 0.65) * 2.5 * (1.0 - smoothstep(0.0, 0.12, armorEdge)) * step(uReveal, 0.999);');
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
      this.heldRock = new THREE.Mesh(fxGeo('Rock'), this.std({ color: 0x9a7a52, roughness: 0.9, flatShading: true }));
      this.heldRock.castShadow = true;
      this.heldRock.visible = false;
      this.root.add(this.heldRock);
      // cumulo di terra che avanza sopra Oren mentre scava
      this.mound = new THREE.Mesh(fxGeo('Mound'), this.std({ color: 0x7a6248, roughness: 1, flatShading: true }));
      this.mound.castShadow = true;
      this.mound.receiveShadow = true;
      this.mound.visible = false;
      this.root.add(this.mound);
    }
    if (kind === 'air') {
      // vento che avvolge Bree mentre fluttua nello scatto (segue l'inclinazione del corpo)
      this.windShell = new THREE.Mesh(new THREE.SphereGeometry(0.7, 24, 14), windMaterial({ speed: -3, scale: [9, 3], fadeEnd: 0.2, fadeStart: 0.3, opacity: 0.55, twist: 0.6 }));
      this.windShell.scale.set(1, 1.6, 1);
      this.windShell.position.y = 0.05;
      this.windShell.visible = false;
      this.pivot.add(this.windShell);
    }
    if (kind === 'fire') {
      // palla di fuoco che cresce nella mano durante la carica
      this.fireOrb = new THREE.Group();
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.42, 20, 14), fireMaterial({ speed: 2.5, scale: [5, 3], fadeEnd: 0.05, fadeStart: 0.05 }));
      const glow = new THREE.Mesh(new THREE.SphereGeometry(0.6, 16, 10), new THREE.MeshBasicMaterial({ color: 0xff7a2a, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false }));
      this.fireOrb.add(core, glow);
      this.fireOrb.visible = false;
      this.root.add(this.fireOrb);
      // getti di fuoco sotto i piedi (Rocket Dash): coni con la punta in giù
      for (let i = 0; i < 2; i++) {
        const jet = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.9, 14, 1, true).translate(0, -0.45, 0).rotateX(Math.PI), fireMaterial({ speed: -3, scale: [4, 2.5], fadeEnd: 0.6 }));
        jet.visible = false;
        this.root.add(jet);
        this.jets.push(jet);
      }
      // guscio di fuoco attorno al corpo durante la meteora (segue l'inclinazione del corpo)
      this.comet = new THREE.Group();
      const shell = new THREE.Mesh(new THREE.SphereGeometry(0.75, 24, 16), fireMaterial({ speed: -2.2, scale: [7, 3], fadeEnd: 0.15, fadeStart: 0.35, opacity: 0.9 }));
      shell.scale.set(1, 1.7, 1);
      const halo = new THREE.Mesh(new THREE.SphereGeometry(0.95, 16, 10), new THREE.MeshBasicMaterial({ color: 0xff6a20, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false }));
      halo.scale.set(1, 1.6, 1);
      this.comet.add(shell, halo);
      this.comet.position.y = 0.15;
      this.comet.visible = false;
      this.pivot.add(this.comet);
    }
    model.scale.setScalar(s);
    model.position.y = -1 - box.min.y * s;
    // pivot ai fianchi
    this.pivot.position.y = 1;
    this.pivot.add(model);
    this.root.add(this.pivot);

    this.root.updateMatrixWorld(true);
    for (const [m, name, fallback] of [[this.muzzle, B.handR, -0.3], [this.muzzleL, B.handL, 0.3]] as const) {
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
    this.spineBones = B.spine.map((n) => this.bone(n)).filter((b): b is THREE.Object3D => !!b);

    // mulinello d'acqua (Healing Water): compare solo durante l'abilità
    this.whirl = new THREE.Group();
    const wm = new THREE.MeshStandardMaterial({ color: 0x7fd4ff, transparent: true, opacity: 0.5, roughness: 0.1, side: THREE.DoubleSide, depthWrite: false });
    for (let i = 0; i < 2; i++) {
      // una fascia d'acqua che sale a spirale attorno al corpo (più stretta in alto)
      const pts: THREE.Vector2[] = [];
      for (let j = 0; j <= 10; j++) { const t = j / 10; pts.push(new THREE.Vector2(0.62 + i * 0.12 - t * 0.12, t * (1.9 - i * 0.3))); }
      const band = new THREE.Mesh(new THREE.LatheGeometry(pts, 36), waterMaterial({ speed: 1.2 + i * 0.5, scale: [9, 2.5], fadeEnd: 0.4, fadeStart: 0.2, opacity: 0.6 - i * 0.15, twist: 1.2 }));
      this.whirl.add(band);
    }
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
    for (const [name, clip] of legsClips[kind]) this.legsActs.set(name, this.mixer.clipAction(clip));
    for (const [name, clip] of upperClips[kind]) this.upperActs.set(name, this.mixer.clipAction(clip));
    this.anims = HERO_ANIM[kind];
    this.setLegs('Idle', 0);
    this.setUpper('Idle', 0);
  }

  /** centro della testa nel mondo (per i colpi alla testa) */
  headPos(out: THREE.Vector3) {
    const h = this.bone(B.head);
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
    if (name === this.anims.dash && this.anims.dashFrom) a.time = this.anims.dashFrom;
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
    // colpo subito: il busto sobbalza (ritocco a mano, senza interrompere un'abilità)
    if (kind === 'hit') { if (this.upperOnceT <= 0) this.overlay = { kind: 'flinch', t: 0, len: 0.3 }; return; }
    this.playAbility('base');
  }

  /** animazione dedicata per ogni abilità (stessa chiave dei messaggi di rete) */
  playAbility(kind: string) {
    if (kind === 'base') kind = this.look.kind === 'earth' ? 'slab' : this.look.kind === 'fire' ? 'wisp' : 'base-' + this.look.kind;
    let spec = this.anims.abilities[kind];
    if (!spec) return;
    if (spec.hold && (spec.full ? this.legsName === spec.clip && this.fullOnceT > 0 : this.upperName === spec.clip && this.upperOnceT > 0)) {
      if (spec.full) this.fullOnceT = spec.len;
      this.upperOnceT = spec.len;
      return;
    }
    if (kind === 'fbcharge') this.orbT = 0;
    if (kind === 'fireball') this.orbT = -1;
    if (kind === 'slab') this.rockT = 0;
    if (kind === 'metal') this.armorReveal = 0;
    // colpi alternati: la seconda volta parte dal punto della clip in cui colpisce l'altra mano
    let from = spec.from ?? 0;
    if (spec.mirrorFrom !== undefined) {
      this.leftNext = !this.leftNext;
      if (this.leftNext) from = spec.mirrorFrom;
    }
    // colpi alternati con due animazioni separate (una per mano)
    if (spec.altClip) {
      this.leftNext = !this.leftNext;
      if (this.leftNext) spec = { ...spec, clip: spec.altClip };
    }
    if (spec.full && !this.wasDead) {
      this.playFull(spec.clip, spec.len, spec.scale);
      if (this.curLegs) this.curLegs.time = from;
      if (this.curUpper) this.curUpper.time = from;
      this.upperOnceT = spec.len;
      return;
    }
    const a = this.upperActs.get(spec.clip);
    if (!a) return;
    this.setUpper(spec.clip, 0.06, true);
    a.time = from;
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
    if (has('a') && !had('a')) { this.armorReveal = Math.min(this.armorReveal, 0.02); for (const a of this.armor) a.visible = true; }
    this.whirl.visible = has('w');
    // Dig Dash: tuffo nel terreno, poi solo il cumulo che avanza, poi la risalita
    if (has('d') && !had('d') && this.look.kind === 'earth' && !this.wasDead) {
      this.digInT = 0;
      this.digOutT = -1;
      this.playFull('Oren_DigIn', DIG_IN + 0.05);
    } else if (has('d') && !had('d')) this.pivot.visible = false;
    if (!has('d') && had('d')) {
      this.pivot.visible = true;
      if (this.mound) this.mound.visible = false;
      this.digInT = -1;
      if (this.look.kind === 'earth' && !this.wasDead) {
        this.digOutT = 0;
        this.playFull('Oren_DigOut', DIG_OUT);
      }
    }
    const fx = fxRef;
    if (!fx) return;
    const p = this.root.position.clone();
    // comparse e sparizioni
    if (has('d') !== had('d')) {
      fx.burst('earth', p.clone().setY(p.y + 0.2), 1.6);
      fx.decal(p, 0x3a2a1c, 0.9, 3);
    }
    if (has('a') && !had('a')) fx.flash(p.clone().setY(p.y + 1), 0xdfe8ff, 14, 0.3);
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
      if (!this.pivot.visible) {
      fx.emit({ pool: 'solid', count: 3, pos: p.clone().setY(p.y + 0.3), spread: 0.4, speed: [2, 5], up: 0.9, life: [0.4, 0.7], size: [0.12, 0.24], grow: 0.6, color: 0x7a6650, gravity: 18 });
      fx.emit({ pool: 'solid', count: 1, pos: p.clone().setY(p.y + 0.3), spread: 0.4, speed: [1.5, 3], up: 0.9, life: [0.4, 0.6], size: [0.1, 0.16], grow: 0.6, color: 0x6c7f5a, gravity: 18 });
      fx.decal(p, 0x5a4430, 0.55, 1.6);
      fx.emit({ pool: 'smoke', count: 1, pos: p.clone().setY(p.y + 0.2), spread: 0.3, speed: [0.5, 1], life: [0.6, 0.9], size: [0.6, 0.9], grow: 1.8, color: 0xc8b08a, alpha: 0.6, drag: 2 });
      }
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
      if (Math.random() < 0.35) fx.decal(p.clone().setY(p.y + 0.03), 0x9fd8f8, 0.5 + Math.random() * 0.25, 2.2, fx.frostTex);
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
    if (o.kind === 'flinch') {
      // sobbalzo all'indietro del busto e della testa
      const c = bell(0, 1);
      this.rotWorld(this.bone(B.spine[1]), right, -c * 0.18);
      this.rotWorld(this.bone(B.spine[2]), right, -c * 0.12);
      this.rotWorld(this.bone(B.head), right, -c * 0.15);
    }
    if (k >= 1) this.overlay = null;
  }

  animate(dt: number, speed: number, grounded: boolean, aiming: number, _pitch: number, fwd = 0, side = 0, dead = false) {
    this.t += dt;
    this.vel.set(side, fwd);
    if (dead) {
      if (!this.wasDead) {
        this.wasDead = true;
        this.setLegs('Rest', 0.2);
        this.setUpper('Rest', 0.2);
        this.model.rotation.y = 0;
        this.pivot.rotation.set(0, 0, 0);
        this.turn = 0;
        this.overlay = null;
        this.rockT = -1;
        if (this.heldRock) this.heldRock.visible = false;
      }
      // cade all'indietro e resta a terra
      this.fall = Math.min(1, this.fall + dt * 2.5);
      const e = 1 - (1 - this.fall) * (1 - this.fall);
      this.pivot.rotation.x = -e * 1.45;
      this.pivot.position.y = 1 - e * 0.78;
      this.restorePose();
      this.mixer.update(dt);
      return;
    }
    if (this.wasDead) {
      this.wasDead = false;
      this.fall = 0;
      this.pivot.position.y = 1;
      this.pivot.rotation.x = 0;
      this.legsName = '';
      this.upperName = '';
      this.fullOnceT = 0;
      this.upperOnceT = 0;
    }
    this.fullOnceT -= dt;
    this.upperOnceT -= dt;

    // inclinazione durante gli scatti, nella direzione del movimento
    const leaning = /[rbsm]/.test(this.status);
    const len = Math.hypot(fwd, side) || 1;
    const tx = leaning ? (fwd / len) * (this.status.includes('m') ? 0.9 : this.status.includes('r') ? 0.4 : this.status.includes('s') ? 0.12 : 0.45) : 0;
    const tz = leaning ? (-side / len) * 0.45 : 0;
    this.lean.x += (tx - this.lean.x) * Math.min(1, dt * 12);
    this.lean.y += (tz - this.lean.y) * Math.min(1, dt * 12);

    // le gambe ruotano verso la direzione di corsa, il busto resta verso il mirino
    let targetTurn = 0;
    if (this.fullOnceT <= 0) {
      let legs = 'Idle';
      let scale = 1;
      if (/[rbs]/.test(this.status) && this.anims.dash) legs = this.anims.dash;
      else if (this.status.includes('m') && this.anims.meteorFly) legs = this.anims.meteorFly;
      else if (leaning || !grounded) legs = 'Air';
      else if (speed > 0.6) {
        if (fwd < -0.5) {
          legs = 'Walking';
          scale = -1.4;
          targetTurn = THREE.MathUtils.clamp(Math.atan2(-side, -fwd), -0.7, 0.7);
        } else {
          legs = speed > 2.5 ? 'Running' : 'Walking';
          scale = legs === 'Running' ? THREE.MathUtils.clamp(speed / 6.5, 0.75, 1.4) : 1;
          targetTurn = THREE.MathUtils.clamp(Math.atan2(-side, Math.max(fwd, 0.01)), -0.85, 0.85);
        }
      }
      this.setLegs(legs, 0.25);
      this.curLegs?.setEffectiveTimeScale(scale);

      if (this.upperOnceT <= 0) {
        void aiming;
        this.setUpper(legs, 0.25, false, true);
        this.curUpper?.setEffectiveTimeScale(scale);
      }
    }
    this.turn += (targetTurn - this.turn) * Math.min(1, dt * 7);
    this.model.rotation.y = this.turn;
    const digging = this.updateDig(dt, fwd, side);

    this.restorePose();
    this.mixer.update(dt);

    // il busto compensa la rotazione delle gambe, così guarda sempre avanti:
    // la torsione è divisa tra le tre vertebre, come in un corpo vero
    if (this.spineBones.length && Math.abs(this.turn) > 0.01 && !digging) {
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
    this.updateArmor(dt);
    this.updateFire(dt);
    this.updateFlash(dt);
  }

  /** Ignis: palla di fuoco in mano, getti sotto i piedi, guscio della meteora */
  private updateFire(dt: number) {
    if (this.windShell) {
      this.windShell.visible = this.status.includes('b');
      if (this.windShell.visible) this.windShell.rotation.y -= dt * 9;
    }
    if (!this.fireOrb) return;
    const fx = fxRef;
    this.root.updateMatrixWorld(true);
    // carica della palla di fuoco: cresce nella mano destra, le scintille ci volano dentro
    if (this.orbT >= 0) {
      this.orbT += dt;
      if (this.orbT > 0.7) this.orbT = -1;
    }
    this.fireOrb.visible = this.orbT >= 0;
    if (this.fireOrb.visible) {
      const k = Math.min(1, this.orbT / 0.4);
      const hand = this.muzzle.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.18, 0));
      this.fireOrb.position.copy(this.root.worldToLocal(hand.clone()));
      this.fireOrb.scale.setScalar(0.15 + 0.85 * k * k);
      this.fireOrb.rotation.y += dt * 6;
      if (fx) {
        const from = hand.clone().add(new THREE.Vector3().randomDirection().multiplyScalar(0.9));
        fx.emit({ pool: 'glow', count: 2, pos: from, vel: hand.clone().sub(from).multiplyScalar(4), life: [0.18, 0.25], size: [0.08, 0.14], color: 0xffd26a, color2: 0xff5a10 });
      }
    }
    // Rocket Dash: fuoco sotto i piedi, rivolto all'indietro rispetto allo scatto
    const rocket = this.status.includes('r');
    const feet = [this.bone(B.footL), this.bone(B.footR)];
    this.jets.forEach((jet, i) => {
      jet.visible = rocket && !!feet[i];
      if (!jet.visible) return;
      const fp = feet[i]!.getWorldPosition(new THREE.Vector3());
      jet.position.copy(this.root.worldToLocal(fp));
      // la destra dell'eroe è -X nel suo riferimento: dietro = (side, 0, -fwd)
      const back = new THREE.Vector3(this.vel.x, 0, -this.vel.y).normalize().multiplyScalar(0.8);
      jet.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(back.x, -1, back.z).normalize());
      jet.scale.set(1, 0.85 + Math.sin(this.t * 50 + i * 2) * 0.25, 1);
    });
    // meteora: guscio di fuoco
    if (this.comet) {
      const on = this.status.includes('m');
      this.comet.visible = on;
      if (on) {
        this.comet.rotation.y += dt * 4;
        this.comet.scale.setScalar(1 + Math.sin(this.t * 30) * 0.05);
      }
    }
  }

  /** Dig Dash: si tuffa verso dove sta andando, poi sotto terra resta solo il cumulo; ritorna true durante tuffo e risalita */
  private updateDig(dt: number, fwd: number, side: number) {
    if (this.digInT < 0 && this.digOutT < 0) return false;
    if (Math.hypot(fwd, side) > 1) this.digYaw = Math.atan2(-side, fwd);
    if (this.digInT >= 0) {
      this.digInT += dt;
      if (this.digInT >= DIG_IN && this.pivot.visible) this.pivot.visible = false;
    }
    if (this.digOutT >= 0) {
      this.digOutT += dt;
      if (this.digOutT >= DIG_OUT) this.digOutT = -1;
    }
    const m = this.mound;
    if (m) {
      m.visible = !this.pivot.visible;
      if (m.visible) {
        const grow = Math.min(1, (this.digInT - DIG_IN) / 0.08);
        m.rotation.y = this.digYaw;
        m.scale.set((1 + Math.sin(this.t * 31) * 0.08) * grow, (0.85 + Math.sin(this.t * 23) * 0.2) * grow, (1 + Math.sin(this.t * 27) * 0.06) * grow);
      }
    }
    this.model.rotation.y = this.digYaw;
    return true;
  }

  /** Metal Skin: l'armatura sale dai piedi alla testa e alla fine scende */
  private updateArmor(dt: number) {
    if (!this.armor.length) return;
    const on = this.status.includes('a');
    const before = this.armorReveal;
    this.armorReveal = on ? Math.min(1, this.armorReveal + dt / 0.35) : Math.max(0, this.armorReveal - dt / 0.3);
    for (const a of this.armor) a.visible = this.armorReveal > 0;
    if (this.armorReveal <= 0 && before <= 0) return;
    const h = STYLES[this.look.kind].height;
    const y0 = this.root.getWorldPosition(new THREE.Vector3()).y;
    this.armorU.uReveal.value = this.armorReveal;
    this.armorU.uBaseY.value = y0;
    this.armorU.uH.value = h;
    // scintille metalliche lungo la linea che sale
    const fx = fxRef;
    if (fx && this.armorReveal > 0 && this.armorReveal < 1) {
      const p = this.root.getWorldPosition(new THREE.Vector3());
      p.y = y0 + this.armorReveal * (h + 0.3);
      fx.emit({ pool: 'glow', count: 4, pos: p, spread: 0.45, speed: [1, 3], up: 0.2, life: [0.15, 0.3], size: [0.08, 0.16], color: 0xffffff, color2: 0xa8ffb0, gravity: 6, drag: 2 });
    }
  }

  /** il masso segue la mano destra dalla presa fino al lancio */
  private updateHeldRock(dt: number) {
    const r = this.heldRock;
    if (!r) return;
    if (this.rockT < 0) { r.visible = false; return; }
    this.rockT += dt;
    if (this.rockT >= SLAB_TIMING.release) { this.rockT = -1; r.visible = false; return; }
    r.visible = this.rockT >= SLAB_TIMING.kick;
    if (!r.visible) return;
    // salita a parabola in 0,13 s, poi galleggia girando piano finché arriva il pugno
    const k = Math.min(1, (this.rockT - SLAB_TIMING.kick) / 0.13);
    const e = 1 - (1 - k) * (1 - k);
    r.position.lerpVectors(SLAB_STOMP, SLAB_HIT, e);
    r.position.y += Math.sin(k * Math.PI) * 0.15 + (k >= 1 ? Math.sin(this.rockT * 30) * 0.02 : 0);
    r.scale.setScalar(0.5 + 0.5 * e);
    r.rotation.set(this.rockT * 9 * (1.2 - e), this.rockT * 6, 0);
  }
}
