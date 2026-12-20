import * as THREE from 'three';
import { HeroModel, type HeroLook } from './character';
import { Body, collide, GRAVITY } from './physics';
import { Input } from './input';

export const PLAYER = {
  speed: 7,
  airControl: 0.35,
  jump: 9.5,
  dodgeSpeed: 22,
  dodgeTime: 0.2,
  dodgeCooldown: 2,
  maxHp: 200,
};

export class Player {
  body: Body = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), radius: 0.45, height: 1.85, grounded: false };
  model: HeroModel;
  hp = PLAYER.maxHp;
  dodgeCd = 0;
  private dodgeT = 0;
  private dodgeDir = new THREE.Vector3();
  aiming = 0;
  dead = false;
  /** secondi di invulnerabilità dopo il respawn */
  protection = 0;
  /** hitbox usata dai colpi (estetici) degli altri giocatori */
  hitbox = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1.9, 8), new THREE.MeshBasicMaterial({ visible: false }));

  constructor(spawn: THREE.Vector3, look?: HeroLook) {
    this.model = new HeroModel(look);
    this.body.pos.copy(spawn);
    this.hitbox.position.y = 0.95;
    this.model.root.add(this.hitbox);
  }

  /** applica danno; restituisce true se il colpo ha ucciso */
  takeDamage(n: number) {
    if (this.dead || this.protection > 0) return false;
    this.hp = Math.max(0, this.hp - n);
    if (this.hp === 0) { this.dead = true; this.model.root.visible = false; }
    return this.dead;
  }

  respawn(at: THREE.Vector3, yaw: number) {
    this.body.pos.copy(at);
    this.body.vel.set(0, 0, 0);
    this.hp = PLAYER.maxHp;
    this.dead = false;
    this.protection = 1.5;
    this.dodgeCd = 0;
    this.model.root.visible = true;
    this.model.root.rotation.y = yaw + Math.PI;
  }

  update(dt: number, input: Input, yaw: number, pitch: number, colliders: THREE.Box3[]) {
    const b = this.body;
    this.protection = Math.max(0, this.protection - dt);
    if (this.dead) return;
    const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const wish = new THREE.Vector3();
    if (input.down('KeyW')) wish.add(fwd);
    if (input.down('KeyS')) wish.sub(fwd);
    if (input.down('KeyD')) wish.add(right);
    if (input.down('KeyA')) wish.sub(right);
    if (wish.lengthSq() > 0) wish.normalize();

    this.dodgeCd = Math.max(0, this.dodgeCd - dt);
    if ((input.hit('ShiftLeft') || input.hit('ShiftRight')) && this.dodgeCd === 0) {
      this.dodgeT = PLAYER.dodgeTime;
      this.dodgeCd = PLAYER.dodgeCooldown;
      this.dodgeDir.copy(wish.lengthSq() > 0 ? wish : fwd);
    }

    if (this.dodgeT > 0) {
      this.dodgeT -= dt;
      b.vel.x = this.dodgeDir.x * PLAYER.dodgeSpeed;
      b.vel.z = this.dodgeDir.z * PLAYER.dodgeSpeed;
      b.vel.y = Math.max(b.vel.y, 0);
    } else {
      const target = wish.multiplyScalar(PLAYER.speed);
      const k = b.grounded ? 1 : PLAYER.airControl;
      const a = 1 - Math.exp(-14 * k * dt);
      b.vel.x += (target.x - b.vel.x) * a;
      b.vel.z += (target.z - b.vel.z) * a;
      if (b.grounded && input.hit('Space')) b.vel.y = PLAYER.jump;
      b.vel.y -= GRAVITY * dt;
    }

    b.pos.addScaledVector(b.vel, dt);
    collide(b, colliders);

    // il personaggio guarda sempre nella direzione della mira (come negli hero shooter)
    this.model.root.position.copy(b.pos);
    this.model.root.rotation.y = yaw + Math.PI; // il modello è costruito guardando verso +Z
    this.aiming = input.fire ? 1 : Math.max(0, this.aiming - dt * 2.5);
    const hs = Math.hypot(b.vel.x, b.vel.z);
    this.model.animate(dt, hs, b.grounded, Math.min(this.aiming * 2, 1), pitch);
  }
}
