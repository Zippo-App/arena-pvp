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
import { HEROES, SPECIAL_SHOTS, ULT_DAMAGE, MATCH_KILLS, dps, type ShotDef, type Slot } from './heroes';
import { Abilities, ABILITY, type AbilityMsg, type AoeTarget } from './abilities';
import { pointBlocked } from './physics';
import { loadModels } from './models';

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
type Mode = 'menu' | 'gallery' | 'solo' | 'online';
let mode: Mode = 'menu';
let net: Net | null = null;
const remotes = new Map<string, RemotePlayer>();
const input = new Input(canvas);
const tpc = new ThirdPersonCamera(camera);
const fx = new Effects(scene);
const shakeV = new THREE.Vector3();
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
    ['DESTRO', h.abilities.rmb.name, h.abilities.rmb.icon, false],
    ['E', h.abilities.e.name, h.abilities.e.icon, false],
    ['F', h.abilities.f.name, h.abilities.f.icon, false],
    ['SHIFT', 'Schivata', '👟', false],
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
  player = new Player(heroIndex);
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
    if (s.k !== 'base') remotes.get(id)?.model.playAbility(s.k);
    const def = s.k === 'base' ? (HEROES[s.h] ?? HEROES[0]).shot : SPECIAL_SHOTS[s.k];
    if (def) shots.fire(new THREE.Vector3(...s.o), new THREE.Vector3(...s.t), def, false);
  };
  n.onAbility = (id, a) => {
    remotes.get(id)?.model.playAbility(a.k);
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
    m: matchNo, ar: player.armorT > 0 ? 1 : 0, iv: player.veilT > 0 ? 1 : 0,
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
    list.push({ pos: r.model.root.position, apply: (dmg, kb, slow, blind) => net?.sendHit(r.id, { dmg, kb, slow, blind }) });
  }
  for (const d of dummies) {
    if (!d.alive) continue;
    list.push({ pos: d.root.position, apply: (dmg) => d.damage(dmg) });
  }
  return list;
}

const abilities = new Abilities(scene, fx, tweens, arena, aoeTargets, dealt);
shots.onExplode = (p, def, owned) => {
  explosion(scene, tweens, fx, p, def.aoe!.radius, def.color, def.el);
  if (owned) abilities.aoe(p, def.aoe!.radius, def.aoe!.damage, 6, 5);
};

function cast(m: AbilityMsg) {
  player.model.playAbility(m.k);
  abilities.play(m, true);
  net?.sendAbility(m);
}

const muzzle = new THREE.Vector3();
function liveTargets() {
  return [...dummies.map((d) => d.hitbox), ...[...remotes.values()].filter((r) => r.alive).map((r) => r.hitbox)];
}

// anteprima dei personaggi: eroe vicino ai manichini, che mira sempre a quello centrale
const G_POS = new THREE.Vector3(0, 0, 11);
const G_TARGET = new THREE.Vector3(0, 1.3, 7);

/** punto mirato: il centro dello schermo, oppure il manichino centrale nell'anteprima */
function aimAt(withTargets = true) {
  if (mode === 'gallery') return G_TARGET.clone();
  return tpc.aimPoint(arena.solids, withTargets ? liveTargets() : []);
}

/** spara verso il mirino; spread = deviazione orizzontale (radianti) */
function shoot(def: ShotDef, kind: string, spread = 0) {
  scene.updateMatrixWorld();
  player.model.muzzle.getWorldPosition(muzzle);
  const aim = aimAt();
  if (spread) {
    const d = aim.clone().sub(muzzle);
    const len = d.length();
    d.normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), spread).add(new THREE.Vector3(0, (Math.random() - 0.5) * 0.05, 0));
    aim.copy(muzzle).addScaledVector(d.normalize(), len);
  }
  shots.fire(muzzle, aim, def, true);
  net?.sendShot({ o: r3(muzzle), t: r3(aim), h: heroIndex, k: kind });
}

/** altezza del terreno sotto un punto (cima dei blocchi o pavimento) */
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

/** usa un'abilità dell'eroe attuale; restituisce false se è in ricarica */
function activate(slot: Slot) {
  const h = player.hero;
  const b = player.body;
  const fwd = tpc.forward();
  const cdKey = slot === 'rmb' ? 'cdR' : slot === 'e' ? 'cdE' : 'cdF';
  if (slot === 'q') {
    if (player.ult < 1) return false;
    player.ult = 0;
  } else {
    if (player[cdKey] > 0) return false;
    player[cdKey] = h.abilities[slot].cd;
  }
  const yaw = +tpc.yaw.toFixed(3);
  /** primo bersaglio vivo in un cono davanti a sé */
  const nearestInCone = (from: THREE.Vector3, range: number, angle: number, exclude: AoeTarget[] = []) => {
    let best: AoeTarget | null = null, bestD = range;
    for (const t of aoeTargets()) {
      if (exclude.some((e) => e.pos === t.pos)) continue;
      const d = t.pos.clone().sub(from).setY(0);
      const len = d.length();
      if (len > bestD || len < 0.01) continue;
      if (angle < Math.PI && d.normalize().dot(fwd) < Math.cos(angle)) continue;
      best = t; bestD = len;
    }
    return best;
  };
  /** avanza fino a dist metri senza attraversare i muri */
  const travel = (dist: number) => {
    const to = b.pos.clone();
    const step = fwd.clone().multiplyScalar(0.3);
    for (let d = 0; d < dist; d += 0.3) {
      const next = to.clone().add(step);
      if (pointBlocked(next.clone().setY(next.y + 1), arena.colliders) || pointBlocked(next.clone().setY(next.y + 0.5), arena.colliders)) break;
      to.copy(next);
    }
    return to;
  };
  const pos = r3(b.pos);
  switch (`${h.id}:${slot}`) {
    // Terra
    case 'earth:rmb': cast({ k: 'slam', p: pos }); break;
    case 'earth:e': {
      const snapped = Math.round(tpc.yaw / (Math.PI / 2)) * (Math.PI / 2);
      cast({ k: 'wall', p: r3(b.pos.clone().addScaledVector(fwd, ABILITY.wall.dist)), y: snapped });
      break;
    }
    case 'earth:f': player.armorT = ABILITY.stoneskin.duration; cast({ k: 'stoneskin', p: pos }); break;
    case 'earth:q': cast({ k: 'rockfall', p: r3(aimGround(ABILITY.rockfall.range)) }); break;
    // Fuoco
    case 'fire:rmb':
      b.vel.y = 13; b.vel.addScaledVector(fwd, 4); player.floatT = 1.6;
      cast({ k: 'wings', p: pos });
      break;
    case 'fire:e': player.model.playAbility('fireball'); shoot(SPECIAL_SHOTS.fireball, 'fireball'); break;
    case 'fire:f': cast({ k: 'flame', p: pos, y: yaw }); break;
    case 'fire:q': b.vel.y = 9; player.floatT = 2.2; cast({ k: 'nova', p: pos }); break;
    // Aria
    case 'air:rmb': cast({ k: 'gust', p: pos, y: yaw }); break;
    case 'air:e': player.model.playAbility('blade'); for (let i = -2; i <= 2; i++) shoot(SPECIAL_SHOTS.blade, 'blade', i * 0.09); break;
    case 'air:f': {
      const to = travel(ABILITY.blink.dist);
      cast({ k: 'blink', p: pos, t: r3(to) });
      b.pos.copy(to);
      b.vel.set(0, Math.max(b.vel.y, 0), 0);
      break;
    }
    case 'air:q': cast({ k: 'tornado', p: r3(aimGround(40)) }); break;
    // Acqua
    case 'water:rmb': player.heal(ABILITY.heal.amount); hud.setHp(player.hp, player.maxHp); cast({ k: 'heal', p: pos }); break;
    case 'water:e': cast({ k: 'wave', p: pos, y: yaw }); break;
    case 'water:f': cast({ k: 'puddle', p: r3(aimGround(30)) }); break;
    case 'water:q': cast({ k: 'tsunami', p: pos, y: yaw }); break;
    // Fulmine
    case 'lightning:rmb': {
      const A = ABILITY.chain;
      const hitList: AoeTarget[] = [];
      let from = b.pos.clone();
      let t = nearestInCone(from, A.range, A.angle);
      while (t && hitList.length < A.hops) {
        hitList.push(t);
        from = t.pos.clone();
        t = nearestInCone(from, A.jump, Math.PI, hitList);
      }
      for (const h2 of hitList) {
        h2.apply(A.damage, [0, 3, 0], 0.5);
        dealt(h2.pos.clone().setY(h2.pos.y + 1.2), A.damage);
      }
      // senza bersagli il fulmine va comunque dove si mira
      const pts = hitList.length ? hitList.map((h2) => r3(h2.pos.clone().setY(h2.pos.y + 1.2))) : [r3(aimAt())];
      cast({ k: 'chain', p: pos, pts });
      break;
    }
    case 'lightning:e': {
      const to = travel(ABILITY.zap.dist);
      cast({ k: 'zap', p: pos, t: r3(to) });
      b.pos.copy(to);
      b.vel.set(0, Math.max(b.vel.y, 0), 0);
      break;
    }
    case 'lightning:f': cast({ k: 'static', p: r3(aimGround(35)) }); break;
    case 'lightning:q': {
      const A = ABILITY.storm;
      const c = aimGround(45);
      const pts: [number, number, number][] = [r3(c)];
      for (let i = 1; i < A.count; i++) {
        const a = Math.random() * Math.PI * 2, r = 2 + Math.random() * A.spread;
        const q = c.clone().add(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
        q.y = groundHeight(q.clone().setY(c.y + 0.5));
        pts.push(r3(q));
      }
      cast({ k: 'storm', p: r3(c), pts });
      break;
    }
    // Ombra
    case 'shadow:rmb': player.veilT = ABILITY.veil.duration; cast({ k: 'veil', p: pos }); break;
    case 'shadow:e': {
      const A = ABILITY.backstab;
      const t = nearestInCone(b.pos, A.range, A.angle);
      if (t) {
        // appare dietro al bersaglio, girato verso di lui
        const dir = t.pos.clone().sub(b.pos).setY(0).normalize();
        const to = t.pos.clone().addScaledVector(dir, 1.3);
        if (!pointBlocked(to.clone().setY(to.y + 1), arena.colliders)) {
          cast({ k: 'backstab', p: pos, t: r3(to) });
          b.pos.copy(to);
          tpc.yaw = Math.atan2(dir.x, dir.z);
        }
        t.apply(A.damage, [+(dir.x * 5).toFixed(2), 3, +(dir.z * 5).toFixed(2)]);
        dealt(t.pos.clone().setY(t.pos.y + 1.2), A.damage);
      } else {
        const to = travel(6);
        cast({ k: 'backstab', p: pos, t: r3(to) });
        b.pos.copy(to);
      }
      b.vel.set(0, Math.max(b.vel.y, 0), 0);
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

const DEBUG = new URLSearchParams(location.search).has('debug'); // ?debug: ultimate sempre carica, per le prove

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
  const icons: Record<string, string> = { rmb: h.abilities.rmb.icon, e: h.abilities.e.icon, f: h.abilities.f.icon, q: h.abilities.q.icon, dodge: '👟', base: '🎯' };
  const ab = (key: string, slot: string, name: string, desc: string, cd: string, ult = false) =>
    `<div class="ability"><div class="key ${ult ? 'ult' : ''}">${icons[slot] ?? ''}<br>${key}</div><div><b>${name}</b><small>${desc} <i>${cd}</i></small></div><button data-slot="${slot}">▶ Prova</button></div>`;
  body.innerHTML = `
    <h3>${h.name}</h3><div class="role">${h.role}</div><p class="desc">${h.desc}</p><p class="note">Trascina sulla scena per girare attorno all'eroe.</p>
    ${stat('Vita', h.hp, 280, String(h.hp))}
    ${stat('Velocità', h.speed, 8.5, h.speed.toFixed(1))}
    ${stat('Danni al secondo', dps(h), 160, String(dps(h)))}
    ${stat('Schivata (ricarica)', 4 - h.dodge.cd, 3, h.dodge.cd + ' s')}
    ${stat('Difficoltà', h.difficulty, 3, '★'.repeat(h.difficulty))}
    <div style="margin-top:14px"></div>
    ${ab('SINISTRO', 'base', h.baseName, h.baseDesc, `${h.shot.damage} danni`)}
    ${ab('DESTRO', 'rmb', h.abilities.rmb.name, h.abilities.rmb.desc, `ricarica ${h.abilities.rmb.cd} s`)}
    ${ab('E', 'e', h.abilities.e.name, h.abilities.e.desc, `ricarica ${h.abilities.e.cd} s`)}
    ${ab('F', 'f', h.abilities.f.name, h.abilities.f.desc, `ricarica ${h.abilities.f.cd} s`)}
    ${ab('SHIFT', 'dodge', 'Schivata', 'Scatto rapido nella direzione di movimento.', `ricarica ${h.dodge.cd} s`)}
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
  player = new Player(galleryHero);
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
  galleryOrbit = 0;
  resetGalleryPos();
  abilities.clearWalls();
  player.cdR = player.cdE = player.cdF = 0;
  player.dodgeCd = 0;
  for (const d of dummies) d.hp = d.maxHp;
  if (slot === 'base') {
    for (let i = 0; i < 5; i++) tweens.add(i * player.hero.fireRate + 0.001, () => {}, () => { player.aiming = 1; shoot(player.hero.shot, 'base'); });
  } else if (slot === 'dodge') {
    const right = new THREE.Vector3(1, 0, 0);
    player.dodge(right);
    tweens.add(0.6, () => {}, () => { player.dodgeCd = 0; player.dodge(right.negate()); });
  } else if (slot === 'f' && player.hero.id === 'shadow') {
    // per mostrare il Ritorno: prima si sposta, poi torna indietro
    player.dodge(new THREE.Vector3(1, 0, 0));
    tweens.add(0.7, () => {}, () => activate('f'));
  } else {
    if (slot === 'q') player.ult = 1;
    activate(slot as Slot);
  }
}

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
const timer = new THREE.Timer();
timer.connect(document);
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
  } else if (mode === 'gallery') {
    player.update(dt, input, tpc.yaw, tpc.pitch, arena.colliders);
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
    player.update(dt, input, tpc.yaw, tpc.pitch, arena.colliders);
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
      fireCd = player.hero.fireRate;
      shoot(player.hero.shot, 'base');
    }
    useAbilities();

    for (const r of remotes.values()) r.update(dt);
    const targets = [...liveTargets(), ...(player.dead ? [] : [player.hitbox])];
    shots.update(dt, arena.solids, targets, (e) => {
      if (e.remoteId) net?.sendHit(e.remoteId, { dmg: e.damage });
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
    hud.setSlots([player.cdR / h.abilities.rmb.cd, player.cdE / h.abilities.e.cd, player.cdF / h.abilities.f.cd, player.dodgeCd / h.dodge.cd, player.ult]);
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
