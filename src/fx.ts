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
