import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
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
import { Effects, Tweens, explosion, setGround } from './fx';
import { Hud } from './hud';
import { Net, randomRoomCode, ROOM_CODE_CHARS, type PlayerState } from './net';
import { RemotePlayer } from './remote';
import { HEROES, SPECIAL_SHOTS, ULT_DAMAGE, MATCH_KILLS, dps, type ShotDef, type Slot } from './heroes';
import { Abilities, ABILITY, type AbilityMsg, type AoeTarget } from './abilities';
import { pointBlocked } from './physics';
import { loadModels, setAvatarFx, SLAB_TIMING } from './models';

// --- Renderer e scena ---
const canvas = document.getElementById('game') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
// resa dei colori cinematografica: luci forti senza bruciare i bianchi
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;

const scene = new THREE.Scene();
scene.background = new THREE.Color(PALETTE.sky);
scene.fog = new THREE.Fog(PALETTE.sky, 45, 110);

const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.1, 300);

// riflessi morbidi per i materiali realistici degli eroi (stoffa, cuoio, metallo)
{
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.5;
  pm.dispose();
}

// Luce del giorno: cielo azzurro, rimbalzo caldo dal terreno, sole del pomeriggio
scene.add(new THREE.HemisphereLight(0xcfe2ff, 0x8a7458, 0.8));
const sun = new THREE.DirectionalLight(0xfff1dc, 2.6);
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
setGround(arena.solids.slice());
scene.add(arena.group);
const crystal = arena.group.getObjectByName('crystal')!;

// --- Stato di gioco ---
type Mode = 'menu' | 'gallery' | 'solo' | 'online';
let mode: Mode = 'menu';
let net: Net | null = null;
const remotes = new Map<string, RemotePlayer>();
const input = new Input(canvas);
const tpc = new ThirdPersonCamera(camera);
const fx = new Effects(scene);
const shakeV = new THREE.Vector3();
setAvatarFx(fx);
const shots = new Projectiles(scene, fx);
const hud = new Hud();
const tweens = new Tweens();
let heroIndex = Math.min(Number(localStorage.getItem('arena-hero') ?? 0) || 0, HEROES.length - 1);
let player = makePlayer(heroIndex);
let myName = '';
let kills = 0;
let deaths = 0;
let respawnAt = 0; // istante (ms) del respawn, in tempo reale
let killerName = '';
let dummies: Dummy[] = [];
// scontro: chi arriva per primo a MATCH_KILLS uccisioni vince
let matchNo = 0;
let intermission = false;
let nextMatchAt = 0;

const SEND_RATE = 1 / 20;
let fireCd = 0;
let sendTimer = 0;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const overlay = $('overlay');
const panels = ['menu', 'gallery', 'pause', 'results'].map((id) => $(id));
const showPanel = (id: string | null) => {
  for (const p of panels) p.classList.toggle('hidden', p.id !== id);
  overlay.classList.toggle('hidden', id === null);
  overlay.classList.toggle('gallery', id === 'gallery');
  document.body.classList.toggle('in-gallery', id === 'gallery');
};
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

function setHero(i: number) {
  heroIndex = i;
  localStorage.setItem('arena-hero', String(i));
  document.querySelectorAll('.heroes .hero-card').forEach((el) => el.classList.toggle('sel', Number((el as HTMLElement).dataset.i) === i));
}

function heroCards(containerId: string) {
  const box = $(containerId);
  box.innerHTML = '';
  HEROES.forEach((h, i) => {
    const c = document.createElement('div');
    c.className = 'hero-card' + (i === heroIndex ? ' sel' : '');
    c.dataset.i = String(i);
    c.style.setProperty('--c', hex(h.look.glow));
    c.innerHTML = `<h3>${h.name}</h3><div class="role">${h.role}</div>`;
    c.addEventListener('click', () => setHero(i));
    box.appendChild(c);
  });
}
heroCards('hero-pick');
heroCards('hero-next');

function setupHeroHud() {
  const h = player.hero;
  hud.buildSlots(`${h.name} · ${h.role}`, [
    ['SHIFT', h.dodge.name, h.dodge.icon, false],
    ['DESTRO', h.abilities.rmb.name, h.abilities.rmb.icon, false],
    ['E', h.abilities.e.name, h.abilities.e.icon, false],
    ['F', h.abilities.f.name, h.abilities.f.icon, false],
    ['Q', h.abilities.q.name, h.abilities.q.icon, true],
  ]);
  hud.setHp(player.hp, player.maxHp);
}

// --- Caricamento dei modelli 3D ---
const menuButtons = ['btn-create', 'btn-solo', 'btn-join', 'btn-gallery'].map((id) => $<HTMLButtonElement>(id));
for (const b of menuButtons) b.disabled = true;
const oldMsg = menuMsg.textContent;
menuMsg.textContent = 'Caricamento degli eroi… 0%';
loadModels((k) => (menuMsg.textContent = `Caricamento degli eroi… ${Math.round(k * 100)}%`))
  .catch((e) => console.error('Modelli 3D non caricati, uso quelli semplici', e))
  .finally(() => {
    for (const b of menuButtons) b.disabled = false;
    menuMsg.textContent = oldMsg;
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
  history.replaceState(null, '', location.pathname + location.search);
  location.reload();
});
$('btn-copy').addEventListener('click', async () => {
  if (!net) return;
  const url = `${location.origin}${location.pathname}#${net.code}`;
  await navigator.clipboard.writeText(url).catch(() => {});
  $('btn-copy').textContent = 'Link copiato!';
  setTimeout(() => ($('btn-copy').textContent = "Copia link d'invito"), 1500);
});
canvas.addEventListener('click', () => { if ((mode === 'solo' || mode === 'online') && !intermission && !input.locked) input.lock(); });

document.addEventListener('pointerlockchange', () => {
  if (mode !== 'solo' && mode !== 'online') return;
  if (intermission) return;
  if (input.locked) $('play').textContent = 'Riprendi';
  showPanel(input.locked ? null : 'pause');
});

function placePlayer() {
  scene.remove(player.model.root);
  player = makePlayer(heroIndex);
  scene.add(player.model.root);
  const sp = pickSpawn();
  const yaw = sp.z > 0 ? 0 : Math.PI;
  player.respawn(sp, yaw);
  player.protection = 0;
  tpc.yaw = yaw;
  tpc.pitch = -0.1;
  setupHeroHud();
}

function start(m: 'solo' | 'online', code?: string) {
  leaveGallery();
  mode = m;
  if (m === 'solo') {
    // manichini per provare la mira: alcuni fermi, altri in movimento
    const spots: [number, number, number, number][] = [
      [-6, 0, 12, 0], [6, 0, 12, 0], [0, 0, 6, 3], [0, 2.4, 0, 0],
      [-12, 0, -4, 4], [12, 0, -4, 4], [0, 0, -18, 6], [27, 3.2, -18, 0],
    ];
    dummies = spots.map(([x, y, z, mv]) => new Dummy(new THREE.Vector3(x, y, z), mv));
    for (const d of dummies) scene.add(d.root);
    hud.setRoom('Allenamento');
    $('btn-copy').classList.add('hidden');
    $('room-info').textContent = 'Modalità allenamento · per cambiare eroe esci al menu';
  } else {
    net = new Net(code!, new URLSearchParams(location.search).has('locale'));
    history.replaceState(null, '', `${location.search}#${code}`);
    $('room-info').innerHTML = `Codice stanza<b>${code}</b>Condividilo con i tuoi amici`;
    setupNet(net);
  }
  placePlayer();
  showPanel(null);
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
  const who = n === 0 ? 'giocatore (in attesa di amici…)' : 'giocatori';
  hud.setRoom(`Stanza <b>${net.code}</b> · ${n + 1} ${who} · Prima a <b>${MATCH_KILLS}</b> uccisioni · Tu: <b>${kills}</b>`);
}
setInterval(updateRoomBadge, 1000);

// --- Scontri ---
function scoreRows() {
  return [
    { name: myName, hero: player.hero.name, k: kills, d: deaths, me: true },
    ...[...remotes.values()].filter((r) => r.state && r.state.m === matchNo).map((r) => ({ name: r.name, hero: r.hero.name, k: r.state!.k, d: r.state!.d, me: false })),
  ].sort((a, b) => b.k - a.k || a.d - b.d);
}

function endMatch(winner: string) {
  if (intermission || mode !== 'online') return;
  intermission = true;
  nextMatchAt = performance.now() + 12000;
  const rows = scoreRows();
  $('results-title').textContent = winner === myName ? 'HAI VINTO!' : `VINCE ${winner.toUpperCase()}`;
  $('results-table').innerHTML = '<tr><th>Giocatore</th><th>Eroe</th><th>Uccisioni</th><th>Morti</th></tr>' +
    rows.map((r) => `<tr class="${r.me ? 'me' : ''}"><td>${esc(r.name)}</td><td>${r.hero}</td><td>${r.k}</td><td>${r.d}</td></tr>`).join('');
  document.exitPointerLock();
  showPanel('results');
}

function startNextMatch() {
  intermission = false;
  matchNo++;
  kills = 0;
  deaths = 0;
  hud.setDeath(null);
  placePlayer();
  sendState();
  showPanel('pause');
  $('play').textContent = 'Inizia lo scontro';
}

function checkEnd() {
  if (mode !== 'online' || intermission) return;
  if (kills >= MATCH_KILLS) {
    net?.sendEnd({ m: matchNo, winner: myName });
    endMatch(myName);
    return;
  }
  for (const r of remotes.values()) {
    if (r.state && r.state.m === matchNo && r.state.k >= MATCH_KILLS) { endMatch(r.name); return; }
  }
}

// --- Rete ---
function setupNet(n: Net) {
  n.onState = (id, s) => {
    let r = remotes.get(id);
    if (!r) { r = new RemotePlayer(id, scene, s.c); remotes.set(id, r); }
    r.receive(s);
    // siamo appena entrati in una stanza dove si gioca già da qualche scontro
    if (s.m > matchNo && !intermission) { matchNo = s.m; kills = 0; deaths = 0; }
  };
  n.onShot = (id, s) => {
    const r = remotes.get(id);
    // l'animazione di roccia e palla di fuoco parte già con il messaggio dell'abilità
    const h = HEROES[s.h] ?? HEROES[0];
    if (s.k === 'base' ? h.id !== 'earth' : s.k !== 'fireball' && s.k !== 'thunderbolt' && s.k !== 'hex') r?.model.playAbility(s.k);
    const def = s.k === 'base' ? h.shot : SPECIAL_SHOTS[s.k];
    if (def) shots.fire(new THREE.Vector3(...s.o), new THREE.Vector3(...s.t), def, false, 1, (Math.random() < 0.5 ? -0.6 : 0.6));
  };
  n.onAbility = (id, a) => {
    if (!(a.k === 'flystep' && !a.i) && a.k !== 'hurrpos') remotes.get(id)?.model.playAbility(a.k);
    abilities.play(a, false);
  };
  n.onHit = (from, h) => {
    if (player.dead || intermission) return;
    const killed = player.takeDamage(h.dmg, h.kb, h.slow);
    if (h.blind && !player.dead) hud.setBlind(h.blind);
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
    if (mine && !intermission) { kills++; hud.hit(true); }
    hud.killFeed(nameOf(k.killer), nameOf(k.victim), mine);
  };
  n.onEnd = (e) => { if (e.m === matchNo) endMatch(e.winner); };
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
    m: matchNo, fl: player.flags,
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
    if (!r.targetable) continue;
    list.push({ pos: r.model.root.position, apply: (dmg, kb, slow, blind) => net?.sendHit(r.id, { dmg, kb, slow, blind }), hl: (on) => r.model.setHighlight(on) });
  }
  for (const d of dummies) {
    if (!d.alive) continue;
    list.push({ pos: d.root.position, apply: (dmg) => { if (dmg > 0) d.damage(dmg); }, hl: (on) => d.setHighlight(on) });
  }
  return list;
}

const abilities = new Abilities(scene, fx, tweens, arena, aoeTargets, dealt, (m) => net?.sendAbility(m));
shots.onExplode = (p, def, owned) => {
  explosion(scene, tweens, fx, p, def.aoe!.radius, def.color, def.el);
  if (owned) abilities.aoe(p, def.aoe!.radius, def.aoe!.damage, 6, 5);
};

function cast(m: AbilityMsg) {
  if (!(m.k === 'flystep' && !m.i)) player.model.playAbility(m.k);
  abilities.play(m, true);
  net?.sendAbility(m);
}

const muzzle = new THREE.Vector3();
function liveTargets() {
  return [...dummies.map((d) => d.hitbox), ...[...remotes.values()].filter((r) => r.targetable).map((r) => r.hitbox)];
}

// anteprima dei personaggi: eroe vicino ai manichini, che mira sempre a quello centrale
const G_POS = new THREE.Vector3(0, 0, 11);
const G_TARGET = new THREE.Vector3(0, 1.3, 7);

/** punto mirato: il centro dello schermo, oppure il manichino centrale nell'anteprima */
function aimAt(withTargets = true) {
  if (mode === 'gallery') return G_TARGET.clone();
  return tpc.aimPoint(arena.solids, withTargets ? liveTargets() : []);
}

/** spara verso il mirino; spread = deviazione orizzontale (radianti); from = mano o punto di partenza */
function shoot(def: ShotDef, kind: string, spread = 0, from?: THREE.Object3D | THREE.Vector3, tilt = 0) {
  scene.updateMatrixWorld();
  if (from instanceof THREE.Vector3) muzzle.copy(from);
  else (from ?? player.model.muzzle).getWorldPosition(muzzle);
  const aim = aimAt();
  if (spread) {
    const d = aim.clone().sub(muzzle);
    const len = d.length();
    d.normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), spread).add(new THREE.Vector3(0, (Math.random() - 0.5) * 0.04, 0));
    aim.copy(muzzle).addScaledVector(d.normalize(), len);
  }
  shots.fire(muzzle, aim, def, true, player.damageMul, tilt);
  net?.sendShot({ o: r3(muzzle), t: r3(aim), h: heroIndex, k: kind });
}

/** attacco base: ogni eroe ha il suo */
function fireBase() {
  const h = player.hero;
  const fwd = tpc.forward();
  switch (h.id) {
    case 'earth': {
      // solleva un masso dal terreno e lo lancia dove si mira
      const at = player.body.pos.clone().addScaledVector(fwd, 0.6);
      cast({ k: 'slab', p: r3(at) });
      tweens.add(SLAB_TIMING.release, () => {}, () => {
        if (!player.dead) shoot(h.shot, 'base', 0, player.model.muzzle.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.12, 0)));
      });
      break;
    }
    case 'fire': {
      // tre fiammelle; si riusa quando sono sparite tutte
      if (shots.countOwned(h.shot) > 0) return false;
      player.model.playAbility('base');
      [-0.07, 0, 0.07].forEach((sp, i) => tweens.add(i * 0.05 + 0.001, () => {}, () => { if (!player.dead) shoot(h.shot, 'base', sp); }));
      break;
    }
    default: {
      // colpi alternati destra/sinistra
      player.model.playAbility('base');
      const left = player.model.activeHand === player.model.muzzleL;
      shoot(h.shot, 'base', 0, player.model.activeHand, h.id === 'shadow' ? (left ? 0.6 : -0.6) : 0);
    }
  }
  return true;
}

/** posizione nel mondo della mano destra */
function handPos() {
  scene.updateMatrixWorld();
  return player.model.muzzle.getWorldPosition(new THREE.Vector3());
}

/** groundHeight: altezza del terreno sotto un punto (cima dei blocchi o pavimento) */
function groundHeight(p: THREE.Vector3) {
  let y = 0;
  for (const c of arena.colliders) {
    if (p.x >= c.min.x && p.x <= c.max.x && p.z >= c.min.z && p.z <= c.max.z && c.max.y <= p.y + 0.3 && c.max.y > y) y = c.max.y;
  }
  return y;
}

/** punto a terra dove si mira, entro una gittata */
function aimGround(range: number) {
  const aim = aimAt(false);
  const from = player.body.pos.clone();
  const dir = aim.clone().sub(from);
  if (dir.length() > range) aim.copy(from.addScaledVector(dir.normalize(), range));
  aim.y = groundHeight(aim);
  return aim;
}

/** bersaglio sotto il mirino, entro un angolo (Back Stab, Electric Chain) */
function aimedTarget(range: number, angle: number, exclude: AoeTarget[] = []) {
  const eye = camera.position.clone();
  const dir = aimAt(false).sub(eye).normalize();
  let best: AoeTarget | null = null, bestA = angle;
  for (const t of aoeTargets()) {
    if (exclude.some((e) => e.pos === t.pos)) continue;
    if (t.pos.distanceTo(player.body.pos) > range) continue;
    const a = t.pos.clone().setY(t.pos.y + 1).sub(eye).normalize().angleTo(dir);
    if (a < bestA) { best = t; bestA = a; }
  }
  return best;
}

let wallId = 0;
let flameFuel = ABILITY.flame.fuel;
let flameTick = 0;
let meteor: { phase: 'rise' | 'fly'; t: number; dir: THREE.Vector3 } | null = null;

/** crea il giocatore locale con i suoi collegamenti */
function makePlayer(i: number) {
  const p = new Player(i);
  // Volt Dash: lampo istantaneo, gli altri devono vedere partenza e arrivo
  p.onDodge = (kind, from, to) => { if (kind === 'volt' && to) cast({ k: 'volt', p: r3(from), t: r3(to) }); };
  return p;
}

/** usa un'abilità dell'eroe attuale; restituisce false se è in ricarica */
function activate(slot: Slot) {
  const h = player.hero;
  const b = player.body;
  if (player.dead || player.meteor) return false;
  // Wall: ripremendo E si calcia il muro appena alzato
  if (h.id === 'earth' && slot === 'e' && wallId && abilities.hasWall(wallId)) {
    cast({ k: 'wallkick', p: r3(b.pos), i: wallId, y: +tpc.yaw.toFixed(3) });
    wallId = 0;
    return true;
  }
  // il lanciafiamme si tiene premuto: lo gestisce updateFlame
  if (h.id === 'fire' && slot === 'rmb') return false;
  const cdKey = slot === 'rmb' ? 'cdR' : slot === 'e' ? 'cdE' : 'cdF';
  if (slot === 'q') {
    if (player.ult < 1) return false;
  } else if (player[cdKey] > 0) return false;
  const refund = () => { if (slot !== 'q') player[cdKey] = 0; return false; };
  if (slot === 'q') player.ult = 0;
  else player[cdKey] = h.abilities[slot].cd;

  const yaw = +tpc.yaw.toFixed(3);
  const fwd = tpc.forward();
  const pos = r3(b.pos);
  const aimDir = () => aimAt().sub(b.pos.clone().setY(b.pos.y + 1)).setY(0).normalize();
  switch (`${h.id}:${slot}`) {
    // --- Oren ---
    case 'earth:rmb': cast({ k: 'stomp', p: pos }); break;
    case 'earth:e': {
      const snapped = Math.round(tpc.yaw / (Math.PI / 2)) * (Math.PI / 2);
      wallId = 1 + Math.floor(Math.random() * 1e9);
      cast({ k: 'wall', p: r3(b.pos.clone().addScaledVector(fwd, ABILITY.wall.dist)), y: snapped, i: wallId });
      break;
    }
    case 'earth:f': player.armorT = ABILITY.metal.duration; cast({ k: 'metal', p: pos }); break;
    case 'earth:q': cast({ k: 'rocktomp', p: r3(aimGround(ABILITY.rocktomp.range)) }); break;
    // --- Ignis ---
    case 'fire:e':
      cast({ k: 'fbcharge', p: r3(handPos()) });
      tweens.add(ABILITY.fireball.charge, () => {}, () => {
        if (player.dead) return;
        player.model.playAbility('fireball');
        shoot(SPECIAL_SHOTS.fireball, 'fireball');
      });
      break;
    case 'fire:f': cast({ k: 'pillar', p: r3(aimGround(ABILITY.pillar.range)) }); break;
    case 'fire:q':
      player.meteor = true;
      meteor = { phase: 'rise', t: 0, dir: new THREE.Vector3() };
      cast({ k: 'meteorup', p: pos });
      break;
    // --- Bree ---
    case 'air:rmb': {
      const inAir = !b.grounded;
      b.vel.y = h.jump * (inAir ? ABILITY.flystep.air : ABILITY.flystep.ground);
      b.grounded = false;
      cast({ k: 'flystep', p: pos, i: inAir ? 1 : 0 });
      break;
    }
    case 'air:e': cast({ k: 'airslash', p: pos, y: yaw }); break;
    case 'air:f': cast({ k: 'stream', p: pos, y: yaw }); break;
    case 'air:q': cast({ k: 'hurricane', p: r3(aimGround(40)), i: 1 + Math.floor(Math.random() * 1e9) }); break;
    // --- Koralia ---
    case 'water:rmb': cast({ k: 'icespikes', p: pos, y: yaw }); break;
    case 'water:e':
      for (let i = 0; i < ABILITY.bubble.count; i++) {
        tweens.add(i * ABILITY.bubble.interval + 0.001, () => {}, () => {
          if (player.dead) return;
          player.model.playAbility('bubble');
          shoot(SPECIAL_SHOTS.bubble, 'bubble', (Math.random() - 0.5) * 0.08, i % 2 ? player.model.muzzleL : player.model.muzzle);
        });
      }
      break;
    case 'water:f':
      player.healT = ABILITY.healwater.duration;
      player.healRate = ABILITY.healwater.amount / ABILITY.healwater.duration;
      cast({ k: 'healwater', p: pos });
      break;
    case 'water:q': cast({ k: 'tsunami', p: pos, y: yaw }); break;
    // --- Zoom ---
    case 'lightning:rmb': {
      const A = ABILITY.chain;
      const first = aimedTarget(A.range, A.aim);
      const hits: AoeTarget[] = [];
      if (first) {
        hits.push(first);
        let from = first;
        while (hits.length < A.hops) {
          let next: AoeTarget | null = null, bestD = A.jump;
          for (const t of aoeTargets()) {
            if (hits.some((x) => x.pos === t.pos)) continue;
            const d = t.pos.distanceTo(from.pos);
            if (d < bestD) { next = t; bestD = d; }
          }
          if (!next) break;
          hits.push(next);
          from = next;
        }
        // da solo: il fulmine ricolpisce lo stesso bersaglio una volta
        if (hits.length === 1) hits.push(first);
      }
      for (const t of hits) {
        t.apply(A.damage, [0, 3, 0], 0.5);
        dealt(t.pos.clone().setY(t.pos.y + 1.2), A.damage);
      }
      const pts = hits.length ? hits.map((t, i) => r3(t.pos.clone().setY(t.pos.y + (i && hits[i - 1] === t ? 1.8 : 1.2)))) : [r3(aimAt())];
      cast({ k: 'chain', p: r3(handPos()), pts });
      break;
    }
    case 'lightning:e':
      cast({ k: 'tbcharge', p: r3(handPos()) });
      tweens.add(ABILITY.thunderbolt.charge, () => {}, () => {
        if (player.dead) return;
        player.model.playAbility('thunderbolt');
        shoot(SPECIAL_SHOTS.thunderbolt, 'thunderbolt');
        player.dash(aimDir(), ABILITY.thunderbolt.dash / 0.25, 0.25);
      });
      break;
    case 'lightning:f': player.conduitT = ABILITY.conduit.duration; cast({ k: 'conduit', p: pos }); break;
    case 'lightning:q': {
      const A = ABILITY.tempest;
      const c = aimGround(45);
      const pts: [number, number, number][] = [r3(c)];
      for (let i = 1; i < A.count; i++) {
        const a = Math.random() * Math.PI * 2, r = 2 + Math.random() * A.spread;
        const q = c.clone().add(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
        q.y = groundHeight(q.clone().setY(c.y + 0.5));
        pts.push(r3(q));
      }
      cast({ k: 'tempest', p: r3(handPos()), pts });
      break;
    }
    // --- Lilyx ---
    case 'shadow:rmb':
      cast({ k: 'hex', p: r3(handPos()) });
      shoot(SPECIAL_SHOTS.hex, 'hex');
      break;
    case 'shadow:e': {
      const A = ABILITY.backstab;
      const t = aimedTarget(A.range, A.aim);
      if (!t) return refund();
      // appare alle spalle del bersaglio, girato verso di lui
      const dir = t.pos.clone().sub(b.pos).setY(0).normalize();
      const to = t.pos.clone().addScaledVector(dir, 1.2);
      if (pointBlocked(to.clone().setY(to.y + 1), arena.colliders)) to.copy(t.pos).addScaledVector(dir, -1.2);
      cast({ k: 'backstab', p: pos, t: r3(to) });
      b.pos.copy(to);
      b.vel.set(0, Math.max(b.vel.y, 0), 0);
      tpc.yaw = Math.atan2(-dir.x, -dir.z) + Math.PI;
      t.apply(A.damage, [+(dir.x * 5).toFixed(2), 3, +(dir.z * 5).toFixed(2)]);
      dealt(t.pos.clone().setY(t.pos.y + 1.2), A.damage);
      break;
    }
    case 'shadow:f': {
      const old = player.history[0];
      if (old) {
        cast({ k: 'recall', p: pos, t: r3(old.p) });
        b.pos.copy(old.p);
        b.vel.set(0, 0, 0);
      }
      player.heal(ABILITY.recall.heal);
      hud.setHp(player.hp, player.maxHp);
      break;
    }
    case 'shadow:q': cast({ k: 'night', p: pos }); break;
  }
  return true;
}

/** Flamethrower: finché si tiene premuto spara fuoco, fermo sul posto */
function updateFlame(dt: number, holding: boolean) {
  if (player.hero.id !== 'fire') return;
  const A = ABILITY.flame;
  const active = holding && player.cdR <= 0 && !player.dead && !player.meteor;
  if (active) {
    flameFuel -= dt;
    flameTick -= dt;
    player.rootT = 0.15;
    if (flameTick <= 0) {
      flameTick = A.tick;
      scene.updateMatrixWorld();
      const o = player.model.muzzle.getWorldPosition(new THREE.Vector3()).lerp(player.model.muzzleL.getWorldPosition(new THREE.Vector3()), 0.5);
      player.model.playAbility('flame');
      cast({ k: 'flame', p: r3(o), t: r3(aimAt()) });
    }
    if (flameFuel <= 0) { player.cdR = player.hero.abilities.rmb.cd; flameFuel = A.fuel; player.rootT = 0; }
  } else if (flameFuel < A.fuel) {
    // rilasciato: parte la ricarica
    player.cdR = player.hero.abilities.rmb.cd;
    flameFuel = A.fuel;
    player.rootT = 0;
  }
}

/** Meteor: si alza, poi si lancia dove si mira ed esplode all'impatto */
function updateMeteor(dt: number) {
  if (!meteor) return;
  const A = ABILITY.meteor;
  const b = player.body;
  meteor.t += dt;
  if (player.dead) { meteor = null; player.meteor = false; return; }
  if (meteor.phase === 'rise') {
    b.vel.set(0, 9 * (1 - meteor.t / A.rise), 0);
    if (meteor.t >= A.rise) {
      const target = aimAt(true);
      meteor = { phase: 'fly', t: 0, dir: target.sub(b.pos.clone().setY(b.pos.y + 1)).normalize() };
      if (meteor.dir.y > -0.15) meteor.dir.y = -0.15; // scende sempre un po'
      meteor.dir.normalize();
    }
    return;
  }
  const near = aoeTargets().some((t) => t.pos.distanceTo(b.pos) < 1.8);
  const stopped = meteor.t > 0.1 && b.vel.length() < A.speed * 0.6;
  if (b.grounded || near || stopped || meteor.t > A.maxTime) {
    cast({ k: 'meteor', p: r3(b.pos) });
    b.vel.set(0, 0, 0);
    meteor = null;
    player.meteor = false;
    return;
  }
  b.vel.copy(meteor.dir).multiplyScalar(A.speed);
}

/** Back Stab: contorno viola sul bersaglio che verrebbe colpito */
let highlighted: AoeTarget | null = null;
function updateHighlight() {
  let t: AoeTarget | null = null;
  // solo quando Back Stab è davvero utilizzabile (pronto, vivo, partita in corso)
  const ready = player.hero.id === 'shadow' && player.cdE <= 0 && !player.dead && !intermission && !player.meteor;
  if (ready) t = aimedTarget(ABILITY.backstab.range, ABILITY.backstab.aim);
  if (t?.pos === highlighted?.pos) return;
  highlighted?.hl?.(false);
  t?.hl?.(true);
  highlighted = t;
}

const DEBUG = new URLSearchParams(location.search).has('debug'); // ?debug: ultimate sempre carica, per le prove
if (DEBUG) (window as unknown as { __game: unknown }).__game = { player: () => player, remotes: () => remotes };

function useAbilities() {
  if (!input.locked || player.dead || intermission) return;
  if (DEBUG) player.ult = 1;
  if (input.hit('Mouse2')) activate('rmb');
  if (input.hit('KeyE')) activate('e');
  if (input.hit('KeyF')) activate('f');
  if (input.hit('KeyQ')) activate('q');
}

// --- Sezione "Personaggi": statistiche e anteprima delle abilità ---
let galleryHero = heroIndex;
// nell'anteprima si può trascinare col mouse per girare attorno all'eroe
let galleryOrbit = 0;
let dragging = false;
canvas.addEventListener('pointerdown', () => { if (mode === 'gallery') dragging = true; });
addEventListener('pointerup', () => (dragging = false));
addEventListener('pointermove', (e) => { if (dragging && mode === 'gallery') galleryOrbit -= e.movementX * 0.01; });

function stat(label: string, value: number, max: number, text: string) {
  return `<div class="stat"><span>${label}</span><div class="bar"><div style="width:${Math.min(100, (value / max) * 100)}%"></div></div><span>${text}</span></div>`;
}

function renderGallery() {
  const h = HEROES[galleryHero];
  const body = $('gallery-body');
  $('gallery').style.setProperty('--c', hex(h.look.glow));
  document.querySelectorAll('#gallery-tabs button').forEach((b, i) => b.classList.toggle('sel', i === galleryHero));
  const icons: Record<string, string> = { rmb: h.abilities.rmb.icon, e: h.abilities.e.icon, f: h.abilities.f.icon, q: h.abilities.q.icon, dodge: h.dodge.icon, base: '🎯' };
  const ab = (key: string, slot: string, name: string, desc: string, cd: string, ult = false) =>
    `<div class="ability"><div class="key ${ult ? 'ult' : ''}">${icons[slot] ?? ''}<br>${key}</div><div><b>${name}</b><small>${desc} <i>${cd}</i></small></div><button data-slot="${slot}">▶ Prova</button></div>`;
  body.innerHTML = `
    <h3>${h.name}</h3><div class="role">${h.role}</div><p class="desc">${h.desc}</p><p class="note">Trascina sulla scena per girare attorno all'eroe.</p>
    ${stat('Vita', h.hp, 1200, String(h.hp))}
    ${stat('Velocità', h.speed, 8.5, h.speed.toFixed(1))}
    ${stat('Danni al secondo', dps(h), 70, String(dps(h)))}
    ${stat('Schivata (ricarica)', 4 - h.dodge.cd, 3, h.dodge.cd + ' s')}
    ${stat('Difficoltà', h.difficulty, 3, '★'.repeat(h.difficulty))}
    <div style="margin-top:14px"></div>
    ${ab('SINISTRO', 'base', h.baseName, h.baseDesc, `${h.shot.damage} danni`)}
    ${ab('DESTRO', 'rmb', h.abilities.rmb.name, h.abilities.rmb.desc, `ricarica ${h.abilities.rmb.cd} s`)}
    ${ab('E', 'e', h.abilities.e.name, h.abilities.e.desc, `ricarica ${h.abilities.e.cd} s`)}
    ${ab('F', 'f', h.abilities.f.name, h.abilities.f.desc, `ricarica ${h.abilities.f.cd} s`)}
    ${ab('SHIFT', 'dodge', h.dodge.name, h.dodge.desc, `ricarica ${h.dodge.cd} s`)}
    ${ab('Q', 'q', h.abilities.q.name, h.abilities.q.desc, 'ultimate', true)}`;
  body.querySelectorAll<HTMLButtonElement>('button[data-slot]').forEach((btn) => btn.addEventListener('click', () => preview(btn.dataset.slot!)));
}

HEROES.forEach((h, i) => {
  const b = document.createElement('button');
  b.textContent = h.name;
  b.style.setProperty('--c', hex(h.look.glow));
  b.addEventListener('click', () => { galleryHero = i; galleryPlayer(); renderGallery(); });
  $('gallery-tabs').appendChild(b);
});

function galleryPlayer() {
  scene.remove(player.model.root);
  player = makePlayer(galleryHero);
  scene.add(player.model.root);
  resetGalleryPos();
  setupHeroHud();
}

function resetGalleryPos() {
  player.respawn(G_POS, 0);
  player.history = [];
  player.protection = 0;
  tpc.yaw = 0;
  tpc.pitch = -0.12;
}

function openGallery() {
  mode = 'gallery';
  galleryHero = heroIndex;
  // manichini vicini e affiancati: anche i colpi a ventaglio vanno a segno
  dummies = [-1.1, 0, 1.1].map((x) => new Dummy(new THREE.Vector3(x, 0, G_TARGET.z)));
  for (const d of dummies) d.immortal = true;
  for (const d of dummies) scene.add(d.root);
  galleryPlayer();
  renderGallery();
  showPanel('gallery');
  // sposta l'inquadratura a destra, così il pannello non copre l'eroe
  camera.setViewOffset(innerWidth, innerHeight, -Math.min(260, innerWidth * 0.2), 0, innerWidth, innerHeight);
}

function leaveGallery() {
  if (mode !== 'gallery') return;
  for (const d of dummies) scene.remove(d.root);
  dummies = [];
  scene.remove(player.model.root);
  camera.clearViewOffset();
  mode = 'menu';
}

function preview(slot: string) {
  galleryOrbit = Number(new URLSearchParams(location.search).get('orbit') ?? 0); // ?orbit=1.5: inquadratura di lato, per le prove
  resetGalleryPos();
  abilities.clearWalls();
  player.cdR = player.cdE = player.cdF = 0;
  player.dodgeCd = 0;
  for (const d of dummies) d.hp = d.maxHp;
  wallId = 0;
  meteor = null;
  player.meteor = false;
  const h = player.hero;
  if (slot === 'base') {
    const gap = h.id === 'fire' ? 0.75 : Math.max(h.fireRate, 0.3);
    for (let i = 0; i < 5; i++) tweens.add(i * gap + 0.001, () => {}, () => { player.aiming = 1; fireBase(); });
  } else if (slot === 'dodge') {
    const right = new THREE.Vector3(1, 0, 0);
    player.dodge(right, arena.colliders);
    tweens.add(0.8, () => {}, () => { player.dodgeCd = 0; player.dodge(right.negate(), arena.colliders); });
  } else if (slot === 'rmb' && h.id === 'fire') {
    // il lanciafiamme si tiene premuto
    galleryHold = 1.6;
  } else if (slot === 'e' && h.id === 'earth') {
    // alza il muro, poi lo calcia
    activate('e');
    tweens.add(1.1, () => {}, () => activate('e'));
  } else if (slot === 'f' && h.id === 'shadow') {
    // per mostrare lo Shadow Recall: prima si sposta, poi torna indietro
    player.dodge(new THREE.Vector3(1, 0, 0), arena.colliders);
    tweens.add(0.8, () => {}, () => activate('f'));
  } else if (slot === 'rmb' && h.id === 'air') {
    // Fly Step in aria: prima un salto, poi il secondo con la capriola
    player.body.vel.y = h.jump;
    player.body.grounded = false;
    tweens.add(0.3, () => {}, () => activate('rmb'));
  } else {
    if (slot === 'q') player.ult = 1;
    activate(slot as Slot);
  }
}
let galleryHold = 0;

$('btn-gallery').addEventListener('click', openGallery);
$('open-gallery').addEventListener('click', (e) => { e.preventDefault(); openGallery(); });
$('gallery-back').addEventListener('click', () => { leaveGallery(); showPanel('menu'); });
$('gallery-pick').addEventListener('click', () => { setHero(galleryHero); leaveGallery(); showPanel('menu'); });

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
});

// --- Loop principale ---
/** ?slow=0.2: rallentatore, per le prove */
const SLOW = Number(new URLSearchParams(location.search).get('slow') ?? 1) || 1;
const timer = new THREE.Timer();
timer.connect(document);
// telecamera del menu: gira lentamente attorno all'arena
const menuCam = (t: number) => {
  camera.position.set(Math.sin(t * 0.05) * 30, 14, Math.cos(t * 0.05) * 30);
  camera.lookAt(0, 2, 0);
};

function frame(time?: number) {
  timer.update(time);
  const dt = Math.min(timer.getDelta(), 0.05) * SLOW;
  const t = timer.getElapsed();

  if (mode === 'menu') {
    menuCam(t);
  } else if (mode === 'gallery') {
    galleryHold = Math.max(0, galleryHold - dt);
    updateFlame(dt, galleryHold > 0);
    player.update(dt, input, tpc.yaw, tpc.pitch, arena.colliders);
    updateMeteor(dt);
    updateHighlight();
    tpc.update(player.body.pos, arena.solids);
    if (Math.abs(galleryOrbit) > 0.001) {
      const c = player.body.pos.clone().add(new THREE.Vector3(0, 1.1, 0));
      const off = new THREE.Vector3(0, 0.5, 3.4).applyAxisAngle(new THREE.Vector3(0, 1, 0), tpc.yaw + galleryOrbit);
      camera.position.copy(c).add(off);
      camera.lookAt(c);
    }
    for (const d of dummies) d.update(dt, camera);
    shots.update(dt, arena.solids, liveTargets(), (e) => {
      hud.damageNumber(e.point, camera, e.damage);
    }, player.hitbox);
  } else {
    if (input.locked) tpc.look(input.mouseDX * input.sensitivity, input.mouseDY * input.sensitivity);
    updateFlame(dt, input.locked && input.down('Mouse2') && !intermission);
    player.update(dt, input, tpc.yaw, tpc.pitch, arena.colliders);
    updateMeteor(dt);
    updateHighlight();
    if (player.body.pos.y < -20) player.body.pos.copy(pickSpawn());
    tpc.update(player.body.pos, arena.solids);

    if (intermission) {
      const left = Math.max(0, Math.ceil((nextMatchAt - performance.now()) / 1000));
      $('results-timer').textContent = `Prossimo scontro tra ${left}…`;
      if (left <= 0) startNextMatch();
    }

    // morte e respawn
    if (player.dead && !intermission) {
      const left = (respawnAt - performance.now()) / 1000;
      hud.setDeath(`Eliminato da ${killerName}`, `Rientri tra ${Math.max(0, Math.ceil(left))}…`);
      if (left <= 0) {
        player.respawn(pickSpawn(), tpc.yaw);
        hud.setDeath(null);
        hud.setHp(player.hp, player.maxHp);
        sendState();
      }
    }

    fireCd -= dt;
    if (input.locked && input.fire && fireCd <= 0 && !player.dead && !intermission) {
      if (player.rootT <= 0 && !player.meteor && fireBase()) fireCd = player.hero.fireRate;
    }
    useAbilities();

    for (const r of remotes.values()) r.update(dt);
    const targets = [...liveTargets(), ...(player.dead ? [] : [player.hitbox])];
    shots.update(dt, arena.solids, targets, (e) => {
      if (e.remoteId) net?.sendHit(e.remoteId, { dmg: e.damage, slow: e.slow, blind: e.blind });
      player.ult = Math.min(1, player.ult + e.damage / ULT_DAMAGE);
      hud.hit(e.kill);
      hud.damageNumber(e.point, camera, e.damage);
    }, player.hitbox);
    for (const d of dummies) d.update(dt, camera);
    checkEnd();

    sendTimer -= dt;
    if (sendTimer <= 0) { sendTimer = SEND_RATE; sendState(); }

    const tab = input.down('Tab');
    hud.showScoreboard(tab, tab ? scoreRows() : []);
  }

  if (mode !== 'menu') {
    const h = player.hero;
    hud.setSlots([player.dodgeCd / h.dodge.cd, player.cdR / h.abilities.rmb.cd, player.cdE / h.abilities.e.cd, player.cdF / h.abilities.f.cd, player.ult]);
    hud.setHp(player.hp, player.maxHp);
  }

  fx.update(dt);
  tweens.update(dt);
  crystal.rotation.y += dt * 0.8;
  crystal.position.y = 5.6 + Math.sin(t * 1.5) * 0.25;
  hud.update(dt);
  input.endFrame();

  birds.update(t);
  // scossa della telecamera solo durante il disegno, così non sposta la mira
  fx.listener.copy(camera.position);
  fx.setViewport(renderer.domElement.height);
  const shake = fx.shakeOffset(shakeV, t);
  camera.position.add(shake);
  composer.render();
  camera.position.sub(shake);
  requestAnimationFrame(frame);
}
frame();
