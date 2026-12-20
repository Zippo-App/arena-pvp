import * as THREE from 'three';
import { part } from './toon';

export type HeroKind = 'earth' | 'fire';

export interface HeroLook {
  kind: HeroKind;
  skin: number;
  body: number;
  accent: number;
  glow: number;
  hair: number;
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
        : part(new THREE.SphereGeometry(0.15, 10, 8), look.accent, 0.02);
      if (!earth) pad.scale.set(1, 0.7, 1);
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

  /** speed: velocità orizzontale, grounded: a terra, aiming: tiene il braccio puntato in avanti */
  animate(dt: number, speed: number, grounded: boolean, aiming: number, pitch: number) {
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
    this.flames.forEach((f, i) => {
      f.scale.y = 1 + Math.sin(now * 14 + i * 1.7) * 0.18;
      f.position.y = f.userData.base + Math.sin(now * 10 + i) * 0.02;
    });
  }
}
