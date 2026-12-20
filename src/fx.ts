import * as THREE from 'three';

interface Burst { mesh: THREE.Mesh; vel: THREE.Vector3; life: number; max: number }

/** Piccole esplosioni di particelle per gli impatti. */
export class Effects {
  private bursts: Burst[] = [];
  private geo = new THREE.IcosahedronGeometry(0.09, 0);
  constructor(private scene: THREE.Scene) {}

  impact(p: THREE.Vector3, color: number, n = 10) {
    for (let i = 0; i < n; i++) {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true });
      const mesh = new THREE.Mesh(this.geo, mat);
      mesh.position.copy(p);
      const vel = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).normalize().multiplyScalar(3 + Math.random() * 5);
      this.scene.add(mesh);
      const max = 0.3 + Math.random() * 0.25;
      this.bursts.push({ mesh, vel, life: max, max });
    }
  }

  update(dt: number) {
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.life -= dt;
      b.vel.y -= 12 * dt;
      b.mesh.position.addScaledVector(b.vel, dt);
      const k = b.life / b.max;
      b.mesh.scale.setScalar(k);
      (b.mesh.material as THREE.MeshBasicMaterial).opacity = k;
      if (b.life <= 0) {
        this.scene.remove(b.mesh);
        (b.mesh.material as THREE.Material).dispose();
        this.bursts.splice(i, 1);
      }
    }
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
export function explosion(scene: THREE.Scene, tw: Tweens, fx: Effects, p: THREE.Vector3, radius: number, color: number) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7 }));
  m.position.copy(p);
  scene.add(m);
  fx.impact(p, color, 24);
  fx.impact(p, 0xffe9b0, 12);
  tw.add(0.4, (k) => {
    m.scale.setScalar(radius * (0.3 + 0.7 * Math.sqrt(k)));
    (m.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - k);
  }, () => { scene.remove(m); m.geometry.dispose(); (m.material as THREE.Material).dispose(); });
}

/** anello piatto che si allarga sul terreno */
export function shockwave(scene: THREE.Scene, tw: Tweens, p: THREE.Vector3, radius: number, color: number, dur = 0.45) {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 40), new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  m.position.copy(p).add(new THREE.Vector3(0, 0.08, 0));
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
  g.position.copy(p).add(new THREE.Vector3(0, 0.06, 0));
  scene.add(g);
  tw.add(dur, (k) => fill.scale.setScalar(Math.max(k, 0.01)), () => scene.remove(g));
}
