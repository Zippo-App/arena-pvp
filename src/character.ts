import * as THREE from 'three';
import { part } from './toon';
import { AnimatedHero, modelsReady } from './models';

export type HeroKind = 'earth' | 'fire' | 'air' | 'water' | 'lightning' | 'shadow';

export interface HeroLook {
  kind: HeroKind;
  skin: number;
  body: number;
  accent: number;
  glow: number;
  hair: number;
  /** corpo maschile o femminile */
  sex: 'm' | 'f';
}

/**
 * Modello stilizzato costruito con forme semplici (proporzioni tozze, spalle larghe, contorni scuri).
 * Terra: vecchio sciamano con pelle di pietra, barba bianca, spallacci di roccia e cristalli sulla schiena.
 * Fuoco: giovane e snello, capelli di fiamma, sciarpa e braccialetti incandescenti.
 */
export class HeroModel {
  root = new THREE.Group();
  private legL: THREE.Object3D;
  private legR: THREE.Object3D;
  private armL: THREE.Object3D;
  private armR: THREE.Object3D;
  private torso: THREE.Object3D;
  private flames: THREE.Mesh[] = [];
  private spinners: THREE.Object3D[] = [];
  /** punto da cui partono i colpi */
  muzzle = new THREE.Object3D();
  private t = 0;

  constructor(public look: HeroLook) {
    const r = this.root;
    const earth = look.kind === 'earth';
    const glowMat = new THREE.MeshBasicMaterial({ color: look.glow });

    const mkLeg = (x: number) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, 0.85, 0);
      const leg = part(new THREE.CapsuleGeometry(earth ? 0.2 : 0.15, 0.45, 4, 10), earth ? 0x8e8a86 : 0x4a3a3a);
      leg.position.y = -0.36;
      const boot = part(new THREE.BoxGeometry(earth ? 0.34 : 0.26, 0.22, 0.42), look.accent);
      boot.position.set(0, -0.72, 0.06);
      pivot.add(leg, boot);
      r.add(pivot);
      return pivot;
    };
    this.legL = mkLeg(-0.2);
    this.legR = mkLeg(0.2);

    const torso = new THREE.Group();
    torso.position.y = 0.85;
    const belly = part(new THREE.CapsuleGeometry(0.36, 0.35, 6, 12), look.body);
    belly.position.y = 0.38;
    belly.scale.set(earth ? 1.3 : 0.95, 1, earth ? 0.95 : 0.75);
    const belt = part(new THREE.CylinderGeometry(earth ? 0.45 : 0.33, earth ? 0.45 : 0.33, 0.14, 14), look.accent, 0.02);
    belt.position.y = 0.12;
    const head = part(new THREE.SphereGeometry(0.27, 16, 12), look.skin);
    head.position.y = 1.0;
    torso.add(belly, belt, head);

    for (const x of [-0.1, 0.1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), glowMat);
      eye.position.set(x, 1.02, 0.24);
      torso.add(eye);
    }

    if (earth) {
      // barba e sopracciglia bianche, simbolo a spirale sul petto, cristalli sulla schiena
      const beard = part(new THREE.ConeGeometry(0.22, 0.6, 10), look.hair, 0.02);
      beard.position.set(0, 0.68, 0.2);
      beard.rotation.x = Math.PI + 0.25;
      const brows = part(new THREE.BoxGeometry(0.34, 0.06, 0.08), look.hair, 0.01);
      brows.position.set(0, 1.1, 0.23);
      const hair = part(new THREE.SphereGeometry(0.29, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2.4), look.hair, 0.02);
      hair.position.y = 1.02;
      hair.rotation.x = -0.25;
      const rune = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.025, 6, 16), glowMat);
      rune.position.set(0, 0.45, 0.4);
      torso.add(beard, brows, hair, rune);
      for (const [x, y, s] of [[-0.16, 0.6, 0.6], [0.14, 0.55, 0.5], [0, 0.72, 0.75]]) {
        const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.14 * s), new THREE.MeshToonMaterial({ color: look.glow, emissive: look.glow, emissiveIntensity: 0.5 }));
        c.scale.y = 2;
        c.position.set(x, y, -0.36);
        c.rotation.z = x * 1.5;
        torso.add(c);
      }
    } else if (look.kind === 'air') {
      // capelli lunghi spazzati dal vento, mantello leggero, anelli d'aria che girano
      const cap = part(new THREE.SphereGeometry(0.29, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2.1), look.hair, 0.02);
      cap.position.y = 1.02;
      cap.rotation.x = -0.3;
      const tail = part(new THREE.ConeGeometry(0.16, 0.7, 8), look.hair, 0.02);
      tail.position.set(0, 0.95, -0.4);
      tail.rotation.x = -1.9;
      const cape = part(new THREE.BoxGeometry(0.62, 0.9, 0.05), look.accent, 0.02);
      cape.position.set(0, 0.35, -0.34);
      cape.rotation.x = 0.25;
      torso.add(cap, tail, cape);
      const ringMat = new THREE.MeshBasicMaterial({ color: look.glow, transparent: true, opacity: 0.7 });
      for (const [y, r] of [[0.1, 0.55], [0.55, 0.62]]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.025, 6, 32, Math.PI * 1.3), ringMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.y = y;
        torso.add(ring);
        this.spinners.push(ring);
      }
    } else if (look.kind === 'lightning') {
      // capelli a punte elettriche, occhialoni, saetta sul petto
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const spike = part(new THREE.ConeGeometry(0.08, 0.38, 5), look.hair, 0.015);
        spike.position.set(Math.cos(a) * 0.17, 1.2, Math.sin(a) * 0.17 - 0.05);
        spike.rotation.set(Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9);
        torso.add(spike);
      }
      const goggles = part(new THREE.TorusGeometry(0.27, 0.04, 6, 20), look.accent, 0.01);
      goggles.position.y = 1.08;
      goggles.rotation.x = Math.PI / 2;
      const bolt = new THREE.Mesh(new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0.05, 0.2, 0), new THREE.Vector3(-0.08, 0, 0), new THREE.Vector3(0.02, 0, 0),
        new THREE.Vector3(-0.06, -0.2, 0), new THREE.Vector3(0.09, 0.03, 0), new THREE.Vector3(-0.01, 0.03, 0),
      ]).setIndex([0, 1, 2, 2, 3, 4, 4, 5, 2]), glowMat);
      bolt.position.set(0, 0.45, 0.37);
      torso.add(goggles, bolt);
    } else if (look.kind === 'shadow') {
      // cappuccio scuro, maschera, due code di sciarpa
      const hood = part(new THREE.ConeGeometry(0.34, 0.75, 10), look.hair, 0.02);
      hood.position.set(0, 1.15, -0.05);
      hood.rotation.x = -0.25;
      const mask = part(new THREE.CylinderGeometry(0.25, 0.22, 0.18, 14, 1, true, -Math.PI / 2, Math.PI), look.accent, 0.01);
      mask.position.set(0, 0.93, 0.02);
      torso.add(hood, mask);
      for (const x of [-0.1, 0.1]) {
        const tail = part(new THREE.BoxGeometry(0.1, 0.7, 0.04), look.accent, 0.015);
        tail.position.set(x, 0.45, -0.34);
        tail.rotation.set(0.5, 0, x * 2);
        torso.add(tail);
      }
      for (const x of [-1, 1]) {
        const spike = part(new THREE.ConeGeometry(0.07, 0.3, 5), look.accent, 0.015);
        spike.position.set(x * 0.5, 0.85, 0);
        spike.rotation.z = -x * 0.8;
        torso.add(spike);
      }
    } else if (look.kind === 'water') {
      // cappuccio, spallacci a conchiglia, sfera d'acqua che orbita
      const hood = part(new THREE.SphereGeometry(0.33, 14, 10, 0, Math.PI * 2, 0, Math.PI / 1.7), look.hair, 0.02);
      hood.position.set(0, 1.0, -0.04);
      hood.rotation.x = -0.45;
      const sash = part(new THREE.BoxGeometry(0.12, 0.8, 0.06), look.accent, 0.02);
      sash.position.set(0, 0.4, 0.36);
      sash.rotation.z = 0.6;
      torso.add(hood, sash);
      const orbit = new THREE.Group();
      orbit.position.y = 0.6;
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 10), new THREE.MeshBasicMaterial({ color: look.glow, transparent: true, opacity: 0.85 }));
      orb.position.x = 0.75;
      orbit.add(orb);
      orbit.userData.axis = 'y';
      torso.add(orbit);
      this.spinners.push(orbit);
    } else {
      // capelli di fiamma e sciarpa
      const cap = part(new THREE.SphereGeometry(0.29, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2.1), look.hair, 0.02);
      cap.position.y = 1.02;
      cap.rotation.x = -0.35;
      torso.add(cap);
      const flameCols = [0xff5a2a, 0xff9a3c, 0xffd26a];
      for (let i = 0; i < 5; i++) {
        const f = new THREE.Mesh(new THREE.ConeGeometry(0.12 - i * 0.012, 0.5 - i * 0.04, 6), new THREE.MeshBasicMaterial({ color: flameCols[i % 3] }));
        f.position.set((i - 2) * 0.08, 1.3, -0.05 - Math.abs(i - 2) * 0.03);
        f.rotation.x = -0.4;
        f.userData.base = f.position.y;
        torso.add(f);
        this.flames.push(f);
      }
      const scarf = part(new THREE.TorusGeometry(0.22, 0.08, 8, 16), look.accent, 0.02);
      scarf.rotation.x = Math.PI / 2;
      scarf.position.y = 0.78;
      const tail = part(new THREE.BoxGeometry(0.16, 0.55, 0.05), look.accent, 0.02);
      tail.position.set(0.12, 0.5, -0.3);
      tail.rotation.x = 0.4;
      torso.add(scarf, tail);
    }
    r.add(torso);
    this.torso = torso;

    const mkArm = (x: number) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, 0.68, 0);
      const arm = part(new THREE.CapsuleGeometry(earth ? 0.16 : 0.11, 0.42, 4, 10), look.skin);
      arm.position.y = -0.3;
      const pad = earth
        ? part(new THREE.DodecahedronGeometry(0.26), 0x7d7268, 0.03)
        : look.kind === 'water'
          ? part(new THREE.ConeGeometry(0.2, 0.3, 7), look.accent, 0.02)
          : part(new THREE.SphereGeometry(0.15, 10, 8), look.accent, 0.02);
      if (look.kind === 'water') pad.rotation.z = x > 0 ? -1.2 : 1.2;
      else if (!earth) pad.scale.set(1, 0.7, 1);
      const fist = part(new THREE.SphereGeometry(earth ? 0.2 : 0.12, 10, 8), earth ? 0x8e8a86 : look.skin, 0.02);
      fist.position.y = -0.62;
      const band = new THREE.Mesh(new THREE.TorusGeometry(earth ? 0.17 : 0.12, 0.03, 6, 14), glowMat);
      band.rotation.x = Math.PI / 2;
      band.position.y = -0.48;
      pivot.add(arm, pad, fist, band);
      torso.add(pivot);
      return pivot;
    };
    // il modello viene ruotato di 180° in gioco, quindi il braccio "destro" sta su x negativa
    this.armL = mkArm(earth ? 0.6 : 0.46);
    this.armR = mkArm(earth ? -0.6 : -0.46);

    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.1), glowMat);
    gem.position.y = -0.7;
    this.armR.add(gem);
    this.muzzle.position.set(0, -0.75, 0.15);
    this.armR.add(this.muzzle);

    if (earth) r.scale.setScalar(1.1);
  }

  /** rende il modello semitrasparente (invisibilità vista da sé stessi) */
  setGhost(on: boolean) {
    if (this.root.userData.ghost === on) return;
    this.root.userData.ghost = on;
    this.root.traverse((o) => {
      if (o.name === 'outline') { o.visible = !on; return; }
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (!m) return;
      if (m.userData.baseOpacity === undefined) m.userData.baseOpacity = (m as THREE.MeshBasicMaterial).opacity ?? 1;
      m.transparent = on || m.userData.baseOpacity < 1;
      (m as THREE.MeshBasicMaterial).opacity = on ? 0.25 : m.userData.baseOpacity;
    });
  }

  /** il modello semplice non ha animazioni brevi */
  playOnce(_kind: 'shoot' | 'cast' | 'hit' | 'cheer') {}
  playAbility(_kind: string) {}
  setHighlight(_on: boolean) {}
  setStatus(flags: string) { this.root.visible = !/[dv]/.test(flags); }
  get muzzleL() { return this.muzzle; }
  get activeHand() { return this.muzzle; }

  /** speed: velocità orizzontale, grounded: a terra, aiming: tiene il braccio puntato in avanti */
  animate(dt: number, speed: number, grounded: boolean, aiming: number, pitch: number, _fwd = 0, _side = 0, dead = false) {
    this.root.visible = !dead;
    this.t += dt * (4 + speed * 1.2);
    const k = Math.min(speed / 7, 1);
    const swing = grounded ? Math.sin(this.t) * 0.7 * k : 0.4;
    this.legL.rotation.x = swing;
    this.legR.rotation.x = grounded ? -swing : -0.5;
    this.armL.rotation.x = -swing * 0.6;
    this.torso.position.y = 0.85 + (grounded ? Math.abs(Math.cos(this.t)) * 0.05 * k : 0);
    this.torso.rotation.x = k * 0.12;
    // braccio destro: alzato verso il mirino mentre si spara
    this.armR.rotation.x = THREE.MathUtils.lerp(swing * 0.6, -Math.PI / 2 - pitch, aiming);
    const now = performance.now() / 1000;
    this.spinners.forEach((o, i) => {
      if (o.userData.axis === 'y') o.rotation.y = now * 2.2;
      else o.rotation.z = now * (i % 2 ? -2.5 : 2);
    });
    this.flames.forEach((f, i) => {
      f.scale.y = 1 + Math.sin(now * 14 + i * 1.7) * 0.18;
      f.position.y = f.userData.base + Math.sin(now * 10 + i) * 0.02;
    });
  }
}

/** cosa serve al gioco da un modello di eroe (semplice o animato) */
export type HeroAvatar = HeroModel | AnimatedHero;

/** crea il modello animato se i file 3D sono stati caricati, altrimenti quello fatto di forme semplici */
export function createHero(look: HeroLook): HeroAvatar {
  return modelsReady() ? new AnimatedHero(look) : new HeroModel(look);
}
