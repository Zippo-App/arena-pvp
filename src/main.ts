import * as THREE from 'three';
import { buildArena, PALETTE } from './arena';
import { ThirdPersonCamera } from './camera';
import { Input } from './input';
import { Player, PLAYER } from './player';
import { Dummy, Projectiles } from './combat';
import { Effects } from './fx';
import { Hud } from './hud';

// --- Renderer e scena ---
const canvas = document.getElementById('game') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(PALETTE.sky);
scene.fog = new THREE.Fog(PALETTE.sky, 45, 110);

const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.1, 300);

// Luce calda da "studio", come nella reference
scene.add(new THREE.HemisphereLight(0xfff1dc, 0x6b5a50, 1.4));
const sun = new THREE.DirectionalLight(0xfff0d8, 2.2);
sun.position.set(18, 30, 12);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
const sc = sun.shadow.camera;
sc.left = sc.bottom = -40; sc.right = sc.top = 40; sc.near = 1; sc.far = 90;
sun.shadow.bias = -0.0005;
scene.add(sun);

const arena = buildArena();
scene.add(arena.group);
const crystal = arena.group.getObjectByName('crystal')!;

// --- Gioco ---
const input = new Input(canvas);
const tpc = new ThirdPersonCamera(camera);
const player = new Player(arena.spawns[0]);
scene.add(player.model.root);
tpc.yaw = 0; // guarda verso il centro (nord)

const fx = new Effects(scene);
const shots = new Projectiles(scene, fx);
const hud = new Hud();
hud.setHp(player.hp, PLAYER.maxHp);

// Manichini per provare la mira: alcuni fermi, altri in movimento
const dummies = [
  new Dummy(new THREE.Vector3(-6, 0, 12)),
  new Dummy(new THREE.Vector3(6, 0, 12)),
  new Dummy(new THREE.Vector3(0, 0, 6), 3),
  new Dummy(new THREE.Vector3(0, 2.4, 0)),
  new Dummy(new THREE.Vector3(-12, 0, -4), 4),
  new Dummy(new THREE.Vector3(12, 0, -4), 4),
  new Dummy(new THREE.Vector3(0, 0, -18), 6),
  new Dummy(new THREE.Vector3(27, 3.2, -18)),
];
for (const d of dummies) scene.add(d.root);
const hitboxes = dummies.map((d) => d.hitbox);

const FIRE_RATE = 0.2;
let fireCd = 0;

// --- Menu / pausa ---
const overlay = document.getElementById('overlay')!;
document.getElementById('play')!.addEventListener('click', () => input.lock());
canvas.addEventListener('click', () => { if (!input.locked) input.lock(); });
document.addEventListener('pointerlockchange', () => overlay.classList.toggle('hidden', input.locked));

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// --- Loop principale ---
const timer = new THREE.Timer();
timer.connect(document);
const muzzle = new THREE.Vector3();

function frame(time?: number) {
  timer.update(time);
  const dt = Math.min(timer.getDelta(), 0.05);

  if (input.locked) tpc.look(input.mouseDX * input.sensitivity, input.mouseDY * input.sensitivity);
  player.update(dt, input, tpc.yaw, tpc.pitch, arena.colliders);
  // caduto fuori? torna allo spawn
  if (player.body.pos.y < -20) player.body.pos.copy(arena.spawns[0]);
  tpc.update(player.body.pos, arena.solids);

  fireCd -= dt;
  if (input.locked && input.fire && fireCd <= 0) {
    fireCd = FIRE_RATE;
    scene.updateMatrixWorld();
    player.model.muzzle.getWorldPosition(muzzle);
    const aim = tpc.aimPoint(arena.solids, hitboxes);
    shots.fire(muzzle, aim);
  }

  shots.update(dt, arena.solids, hitboxes, (e) => {
    hud.hit(e.kill);
    hud.damageNumber(e.point, camera, e.damage);
  });
  for (const d of dummies) d.update(dt, camera);
  fx.update(dt);

  crystal.rotation.y += dt * 0.8;
  crystal.position.y = 5.6 + Math.sin(timer.getElapsed() * 1.5) * 0.25;

  hud.setCooldown(player.dodgeCd / PLAYER.dodgeCooldown);
  hud.update(dt);
  input.endFrame();

  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
frame();
