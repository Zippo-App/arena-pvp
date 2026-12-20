import * as THREE from 'three';
import { Effects, Tweens, explosion, shockwave, warning } from './fx';
import { part } from './toon';
import { PALETTE, type Arena } from './arena';

/** Messaggio di abilità: lo ricevono tutti per vedere gli effetti; il danno lo applica solo chi la lancia. */
export interface AbilityMsg {
  k: 'wall' | 'slam' | 'rockfall' | 'wings' | 'nova';
  p: [number, number, number];
  y?: number;
}

/** qualcosa che può subire danni da un'area (giocatore remoto o manichino) */
export interface AoeTarget {
  pos: THREE.Vector3;
  apply: (dmg: number, kb: [number, number, number]) => void;
}

export const ABILITY = {
  wall: { duration: 6, w: 5, h: 3.2, d: 0.9, dist: 3 },
  slam: { radius: 6, damage: 45, push: 9, lift: 8 },
  rockfall: { radius: 7, damage: 130, delay: 1.1, range: 45 },
  nova: { radius: 9, damage: 140, delay: 1.1, rise: 2.5 },
};

export class Abilities {
  constructor(
    private scene: THREE.Scene,
    private fx: Effects,
    private tw: Tweens,
    private arena: Arena,
    private targets: () => AoeTarget[],
    private onDealt: (point: THREE.Vector3, dmg: number) => void,
  ) {}

  /** danno ad area con calo verso il bordo (100% al centro, 50% al bordo) */
  aoe(center: THREE.Vector3, radius: number, dmg: number, push: number, lift: number) {
    for (const t of this.targets()) {
      const c = t.pos.clone().add(new THREE.Vector3(0, 0.9, 0));
      const d = c.distanceTo(center);
      if (d > radius) continue;
      const amount = Math.round(dmg * (1 - 0.5 * (d / radius)));
      const dir = c.clone().sub(center).setY(0);
      if (dir.lengthSq() < 1e-4) dir.set(0, 0, 1);
      dir.normalize().multiplyScalar(push);
      t.apply(amount, [+dir.x.toFixed(2), lift, +dir.z.toFixed(2)]);
      this.onDealt(c, amount);
    }
  }

  /** riproduce un'abilità; owned = lanciata da noi (allora applica i danni) */
  play(m: AbilityMsg, owned: boolean) {
    const p = new THREE.Vector3(...m.p);
    switch (m.k) {
      case 'wall': return this.wall(p, m.y ?? 0);
      case 'slam': {
        const A = ABILITY.slam;
        shockwave(this.scene, this.tw, p, A.radius, 0x7be05a);
        shockwave(this.scene, this.tw, p, A.radius * 0.7, PALETTE.sand, 0.35);
        this.fx.impact(p.clone().setY(p.y + 0.2), PALETTE.stoneDark, 20);
        if (owned) this.aoe(p, A.radius, A.damage, A.push, A.lift);
        return;
      }
      case 'rockfall': return this.rockfall(p, owned);
      case 'wings': {
        shockwave(this.scene, this.tw, p, 2.5, 0xff8a3c, 0.3);
        this.fx.impact(p, 0xff5a2a, 18);
        this.fx.impact(p, 0xffd26a, 10);
        return;
      }
      case 'nova': return this.nova(p, owned);
    }
  }

  private wall(p: THREE.Vector3, yaw: number) {
    const A = ABILITY.wall;
    const alongX = Math.abs(Math.sin(yaw)) < 0.5; // muro perpendicolare alla direzione di sguardo
    const w = alongX ? A.w : A.d, d = alongX ? A.d : A.w;
    const mesh = part(new THREE.BoxGeometry(w, A.h, d), PALETTE.stoneDark, 0.05);
    const top = part(new THREE.BoxGeometry(w + 0.2, 0.3, d + 0.2), 0x6c7f5a, 0.03);
    top.position.y = A.h / 2;
    mesh.add(top);
    mesh.position.set(p.x, p.y - A.h / 2, p.z);
    this.scene.add(mesh);
    const box = new THREE.Box3(new THREE.Vector3(p.x - w / 2, p.y, p.z - d / 2), new THREE.Vector3(p.x + w / 2, p.y + A.h, p.z + d / 2));
    this.arena.colliders.push(box);
    this.arena.solids.push(mesh);
    this.fx.impact(p, PALETTE.stoneDark, 16);
    shockwave(this.scene, this.tw, p, 3, PALETTE.sand, 0.3);
    this.tw.add(0.25, (k) => (mesh.position.y = p.y - A.h / 2 + A.h * k));
    this.tw.add(A.duration, () => {}, () => {
      this.arena.colliders.splice(this.arena.colliders.indexOf(box), 1);
      this.arena.solids.splice(this.arena.solids.indexOf(mesh), 1);
      this.fx.impact(mesh.position, PALETTE.stoneDark, 20);
      this.tw.add(0.3, (k) => (mesh.position.y = p.y + A.h / 2 - A.h * k), () => this.scene.remove(mesh));
    });
  }

  private rockfall(p: THREE.Vector3, owned: boolean) {
    const A = ABILITY.rockfall;
    warning(this.scene, this.tw, p, A.radius, 0x7be05a, A.delay);
    const rock = part(new THREE.DodecahedronGeometry(2.2), PALETTE.stoneDark, 0.08);
    const moss = part(new THREE.DodecahedronGeometry(1.2), 0x6c7f5a, 0.04);
    moss.position.set(0.8, 1.2, 0.3);
    rock.add(moss);
    this.scene.add(rock);
    this.tw.add(A.delay, (k) => {
      rock.position.set(p.x, p.y + 2 + 28 * (1 - k * k), p.z);
      rock.rotation.set(k * 4, k * 3, 0);
    }, () => {
      explosion(this.scene, this.tw, this.fx, p.clone().setY(p.y + 1), A.radius, 0xb59a74);
      shockwave(this.scene, this.tw, p, A.radius + 2, 0x7be05a, 0.5);
      if (owned) this.aoe(p, A.radius, A.damage, 7, 10);
      this.tw.add(0.6, (k) => rock.scale.setScalar(1 - k), () => this.scene.remove(rock));
    });
  }

  private nova(p: THREE.Vector3, owned: boolean) {
    const A = ABILITY.nova;
    const c = p.clone().setY(p.y + A.rise);
    const core = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshBasicMaterial({ color: 0xffd26a }));
    const halo = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshBasicMaterial({ color: 0xff5a2a, transparent: true, opacity: 0.4 }));
    core.add(halo);
    core.position.copy(c);
    this.scene.add(core);
    warning(this.scene, this.tw, p, A.radius, 0xff5a2a, A.delay);
    this.tw.add(A.delay, (k) => {
      core.scale.setScalar(0.25 + k * 0.6);
      halo.scale.setScalar(1.5 + Math.sin(k * 30) * 0.2);
    }, () => {
      this.scene.remove(core);
      explosion(this.scene, this.tw, this.fx, c, A.radius, 0xff7a2a);
      shockwave(this.scene, this.tw, p, A.radius + 2, 0xffd26a, 0.5);
      if (owned) this.aoe(c, A.radius + 1, A.damage, 10, 9);
    });
  }
}
