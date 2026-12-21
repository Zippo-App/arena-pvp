import * as THREE from 'three';
import { Effects, Tweens, explosion, shockwave, warning, groundAt, type Element } from './fx';
import { part, toon } from './toon';
import { fxGeo } from './fxmodels';
import { fireMaterial, setFireOpacity, windMaterial, waterMaterial } from './firefx';
import { SLAB_TIMING } from './models';
import { PALETTE, type Arena } from './arena';

/** Messaggio di abilità: lo ricevono tutti per vedere gli effetti; il danno lo applica solo chi la lancia. */
export interface AbilityMsg {
  k: 'slab' | 'stomp' | 'wall' | 'wallkick' | 'metal' | 'rocktomp'
    | 'flame' | 'fbcharge' | 'pillar' | 'meteorup' | 'meteor'
    | 'flystep' | 'airslash' | 'stream' | 'hurricane' | 'hurrpos'
    | 'icespikes' | 'healwater' | 'tsunami';
  p: [number, number, number];
  /** direzione orizzontale (yaw) */
  y?: number;
  /** secondo punto (arrivo, punto mirato) */
  t?: [number, number, number];
  /** identificativo (muro da calciare, tornado da spostare) */
  i?: number;
}

/** qualcosa che può subire danni da un'area (giocatore remoto o manichino) */
export interface AoeTarget {
  pos: THREE.Vector3;
  apply: (dmg: number, kb: [number, number, number], slow?: number) => void;
}

export const ABILITY = {
  // Oren
  /** delay = quando le mani toccano terra nell'animazione */
  stomp: { radius: 6, damage: 85, push: 9, lift: 8, delay: 0.3 },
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
};

const fwdOf = (yaw: number) => new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));

/**
 * forma dell'onda: lungo X la larghezza; il profilo (Y in alto, Z in avanti) sale da dietro e si arriccia in avanti in cima.
 * La coordinata V va dal piede dell'onda alla punta della cresta, così l'acqua "scorre" verso la cresta.
 */
function waveGeometry(width: number, height: number) {
  const prof: [number, number][] = [];
  const N = 16;
  for (let j = 0; j <= N; j++) {
    const t = j / N;
    // da dietro (z=-0.6h, y=0) sale fino in cima e poi si piega in avanti e in giù (ricciolo)
    const a = t * Math.PI * 1.25;
    const r = height * (0.55 - 0.15 * t);
    prof.push([-Math.cos(a) * r * 1.1 + height * 0.05, Math.sin(a) * r + (1 - Math.cos(Math.min(a, Math.PI / 2))) * height * 0.45]);
  }
  const W = 24;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= W; i++) {
    const u = i / W;
    const x = (u - 0.5) * width;
    // i bordi laterali dell'onda sono più bassi
    const edge = Math.sin(u * Math.PI) ** 0.35;
    for (let j = 0; j <= N; j++) {
      const [z, y] = prof[j];
      pos.push(x, y * edge, z * edge);
      uv.push(u * 4, j / N);
    }
  }
  for (let i = 0; i < W; i++) for (let j = 0; j < N; j++) {
    const a = i * (N + 1) + j, b = a + N + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** crepe nel terreno: disegnate una volta su una tela, poi riusate (bianche, il colore lo dà il materiale) */
const crackTex = (() => {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  let x = 4242;
  const rnd = () => ((x = (x * 16807) % 2147483647) / 2147483647);
  g.strokeStyle = '#fff';
  g.lineCap = 'round';
  const branch = (px: number, py: number, a: number, len: number, w: number) => {
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(px, py);
    for (let i = 0; i < 6 && len > 4; i++) {
      a += (rnd() - 0.5) * 0.7;
      px += Math.cos(a) * len / 6; py += Math.sin(a) * len / 6;
      g.lineTo(px, py);
      if (rnd() < 0.3) { g.stroke(); branch(px, py, a + (rnd() - 0.5) * 1.6, len * 0.45, w * 0.6); g.lineWidth = w; g.beginPath(); g.moveTo(px, py); }
    }
    g.stroke();
  };
  for (let i = 0; i < 9; i++) branch(S / 2, S / 2, (i / 9) * Math.PI * 2 + rnd() * 0.4, S * (0.32 + rnd() * 0.16), 5);
  const grad = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S * 0.18);
  grad.addColorStop(0, 'rgba(255,255,255,0.7)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
})();
const crackGeo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
const stoneMat = toon(PALETTE.stoneDark);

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

  /** crepe nel terreno che compaiono di colpo e svaniscono piano */
  private crack(p: THREE.Vector3, radius: number, life: number, yaw = Math.random() * 6.3, glow = 0) {
    const g = groundAt(p);
    if (glow) {
      // crepe di brace: brillano arancioni e si spengono prima delle crepe scure
      const gm = new THREE.Mesh(crackGeo, new THREE.MeshBasicMaterial({ map: crackTex, color: glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4 }));
      gm.position.copy(g).y += 0.04;
      gm.rotation.y = yaw;
      gm.scale.setScalar(radius);
      this.scene.add(gm);
      this.tw.add(life * 0.6, (k) => {
        gm.scale.setScalar(radius * Math.min(1, 0.6 + k * 12));
        (gm.material as THREE.MeshBasicMaterial).opacity = (1 - k) * (0.85 + Math.sin(k * 40) * 0.15);
      }, () => { this.scene.remove(gm); (gm.material as THREE.Material).dispose(); });
    }
    const m = new THREE.Mesh(crackGeo, new THREE.MeshBasicMaterial({ map: crackTex, color: 0x2a1c12, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }));
    m.position.copy(g).y += 0.03;
    m.rotation.y = yaw;
    m.scale.setScalar(radius);
    this.scene.add(m);
    this.tw.add(life, (k) => {
      m.scale.setScalar(radius * Math.min(1, 0.6 + k * 8));
      (m.material as THREE.MeshBasicMaterial).opacity = 0.85 * (k < 0.7 ? 1 : (1 - k) / 0.3);
    }, () => { this.scene.remove(m); (m.material as THREE.Material).dispose(); });
  }

  /** bruciatura a terra con crepe di brace (esplosioni di fuoco) */
  scorch(p: THREE.Vector3, radius: number) {
    this.crack(p, radius, 3, Math.random() * 6.3, 0xff7a2a);
    this.fx.decal(p, 0x1a0e08, radius * 0.5, 4);
    this.fx.emit({ pool: 'glow', count: Math.round(radius * 5), pos: groundAt(p).setY(groundAt(p).y + 0.2), spread: radius * 0.6, speed: [0.5, 2], up: 1, life: [0.8, 1.6], size: [0.06, 0.12], color: 0xffd26a, color2: 0xff3a10, gravity: -1.5, drag: 1 });
  }

  /** pezzi di roccia veri che volano, rimbalzano una volta e si rimpiccioliscono */
  private debris(p: THREE.Vector3, n: number, size: number, speed: number, life = 1.1, dir?: THREE.Vector3) {
    const floor = groundAt(p).y;
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(fxGeo('Chunk', i + Math.floor(Math.random() * 3)), stoneMat);
      m.castShadow = true;
      const s0 = size * (0.6 + Math.random() * 0.8);
      m.scale.setScalar(s0);
      m.position.copy(p).add(new THREE.Vector3((Math.random() - 0.5) * size * 0.6, Math.random() * size * 0.3, (Math.random() - 0.5) * size * 0.6));
      const a = Math.random() * Math.PI * 2;
      const v = new THREE.Vector3(Math.cos(a), 0.9 + Math.random() * 0.9, Math.sin(a)).multiplyScalar(speed * (0.5 + Math.random() * 0.6));
      if (dir) v.addScaledVector(dir, speed * 0.8);
      const spin = new THREE.Vector3(Math.random() * 12, Math.random() * 12, Math.random() * 12);
      this.scene.add(m);
      let bounced = false;
      let last = 0;
      const dur = life * (0.7 + Math.random() * 0.5);
      this.tw.add(dur, (k) => {
        const dt = Math.max(0, (k - last) * dur);
        last = k;
        v.y -= 22 * dt;
        m.position.addScaledVector(v, dt);
        // il pezzo (scala 1 = raggio 0,14 m) si appoggia sul terreno
        const rest = floor + s0 * 0.12;
        if (m.position.y < rest) {
          m.position.y = rest;
          if (!bounced) { v.y = Math.abs(v.y) * 0.35; v.x *= 0.5; v.z *= 0.5; bounced = true; } else { v.set(0, 0, 0); spin.set(0, 0, 0); }
        }
        m.rotation.x += spin.x * dt; m.rotation.y += spin.y * dt; m.rotation.z += spin.z * dt;
        m.scale.setScalar(s0 * (k < 0.7 ? 1 : (1 - k) / 0.3));
      }, () => this.scene.remove(m));
    }
  }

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
    const dust = el === 'earth' ? 0xd8c49a : el === 'fire' ? 0x6a5048 : el === 'water' ? 0xeaf8ff : 0xffffff;
    const glow = ({ earth: 0x9cff6a, fire: 0xffa040, air: 0xc8f4ff, water: 0x7fd4ff } as Record<Element, number>)[el];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.2;
      const v = new THREE.Vector3(Math.cos(a), 0.15, Math.sin(a)).multiplyScalar(speed * (0.8 + Math.random() * 0.4));
      const at = ground.clone().setY(ground.y + y);
      this.fx.emit({ pool: 'smoke', count: 1, pos: at, vel: v, life: [0.6, 0.9], size: [0.7, 1], grow: 2, color: dust, alpha: 0.45, drag: 3 });
      if (i % 2 === 0) this.fx.emit({ pool: 'glow', count: 1, pos: at, vel: v.multiplyScalar(1.2), life: [0.3, 0.5], size: [0.3, 0.45], color: glow, drag: 3 });
    }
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
        // l'onda parte quando le mani sbattono a terra
        this.tw.add(ABILITY.stomp.delay, () => {}, () => this.seismic(p, owned));
        return;
      }
      case 'wall': return this.wall(p, m.y ?? 0, m.i ?? 0);
      case 'wallkick': return this.wallKick(m.i ?? 0, m.y ?? 0, owned);
      case 'metal':
        // l'armatura sale dai piedi (vedi AnimatedHero.updateArmor): qui solo terra ai piedi e scintille di metallo
        this.fx.burst('earth', up(p, 0.15), 0.6);
        this.fx.emit({ pool: 'glow', count: 26, pos: up(p, 0.3), spread: 0.8, speed: [1, 3], up: 1, life: [0.4, 0.8], size: [0.15, 0.3], color: 0xffffff, color2: 0xa8b0c0, gravity: -2, drag: 1 });
        this.fx.flash(up(p, 1.2), 0xd8e0ff, 25, 0.4);
        return;
      case 'rocktomp': return this.rockfall(p, owned);
      // --- Ignis ---
      case 'flame': return this.flame(p, to, owned);
      case 'fbcharge':
        // la palla che cresce la disegna l'eroe nella sua mano (AnimatedHero.updateFire)
        this.fx.flash(p, 0xff8a3c, 8, 0.3);
        return;
      case 'pillar': return this.pillar(p, owned);
      case 'meteorup':
        this.fx.burst('fire', up(p, 0.2), 1.6);
        this.ring(p, 'fire', 18, 7);
        this.fx.flash(up(p), 0xff8a3c, 30, 0.4);
        // si carica: un vortice di fuoco ai piedi, poi lo stacco lascia il suolo bruciato
        this.firePillar(p, 1.1, 3.5, 0.55, 0.9);
        this.tw.add(0.25, () => {}, () => this.scorch(p, 2.2));
        return;
      case 'meteor': {
        const A = ABILITY.meteor;
        explosion(this.scene, this.tw, this.fx, up(p, 0.8), A.radius, 0xff7a2a, 'fire');
        this.ring(p, 'fire', 36, 15);
        this.fx.decal(p, 0x2a1a14, A.radius * 0.6, 6);
        this.scorch(p, A.radius * 0.95);
        this.firePillar(p, A.radius * 0.45, 6, 0.6, 0.8);
        this.fx.shake(0.8, p);
        if (owned) this.aoe(p, A.radius, A.damage, 10, 9);
        return;
      }
      // --- Bree ---
      case 'flystep':
        this.fx.burst('air', up(p, 0.1), 1.2);
        this.ring(p, 'air', 16, 6, 0.1);
        // anello di vento che si apre sotto i piedi: la spinta del salto
        this.windRing(p.clone().setY(p.y + 0.1), 0.6, 3.2, 0.45);
        this.windRing(p.clone().setY(p.y + 0.4), 0.4, 2.2, 0.35);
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
    }
  }

  /** Rock Slab: il piede pesta il suolo (la roccia salta su, la porta l'eroe) e il pugno la scaglia */
  private slab(p: THREE.Vector3) {
    const ground = groundAt(p);
    this.tw.add(SLAB_TIMING.kick, () => {}, () => {
      this.crack(ground, 0.9, 1.6);
      this.fx.decal(ground, 0x2a1a14, 0.45, 2);
      this.fx.burst('earth', ground.clone().setY(ground.y + 0.1), 0.5);
      this.debris(ground.clone().setY(ground.y + 0.1), 4, 0.6, 3, 0.7);
      this.fx.shake(0.06, ground);
    });
    // il pugno colpisce la roccia: schegge e polvere
    this.tw.add(SLAB_TIMING.release, () => {}, () => {
      const hit = ground.clone().setY(ground.y + 1.45);
      this.fx.emit({ pool: 'solid', count: 8, pos: hit, spread: 0.2, speed: [3, 7], up: 0.3, life: [0.3, 0.55], size: [0.06, 0.12], color: 0x8a7458, gravity: 16 });
      this.fx.emit({ pool: 'smoke', count: 4, pos: hit, spread: 0.2, speed: [1, 2], life: [0.3, 0.5], size: [0.4, 0.6], grow: 1.8, color: 0xc8b08a, alpha: 0.5, drag: 3 });
      this.fx.emit({ pool: 'glow', count: 1, pos: hit, life: [0.12, 0.12], size: [0.9, 0.9], grow: 1.4, color: 0xfff2c8, alpha: 0.5 });
    });
  }

  /** Stomping Ground: crepa, onde di spuntoni che corrono verso l'esterno, polvere */
  private seismic(p: THREE.Vector3, owned: boolean) {
    const A = ABILITY.stomp;
    const g = groundAt(p);
    this.crack(g, A.radius * 0.95, 2.2);
    shockwave(this.scene, this.tw, p, A.radius, 0x7be05a, 0.4);
    shockwave(this.scene, this.tw, p, A.radius * 0.7, PALETTE.sand, 0.3);
    this.fx.burst('earth', g.clone().setY(g.y + 0.3), 2);
    this.ring(p, 'earth', 28, 11);
    this.fx.flash(g.clone().setY(g.y + 1), 0x9cff6a, 26, 0.3);
    this.fx.shake(0.5, p);
    this.debris(g.clone().setY(g.y + 0.2), 6, 1.0, 5);
    // tre anelli di spuntoni, uno dopo l'altro: l'onda sismica si vede correre verso l'esterno
    const rings: [number, number, number][] = [[1.7, 6, 1.0], [3.4, 9, 0.85], [5.1, 12, 0.7]];
    rings.forEach(([r, n, h], ri) => this.tw.add(0.001 + ri * 0.07, () => {}, () => {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + ri * 0.4 + (Math.random() - 0.5) * 0.3;
        const base = groundAt(new THREE.Vector3(g.x + Math.cos(a) * r, g.y, g.z + Math.sin(a) * r));
        const spike = new THREE.Mesh(fxGeo('Spike', i + ri), stoneMat);
        spike.castShadow = true;
        const sc = h * (0.7 + Math.random() * 0.5);
        spike.scale.setScalar(sc);
        // inclinati verso l'esterno: l'asse Y del modello punta in alto e un po' in fuori
        spike.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(Math.cos(a) * 0.45, 1, Math.sin(a) * 0.45).normalize());
        spike.rotateY(Math.random() * 6);
        spike.position.copy(base);
        this.scene.add(spike);
        this.fx.emit({ pool: 'solid', count: 2, pos: base.clone().setY(base.y + 0.1), spread: 0.3, speed: [2, 4], up: 0.8, life: [0.4, 0.6], size: [0.1, 0.2], color: 0x7a6650, gravity: 18 });
        const sink = 1.7 * sc;
        this.tw.add(0.75, (k) => {
          // esce di scatto, resta un attimo, rientra
          const out = k < 0.15 ? Math.sin((k / 0.15) * Math.PI / 2) : k < 0.55 ? 1 : 1 - (k - 0.55) / 0.45;
          spike.position.y = base.y - sink + sink * out;
        }, () => this.scene.remove(spike));
      }
    }));
    if (owned) this.aoe(p, A.radius, A.damage, A.push, A.lift);
  }

  /** globo che si carica in un punto (palla di fuoco, saetta, maledizione) */
  private charge(p: THREE.Vector3, el: Element, time: number) {
    const color = el === 'fire' ? 0xff8a3c : 0xffffff;
    const orb = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 10), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
    orb.position.copy(p);
    this.scene.add(orb);
    this.tw.add(time, (k) => {
      orb.scale.setScalar(0.05 + k * 0.3);
      const from = p.clone().add(new THREE.Vector3().randomDirection().multiplyScalar(0.8));
      this.fx.emit({ pool: 'glow', count: 2, pos: from, vel: p.clone().sub(from).multiplyScalar(4), life: [0.18, 0.25], size: [0.08, 0.14], color });
    }, () => this.scene.remove(orb));
  }

  /** lanciafiamme: un soffio che dura un attimo (ne arriva uno ogni 0,12 s) */
  private flame(o: THREE.Vector3, aim: THREE.Vector3, owned: boolean) {
    const A = ABILITY.flame;
    const f = aim.clone().sub(o).normalize();
    this.tw.add(A.tick + 0.03, () => {
      this.fx.emit({ pool: 'glow', count: 2, pos: o, spread: 0.1, dir: f, cone: A.angle * 0.7, speed: [13, 17], life: [0.35, 0.5], size: [0.2, 0.35], grow: 2.2, color: 0xffa040, color2: 0xb02008, alpha: 0.4, drag: 1.4, gravity: -2 });
      if (Math.random() < 0.3) this.fx.emit({ pool: 'smoke', count: 1, pos: o.clone().addScaledVector(f, 4), dir: f, cone: A.angle, speed: [5, 8], life: [0.6, 0.9], size: [0.8, 1.2], grow: 2.5, color: 0x4a3a36, color2: 0x9a908a, alpha: 0.35, gravity: -2, drag: 1.5 });
    });
    this.fx.flash(o.clone().addScaledVector(f, 2), 0xff8a3c, 4, 0.15);
    // getto: cono di fuoco vivo dalle mani verso il punto mirato (uno ogni soffio, si sovrappongono)
    const len = A.range * 0.95;
    const jet = new THREE.Mesh(new THREE.CylinderGeometry(Math.tan(A.angle * 0.8) * len, 0.12, len, 20, 1, true).translate(0, len / 2, 0),
      fireMaterial({ speed: -6, scale: [7, 3], fadeEnd: 0.35, fadeStart: 0.06, opacity: 0.75 }));
    const core = new THREE.Mesh(new THREE.CylinderGeometry(Math.tan(A.angle * 0.4) * len * 0.6, 0.06, len * 0.6, 14, 1, true).translate(0, len * 0.3, 0),
      fireMaterial({ core: 0xffe2a0, edge: 0xff8a30, speed: -8, scale: [5, 3], fadeEnd: 0.4, opacity: 0.9 }));
    jet.add(core);
    jet.position.copy(o);
    jet.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), f);
    this.scene.add(jet);
    this.tw.add(A.tick + 0.08, (k) => {
      setFireOpacity(jet.material as THREE.Material, 0.75 * (k < 0.6 ? 1 : (1 - k) / 0.4));
      jet.rotateY(0.15);
    }, () => { this.scene.remove(jet); jet.geometry.dispose(); core.geometry.dispose(); (jet.material as THREE.Material).dispose(); (core.material as THREE.Material).dispose(); });
    if (Math.random() < 0.35) this.fx.decal(o.clone().addScaledVector(f, len * 0.8), 0x1a0e08, 0.7, 2.5);
    if (owned) this.cone3(o, f, A.range, A.angle, A.damage);
  }

  /** anello di vento orizzontale che si allarga e svanisce */
  private windRing(p: THREE.Vector3, r0: number, r1: number, life: number) {
    const m = new THREE.Mesh(new THREE.TorusGeometry(1, 0.12, 8, 36), windMaterial({ speed: 4, scale: [12, 1], fadeEnd: 0.01, opacity: 0.7 }));
    m.rotation.x = Math.PI / 2;
    m.position.copy(p);
    this.scene.add(m);
    this.tw.add(life, (k) => {
      const e = 1 - (1 - k) * (1 - k);
      m.scale.set(r0 + (r1 - r0) * e, r0 + (r1 - r0) * e, 1 - k * 0.6);
      setFireOpacity(m.material as THREE.Material, 0.7 * (1 - k));
    }, () => { this.scene.remove(m); m.geometry.dispose(); (m.material as THREE.Material).dispose(); });
  }

  /** colonna di fuoco vivo: sale di scatto, si gonfia, poi si assottiglia e svanisce */
  private firePillar(p: THREE.Vector3, radius: number, height: number, life: number, strength: number) {
    const g = groundAt(p);
    const outer = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.55, radius, height, 28, 1, true).translate(0, height / 2, 0),
      fireMaterial({ speed: 2.4, scale: [9, 3.5], fadeEnd: 0.45, opacity: strength }));
    const inner = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.3, radius * 0.6, height * 0.8, 20, 1, true).translate(0, height * 0.4, 0),
      fireMaterial({ core: 0xffe2a0, edge: 0xff9a30, speed: 3.2, scale: [6, 3], fadeEnd: 0.5, opacity: strength }));
    outer.add(inner);
    outer.position.copy(g);
    this.scene.add(outer);
    this.tw.add(life, (k) => {
      const up = Math.min(1, k * 7);
      const thin = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4 * 0.6;
      outer.scale.set(thin * (0.8 + 0.2 * up), up, thin * (0.8 + 0.2 * up));
      outer.rotation.y += 0.05;
      const a = strength * (k < 0.65 ? 1 : (1 - k) / 0.35);
      setFireOpacity(outer.material as THREE.Material, a);
      setFireOpacity(inner.material as THREE.Material, a);
    }, () => { this.scene.remove(outer); outer.geometry.dispose(); inner.geometry.dispose(); (outer.material as THREE.Material).dispose(); (inner.material as THREE.Material).dispose(); });
  }

  /** colonna di fuoco dopo un avviso a terra */
  private pillar(p: THREE.Vector3, owned: boolean) {
    p = groundAt(p);
    const A = ABILITY.pillar;
    warning(this.scene, this.tw, p, A.radius, 0xff5a2a, A.delay);
    this.tw.add(A.delay, () => {}, () => {
      this.firePillar(p, A.radius, 9, 1.2, 1);
      this.scorch(p, A.radius * 1.3);
      this.fx.burst('fire', p.clone().setY(p.y + 0.5), 2.2);
      this.fx.flash(p.clone().setY(p.y + 2), 0xff8a3c, 25, 0.6);
      this.fx.shake(0.3, p);
      this.tw.add(1.2, () => {
        this.fx.emit({ pool: 'glow', count: 2, pos: p.clone().setY(p.y + 0.3), spread: A.radius * 0.6, speed: [6, 12], dir: new THREE.Vector3(0, 1, 0), cone: 0.15, life: [0.4, 0.7], size: [0.25, 0.5], grow: 0.3, color: 0xffb040, color2: 0xff3a10, drag: 1 });
      });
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
    // lama d'aria: tre mezzelune (fasce curve) che partono dalla mano e si allargano mentre volano
    const blades: THREE.Mesh[] = [];
    for (let i = 0; i < 3; i++) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.9 - i * 0.2, 40, 1, true, -A.angle * 1.15, A.angle * 2.3),
        windMaterial({ edge: 0x4fb8f0, speed: 7, scale: [10, 1.4], fadeEnd: 0.45, fadeStart: 0.45, opacity: 1 - i * 0.2 }));
      // il centro della fascia è sulla direzione di sguardo: l'arco si apre davanti
      b.rotation.y = yaw + Math.PI;
      b.position.copy(p).setY(p.y + 1.25 + (i - 1) * 0.12);
      this.scene.add(b);
      blades.push(b);
    }
    this.tw.add(0.38, (k) => {
      blades.forEach((b, i) => {
        const r = 0.8 + (k - i * 0.05) * A.range;
        b.scale.set(Math.max(0.5, r), 1, Math.max(0.5, r));
        setFireOpacity(b.material as THREE.Material, (1 - i * 0.2) * (1 - k * k));
      });
    }, () => blades.forEach((b) => { this.scene.remove(b); b.geometry.dispose(); (b.material as THREE.Material).dispose(); }));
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
    // imbuto di vento: largo lontano, stretto sulle mani, scorre verso Bree
    const len = A.range;
    const funnel = new THREE.Mesh(new THREE.CylinderGeometry(Math.tan(A.angle) * len, 0.25, len, 28, 1, true).translate(0, len / 2, 0),
      windMaterial({ edge: 0x4fb8f0, speed: 3.5, scale: [8, 3], fadeEnd: 0.3, fadeStart: 0.1, opacity: 0.7, twist: 1 }));
    funnel.position.copy(o);
    funnel.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), f);
    this.scene.add(funnel);
    this.tw.add(0.75, (k) => {
      funnel.rotateY(-0.12);
      setFireOpacity(funnel.material as THREE.Material, 0.7 * (k < 0.15 ? k / 0.15 : k > 0.6 ? (1 - k) / 0.4 : 1));
    }, () => { this.scene.remove(funnel); funnel.geometry.dispose(); (funnel.material as THREE.Material).dispose(); });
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
    // tornado: tre imbuti di vento uno dentro l'altro (stretti in basso, larghi in alto) che girano a velocità diverse
    for (let i = 0; i < 3; i++) {
      const h = 9.5 - i * 1.2;
      const pts: THREE.Vector2[] = [];
      for (let j = 0; j <= 12; j++) {
        const t = j / 12;
        pts.push(new THREE.Vector2((0.35 + i * 0.25) + A.radius * (0.75 + i * 0.12) * Math.pow(t, 1.6), t * h));
      }
      const c = new THREE.Mesh(new THREE.LatheGeometry(pts, 40),
        windMaterial({ edge: 0x8fc8e0, speed: 1.6 + i * 0.6, scale: [11 - i * 2, 4], fadeEnd: 0.35, fadeStart: 0.05, opacity: 0.42 - i * 0.1, twist: 1.4 + i * 0.4 }));
      g.add(c);
    }
    // polvere che gira alla base
    const dust = new THREE.Mesh(new THREE.TorusGeometry(A.radius * 0.55, 0.45, 8, 36), windMaterial({ core: 0xf0e2c0, edge: 0xb8a070, speed: 3, scale: [12, 1], fadeEnd: 0.01, opacity: 0.45 }));
    dust.rotation.x = Math.PI / 2;
    dust.position.y = 0.3;
    g.add(dust);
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
      g.children.forEach((c, i) => { if (c !== dust) c.rotation.y = -k * 20 * (i + 1); else c.rotation.z = k * 40; });
      const sc = k < 0.08 ? k / 0.08 : k > 0.92 ? (1 - k) / 0.08 : 1;
      g.scale.set(sc, 1, sc);
      for (let i = 0; i < 3; i++) {
        const a = Math.random() * Math.PI * 2, h = Math.random() * 8, r = (0.7 + h * 0.4) * sc;
        const at = new THREE.Vector3(pos.x + Math.cos(a) * r, pos.y + h, pos.z + Math.sin(a) * r);
        const tang = new THREE.Vector3(-Math.sin(a), 0.6, Math.cos(a)).multiplyScalar(9);
        this.fx.emit({ pool: i ? 'glow' : 'smoke', count: 1, pos: at, vel: tang, life: [0.3, 0.5], size: i ? [0.25, 0.4] : [0.8, 1.2], grow: i ? 0 : 1.8, color: i ? 0xe8fbff : 0xd8c49a, alpha: i ? 0.8 : 0.45, drag: 1 });
      }
    }, () => {
      this.scene.remove(g);
      g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
      this.tornados.delete(id);
    });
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
    // pozza d'acqua tonda davanti a Koralia: da qui parte il ghiaccio
    const pool = new THREE.Mesh(new THREE.CircleGeometry(2.4, 40).rotateX(-Math.PI / 2),
      waterMaterial({ speed: 0.6, scale: [10, 2], fadeEnd: 0.15, fadeStart: 0, opacity: 0.8 }));
    const poolAt = groundAt(p.clone().addScaledVector(f, 1.6));
    pool.position.copy(poolAt).y += 0.03;
    pool.scale.setScalar(0.01);
    this.scene.add(pool);
    this.tw.add(0.25, (k) => pool.scale.setScalar(Math.max(0.01, 1 - (1 - k) * (1 - k))));
    // brina lungo la linea delle schegge
    for (let i = 0; i < 9; i++) this.fx.decal(p.clone().addScaledVector(f, 2 + (i / 8) * A.length), 0x9fd8f8, 0.9 + Math.random() * 0.4, A.pool + 1, this.fx.frostTex);
    const mat = new THREE.MeshToonMaterial({ color: 0x8fd0f0, emissive: 0x2f8fd0, emissiveIntensity: 0.25, transparent: true, opacity: 0.82 });
    const spikes: THREE.Mesh[] = [];
    for (let i = 0; i < 16; i++) {
      const along = 1.2 + (i / 15) * A.length;
      // schegge scolpite (lo stesso modello degli spuntoni di Oren, in ghiaccio), sempre più grandi verso il fondo
      const s = new THREE.Mesh(fxGeo('Spike', i), mat);
      const sc = 0.8 + (i / 15) * 0.7 + Math.random() * 0.3;
      s.scale.set(sc * 0.8, sc * (1.1 + Math.random() * 0.4), sc * 0.8);
      const at = p.clone().addScaledVector(f, along).addScaledVector(side, (Math.random() - 0.5) * A.width * 0.8);
      // inclinate in avanti, verso dove si mira
      s.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(f.x * 0.55, 1, f.z * 0.55).add(side.clone().multiplyScalar((Math.random() - 0.5) * 0.5)).normalize());
      s.rotateY(Math.random() * 6);
      s.position.copy(groundAt(at)).y -= 2.2 * sc;
      const top = groundAt(at).y;
      this.scene.add(s);
      spikes.push(s);
      this.tw.add(0.035 * i + 0.001, () => {}, () => {
        this.tw.add(0.15, (k) => (s.position.y = top - 2.2 * sc + Math.sin(k * Math.PI / 2) * 2.2 * sc));
        this.fx.emit({ pool: 'glow', count: 4, pos: s.position.clone().setY(p.y + 0.2), speed: [2, 4], up: 0.8, life: [0.2, 0.4], size: [0.12, 0.2], color: 0xffffff, color2: 0x9fe2ff, gravity: 8 });
        this.fx.emit({ pool: 'solid', count: 3, pos: s.position.clone().setY(p.y + 0.2), speed: [2, 5], up: 0.8, life: [0.3, 0.6], size: [0.08, 0.15], color: 0xd8f4ff, gravity: 16 });
      });
    }
    this.tw.add(A.pool, (k) => setFireOpacity(pool.material as THREE.Material, 0.8 * Math.min(1, (1 - k) * 4)), () => {
      this.scene.remove(pool);
      pool.geometry.dispose(); (pool.material as THREE.Material).dispose();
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

  private wall(p: THREE.Vector3, yaw: number, id: number) {
    p = groundAt(p);
    const A = ABILITY.wall;
    const alongX = Math.abs(Math.sin(yaw)) < 0.5; // muro perpendicolare alla direzione di sguardo
    const w = alongX ? A.w : A.d, d = alongX ? A.d : A.w;
    // colonne di roccia (modello di Blender, 5 x 3,2 x 0,9 con la base a terra): centrate come il riquadro delle collisioni
    const shape = (g: THREE.BufferGeometry) => { const c = g.clone().translate(0, -A.h / 2, 0); return alongX ? c : c.rotateY(Math.PI / 2); };
    const mesh = part(shape(fxGeo('Wall')), PALETTE.stoneDark, 0.04);
    const top = part(shape(fxGeo('WallMoss')), 0x6c7f5a, 0.03);
    mesh.add(top);
    mesh.position.set(p.x, p.y - A.h / 2, p.z);
    this.scene.add(mesh);
    const box = new THREE.Box3(new THREE.Vector3(p.x - w / 2, p.y, p.z - d / 2), new THREE.Vector3(p.x + w / 2, p.y + A.h, p.z + d / 2));
    this.arena.colliders.push(box);
    this.arena.solids.push(mesh);
    const entry: Wall = { id, box, mesh, kicked: false };
    this.walls.push(entry);
    this.fx.burst('earth', p.clone().setY(p.y + 0.3), 1.5);
    this.fx.shake(0.2, p);
    shockwave(this.scene, this.tw, p, 3, PALETTE.sand, 0.3);
    // spaccatura nel terreno lungo la base del muro
    const side = alongX ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    for (const o of [-1.6, 0, 1.6]) this.crack(p.clone().addScaledVector(side, o), 1.5, A.duration * 0.5, alongX ? 0 : Math.PI / 2);
    // si alza a scatti mentre l'eroe si rialza: trema, butta su terra e sassi
    const base = p.y - A.h / 2;
    this.tw.add(0.5, (k) => {
      const e = 1 - (1 - k) * (1 - k);
      mesh.position.y = base + A.h * e;
      const j = (1 - k) * 0.05;
      mesh.position.x = p.x + (Math.random() - 0.5) * j;
      mesh.position.z = p.z + (Math.random() - 0.5) * j;
      const along = p.clone().addScaledVector(side, (Math.random() - 0.5) * A.w).setY(p.y + 0.1);
      this.fx.emit({ pool: 'solid', count: 3, pos: along, spread: 0.3, speed: [2, 5], up: 0.9, life: [0.4, 0.7], size: [0.12, 0.26], color: 0x7a6650, gravity: 18 });
      this.fx.emit({ pool: 'smoke', count: 1, pos: along, spread: 0.4, speed: [0.8, 2], up: 0.4, life: [0.6, 1], size: [0.8, 1.2], grow: 2, color: 0xc8b08a, alpha: 0.5, drag: 2.5 });
    }, () => { mesh.position.set(p.x, base + A.h, p.z); this.debris(p.clone().setY(p.y + 0.2), 5, 1, 3, 0.8); });
    this.tw.add(A.duration, () => {}, () => {
      if (!this.walls.includes(entry) || entry.kicked) return;
      this.removeWall(entry);
      this.scene.add(mesh);
      this.fx.impact(mesh.position, PALETTE.stoneDark, 20);
      this.debris(p.clone().setY(p.y + 1), 6, 1.6, 3, 0.9);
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
    this.crack(start.clone().setY(start.y - ABILITY.wall.h / 2), 1.6, 1.5);
    let done = false;
    const end = () => {
      if (done) return;
      done = true;
      this.walls.splice(this.walls.indexOf(w), 1);
      this.scene.remove(w.mesh);
      this.fx.burst('earth', w.mesh.position.clone(), 2.5);
      this.debris(w.mesh.position.clone(), 12, 2.2, 6, 1.3, f);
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
    // macigno scolpito in Blender, con il suo cappello di muschio
    const rock = part(fxGeo('Boulder'), PALETTE.stoneDark, 0.08);
    rock.add(part(fxGeo('BoulderMoss'), 0x6c7f5a, 0.04));
    this.scene.add(rock);
    // ombra che si allarga mentre cade
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    shadow.position.copy(p).y += 0.04;
    this.scene.add(shadow);
    const spin = new THREE.Vector3(Math.random() - 0.5, 1, Math.random() - 0.5).normalize();
    this.tw.add(A.delay, (k) => {
      rock.position.set(p.x, p.y + 2 + 28 * (1 - k * k), p.z);
      rock.setRotationFromAxisAngle(spin, k * 3);
      shadow.scale.setScalar(0.6 + 2.2 * k * k);
      (shadow.material as THREE.MeshBasicMaterial).opacity = 0.45 * k;
      this.fx.trail('earth', rock.position, new THREE.Vector3(0, -1, 0), 1.2, 1 / 60);
      this.fx.trail('fire', rock.position.clone().setY(rock.position.y - 1.5), new THREE.Vector3(0, -1, 0), 0.5 * k, 1 / 60);
    }, () => {
      this.scene.remove(shadow);
      explosion(this.scene, this.tw, this.fx, p.clone().setY(p.y + 1), A.radius, 0xb59a74, 'earth');
      this.ring(p, 'earth', 36, 14);
      this.fx.shake(0.8, p);
      shockwave(this.scene, this.tw, p, A.radius + 2, 0x7be05a, 0.5);
      this.crack(p, A.radius * 1.05, 3.5);
      this.fx.decal(p, 0x2a1a10, A.radius * 0.45, 3.5);
      if (owned) this.aoe(p, A.radius, A.damage, 7, 10);
      // il macigno si spacca: pezzi grossi che volano e uno spuntone di roccia al centro
      this.scene.remove(rock);
      this.debris(p.clone().setY(p.y + 1.2), 12, 2.2, 8, 1.6);
      this.debris(p.clone().setY(p.y + 0.4), 10, 1.2, 5, 1.2);
      const stub = part(fxGeo('Boulder'), PALETTE.stoneDark, 0.06);
      stub.add(part(fxGeo('BoulderMoss'), 0x6c7f5a, 0.03));
      stub.scale.set(0.55, 0.35, 0.55);
      stub.position.copy(p);
      this.scene.add(stub);
      this.tw.add(2.4, (k) => { stub.position.y = p.y - (k > 0.7 ? (k - 0.7) / 0.3 : 0) * 1.4; }, () => this.scene.remove(stub));
    });
  }

  private waveFx(p: THREE.Vector3, yaw: number, length: number, width: number, time: number, height: number) {
    p = groundAt(p);
    const f = fwdOf(yaw);
    // onda: un profilo che sale dal fondo, si arriccia in avanti in cima (cresta), esteso su tutta la larghezza
    const m = new THREE.Group();
    const wave = new THREE.Mesh(waveGeometry(width, height), waterMaterial({ speed: 1.6, scale: [16, 2.5], fadeEnd: 0.08, fadeStart: 0.12, opacity: 0.9 }));
    const back = new THREE.Mesh(waveGeometry(width * 0.98, height * 0.82), new THREE.MeshToonMaterial({ color: 0x2f7fb8, transparent: true, opacity: 0.85 }));
    back.position.z = -0.4;
    m.add(back, wave);
    m.rotation.y = yaw + Math.PI;
    this.scene.add(m);
    this.tw.add(time, (k) => {
      m.position.copy(p).addScaledVector(f, 1 + k * length).setY(p.y);
      // si alza in fretta, corre, e alla fine si abbassa
      const h = k < 0.15 ? k / 0.15 : k > 0.8 ? 1 - (k - 0.8) / 0.2 * 0.8 : 1;
      m.scale.set(1, Math.max(0.05, h), 1);
      setFireOpacity(wave.material as THREE.Material, 0.9 * (k > 0.8 ? (1 - k) / 0.2 : 1));
      (back.material as THREE.MeshToonMaterial).opacity = 0.85 * (k > 0.8 ? (1 - k) / 0.2 : 1);
      const side = new THREE.Vector3(-f.z, 0, f.x);
      const crest = m.position.clone().setY(p.y + height * 0.9).addScaledVector(side, (Math.random() - 0.5) * width);
      this.fx.emit({ pool: 'solid', count: Math.ceil(height), pos: crest, spread: 0.3, vel: f.clone().multiplyScalar(length / time * 0.6), speed: [2, 5], up: 0.8, life: [0.4, 0.7], size: [0.15, 0.3], grow: 0.5, color: 0x4fc3ff, color2: 0xd8f4ff, gravity: 16 });
      if (Math.random() < 0.5) this.fx.emit({ pool: 'smoke', count: 1, pos: crest, spread: 0.4, speed: [0.5, 1.5], up: 1, life: [0.4, 0.6], size: [height * 0.2, height * 0.35], grow: 1.5, color: 0xeaf8ff, alpha: 0.35, drag: 2 });
    }, () => { this.scene.remove(m); wave.geometry.dispose(); back.geometry.dispose(); (wave.material as THREE.Material).dispose(); (back.material as THREE.Material).dispose(); });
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

  }
