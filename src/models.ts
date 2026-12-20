import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { HeroKind, HeroLook } from './character';
import { toon, brushTexture, gradient } from './toon';
import type { Effects } from './fx';

/**
 * Eroi elementali: corpi umani (uomo o donna) della raccolta "Universal Base Characters"
 * e animazioni della "Universal Animation Library", entrambe di Quaternius (licenza CC0).
 * Il volto resta umano; il resto del corpo è una tuta fatta del proprio elemento con
 * venature luminose, più decorazioni agganciate alle ossa (rocce, fiamme, vento, gocce, saette, fumo).
 */

interface ElementStyle {
  suit: number;
  glow: number;
  /** intensità delle venature luminose */
  vein: number;
  opacity: number;
  /** altezza in metri per uomo e donna */
  height: [number, number];
  /** allargamento di spalle e fianchi */
  width: number;
}

const STYLES: Record<HeroKind, ElementStyle> = {
  earth: { suit: 0x8a7860, glow: 0x7be05a, vein: 0.9, opacity: 1, height: [1.98, 1.85], width: 1.12 },
  fire: { suit: 0x4a2018, glow: 0xff6a1a, vein: 2.2, opacity: 1, height: [1.86, 1.76], width: 1 },
  air: { suit: 0xe2eef4, glow: 0x6ad8ff, vein: 1.0, opacity: 1, height: [1.84, 1.74], width: 0.96 },
  water: { suit: 0x2f86c8, glow: 0x9fe2ff, vein: 1.0, opacity: 1, height: [1.86, 1.75], width: 1 },
  lightning: { suit: 0x2a2f5c, glow: 0xffe03a, vein: 2.0, opacity: 1, height: [1.85, 1.75], width: 0.98 },
  shadow: { suit: 0x1d1528, glow: 0x9a4aff, vein: 1.6, opacity: 1, height: [1.84, 1.74], width: 0.96 },
};

/** ossa del busto: queste seguono le animazioni "da sopra la vita" */
const UPPER = /^(spine_0[23]|neck_01|Head|clavicle_|upperarm_|lowerarm_|hand_|index_|middle_|pinky_|ring_|thumb_)/;

let bodies: Record<'m' | 'f', GLTF> | null = null;
const legsClips = new Map<string, THREE.AnimationClip>();
const upperClips = new Map<string, THREE.AnimationClip>();
let fxRef: Effects | null = null;

export const modelsReady = () => bodies !== null;
/** effetti particellari usati dagli eroi (scie, aure) */
export const setAvatarFx = (fx: Effects) => (fxRef = fx);

/** carica corpi e animazioni; onProgress riceve un numero da 0 a 1 */
export async function loadModels(onProgress: (k: number) => void) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const files = ['Anims.glb', 'Male.glb', 'Female.glb'];
  const loaded = files.map(() => 0);
  const weights = [0.8, 0.1, 0.1];
  const report = () => onProgress(loaded.reduce((a, k, i) => a + k * weights[i], 0));
  const [anims, male, female] = await Promise.all(files.map((f, i) => loader.loadAsync(import.meta.env.BASE_URL + 'models/' + f, (e) => {
    if (e.total) { loaded[i] = e.loaded / e.total; report(); }
  })));
  const bone = (t: THREE.KeyframeTrack) => t.name.slice(0, t.name.lastIndexOf('.'));
  for (const c of anims.animations) {
    // niente spostamenti della radice: il movimento lo decide il gioco
    const tracks = c.tracks.filter((t) => !(bone(t) === 'root' && t.name.endsWith('.position')));
    legsClips.set(c.name, new THREE.AnimationClip(c.name + '_legs', c.duration, tracks.filter((t) => !UPPER.test(bone(t)))));
    upperClips.set(c.name, new THREE.AnimationClip(c.name + '_upper', c.duration, tracks.filter((t) => UPPER.test(bone(t)))));
  }
  for (const g of [male, female]) markSkin(g.scene);
  bodies = { m: male, f: female };
  onProgress(1);
}

/** segna quali vertici appartengono a testa e collo (restano "pelle"), il resto diventa tuta */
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
        else if (idx === neck) w += wt * 0.75;
      }
      out[v] = THREE.MathUtils.clamp((w - 0.25) * 2.2, 0, 1);
    }
    m.geometry.setAttribute('aSkin', new THREE.BufferAttribute(out, 1));
  });
}

const outlineMat = (() => {
  const m = new THREE.MeshBasicMaterial({ color: 0x1b1418, side: THREE.BackSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = vec3(position) + normal * 0.011;');
  };
  return m;
})();
/** contorno viola: bersaglio del "Back Stab" */
const highlightMat = (() => {
  const m = new THREE.MeshBasicMaterial({ color: 0xc89aff, side: THREE.BackSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = vec3(position) + normal * 0.03;');
  };
  m.customProgramCacheKey = () => 'hl';
  return m;
})();

/** materiale del corpo: volto con la sua tessitura, resto del corpo come tuta elementale con venature */
function suitMaterial(map: THREE.Texture | null, st: ElementStyle, look: HeroLook, glowK: { value: number }) {
  const m = new THREE.MeshToonMaterial({ color: 0xffffff, map, gradientMap: gradient });
  const skinTint = new THREE.Color(look.skin).multiply(new THREE.Color(1 / 0.85, 1 / 0.64, 1 / 0.5));
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uSuit = { value: new THREE.Color(st.suit) };
    sh.uniforms.uGlow = { value: new THREE.Color(st.glow) };
    sh.uniforms.uVein = { value: st.vein };
    sh.uniforms.uSkinTint = { value: skinTint };
    sh.uniforms.uGlowK = glowK;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSkin;\nvarying float vSkin;\nvarying vec3 vBind;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSkin = aSkin;\nvBind = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uSuit;\nuniform vec3 uGlow;\nuniform float uVein;\nuniform float uGlowK;\nuniform vec3 uSkinTint;\nvarying float vSkin;\nvarying vec3 vBind;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
        vec3 suit = uSuit * clamp(0.55 + lum * 1.1, 0.7, 1.25);
        diffuseColor.rgb = mix(suit, diffuseColor.rgb * uSkinTint, vSkin);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float wave = sin(vBind.y * 21.0 + sin(vBind.x * 27.0) * 1.3 + sin(vBind.z * 23.0) * 1.3);
        float vein = 1.0 - smoothstep(0.0, 0.16, abs(wave));
        totalEmissiveRadiance += uGlow * vein * (1.0 - vSkin) * uVein * (0.5 + uGlowK);`)
      .replace('#include <dithering_fragment>', `float rim = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
        gl_FragColor.rgb += mix(uGlow * 0.6, vec3(1.0, 0.92, 0.8) * 0.3, vSkin) * rim;
        #include <dithering_fragment>`);
  };
  m.customProgramCacheKey = () => 'suit';
  return m;
}

type Once = 'shoot' | 'cast' | 'hit' | 'cheer';

/** movimento extra fatto a mano, sopra l'animazione */
type Overlay = 'kick' | 'flip' | 'clap' | 'reach' | 'raise' | 'charge';

type AnimSpec = { clip: string; len: number; scale: number; full?: boolean; overlay?: Overlay; olen?: number; mirror?: boolean };

/**
 * Animazione di ogni abilità (la chiave è quella dei messaggi di rete).
 * full = tutto il corpo; altrimenti solo busto e braccia. overlay = ritocco fatto a mano.
 */
const ABILITY_ANIM: Record<string, AnimSpec> = {
  // Oren (terra)
  slab: { clip: 'Idle_Loop', len: 0.6, scale: 1, overlay: 'kick', olen: 0.6 },
  stomp: { clip: 'Sword_Attack', len: 0.7, scale: 1.5, full: true, overlay: 'clap', olen: 0.45 },
  wall: { clip: 'Crouch_Idle_Loop', len: 0.6, scale: 1, full: true },
  wallkick: { clip: 'Idle_Loop', len: 0.5, scale: 1, overlay: 'kick', olen: 0.5 },
  metal: { clip: 'Spell_Simple_Enter', len: 0.7, scale: 1.2 },
  rocktomp: { clip: 'Spell_Simple_Enter', len: 0.9, scale: 1.1, overlay: 'raise', olen: 0.9 },
  // Ignis (fuoco)
  wisp: { clip: 'Spell_Simple_Shoot', len: 0.35, scale: 1.6 },
  flame: { clip: 'Idle_Loop', len: 0.25, scale: 1, overlay: 'reach', olen: 0.25 },
  fbcharge: { clip: 'Spell_Simple_Idle_Loop', len: 0.4, scale: 1, overlay: 'charge', olen: 0.4 },
  fireball: { clip: 'Punch_Cross', len: 0.45, scale: 1.5 },
  pillar: { clip: 'Spell_Simple_Shoot', len: 0.5, scale: 1.1, overlay: 'raise', olen: 0.5 },
  meteorup: { clip: 'Jump_Start', len: 0.6, scale: 0.8, full: true, overlay: 'raise', olen: 0.6 },
  // Bree (aria)
  'base-air': { clip: 'Punch_Cross', len: 0.3, scale: 1.8, mirror: true },
  flystep: { clip: 'Jump_Loop', len: 0.55, scale: 1, full: true, overlay: 'flip', olen: 0.55 },
  airslash: { clip: 'Idle_Loop', len: 0.45, scale: 1, overlay: 'clap', olen: 0.45 },
  stream: { clip: 'Idle_Loop', len: 0.7, scale: 1, overlay: 'reach', olen: 0.7 },
  hurricane: { clip: 'Spell_Simple_Enter', len: 0.9, scale: 1.3, overlay: 'raise', olen: 0.9 },
  // Koralia (acqua)
  'base-water': { clip: 'Punch_Cross', len: 0.35, scale: 1.4, mirror: true },
  icespikes: { clip: 'PickUp_Table', len: 0.6, scale: 1.7, full: true },
  bubble: { clip: 'Spell_Simple_Shoot', len: 0.2, scale: 2.2 },
  healwater: { clip: 'Idle_Torch_Loop', len: 0.8, scale: 1, overlay: 'raise', olen: 0.8 },
  tsunami: { clip: 'Idle_Loop', len: 0.9, scale: 1, overlay: 'reach', olen: 0.9 },
  // Zoom (fulmine)
  'base-lightning': { clip: 'Punch_Cross', len: 0.3, scale: 1.8, mirror: true },
  chain: { clip: 'Spell_Simple_Shoot', len: 0.45, scale: 1.4 },
  tbcharge: { clip: 'Spell_Simple_Idle_Loop', len: 0.35, scale: 1, overlay: 'charge', olen: 0.35 },
  thunderbolt: { clip: 'Punch_Cross', len: 0.45, scale: 1.6 },
  conduit: { clip: 'Spell_Simple_Enter', len: 0.7, scale: 1.2 },
  volt: { clip: 'Punch_Jab', len: 0.25, scale: 2 },
  tempest: { clip: 'Spell_Simple_Shoot', len: 1.0, scale: 0.8, overlay: 'raise', olen: 1.0 },
  // Lilyx (ombra)
  'base-shadow': { clip: 'Sword_Attack', len: 0.3, scale: 2.4, mirror: true },
  hex: { clip: 'Spell_Simple_Shoot', len: 0.45, scale: 1.3 },
  backstab: { clip: 'Sword_Attack', len: 0.55, scale: 1.9, full: true },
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
  private outlines: THREE.Mesh[] = [];
  private spine: THREE.Object3D | null;
  private turn = 0;
  private t = Math.random() * 10;
  private flicker: THREE.Object3D[] = [];
  private spinners: { o: THREE.Object3D; speed: number; axis: 'x' | 'y' | 'z' }[] = [];
  private bolts: THREE.Line[] = [];
  private boneMap = new Map<string, THREE.Object3D>();
  private glowK = { value: 0 };
  private overlay: { kind: Overlay; t: number; len: number } | null = null;
  /** mano dell'ultimo colpo alternato */
  private leftNext = false;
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
    const src = bodies![look.sex];
    this.model = SkeletonUtils.clone(src.scene);
    const model = this.model;

    const meshes: THREE.SkinnedMesh[] = [];
    model.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.SkinnedMesh);
      this.boneMap.set(o.name, o);
    });
    for (const mesh of meshes) {
      const old = mesh.material as THREE.MeshStandardMaterial;
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      if (old.name.startsWith('MI_Superhero')) {
        const mat = suitMaterial(old.map, st, look, this.glowK);
        mesh.material = mat;
        this.materials.push(mat);
        for (const [m, extra] of [[outlineMat, false], [new THREE.MeshToonMaterial({ color: 0x8a92a0, emissive: 0x1c2028, transparent: true, opacity: 0.95 }), true]] as const) {
          const o2 = new THREE.SkinnedMesh(mesh.geometry, m);
          o2.bind(mesh.skeleton, mesh.bindMatrix);
          o2.frustumCulled = false;
          o2.raycast = () => {};
          mesh.add(o2);
          if (extra) {
            // armatura di metallo (Metal Skin): un guscio appena più grande del corpo
            o2.name = 'armor';
            o2.visible = false;
            const am = m as THREE.MeshToonMaterial;
            am.onBeforeCompile = (sh) => {
              sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = vec3(position) + normal * 0.022;');
              sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>', `float rim = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.0);
                float band = step(0.5, fract(vViewPosition.y * 4.0));
                gl_FragColor.rgb += vec3(0.85, 0.9, 1.0) * rim * 0.6 + band * 0.04;
                #include <dithering_fragment>`);
            };
            am.customProgramCacheKey = () => 'armor';
            this.materials.push(am);
            this.armor.push(o2);
          } else {
            o2.name = 'outline';
            this.outlines.push(o2);
          }
        }
      } else if (old.name.startsWith('MI_Hair')) {
        // sopracciglia
        const mat = toon(look.hair, { map: old.map, alphaTest: 0.4, side: THREE.DoubleSide }, 0);
        mesh.material = mat;
        this.materials.push(mat);
      } else {
        // occhi: per alcuni elementi brillano
        const glowEyes = kind === 'fire' || kind === 'lightning' || kind === 'shadow';
        const mat = toon(0xffffff, { map: old.map, emissive: glowEyes ? st.glow : 0x000000, emissiveIntensity: glowEyes ? 0.6 : 0 }, 0);
        mesh.material = mat;
        this.materials.push(mat);
      }
    }

    // dimensioni reali: l'altezza dipende da elemento e corpo
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model, true);
    const h = Math.max(1, box.max.y - box.min.y);
    const s = st.height[look.sex === 'm' ? 0 : 1] / h;
    this.decorate(kind, look);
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
    this.spine = this.bone('spine_02');

    // mulinello d'acqua (Healing Water)
    this.whirl = new THREE.Group();
    const wm = new THREE.MeshBasicMaterial({ color: 0x7fd4ff, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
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
    return obj;
  }

  private glowMat(color: number, opacity = 1) {
    const m = new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity });
    this.materials.push(m);
    return m;
  }

  private toonMat(color: number, extra: THREE.MeshToonMaterialParameters = {}, rim = 0.25) {
    const m = toon(color, extra, rim);
    this.materials.push(m);
    return m;
  }

  private decorate(kind: HeroKind, look: HeroLook) {
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const head = this.at('Head');
    const top = head.y + (look.sex === 'm' ? 0.2 : 0.19);
    const H = (x: number, y: number, z: number) => V(x, top - head.y + y, z);
    const female = look.sex === 'f';

    const rock = (r: number, color = 0x7d7268) => {
      const m = new THREE.Mesh(new THREE.DodecahedronGeometry(r), this.toonMat(color, { map: brushTexture }, 0.2));
      m.castShadow = true;
      m.rotation.set(Math.random() * 3, Math.random() * 3, 0);
      return m;
    };
    /** capelli: calotta + eventuale coda o ciocche */
    const hairMat = this.toonMat(look.hair, {}, 0.3);
    const cap = (scale = 1) => {
      const c = new THREE.Mesh(new THREE.SphereGeometry(0.112 * scale, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), hairMat);
      c.scale.set(1, 1, 1.12);
      c.rotation.x = -0.25;
      this.attach('Head', c, H(0, -0.11, -0.018));
      return c;
    };

    switch (kind) {
      case 'earth': {
        // barba corta e capelli scuri, spallacci e guanti di roccia, cristalli verdi sulla schiena
        cap();
        const beard = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 8, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55), hairMat);
        beard.scale.set(1.05, 0.9, 1);
        this.attach('Head', beard, H(0, -0.2, 0.035));
        for (const side of ['l', 'r']) {
          const pad = rock(0.12);
          pad.scale.set(1.4, 0.9, 1.25);
          this.attach(`upperarm_${side}`, pad, V(0, 0.07, 0));
          const g = rock(0.07, 0x8e8478);
          g.scale.set(1.3, 1, 1.3);
          this.attach(`hand_${side}`, g, V(0, 0.02, 0));
          const knee = rock(0.06, 0x6a6058);
          this.attach(`calf_${side}`, knee, V(0, 0.02, 0.06));
        }
        for (const [x, y] of [[-0.08, 0.05], [0.07, 0.1], [0, 0.18]]) {
          const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.06), this.glowMat(0x7be05a));
          c.scale.y = 2.2;
          this.attach('spine_03', c, V(x, y, -0.16));
        }
        break;
      }
      case 'fire': {
        // capelli di fiamma e fiamme su mani e spalle
        const cols = [0xff4a1a, 0xff8a3c, 0xffd26a];
        for (let i = 0; i < 9; i++) {
          const f = new THREE.Mesh(new THREE.ConeGeometry(0.05 - (i % 3) * 0.008, 0.22 - (i % 3) * 0.05, 6), this.glowMat(cols[i % 3]));
          const a = (i / 9) * Math.PI * 2;
          this.attach('Head', f, H(Math.cos(a) * 0.065, 0.02, Math.sin(a) * 0.075 - 0.03));
          f.rotation.x -= 0.45;
          this.flicker.push(f);
        }
        for (const side of ['l', 'r']) {
          const f = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.2, 6), this.glowMat(0xffa53c, 0.9));
          this.attach(`hand_${side}`, f, V(0, 0.05, 0));
          this.flicker.push(f);
          // fiamme sulle spalle, agganciate al busto così restano dritte
          const sx = (side === 'l' ? 1 : -1) * 0.17;
          for (let k = 0; k < 2; k++) {
            const s2 = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.2 - k * 0.07, 6), this.glowMat(k ? 0xffd26a : 0xff5a2a));
            this.attach('spine_03', s2, V(sx, 0.2 + k * 0.02, -0.03));
            this.flicker.push(s2);
          }
        }
        break;
      }
      case 'air': {
        // capelli bianchi raccolti in una coda mossa dal vento, anelli di vento attorno al busto
        cap();
        const tailMat = this.toonMat(look.hair, {}, 0.35);
        const tail = new THREE.Group();
        for (let i = 0; i < 4; i++) {
          const seg = new THREE.Mesh(new THREE.SphereGeometry(0.05 - i * 0.008, 10, 8), tailMat);
          seg.scale.y = 1.8;
          seg.position.set(0, -i * 0.1, -i * 0.04);
          tail.add(seg);
        }
        tail.rotation.x = 0.5;
        this.attach('Head', tail, H(0, -0.05, -0.12));
        this.spinners.push({ o: tail, speed: 0, axis: 'z' });
        const ringMat = this.glowMat(0xc8f4ff, 0.65);
        for (const [y, r] of [[0.95, 0.3], [1.2, 0.34]] as const) {
          const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.012, 6, 40, Math.PI * 1.4), ringMat);
          ring.rotation.x = Math.PI / 2;
          const g = new THREE.Group();
          g.add(ring);
          g.position.y = y;
          this.model.add(g);
          this.spinners.push({ o: g, speed: y > 1 ? -2.4 : 2, axis: 'y' });
        }
        for (const side of ['l', 'r']) {
          const g = new THREE.Group();
          const ring = new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.008, 6, 24, Math.PI * 1.5), ringMat);
          g.add(ring);
          this.attach(`lowerarm_${side}`, g, V(0, 0, 0));
          this.spinners.push({ o: ring, speed: 6, axis: 'z' });
        }
        break;
      }
      case 'water': {
        // capelli lunghi blu che scendono sulle spalle, sfere d'acqua in orbita
        cap(1.04);
        const longMat = this.toonMat(look.hair, {}, 0.35);
        const back = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.28, 6, 12), longMat);
        back.scale.set(1.15, 1, 0.45);
        this.attach('Head', back, H(0, -0.3, -0.07));
        for (const x of [-0.085, 0.085]) {
          const lock = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.16, 4, 8), longMat);
          this.attach('Head', lock, H(x, -0.2, 0.0));
        }
        const g = new THREE.Group();
        g.position.y = 1.05;
        for (let i = 0; i < 3; i++) {
          const orb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 8), this.glowMat(0x7fd4ff, 0.85));
          const a = (i / 3) * Math.PI * 2;
          orb.position.set(Math.cos(a) * 0.45, Math.sin(a * 2) * 0.1, Math.sin(a) * 0.45);
          g.add(orb);
        }
        this.model.add(g);
        this.spinners.push({ o: g, speed: 1.8, axis: 'y' });
        break;
      }
      case 'lightning': {
        // capelli a punte elettriche, piccoli fulmini che scorrono sulle braccia
        cap(0.98);
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * Math.PI * 2;
          const spike = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.22, 5), this.glowMat(i % 2 ? 0xfff06a : 0xffffff));
          spike.rotation.set(Math.sin(a) * 1.1 - 0.3, 0, -Math.cos(a) * 1.1);
          this.attach('Head', spike, H(Math.cos(a) * 0.07, -0.01, Math.sin(a) * 0.075 - 0.03));
          this.flicker.push(spike);
        }
        const mat = new THREE.LineBasicMaterial({ color: 0xfff6a0, transparent: true });
        this.materials.push(mat);
        for (let i = 0; i < 4; i++) {
          const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 6 }, () => new THREE.Vector3())), mat);
          line.frustumCulled = false;
          this.root.add(line);
          this.bolts.push(line);
        }
        break;
      }
      case 'shadow': {
        // cappuccio, capelli lunghi viola scuro e code di sciarpa
        const hoodMat = this.toonMat(0x221a2e, {}, 0.3);
        const hood = new THREE.Mesh(new THREE.SphereGeometry(0.135, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.6), hoodMat);
        hood.scale.set(1.05, 1.15, 1.15);
        hood.rotation.x = -0.4;
        this.attach('Head', hood, H(0, -0.12, -0.03));
        const hair = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.22, 6, 12), this.toonMat(look.hair, {}, 0.35));
        hair.scale.set(1.1, 1, 0.45);
        this.attach('Head', hair, H(0, -0.3, -0.08));
        for (const x of [-0.05, 0.05]) {
          const tail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.5, 0.015), hoodMat);
          tail.rotation.x = 0.35;
          this.attach('spine_03', tail, V(x, -0.05, -0.17));
        }
        if (female) {
          // pugnali alla cintura
          for (const x of [-0.14, 0.14]) {
            const d = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.22, 4), this.glowMat(0xb57aff));
            d.rotation.x = Math.PI;
            this.attach('pelvis', d, V(x, -0.05, 0.02));
          }
        }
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
    if (spec.overlay) this.overlay = { kind: spec.overlay, t: 0, len: spec.olen ?? spec.len };
    // colpi alternati: una volta la destra, una volta la sinistra (specchiando il busto)
    let clip = spec.clip;
    if (spec.mirror) {
      this.leftNext = !this.leftNext;
      if (this.leftNext) clip = clip === 'Punch_Cross' ? 'Punch_Jab' : clip === 'Sword_Attack' ? 'Punch_Jab' : clip;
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
    for (const o of this.outlines) o.visible = !on;
  }

  /** contorno viola (bersaglio del Back Stab) */
  setHighlight(on: boolean) {
    for (const o of this.outlines) o.material = on ? highlightMat : outlineMat;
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

  /** gira un osso attorno a un asse espresso nel mondo */
  private rotWorld(b: THREE.Object3D | null, axis: THREE.Vector3, angle: number) {
    if (!b || Math.abs(angle) < 1e-4) return;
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
      this.rotWorld(this.spine, new THREE.Vector3(0, 1, 0), -this.turn);
    }
    this.applyOverlay(dt);
    this.pivot.rotation.x += this.lean.x;
    this.pivot.rotation.z = this.lean.y;

    // dettagli animati dell'elemento
    for (const f of this.flicker) f.scale.y = 1 + Math.sin(this.t * 16 + f.id) * 0.25;
    for (const s of this.spinners) {
      if (s.speed === 0) s.o.rotation.z = Math.sin(this.t * 7) * 0.25; // coda al vento
      else s.o.rotation[s.axis] += s.speed * dt;
    }
    this.whirl.rotation.y += dt * 5;
    if (this.bolts.length) this.updateBolts();
    this.statusFx(dt);
    const glowTarget = (this.upperOnceT > 0 ? 1 : 0) + (this.status.includes('c') ? 1.2 : 0);
    this.glowK.value += (glowTarget - this.glowK.value) * Math.min(1, dt * 10);
  }

  /** fulmini che scorrono tra spalla e mano (di più con il Conduit) */
  private updateBolts() {
    if (Math.random() > 0.35) return;
    this.root.updateMatrixWorld(true);
    const inv = this.root.matrixWorld.clone().invert();
    const conduit = this.status.includes('c');
    const pairs: [string, string][] = [['upperarm_l', 'hand_l'], ['upperarm_r', 'hand_r'], ['spine_03', 'thigh_l'], ['spine_03', 'thigh_r']];
    pairs.forEach(([from, to], i) => {
      const line = this.bolts[i];
      if (!line) return;
      const a = this.bone(from)!.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv);
      const b = this.bone(to)!.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv);
      const pos = line.geometry.getAttribute('position') as THREE.BufferAttribute;
      const j = conduit ? 0.25 : 0.08;
      for (let k = 0; k < pos.count; k++) {
        const q = a.clone().lerp(b, k / (pos.count - 1));
        if (k > 0 && k < pos.count - 1) q.add(new THREE.Vector3((Math.random() - 0.5) * j, (Math.random() - 0.5) * j, (Math.random() - 0.5) * j));
        pos.setXYZ(k, q.x, q.y, q.z);
      }
      pos.needsUpdate = true;
      line.visible = (i < 2 || conduit) && Math.random() > 0.3 && this.root.userData.ghost !== true && this.pivot.visible;
    });
  }
}
