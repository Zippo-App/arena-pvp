import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { HeroKind, HeroLook } from './character';
import { toon, brushTexture } from './toon';

/**
 * Eroi elementali con proporzioni realistiche, costruiti sul manichino animato
 * della "Universal Animation Library" di Quaternius (licenza CC0).
 * Ogni eroe ha un corpo fatto del proprio elemento, giunture luminose e
 * decorazioni agganciate alle ossa (rocce, fiamme, anelli d'aria, gocce, saette, fumo).
 */

interface ElementStyle {
  body: THREE.MeshToonMaterialParameters;
  joints: THREE.MeshToonMaterialParameters;
  height: number;
  /** allargamento di spalle e fianchi */
  width: number;
}

const STYLES: Record<HeroKind, ElementStyle> = {
  earth: { body: { color: 0x8f8170, map: brushTexture }, joints: { color: 0x7be05a, emissive: 0x4fbf3a, emissiveIntensity: 0.9 }, height: 2.0, width: 1.18 },
  fire: { body: { color: 0x3a1c16, emissive: 0xff3a10, emissiveIntensity: 0.18 }, joints: { color: 0xffb35c, emissive: 0xff7a1a, emissiveIntensity: 1.6 }, height: 1.85, width: 1 },
  air: { body: { color: 0xeef6fa, transparent: true, opacity: 0.82 }, joints: { color: 0x8ee8ff, emissive: 0x6ad8ff, emissiveIntensity: 1.2 }, height: 1.82, width: 0.92 },
  water: { body: { color: 0x2f8fd0, transparent: true, opacity: 0.78 }, joints: { color: 0xeaf8ff, emissive: 0x9fe2ff, emissiveIntensity: 0.9 }, height: 1.86, width: 1.02 },
  lightning: { body: { color: 0x262b54 }, joints: { color: 0xfff06a, emissive: 0xffe03a, emissiveIntensity: 1.7 }, height: 1.84, width: 0.96 },
  shadow: { body: { color: 0x17111f }, joints: { color: 0xb57aff, emissive: 0x9a4aff, emissiveIntensity: 1.4 }, height: 1.83, width: 0.95 },
};

const UPPER = /^DEF-(spine00[23]|neck|head|shoulder|upper_arm|forearm|hand|f_|thumb)/;

let gltf: GLTF | null = null;
let legsClips = new Map<string, THREE.AnimationClip>();
let upperClips = new Map<string, THREE.AnimationClip>();

export const modelsReady = () => gltf !== null;

/** carica il manichino animato; onProgress riceve un numero da 0 a 1 */
export async function loadModels(onProgress: (k: number) => void) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const g = await loader.loadAsync(import.meta.env.BASE_URL + 'models/Mannequin.glb', (e) => {
    if (e.total) onProgress(e.loaded / e.total);
  });
  const bone = (t: THREE.KeyframeTrack) => t.name.slice(0, t.name.lastIndexOf('.'));
  for (const c of g.animations) {
    // niente spostamenti della radice: il movimento lo decide il gioco
    const tracks = c.tracks.filter((t) => !(bone(t) === 'root' && t.name.endsWith('.position')));
    legsClips.set(c.name, new THREE.AnimationClip(c.name + '_legs', c.duration, tracks.filter((t) => !UPPER.test(bone(t)))));
    upperClips.set(c.name, new THREE.AnimationClip(c.name + '_upper', c.duration, tracks.filter((t) => UPPER.test(bone(t)))));
  }
  gltf = g;
  onProgress(1);
}

const outlineMat = (() => {
  const m = new THREE.MeshBasicMaterial({ color: 0x1b1418, side: THREE.BackSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = vec3(position) + normal * 0.012;');
  };
  return m;
})();

type Once = 'shoot' | 'cast' | 'hit' | 'cheer';

interface Particle { m: THREE.Mesh; life: number; max: number; v: THREE.Vector3 }

type AnimSpec = { clip: string; len: number; scale: number; full?: boolean; start?: number };
/** quale animazione usa ogni abilità: "full" muove tutto il corpo, altrimenti solo busto e braccia */
const ABILITY_ANIM: Record<string, AnimSpec> = {
  // terra
  slam: { clip: 'Sword_Attack', len: 0.6, scale: 1.7, full: true },
  wall: { clip: 'Push_Loop', len: 0.65, scale: 1.3 },
  stoneskin: { clip: 'Crouch_Idle_Loop', len: 0.55, scale: 1, full: true },
  rockfall: { clip: 'Spell_Simple_Enter', len: 0.9, scale: 1.1 },
  // fuoco
  wings: { clip: 'Jump_Start', len: 0.35, scale: 1.4, full: true },
  fireball: { clip: 'Punch_Cross', len: 0.45, scale: 1.5 },
  flame: { clip: 'Push_Loop', len: 1.1, scale: 0.9 },
  nova: { clip: 'Dance_Loop', len: 0.9, scale: 1.6 },
  // aria
  gust: { clip: 'Punch_Jab', len: 0.4, scale: 1.6 },
  blade: { clip: 'Sword_Attack', len: 0.5, scale: 1.9 },
  blink: { clip: 'Roll', len: 0.35, scale: 2.4, full: true },
  tornado: { clip: 'Spell_Simple_Enter', len: 0.9, scale: 1.3 },
  // acqua
  heal: { clip: 'Idle_Torch_Loop', len: 0.8, scale: 1 },
  wave: { clip: 'Push_Loop', len: 0.6, scale: 1.6 },
  puddle: { clip: 'PickUp_Table', len: 0.6, scale: 1.7, full: true },
  tsunami: { clip: 'Spell_Simple_Enter', len: 1.0, scale: 0.9 },
  // fulmine
  chain: { clip: 'Spell_Simple_Shoot', len: 0.45, scale: 1.4 },
  zap: { clip: 'Punch_Cross', len: 0.4, scale: 1.7, full: true },
  static: { clip: 'Interact', len: 0.6, scale: 1.5 },
  storm: { clip: 'Spell_Simple_Enter', len: 1.0, scale: 1.0 },
  // ombra
  veil: { clip: 'Crouch_Idle_Loop', len: 0.5, scale: 1, full: true },
  backstab: { clip: 'Sword_Attack', len: 0.55, scale: 1.9, full: true },
  recall: { clip: 'Roll', len: 0.45, scale: 1.9, full: true },
  night: { clip: 'Spell_Simple_Enter', len: 1.0, scale: 0.8 },
};

export class AnimatedHero {
  root = new THREE.Group();
  muzzle = new THREE.Object3D();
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
  private outlines: THREE.Object3D[] = [];
  private spine: THREE.Object3D | null;
  private turn = 0;
  private t = Math.random() * 10;
  private flicker: THREE.Object3D[] = [];
  private spinners: { o: THREE.Object3D; speed: number; axis: 'x' | 'y' | 'z' }[] = [];
  private particles: Particle[] = [];
  private particleTimer = 0;
  private bolts: THREE.Line[] = [];
  private boneMap = new Map<string, THREE.Object3D>();

  constructor(public look: HeroLook) {
    const kind = look.kind;
    const st = STYLES[kind];
    this.model = SkeletonUtils.clone(gltf!.scene);
    const model = this.model;

    const body = toon(0xffffff, st.body, kind === 'water' || kind === 'air' ? 0.45 : 0.25);
    const joints = toon(0xffffff, st.joints, 0);
    this.materials.push(body, joints);
    const meshes: THREE.SkinnedMesh[] = [];
    model.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.SkinnedMesh);
      this.boneMap.set(o.name, o);
    });
    for (const mesh of meshes) {
      const isJoint = (mesh.material as THREE.Material).name === 'M_Joints';
      mesh.material = isJoint ? joints : body;
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      if (mesh.isSkinnedMesh && !isJoint) {
        const o2 = new THREE.SkinnedMesh(mesh.geometry, outlineMat);
        o2.bind(mesh.skeleton, mesh.bindMatrix);
        o2.frustumCulled = false;
        o2.name = 'outline';
        o2.raycast = () => {};
        mesh.add(o2);
        this.outlines.push(o2);
      }
    }

    // posa di partenza: posizioni delle ossa principali, per agganciare le decorazioni
    model.updateMatrixWorld(true);
    this.decorate(kind, look);

    const s = st.height / 1.83;
    model.scale.set(s * st.width, s, s * st.width);
    this.root.add(model);

    const hand = this.bone('DEF-handR');
    if (hand) {
      this.muzzle.position.copy(hand.getWorldPosition(new THREE.Vector3())).add(new THREE.Vector3(0, -0.08, 0.05));
      model.add(this.muzzle);
      hand.attach(this.muzzle);
    } else {
      this.muzzle.position.set(-0.3, 1.2, 0.4);
      this.root.add(this.muzzle);
    }
    this.spine = this.bone('DEF-spine002');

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
    return obj;
  }

  private glowMat(color: number, opacity = 1) {
    const m = new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity });
    this.materials.push(m);
    return m;
  }

  private decorate(kind: HeroKind, look: HeroLook) {
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    // occhi luminosi: il manichino non ha volto
    const eyeMat = this.glowMat(kind === 'shadow' ? 0xd6a8ff : kind === 'fire' ? 0xffe9a0 : look.glow);
    for (const x of [-0.04, 0.04]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), eyeMat);
      eye.scale.set(1.3, 0.7, 0.6);
      this.attach('DEF-head', eye, V(x, 0.09, 0.105));
    }

    const rock = (r: number, color = 0x7d7268) => {
      const m = new THREE.Mesh(new THREE.DodecahedronGeometry(r), toon(color, { map: brushTexture }, 0.2));
      this.materials.push(m.material as THREE.Material);
      m.castShadow = true;
      m.rotation.set(Math.random() * 3, Math.random() * 3, 0);
      return m;
    };

    switch (kind) {
      case 'earth': {
        // spallacci e guanti di roccia, corona di punte, cristalli verdi sulla schiena
        for (const side of ['L', 'R']) {
          const pad = rock(0.13);
          pad.scale.set(1.3, 0.9, 1.2);
          this.attach(`DEF-upper_arm${side}`, pad, V(0, 0.06, 0));
          const g = rock(0.075, 0x8e8478);
          g.scale.set(1.2, 1, 1.3);
          this.attach(`DEF-hand${side}`, g, V(0, 0.02, 0));
        }
        for (let i = 0; i < 3; i++) {
          const spike = rock(0.06, 0x6a6058);
          spike.scale.set(0.7, 1.8, 0.7);
          this.attach('DEF-head', spike, V((i - 1) * 0.06, 0.2, -0.02 - Math.abs(i - 1) * 0.02));
        }
        for (const [x, y] of [[-0.08, 0.05], [0.07, 0.1], [0, 0.18]]) {
          const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.06), this.glowMat(0x7be05a));
          c.scale.y = 2.2;
          this.attach('DEF-spine003', c, V(x, y, -0.15));
        }
        break;
      }
      case 'fire': {
        // corona di fiamme e fiamme nelle mani
        const cols = [0xff4a1a, 0xff8a3c, 0xffd26a];
        for (let i = 0; i < 7; i++) {
          const f = new THREE.Mesh(new THREE.ConeGeometry(0.075 - (i % 3) * 0.012, 0.42 - (i % 3) * 0.08, 6), this.glowMat(cols[i % 3]));
          const a = (i / 7) * Math.PI * 2;
          this.attach('DEF-head', f, V(Math.cos(a) * 0.07, 0.26, Math.sin(a) * 0.07 - 0.03));
          f.rotation.x -= 0.3;
          this.flicker.push(f);
        }
        for (const side of ['L', 'R']) {
          const f = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.22, 6), this.glowMat(0xffa53c, 0.9));
          this.attach(`DEF-hand${side}`, f, V(0, 0.06, 0));
          this.flicker.push(f);
          // fiamme sulle spalle
          for (let k = 0; k < 2; k++) {
            const s2 = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.25 - k * 0.08, 6), this.glowMat(k ? 0xffd26a : 0xff5a2a));
            this.attach(`DEF-upper_arm${side}`, s2, V(0, 0.12 + k * 0.02, -0.02));
            this.flicker.push(s2);
          }
        }
        break;
      }
      case 'air': {
        // anelli di vento che girano attorno al busto e ai polsi, cresta d'aria sulla testa
        const ringMat = this.glowMat(0xc8f4ff, 0.65);
        for (const [y, r] of [[0.95, 0.32], [1.2, 0.36]] as const) {
          const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.012, 6, 40, Math.PI * 1.4), ringMat);
          ring.rotation.x = Math.PI / 2;
          const g = new THREE.Group();
          g.add(ring);
          g.position.y = y;
          this.model.add(g);
          this.spinners.push({ o: g, speed: y > 1 ? -2.4 : 2, axis: 'y' });
        }
        for (const side of ['L', 'R']) {
          const g = new THREE.Group();
          const ring = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.008, 6, 24, Math.PI * 1.5), ringMat);
          g.add(ring);
          this.attach(`DEF-forearm${side}`, g, V(0, 0, 0));
          this.spinners.push({ o: ring, speed: 6, axis: 'z' });
        }
        const crest = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.02, 6, 20, Math.PI), this.glowMat(0xeaf8ff, 0.8));
        crest.rotation.y = Math.PI / 2;
        this.attach('DEF-head', crest, V(0, 0.12, -0.04));
        break;
      }
      case 'water': {
        // sfere d'acqua in orbita e pinna sulla testa
        const g = new THREE.Group();
        g.position.y = 1.1;
        for (let i = 0; i < 3; i++) {
          const orb = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), this.glowMat(0x7fd4ff, 0.85));
          const a = (i / 3) * Math.PI * 2;
          orb.position.set(Math.cos(a) * 0.45, Math.sin(a * 2) * 0.1, Math.sin(a) * 0.45);
          g.add(orb);
        }
        this.model.add(g);
        this.spinners.push({ o: g, speed: 1.8, axis: 'y' });
        const fin = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.3, 4), toon(0x9fe2ff, { transparent: true, opacity: 0.85 }, 0.4));
        this.materials.push(fin.material as THREE.Material);
        fin.scale.z = 0.35;
        fin.rotation.x = -0.6;
        this.attach('DEF-head', fin, V(0, 0.17, -0.05));
        break;
      }
      case 'lightning': {
        // capelli a punte elettriche, piccoli fulmini che scorrono sulle braccia
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const spike = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.32, 5), this.glowMat(i % 2 ? 0xfff06a : 0xffffff));
          spike.rotation.set(Math.sin(a) * 1.1, 0, -Math.cos(a) * 1.1);
          this.attach('DEF-head', spike, V(Math.cos(a) * 0.1, 0.2, Math.sin(a) * 0.1 - 0.02));
          this.flicker.push(spike);
        }
        const mat = new THREE.LineBasicMaterial({ color: 0xfff6a0, transparent: true });
        this.materials.push(mat);
        for (let i = 0; i < 2; i++) {
          const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 6 }, () => new THREE.Vector3())), mat);
          line.frustumCulled = false;
          this.root.add(line);
          this.bolts.push(line);
        }
        break;
      }
      case 'shadow': {
        // cappuccio e code di sciarpa scure, fumo viola che si stacca dal corpo
        const hoodMat = toon(0x221a2e, {}, 0.3);
        this.materials.push(hoodMat);
        const hood = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), hoodMat);
        hood.scale.set(1, 1.15, 1.1);
        hood.rotation.x = -0.35;
        this.attach('DEF-head', hood, V(0, 0.09, -0.02));
        const tip = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.25, 10), hoodMat);
        tip.rotation.x = -1.2;
        this.attach('DEF-head', tip, V(0, 0.17, -0.14));
        for (const x of [-0.05, 0.05]) {
          const tail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.5, 0.015), hoodMat);
          tail.rotation.x = 0.35;
          this.attach('DEF-spine003', tail, V(x, -0.05, -0.17));
        }
        break;
      }
    }
  }

  private emitParticles(dt: number) {
    const kind = this.look.kind;
    const conf: Partial<Record<HeroKind, { rate: number; color: number; up: number; size: number; opacity: number }>> = {
      fire: { rate: 18, color: 0xffa53c, up: 1.4, size: 0.035, opacity: 1 },
      shadow: { rate: 14, color: 0x3a2350, up: 0.5, size: 0.09, opacity: 0.55 },
      water: { rate: 6, color: 0x9fe2ff, up: -1.2, size: 0.025, opacity: 0.9 },
      air: { rate: 8, color: 0xffffff, up: 0.3, size: 0.02, opacity: 0.8 },
      earth: { rate: 3, color: 0x8e8478, up: -1.5, size: 0.03, opacity: 1 },
      lightning: { rate: 5, color: 0xfff06a, up: 0.6, size: 0.02, opacity: 1 },
    };
    const c = conf[kind];
    if (!c) return;
    this.particleTimer += dt * c.rate;
    while (this.particleTimer > 1 && this.particles.length < 40) {
      this.particleTimer -= 1;
      const m = new THREE.Mesh(new THREE.SphereGeometry(c.size, 6, 4), new THREE.MeshBasicMaterial({ color: c.color, transparent: true, opacity: c.opacity, depthWrite: false }));
      m.position.set((Math.random() - 0.5) * 0.5, 0.4 + Math.random() * 1.3, (Math.random() - 0.5) * 0.4);
      this.root.add(m);
      const max = 0.6 + Math.random() * 0.6;
      this.particles.push({ m, life: max, max, v: new THREE.Vector3((Math.random() - 0.5) * 0.3, c.up, (Math.random() - 0.5) * 0.3) });
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      p.m.position.addScaledVector(p.v, dt);
      const k = p.life / p.max;
      p.m.scale.setScalar(kind === 'shadow' ? 1 + (1 - k) : k);
      (p.m.material as THREE.MeshBasicMaterial).opacity = (kind === 'shadow' ? 0.55 : 1) * k;
      p.m.visible = this.root.userData.ghost !== true;
      if (p.life <= 0) {
        this.root.remove(p.m);
        p.m.geometry.dispose();
        (p.m.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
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
    this.setUpper(clip, 0.06, true);
    const len = kind === 'cast' ? 0.55 : kind === 'shoot' ? 0.3 : 0.45;
    a.setEffectiveTimeScale(kind === 'cast' ? 1.3 : 1.6);
    this.upperOnceT = len;
  }

  /** animazione dedicata per ogni abilità (stessa chiave dei messaggi di rete) */
  playAbility(kind: string) {
    const spec = ABILITY_ANIM[kind];
    if (!spec) return this.playOnce('cast');
    if (spec.full && !this.wasDead) {
      this.playFull(spec.clip, spec.len, spec.scale);
      if (spec.start) { this.curLegs!.time = spec.start; this.curUpper!.time = spec.start; }
      this.upperOnceT = spec.len;
      return;
    }
    const a = this.upperActs.get(spec.clip);
    if (!a) return this.playOnce('cast');
    this.setUpper(spec.clip, 0.06, true);
    a.setEffectiveTimeScale(spec.scale);
    if (spec.start) a.time = spec.start;
    this.upperOnceT = spec.len;
  }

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
      if (m.userData.baseOpacity === undefined) m.userData.baseOpacity = m.opacity;
      m.transparent = on || m.userData.baseOpacity < 1;
      m.opacity = on ? 0.18 : m.userData.baseOpacity;
    }
    for (const o of this.outlines) o.visible = !on;
  }

  animate(dt: number, speed: number, grounded: boolean, aiming: number, _pitch: number, fwd = 0, side = 0, dead = false) {
    this.t += dt;
    if (dead) {
      if (!this.wasDead) {
        this.wasDead = true;
        this.setLegs('Death01', 0.1, true);
        this.setUpper('Death01', 0.1, true);
        this.model.rotation.y = 0;
        this.turn = 0;
      }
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

    if (speed > 15 && grounded && this.fullOnceT <= 0) this.playFull('Roll', 0.4, 1.8);

    // le gambe ruotano verso la direzione di corsa, il busto resta verso il mirino
    let targetTurn = 0;
    if (this.fullOnceT <= 0) {
      let legs = 'Idle_Loop';
      let scale = 1;
      if (!grounded) legs = 'Jump_Loop';
      else if (speed > 0.6) {
        if (fwd < -0.5) {
          legs = 'Walk_Loop';
          scale = -1.5;
          targetTurn = THREE.MathUtils.clamp(Math.atan2(-side, -fwd), -0.9, 0.9);
        } else {
          legs = speed > 7.9 ? 'Sprint_Loop' : 'Jog_Fwd_Loop';
          scale = THREE.MathUtils.clamp(speed / (legs === 'Sprint_Loop' ? 9 : 6.5), 0.7, 1.4);
          targetTurn = THREE.MathUtils.clamp(Math.atan2(-side, Math.max(fwd, 0.01)), -1.1, 1.1);
        }
      }
      this.setLegs(legs);
      this.curLegs?.setEffectiveTimeScale(scale);

      if (this.upperOnceT <= 0) {
        if (aiming > 0.5) { this.setUpper('Spell_Simple_Idle_Loop', 0.12); this.curUpper?.setEffectiveTimeScale(1); }
        else { this.setUpper(legs, 0.2, false, true); this.curUpper?.setEffectiveTimeScale(scale); }
      }
    }
    this.turn += (targetTurn - this.turn) * Math.min(1, dt * 10);
    this.model.rotation.y = this.turn;

    this.mixer.update(dt);

    // il busto compensa la rotazione delle gambe, così guarda sempre avanti
    if (this.spine && Math.abs(this.turn) > 0.01) {
      this.model.updateMatrixWorld(true);
      const parentQ = this.spine.parent!.getWorldQuaternion(new THREE.Quaternion()).invert();
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.root.getWorldQuaternion(new THREE.Quaternion())).applyQuaternion(parentQ);
      this.spine.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(up.normalize(), -this.turn));
    }

    // dettagli animati dell'elemento
    for (const f of this.flicker) f.scale.y = 1 + Math.sin(this.t * 16 + f.id) * 0.25;
    for (const s of this.spinners) s.o.rotation[s.axis] += s.speed * dt;
    this.emitParticles(dt);
    if (this.bolts.length) this.updateBolts();
    const glowK = this.upperOnceT > 0 ? 0.6 : 0;
    const joints = this.materials[1] as THREE.MeshToonMaterial;
    const base = STYLES[this.look.kind].joints.emissiveIntensity ?? 1;
    joints.emissiveIntensity += (base + glowK * 2 - joints.emissiveIntensity) * Math.min(1, dt * 10);
  }

  /** fulmini che scorrono tra spalla e mano */
  private updateBolts() {
    if (Math.random() > 0.35) return;
    this.root.updateMatrixWorld(true);
    const inv = this.root.matrixWorld.clone().invert();
    ['L', 'R'].forEach((side, i) => {
      const a = this.bone(`DEF-upper_arm${side}`)!.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv);
      const b = this.bone(`DEF-hand${side}`)!.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv);
      const pos = this.bolts[i].geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let k = 0; k < pos.count; k++) {
        const q = a.clone().lerp(b, k / (pos.count - 1));
        if (k > 0 && k < pos.count - 1) q.add(new THREE.Vector3((Math.random() - 0.5) * 0.08, (Math.random() - 0.5) * 0.08, (Math.random() - 0.5) * 0.08));
        pos.setXYZ(k, q.x, q.y, q.z);
      }
      pos.needsUpdate = true;
      this.bolts[i].visible = Math.random() > 0.3 && this.root.userData.ghost !== true;
    });
  }
}
