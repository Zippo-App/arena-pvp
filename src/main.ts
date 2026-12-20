import * as THREE from 'three';
import { buildArena, PALETTE } from './arena';
import { ThirdPersonCamera } from './camera';
import { Input } from './input';
import { Player, PLAYER } from './player';
import { Dummy, Projectiles } from './combat';
import { Effects } from './fx';
import { Hud } from './hud';
import { Net, randomRoomCode, ROOM_CODE_CHARS, type PlayerState } from './net';
import { LOOKS, RemotePlayer } from './remote';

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

// --- Stato di gioco ---
type Mode = 'menu' | 'solo' | 'online';
let mode: Mode = 'menu';
let net: Net | null = null;
const remotes = new Map<string, RemotePlayer>();
const input = new Input(canvas);
const tpc = new ThirdPersonCamera(camera);
const fx = new Effects(scene);
const shots = new Projectiles(scene, fx);
const hud = new Hud();
const lookIndex = Math.floor(Math.random() * LOOKS.length);
let player = new Player(arena.spawns[0], LOOKS[lookIndex]);
let myName = '';
let kills = 0;
let deaths = 0;
let respawnAt = 0; // istante (ms) del respawn, in tempo reale
let killerName = '';
const dummies: Dummy[] = [];

const FIRE_RATE = 0.2;
const SEND_RATE = 1 / 20;
let fireCd = 0;
let sendTimer = 0;

// --- Menu ---
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const overlay = $('overlay');
const menu = $('menu');
const pause = $('pause');
const nameInput = $<HTMLInputElement>('name');
const codeInput = $<HTMLInputElement>('code');
const menuMsg = $('menu-msg');

nameInput.value = localStorage.getItem('arena-name') ?? `Eroe${Math.floor(Math.random() * 900 + 100)}`;
const hashCode = location.hash.slice(1).toUpperCase();
if (hashCode) {
  codeInput.value = hashCode;
  menuMsg.textContent = `Sei stato invitato nella stanza ${hashCode}: premi "Entra"`;
}
codeInput.addEventListener('input', () => {
  codeInput.value = [...codeInput.value.toUpperCase()].filter((c) => ROOM_CODE_CHARS.includes(c)).join('');
});

function readName() {
  myName = nameInput.value.trim().slice(0, 14) || 'Eroe';
  localStorage.setItem('arena-name', myName);
}

$('btn-solo').addEventListener('click', () => { readName(); start('solo'); });
$('btn-create').addEventListener('click', () => { readName(); start('online', randomRoomCode()); });
$('btn-join').addEventListener('click', () => {
  readName();
  if (codeInput.value.length !== 4) { menuMsg.textContent = 'Il codice è di 4 caratteri'; return; }
  start('online', codeInput.value);
});
codeInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btn-join').click(); });
$('play').addEventListener('click', () => input.lock());
$('btn-quit').addEventListener('click', () => {
  net?.leave();
  history.replaceState(null, '', location.pathname);
  location.reload();
});
$('btn-copy').addEventListener('click', async () => {
  if (!net) return;
  const url = `${location.origin}${location.pathname}#${net.code}`;
  await navigator.clipboard.writeText(url).catch(() => {});
  $('btn-copy').textContent = 'Link copiato!';
  setTimeout(() => ($('btn-copy').textContent = "Copia link d'invito"), 1500);
});
canvas.addEventListener('click', () => { if (mode !== 'menu' && !input.locked) input.lock(); });

document.addEventListener('pointerlockchange', () => {
  if (mode === 'menu') return;
  overlay.classList.toggle('hidden', input.locked);
  menu.classList.add('hidden');
  pause.classList.toggle('hidden', input.locked);
});

function start(m: Mode, code?: string) {
  mode = m;
  if (m === 'solo') {
    // manichini per provare la mira: alcuni fermi, altri in movimento
    const spots: [number, number, number, number][] = [
      [-6, 0, 12, 0], [6, 0, 12, 0], [0, 0, 6, 3], [0, 2.4, 0, 0],
      [-12, 0, -4, 4], [12, 0, -4, 4], [0, 0, -18, 6], [27, 3.2, -18, 0],
    ];
    for (const [x, y, z, mv] of spots) {
      const d = new Dummy(new THREE.Vector3(x, y, z), mv);
      dummies.push(d);
      scene.add(d.root);
    }
    hud.setRoom('Allenamento');
    $('btn-copy').classList.add('hidden');
    $('room-info').textContent = 'Modalità allenamento';
  } else {
    net = new Net(code!, new URLSearchParams(location.search).has('locale'));
    history.replaceState(null, '', `#${code}`);
    $('room-info').innerHTML = `Codice stanza<b>${code}</b>Condividilo con i tuoi amici`;
    setupNet(net);
  }
  scene.add(player.model.root);
  const sp = pickSpawn();
  player.respawn(sp, sp.z > 0 ? 0 : Math.PI);
  player.protection = 0;
  tpc.yaw = sp.z > 0 ? 0 : Math.PI;
  hud.setHp(player.hp, PLAYER.maxHp);
  menu.classList.add('hidden');
  input.lock();
  updateRoomBadge();
}

/** sceglie lo spawn più lontano dagli avversari vivi */
function pickSpawn() {
  const enemies = [...remotes.values()].filter((r) => r.alive).map((r) => r.model.root.position);
  if (enemies.length === 0) return arena.spawns[Math.floor(Math.random() * arena.spawns.length)];
  let best = arena.spawns[0], bestD = -1;
  for (const s of arena.spawns) {
    const d = Math.min(...enemies.map((e) => e.distanceTo(s)));
    if (d > bestD) { bestD = d; best = s; }
  }
  return best;
}

function nameOf(id: string) {
  if (net && id === net.selfId) return myName;
  return remotes.get(id)?.name ?? '???';
}

function updateRoomBadge() {
  if (!net) return;
  const n = net.peerCount;
  hud.setRoom(`Stanza <b>${net.code}</b> · ${n + 1} ${n === 0 ? 'giocatore (in attesa di amici…)' : 'giocatori'}`);
}
setInterval(updateRoomBadge, 1000);

// --- Rete ---
function setupNet(n: Net) {
  n.onState = (id, s) => {
    let r = remotes.get(id);
    if (!r) { r = new RemotePlayer(id, scene, s.c); remotes.set(id, r); }
    r.receive(s);
  };
  n.onShot = (id, s) => {
    const r = remotes.get(id);
    shots.fire(new THREE.Vector3(...s.o), new THREE.Vector3(...s.t), r?.look.glow ?? 0xffffff, false);
  };
  n.onHit = (from, h) => {
    if (player.dead) return;
    const killed = player.takeDamage(h.dmg);
    hud.hurt();
    hud.setHp(player.hp, PLAYER.maxHp);
    if (killed) {
      deaths++;
      respawnAt = performance.now() + 3000;
      killerName = nameOf(from);
      n.sendKill({ victim: n.selfId, killer: from });
      hud.killFeed(killerName, myName, true);
      sendState();
    }
  };
  n.onKill = (k) => {
    const mine = k.killer === n.selfId;
    if (mine) { kills++; hud.hit(true); }
    hud.killFeed(nameOf(k.killer), nameOf(k.victim), mine);
  };
  n.onJoin = () => { updateRoomBadge(); sendState(); };
  n.onLeave = (id) => {
    remotes.get(id)?.dispose();
    remotes.delete(id);
    updateRoomBadge();
  };
}

const r3 = (v: THREE.Vector3): [number, number, number] => [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)];

function sendState() {
  if (!net) return;
  const b = player.body;
  const s: PlayerState = {
    n: myName, c: lookIndex, p: r3(b.pos), v: r3(b.vel), y: +tpc.yaw.toFixed(3), pi: +tpc.pitch.toFixed(3),
    hp: player.hp, a: player.aiming > 0.5 ? 1 : 0, g: b.grounded ? 1 : 0, dead: player.dead ? 1 : 0, k: kills, d: deaths,
  };
  net.sendState(s);
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// --- Loop principale ---
const timer = new THREE.Timer();
timer.connect(document);
const muzzle = new THREE.Vector3();
// telecamera del menu: gira lentamente attorno all'arena
const menuCam = (t: number) => {
  camera.position.set(Math.sin(t * 0.05) * 30, 14, Math.cos(t * 0.05) * 30);
  camera.lookAt(0, 2, 0);
};

function frame(time?: number) {
  timer.update(time);
  const dt = Math.min(timer.getDelta(), 0.05);
  const t = timer.getElapsed();

  if (mode === 'menu') {
    menuCam(t);
  } else {
    if (input.locked) tpc.look(input.mouseDX * input.sensitivity, input.mouseDY * input.sensitivity);
    player.update(dt, input, tpc.yaw, tpc.pitch, arena.colliders);
    if (player.body.pos.y < -20) player.body.pos.copy(pickSpawn());
    tpc.update(player.body.pos, arena.solids);

    // morte e respawn
    if (player.dead) {
      const left = (respawnAt - performance.now()) / 1000;
      hud.setDeath(`Eliminato da ${killerName}`, `Rientri tra ${Math.max(0, Math.ceil(left))}…`);
      if (left <= 0) {
        const sp = pickSpawn();
        player.respawn(sp, tpc.yaw);
        hud.setDeath(null);
        hud.setHp(player.hp, PLAYER.maxHp);
        sendState();
      }
    }

    fireCd -= dt;
    if (input.locked && input.fire && fireCd <= 0 && !player.dead) {
      fireCd = FIRE_RATE;
      scene.updateMatrixWorld();
      player.model.muzzle.getWorldPosition(muzzle);
      const targets = [...dummies.map((d) => d.hitbox), ...[...remotes.values()].filter((r) => r.alive).map((r) => r.hitbox)];
      const aim = tpc.aimPoint(arena.solids, targets);
      shots.fire(muzzle, aim, LOOKS[lookIndex].glow, true);
      net?.sendShot({ o: r3(muzzle), t: r3(aim) });
    }

    for (const r of remotes.values()) r.update(dt);
    const targets = [
      ...dummies.map((d) => d.hitbox),
      ...[...remotes.values()].filter((r) => r.alive).map((r) => r.hitbox),
      ...(player.dead ? [] : [player.hitbox]),
    ];
    shots.update(dt, arena.solids, targets, (e) => {
      if (e.remoteId) net?.sendHit(e.remoteId, { dmg: e.damage });
      hud.hit(e.kill);
      hud.damageNumber(e.point, camera, e.damage);
    }, player.hitbox);
    for (const d of dummies) d.update(dt, camera);

    sendTimer -= dt;
    if (sendTimer <= 0) { sendTimer = SEND_RATE; sendState(); }

    hud.setCooldown(player.dodgeCd / PLAYER.dodgeCooldown);
    const tab = input.down('Tab');
    hud.showScoreboard(tab, tab ? [
      { name: myName, k: kills, d: deaths, me: true },
      ...[...remotes.values()].filter((r) => r.state).map((r) => ({ name: r.name, k: r.state!.k, d: r.state!.d, me: false })),
    ] : []);
  }

  fx.update(dt);
  crystal.rotation.y += dt * 0.8;
  crystal.position.y = 5.6 + Math.sin(t * 1.5) * 0.25;
  hud.update(dt);
  input.endFrame();

  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
frame();
