import * as THREE from 'three';

export const GRAVITY = 26;

export interface Body {
  pos: THREE.Vector3; // piedi
  vel: THREE.Vector3;
  radius: number;
  height: number;
  grounded: boolean;
}

const STEP = 0.4;

/** Risolve le collisioni di un cilindro verticale contro i box statici dell'arena. */
export function collide(body: Body, boxes: THREE.Box3[]) {
  const { pos, vel, radius: r, height: h } = body;
  body.grounded = false;

  if (pos.y <= 0) { pos.y = 0; if (vel.y < 0) vel.y = 0; body.grounded = true; }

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
  if (p.y < 0) return true;
  for (const b of boxes) if (b.containsPoint(p)) return true;
  return false;
}
