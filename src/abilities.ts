import * as THREE from 'three';
import { Effects, Tweens, explosion, shockwave, warning, groundAt, type Element } from './fx';
import { part } from './toon';
import { SLAB_TIMING } from './models';
import { PALETTE, type Arena } from './arena';

/** Messaggio di abilità: lo ricevono tutti per vedere gli effetti; il danno lo applica solo chi la lancia. */
export interface AbilityMsg {
  k: 'slab' | 'stomp' | 'wall' | 'wallkick' | 'metal' | 'rocktomp'
    | 'flame' | 'fbcharge' | 'pillar' | 'meteorup' | 'meteor'
    | 'flystep' | 'airslash' | 'stream' | 'hurricane' | 'hurrpos'
    | 'icespikes' | 'healwater' | 'tsunami'
    | 'chain' | 'tbcharge' | 'conduit' | 'volt' | 'tempest'
    | 'hex' | 'backstab' | 'recall' | 'night';
  p: [number, number, number];
  /** direzione orizzontale (yaw) */
  y?: number;
  /** secondo punto (arrivo, punto mirato) */
  t?: [number, number, number];
  /** punti colpiti (catena di fulmini, tempesta) */
  pts?: [number, number, number][];
  /** identificativo (muro da calciare, tornado da spostare) */
  i?: number;
}

/** qualcosa che può subire danni da un'area (giocatore remoto o manichino) */
export interface AoeTarget {
  pos: THREE.Vector3;
  apply: (dmg: number, kb: [number, number, number], slow?: number, blind?: number) => void;
  /** evidenzia il bersaglio (contorno del Back Stab) */
  hl?: (on: boolean) => void;
}

export const ABILITY = {
  // Oren
  stomp: { radius: 6, damage: 85, push: 9, lift: 8 },
  wall: { duration: 6, w: 5, h: 3.2, d: 0.9, dist: 3, kickSpeed: 22, kickDist: 24, kickDamage: 120 },
  metal: { duration: 4, reduction: 0.5 },
  rocktomp: { radius: 7, damage: 240, delay: 1.1, range: 45 },
  // Ignis
  flame: { range: 9, angle: 0.32, damage: 10, tick: 0.12, fuel: 2.5 },
  fireball: { charge: 0.4 },
  pillar: { radius: 2.6, delay: 0.7, damage: 95, burn: 15, range: 40 },
  meteor: { rise: 0.55, speed: 34, radius: 7, damage: 240, maxTime: 1.6 },
  // Bree
  flystep: { air: 1.2, ground: 1.35 },
  airslash: { range: 9, angle: 0.6, damage: 75, push: 10, lift: 4 },
  stream: { range: 14, angle: 0.5, damage: 30, pull: 16, lift: 4 },
  hurricane: { radius: 4.5, duration: 5, tick: 0.4, damage: 18, lift: 5, slow: 1, speed: 4.5, follow: 22 },
  // Koralia
  icespikes: { length: 14, width: 3, damage: 90, slow: 2, pool: 3 },
  bubble: { count: 5, interval: 0.08 },
  healwater: { duration: 4, amount: 250 },
  tsunami: { length: 26, width: 14, damage: 220, push: 18, time: 1.1, slow: 2.5 },
  // Zoom
  chain: { range: 40, aim: 0.14, jump: 8, damage: 60, hops: 3 },
  thunderbolt: { charge: 0.35, dash: 7 },
  conduit: { duration: 5 },
  tempest: { count: 6, spread: 6, radius: 3, damage: 65, interval: 0.35, warn: 0.6, delay: 0.5 },
  // Lilyx
  backstab: { range: 12, aim: 0.35, damage: 120 },
  recall: { seconds: 2, heal: 80 },
  night: { radius: 9, duration: 4, tick: 0.5, damage: 25, blind: 1.2 },
};

const fwdOf = (yaw: number) => new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));

interface Wall { id: number; box: THREE.Box3; mesh: THREE.Object3D; kicked: boolean }

export class Abilities {
  private walls: Wall[] = [];
  private tornados = new Map<number, { pos: THREE.Vector3; target: THREE.Vector3 }>();

  constructor(
    private scene: THREE.Scene,
    private fx: Effects,
    private tw: Tweens,
    private arena: Arena,
    private targets: () => AoeTarget[],
    private onDealt: (point: THREE.Vector3, dmg: number) => void,
    /** invia agli altri un aggiornamento (posizione del tornado) */
    private send: (m: AbilityMsg) => void = () => {},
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

  /** danno a cono in 3D lungo una direzione qualsiasi (lanciafiamme) */
  cone3(origin: THREE.Vector3, dir: THREE.Vector3, range: number, angle: number, dmg: number) {
    const f = dir.clone().normalize();
    for (const t of this.targets()) {
      const d = t.pos.clone().setY(t.pos.y + 0.9).sub(origin);
      const len = d.length();
      if (len > range || len < 0.01) continue;
      if (d.normalize().dot(f) < Math.cos(angle)) continue;
      t.apply(dmg, [+(f.x * 1.5).toFixed(2), 0, +(f.z * 1.5).toFixed(2)]);
      this.onDealt(t.pos.clone().setY(t.pos.y + 1), dmg);
    }
  }

  /** il muro di questo id esiste ancora e non è stato calciato */
  hasWall(id: number) { return this.walls.some((w) => w.id === id && !w.kicked); }

  /** anello di particelle che si allarga a terra */
  private ring(p: THREE.Vector3, el: Element, n: number, speed: number, y = 0.2) {
    const ground = groundAt(p);
    const dust = el === 'earth' ? 0xd8c49a : el === 'fire' ? 0x6a5048 : el === 'water' ? 0xeaf8ff : el === 'shadow' ? 0x2a1838 : 0xffffff;
    const glow = ({ earth: 0x9cff6a, fire: 0xffa040, air: 0xc8f4ff, water: 0x7fd4ff, lightning: 0xfff06a, shadow: 0xb57aff } as Record<Element, number>)[el];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.2;
      const v = new THREE.Vector3(Math.cos(a), 0.15, Math.sin(a)).multiplyScalar(speed * (0.8 + Math.random() * 0.4));
      const at = ground.clone().setY(ground.y + y);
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
    const to = m.t ? new THREE.Vector3(...m.t) : p.clone();
    const up = (q: THREE.Vector3, h = 1) => q.clone().setY(q.y + h);
    switch (m.k) {
      // --- Oren ---
      case 'slab': return this.slab(p);
      case 'stomp': {
        const A = ABILITY.stomp;
        shockwave(this.scene, this.tw, p, A.radius, 0x7be05a);
        shockwave(this.scene, this.tw, p, A.radius * 0.7, PALETTE.sand, 0.35);
        this.fx.burst('earth', up(p, 0.3), 2.2);
        this.ring(p, 'earth', 28, 11);
        this.fx.flash(up(p), 0x9cff6a, 30, 0.3);
        this.fx.shake(0.45, p);
        const g = groundAt(p);
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const spike = part(new THREE.ConeGeometry(0.45, 1.6, 5), PALETTE.stoneDark, 0.04);
          const r = 2.2 + Math.random() * 1.5;
          spike.position.set(p.x + Math.cos(a) * r, g.y - 1, p.z + Math.sin(a) * r);
          spike.rotation.set(Math.sin(a) * 0.4, 0, -Math.cos(a) * 0.4);
          this.scene.add(spike);
          this.tw.add(0.7, (k) => (spike.position.y = g.y - 0.9 + Math.sin(Math.min(1, k * 2.2) * Math.PI) * 1.3 - (k > 0.5 ? (k - 0.5) * 2 : 0)), () => this.scene.remove(spike));
        }
        if (owned) this.aoe(p, A.radius, A.damage, A.push, A.lift);
        return;
      }
      case 'wall': return this.wall(p, m.y ?? 0, m.i ?? 0);
      case 'wallkick': return this.wallKick(m.i ?? 0, m.y ?? 0, owned);
      case 'metal':
        this.fx.burst('earth', up(p), 1.2);
        this.fx.emit({ pool: 'glow', count: 26, pos: up(p, 0.3), spread: 0.8, speed: [1, 3], up: 1, life: [0.4, 0.8], size: [0.15, 0.3], color: 0xffffff, color2: 0xa8b0c0, gravity: -2, drag: 1 });
        this.fx.flash(up(p, 1.2), 0xd8e0ff, 25, 0.4);
        return;
      case 'rocktomp': return this.rockfall(p, owned);
      // --- Ignis ---
      case 'flame': return this.flame(p, to, owned);
      case 'fbcharge': return this.charge(p, 'fire', ABILITY.fireball.charge);
      case 'pillar': return this.pillar(p, owned);
      case 'meteorup':
        this.fx.burst('fire', up(p, 0.2), 1.6);
        this.ring(p, 'fire', 18, 7);
        this.fx.flash(up(p), 0xff8a3c, 30, 0.4);
        return;
      case 'meteor': {
        const A = ABILITY.meteor;
        explosion(this.scene, this.tw, this.fx, up(p, 0.8), A.radius, 0xff7a2a, 'fire');
        this.ring(p, 'fire', 36, 15);
        this.fx.decal(p, 0x2a1a14, A.radius * 0.6, 6);
        this.fx.shake(0.8, p);
        if (owned) this.aoe(p, A.radius, A.damage, 10, 9);
        return;
      }
      // --- Bree ---
      case 'flystep':
        this.fx.burst('air', up(p, 0.1), 1.2);
        this.ring(p, 'air', 16, 6, 0.1);
        return;
      case 'airslash': return this.airSlash(p, m.y ?? 0, owned);
      case 'stream': return this.stream(p, m.y ?? 0, owned);
      case 'hurricane': return this.hurricane(p, m.i ?? 0, owned);
      case 'hurrpos': {
        const t = this.tornados.get(m.i ?? 0);
        if (t) t.target.copy(p);
        return;
      }
      // --- Koralia ---
      case 'icespikes': return this.iceSpikes(p, m.y ?? 0, owned);
      case 'healwater':
        this.fx.burst('water', up(p), 1.2);
        this.fx.flash(up(p, 1.2), 0x4fc3ff, 22, 0.5);
        shockwave(this.scene, this.tw, p, 2, 0x4fc3ff, 0.4);
        return;
      case 'tsunami': {
        const A = ABILITY.tsunami;
        this.waveFx(p, m.y ?? 0, A.length, A.width, A.time, 4);
        this.fx.shake(0.4, p);
        if (owned) this.tw.add(0.35, () => {}, () => this.rect(p, m.y ?? 0, A.length, A.width, A.damage, A.push, A.slow));
        return;
      }
      // --- Zoom ---
      case 'chain': {
        let from = p.clone();
        for (const q of m.pts ?? []) {
          const at = new THREE.Vector3(...q);
          this.bolt(from, at, 0xfff06a);
          this.bolt(from, at, 0xffffff, 0.12);
          this.fx.burst('lightning', at, 1);
          this.fx.flash(at, 0xfff06a, 18, 0.15);
          from = at;
        }
        return;
      }
      case 'tbcharge': return this.charge(p, 'lightning', ABILITY.thunderbolt.charge);
      case 'conduit':
        this.fx.burst('lightning', up(p), 1.5);
        this.fx.flash(up(p), 0xfff06a, 30, 0.3);
        for (let i = 0; i < 4; i++) this.bolt(up(p, 0.2 + i * 0.5), up(p, 0.2 + i * 0.5).add(new THREE.Vector3((Math.random() - 0.5) * 2, 0.5, (Math.random() - 0.5) * 2)), 0xfff06a, 0.25);
        return;
      case 'volt':
        for (const q of [p, to]) {
          this.fx.burst('lightning', up(q), 1.3);
          this.fx.flash(up(q), 0xfff06a, 20, 0.2);
        }
        this.bolt(up(p), up(to), 0xffffff, 0.18);
        this.bolt(up(p, 0.6), up(to, 1.4), 0xfff06a, 0.18);
        this.streak(up(p), up(to), 'lightning');
        return;
      case 'tempest': return this.tempest(p, m.pts ?? [], owned);
      // --- Lilyx ---
      case 'hex': this.charge(p, 'shadow', 0.15); return;
      case 'backstab': case 'recall': {
        for (const q of [p, to]) {
          this.fx.burst('shadow', up(q), 1.6);
          shockwave(this.scene, this.tw, q, 1.8, 0xb57aff, 0.3);
        }
        this.streak(up(p), up(to), 'shadow');
        if (m.k === 'backstab') { this.fx.flash(up(to), 0xb57aff, 25, 0.25); this.fx.shake(0.2, to); }
        return;
      }
      case 'night': return this.night(p, owned);
    }
  }

  /** Rock Slab: un masso si stacca dal terreno e sale fino alla mano di Oren */
  private slab(p: THREE.Vector3) {
    const ground = groundAt(p);
    const r = part(new THREE.DodecahedronGeometry(0.3), 0x8a7458, 0.03);
    r.position.copy(ground).setY(ground.y - 0.3);
    this.scene.add(r);
    this.fx.decal(ground, 0x2a1a14, 0.5, 2.5);
    this.fx.burst('earth', ground.clone().setY(ground.y + 0.1), 0.7);
    this.tw.add(SLAB_TIMING.grab, (k) => {
      r.position.y = ground.y - 0.3 + 1.6 * (1 - (1 - k) * (1 - k));
      r.rotation.set(k * 2, k * 4, k);
    }, () => this.scene.remove(r));
  }

  /** globo che si carica in un punto (palla di fuoco, saetta, maledizione) */
  private charge(p: THREE.Vector3, el: Element, time: number) {
    const color = el === 'fire' ? 0xff8a3c : el === 'lightning' ? 0xfff06a : 0x9a4aff;
    const orb = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 10), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
    orb.position.copy(p);
    this.scene.add(orb);
    this.tw.add(time, (k) => {
      orb.scale.setScalar(0.05 + k * 0.3);
      const from = p.clone().add(new THREE.Vector3().randomDirection().multiplyScalar(0.8));
      this.fx.emit({ pool: 'glow', count: 2, pos: from, vel: p.clone().sub(from).multiplyScalar(4), life: [0.18, 0.25], size: [0.08, 0.14], color });
      if (el === 'lightning' && Math.random() < 0.3) this.bolt(p, p.clone().add(new THREE.Vector3().randomDirection().multiplyScalar(0.6)), 0xffffff, 0.06);
    }, () => this.scene.remove(orb));
  }

  /** lanciafiamme: un soffio che dura un attimo (ne arriva uno ogni 0,12 s) */
  private flame(o: THREE.Vector3, aim: THREE.Vector3, owned: boolean) {
    const A = ABILITY.flame;
    const f = aim.clone().sub(o).normalize();
    this.tw.add(A.tick + 0.03, () => {
      this.fx.emit({ pool: 'glow', count: 4, pos: o, spread: 0.1, dir: f, cone: A.angle * 0.7, speed: [13, 17], life: [0.4, 0.55], size: [0.3, 0.5], grow: 3, color: 0xffb060, color2: 0xd02a08, alpha: 0.55, drag: 1.4, gravity: -2 });
      if (Math.random() < 0.3) this.fx.emit({ pool: 'smoke', count: 1, pos: o.clone().addScaledVector(f, 4), dir: f, cone: A.angle, speed: [5, 8], life: [0.6, 0.9], size: [0.8, 1.2], grow: 2.5, color: 0x4a3a36, color2: 0x9a908a, alpha: 0.35, gravity: -2, drag: 1.5 });
    });
    this.fx.flash(o.clone().addScaledVector(f, 2), 0xff8a3c, 6, 0.15);
    if (owned) this.cone3(o, f, A.range, A.angle, A.damage);
  }

  /** colonna di fuoco dopo un avviso a terra */
  private pillar(p: THREE.Vector3, owned: boolean) {
    p = groundAt(p);
    const A = ABILITY.pillar;
    warning(this.scene, this.tw, p, A.radius, 0xff5a2a, A.delay);
    this.tw.add(A.delay, () => {}, () => {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(A.radius * 0.7, A.radius, 9, 20, 1, true), new THREE.MeshBasicMaterial({ color: 0xff7a2a, transparent: true, opacity: 0.55, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
      col.position.copy(p).setY(p.y + 4.5);
      this.scene.add(col);
      this.fx.burst('fire', p.clone().setY(p.y + 0.5), 2.2);
      this.fx.flash(p.clone().setY(p.y + 2), 0xff8a3c, 45, 0.6);
      this.fx.shake(0.3, p);
      this.fx.decal(p, 0x2a1a14, A.radius, 4);
      this.tw.add(1.2, (k) => {
        col.scale.set(1 - k * 0.5, Math.min(1, k * 6), 1 - k * 0.5);
        col.position.y = p.y + 4.5 * Math.min(1, k * 6);
        (col.material as THREE.MeshBasicMaterial).opacity = 0.55 * (1 - k);
        this.fx.emit({ pool: 'glow', count: 5, pos: p.clone().setY(p.y + 0.3), spread: A.radius * 0.6, speed: [6, 12], dir: new THREE.Vector3(0, 1, 0), cone: 0.15, life: [0.4, 0.7], size: [0.5, 0.9], grow: 0.3, color: 0xffd26a, color2: 0xff3a10, drag: 1 });
      }, () => this.scene.remove(col));
      if (owned) {
        this.aoe(p.clone().setY(p.y + 0.5), A.radius + 0.5, A.damage, 0, 9);
        this.ticking(1.2, 0.4, true, () => this.aoe(p.clone().setY(p.y + 0.5), A.radius, A.burn, 0, 0));
      }
    });
  }

  /** Air Slash: cono d'aria tagliente */
  private airSlash(p: THREE.Vector3, yaw: number, owned: boolean) {
    const A = ABILITY.airslash;
    const f = fwdOf(yaw);
    const arc = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.1, 24, 1, -A.angle, A.angle * 2), new THREE.MeshBasicMaterial({ color: 0xc8f4ff, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
    arc.rotation.set(-Math.PI / 2, 0, yaw + Math.PI / 2);
    arc.position.copy(p).setY(p.y + 1.2);
    this.scene.add(arc);
    this.tw.add(0.3, (k) => {
      arc.scale.setScalar(1 + k * A.range);
      (arc.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - k);
    }, () => this.scene.remove(arc));
    const o = p.clone().setY(p.y + 1.2).addScaledVector(f, 0.6);
    this.fx.burst('air', o, 0.8);
    this.fx.emit({ pool: 'glow', count: 45, pos: o, spread: 0.3, dir: f, cone: A.angle, speed: [16, 24], life: [0.25, 0.4], size: [0.22, 0.38], grow: 0, color: 0xffffff, color2: 0x8ee8ff, drag: 3 });
    if (owned) this.cone(p, yaw, A.range, A.angle, A.damage, A.push, A.lift);
  }

  /** Wind Stream: corrente che tira i nemici verso di sé */
  private stream(p: THREE.Vector3, yaw: number, owned: boolean) {
    const A = ABILITY.stream;
    const f = fwdOf(yaw);
    const o = p.clone().setY(p.y + 1.2);
    // vento che scorre verso chi lo lancia
    this.tw.add(0.6, () => {
      for (let i = 0; i < 3; i++) {
        const d = A.range * (0.4 + Math.random() * 0.6);
        const side = new THREE.Vector3(-f.z, 0, f.x).multiplyScalar((Math.random() - 0.5) * d * A.angle * 1.6);
        const at = o.clone().addScaledVector(f, d).add(side).setY(o.y + (Math.random() - 0.5) * 1.5);
        this.fx.emit({ pool: 'glow', count: 1, pos: at, vel: o.clone().sub(at).multiplyScalar(2.2), life: [0.35, 0.45], size: [0.2, 0.35], grow: 0, color: 0xe8fbff, color2: 0x8ee8ff, alpha: 0.8 });
      }
    });
    if (owned) this.cone(p, yaw, A.range, A.angle, A.damage, -A.pull, A.lift);
  }

  /** Hurricane: tornado che insegue il nemico più vicino */
  private hurricane(start: THREE.Vector3, id: number, owned: boolean) {
    start = groundAt(start);
    const A = ABILITY.hurricane;
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: 0xd8f4ff, transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false });
    for (let i = 0; i < 3; i++) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(A.radius * (0.6 + i * 0.2), 0.5 + i * 0.3, 9 - i, 16, 1, true), mat);
      c.position.y = (9 - i) / 2;
      g.add(c);
    }
    const pos = start.clone();
    const state = { pos, target: start.clone() };
    this.tornados.set(id, state);
    g.position.copy(pos);
    this.scene.add(g);
    warning(this.scene, this.tw, start, A.radius, 0x8ee8ff, 0.4);
    let last = 0;
    this.tw.add(A.duration, (k) => {
      const dt = Math.max(0, k * A.duration - last);
      last = k * A.duration;
      if (owned) {
        // insegue il bersaglio più vicino
        let best: THREE.Vector3 | null = null, bestD = A.follow;
        for (const t of this.targets()) {
          const d = t.pos.distanceTo(pos);
          if (d < bestD) { best = t.pos; bestD = d; }
        }
        if (best && bestD > 0.3) pos.add(best.clone().sub(pos).setY(0).normalize().multiplyScalar(Math.min(bestD, A.speed * dt)));
        if (best) pos.y = best.y;
      } else {
        pos.lerp(state.target, Math.min(1, dt * 6));
      }
      g.position.copy(groundAt(pos));
      g.rotation.y += 0.25;
      g.children.forEach((c, i) => (c.rotation.y = -k * 20 * (i + 1)));
      const sc = k < 0.08 ? k / 0.08 : k > 0.92 ? (1 - k) / 0.08 : 1;
      g.scale.set(sc, 1, sc);
      for (let i = 0; i < 3; i++) {
        const a = Math.random() * Math.PI * 2, h = Math.random() * 8, r = (0.7 + h * 0.4) * sc;
        const at = new THREE.Vector3(pos.x + Math.cos(a) * r, pos.y + h, pos.z + Math.sin(a) * r);
        const tang = new THREE.Vector3(-Math.sin(a), 0.6, Math.cos(a)).multiplyScalar(9);
        this.fx.emit({ pool: i ? 'glow' : 'smoke', count: 1, pos: at, vel: tang, life: [0.3, 0.5], size: i ? [0.25, 0.4] : [0.8, 1.2], grow: i ? 0 : 1.8, color: i ? 0xe8fbff : 0xd8c49a, alpha: i ? 0.8 : 0.45, drag: 1 });
      }
    }, () => { this.scene.remove(g); this.tornados.delete(id); });
    this.ticking(A.duration, A.tick, owned, () => {
      this.aoe(pos.clone().setY(pos.y + 1), A.radius, A.damage, -2, A.lift);
      for (const t of this.targets()) if (t.pos.distanceTo(pos) < A.radius) t.apply(0, [0, 0, 0], A.slow);
      this.send({ k: 'hurrpos', p: [+pos.x.toFixed(2), +pos.y.toFixed(2), +pos.z.toFixed(2)], i: id });
    });
  }

  /** Ice Spikes: pozza da cui crescono schegge di ghiaccio verso dove si mira */
  private iceSpikes(p: THREE.Vector3, yaw: number, owned: boolean) {
    p = groundAt(p);
    const A = ABILITY.icespikes;
    const f = fwdOf(yaw);
    const side = new THREE.Vector3(-f.z, 0, f.x);
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(A.width, A.length), new THREE.MeshBasicMaterial({ color: 0x8fdcff, transparent: true, opacity: 0.55, depthWrite: false }));
    pool.rotation.set(-Math.PI / 2, 0, yaw);
    pool.position.copy(groundAt(p.clone().addScaledVector(f, A.length / 2 + 0.8))).y += 0.02;
    this.scene.add(pool);
    const mat = new THREE.MeshToonMaterial({ color: 0xd8f4ff, emissive: 0x4fc3ff, emissiveIntensity: 0.4, transparent: true, opacity: 0.9 });
    const spikes: THREE.Mesh[] = [];
    for (let i = 0; i < 14; i++) {
      const along = 1.2 + (i / 13) * A.length;
      const s = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.6 + Math.random() * 0.8, 5), mat);
      s.position.copy(p).addScaledVector(f, along).addScaledVector(side, (Math.random() - 0.5) * A.width * 0.8).setY(p.y - 1.5);
      s.rotation.set((Math.random() - 0.5) * 0.5 + f.z * 0.3, 0, (Math.random() - 0.5) * 0.5 - f.x * 0.3);
      this.scene.add(s);
      spikes.push(s);
      this.tw.add(0.04 * i + 0.001, () => {}, () => {
        this.tw.add(0.15, (k) => (s.position.y = p.y - 1.5 + k * 2.1));
        this.fx.emit({ pool: 'glow', count: 4, pos: s.position.clone().setY(p.y + 0.2), speed: [2, 4], up: 0.8, life: [0.2, 0.4], size: [0.12, 0.2], color: 0xffffff, color2: 0x9fe2ff, gravity: 8 });
        this.fx.emit({ pool: 'solid', count: 3, pos: s.position.clone().setY(p.y + 0.2), speed: [2, 5], up: 0.8, life: [0.3, 0.6], size: [0.08, 0.15], color: 0xd8f4ff, gravity: 16 });
      });
    }
    this.tw.add(A.pool, (k) => ((pool.material as THREE.MeshBasicMaterial).opacity = 0.55 * Math.min(1, (1 - k) * 4)), () => {
      this.scene.remove(pool);
      for (const s of spikes) { this.scene.remove(s); this.fx.burst('water', s.position.clone().setY(p.y + 0.5), 0.3); }
    });
    if (owned) {
      this.tw.add(0.2, () => {}, () => this.rect(p, yaw, A.length + 1, A.width, A.damage, 2, A.slow));
      // la pozza continua a rallentare
      this.ticking(A.pool, 0.5, true, () => {
        for (const t of this.targets()) {
          const d = t.pos.clone().sub(p);
          const along = d.dot(f), across = Math.abs(d.dot(side));
          if (along > 0 && along < A.length + 1 && across < A.width / 2 && Math.abs(d.y) < 1.5) t.apply(0, [0, 0, 0], 0.8);
        }
      });
    }
  }

  /** Tempest: saetta verso il cielo, poi sei fulmini attorno al punto mirato */
  private tempest(hand: THREE.Vector3, pts: [number, number, number][], owned: boolean) {
    const A = ABILITY.tempest;
    this.bolt(hand, hand.clone().setY(hand.y + 40), 0xffffff, 0.35);
    this.bolt(hand, hand.clone().setY(hand.y + 40).add(new THREE.Vector3(1, 0, 0)), 0xfff06a, 0.35);
    this.fx.flash(hand, 0xfff06a, 35, 0.3);
    pts.forEach((q, i) => {
      const at = groundAt(new THREE.Vector3(...q));
      this.tw.add(A.delay + i * A.interval, () => {}, () => {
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
  }

  private wall(p: THREE.Vector3, yaw: number, id: number) {
    p = groundAt(p);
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
    const entry: Wall = { id, box, mesh, kicked: false };
    this.walls.push(entry);
    this.fx.burst('earth', p.clone().setY(p.y + 0.3), 1.5);
    this.fx.shake(0.15, p);
    shockwave(this.scene, this.tw, p, 3, PALETTE.sand, 0.3);
    // si alza mentre l'eroe si rialza
    this.tw.add(0.5, (k) => {
      mesh.position.y = p.y - A.h / 2 + A.h * (1 - (1 - k) * (1 - k));
      if (Math.random() < 0.5) this.fx.emit({ pool: 'solid', count: 2, pos: p.clone().setY(p.y + 0.1), spread: w / 2 + d / 2, speed: [2, 4], up: 0.9, life: [0.4, 0.7], size: [0.12, 0.24], color: 0x7a6650, gravity: 18 });
    });
    this.tw.add(A.duration, () => {}, () => {
      if (!this.walls.includes(entry) || entry.kicked) return;
      this.removeWall(entry);
      this.scene.add(mesh);
      this.fx.impact(mesh.position, PALETTE.stoneDark, 20);
      this.tw.add(0.3, (k) => (mesh.position.y = p.y + A.h / 2 - A.h * k), () => this.scene.remove(mesh));
    });
  }

  /** il muro calciato vola in avanti e travolge chi incontra */
  private wallKick(id: number, yaw: number, owned: boolean) {
    const A = ABILITY.wall;
    const w = this.walls.find((x) => x.id === id && !x.kicked);
    if (!w) return;
    w.kicked = true;
    // non è più un ostacolo fisso
    this.arena.colliders.splice(this.arena.colliders.indexOf(w.box), 1);
    this.arena.solids.splice(this.arena.solids.indexOf(w.mesh), 1);
    const f = fwdOf(yaw);
    const start = w.mesh.position.clone();
    const hit = new Set<THREE.Vector3>();
    this.fx.burst('earth', start.clone(), 1.5);
    this.fx.shake(0.25, start);
    let done = false;
    const end = () => {
      if (done) return;
      done = true;
      this.walls.splice(this.walls.indexOf(w), 1);
      this.scene.remove(w.mesh);
      this.fx.burst('earth', w.mesh.position.clone(), 2.5);
      this.fx.shake(0.3, w.mesh.position);
    };
    const time = A.kickDist / A.kickSpeed;
    this.tw.add(time, (k) => {
      if (done) return;
      w.mesh.position.copy(start).addScaledVector(f, k * A.kickDist);
      w.mesh.rotation.x = k * 0.6 * (f.z > 0 ? 1 : -1) * (Math.abs(f.z) > 0.5 ? 1 : 0);
      w.mesh.rotation.z = k * 0.6 * (f.x > 0 ? -1 : 1) * (Math.abs(f.x) > 0.5 ? 1 : 0);
      const c = w.mesh.position;
      this.fx.emit({ pool: 'smoke', count: 1, pos: c.clone().setY(start.y - 1.2), spread: 1.5, speed: [0.5, 1.5], life: [0.5, 0.8], size: [0.8, 1.2], grow: 2, color: 0xc8b08a, alpha: 0.5, drag: 2 });
      // si sbriciola contro i muri dell'arena
      if (this.arena.colliders.some((b) => b.containsPoint(c.clone().addScaledVector(f, 0.6)))) { end(); return; }
      if (!owned) return;
      for (const t of this.targets()) {
        if (hit.has(t.pos)) continue;
        const d = t.pos.clone().sub(c);
        if (Math.hypot(d.x, d.z) < 2.6 && Math.abs(d.y + 1.6) < 2.5) {
          hit.add(t.pos);
          t.apply(A.kickDamage, [+(f.x * 14).toFixed(2), 6, +(f.z * 14).toFixed(2)]);
          this.onDealt(t.pos.clone().setY(t.pos.y + 1), A.kickDamage);
        }
      }
    }, end);
  }

  private rockfall(p: THREE.Vector3, owned: boolean) {
    p = groundAt(p);
    const A = ABILITY.rocktomp;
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

  private waveFx(p: THREE.Vector3, yaw: number, length: number, width: number, time: number, height: number) {
    p = groundAt(p);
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

  private removeWall(w: Wall) {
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
    p = groundAt(p);
    const A = ABILITY.night;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(A.radius, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x120a1a, transparent: true, opacity: owned ? 0.42 : 0.97, side: THREE.DoubleSide, depthWrite: !owned }));
    dome.position.copy(p);
    this.fx.burst('shadow', p.clone().setY(p.y + 1), 3);
    this.ring(p, 'shadow', 30, 12);
    this.fx.shake(0.5, p);
    this.scene.add(dome);
    this.tw.add(A.duration, (k) => {
      dome.scale.setScalar(k < 0.08 ? k / 0.08 : 1);
      (dome.material as THREE.MeshBasicMaterial).opacity = (owned ? 0.42 : 0.97) * (k > 0.9 ? (1 - k) / 0.1 : 1);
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
