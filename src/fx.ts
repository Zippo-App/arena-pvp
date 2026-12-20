import * as THREE from 'three';

export type Element = 'earth' | 'fire' | 'air' | 'water' | 'lightning' | 'shadow';

type Range = [number, number];
type PoolKind = 'glow' | 'smoke' | 'solid';

/** come nasce un gruppo di particelle */
export interface EmitOpts {
  pool: PoolKind;
  count: number;
  pos: THREE.Vector3;
  /** raggio entro cui nascono */
  spread?: number;
  /** velocità di base (uguale per tutte) */
  vel?: THREE.Vector3;
  /** velocità in direzione casuale, min-max */
  speed?: Range;
  /** quanto spingere in su le direzioni casuali (0 = sfera, 1 = solo verso l'alto) */
  up?: number;
  /** se c'è, le direzioni casuali stanno in un cono attorno a dir */
  dir?: THREE.Vector3;
  cone?: number;
  life: Range;
  size: Range;
  /** dimensione finale rispetto a quella iniziale */
  grow?: number;
  color: number;
  color2?: number;
  alpha?: number;
  gravity?: number;
  drag?: number;
}

const VERT = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
attribute vec3 color;
uniform float uHalfH;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vColor = color;
  vAlpha = aAlpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  // vicino alla telecamera svaniscono, così non coprono la visuale
  vAlpha *= smoothstep(1.2, 3.5, -mv.z);
  gl_PointSize = vAlpha <= 0.0 ? 0.0 : min(aSize * projectionMatrix[1][1] * uHalfH / max(-mv.z, 0.1), uHalfH * 0.6);
}`;

const FRAG: Record<PoolKind, string> = {
  // bagliore: centro quasi bianco, bordi sfumati (si somma alla luce → bloom)
  glow: /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float a = pow(1.0 - d, 1.6);
  vec3 c = mix(vColor, vec3(1.0), pow(1.0 - d, 6.0) * 0.5);
  gl_FragColor = vec4(c, a * vAlpha * 0.7);
}`,
  // fumo e polvere: morbido, non luminoso
  smoke: /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float d = length(q) * 2.0;
  if (d > 1.0) discard;
  float a = smoothstep(1.0, 0.25, d);
  float shade = 1.0 - 0.25 * smoothstep(-0.2, 0.5, q.x + q.y);
  gl_FragColor = vec4(vColor * shade, a * vAlpha * 0.8);
}`,
  // sassolini e gocce: disco pieno con contorno scuro, stile cartone
  solid: /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float d = length(q) * 2.0;
  if (d > 1.0) discard;
  vec3 c = vColor * (1.0 - 0.3 * step(0.25, q.x + q.y));
  c = mix(c, vec3(1.0), step(d, 0.35) * step(q.x + q.y, -0.2) * 0.5);
  if (d > 0.78) c = vColor * 0.3;
  gl_FragColor = vec4(c, vAlpha);
}`,
};

/** migliaia di particelle in un solo oggetto: niente costi di creazione/distruzione */
class Pool {
  readonly points: THREE.Points;
  private n: number;
  private next = 0;
  private pos: Float32Array;
  private col: Float32Array;
  private size: Float32Array;
  private alpha: Float32Array;
  private vel: Float32Array;
  private c0: Float32Array;
  private c1: Float32Array;
  private life: Float32Array;
  private max: Float32Array;
  private s0: Float32Array;
  private s1: Float32Array;
  private a0: Float32Array;
  private grav: Float32Array;
  private drag: Float32Array;
  private live = 0;
  readonly mat: THREE.ShaderMaterial;

  constructor(kind: PoolKind, n: number) {
    this.n = n;
    this.pos = new Float32Array(n * 3);
    this.col = new Float32Array(n * 3);
    this.size = new Float32Array(n);
    this.alpha = new Float32Array(n);
    this.vel = new Float32Array(n * 3);
    this.c0 = new Float32Array(n * 3);
    this.c1 = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.max = new Float32Array(n);
    this.s0 = new Float32Array(n);
    this.s1 = new Float32Array(n);
    this.a0 = new Float32Array(n);
    this.grav = new Float32Array(n);
    this.drag = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    const attr = (a: Float32Array, k: number) => new THREE.BufferAttribute(a, k).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', attr(this.pos, 3));
    g.setAttribute('color', attr(this.col, 3));
    g.setAttribute('aSize', attr(this.size, 1));
    g.setAttribute('aAlpha', attr(this.alpha, 1));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG[kind],
      uniforms: { uHalfH: { value: 400 } },
      transparent: true,
      depthWrite: false,
      blending: kind === 'glow' ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    // prima il fumo, poi i bagliori sopra
    this.points.renderOrder = kind === 'glow' ? 3 : kind === 'smoke' ? 2 : 1;
  }

  emit(o: EmitOpts) {
    const c0 = new THREE.Color(o.color), c1 = new THREE.Color(o.color2 ?? o.color);
    const d = new THREE.Vector3();
    const q = new THREE.Quaternion();
    if (o.dir) q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), o.dir.clone().normalize());
    for (let k = 0; k < o.count; k++) {
      const i = this.next;
      this.next = (this.next + 1) % this.n;
      const i3 = i * 3;
      // posizione
      d.randomDirection().multiplyScalar((o.spread ?? 0) * Math.cbrt(Math.random()));
      this.pos[i3] = o.pos.x + d.x; this.pos[i3 + 1] = o.pos.y + d.y; this.pos[i3 + 2] = o.pos.z + d.z;
      // velocità
      if (o.dir) {
        const a = Math.random() * Math.PI * 2, r = Math.sin((o.cone ?? 0.3) * Math.sqrt(Math.random()));
        d.set(Math.cos(a) * r, Math.sqrt(1 - r * r), Math.sin(a) * r).applyQuaternion(q);
      } else {
        d.randomDirection();
        if (o.up) { d.y = Math.abs(d.y) * o.up + d.y * (1 - o.up); d.normalize(); }
      }
      const sp = o.speed ? o.speed[0] + Math.random() * (o.speed[1] - o.speed[0]) : 0;
      d.multiplyScalar(sp);
      if (o.vel) d.add(o.vel);
      this.vel[i3] = d.x; this.vel[i3 + 1] = d.y; this.vel[i3 + 2] = d.z;
      this.c0[i3] = c0.r; this.c0[i3 + 1] = c0.g; this.c0[i3 + 2] = c0.b;
      this.c1[i3] = c1.r; this.c1[i3 + 1] = c1.g; this.c1[i3 + 2] = c1.b;
      const life = o.life[0] + Math.random() * (o.life[1] - o.life[0]);
      this.life[i] = this.max[i] = life;
      const s = o.size[0] + Math.random() * (o.size[1] - o.size[0]);
      this.s0[i] = s; this.s1[i] = s * (o.grow ?? 0);
      this.a0[i] = o.alpha ?? 1;
      this.grav[i] = o.gravity ?? 0;
      this.drag[i] = o.drag ?? 0;
    }
    this.live = Math.min(this.n, this.live + o.count);
  }

  update(dt: number, halfH: number) {
    this.mat.uniforms.uHalfH.value = halfH;
    if (this.live === 0) return;
    let alive = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { if (this.alpha[i] !== 0) this.alpha[i] = 0; continue; }
      alive++;
      const i3 = i * 3;
      this.life[i] -= dt;
      const k = Math.max(0, 1 - this.life[i] / this.max[i]); // 0 → 1
      const dr = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[i3] *= dr; this.vel[i3 + 1] = this.vel[i3 + 1] * dr - this.grav[i] * dt; this.vel[i3 + 2] *= dr;
      this.pos[i3] += this.vel[i3] * dt; this.pos[i3 + 1] += this.vel[i3 + 1] * dt; this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      this.col[i3] = this.c0[i3] + (this.c1[i3] - this.c0[i3]) * k;
      this.col[i3 + 1] = this.c0[i3 + 1] + (this.c1[i3 + 1] - this.c0[i3 + 1]) * k;
      this.col[i3 + 2] = this.c0[i3 + 2] + (this.c1[i3 + 2] - this.c0[i3 + 2]) * k;
      this.size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * k;
      // compare in fretta, svanisce nell'ultimo tratto
      this.alpha[i] = this.life[i] <= 0 ? 0 : this.a0[i] * Math.min(1, k * 12) * Math.min(1, (1 - k) * 3);
    }
    this.live = alive;
    const g = this.points.geometry;
    for (const name of ['position', 'color', 'aSize', 'aAlpha']) g.getAttribute(name).needsUpdate = true;
  }
}

/** colori di ogni elemento: [principale, chiaro, scuro] */
export const ELEMENT_COLORS: Record<Element, [number, number, number]> = {
  earth: [0x7be05a, 0xd8c49a, 0x6b5a4a],
  fire: [0xff7a2a, 0xffd26a, 0xd02a10],
  air: [0xc8f4ff, 0xffffff, 0x8ee8ff],
  water: [0x4fc3ff, 0xd8f4ff, 0x1f7fd0],
  lightning: [0xfff06a, 0xffffff, 0xffb81a],
  shadow: [0xb57aff, 0xe0c8ff, 0x1a1024],
};

/** Particelle, lampi di luce e scossa della telecamera. */
export class Effects {
  private pools: Record<PoolKind, Pool> = { solid: new Pool('solid', 1500), smoke: new Pool('smoke', 2500), glow: new Pool('glow', 5000) };
  private lights: { l: THREE.PointLight; t: number; dur: number; peak: number }[] = [];
  private halfH = 400;
  /** quanta scossa resta da applicare alla telecamera (0-1) */
  trauma = 0;
  /** dove sta chi guarda, per attenuare la scossa con la distanza */
  listener = new THREE.Vector3();
  private v = new THREE.Vector3();

  constructor(private scene: THREE.Scene) {
    for (const p of Object.values(this.pools)) scene.add(p.points);
    // poche luci sempre presenti: accenderle e spegnerle non ricompila gli shader
    for (let i = 0; i < 4; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 16, 1.6);
      scene.add(l);
      this.lights.push({ l, t: 0, dur: 1, peak: 0 });
    }
  }

  private decals: { m: THREE.Mesh; t: number; life: number }[] = [];
  private decalGeo = new THREE.CircleGeometry(1, 20);
  private nextDecal = 0;

  /** macchia piatta sul terreno che svanisce (ghiaccio, bruciature) */
  decal(p: THREE.Vector3, color: number, size: number, life: number) {
    if (this.decals.length < 80) {
      const m = new THREE.Mesh(this.decalGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
      m.rotation.x = -Math.PI / 2;
      this.scene.add(m);
      this.decals.push({ m, t: 0, life: 0 });
    }
    const d = this.decals[this.nextDecal];
    this.nextDecal = (this.nextDecal + 1) % 80;
    if (!d) return;
    d.m.position.copy(groundAt(p)).y += 0.02;
    d.m.scale.setScalar(size);
    (d.m.material as THREE.MeshBasicMaterial).color.setHex(color);
    d.t = 0; d.life = life;
    d.m.visible = true;
  }

  /** altezza in pixel della tela, per dare la giusta grandezza alle particelle */
  setViewport(heightPx: number) { this.halfH = heightPx / 2; }

  emit(o: EmitOpts) { this.pools[o.pool].emit(o); }

  /** lampo di luce che illumina i dintorni */
  flash(p: THREE.Vector3, color: number, intensity = 40, dur = 0.25) {
    const slot = this.lights.reduce((a, b) => (a.t / a.dur < b.t / b.dur ? b : a));
    slot.l.position.copy(p);
    slot.l.color.setHex(color);
    // la luce resta morbida: le esplosioni non devono accecare
    slot.t = 0; slot.dur = dur; slot.peak = intensity * 0.45;
    slot.l.intensity = slot.peak;
    // e un grosso bagliore nel punto
    this.emit({ pool: 'glow', count: 1, pos: p, life: [dur * 0.6, dur * 0.6], size: [Math.sqrt(intensity) * 0.35, Math.sqrt(intensity) * 0.35], grow: 1.3, color, alpha: 0.25 });
  }

  /** scossa della telecamera, più debole se lontana */
  shake(amount: number, at?: THREE.Vector3) {
    const fall = at ? Math.max(0, 1 - at.distanceTo(this.listener) / 30) : 1;
    this.trauma = Math.min(1, this.trauma + amount * fall);
  }

  /** scintille generiche (usate ovunque): luminose per i colori chiari, sassolini per quelli scuri */
  impact(p: THREE.Vector3, color: number, n = 10) {
    const c = new THREE.Color(color);
    const lum = 0.3 * c.r + 0.6 * c.g + 0.1 * c.b;
    if (lum < 0.12) {
      this.emit({ pool: 'solid', count: Math.ceil(n * 0.7), pos: p, spread: 0.3, speed: [3, 8], up: 0.7, life: [0.5, 0.9], size: [0.1, 0.22], grow: 0.6, color, gravity: 20 });
      this.emit({ pool: 'smoke', count: Math.ceil(n * 0.5), pos: p, spread: 0.4, speed: [0.8, 2.5], life: [0.6, 1.1], size: [0.7, 1.1], grow: 2.2, color: 0xc8b08a, color2: 0xe6dcc6, alpha: 0.6, gravity: -0.6, drag: 2.5 });
    } else {
      this.emit({ pool: 'glow', count: n, pos: p, spread: 0.15, speed: [3, 8], up: 0.3, life: [0.25, 0.55], size: [0.18, 0.32], color, gravity: 9, drag: 2 });
    }
  }

  /** impatto caratteristico di un elemento; s = grandezza */
  burst(el: Element, p: THREE.Vector3, s = 1) {
    const N = (k: number) => Math.max(1, Math.round(k * s));
    switch (el) {
      case 'fire':
        this.emit({ pool: 'glow', count: N(16), pos: p, spread: 0.3 * s, speed: [1.5, 5 * s], up: 0.4, life: [0.25, 0.55], size: [0.6 * s, 1.0 * s], grow: 0.2, color: 0xffd26a, color2: 0xff3a10, gravity: -3, drag: 2.5 });
        this.emit({ pool: 'glow', count: N(14), pos: p, speed: [4, 10 * Math.sqrt(s)], up: 0.6, life: [0.5, 1.0], size: [0.1, 0.18], grow: 0.3, color: 0xffc040, color2: 0xff3a10, gravity: 7, drag: 1 });
        this.emit({ pool: 'smoke', count: N(6), pos: p.clone().setY(p.y + 0.3), spread: 0.4 * s, speed: [0.5, 1.5], up: 0.8, life: [0.8, 1.4], size: [0.6 * s, 0.9 * s], grow: 2.4, color: 0x4a3a36, color2: 0x9a908a, alpha: 0.55, gravity: -1.8, drag: 1.5 });
        break;
      case 'earth':
        this.emit({ pool: 'solid', count: N(12), pos: p, spread: 0.3 * s, speed: [4, 9], up: 0.75, life: [0.6, 1.0], size: [0.12, 0.26], grow: 0.7, color: 0x7a6650, gravity: 22 });
        this.emit({ pool: 'solid', count: N(5), pos: p, spread: 0.3 * s, speed: [3, 7], up: 0.75, life: [0.5, 0.9], size: [0.1, 0.18], grow: 0.7, color: 0x6c7f5a, gravity: 22 });
        this.emit({ pool: 'smoke', count: N(12), pos: p, spread: 0.5 * s, speed: [1.5, 3.5 * s], up: 0.2, life: [0.7, 1.3], size: [0.8 * s, 1.2 * s], grow: 2.4, color: 0xc8b08a, color2: 0xe6dcc6, alpha: 0.6, gravity: -0.4, drag: 3 });
        this.emit({ pool: 'glow', count: N(6), pos: p, speed: [2, 5], up: 0.8, life: [0.3, 0.6], size: [0.15, 0.25], color: 0x9cff6a, gravity: 4, drag: 2 });
        break;
      case 'air':
        this.emit({ pool: 'glow', count: N(16), pos: p, spread: 0.2, speed: [5, 11], life: [0.25, 0.45], size: [0.2, 0.35], grow: 0, color: 0xffffff, color2: 0x8ee8ff, drag: 5 });
        this.emit({ pool: 'smoke', count: N(8), pos: p, spread: 0.3, speed: [2.5, 5 * s], up: 0, life: [0.4, 0.7], size: [0.5 * s, 0.7 * s], grow: 2.5, color: 0xffffff, color2: 0xd8f4ff, alpha: 0.4, drag: 4 });
        break;
      case 'water':
        this.emit({ pool: 'solid', count: N(16), pos: p, spread: 0.2 * s, speed: [3, 8], up: 0.7, life: [0.5, 0.85], size: [0.14, 0.26], grow: 0.5, color: 0x4fc3ff, color2: 0x9fe2ff, gravity: 18 });
        this.emit({ pool: 'glow', count: N(8), pos: p, spread: 0.3 * s, speed: [1, 3], life: [0.3, 0.6], size: [0.5 * s, 0.8 * s], grow: 1.6, color: 0x5fbfff, alpha: 0.35, drag: 3 });
        this.emit({ pool: 'smoke', count: N(6), pos: p, spread: 0.3 * s, speed: [1, 2.5], up: 0.5, life: [0.5, 0.9], size: [0.5 * s, 0.7 * s], grow: 2, color: 0xeaf8ff, alpha: 0.6, drag: 3 });
        break;
      case 'lightning':
        this.emit({ pool: 'glow', count: N(22), pos: p, speed: [8, 18], life: [0.12, 0.32], size: [0.12, 0.22], grow: 0, color: 0xffffff, color2: 0xffd23a, gravity: 12, drag: 4 });
        this.emit({ pool: 'glow', count: 1, pos: p, life: [0.12, 0.12], size: [1.3 * s, 1.3 * s], grow: 0.2, color: 0xfff6a0, alpha: 0.6 });
        break;
      case 'shadow':
        this.emit({ pool: 'smoke', count: N(14), pos: p, spread: 0.4 * s, speed: [1, 3], life: [0.6, 1.0], size: [0.5 * s, 0.75 * s], grow: 2, color: 0x1a1024, color2: 0x3a2050, alpha: 0.6, gravity: -1, drag: 2 });
        this.emit({ pool: 'glow', count: N(12), pos: p, spread: 0.3, speed: [2, 6], up: 0.5, life: [0.3, 0.7], size: [0.15, 0.28], color: 0xd8a8ff, color2: 0x7a3aff, gravity: -2, drag: 2.5 });
        break;
    }
  }

  /** scia lasciata da un proiettile: da chiamare ogni fotogramma */
  trail(el: Element, p: THREE.Vector3, dir: THREE.Vector3, s: number, dt: number) {
    const rate = (k: number) => { const n = k * dt; return Math.floor(n) + (Math.random() < n % 1 ? 1 : 0); };
    const back = this.v.copy(dir).multiplyScalar(-1.5);
    switch (el) {
      case 'fire':
        this.emit({ pool: 'glow', count: rate(90 * s), pos: p, spread: s * 0.6, vel: back, speed: [0.3, 1], up: 0.8, life: [0.18, 0.35], size: [s * 2.4, s * 3.4], grow: 0.15, color: 0xffd26a, color2: 0xff3a10, gravity: -3 });
        this.emit({ pool: 'smoke', count: rate(18 * s), pos: p, spread: s * 0.5, speed: [0.2, 0.6], up: 1, life: [0.5, 0.9], size: [s * 2, s * 3], grow: 2, color: 0x5a4a44, color2: 0xa09a94, alpha: 0.4, gravity: -1.5 });
        break;
      case 'earth':
        this.emit({ pool: 'smoke', count: rate(30), pos: p, spread: s * 0.5, speed: [0.2, 0.8], life: [0.35, 0.6], size: [s * 2, s * 3], grow: 2, color: 0xd8c49a, alpha: 0.45, drag: 2 });
        this.emit({ pool: 'solid', count: rate(10), pos: p, spread: s * 0.5, speed: [0.5, 1.5], life: [0.4, 0.7], size: [0.1, 0.18], grow: 0.6, color: 0x7a6650, gravity: 14 });
        break;
      case 'air':
        this.emit({ pool: 'glow', count: rate(60), pos: p, spread: s * 0.4, speed: [0.2, 0.8], life: [0.12, 0.25], size: [s * 1.6, s * 2.2], grow: 0, color: 0xe8fbff, color2: 0x8ee8ff, alpha: 0.7 });
        break;
      case 'water':
        this.emit({ pool: 'glow', count: rate(50), pos: p, spread: s * 0.4, speed: [0.2, 0.6], life: [0.15, 0.3], size: [s * 1.6, s * 2.4], grow: 0.3, color: 0x7fd4ff, alpha: 0.6 });
        this.emit({ pool: 'solid', count: rate(16), pos: p, spread: s * 0.6, speed: [0.5, 1.5], life: [0.35, 0.6], size: [0.07, 0.13], grow: 0.6, color: 0x4fc3ff, gravity: 14 });
        break;
      case 'lightning':
        this.emit({ pool: 'glow', count: rate(70), pos: p, spread: s * 0.8, speed: [2, 6], life: [0.06, 0.16], size: [0.08, 0.16], color: 0xffffff, color2: 0xfff06a, drag: 6 });
        break;
      case 'shadow':
        this.emit({ pool: 'smoke', count: rate(40), pos: p, spread: s * 0.5, speed: [0.2, 0.6], life: [0.3, 0.55], size: [s * 2.4, s * 3.2], grow: 1.6, color: 0x2a1838, color2: 0x4a2a66, alpha: 0.75 });
        this.emit({ pool: 'glow', count: rate(30), pos: p, spread: s * 0.4, speed: [0.3, 1], life: [0.2, 0.4], size: [s * 1.2, s * 1.8], grow: 0, color: 0xc89aff, alpha: 0.6 });
        break;
    }
  }

  update(dt: number) {
    for (const p of Object.values(this.pools)) p.update(dt, this.halfH);
    for (const s of this.lights) {
      if (s.l.intensity <= 0) continue;
      s.t += dt;
      const k = Math.min(1, s.t / s.dur);
      s.l.intensity = k >= 1 ? 0 : s.peak * (1 - k) * (1 - k);
    }
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    for (const d of this.decals) {
      if (!d.m.visible) continue;
      d.t += dt;
      const k = d.t / d.life;
      (d.m.material as THREE.MeshBasicMaterial).opacity = 0.75 * Math.min(1, (1 - k) * 3);
      if (k >= 1) d.m.visible = false;
    }
  }

  /** spostamento casuale da applicare alla telecamera */
  shakeOffset(out: THREE.Vector3, t: number) {
    const a = this.trauma * this.trauma * 0.35;
    return out.set(Math.sin(t * 61) * a, Math.sin(t * 73 + 1) * a, Math.sin(t * 53 + 2) * a * 0.5);
  }
}

interface Tween { t: number; dur: number; step: (k: number) => void; end?: () => void }

/** Animazioni a tempo (esplosioni, onde d'urto, muri che salgono…). */
export class Tweens {
  private list: Tween[] = [];
  add(dur: number, step: (k: number) => void, end?: () => void) {
    this.list.push({ t: 0, dur, step, end });
    step(0);
  }
  update(dt: number) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const tw = this.list[i];
      tw.t += dt;
      const k = Math.min(tw.t / tw.dur, 1);
      tw.step(k);
      if (k >= 1) { this.list.splice(i, 1); tw.end?.(); }
    }
  }
}

/** sfera che si espande e svanisce */
export function explosion(scene: THREE.Scene, tw: Tweens, fx: Effects, p: THREE.Vector3, radius: number, color: number, el?: Element) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.32, depthWrite: false }));
  m.position.copy(p);
  scene.add(m);
  if (el) fx.burst(el, p, Math.max(1, radius / 3));
  else { fx.impact(p, color, 24); fx.impact(p, 0xffe9b0, 12); }
  fx.flash(p.clone().setY(p.y + 1), color, 30 + radius * 6, 0.35);
  fx.shake(0.25 + radius * 0.04, p);
  tw.add(0.4, (k) => {
    m.scale.setScalar(radius * (0.3 + 0.7 * Math.sqrt(k)));
    (m.material as THREE.MeshBasicMaterial).opacity = 0.32 * (1 - k);
  }, () => { scene.remove(m); m.geometry.dispose(); (m.material as THREE.Material).dispose(); });
}


/* ---------- terreno: gli effetti a terra si appoggiano sulla superficie sotto di loro ---------- */
const groundRay = new THREE.Raycaster();
const DOWN = new THREE.Vector3(0, -1, 0);
let groundMeshes: THREE.Object3D[] = [];
/** superfici dell'arena su cui appoggiare gli effetti (pavimento, piattaforme, rocce) */
export function setGround(objs: THREE.Object3D[]) { groundMeshes = objs; }
/** punto sul terreno sotto p (o subito sopra, se p è appena sotto la superficie) */
export function groundAt(p: THREE.Vector3): THREE.Vector3 {
  if (!groundMeshes.length) return p.clone();
  groundRay.set(new THREE.Vector3(p.x, p.y + 0.6, p.z), DOWN);
  groundRay.far = 60;
  const h = groundRay.intersectObjects(groundMeshes, false)[0];
  return h ? new THREE.Vector3(p.x, h.point.y, p.z) : p.clone();
}

/** anello piatto che si allarga sul terreno */
export function shockwave(scene: THREE.Scene, tw: Tweens, p: THREE.Vector3, radius: number, color: number, dur = 0.45) {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 40), new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  m.position.copy(groundAt(p)).y += 0.03;
  scene.add(m);
  tw.add(dur, (k) => {
    m.scale.setScalar(0.5 + radius * k);
    (m.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - k);
  }, () => { scene.remove(m); m.geometry.dispose(); (m.material as THREE.Material).dispose(); });
}

/** cerchio di avviso sul terreno che si riempie fino all'impatto */
export function warning(scene: THREE.Scene, tw: Tweens, p: THREE.Vector3, radius: number, color: number, dur: number) {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.RingGeometry(radius - 0.15, radius, 48), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
  const fill = new THREE.Mesh(new THREE.CircleGeometry(radius, 48), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false }));
  g.add(ring, fill);
  g.rotation.x = -Math.PI / 2;
  g.position.copy(groundAt(p)).y += 0.025;
  scene.add(g);
  tw.add(dur, (k) => fill.scale.setScalar(Math.max(k, 0.01)), () => scene.remove(g));
}
