import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildArena, loadArena, PALETTE } from './arena';
import { tickArenaDetail } from './arenadetail';
import { makeSky, Birds } from './sky';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { ThirdPersonCamera } from './camera';
import { Input } from './input';
import { Player } from './player';
import { Dummy, Projectiles } from './combat';
import { Effects, Tweens, explosion, setGround } from './fx';
import { Hud } from './hud';
import { Net, randomRoomCode, ROOM_CODE_CHARS, type PlayerState, type LobbyMsg, type MatchCfg, type MeMsg, type RoundMsg, type RoundEndMsg } from './net';
import { RemotePlayer } from './remote';
import { HEROES, SPECIAL_SHOTS, ULT_DAMAGE, ROUND_TIME, dps, type ShotDef, type Slot } from './heroes';
import { Abilities, ABILITY, type AbilityMsg, type AoeTarget } from './abilities';
import { pointBlocked } from './physics';
import { loadModels, setAvatarFx, SLAB_TIMING } from './models';
import { loadFxModels } from './fxmodels';
import { tickFire } from './firefx';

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
renderer.toneMappingExposure = 0.9;

const scene = new THREE.Scene();
scene.background = new THREE.Color(PALETTE.sky);
scene.fog = new THREE.Fog(PALETTE.sky, 55, 170);

const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.1, 300);

// riflessi morbidi per i materiali realistici degli eroi (stoffa, cuoio, metallo)
{
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.5;
  pm.dispose();
}

// Luce del giorno: cielo azzurro, rimbalzo caldo dal terreno, sole del pomeriggio
scene.add(new THREE.HemisphereLight(0xcfe6ff, 0xb59a6a, 1.4)); // luce diffusa forte: ombre chiare, stile illustrato
const sun = new THREE.DirectionalLight(0xffe0b4, 2.2);
sun.position.set(18, 30, 12);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
const sc = sun.shadow.camera;
sc.left = sc.bottom = -50; sc.right = sc.top = 50; sc.near = 1; sc.far = 90;
sun.shadow.bias = -0.0005;
scene.add(sun);

scene.add(makeSky());
const birds = new Birds();
scene.add(birds.group);

// Bagliore (bloom) leggero sugli elementi luminosi: occhi, cristalli, fiamme
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
// sicurezza: un pixel non valido (NaN) verrebbe allargato dal bagliore in un quadrato nero
composer.addPass(new ShaderPass({
  uniforms: { tDiffuse: { value: null } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      bool bad = !(c.r == c.r) || !(c.g == c.g) || !(c.b == c.b) || c.r > 6e4 || c.g > 6e4 || c.b > 6e4;
      gl_FragColor = bad ? vec4(0.0, 0.0, 0.0, 1.0) : max(c, vec4(0.0));
    }`,
}));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.6, 0.5, 1.2);
composer.addPass(bloom);
composer.addPass(new OutputPass());
// Color grading in stile illustrato: colori più saturi, ombre leggermente fredde,
// luci calde, un po' di contrasto e una vignettatura morbida ai bordi
const grading = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uSat: { value: 1.1 }, uContrast: { value: 0.98 }, uVig: { value: 0.32 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uSat, uContrast, uVig; varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(vec3(l), c, uSat);
      c = (c - 0.5) * uContrast + 0.5;
      // ombre verso il blu-viola, luci verso l'oro
      c += mix(vec3(-0.012, 0.0, 0.03), vec3(0.03, 0.012, -0.025), smoothstep(0.15, 0.85, l));
      vec2 d = vUv - 0.5;
      c *= 1.0 - uVig * smoothstep(0.35, 0.85, length(d * vec2(1.25, 1.0)));
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
});
composer.addPass(grading);

const arena = buildArena();
scene.add(arena.group);
const crystal = arena.group.getObjectByName('crystal')!;

// --- Stato di gioco ---
type Mode = 'menu' | 'gallery' | 'solo' | 'lobby' | 'online';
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
let dummies: Dummy[] = [];

// partita a round: lo stato della lobby lo decide chi la ospita (host)
let lobby: LobbyMsg | null = null;
let isHost = false;
let myReady = false;
let wantTeam: 0 | 1 | undefined;
/** round in corso (numero sempre crescente, anche tra partite diverse) */
let roundSeq = 0;
/** true quando non si può combattere: conto alla rovescia, fine round, lobby */
let intermission = false;
let roundLive = false;
let roundOver = false;
let roundStartAt = 0;
let countdownUntil = 0;
let lobbyWaitStart = 0;
/** durata del round; ?roundtime=10 nell'indirizzo per le prove */
const roundTime = Number(new URLSearchParams(location.search).get('roundtime')) || ROUND_TIME;

const SEND_RATE = 1 / 20;
let fireCd = 0;
let sendTimer = 0;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const overlay = $('overlay');
const panels = ['menu', 'setup', 'settings', 'lobby', 'gallery', 'pause', 'results'].map((id) => $(id));
const showPanel = (id: string | null) => {
  for (const p of panels) p.classList.toggle('hidden', p.id !== id);
  overlay.classList.toggle('hidden', id === null);
  overlay.classList.toggle('gallery', id === 'gallery');
  document.body.classList.toggle('in-gallery', id === 'gallery');
};
const nameInput = $<HTMLInputElement>('name');
const lobbyName = $<HTMLInputElement>('lobby-name');
const codeInput = $<HTMLInputElement>('code');
const menuMsg = $('menu-msg');
const TEAM_NAMES = ['Blu', 'Rossa'];

myName = localStorage.getItem('arena-name') ?? `Eroe${Math.floor(Math.random() * 900 + 100)}`;
nameInput.value = lobbyName.value = myName;
const hashCode = location.hash.slice(1).toUpperCase();
codeInput.addEventListener('input', () => {
  codeInput.value = [...codeInput.value.toUpperCase()].filter((c) => ROOM_CODE_CHARS.includes(c)).join('');
});

function setName(v: string) {
  myName = v.trim().slice(0, 14) || 'Eroe';
  localStorage.setItem('arena-name', myName);
}
nameInput.addEventListener('change', () => { setName(nameInput.value); lobbyName.value = myName; });
lobbyName.addEventListener('change', () => { setName(lobbyName.value); nameInput.value = myName; sendMe(); });

// sensibilità del mouse (1 = normale)
const sens = $<HTMLInputElement>('sens');
const applySens = () => {
  const k = Number(sens.value);
  input.sensitivity = 0.0022 * k;
  $('sens-val').textContent = k.toFixed(1);
  localStorage.setItem('arena-sens', String(k));
};
sens.value = localStorage.getItem('arena-sens') ?? '1';
applySens();
sens.addEventListener('input', applySens);

function setHero(i: number) {
  heroIndex = i;
  localStorage.setItem('arena-hero', String(i));
  document.querySelectorAll('.heroes .hero-card').forEach((el) => el.classList.toggle('sel', Number((el as HTMLElement).dataset.i) === i));
  if (net && lobby?.phase !== 'match') sendMe();
  // allenamento: cambio eroe al volo dal menu di pausa, restando nello stesso punto
  if (mode === 'solo' && player.hero !== HEROES[i]) {
    const at = player.body.pos.clone(), yaw = tpc.yaw, pitch = tpc.pitch;
    placePlayer(i, at);
    tpc.yaw = yaw;
    tpc.pitch = pitch;
    abilities.clearWalls();
  }
}

/** breve dissolvenza dal nero quando cambia la scena (menu -> partita, partita -> lobby…) */
function fadeFlash() {
  const f = $('fade');
  f.classList.add('on');
  requestAnimationFrame(() => requestAnimationFrame(() => f.classList.remove('on')));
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
heroCards('pause-heroes');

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
const menuButtons = ['btn-play', 'btn-gallery'].map((id) => $<HTMLButtonElement>(id));
for (const b of menuButtons) b.disabled = true;
menuMsg.textContent = 'Caricamento di eroi e arena… 0%';
const loadK = [0, 0];
const showLoad = () => (menuMsg.textContent = `Caricamento di eroi e arena… ${Math.round(((loadK[0] + loadK[1]) / 2) * 100)}%`);
Promise.all([
  loadModels((k) => { loadK[0] = k; showLoad(); }).catch((e) => console.error('Modelli 3D non caricati, uso quelli semplici', e)),
  loadArena(arena, (k) => { loadK[1] = k; showLoad(); }).then(() => setGround(arena.solids.slice())).catch((e) => console.error('Arena non caricata', e)),
  loadFxModels().catch((e) => console.error('Modelli degli effetti non caricati, uso forme semplici', e)),
])
  .finally(() => {
    for (const b of menuButtons) b.disabled = false;
    menuMsg.textContent = '';
    // link d'invito: si entra direttamente nella lobby
    if (hashCode.length === 4) void joinLobby(hashCode, false);
  });

// --- Home, impostazioni e nuova partita ---
const DEFAULT_CFG: MatchCfg = { bo: 3, timer: true, size: 1 };
let cfgSel: MatchCfg = { ...DEFAULT_CFG, ...JSON.parse(localStorage.getItem('arena-cfg') ?? '{}') };

function renderSetup() {
  document.querySelectorAll<HTMLElement>('#setup .seg').forEach((seg) => {
    const key = seg.dataset.opt as keyof MatchCfg;
    const cur = key === 'timer' ? (cfgSel.timer ? '1' : '0') : String(cfgSel[key]);
    seg.querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.classList.toggle('sel', b.dataset.v === cur));
  });
  const need = cfgSel.bo ? `vince la squadra che conquista per prima ${Math.ceil(cfgSel.bo / 2)} round` : "si gioca finché l'host non termina la partita";
  $('setup-note').textContent = `${cfgText(cfgSel)}: ${need}.` + (cfgSel.timer ? ' Allo scadere dei 60 secondi vince il round chi ha più vita.' : '');
}
document.querySelectorAll<HTMLElement>('#setup .seg').forEach((seg) => {
  seg.querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.addEventListener('click', () => {
    const v = Number(b.dataset.v);
    if (seg.dataset.opt === 'bo') cfgSel.bo = v as MatchCfg['bo'];
    if (seg.dataset.opt === 'timer') cfgSel.timer = v === 1;
    if (seg.dataset.opt === 'size') cfgSel.size = v as MatchCfg['size'];
    localStorage.setItem('arena-cfg', JSON.stringify(cfgSel));
    renderSetup();
  }));
});

function cfgText(c: MatchCfg) {
  return `${c.size}v${c.size} · ${c.bo ? 'Bo' + c.bo : 'Partita infinita'} · ${c.timer ? 'round da 60 s' : 'round senza limite di tempo'}`;
}

$('btn-play').addEventListener('click', () => { renderSetup(); showPanel('setup'); });
$('btn-settings').addEventListener('click', () => showPanel('settings'));
$('settings-back').addEventListener('click', () => { setName(nameInput.value); lobbyName.value = myName; showPanel('menu'); });
$('setup-back').addEventListener('click', () => showPanel('menu'));
$('btn-solo').addEventListener('click', () => startSolo());
$('btn-create').addEventListener('click', () => void joinLobby(randomRoomCode(), true));
$('btn-join').addEventListener('click', () => {
  if (codeInput.value.length !== 4) { $('setup-note').textContent = 'Il codice è di 4 caratteri'; return; }
  void joinLobby(codeInput.value, false);
});
codeInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btn-join').click(); });

// --- Pausa ---
$('play').addEventListener('click', () => input.lock());
const quit = () => {
  net?.leave();
  history.replaceState(null, '', location.pathname + location.search);
  location.reload();
};
$('btn-quit').addEventListener('click', quit);
$('btn-leave').addEventListener('click', quit);
async function invite(btn: HTMLElement, label: string) {
  if (!net) return;
  const url = `${location.origin}${location.pathname}${location.search}#${net.code}`;
  const ok = await navigator.clipboard.writeText(url).then(() => true, () => false);
  btn.textContent = ok ? 'Link copiato!' : 'Copia non riuscita';
  if (!ok) $('lobby-msg').textContent = url;
  setTimeout(() => (btn.textContent = label), 1500);
}
$('btn-copy').addEventListener('click', () => void invite($('btn-copy'), 'Invita'));
$('btn-invite').addEventListener('click', () => void invite($('btn-invite'), 'Invita (link)'));
$('btn-code').addEventListener('click', async () => {
  if (!net) return;
  const ok = await navigator.clipboard.writeText(net.code).then(() => true, () => false);
  $('btn-code').textContent = ok ? 'Codice copiato!' : net.code;
  setTimeout(() => ($('btn-code').textContent = 'Copia codice'), 1500);
});
$('btn-stop').addEventListener('click', () => { if (isHost && lobby?.phase === 'match') hostEndRound(-1, 'stop'); });
canvas.addEventListener('click', () => { if ((mode === 'solo' || mode === 'online') && !input.locked) input.lock(); });

document.addEventListener('pointerlockchange', () => {
  if (mode !== 'solo' && mode !== 'online') return;
  if (input.locked) { $('play').textContent = 'Riprendi'; showPanel(null); return; }
  $('btn-stop').classList.toggle('hidden', !(isHost && lobby?.phase === 'match' && lobby.cfg.bo === 0));
  $('btn-copy').classList.toggle('hidden', mode !== 'online');
  $('pause-heroes-box').classList.toggle('hidden', mode !== 'solo');
  $('pause-note').classList.toggle('hidden', mode === 'solo');
  showPanel('pause');
});

// --- Allenamento ---
function startSolo() {
  leaveGallery();
  fadeFlash();
  mode = 'solo';
  // manichini per provare la mira: alcuni fermi, altri in movimento
  dummies = arena.dummySpots.map(([x, z, mv]) => new Dummy(new THREE.Vector3(x, arena.terrain?.floor(x, z) ?? 0, z), mv));
  for (const d of dummies) scene.add(d.root);
  hud.setRoom('Allenamento');
  $('room-info').textContent = 'Allenamento';
  const sp = arena.spawns[Math.floor(Math.random() * arena.spawns.length)];
  placePlayer(heroIndex, sp);
  showPanel(null);
  input.lock();
}

function placePlayer(hero: number, sp: THREE.Vector3) {
  scene.remove(player.model.root);
  player = makePlayer(hero);
  scene.add(player.model.root);
  const yaw = sp.z > 0 ? 0 : Math.PI;
  player.respawn(sp, yaw);
  player.protection = 0;
  tpc.yaw = yaw;
  tpc.pitch = -0.1;
  setupHeroHud();
}

// --- Lobby ---
const me = () => (net && lobby ? lobby.players.find((p) => p.id === net!.selfId) : undefined);
const teamOf = (id: string) => lobby?.players.find((p) => p.id === id)?.team ?? -1;
const myTeam = () => (net ? teamOf(net.selfId) : -1);
const teamCount = (t: number) => lobby?.players.filter((p) => p.team === t).length ?? 0;

async function joinLobby(code: string, host: boolean) {
  leaveGallery();
  setName(lobbyName.value || myName);
  net = new Net(code, new URLSearchParams(location.search).has('locale'));
  setupNet(net);
  history.replaceState(null, '', `${location.search}#${code}`);
  $('lobby-code').textContent = code;
  $('room-info').innerHTML = `Codice stanza<b>${code}</b>`;
  mode = 'lobby';
  myReady = false;
  lobby = null;
  lobbyWaitStart = performance.now();
  showPanel('lobby');
  renderLobby();
  await net.ready;
  if (host) becomeHost({ host: net.selfId, cfg: { ...cfgSel }, players: [], phase: 'lobby', score: [0, 0], round: 0, seq: 1 });
}

function myInfo(): MeMsg { return { name: myName, hero: heroIndex, ready: myReady, team: wantTeam }; }

function sendMe() {
  if (!net || !lobby) return;
  if (isHost) hostUpsert(net.selfId, myInfo());
  else net.sendMe(myInfo(), lobby.host);
}

function becomeHost(l: LobbyMsg) {
  isHost = true;
  lobby = { ...l, host: net!.selfId };
  hostUpsert(net!.selfId, myInfo());
  // la partita era tra un round e l'altro quando l'host precedente è uscito
  if (lobby.phase === 'match' && roundOver) setTimeout(() => { if (isHost && lobby?.phase === 'match') hostNextRound(); }, 2500);
}

function hostBroadcast() {
  if (isHost && net && lobby) net.sendLobby(lobby);
  applyLobby();
}

function hostUpsert(id: string, m: MeMsg) {
  if (!lobby) return;
  let p = lobby.players.find((x) => x.id === id);
  if (!p) { p = { id, name: m.name, hero: m.hero, team: -1, ready: false }; lobby.players.push(p); }
  p.name = String(m.name).slice(0, 14) || 'Eroe';
  if (lobby.phase === 'lobby') {
    p.hero = HEROES[m.hero] ? m.hero : 0;
    if (m.team !== undefined && m.team !== p.team && teamCount(m.team) < lobby.cfg.size) p.team = m.team;
    if (p.team === -1) p.team = autoTeam();
    p.ready = !!m.ready && p.team !== -1;
  }
  hostBroadcast();
  hostCheckStart();
}

function autoTeam(): -1 | 0 | 1 {
  const c0 = teamCount(0), c1 = teamCount(1), n = lobby!.cfg.size;
  if (c0 <= c1 && c0 < n) return 0;
  if (c1 < n) return 1;
  return c0 < n ? 0 : -1;
}

function hostCheckStart() {
  if (!lobby || lobby.phase !== 'lobby') return;
  const inTeams = lobby.players.filter((p) => p.team >= 0);
  if (inTeams.length !== lobby.cfg.size * 2 || !inTeams.every((p) => p.ready)) return;
  lobby.phase = 'match';
  lobby.score = [0, 0];
  lobby.round = 0;
  hostNextRound();
}

function hostNextRound() {
  if (!lobby || !net) return;
  lobby.round++;
  lobby.seq++;
  hostBroadcast();
  const r = { seq: lobby.seq, round: lobby.round };
  net.sendRound(r);
  beginRound(r);
}

/** il round finisce quando una squadra è tutta eliminata, o allo scadere del tempo (vince chi ha più vita) */
function hostCheckRoundEnd() {
  if (!isHost || !lobby || lobby.phase !== 'match' || !roundLive || roundOver) return;
  for (const t of [0, 1] as const) if (teamCount(t) === 0) return hostEndRound(t === 0 ? 1 : 0, 'left');
  const alive = [0, 0], hp = [0, 0];
  for (const p of lobby.players) {
    if (p.team < 0) continue;
    let a = true, h = HEROES[p.hero]?.hp ?? 0;
    if (p.id === net!.selfId) { a = !player.dead; h = player.hp; } else {
      const st = remotes.get(p.id)?.state;
      if (st && st.m === roundSeq) { a = !st.dead; h = st.hp; }
    }
    if (a) { alive[p.team]++; hp[p.team] += Math.max(0, h); }
  }
  if (alive[0] === 0 || alive[1] === 0) return hostEndRound(alive[0] === alive[1] ? -1 : alive[0] === 0 ? 1 : 0, 'ko');
  if (lobby.cfg.timer && (performance.now() - roundStartAt) / 1000 >= roundTime) {
    hostEndRound(hp[0] === hp[1] ? -1 : hp[0] > hp[1] ? 0 : 1, 'time');
  }
}

function hostEndRound(winner: -1 | 0 | 1, reason: RoundEndMsg['reason']) {
  if (!lobby || !net) return;
  if (winner !== -1) lobby.score[winner]++;
  const need = lobby.cfg.bo ? Math.ceil(lobby.cfg.bo / 2) : Infinity;
  const final = reason === 'stop' || reason === 'left' || lobby.score.some((s) => s >= need);
  const msg: RoundEndMsg = { seq: roundSeq, round: lobby.round, winner, score: [...lobby.score] as [number, number], final, reason };
  if (final) {
    lobby.phase = 'lobby';
    for (const p of lobby.players) p.ready = false;
  }
  net.sendRoundEnd(msg);
  onRoundEnd(msg);
  hostBroadcast();
  if (!final) setTimeout(() => { if (isHost && lobby?.phase === 'match') hostNextRound(); }, 4500);
}

/** aggiorna tutto ciò che dipende dalla lobby: squadre dei giocatori remoti e pannello */
function applyLobby() {
  for (const r of remotes.values()) {
    r.active = mode === 'online' && lobby?.phase === 'match' && teamOf(r.id) >= 0;
    r.setAlly(teamOf(r.id) === myTeam());
    if (!r.active) r.model.root.visible = false;
  }
  renderLobby();
}

function renderLobby() {
  const l = lobby;
  const msg = $('lobby-msg');
  $('lobby-cfg').textContent = l ? cfgText(l.cfg) + (l.phase === 'match' ? ` · in corso: Blu ${l.score[0]} – ${l.score[1]} Rossa` : '') : '';
  for (const t of [0, 1]) {
    const ul = $('team-' + t);
    ul.innerHTML = '';
    const list = l ? l.players.filter((p) => p.team === t) : [];
    for (let i = 0; i < (l?.cfg.size ?? 1); i++) {
      const p = list[i];
      const li = document.createElement('li');
      if (!p) { li.className = 'empty'; li.textContent = 'Posto libero'; } else {
        const h = HEROES[p.hero] ?? HEROES[0];
        if (p.id === net?.selfId) li.className = 'me';
        li.innerHTML = `<span>${p.id === l!.host ? '👑 ' : ''}${esc(p.name)}</span><span class="hero" style="color:${hex(h.look.glow)}">${h.name}</span>` +
          (p.ready ? '<span class="ok">✓ Pronto</span>' : '<span class="wait">…</span>');
      }
      ul.appendChild(li);
    }
  }
  const waiting = l ? l.players.filter((p) => p.team < 0) : [];
  $('team-wait').innerHTML = waiting.map((p) => `<li><span>${esc(p.name)}</span><span>in attesa di un posto</span></li>`).join('');
  const ready = $<HTMLButtonElement>('btn-ready');
  ready.textContent = myReady ? 'Pronto ✓' : 'Pronto';
  ready.classList.toggle('on', myReady);
  ready.disabled = !l || myTeam() < 0 || l.phase === 'match';
  $<HTMLButtonElement>('btn-team').disabled = !l || l.phase === 'match';
  if (!l) { msg.textContent = 'Connessione alla lobby…'; return; }
  const inTeams = l.players.filter((p) => p.team >= 0).length;
  const missing = l.cfg.size * 2 - inTeams;
  if (l.phase === 'match') msg.textContent = 'Partita in corso: entrerai alla prossima.';
  else if (missing > 0) msg.textContent = `${missing === 1 ? 'Manca 1 giocatore' : `Mancano ${missing} giocatori`}: premi Invita e manda il link agli amici.`;
  else if (!l.players.filter((p) => p.team >= 0).every((p) => p.ready)) msg.textContent = 'Tutti dentro: si parte quando tutti sono pronti.';
  else msg.textContent = 'Si parte!';
}

$('btn-ready').addEventListener('click', () => { myReady = !myReady; sendMe(); renderLobby(); });
$('btn-team').addEventListener('click', () => { wantTeam = myTeam() === 0 ? 1 : 0; sendMe(); });

/** torna alla lobby dopo una partita */
function enterLobbyView() {
  fadeFlash();
  mode = 'lobby';
  intermission = true;
  roundLive = false;
  myReady = false;
  scene.remove(player.model.root);
  abilities.clearWalls();
  hud.setDeath(null);
  $('round-bar').innerHTML = '';
  if (document.pointerLockElement) document.exitPointerLock();
  showPanel('lobby');
  sendMe();
  applyLobby();
}
$('btn-back-lobby').addEventListener('click', enterLobbyView);

// --- Round ---
function beginRound(r: RoundMsg) {
  if (r.seq <= roundSeq || !net) return;
  const self = me();
  roundSeq = r.seq;
  if (r.round === 1) { kills = 0; deaths = 0; }
  if (!self || self.team < 0) {
    // spettatore: resta nella lobby (ma se è l'host continua a controllare la fine del round)
    roundOver = false;
    roundLive = false;
    setTimeout(() => { if (roundSeq === r.seq && !roundOver) { roundLive = true; roundStartAt = performance.now(); } }, 3000);
    applyLobby();
    return;
  }
  leaveGallery();
  const wasPlaying = mode === 'online';
  if (!wasPlaying) fadeFlash();
  mode = 'online';
  heroIndex = self.hero;
  const ult = r.round > 1 ? player.ult : 0; // l'ultimate caricata resta tra un round e l'altro
  const mates = lobby!.players.filter((p) => p.team === self.team);
  const spots = arena.spawns.filter((s) => (self.team === 0 ? s.z > 0 : s.z < 0));
  placePlayer(heroIndex, spots[Math.max(0, mates.indexOf(self)) % spots.length]);
  player.ult = ult;
  player.rootT = 3; // fermi durante il conto alla rovescia
  abilities.clearWalls();
  roundLive = false;
  roundOver = false;
  intermission = true;
  countdownUntil = performance.now() + 3000;
  hud.setRoom(`Stanza <b>${net.code}</b>`);
  applyLobby();
  sendState();
  if (!wasPlaying || !input.locked) {
    $('play').textContent = 'Entra nello scontro';
    $('btn-stop').classList.add('hidden');
    showPanel('pause');
    input.lock();
  }
}

function onRoundEnd(e: RoundEndMsg) {
  if (lobby) lobby.score = e.score;
  roundOver = true;
  roundLive = false;
  intermission = true;
  countdownUntil = 0;
  if (mode !== 'online') { renderLobby(); if (e.final && mode === 'lobby') myReady = false; return; }
  const mine = myTeam();
  const who = e.winner === -1 ? 'Pareggio' : e.winner === mine ? 'Round vinto!' : 'Round perso';
  const why = e.reason === 'time' ? 'Tempo scaduto: vince chi ha più vita · ' : e.reason === 'left' ? 'Un giocatore è uscito · ' : '';
  hud.setDeath(e.reason === 'stop' ? 'Partita terminata' : who, `${why}Blu ${e.score[0]} – ${e.score[1]} Rossa`);
  if (e.final) setTimeout(() => showResults(e), 2500);
}

function showResults(e: RoundEndMsg) {
  const [a, b] = e.score;
  const win = a === b ? -1 : a > b ? 0 : 1;
  const mine = myTeam();
  $('results-title').textContent = win === -1 ? 'PAREGGIO' : win === mine ? 'HAI VINTO!' : 'HAI PERSO';
  $('results-score').innerHTML = `<span class="blue">Blu ${a}</span> – <span class="red">${b} Rossa</span>`;
  const rows = scoreRows();
  $('results-table').innerHTML = '<tr><th>Squadra</th><th>Giocatore</th><th>Eroe</th><th>Uccisioni</th><th>Morti</th></tr>' +
    rows.map((r) => `<tr class="${r.me ? 'me' : ''}"><td class="${r.team === 0 ? 'blue' : 'red'}">${TEAM_NAMES[r.team] ?? ''}</td><td>${esc(r.name)}</td><td>${r.hero}</td><td>${r.k}</td><td>${r.d}</td></tr>`).join('');
  hud.setDeath(null);
  $('round-bar').innerHTML = '';
  mode = 'lobby';
  intermission = true;
  scene.remove(player.model.root);
  applyLobby();
  if (document.pointerLockElement) document.exitPointerLock();
  showPanel('results');
}

function scoreRows() {
  return [
    { name: myName, hero: player.hero.name, k: kills, d: deaths, me: true, team: myTeam() },
    ...[...remotes.values()].filter((r) => r.state && teamOf(r.id) >= 0).map((r) => ({ name: r.name, hero: r.hero.name, k: r.state!.k, d: r.state!.d, me: false, team: teamOf(r.id) })),
  ].sort((a, b) => a.team - b.team || b.k - a.k || a.d - b.d);
}

/** barra in alto: punteggio, round e tempo */
function updateRoundBar() {
  if (mode !== 'online' || !lobby) return;
  let clock = '';
  if (lobby.cfg.timer) {
    const left = roundLive ? Math.max(0, roundTime - (performance.now() - roundStartAt) / 1000) : roundOver ? 0 : roundTime;
    const s = Math.ceil(left);
    clock = `<span class="clock ${s <= 10 && roundLive ? 'low' : ''}">${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}</span>`;
  }
  const html = `<span class="blue">Blu ${lobby.score[0]}</span>${clock}<span class="red">${lobby.score[1]} Rossa</span><small>Round ${lobby.round}${lobby.cfg.bo ? ' · Bo' + lobby.cfg.bo : ''}</small>`;
  const bar = $('round-bar');
  if (bar.innerHTML !== html) bar.innerHTML = html;
}

function nameOf(id: string) {
  if (net && id === net.selfId) return myName;
  return remotes.get(id)?.name ?? lobby?.players.find((p) => p.id === id)?.name ?? '???';
}

// --- Rete ---
function setupNet(n: Net) {
  n.onState = (id, s) => {
    let r = remotes.get(id);
    if (!r) { r = new RemotePlayer(id, scene, s.c); remotes.set(id, r); applyLobby(); }
    r.receive(s);
  };
  n.onShot = (id, s) => {
    const r = remotes.get(id);
    if (!r?.active) return;
    // l'animazione di roccia e palla di fuoco parte già con il messaggio dell'abilità
    const h = HEROES[s.h] ?? HEROES[0];
    if (s.k === 'base' ? h.id !== 'earth' : s.k !== 'fireball') r.model.playAbility(s.k);
    const def = s.k === 'base' ? h.shot : SPECIAL_SHOTS[s.k];
    if (def && mode === 'online') shots.fire(new THREE.Vector3(...s.o), new THREE.Vector3(...s.t), def, false, 1);
  };
  n.onAbility = (id, a) => {
    if (mode !== 'online') return;
    if (!(a.k === 'flystep' && !a.i) && a.k !== 'hurrpos') remotes.get(id)?.model.playAbility(a.k);
    abilities.play(a, false);
  };
  n.onHit = (from, h) => {
    if (player.dead || intermission || mode !== 'online') return;
    if (teamOf(from) === myTeam()) return; // niente fuoco amico
    const killed = player.takeDamage(h.dmg, h.kb, h.slow);
    hud.hurt();
    // colpo subito: scossa proporzionale al danno e lampo sul proprio eroe
    fx.shake(Math.min(0.55, 0.12 + h.dmg / 220));
    player.model.flash(1);
    hud.setHp(player.hp, player.maxHp);
    if (killed) {
      deaths++;
      const killer = nameOf(from);
      n.sendKill({ victim: n.selfId, killer: from });
      hud.killFeed(killer, myName, true);
      hud.setDeath(`Eliminato da ${killer}`, 'Aspetta la fine del round');
      sendState();
    }
  };
  n.onKill = (k) => {
    const mine = k.killer === n.selfId;
    if (mine && roundLive) { kills++; hud.hit(true); }
    hud.killFeed(nameOf(k.killer), nameOf(k.victim), mine);
  };
  n.onLobby = (l, from) => {
    if (l.host !== from) return;
    if (isHost) {
      // due host nella stessa stanza: resta quello con l'identificativo più basso
      if (from < n.selfId) { isHost = false; } else { hostBroadcast(); return; }
    }
    const first = !lobby;
    lobby = l;
    const self = me();
    if (first || !self || self.name !== myName || self.hero !== heroIndex || (l.phase === 'lobby' && self.ready !== myReady)) sendMe();
    if (self && l.phase === 'lobby' && wantTeam !== undefined && self.team === wantTeam) wantTeam = undefined;
    applyLobby();
  };
  n.onMe = (m, from) => { if (isHost) hostUpsert(from, m); };
  n.onRound = (r, from) => { if (lobby && from === lobby.host) beginRound(r); };
  n.onRoundEnd = (e, from) => { if (lobby && from === lobby.host && e.seq === roundSeq) onRoundEnd(e); };
  n.onJoin = () => { if (isHost) hostBroadcast(); sendState(); };
  n.onLeave = (id) => {
    remotes.get(id)?.dispose();
    remotes.delete(id);
    if (!lobby) return;
    const wasHost = id === lobby.host;
    lobby.players = lobby.players.filter((p) => p.id !== id);
    if (isHost) { hostBroadcast(); return; }
    if (wasHost) {
      // l'host è uscito: lo diventa chi ha l'identificativo più basso
      const ids = lobby.players.map((p) => p.id).filter((p) => p === n.selfId || remotes.has(p)).sort();
      if (ids[0] === n.selfId) becomeHost(lobby);
    }
    applyLobby();
  };
}

// ogni 2 secondi: l'host ripete lo stato della lobby, gli altri le proprie scelte (così nessuno resta indietro)
setInterval(() => {
  if (!net) return;
  if (isHost) { hostBroadcast(); return; }
  if (lobby) { net.sendMe(myInfo(), lobby.host); return; }
  // nessun host dopo 8 secondi (stanza vuota o host uscito): la lobby la apriamo noi
  if (mode === 'lobby' && net.selfId && performance.now() - lobbyWaitStart > 8000) {
    becomeHost({ host: net.selfId, cfg: { ...cfgSel }, players: [], phase: 'lobby', score: [0, 0], round: 0, seq: 1 });
  }
}, 2000);

const r3 = (v: THREE.Vector3): [number, number, number] => [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)];

function sendState() {
  if (!net) return;
  const b = player.body;
  const s: PlayerState = {
    n: myName, c: heroIndex, p: r3(b.pos), v: r3(b.vel), y: +tpc.yaw.toFixed(3), pi: +tpc.pitch.toFixed(3),
    hp: player.hp, a: player.aiming > 0.5 ? 1 : 0, g: b.grounded ? 1 : 0, dead: player.dead ? 1 : 0, k: kills, d: deaths,
    m: roundSeq, fl: player.flags,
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
    if (!isEnemy(r)) continue;
    list.push({ pos: r.model.root.position, apply: (dmg, kb, slow) => net?.sendHit(r.id, { dmg, kb, slow }) });
  }
  for (const d of dummies) {
    if (!d.alive) continue;
    list.push({ pos: d.root.position, apply: (dmg) => { if (dmg > 0) d.damage(dmg); } });
  }
  return list;
}

const abilities = new Abilities(scene, fx, tweens, arena, aoeTargets, dealt, (m) => net?.sendAbility(m));
shots.onExplode = (p, def, owned) => {
  explosion(scene, tweens, fx, p, def.aoe!.radius, def.color, def.el);
  if (def.el === 'fire') abilities.scorch(p, def.aoe!.radius * 0.7);
  if (owned) abilities.aoe(p, def.aoe!.radius, def.aoe!.damage, 6, 5);
};

function cast(m: AbilityMsg) {
  if (!(m.k === 'flystep' && !m.i)) player.model.playAbility(m.k);
  abilities.play(m, true);
  net?.sendAbility(m);
}

const muzzle = new THREE.Vector3();
/** si può colpire: in gioco, vivo e della squadra avversaria */
const isEnemy = (r: RemotePlayer) => r.active && r.targetable && teamOf(r.id) !== myTeam();
function liveTargets() {
  return [...dummies.map((d) => d.hitbox), ...[...remotes.values()].filter(isEnemy).map((r) => r.hitbox)];
}

// anteprima dei personaggi: eroe vicino ai manichini, che mira sempre a quello centrale
const G_POS = arena.gallery.pos;
const G_TARGET = arena.gallery.target;

/** punto mirato: il centro dello schermo, oppure il manichino centrale nell'anteprima */
function aimAt(withTargets = true) {
  if (mode === 'gallery') return G_TARGET.clone();
  return tpc.aimPoint(arena.solids, withTargets ? liveTargets() : []);
}

/** spara verso il mirino; spread = deviazione orizzontale (radianti); from = mano o punto di partenza */
function shoot(def: ShotDef, kind: string, spread = 0, from?: THREE.Object3D | THREE.Vector3) {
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
  shots.fire(muzzle, aim, def, true);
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
      shoot(h.shot, 'base', 0, player.model.activeHand);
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
  let y = arena.terrain?.ground(p.x, p.z, p.y + 0.3) ?? 0;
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

let wallId = 0;
let flameFuel = ABILITY.flame.fuel;
let flameTick = 0;
let meteor: { phase: 'rise' | 'fly'; t: number; dir: THREE.Vector3 } | null = null;

/** crea il giocatore locale con i suoi collegamenti */
function makePlayer(i: number) {
  return new Player(i);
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


const DEBUG = new URLSearchParams(location.search).has('debug'); // ?debug: ultimate sempre carica, per le prove
if (DEBUG) Object.assign(window, { __pos: () => player.body.pos.toArray().map((v) => +v.toFixed(2)), __yaw: (y: number) => (tpc.yaw = y) });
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
    ${stat('Schivata (ricarica)', 7 - h.dodge.cd, 3, h.dodge.cd + ' s')}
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
  player.protection = 0;
  tpc.yaw = 0;
  tpc.pitch = -0.12;
}

function openGallery() {
  fadeFlash();
  mode = 'gallery';
  galleryHero = heroIndex;
  // manichini vicini e affiancati: anche i colpi a ventaglio vanno a segno
  dummies = [-1.1, 0, 1.1].map((x) => new Dummy(new THREE.Vector3(G_TARGET.x + x, arena.terrain?.floor(G_TARGET.x + x, G_TARGET.z) ?? 0, G_TARGET.z)));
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
  fadeFlash();
  for (const d of dummies) scene.remove(d.root);
  dummies = [];
  scene.remove(player.model.root);
  camera.clearViewOffset();
  mode = net ? 'lobby' : 'menu';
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
$('gallery-back').addEventListener('click', () => { leaveGallery(); showPanel(net ? 'lobby' : 'menu'); });
$('gallery-pick').addEventListener('click', () => { setHero(galleryHero); leaveGallery(); showPanel(net ? 'lobby' : 'menu'); });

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

  hostCheckRoundEnd();
  if (mode === 'menu' || mode === 'lobby') {
    menuCam(t);
  } else if (mode === 'gallery') {
    galleryHold = Math.max(0, galleryHold - dt);
    updateFlame(dt, galleryHold > 0);
    player.update(dt, input, tpc.yaw, tpc.pitch, arena.colliders);
    updateMeteor(dt);
    tpc.update(player.body.pos, arena.solids);
    if (Math.abs(galleryOrbit) > 0.001) {
      const c = player.body.pos.clone().add(new THREE.Vector3(0, 1.1, 0));
      const off = new THREE.Vector3(0, 0.5, 3.4).applyAxisAngle(new THREE.Vector3(0, 1, 0), tpc.yaw + galleryOrbit);
      camera.position.copy(c).add(off);
      camera.lookAt(c);
    }
    for (const d of dummies) d.update(dt, camera);
    shots.update(dt, arena.solids, liveTargets(), (e) => {
      hud.damageNumber(e.point, camera, e.damage, e.head);
    }, player.hitbox);
  } else {
    if (input.locked) tpc.look(input.mouseDX * input.sensitivity, input.mouseDY * input.sensitivity);
    updateFlame(dt, input.locked && input.down('Mouse2') && !intermission);
    player.update(dt, input, tpc.yaw, tpc.pitch, arena.colliders);
    updateMeteor(dt);
    if (player.body.pos.y < -20) player.teleport(player.body.safe ?? arena.spawns[0]);
    tpc.update(player.body.pos, arena.solids);

    // conto alla rovescia del round
    if (mode === 'online' && countdownUntil > 0) {
      const left = (countdownUntil - performance.now()) / 1000;
      if (left > 0) hud.setDeath(`Round ${lobby?.round ?? 1}`, `Si parte tra ${Math.ceil(left)}…`);
      else {
        countdownUntil = 0;
        intermission = false;
        roundLive = true;
        roundStartAt = performance.now();
        hud.setDeath(null);
      }
    }
    if (mode === 'online') updateRoundBar();

    fireCd -= dt;
    if (input.locked && input.fire && fireCd <= 0 && !player.dead && !intermission) {
      if (player.rootT <= 0 && !player.meteor && fireBase()) fireCd = player.hero.fireRate;
    }
    useAbilities();

    for (const r of remotes.values()) r.update(dt);
    const targets = [...liveTargets(), ...(player.dead ? [] : [player.hitbox])];
    shots.update(dt, arena.solids, targets, (e) => {
      if (e.remoteId) net?.sendHit(e.remoteId, { dmg: e.damage, slow: e.slow });
      player.ult = Math.min(1, player.ult + e.damage / ULT_DAMAGE);
      hud.hit(e.kill, e.head);
      hud.damageNumber(e.point, camera, e.damage, e.head);
      if (e.remoteId) remotes.get(e.remoteId)?.model.flash(e.head ? 1.5 : 1);
      if (e.kill || e.head) fx.shake(e.kill ? 0.3 : 0.12);
    }, player.hitbox);
    for (const d of dummies) d.update(dt, camera);

    sendTimer -= dt;
    if (sendTimer <= 0) { sendTimer = SEND_RATE; sendState(); }

    const tab = input.down('Tab');
    hud.showScoreboard(tab, tab ? scoreRows() : []);
  }

  if (mode !== 'menu' && mode !== 'lobby') {
    const h = player.hero;
    hud.setSlots([player.dodgeCd / h.dodge.cd, player.cdR / h.abilities.rmb.cd, player.cdE / h.abilities.e.cd, player.cdF / h.abilities.f.cd, player.ult]);
    hud.setHp(player.hp, player.maxHp);
  }

  fx.update(dt);
  tickFire(dt);
  tweens.update(dt);
  crystal.rotation.y += dt * 0.8;
  tickArenaDetail(t);
  crystal.position.y = crystal.userData.baseY + Math.sin(t * 1.5) * 0.25;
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
