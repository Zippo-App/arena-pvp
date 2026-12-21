import * as THREE from 'three';

/**
 * Fuoco vivo: un materiale che fa scorrere lingue di fiamma (rumore a più scale) lungo la coordinata V della forma.
 * Si usa su coni, cilindri e sfere: il getto del lanciafiamme, la colonna di fuoco, la palla di fuoco, la scia della meteora.
 */
const uTime = { value: 0 };

/** da chiamare una volta per fotogramma */
export function tickFire(dt: number) { uTime.value += dt; }

export interface FireOpts {
  /** colore del cuore (chiaro) e del bordo (scuro) */
  core?: number;
  edge?: number;
  /** velocità con cui le fiamme scorrono lungo la forma (positiva = verso V crescente) */
  speed?: number;
  /** quante lingue di fiamma attorno e lungo la forma */
  scale?: [number, number];
  opacity?: number;
  /** sfuma verso V = 1 (punta del getto, cima della colonna) */
  fadeEnd?: number;
  /** sfuma anche verso V = 0 */
  fadeStart?: number;
  /** torsione a spirale: quante volte le lingue girano attorno alla forma dal basso all'alto (vortici) */
  twist?: number;
  /** 'normal' per l'acqua (copre invece di illuminare); di base si somma alla luce come il fuoco */
  blend?: 'add' | 'normal';
}

const VERT = /* glsl */ `
varying vec2 vUv;
varying float vFacing;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vec3 n = normalize(normalMatrix * normal);
  vFacing = abs(dot(n, normalize(-mv.xyz)));
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uCore;
uniform vec3 uEdge;
uniform float uSpeed;
uniform vec2 uScale;
uniform float uOpacity;
uniform float uFadeEnd;
uniform float uFadeStart;
uniform float uTwist;
varying vec2 vUv;
varying float vFacing;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
  return v;
}
void main() {
  // la coordinata U gira attorno alla forma: il rumore deve richiudersi, quindi si usa un cerchio
  float ang = (vUv.x + vUv.y * uTwist) * 6.2831853;
  vec2 q = vec2(cos(ang), sin(ang)) * uScale.x * 0.16;
  float t = uTime * uSpeed;
  float f = fbm(vec2(q.x + 3.1, vUv.y * uScale.y - t) + q.y);
  f = fbm(vec2(q.x, vUv.y * uScale.y * 0.7 - t * 1.3) + f * 1.6 + q.y);
  float fade = (1.0 - smoothstep(1.0 - uFadeEnd, 1.0, vUv.y)) * smoothstep(0.0, uFadeStart + 0.0001, vUv.y);
  float a = smoothstep(0.25, 0.75, f) * fade * smoothstep(0.0, 0.45, vFacing);
  vec3 c = mix(uEdge, uCore, smoothstep(0.45, 0.9, f));
  // sotto 1: il bagliore del gioco (bloom) non deve trasformarlo in una macchia bianca
  gl_FragColor = vec4(c * (0.45 + 0.45 * f), a * uOpacity * 0.8);
}`;

export function fireMaterial(o: FireOpts = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uCore: { value: new THREE.Color(o.core ?? 0xffc860) },
      uEdge: { value: new THREE.Color(o.edge ?? 0xff4a10) },
      uSpeed: { value: o.speed ?? 1.5 },
      uScale: { value: new THREE.Vector2(...(o.scale ?? [6, 4])) },
      uOpacity: { value: o.opacity ?? 1 },
      uFadeEnd: { value: o.fadeEnd ?? 0.3 },
      uFadeStart: { value: o.fadeStart ?? 0 },
      uTwist: { value: o.twist ?? 0 },
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    blending: o.blend === 'normal' ? THREE.NormalBlending : THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/** acqua: stesso movimento, ma blu con la schiuma chiara, e copre invece di illuminare */
export function waterMaterial(o: FireOpts = {}) {
  return fireMaterial({ core: 0xeaf8ff, edge: 0x2a8fd0, blend: 'normal', opacity: 0.85, ...o });
}

/** bolla di sapone d'acqua: trasparente al centro, bordo chiaro */
export function bubbleMaterial(color = 0x7fd4ff) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uTime },
    vertexShader: VERT,
    fragmentShader: /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
varying vec2 vUv;
varying float vFacing;
void main() {
  float rim = pow(1.0 - vFacing, 2.2);
  float shine = smoothstep(0.92, 1.0, sin(vUv.x * 6.2831853 + uTime * 2.0) * 0.5 + 0.5) * smoothstep(0.55, 0.8, vUv.y);
  vec3 c = mix(uColor, vec3(1.0), rim * 0.6 + shine);
  gl_FragColor = vec4(c, 0.08 + rim * 0.85 + shine * 0.6);
}`,
    transparent: true,
    depthWrite: false,
  });
}

/** stesso materiale, in versione vento: bianco e azzurro, più trasparente */
export function windMaterial(o: FireOpts = {}) {
  return fireMaterial({ core: 0xffffff, edge: 0x6fd0ff, opacity: 0.5, ...o });
}

/** cambia l'opacità di un materiale di fuoco (per farlo svanire) */
export function setFireOpacity(m: THREE.Material, v: number) {
  (m as THREE.ShaderMaterial).uniforms.uOpacity.value = v;
}
