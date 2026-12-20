import * as THREE from 'three';
import { buildArena, PALETTE } from './arena';
import { makeSky, Birds } from './sky';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ThirdPersonCamera } from './camera';
import { Input } from './input';
import { Player } from './player';
import { Dummy, Projectiles } from './combat';
import { Effects, Tweens, explosion } from './fx';
import { Hud } from './hud';
import { Net, randomRoomCode, ROOM_CODE_CHARS, type PlayerState } from './net';
import { RemotePlayer } from './remote';
import { HEROES, FIREBALL, ULT_DAMAGE, type ShotDef } from './heroes';
import { Abilities, ABILITY, type AbilityMsg, type AoeTarget } from './abilities';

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

scene.add(makeSky());
const birds = new Birds();
scene.add(birds.group);

// Bagliore (bloom) leggero sugli elementi luminosi: occhi, cristalli, fiamme
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.45, 0.5, 0.92);
composer.addPass(bloom);
composer.addPass(new OutputPass());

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
const tweens = new Tweens();
let heroIndex = Math.min(Number(localStorage.getItem('arena-hero') ?? 0) || 0, HEROES.length - 1);
let player = new Player(heroIndex);
let myName = '';
let kills = 0;
let deaths = 0;
let respawnAt = 0; // istante (ms) del respawn, in tempo reale
let killerName = '';
const dummies: Dummy[] = [];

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

function heroCards(containerId: string, onPick: (i: number) => void) {
  const box = $(containerId);
  box.innerHTML = '';
  HEROES.forEach((h, i) => {
    const c = document.createElement('div');
    c.className = 'hero-card' + (i === heroIndex ? ' sel' : '');
    c.style.setProperty('--c', '#' + h.look.glow.toString(16).padStart(6, '0'));
    c.innerHTML = `<h3>${h.name}</h3><div class="role">${h.role}</div><p>${h.desc}</p>
      <ul><li>Clic destro: ${h.abilities.rmb.name}</li><li>E: ${h.abilities.e.name}</li><li>Q: ${h.abilities.q.name}</li></ul>`;
    c.addEventListener('click', () => {
      heroIndex = i;
      localStorage.setItem('arena-hero', String(i));
      box.querySelectorAll('.hero-card').forEach((el, j) => el.classList.toggle('sel', j === i));
      onPick(i);
    });
    box.appendChild(c);
  });
}
heroCards('hero-pick', () => {});
heroCards('hero-swap', () => swapHero());

/** cambia eroe durante la partita: rinasce subito con il nuovo personaggio */
function swapHero() {
  if (mode === 'menu' || player.hero === HEROES[heroIndex]) return;
  scene.remove(player.model.root);
  const k = kills, d = deaths;
  player = new Player(heroIndex);
  kills = k; deaths = d;
  scene.add(player.model.root);
  const sp = pickSpawn();
  player.respawn(sp, tpc.yaw);
  setupHeroHud();
  sendState();
}

function setupHeroHud() {
  const h = player.hero;
  hud.buildSlots(`${h.name} · ${h.role}`, [
    ['DESTRO', h.abilities.rmb.name, false],
    ['E', h.abilities.e.name, false],
    ['SHIFT', 'Schivata', false],
    ['Q', h.abilities.q.name, true],
  ]);
  hud.setHp(player.hp, player.maxHp);
}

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
  player = new Player(heroIndex);
  scene.add(player.model.root);
  const sp = pickSpawn();
  player.respawn(sp, sp.z > 0 ? 0 : Math.PI);
  player.protection = 0;
  tpc.yaw = sp.z > 0 ? 0 : Math.PI;
  setupHeroHud();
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
  n.onShot = (_id, s) => {
    shots.fire(new THREE.Vector3(...s.o), new THREE.Vector3(...s.t), s.k === 1 ? FIREBALL : (HEROES[s.h] ?? HEROES[0]).shot, false);
  };
  n.onAbility = (_id, a) => abilities.play(a, false);
  n.onHit = (from, h) => {
    if (player.dead) return;
    const killed = player.takeDamage(h.dmg, h.kb);
    hud.hurt();
    hud.setHp(player.hp, player.maxHp);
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
    n: myName, c: heroIndex, p: r3(b.pos), v: r3(b.vel), y: +tpc.yaw.toFixed(3), pi: +tpc.pitch.toFixed(3),
    hp: player.hp, a: player.aiming > 0.5 ? 1 : 0, g: b.grounded ? 1 : 0, dead: player.dead ? 1 : 0, k: kills, d: deaths,
  };
  net.sendState(s);
}

// --- Abilità ---
function dealt(point: THREE.Vector3, dmg: number) {
  player.ult = Math.min(1, player.ult + dmg / ULT_DAMAGE);
  hud.damageNumber(point, camera, dmg);
  hud.hit(false);
}

/** bersagli dei danni ad area: giocatori remoti vivi + manichini */
function aoeTargets(): AoeTarget[] {
  const list: AoeTarget[] = [];
  for (const r of remotes.values()) {
    if (!r.alive) continue;
    list.push({ pos: r.model.root.position, apply: (dmg, kb) => net?.sendHit(r.id, { dmg, kb }) });
  }
  for (const d of dummies) {
    if (!d.alive) continue;
    list.push({ pos: d.root.position, apply: (dmg) => d.damage(dmg) });
  }
  return list;
}

const abilities = new Abilities(scene, fx, tweens, arena, aoeTargets, dealt);
shots.onExplode = (p, def, owned) => {
  explosion(scene, tweens, fx, p, def.aoe!.radius, def.color);
  if (owned) abilities.aoe(p, def.aoe!.radius, def.aoe!.damage, 6, 5);
};

function cast(m: AbilityMsg) {
  abilities.play(m, true);
  net?.sendAbility(m);
}

function shoot(def: ShotDef, kind: 0 | 1) {
  scene.updateMatrixWorld();
  player.model.muzzle.getWorldPosition(muzzle);
  const targets = [...dummies.map((d) => d.hitbox), ...[...remotes.values()].filter((r) => r.alive).map((r) => r.hitbox)];
  const aim = tpc.aimPoint(arena.solids, targets);
  shots.fire(muzzle, aim, def, true);
  net?.sendShot({ o: r3(muzzle), t: r3(aim), h: heroIndex, k: kind });
}

const v3 = (v: THREE.Vector3) => r3(v);

const DEBUG = new URLSearchParams(location.search).has('debug'); // ?debug: ultimate sempre carica, per le prove

function useAbilities() {
  if (!input.locked || player.dead) return;
  if (DEBUG) player.ult = 1;
  const h = player.hero;
  const b = player.body;
  const fwd = tpc.forward();
  if (input.hit('Mouse2') && player.cdR === 0) {
    player.cdR = h.abilities.rmb.cd;
    if (h.id === 'earth') {
      cast({ k: 'slam', p: v3(b.pos) });
    } else {
      b.vel.y = 13;
      b.vel.addScaledVector(fwd, 4);
      player.floatT = 1.6;
      cast({ k: 'wings', p: v3(b.pos) });
    }
  }
  if (input.hit('KeyE') && player.cdE === 0) {
    player.cdE = h.abilities.e.cd;
    if (h.id === 'earth') {
      const snapped = Math.round(tpc.yaw / (Math.PI / 2)) * (Math.PI / 2);
      const at = b.pos.clone().addScaledVector(fwd, ABILITY.wall.dist);
      cast({ k: 'wall', p: v3(at), y: snapped });
    } else {
      shoot(FIREBALL, 1);
    }
  }
  if (input.hit('KeyQ') && player.ult >= 1) {
    player.ult = 0;
    if (h.id === 'earth') {
      // il macigno cade dove si mira (entro la gittata)
      const aim = tpc.aimPoint(arena.solids);
      const from = b.pos.clone();
      const dir = aim.clone().sub(from);
      if (dir.length() > ABILITY.rockfall.range) aim.copy(from.addScaledVector(dir.normalize(), ABILITY.rockfall.range));
      aim.y = groundHeight(aim);
      cast({ k: 'rockfall', p: v3(aim) });
    } else {
      b.vel.y = 9;
      player.floatT = 2.2;
      cast({ k: 'nova', p: v3(b.pos) });
    }
  }
}

/** altezza del terreno sotto un punto (cima dei blocchi o pavimento) */
function groundHeight(p: THREE.Vector3) {
  let y = 0;
  for (const c of arena.colliders) {
    if (p.x >= c.min.x && p.x <= c.max.x && p.z >= c.min.z && p.z <= c.max.z && c.max.y <= p.y + 0.3 && c.max.y > y) y = c.max.y;
  }
  return y;
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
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
        hud.setHp(player.hp, player.maxHp);
        sendState();
      }
    }

    fireCd -= dt;
    if (input.locked && input.fire && fireCd <= 0 && !player.dead) {
      fireCd = player.hero.fireRate;
      shoot(player.hero.shot, 0);
    }
    useAbilities();

    for (const r of remotes.values()) r.update(dt);
    const targets = [
      ...dummies.map((d) => d.hitbox),
      ...[...remotes.values()].filter((r) => r.alive).map((r) => r.hitbox),
      ...(player.dead ? [] : [player.hitbox]),
    ];
    shots.update(dt, arena.solids, targets, (e) => {
      if (e.remoteId) net?.sendHit(e.remoteId, { dmg: e.damage });
      player.ult = Math.min(1, player.ult + e.damage / ULT_DAMAGE);
      hud.hit(e.kill);
      hud.damageNumber(e.point, camera, e.damage);
    }, player.hitbox);
    for (const d of dummies) d.update(dt, camera);

    sendTimer -= dt;
    if (sendTimer <= 0) { sendTimer = SEND_RATE; sendState(); }

    const h = player.hero;
    hud.setSlots([player.cdR / h.abilities.rmb.cd, player.cdE / h.abilities.e.cd, player.dodgeCd / h.dodge.cd, player.ult]);
    const tab = input.down('Tab');
    hud.showScoreboard(tab, tab ? [
      { name: myName, k: kills, d: deaths, me: true },
      ...[...remotes.values()].filter((r) => r.state).map((r) => ({ name: r.name, k: r.state!.k, d: r.state!.d, me: false })),
    ] : []);
  }

  fx.update(dt);
  tweens.update(dt);
  crystal.rotation.y += dt * 0.8;
  crystal.position.y = 5.6 + Math.sin(t * 1.5) * 0.25;
  hud.update(dt);
  input.endFrame();

  birds.update(t);
  composer.render();
  requestAnimationFrame(frame);
}
frame();
