import * as THREE from 'three';
import { part, toon } from './toon';
import { PALETTE } from './arena';
import { Effects } from './fx';
import type { ShotDef } from './heroes';

/** Manichino da allenamento: bersaglio con vita che si rialza dopo qualche secondo. */
export class Dummy {
  root = new THREE.Group();
  hitbox: THREE.Mesh;
  hp = 150;
  readonly maxHp = 150;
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

interface Projectile { mesh: THREE.Mesh; dir: THREE.Vector3; life: number; owned: boolean; def: ShotDef }

export interface HitEvent { point: THREE.Vector3; damage: number; kill: boolean; remoteId?: string }

/**
 * Colpi a proiettile. I colpi "nostri" (owned) fanno danno; quelli degli altri
 * giocatori sono solo estetici, perché il danno lo calcola chi spara.
 */
export class Projectiles {
  private list: Projectile[] = [];
  private ray = new THREE.Raycaster();
  private geo = new THREE.SphereGeometry(1, 10, 8);
  private rock = new THREE.DodecahedronGeometry(1.1, 0);
  /** chiamata quando un colpo esplosivo esplode (per tutti, owned indica se è nostro) */
  onExplode: (p: THREE.Vector3, def: ShotDef, owned: boolean) => void = () => {};

  constructor(private scene: THREE.Scene, private fx: Effects) {}

  fire(from: THREE.Vector3, to: THREE.Vector3, def: ShotDef, owned = true) {
    // la roccia è un sasso vero, gli altri sono nuclei luminosi
    const core = def.el === 'earth' ? 0x8a7458 : new THREE.Color(def.color).lerp(new THREE.Color(0xffffff), 0.55).getHex();
    const mesh = def.el === 'earth' ? new THREE.Mesh(this.rock, toon(core)) : new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ color: core }));
    mesh.scale.setScalar(def.size);
    if (def.el === 'air') mesh.scale.set(def.size * 0.6, def.size * 0.6, def.size * 2.5);
    mesh.lookAt(mesh.position.clone().add(to.clone().sub(from)));
    mesh.position.copy(from);
    const glow = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ color: def.color, transparent: true, opacity: def.el === 'earth' ? 0 : 0.4, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.scale.setScalar(1.9);
    mesh.add(glow);
    this.scene.add(mesh);
    this.fx.burst(def.el, from, 0.25);
    this.list.push({ mesh, dir: to.clone().sub(from).normalize(), life: 2.5, owned, def });
  }

  /** targets: hitbox di manichini e giocatori; ignore: la nostra hitbox (per i nostri colpi) */
  update(dt: number, solids: THREE.Object3D[], targets: THREE.Object3D[], onHit: (e: HitEvent) => void, ignore?: THREE.Object3D) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      const step = p.def.speed * dt;
      this.ray.set(p.mesh.position, p.dir);
      this.ray.far = step + p.def.size * 0.5;
      const hit = this.ray.intersectObjects([...solids, ...targets], false).find((h) => !(p.owned && h.object === ignore));
      p.life -= dt;
      if (hit) {
        const dummy = hit.object.userData.dummy as Dummy | undefined;
        const remoteId = hit.object.userData.remoteId as string | undefined;
        const s = Math.min(1.6, 0.5 + p.def.size * 2.5);
        if (p.owned && dummy && dummy.alive) {
          const kill = dummy.damage(p.def.damage);
          onHit({ point: hit.point.clone(), damage: p.def.damage, kill });
          this.fx.impact(hit.point, 0xfff1b0, 8);
        } else if (p.owned && remoteId) {
          onHit({ point: hit.point.clone(), damage: p.def.damage, kill: false, remoteId });
          this.fx.impact(hit.point, 0xfff1b0, 8);
        }
        this.fx.burst(p.def.el, hit.point, s);
        if (p.def.size >= 0.18) this.fx.flash(hit.point.clone().addScaledVector(p.dir, -0.5), p.def.color, 12 + p.def.size * 30, 0.18);
        if (p.def.aoe) this.onExplode(hit.point.clone().addScaledVector(p.dir, -0.3), p.def, p.owned);
        this.remove(i);
      } else if (p.life <= 0) {
        if (p.def.aoe) this.onExplode(p.mesh.position.clone(), p.def, p.owned);
        this.remove(i);
      } else {
        p.mesh.position.addScaledVector(p.dir, step);
        this.fx.trail(p.def.el, p.mesh.position, p.dir, p.def.size, dt);
        if (p.def.el === 'earth') p.mesh.rotation.x += dt * 12;
      }
    }
  }

  private remove(i: number) {
    const p = this.list[i];
    this.scene.remove(p.mesh);
    (p.mesh.material as THREE.Material).dispose();
    ((p.mesh.children[0] as THREE.Mesh).material as THREE.Material).dispose();
    this.list.splice(i, 1);
  }
}
