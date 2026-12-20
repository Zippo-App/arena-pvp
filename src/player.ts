import * as THREE from 'three';
import { createHero, type HeroAvatar } from './character';
import { Body, collide, GRAVITY } from './physics';
import { Input } from './input';
import { HEROES, type HeroDef, ULT_PER_SECOND } from './heroes';

export class Player {
  body: Body = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), radius: 0.45, height: 1.85, grounded: false };
  model: HeroAvatar;
  hero: HeroDef;
  hp: number;
  dodgeCd = 0;
  private dodgeT = 0;
  private dodgeDir = new THREE.Vector3();
  aiming = 0;
  dead = false;
  /** secondi di invulnerabilità dopo il respawn */
  protection = 0;
  /** secondi di gravità ridotta (ali di fiamma, supernova) */
  floatT = 0;
  /** ricariche delle abilità in secondi */
  cdE = 0;
  cdR = 0;
  cdF = 0;
  /** secondi di pelle di pietra (danni ridotti) */
  armorT = 0;
  /** secondi di rallentamento */
  slowT = 0;
  private jumps = 0;
  /** secondi di invisibilità (velo d'ombra) */
  veilT = 0;
  /** posizioni recenti, per il "Ritorno" di Eclissi */
  history: { t: number; p: THREE.Vector3 }[] = [];
  /** carica dell'ultimate, da 0 a 1 */
  ult = 0;
  /** hitbox usata dai colpi (estetici) degli altri giocatori */
  hitbox = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1.9, 8), new THREE.MeshBasicMaterial({ visible: false }));

  constructor(heroIndex: number) {
    this.hero = HEROES[heroIndex];
    this.hp = this.hero.hp;
    this.model = createHero(this.hero.look);
    this.hitbox.position.y = 0.95;
    this.model.root.add(this.hitbox);
  }

  get maxHp() { return this.hero.hp; }

  /** applica danno e spinta; restituisce true se il colpo ha ucciso */
  takeDamage(n: number, kb?: [number, number, number], slow?: number) {
    if (this.dead || this.protection > 0) return false;
    if (this.armorT > 0) n = Math.round(n * 0.4);
    if (slow) this.slowT = Math.max(this.slowT, slow);
    this.hp = Math.max(0, this.hp - n);
    if (kb) {
      this.body.vel.x += kb[0];
      this.body.vel.y = Math.max(this.body.vel.y, 0) + kb[1];
      this.body.vel.z += kb[2];
      this.body.grounded = false;
    }
    if (this.hp === 0) this.dead = true;
    else if (n > 0) this.model.playOnce('hit');
    return this.dead;
  }

  respawn(at: THREE.Vector3, yaw: number) {
    this.body.pos.copy(at);
    this.body.vel.set(0, 0, 0);
    this.hp = this.maxHp;
    this.dead = false;
    this.protection = 1.5;
    this.dodgeCd = 0;
    this.floatT = 0;
    this.armorT = 0;
    this.slowT = 0;
    this.veilT = 0;
    this.history = [];
    this.model.root.visible = true;
    this.model.root.rotation.y = yaw + Math.PI;
  }

  /** schivata nella direzione indicata (se pronta) */
  dodge(dir: THREE.Vector3) {
    if (this.dodgeCd > 0 || this.dead) return false;
    this.dodgeT = this.hero.dodge.time;
    this.dodgeCd = this.hero.dodge.cd;
    this.dodgeDir.copy(dir).setY(0).normalize();
    return true;
  }

  heal(n: number) {
    if (this.dead) return;
    this.hp = Math.min(this.maxHp, this.hp + n);
  }

  update(dt: number, input: Input, yaw: number, pitch: number, colliders: THREE.Box3[]) {
    const b = this.body;
    const h = this.hero;
    this.protection = Math.max(0, this.protection - dt);
    this.cdE = Math.max(0, this.cdE - dt);
    this.cdR = Math.max(0, this.cdR - dt);
    this.cdF = Math.max(0, this.cdF - dt);
    this.armorT = Math.max(0, this.armorT - dt);
    this.slowT = Math.max(0, this.slowT - dt);
    this.veilT = Math.max(0, this.veilT - dt);
    this.model.setGhost(this.veilT > 0);
    const now = performance.now();
    if (!this.dead && (this.history.length === 0 || now - this.history[this.history.length - 1].t > 100)) {
      this.history.push({ t: now, p: this.body.pos.clone() });
      while (this.history.length > 0 && now - this.history[0].t > 3100) this.history.shift();
    }
    this.dodgeCd = Math.max(0, this.dodgeCd - dt);
    this.floatT = Math.max(0, this.floatT - dt);
    if (this.dead) {
      this.model.animate(dt, 0, true, 0, pitch, 0, 0, true);
      return;
    }
    this.ult = Math.min(1, this.ult + ULT_PER_SECOND * dt);

    const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const wish = new THREE.Vector3();
    if (input.locked) {
      if (input.down('KeyW')) wish.add(fwd);
      if (input.down('KeyS')) wish.sub(fwd);
      if (input.down('KeyD')) wish.add(right);
      if (input.down('KeyA')) wish.sub(right);
    }
    if (wish.lengthSq() > 0) wish.normalize();

    if (input.locked && (input.hit('ShiftLeft') || input.hit('ShiftRight'))) this.dodge(wish.lengthSq() > 0 ? wish : fwd);

    if (this.dodgeT > 0) {
      this.dodgeT -= dt;
      b.vel.x = this.dodgeDir.x * h.dodge.speed;
      b.vel.z = this.dodgeDir.z * h.dodge.speed;
      b.vel.y = Math.max(b.vel.y, 0);
    } else {
      const target = wish.multiplyScalar(h.speed * (this.slowT > 0 ? 0.55 : 1));
      const k = b.grounded ? 1 : this.floatT > 0 ? 0.8 : 0.35;
      const a = 1 - Math.exp(-14 * k * dt);
      b.vel.x += (target.x - b.vel.x) * a;
      b.vel.z += (target.z - b.vel.z) * a;
      if (b.grounded) this.jumps = 0;
      if (input.locked && input.hit('Space') && (b.grounded || (h.doubleJump && this.jumps < 2))) {
        b.vel.y = h.jump;
        this.jumps = b.grounded ? 1 : 2;
      }
      const g = this.floatT > 0 && b.vel.y < 0 ? GRAVITY * 0.15 : GRAVITY;
      b.vel.y -= g * dt;
    }

    b.pos.addScaledVector(b.vel, dt);
    collide(b, colliders);

    // il personaggio guarda sempre nella direzione della mira (come negli hero shooter)
    this.model.root.position.copy(b.pos);
    this.model.root.rotation.y = yaw + Math.PI; // il modello è costruito guardando verso +Z
    this.aiming = input.fire ? 1 : Math.max(0, this.aiming - dt * 2.5);
    const hs = Math.hypot(b.vel.x, b.vel.z);
    this.model.animate(dt, hs, b.grounded, Math.min(this.aiming * 2, 1), pitch, b.vel.dot(fwd), b.vel.dot(right));
  }
}
