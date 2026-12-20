import * as THREE from 'three';
import type { Terrain } from './terrain';

export const GRAVITY = 26;

export interface Body {
  pos: THREE.Vector3; // piedi
  vel: THREE.Vector3;
  radius: number;
  height: number;
  grounded: boolean;
  /** posizione prima dell'ultimo spostamento (serve per scivolare lungo le rocce) */
  prev?: THREE.Vector3;
  /** ultimo punto a terra fuori dalla roccia (ci si torna se si finisce dentro un ostacolo) */
  safe?: THREE.Vector3;
}

let terrain: Terrain | null = null;
/** collisioni con il modello dell'arena (rocce, colline, montagne) */
export function setTerrain(t: Terrain) { terrain = t; }
export const getTerrain = () => terrain;

const STEP = 0.4;

/** Risolve le collisioni di un cilindro verticale contro i box statici dell'arena. */
export function collide(body: Body, boxes: THREE.Box3[]) {
  const { pos, vel, radius: r, height: h } = body;
  const wasGrounded = body.grounded;
  body.grounded = false;

  const t = terrain;
  if (t) {
    const prev = body.prev;
    if (prev) {
      // a piccoli passi da prima a dopo: anche gli scatti veloci si fermano contro rocce sottili
      const dx = pos.x - prev.x, dz = pos.z - prev.z;
      const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.2));
      let x = prev.x, z = prev.z;
      const y = Math.max(pos.y, prev.y);
      const free = (px: number, pz: number) => !t.blockedDisc(px, pz, y, h, r);
      if (free(x, z)) {
        for (let i = 1; i <= n; i++) {
          const nx = prev.x + (dx * i) / n, nz = prev.z + (dz * i) / n;
          // pareti di roccia: si scivola lungo l'asse libero
          if (free(nx, nz)) { x = nx; z = nz; }
          else if (free(nx, z)) x = nx;
          else if (free(x, nz)) z = nz;
          else break;
        }
        pos.x = x;
        pos.z = z;
      }
    }
    // si cerca il suolo partendo dalla quota più alta tra prima e dopo il passo: a velocità alte non si attraversa il terreno
    const g = t.ground(pos.x, pos.z, Math.max(pos.y, prev ? prev.y : pos.y));
    if (g !== null) {
      // a terra, anche scendendo un pendio (resta incollato se era già a terra)
      if (pos.y <= g || (wasGrounded && vel.y <= 0 && pos.y - g < 0.45)) {
        pos.y = g;
        if (vel.y < 0) vel.y = 0;
        body.grounded = true;
      }
    }
    // dentro la roccia, senza terreno sotto i piedi o fuori dall'arena: si torna all'ultimo punto sicuro
    const lost = g === null || t.blockedDisc(pos.x, pos.z, pos.y, h, r * 0.5);
    if (lost) {
      if (body.safe) { pos.copy(body.safe); vel.set(0, Math.min(vel.y, 0), 0); body.grounded = true; }
    } else if (body.grounded) (body.safe ??= new THREE.Vector3()).copy(pos);
  } else if (pos.y <= 0) { pos.y = 0; if (vel.y < 0) vel.y = 0; body.grounded = true; }

  for (const b of boxes) {
    const cx = THREE.MathUtils.clamp(pos.x, b.min.x, b.max.x);
    const cz = THREE.MathUtils.clamp(pos.z, b.min.z, b.max.z);
    let dx = pos.x - cx;
    let dz = pos.z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    const feet = pos.y, head = pos.y + h;
    if (head <= b.min.y || feet >= b.max.y) continue;

    if (b.max.y - feet <= STEP && vel.y <= 0.5) {
      // atterraggio / gradino
      pos.y = b.max.y;
      if (vel.y < 0) vel.y = 0;
      body.grounded = true;
    } else if (head - b.min.y < 0.35 && vel.y > 0) {
      // testata contro il soffitto
      pos.y = b.min.y - h;
      vel.y = 0;
    } else if (d2 > 1e-8) {
      const d = Math.sqrt(d2);
      dx /= d; dz /= d;
      pos.x += dx * (r - d);
      pos.z += dz * (r - d);
    } else {
      // centro dentro il box: spingi fuori dal lato più vicino
      const px = [pos.x - b.min.x, b.max.x - pos.x];
      const pz = [pos.z - b.min.z, b.max.z - pos.z];
      const m = Math.min(...px, ...pz);
      if (m === px[0]) pos.x = b.min.x - r;
      else if (m === px[1]) pos.x = b.max.x + r;
      else if (m === pz[0]) pos.z = b.min.z - r;
      else pos.z = b.max.z + r;
    }
  }
}

/** Controlla se un punto è dentro un ostacolo solido. */
export function pointBlocked(p: THREE.Vector3, boxes: THREE.Box3[]) {
  if (terrain ? terrain.solid(p.x, p.y, p.z) : p.y < 0) return true;
  for (const b of boxes) if (b.containsPoint(p)) return true;
  return false;
}
