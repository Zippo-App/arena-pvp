import * as THREE from 'three';
import { fxGeo } from './fxmodels';
import { fireMaterial, windMaterial, waterMaterial, bubbleMaterial } from './firefx';
import { part, toon } from './toon';
import { PALETTE } from './arena';
import { Effects } from './fx';
import type { ShotDef } from './heroes';

/** colpo alla testa: danno ×1.25 */
export const HEADSHOT_BONUS = 1.25;
const HEAD_RADIUS = 0.2;

/** Manichino da allenamento: bersaglio con vita che si rialza dopo qualche secondo. */
export class Dummy {
  root = new THREE.Group();
  hitbox: THREE.Mesh;
  hp = 1000;
  readonly maxHp = 1000;
  private bar: THREE.Mesh;
  private barBg: THREE.Mesh;
  private dead = 0;
  private flash = 0;
  private body: THREE.Mesh;
  private t = Math.random() * 10;

  constructor(public home: THREE.Vector3, public moves = 0) {
    const post = part(new THREE.CylinderGeometry(0.08, 0.08, 1.0, 8), PALETTE.woodDark, 0.02);
    post.position.y = 0.5;
    this.body = part(new THREE.CapsuleGeometry(0.38, 0.6, 6, 12), 0xd8b77a);
    this.body.position.y = 1.35;
    const head = part(new THREE.SphereGeometry(0.26, 12, 10), 0xd8b77a);
    head.position.y = 2.05;
    const target = new THREE.Mesh(new THREE.CircleGeometry(0.2, 20), toon(0xc8432f));
    target.position.set(0, 1.4, 0.34);
    const beam = part(new THREE.BoxGeometry(1.3, 0.12, 0.12), PALETTE.woodDark, 0.02);
    beam.position.y = 1.55;
    this.root.add(post, this.body, head, target, beam);

    // hitbox invisibile, più semplice da colpire con i raggi
    this.hitbox = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 2.3, 8), new THREE.MeshBasicMaterial({ visible: false }));
    this.hitbox.position.y = 1.15;
    this.hitbox.userData.dummy = this;
    this.hitbox.userData.head = (out: THREE.Vector3) => out.set(0, 2.05, 0).applyMatrix4(this.root.matrixWorld);
    this.root.add(this.hitbox);

    this.barBg = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.12), new THREE.MeshBasicMaterial({ color: 0x1b1418, depthTest: false }));
    this.bar = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.08), new THREE.MeshBasicMaterial({ color: 0xff6a4a, depthTest: false }));
    this.barBg.position.y = this.bar.position.y = 2.6;
    this.barBg.renderOrder = 10; this.bar.renderOrder = 11;
    this.root.add(this.barBg, this.bar);
    this.root.position.copy(home);
  }

  /** nell'anteprima i manichini non muoiono mai */
  immortal = false;

  get alive() { return this.dead <= 0; }

  damage(n: number) {
    if (!this.alive) return false;
    this.hp = Math.max(0, this.hp - n);
    this.flash = 0.1;
    if (this.immortal && this.hp === 0) this.hp = this.maxHp;
    if (this.hp === 0) this.dead = 3;
    return this.hp === 0;
  }

  update(dt: number, cam: THREE.Camera) {
    this.t += dt;
    if (this.moves) this.root.position.x = this.home.x + Math.sin(this.t * 0.9) * this.moves;

    if (this.dead > 0) {
      this.dead -= dt;
      this.root.rotation.x = Math.min(this.root.rotation.x + dt * 6, Math.PI / 2);
      if (this.dead <= 0) { this.hp = this.maxHp; this.root.rotation.x = 0; }
    }
    const mat = this.body.material as THREE.MeshToonMaterial;
    this.flash -= dt;
    mat.emissive.setHex(this.flash > 0 ? 0xffffff : 0x000000);

    const k = this.hp / this.maxHp;
    this.bar.scale.x = Math.max(k, 0.001);
    this.bar.position.x = -(1 - k) * 0.48;
    this.bar.visible = this.barBg.visible = this.alive;
    // le barre guardano sempre la telecamera
    const q = this.root.quaternion.clone().invert().multiply(cam.quaternion);
    this.barBg.quaternion.copy(q);
    this.bar.quaternion.copy(q);
  }
}

interface Projectile { mesh: THREE.Mesh; dir: THREE.Vector3; life: number; age: number; owned: boolean; def: ShotDef; dmg: number; spin: number }

export interface HitEvent { point: THREE.Vector3; damage: number; kill: boolean; remoteId?: string; slow?: number; head?: boolean }

/**
 * Colpi a proiettile. I colpi "nostri" (owned) fanno danno; quelli degli altri
 * giocatori sono solo estetici, perché il danno lo calcola chi spara.
 */
export class Projectiles {
  private list: Projectile[] = [];
  private ray = new THREE.Raycaster();
  private geo = new THREE.SphereGeometry(1, 10, 8);
  private tmp = new THREE.Vector3();
  /** chiamata quando un colpo esplosivo esplode (per tutti, owned indica se è nostro) */
  onExplode: (p: THREE.Vector3, def: ShotDef, owned: boolean) => void = () => {};

  private fireGeo = new THREE.SphereGeometry(1, 16, 12).rotateX(Math.PI / 2);
  private wispFire = fireMaterial({ speed: -5, scale: [5, 2.5], fadeEnd: 0.6, fadeStart: 0.05 });
  private waterWhip = waterMaterial({ speed: -5, scale: [5, 4], fadeEnd: 0.6, fadeStart: 0.15, opacity: 0.9, twist: 1.5 });
  private bubbleMat = bubbleMaterial(0x7fd4ff);
  private windStreak = windMaterial({ speed: -6, scale: [5, 4], fadeEnd: 0.7, fadeStart: 0.2, opacity: 0.6 });
  private orbFire = fireMaterial({ speed: -3.5, scale: [7, 3], fadeEnd: 0.5, fadeStart: 0.1 });

  constructor(private scene: THREE.Scene, private fx: Effects) {}

  /** quanti colpi nostri di questo tipo sono ancora in volo */
  countOwned(def: ShotDef) { return this.list.filter((p) => p.owned && p.def === def).length; }

  fire(from: THREE.Vector3, to: THREE.Vector3, def: ShotDef, owned = true, dmgMul = 1) {
    const dir = to.clone().sub(from).normalize();
    const light = new THREE.Color(def.color).lerp(new THREE.Color(0xffffff), 0.55).getHex();
    let mesh: THREE.Mesh;
    let glowOpacity = 0.4;
    switch (def.shape) {
      case 'rock':
        // la stessa roccia scolpita che Oren colpisce col pugno (raggio 0,32 m)
        mesh = new THREE.Mesh(fxGeo('Rock'), toon(0x8a7458));
        mesh.scale.setScalar((def.size * 1.1) / 0.32);
        glowOpacity = 0;
        break;
      case 'bubble':
        mesh = new THREE.Mesh(this.geo, this.bubbleMat);
        mesh.scale.setScalar(def.size);
        glowOpacity = 0.25;
        break;
      case 'streak':
        mesh = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ color: light }));
        mesh.scale.set(def.size * 0.6, def.size * 0.6, def.size * 3);
        break;
      default:
        mesh = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ color: light }));
        mesh.scale.setScalar(def.size);
    }
    mesh.position.copy(from);
    mesh.lookAt(from.clone().add(dir));
    const glow = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ color: def.color, transparent: true, opacity: glowOpacity, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.scale.setScalar(1.9);
    glow.visible = glowOpacity > 0;
    mesh.add(glow);
    if (def.shape === 'bubble') {
      const hl = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ color: 0xffffff }));
      hl.scale.setScalar(0.22);
      hl.position.set(0.4, 0.4, 0.3);
      mesh.add(hl);
    }
    if (def.el === 'fire' && (def.shape === 'wisp' || def.shape === 'orb')) {
      // fuoco vivo attorno al colpo: una lingua di fiamma che si allunga dietro (il colpo guarda in avanti lungo +Z)
      const tail = new THREE.Mesh(this.fireGeo, def.shape === 'wisp' ? this.wispFire : this.orbFire);
      if (def.shape === 'wisp') tail.scale.set(1.3, 1.3, 3.2);
      else tail.scale.set(1.15, 1.15, 1.9);
      tail.userData.full = tail.scale.z;
      tail.userData.shift = def.shape === 'wisp' ? 0 : 1.35;
      mesh.add(tail);
      mesh.userData.tail = tail;
    }
    if (def.el === 'water' && def.shape === 'streak') {
      // frusta d'acqua: una lingua d'acqua che parte dalla mano e si allunga dietro il colpo
      const tail = new THREE.Mesh(this.fireGeo, this.waterWhip);
      tail.scale.set(2.2, 2.2, 6);
      tail.userData.full = 6;
      tail.userData.shift = 0;
      mesh.add(tail);
      mesh.userData.tail = tail;
    }
    if (def.el === 'air' && def.shape === 'streak') {
      // getto d'aria: una scia di vento che si allunga dietro il colpo
      const tail = new THREE.Mesh(this.fireGeo, this.windStreak);
      tail.scale.set(1.6, 1.6, 7);
      tail.userData.full = 7;
      tail.userData.shift = 0;
      mesh.add(tail);
      mesh.userData.tail = tail;
    }
    this.scene.add(mesh);
    this.fx.burst(def.el, from, 0.25);
    this.list.push({ mesh, dir, life: def.life ?? 2.5, age: 0, owned, def, dmg: Math.round(def.damage * dmgMul), spin: (Math.random() - 0.5) * 20 });
    this.growTail(mesh, 0);
  }

  /**
   * la coda (fuoco o vento) parte dalla mano e si allunga man mano che il colpo avanza:
   * non è mai più lunga della strada fatta, così non spunta dietro il personaggio
   */
  private growTail(mesh: THREE.Object3D, travelled: number) {
    const tail = mesh.userData.tail as THREE.Mesh | undefined;
    if (!tail) return;
    const local = travelled / Math.max(mesh.scale.z, 1e-3);
    const sz = Math.max(0.05, Math.min(tail.userData.full, local / 2 + tail.userData.shift));
    tail.scale.z = sz;
    tail.position.z = -sz + tail.userData.shift;
  }

  /** targets: hitbox di manichini e giocatori; ignore: la nostra hitbox (per i nostri colpi) */
  update(dt: number, solids: THREE.Object3D[], targets: THREE.Object3D[], onHit: (e: HitEvent) => void, ignore?: THREE.Object3D) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      p.age += dt;
      this.growTail(p.mesh, p.def.speed * p.age);
      // le fiammelle inseguono un po' il bersaglio più vicino davanti a loro
      if (p.def.homing && p.age < p.def.homing.time) {
        let best: THREE.Vector3 | null = null, bestD = 30;
        for (const t of targets) {
          if (t === ignore && p.owned) continue;
          const tp = t.getWorldPosition(this.tmp).clone();
          const d = tp.clone().sub(p.mesh.position);
          const len = d.length();
          if (len < bestD && d.normalize().dot(p.dir) > 0.6) { best = tp; bestD = len; }
        }
        if (best) {
          const want = best.sub(p.mesh.position).normalize();
          p.dir.lerp(want, Math.min(1, p.def.homing.turn * dt)).normalize();
        }
      }
      const step = p.def.speed * dt;
      this.ray.set(p.mesh.position, p.dir);
      this.ray.far = step + p.def.size * 0.5;
      const hit = this.ray.intersectObjects([...solids, ...targets], false).find((h) => !(p.owned && h.object === ignore));
      p.life -= dt;
      if (hit) {
        const dummy = hit.object.userData.dummy as Dummy | undefined;
        const remoteId = hit.object.userData.remoteId as string | undefined;
        const s = Math.min(1.6, 0.5 + p.def.size * 2.5);
        // colpo alla testa: la traiettoria passa vicino al centro della testa -> +25% di danno
        const headFn = hit.object.userData.head as ((out: THREE.Vector3) => THREE.Vector3) | undefined;
        const head = !!headFn && this.passesNear(p.mesh.position, p.dir, headFn(this.headTmp), HEAD_RADIUS);
        const dmg = head ? Math.round(p.dmg * HEADSHOT_BONUS) : p.dmg;
        const extra = { slow: p.def.slow, head };
        if (p.owned && dummy && dummy.alive) {
          const kill = dummy.damage(dmg);
          onHit({ point: hit.point.clone(), damage: dmg, kill, ...extra });
          this.fx.impact(hit.point, 0xfff1b0, 8);
        } else if (p.owned && remoteId) {
          onHit({ point: hit.point.clone(), damage: dmg, kill: false, remoteId, ...extra });
          this.fx.impact(hit.point, 0xfff1b0, 8);
        }
        this.fx.burst(p.def.el, hit.point, s);
        if (p.def.size >= 0.3 && !p.def.aoe) this.fx.flash(hit.point.clone().addScaledVector(p.dir, -0.5), p.def.color, 12 + p.def.size * 30, 0.18);
        if (p.def.aoe) this.onExplode(hit.point.clone().addScaledVector(p.dir, -0.3), p.def, p.owned);
        this.remove(i);
      } else if (p.life <= 0) {
        if (p.def.aoe) this.onExplode(p.mesh.position.clone(), p.def, p.owned);
        else if (p.def.life) this.fx.burst(p.def.el, p.mesh.position, 0.4);
        this.remove(i);
      } else {
        p.mesh.position.addScaledVector(p.dir, step);
        if (p.def.homing) p.mesh.lookAt(p.mesh.position.clone().add(p.dir));
        this.fx.trail(p.def.el, p.mesh.position, p.dir, p.def.size, dt);
        if (p.def.shape === 'rock') p.mesh.rotation.x += dt * 12;
        if (p.def.shape === 'bubble') p.mesh.scale.setScalar(p.def.size * (1 + Math.sin(p.age * 25) * 0.08));
        if (p.def.shape === 'wisp') p.mesh.scale.setScalar(p.def.size * (1 + Math.sin(p.age * 40 + p.spin) * 0.25));
      }
    }
  }

  private headTmp = new THREE.Vector3();
  /** la retta (origine o, direzione d) passa entro r dal punto c? */
  private passesNear(o: THREE.Vector3, d: THREE.Vector3, c: THREE.Vector3, r: number) {
    const v = c.clone().sub(o);
    const along = Math.max(0, v.dot(d));
    return v.addScaledVector(d, -along).length() <= r;
  }

  private remove(i: number) {
    const p = this.list[i];
    this.scene.remove(p.mesh);
    (p.mesh.material as THREE.Material).dispose();
    for (const c of p.mesh.children) ((c as THREE.Mesh).material as THREE.Material).dispose();
    this.list.splice(i, 1);
  }
}
