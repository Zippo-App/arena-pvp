import * as THREE from 'three';

/** Telecamera in terza persona sopra la spalla destra, con mirino al centro dello schermo. */
export class ThirdPersonCamera {
  yaw = 0;
  pitch = -0.1;
  private ray = new THREE.Raycaster();
  readonly pivot = new THREE.Vector3();
  private offset = new THREE.Vector3(1.1, 0.45, 4.2);

  constructor(public cam: THREE.PerspectiveCamera) {}

  look(dx: number, dy: number) {
    this.yaw -= dx;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy, -1.25, 1.1);
  }

  /** direzione "avanti" sul piano orizzontale */
  forward(out = new THREE.Vector3()) {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  update(target: THREE.Vector3, solids: THREE.Object3D[]) {
    this.pivot.set(target.x, target.y + 1.7, target.z);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ'));
    const desired = this.offset.clone().applyQuaternion(q);
    const dist = desired.length();
    desired.normalize();
    // evita che la telecamera entri nei muri
    this.ray.set(this.pivot, desired);
    this.ray.far = dist;
    const hit = this.ray.intersectObjects(solids, false)[0];
    const d = hit ? Math.max(hit.distance - 0.25, 0.4) : dist;
    this.cam.position.copy(this.pivot).addScaledVector(desired, d);
    this.cam.quaternion.copy(q);
  }

  /** punto del mondo sotto il mirino */
  aimPoint(solids: THREE.Object3D[], extra: THREE.Object3D[] = []) {
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.cam.quaternion);
    this.ray.set(this.cam.position, dir);
    // ignora ciò che sta tra la telecamera e il personaggio
    this.ray.near = this.cam.position.distanceTo(this.pivot);
    this.ray.far = 200;
    const hit = this.ray.intersectObjects([...solids, ...extra], true).find((h) => h.object.name !== 'outline');
    this.ray.near = 0;
    return hit ? hit.point : this.cam.position.clone().addScaledVector(dir, 200);
  }
}
