import * as THREE from 'three';

/** Cielo a gradiente caldo, come lo sfondo "carta" delle concept art. */
export function makeSky() {
  const geo = new THREE.SphereGeometry(250, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color(0xb9c4c8) },
      mid: { value: new THREE.Color(0xe6dccd) },
      bottom: { value: new THREE.Color(0xd9cfc2) },
    },
    vertexShader: `varying vec3 vPos; void main() { vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform vec3 top; uniform vec3 mid; uniform vec3 bottom; varying vec3 vPos;
      void main() {
        float h = normalize(vPos).y;
        vec3 c = h > 0.0 ? mix(mid, top, smoothstep(0.0, 0.6, h)) : mix(mid, bottom, smoothstep(0.0, 0.2, -h));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(geo, mat);
  sky.renderOrder = -1;
  return sky;
}

/** Stormo di uccelli stilizzati che gira sopra l'arena (come nelle reference). */
export class Birds {
  group = new THREE.Group();
  private birds: { obj: THREE.Group; wingL: THREE.Object3D; wingR: THREE.Object3D; r: number; speed: number; phase: number; h: number }[] = [];

  constructor(n = 7) {
    const body = new THREE.MeshBasicMaterial({ color: 0x5e4a42 });
    const wing = new THREE.MeshBasicMaterial({ color: 0x3f8f6a, side: THREE.DoubleSide });
    for (let i = 0; i < n; i++) {
      const obj = new THREE.Group();
      const b = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.9, 5), body);
      b.rotation.x = Math.PI / 2;
      const wGeo = new THREE.PlaneGeometry(1.1, 0.4).translate(0.55, 0, 0);
      const wingL = new THREE.Mesh(wGeo, wing);
      const wingR = new THREE.Mesh(wGeo, wing);
      wingR.rotation.y = Math.PI;
      wingL.rotation.x = wingR.rotation.x = -Math.PI / 2;
      const pl = new THREE.Group(); pl.add(wingL);
      const pr = new THREE.Group(); pr.add(wingR);
      obj.add(b, pl, pr);
      this.group.add(obj);
      this.birds.push({ obj, wingL: pl, wingR: pr, r: 30 + Math.random() * 25, speed: 0.12 + Math.random() * 0.08, phase: Math.random() * Math.PI * 2, h: 22 + Math.random() * 10 });
    }
  }

  update(t: number) {
    for (const b of this.birds) {
      const a = b.phase + t * b.speed;
      b.obj.position.set(Math.cos(a) * b.r, b.h + Math.sin(t * 0.7 + b.phase) * 1.5, Math.sin(a) * b.r);
      b.obj.rotation.y = -a;
      const flap = Math.sin(t * 8 + b.phase) * 0.6;
      b.wingL.rotation.z = flap;
      b.wingR.rotation.z = -flap;
    }
  }
}
