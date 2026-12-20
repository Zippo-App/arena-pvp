import * as THREE from 'three';
import { createHero, type HeroAvatar } from './character';
import { Body, collide, GRAVITY, pointBlocked } from './physics';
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
  private dashSpeed = 0;
  /** stato dello scatto in corso (lettera mostrata anche agli altri) */
  private dashFlag = '';
  aiming = 0;
  dead = false;
  /** secondi di invulnerabilità dopo il respawn */
  protection = 0;
  /** secondi senza gravità (lanciafiamme in aria, meteora) */
  floatT = 0;
  /** secondi in cui non può muoversi (lanciafiamme) */
  rootT = 0;
  /** ricariche delle abilità in secondi */
  cdE = 0;
  cdR = 0;
  cdF = 0;
  /** secondi di Metal Skin (danni dimezzati) */
  armorT = 0;
  /** secondi di Conduit (più veloce e più danni) */
  conduitT = 0;
  /** secondi di Healing Water e vita al secondo */
  healT = 0;
  healRate = 0;
  /** secondi di rallentamento */
  slowT = 0;
  /** meteora in corso: impostata e gestita dal gioco */
  meteor = false;
  /** posizioni recenti, per lo "Shadow Recall" */
  history: { t: number; p: THREE.Vector3 }[] = [];
  /** carica dell'ultimate, da 0 a 1 */
  ult = 0;
  /** hitbox usata dai colpi (estetici) degli altri giocatori */
  hitbox = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1.9, 8), new THREE.MeshBasicMaterial({ visible: false }));
  /** chiamata quando inizia una schivata (per gli effetti e i messaggi) */
  onDodge: (kind: string, from: THREE.Vector3, to?: THREE.Vector3) => void = () => {};

  constructor(heroIndex: number) {
    this.hero = HEROES[heroIndex];
    this.hp = this.hero.hp;
    this.model = createHero(this.hero.look);
    this.hitbox.position.y = 0.95;
    this.model.root.add(this.hitbox);
  }

  get maxHp() { return this.hero.hp; }

  /** non può essere colpito (sotto terra o dissolto nel fumo) */
  get untargetable() { return this.dashFlag === 'd' || this.dashFlag === 'v'; }

  /** stati visibili anche agli altri giocatori: vedi AnimatedHero.setStatus */
  get flags() {
    let f = this.dashFlag;
    if (this.armorT > 0) f += 'a';
    if (this.conduitT > 0) f += 'c';
    if (this.healT > 0) f += 'w';
    if (this.meteor) f += 'm';
    return f;
  }

  /** moltiplicatore dei danni (Conduit) */
  get damageMul() { return this.conduitT > 0 ? 1.25 : 1; }

  /** applica danno e spinta; restituisce true se il colpo ha ucciso */
  takeDamage(n: number, kb?: [number, number, number], slow?: number) {
    if (this.dead || this.protection > 0 || this.untargetable) return false;
    if (this.armorT > 0) n = Math.round(n * 0.5);
    if (slow) this.slowT = Math.max(this.slowT, slow);
    this.hp = Math.max(0, this.hp - n);
    if (kb && this.rootT <= 0) {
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
    this.dodgeT = 0;
    this.dashFlag = '';
    this.floatT = 0;
    this.rootT = 0;
    this.armorT = 0;
    this.conduitT = 0;
    this.healT = 0;
    this.slowT = 0;
    this.meteor = false;
    this.history = [];
    this.model.root.visible = true;
    this.model.setStatus('');
    this.model.root.rotation.y = yaw + Math.PI;
  }

  /** scatto generico usato da schivate e abilità */
  dash(dir: THREE.Vector3, speed: number, time: number, flag = '') {
    this.dodgeT = time;
    this.dashSpeed = speed;
    this.dashFlag = flag;
    this.dodgeDir.copy(dir).setY(0).normalize();
  }

  /** schivata dell'eroe nella direzione indicata (se pronta) */
  dodge(dir: THREE.Vector3, colliders: THREE.Box3[]) {
    if (this.dodgeCd > 0 || this.dead || this.rootT > 0 || this.meteor) return false;
    const d = this.hero.dodge;
    this.dodgeCd = d.cd;
    const from = this.body.pos.clone();
    if (d.kind === 'volt') {
      // lampo: appare subito alla fine dello scatto, senza attraversare i muri
      const flat = dir.clone().setY(0).normalize();
      const to = from.clone();
      for (let k = 0; k < 9; k += 0.3) {
        const next = to.clone().addScaledVector(flat, 0.3);
        if (pointBlocked(next.clone().setY(next.y + 1), colliders) || pointBlocked(next.clone().setY(next.y + 0.5), colliders)) break;
        to.copy(next);
      }
      this.body.pos.copy(to);
      this.body.vel.set(0, Math.max(this.body.vel.y, 0), 0);
      this.onDodge('volt', from, to);
      return true;
    }
    const flag = { dig: 'd', rocket: 'r', breath: 'b', skate: 's', soul: 'v' }[d.kind];
    this.dash(dir, d.speed, d.time, flag);
    this.onDodge(d.kind, from);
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
    this.conduitT = Math.max(0, this.conduitT - dt);
    this.slowT = Math.max(0, this.slowT - dt);
    this.rootT = Math.max(0, this.rootT - dt);
    if (this.healT > 0 && !this.dead) { this.healT -= dt; this.heal(this.healRate * dt); }
    const now = performance.now();
    if (!this.dead && (this.history.length === 0 || now - this.history[this.history.length - 1].t > 100)) {
      this.history.push({ t: now, p: this.body.pos.clone() });
      while (this.history.length > 0 && now - this.history[0].t > 2100) this.history.shift();
    }
    this.dodgeCd = Math.max(0, this.dodgeCd - dt);
    this.floatT = Math.max(0, this.floatT - dt);
    if (this.dead) {
      this.model.setStatus('');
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

    if (input.locked && (input.hit('ShiftLeft') || input.hit('ShiftRight'))) this.dodge(wish.lengthSq() > 0 ? wish : fwd, colliders);

    if (this.meteor) {
      // la meteora la muove il gioco
    } else if (this.rootT > 0) {
      // fermo sul posto, anche sospeso in aria
      b.vel.set(0, b.grounded ? b.vel.y : 0, 0);
      if (!b.grounded) b.vel.y = 0;
      else b.vel.y -= GRAVITY * dt;
    } else if (this.dodgeT > 0) {
      this.dodgeT -= dt;
      b.vel.x = this.dodgeDir.x * this.dashSpeed;
      b.vel.z = this.dodgeDir.z * this.dashSpeed;
      // il vento la porta: niente caduta; sotto terra resta al suolo
      if (this.dashFlag === 'b') b.vel.y = Math.max(b.vel.y, 0.5);
      else b.vel.y = Math.max(b.vel.y, 0) - (this.dashFlag === 'd' ? GRAVITY * dt : 0);
      if (this.dodgeT <= 0) this.dashFlag = '';
    } else {
      const target = wish.multiplyScalar(h.speed * (this.slowT > 0 ? 0.55 : 1) * (this.conduitT > 0 ? 1.25 : 1));
      const k = b.grounded ? 1 : this.floatT > 0 ? 0.8 : 0.35;
      const a = 1 - Math.exp(-14 * k * dt);
      b.vel.x += (target.x - b.vel.x) * a;
      b.vel.z += (target.z - b.vel.z) * a;
      if (input.locked && input.hit('Space') && b.grounded) b.vel.y = h.jump;
      const g = this.floatT > 0 && b.vel.y < 0 ? GRAVITY * 0.15 : GRAVITY;
      b.vel.y -= g * dt;
    }

    b.pos.addScaledVector(b.vel, dt);
    collide(b, colliders);

    // il personaggio guarda sempre nella direzione della mira (come negli hero shooter)
    this.model.root.position.copy(b.pos);
    this.model.root.rotation.y = yaw + Math.PI; // il modello è costruito guardando verso +Z
    this.model.setStatus(this.flags);
    this.aiming = input.fire ? 1 : Math.max(0, this.aiming - dt * 2.5);
    const hs = Math.hypot(b.vel.x, b.vel.z);
    this.model.animate(dt, hs, b.grounded, Math.min(this.aiming * 2, 1), pitch, b.vel.dot(fwd), b.vel.dot(right));
  }
}
