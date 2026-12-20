import * as THREE from 'three';
import { part } from './toon';

export interface HeroLook {
  skin: number;
  body: number;
  accent: number;
  glow: number;
}

export const DEFAULT_LOOK: HeroLook = { skin: 0xb9765a, body: 0x6f8fae, accent: 0x8a4f38, glow: 0x3fd6b0 };

/**
 * Modello segnaposto stilizzato costruito con forme semplici (proporzioni tozze, spalle larghe).
 * Verrà sostituito dai modelli dei due eroi elementali nei passi 3 e 4.
 */
export class HeroModel {
  root = new THREE.Group();
  private legL: THREE.Object3D;
  private legR: THREE.Object3D;
  private armL: THREE.Object3D;
  private armR: THREE.Object3D;
  private torso: THREE.Object3D;
  /** punto da cui partono i colpi */
  muzzle = new THREE.Object3D();
  private t = 0;

  constructor(look: HeroLook = DEFAULT_LOOK) {
    const r = this.root;

    const mkLeg = (x: number) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, 0.85, 0);
      const leg = part(new THREE.CapsuleGeometry(0.17, 0.45, 4, 10), 0x8e8a86);
      leg.position.y = -0.36;
      const boot = part(new THREE.BoxGeometry(0.3, 0.22, 0.42), look.accent);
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
    belly.scale.set(1.15, 1, 0.85);
    const belt = part(new THREE.CylinderGeometry(0.4, 0.4, 0.14, 14), look.accent, 0.02);
    belt.position.y = 0.12;
    const head = part(new THREE.SphereGeometry(0.27, 16, 12), look.skin);
    head.position.y = 1.0;
    const hair = part(new THREE.SphereGeometry(0.29, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2.2), 0xe9e4dc, 0.02);
    hair.position.y = 1.03;
    const eyeMat = new THREE.MeshBasicMaterial({ color: look.glow });
    for (const x of [-0.1, 0.1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), eyeMat);
      eye.position.set(x, 1.02, 0.24);
      torso.add(eye);
    }
    torso.add(belly, belt, head, hair);
    r.add(torso);
    this.torso = torso;

    const mkArm = (x: number) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, 0.68, 0);
      const arm = part(new THREE.CapsuleGeometry(0.13, 0.42, 4, 10), look.skin);
      arm.position.y = -0.3;
      const pad = part(new THREE.SphereGeometry(0.2, 10, 8), look.accent, 0.02);
      pad.scale.set(1, 0.7, 1);
      const fist = part(new THREE.SphereGeometry(0.14, 10, 8), look.skin, 0.02);
      fist.position.y = -0.62;
      pivot.add(arm, pad, fist);
      torso.add(pivot);
      return pivot;
    };
    // il modello viene ruotato di 180° in gioco, quindi il braccio "destro" sta su x negativa
    this.armL = mkArm(0.52);
    this.armR = mkArm(-0.52);

    // gemma luminosa sul pugno destro: da qui partono i colpi
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.1), new THREE.MeshBasicMaterial({ color: look.glow }));
    gem.position.y = -0.66;
    this.armR.add(gem);
    this.muzzle.position.set(0, -0.7, 0.15);
    this.armR.add(this.muzzle);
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
    const armTarget = THREE.MathUtils.lerp(swing * 0.6, -Math.PI / 2 - pitch, aiming);
    this.armR.rotation.x = armTarget;
  }
}
