import * as THREE from 'three';
import { Effects, Tweens, explosion, shockwave, warning, type Element } from './fx';
import { part } from './toon';
import { PALETTE, type Arena } from './arena';

/** Messaggio di abilità: lo ricevono tutti per vedere gli effetti; il danno lo applica solo chi la lancia. */
export interface AbilityMsg {
  k: 'wall' | 'slam' | 'rockfall' | 'wings' | 'nova' | 'stoneskin' | 'flame' | 'gust' | 'blink' | 'tornado' | 'heal' | 'wave' | 'puddle' | 'tsunami'
    | 'chain' | 'zap' | 'static' | 'storm' | 'veil' | 'backstab' | 'recall' | 'night';
  p: [number, number, number];
  /** direzione orizzontale (yaw) */
  y?: number;
  /** secondo punto (arrivo del teletrasporto) */
  t?: [number, number, number];
  /** punti colpiti (catena di fulmini, tempesta) */
  pts?: [number, number, number][];
}

/** qualcosa che può subire danni da un'area (giocatore remoto o manichino) */
export interface AoeTarget {
  pos: THREE.Vector3;
  apply: (dmg: number, kb: [number, number, number], slow?: number, blind?: number) => void;
}

export const ABILITY = {
  wall: { duration: 6, w: 5, h: 3.2, d: 0.9, dist: 3 },
  slam: { radius: 6, damage: 45, push: 9, lift: 8 },
  rockfall: { radius: 7, damage: 130, delay: 1.1, range: 45 },
  nova: { radius: 9, damage: 140, delay: 1.1, rise: 2.5 },
  stoneskin: { duration: 4, reduction: 0.6 },
  flame: { range: 7, angle: 0.55, damage: 45 },
  gust: { range: 10, angle: 0.6, damage: 15, push: 17, lift: 6 },
  blink: { dist: 9 },
  tornado: { radius: 5, duration: 4, tick: 0.4, damage: 11, lift: 7 },
  heal: { amount: 80 },
  wave: { length: 14, width: 4.5, damage: 45, push: 13, time: 0.6 },
  puddle: { radius: 4, duration: 4, tick: 0.5, damage: 6, slow: 1 },
  tsunami: { length: 26, width: 14, damage: 110, push: 18, time: 1.1, slow: 2.5 },
  chain: { range: 16, angle: 0.5, jump: 7, damage: 38, hops: 3 },
  zap: { dist: 12, width: 2.6, damage: 32 },
  static: { radius: 4, duration: 3, tick: 0.5, damage: 9, slow: 1 },
  storm: { count: 6, spread: 6, radius: 3, damage: 70, interval: 0.35, warn: 0.6 },
  veil: { duration: 3 },
  backstab: { range: 11, angle: 0.6, damage: 60 },
  recall: { seconds: 3, heal: 30 },
  night: { radius: 9, duration: 4, tick: 0.5, damage: 12, blind: 1.2 },
};

const fwdOf = (yaw: number) => new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));

export class Abilities {
  private walls: { box: THREE.Box3; mesh: THREE.Object3D }[] = [];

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

  /** danno a cono davanti a sé (orizzontale) */
  cone(origin: THREE.Vector3, yaw: number, range: number, angle: number, dmg: number, push: number, lift: number) {
    const f = fwdOf(yaw);
    for (const t of this.targets()) {
      const d = t.pos.clone().sub(origin);
      if (Math.abs(d.y) > 3) continue;
      d.y = 0;
      const len = d.length();
      if (len > range || len < 0.01) continue;
      if (d.normalize().dot(f) < Math.cos(angle)) continue;
      t.apply(dmg, [+(f.x * push).toFixed(2), lift, +(f.z * push).toFixed(2)]);
      this.onDealt(t.pos.clone().setY(t.pos.y + 1), dmg);
    }
  }

  /** danno in un rettangolo davanti a sé (onde) */
  rect(origin: THREE.Vector3, yaw: number, length: number, width: number, dmg: number, push: number, slow?: number) {
    const f = fwdOf(yaw);
    const side = new THREE.Vector3(-f.z, 0, f.x);
    for (const t of this.targets()) {
      const d = t.pos.clone().sub(origin);
      if (Math.abs(d.y) > 3) continue;
      const along = d.dot(f), across = Math.abs(d.dot(side));
      if (along < 0 || along > length || across > width / 2) continue;
      t.apply(dmg, [+(f.x * push).toFixed(2), 5, +(f.z * push).toFixed(2)], slow);
      this.onDealt(t.pos.clone().setY(t.pos.y + 1), dmg);
    }
  }

  /** effetto che dura nel tempo: ogni "tick" secondi chiama fn (solo per chi l'ha lanciato) */
  private ticking(duration: number, tick: number, owned: boolean, fn: () => void) {
    if (!owned) return;
    let next = 0;
    this.tw.add(duration, (k) => {
      const el = k * duration;
      while (el >= next && next < duration) { fn(); next += tick; }
    });
  }

  /** anello di particelle che si allarga a terra */
  private ring(p: THREE.Vector3, el: Element, n: number, speed: number, y = 0.2) {
    const dust = el === 'earth' ? 0xd8c49a : el === 'fire' ? 0x6a5048 : el === 'water' ? 0xeaf8ff : el === 'shadow' ? 0x2a1838 : 0xffffff;
    const glow = ({ earth: 0x9cff6a, fire: 0xffa040, air: 0xc8f4ff, water: 0x7fd4ff, lightning: 0xfff06a, shadow: 0xb57aff } as Record<Element, number>)[el];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.2;
      const v = new THREE.Vector3(Math.cos(a), 0.15, Math.sin(a)).multiplyScalar(speed * (0.8 + Math.random() * 0.4));
      const at = p.clone().setY(p.y + y);
      this.fx.emit({ pool: 'smoke', count: 1, pos: at, vel: v, life: [0.6, 0.9], size: [0.7, 1], grow: 2, color: dust, alpha: el === 'shadow' ? 0.6 : 0.45, drag: 3 });
      if (i % 2 === 0) this.fx.emit({ pool: 'glow', count: 1, pos: at, vel: v.multiplyScalar(1.2), life: [0.3, 0.5], size: [0.3, 0.45], color: glow, drag: 3 });
    }
  }

  /** scia di particelle lungo un segmento (teletrasporti, scatti) */
  private streak(a: THREE.Vector3, b: THREE.Vector3, el: Element) {
    const n = Math.ceil(a.distanceTo(b) * 3);
    for (let i = 0; i <= n; i++) this.fx.trail(el, a.clone().lerp(b, i / n), b.clone().sub(a).normalize(), 0.35, 0.05);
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
        this.fx.burst('earth', p.clone().setY(p.y + 0.3), 2.2);
        this.ring(p, 'earth', 28, 11);
        this.fx.flash(p.clone().setY(p.y + 1), 0x9cff6a, 30, 0.3);
        this.fx.shake(0.45, p);
        // spuntoni di roccia che escono dal terreno
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const spike = part(new THREE.ConeGeometry(0.45, 1.6, 5), PALETTE.stoneDark, 0.04);
          const r = 2.2 + Math.random() * 1.5;
          spike.position.set(p.x + Math.cos(a) * r, p.y - 1, p.z + Math.sin(a) * r);
          spike.rotation.set(Math.sin(a) * 0.4, 0, -Math.cos(a) * 0.4);
          this.scene.add(spike);
          this.tw.add(0.7, (k) => (spike.position.y = p.y - 0.9 + Math.sin(Math.min(1, k * 2.2) * Math.PI) * 1.3 - (k > 0.5 ? (k - 0.5) * 2 : 0)), () => { this.scene.remove(spike); });
        }
        if (owned) this.aoe(p, A.radius, A.damage, A.push, A.lift);
        return;
      }
      case 'rockfall': return this.rockfall(p, owned);
      case 'wings': {
        shockwave(this.scene, this.tw, p, 2.5, 0xff8a3c, 0.3);
        this.fx.burst('fire', p.clone().setY(p.y + 0.3), 1.8);
        this.ring(p, 'fire', 20, 8);
        this.fx.flash(p.clone().setY(p.y + 1), 0xff8a3c, 35, 0.35);
        // getto di fiamme verso il basso mentre sale
        this.tw.add(0.5, () => this.fx.emit({ pool: 'glow', count: 4, pos: p.clone().setY(p.y + 1 + 0), spread: 0.4, dir: new THREE.Vector3(0, -1, 0), cone: 0.4, speed: [4, 8], life: [0.25, 0.45], size: [0.7, 1.1], grow: 0.2, color: 0xffd26a, color2: 0xff3a10 }));
        this.fx.shake(0.2, p);
        return;
      }
      case 'nova': return this.nova(p, owned);
      case 'stoneskin': {
        shockwave(this.scene, this.tw, p, 2.2, 0x7be05a, 0.35);
        this.fx.impact(p.clone().setY(p.y + 1), PALETTE.stoneDark, 22);
        this.fx.emit({ pool: 'glow', count: 30, pos: p.clone().setY(p.y + 0.3), spread: 0.9, speed: [1, 3], up: 1, life: [0.6, 1.1], size: [0.2, 0.35], color: 0x9cff6a, gravity: -2, drag: 1 });
        this.fx.flash(p.clone().setY(p.y + 1.2), 0x7be05a, 20, 0.4);
        return;
      }
      case 'flame': return this.flame(p, m.y ?? 0, owned);
      case 'gust': return this.gust(p, m.y ?? 0, owned);
      case 'blink': {
        const to = new THREE.Vector3(...(m.t ?? m.p));
        for (const q of [p, to]) {
          this.fx.burst('air', q.clone().setY(q.y + 1), 1.5);
          shockwave(this.scene, this.tw, q, 1.8, 0xc8f4ff, 0.3);
        }
        this.streak(p.clone().setY(p.y + 1), to.clone().setY(to.y + 1), 'air');
        return;
      }
      case 'tornado': return this.tornado(p, owned);
      case 'heal': {
        this.fx.burst('water', p.clone().setY(p.y + 1), 1.2);
        // bollicine e scintille verdi che salgono intorno al corpo
        this.tw.add(0.8, () => {
          this.fx.emit({ pool: 'glow', count: 2, pos: p.clone().setY(p.y + 0.2), spread: 0.9, speed: [1.5, 3], up: 1, life: [0.6, 1.0], size: [0.18, 0.3], color: 0x9cff9c, color2: 0x4fc3ff, gravity: -1.5, drag: 1 });
          this.fx.emit({ pool: 'solid', count: 1, pos: p.clone().setY(p.y + 0.3), spread: 0.8, speed: [1, 2], up: 1, life: [0.5, 0.9], size: [0.12, 0.2], color: 0x9fe2ff, gravity: -2 });
        });
        this.fx.flash(p.clone().setY(p.y + 1.2), 0x4fc3ff, 22, 0.5);
        shockwave(this.scene, this.tw, p, 2, 0x4fc3ff, 0.4);
        return;
      }
      case 'wave': {
        const A = ABILITY.wave;
        this.waveFx(p, m.y ?? 0, A.length, A.width, A.time, 1.4);
        if (owned) this.rect(p, m.y ?? 0, A.length, A.width, A.damage, A.push);
        return;
      }
      case 'tsunami': {
        const A = ABILITY.tsunami;
        this.waveFx(p, m.y ?? 0, A.length, A.width, A.time, 4);
        this.fx.shake(0.4, p);
        if (owned) this.tw.add(0.35, () => {}, () => this.rect(p, m.y ?? 0, A.length, A.width, A.damage, A.push, A.slow));
        return;
      }
      case 'puddle': return this.puddle(p, owned);
      case 'static': return this.puddle(p, owned, 0xfff06a, ABILITY.static);
      case 'chain': {
        let from = p.clone().setY(p.y + 1.3);
        for (const q of m.pts ?? []) {
          const to = new THREE.Vector3(...q);
          this.bolt(from, to, 0xfff06a);
          this.bolt(from, to, 0xffffff, 0.12);
          this.fx.burst('lightning', to, 1);
          this.fx.flash(to, 0xfff06a, 18, 0.15);
          from = to;
        }
        return;
      }
      case 'zap': {
        const to = new THREE.Vector3(...(m.t ?? m.p));
        this.bolt(p.clone().setY(p.y + 1), to.clone().setY(to.y + 1), 0xfff06a);
        this.bolt(p.clone().setY(p.y + 0.5), to.clone().setY(to.y + 1.4), 0xffffff);
        this.fx.burst('lightning', to.clone().setY(to.y + 1), 1.4);
        this.fx.burst('lightning', p.clone().setY(p.y + 1), 0.8);
        this.streak(p.clone().setY(p.y + 1), to.clone().setY(to.y + 1), 'lightning');
        this.fx.flash(to.clone().setY(to.y + 1), 0xfff06a, 25, 0.2);
        if (owned) {
          const d = to.clone().sub(p);
          this.rect(p, Math.atan2(-d.x, -d.z), d.length() + 1, ABILITY.zap.width, ABILITY.zap.damage, 3);
        }
        return;
      }
      case 'storm': {
        const A = ABILITY.storm;
        (m.pts ?? []).forEach((q, i) => {
          const at = new THREE.Vector3(...q);
          this.tw.add(i * A.interval + 0.001, () => {}, () => {
            warning(this.scene, this.tw, at, A.radius, 0xfff06a, A.warn);
            this.tw.add(A.warn, () => {}, () => {
              this.bolt(at.clone().setY(at.y + 30), at, 0xffffff, 0.3);
              this.bolt(at.clone().setY(at.y + 30), at, 0xfff06a, 0.3);
              this.bolt(at.clone().setY(at.y + 30).add(new THREE.Vector3(1.5, 0, 0)), at, 0xffffff, 0.2);
              explosion(this.scene, this.tw, this.fx, at.clone().setY(at.y + 0.5), A.radius, 0xfff06a, 'lightning');
              this.ring(at, 'lightning', 16, 9);
              if (owned) this.aoe(at, A.radius, A.damage, 3, 6);
            });
          });
        });
        return;
      }
      case 'veil': case 'recall': case 'backstab': {
        const to = new THREE.Vector3(...(m.t ?? m.p));
        for (const q of m.k === 'veil' ? [p] : [p, to]) {
          this.fx.burst('shadow', q.clone().setY(q.y + 1), 1.6);
          shockwave(this.scene, this.tw, q, 1.8, 0xb57aff, 0.3);
        }
        if (m.k !== 'veil') this.streak(p.clone().setY(p.y + 1), to.clone().setY(to.y + 1), 'shadow');
        if (m.k === 'backstab') { this.fx.flash(to.clone().setY(to.y + 1), 0xb57aff, 25, 0.25); this.fx.shake(0.2, to); }
        return;
      }
      case 'night': return this.night(p, owned);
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
    const entry = { box, mesh };
    this.walls.push(entry);
    this.fx.impact(p, PALETTE.stoneDark, 16);
    this.fx.burst('earth', p.clone().setY(p.y + 0.3), 1.5);
    this.fx.shake(0.15, p);
    shockwave(this.scene, this.tw, p, 3, PALETTE.sand, 0.3);
    this.tw.add(0.25, (k) => (mesh.position.y = p.y - A.h / 2 + A.h * k));
    this.tw.add(A.duration, () => {}, () => {
      if (!this.walls.includes(entry)) return;
      this.removeWall(entry);
      this.scene.add(mesh);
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
      this.fx.trail('earth', rock.position, new THREE.Vector3(0, -1, 0), 1.2, 1 / 60);
      this.fx.trail('fire', rock.position.clone().setY(rock.position.y - 1.5), new THREE.Vector3(0, -1, 0), 0.5 * k, 1 / 60);
    }, () => {
      explosion(this.scene, this.tw, this.fx, p.clone().setY(p.y + 1), A.radius, 0xb59a74, 'earth');
      this.ring(p, 'earth', 36, 14);
      this.fx.shake(0.8, p);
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
      // la palla risucchia braci e si scalda
      const from = c.clone().add(new THREE.Vector3().randomDirection().multiplyScalar(4));
      this.fx.emit({ pool: 'glow', count: 3, pos: from, vel: c.clone().sub(from).multiplyScalar(2.2), life: [0.35, 0.45], size: [0.25, 0.4], color: 0xffd26a, color2: 0xff5a2a });
      this.fx.flash(c, 0xff8a3c, 10 + k * 25, 0.05);
    }, () => {
      this.scene.remove(core);
      explosion(this.scene, this.tw, this.fx, c, A.radius, 0xff7a2a, 'fire');
      this.ring(p, 'fire', 36, 15);
      this.fx.shake(0.8, c);
      shockwave(this.scene, this.tw, p, A.radius + 2, 0xffd26a, 0.5);
      if (owned) this.aoe(c, A.radius + 1, A.damage, 10, 9);
    });
  }

  private flame(p: THREE.Vector3, yaw: number, owned: boolean) {
    const A = ABILITY.flame;
    const f = fwdOf(yaw);
    const o = p.clone().setY(p.y + 1.2);
    const muzzle = o.clone().addScaledVector(f, 0.8);
    // getto di fuoco a cono che dura un attimo
    this.tw.add(0.45, () => {
      this.fx.emit({ pool: 'glow', count: 4, pos: muzzle, spread: 0.15, dir: f, cone: A.angle * 0.75, speed: [11, 15], life: [0.35, 0.5], size: [0.35, 0.55], grow: 3, color: 0xffc860, color2: 0xe02a08, alpha: 0.8, drag: 1.5, gravity: -2 });
      this.fx.emit({ pool: 'smoke', count: 1, pos: muzzle.clone().addScaledVector(f, 3), dir: f, cone: A.angle, speed: [5, 8], life: [0.6, 0.9], size: [0.8, 1.2], grow: 2.5, color: 0x4a3a36, color2: 0x9a908a, alpha: 0.4, gravity: -2, drag: 1.5 });
    });
    this.fx.flash(muzzle.clone().addScaledVector(f, 2), 0xff8a3c, 30, 0.5);
    if (owned) this.cone(p, yaw, A.range, A.angle, A.damage, 4, 2);
  }

  private gust(p: THREE.Vector3, yaw: number, owned: boolean) {
    const A = ABILITY.gust;
    const f = fwdOf(yaw);
    const arc = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.1, 24, 1, -A.angle, A.angle * 2), new THREE.MeshBasicMaterial({ color: 0xc8f4ff, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
    arc.rotation.set(-Math.PI / 2, 0, yaw + Math.PI / 2);
    arc.position.copy(p).setY(p.y + 1);
    this.scene.add(arc);
    this.tw.add(0.35, (k) => {
      arc.scale.setScalar(1 + k * A.range);
      (arc.material as THREE.MeshBasicMaterial).opacity = 0.8 * (1 - k);
    }, () => this.scene.remove(arc));
    const o = p.clone().setY(p.y + 1.1).addScaledVector(f, 0.8);
    this.fx.emit({ pool: 'glow', count: 40, pos: o, spread: 0.3, dir: f, cone: A.angle, speed: [14, 22], life: [0.25, 0.4], size: [0.25, 0.4], grow: 0, color: 0xffffff, color2: 0x8ee8ff, drag: 3 });
    this.fx.emit({ pool: 'smoke', count: 14, pos: o, spread: 0.3, dir: f, cone: A.angle, speed: [8, 14], life: [0.4, 0.6], size: [0.8, 1.2], grow: 2.5, color: 0xffffff, alpha: 0.35, drag: 3 });
    if (owned) this.cone(p, yaw, A.range, A.angle, A.damage, A.push, A.lift);
  }

  private tornado(p: THREE.Vector3, owned: boolean) {
    const A = ABILITY.tornado;
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: 0xd8f4ff, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false });
    for (let i = 0; i < 3; i++) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(A.radius * (0.6 + i * 0.2), 0.6 + i * 0.3, 9 - i, 16, 1, true), mat);
      c.position.y = (9 - i) / 2;
      g.add(c);
    }
    g.position.copy(p);
    this.scene.add(g);
    warning(this.scene, this.tw, p, A.radius, 0x8ee8ff, 0.4);
    this.tw.add(A.duration, (k) => {
      g.rotation.y += 0.25;
      g.children.forEach((c, i) => (c.rotation.y = -k * 20 * (i + 1)));
      const sc = k < 0.1 ? k * 10 : k > 0.9 ? (1 - k) * 10 : 1;
      g.scale.set(sc, 1, sc);
      for (let i = 0; i < 3; i++) {
        const a = Math.random() * Math.PI * 2, h = Math.random() * 8, r = (0.8 + h * 0.45) * sc;
        const at = new THREE.Vector3(p.x + Math.cos(a) * r, p.y + h, p.z + Math.sin(a) * r);
        const tang = new THREE.Vector3(-Math.sin(a), 0.6, Math.cos(a)).multiplyScalar(9);
        this.fx.emit({ pool: i ? 'glow' : 'smoke', count: 1, pos: at, vel: tang, life: [0.3, 0.5], size: i ? [0.25, 0.4] : [0.8, 1.2], grow: i ? 0 : 1.8, color: i ? 0xe8fbff : 0xd8c49a, alpha: i ? 0.8 : 0.45, drag: 1 });
      }
    }, () => this.scene.remove(g));
    this.ticking(A.duration, A.tick, owned, () => this.aoe(p.clone().setY(p.y + 1), A.radius, A.damage, -3, A.lift));
  }

  private puddle(p: THREE.Vector3, owned: boolean, color = 0x4fc3ff, A: { radius: number; duration: number; tick: number; damage: number; slow: number } = ABILITY.puddle) {
    const m = new THREE.Mesh(new THREE.CircleGeometry(A.radius, 40), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.copy(p).setY(p.y + 0.05);
    this.scene.add(m);
    this.tw.add(A.duration, (k) => {
      m.scale.setScalar(Math.min(1, k * 8));
      (m.material as THREE.MeshBasicMaterial).opacity = 0.55 * (k > 0.85 ? (1 - k) / 0.15 : 1);
      const at = p.clone().add(new THREE.Vector3((Math.random() - 0.5) * A.radius * 1.4, 0.15, (Math.random() - 0.5) * A.radius * 1.4));
      if (color === 0x4fc3ff) {
        if (Math.random() < 0.3) this.fx.emit({ pool: 'solid', count: 2, pos: at, speed: [1.5, 3], up: 1, life: [0.4, 0.6], size: [0.1, 0.18], color: 0x9fe2ff, gravity: 14 });
      } else if (Math.random() < 0.25) {
        this.fx.emit({ pool: 'glow', count: 4, pos: at, speed: [3, 7], up: 0.8, life: [0.1, 0.25], size: [0.1, 0.18], color: 0xffffff, color2: 0xfff06a, gravity: 10, drag: 3 });
        if (Math.random() < 0.3) this.bolt(at, at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3, 0.3, (Math.random() - 0.5) * 3)), 0xfff06a, 0.1);
      }
    }, () => this.scene.remove(m));
    this.ticking(A.duration, A.tick, owned, () => {
      for (const t of this.targets()) {
        const d = t.pos.clone().sub(p);
        if (Math.hypot(d.x, d.z) > A.radius || Math.abs(d.y) > 1.5) continue;
        t.apply(A.damage, [0, 0, 0], A.slow);
        this.onDealt(t.pos.clone().setY(t.pos.y + 1), A.damage);
      }
    });
  }

  /** muro d'acqua che avanza */
  private waveFx(p: THREE.Vector3, yaw: number, length: number, width: number, time: number, height: number) {
    const f = fwdOf(yaw);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(height, height, width, 20, 1, false, 0, Math.PI), new THREE.MeshToonMaterial({ color: 0x4fc3ff, transparent: true, opacity: 0.75 }));
    m.rotation.set(0, yaw, Math.PI / 2);
    const foam = new THREE.Mesh(new THREE.BoxGeometry(width, 0.25, 0.6), new THREE.MeshBasicMaterial({ color: 0xeaf8ff }));
    m.add(foam);
    foam.rotation.z = -Math.PI / 2;
    foam.position.x = -height;
    this.scene.add(m);
    this.tw.add(time, (k) => {
      m.position.copy(p).addScaledVector(f, 1 + k * length).setY(p.y);
      (m.material as THREE.MeshToonMaterial).opacity = 0.75 * (k > 0.8 ? (1 - k) / 0.2 : 1);
      const side = new THREE.Vector3(-f.z, 0, f.x);
      const crest = m.position.clone().setY(p.y + height * 0.9).addScaledVector(side, (Math.random() - 0.5) * width);
      this.fx.emit({ pool: 'solid', count: Math.ceil(height), pos: crest, spread: 0.3, vel: f.clone().multiplyScalar(length / time * 0.6), speed: [2, 5], up: 0.8, life: [0.4, 0.7], size: [0.15, 0.3], grow: 0.5, color: 0x4fc3ff, color2: 0xd8f4ff, gravity: 16 });
      this.fx.emit({ pool: 'smoke', count: 1, pos: crest, spread: 0.4, speed: [0.5, 1.5], up: 1, life: [0.5, 0.8], size: [height * 0.4, height * 0.6], grow: 2, color: 0xeaf8ff, alpha: 0.6, drag: 2 });
    }, () => this.scene.remove(m));
  }

  private removeWall(w: { box: THREE.Box3; mesh: THREE.Object3D }) {
    this.walls.splice(this.walls.indexOf(w), 1);
    this.arena.colliders.splice(this.arena.colliders.indexOf(w.box), 1);
    this.arena.solids.splice(this.arena.solids.indexOf(w.mesh), 1);
    this.scene.remove(w.mesh);
  }

  /** toglie subito tutti i muri (anteprima dei personaggi) */
  clearWalls() {
    for (const w of [...this.walls]) this.removeWall(w);
  }

  /** fulmine a zig-zag tra due punti */
  bolt(a: THREE.Vector3, b: THREE.Vector3, color: number, dur = 0.2) {
    const pts: THREE.Vector3[] = [];
    const n = Math.max(4, Math.round(a.distanceTo(b) / 1.2));
    for (let i = 0; i <= n; i++) {
      const q = a.clone().lerp(b, i / n);
      if (i > 0 && i < n) q.add(new THREE.Vector3((Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * 0.7));
      pts.push(q);
    }
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, transparent: true }));
    this.scene.add(line);
    this.tw.add(dur, (k) => ((line.material as THREE.LineBasicMaterial).opacity = 1 - k), () => {
      this.scene.remove(line);
      line.geometry.dispose();
    });
  }

  /** cupola di buio: acceca e ferisce chi sta dentro */
  private night(p: THREE.Vector3, owned: boolean) {
    const A = ABILITY.night;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(A.radius, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x1a1024, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false }));
    dome.position.copy(p);
    this.fx.burst('shadow', p.clone().setY(p.y + 1), 3);
    this.ring(p, 'shadow', 30, 12);
    this.fx.shake(0.5, p);
    this.scene.add(dome);
    this.tw.add(A.duration, (k) => {
      dome.scale.setScalar(k < 0.08 ? k / 0.08 : 1);
      (dome.material as THREE.MeshBasicMaterial).opacity = 0.7 * (k > 0.85 ? (1 - k) / 0.15 : 1);
      const a = Math.random() * Math.PI * 2, r = A.radius * (0.3 + Math.random() * 0.7);
      const at = new THREE.Vector3(p.x + Math.cos(a) * r, p.y + 0.3 + Math.random() * 2, p.z + Math.sin(a) * r);
      this.fx.emit({ pool: 'smoke', count: 1, pos: at, vel: new THREE.Vector3(-Math.sin(a) * 3, 0.8, Math.cos(a) * 3), life: [0.8, 1.2], size: [0.8, 1.2], grow: 1.8, color: 0x1a1024, color2: 0x3a2050, alpha: 0.55 });
      if (Math.random() < 0.5) this.fx.emit({ pool: 'glow', count: 1, pos: at, speed: [0.5, 1.5], up: 1, life: [0.6, 1.0], size: [0.15, 0.25], color: 0xd8a8ff, gravity: -1.5 });
    }, () => this.scene.remove(dome));
    this.ticking(A.duration, A.tick, owned, () => {
      for (const t of this.targets()) {
        if (t.pos.distanceTo(p) > A.radius) continue;
        t.apply(A.damage, [0, 0, 0], undefined, A.blind);
        this.onDealt(t.pos.clone().setY(t.pos.y + 1), A.damage);
      }
    });
  }
}
