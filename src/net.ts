import { joinRoom, type MessageAction, type Room } from 'trystero';
import type { AbilityMsg } from './abilities';

/** Stato di un giocatore inviato agli altri ~20 volte al secondo. */
export interface PlayerState {
  n: string; // nome
  c: number; // indice dell'eroe (HEROES)
  p: [number, number, number]; // posizione dei piedi
  v: [number, number, number]; // velocità
  y: number; // yaw
  pi: number; // pitch
  hp: number;
  a: number; // 1 se sta sparando
  g: number; // 1 se è a terra
  dead: number; // 1 se è morto
  m: number; // round in corso (seq)
  fl: string; // stati visibili (armatura, scatti, aure…): vedi AnimatedHero.setStatus
  k: number; // uccisioni
  d: number; // morti
}

/** k: 'base' (attacco base dell'eroe h) oppure il nome di un colpo speciale */
export interface ShotMsg { o: [number, number, number]; t: [number, number, number]; h: number; k: string }
export interface HitMsg { dmg: number; kb?: [number, number, number]; slow?: number }
/** configurazione della partita, scelta da chi crea la lobby. bo = round da vincere al meglio di (0 = infinita) */
export interface MatchCfg { bo: 0 | 1 | 3 | 5; timer: boolean; size: 1 | 2 | 3 }
/** un giocatore nella lobby. team -1 = in attesa (squadre piene o partita in corso) */
export interface LobbyPlayer { id: string; name: string; hero: number; team: -1 | 0 | 1; ready: boolean }
/** stato della lobby, deciso e inviato da chi la ospita (host) */
export interface LobbyMsg { host: string; cfg: MatchCfg; players: LobbyPlayer[]; phase: 'lobby' | 'match'; score: [number, number]; round: number; seq: number }
/** un giocatore comunica all'host nome, eroe, squadra voluta e se è pronto */
export interface MeMsg { name: string; hero: number; ready: boolean; team?: 0 | 1 }
/** inizio di un round: seq è un numero sempre crescente che identifica il round */
export interface RoundMsg { seq: number; round: number }
/** fine di un round: winner -1 = pareggio */
export interface RoundEndMsg { seq: number; round: number; winner: -1 | 0 | 1; score: [number, number]; final: boolean; reason: 'ko' | 'time' | 'stop' | 'left' }
export interface KillMsg { victim: string; killer: string }

export const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function randomRoomCode() {
  let s = '';
  for (let i = 0; i < 4; i++) s += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
  return s;
}

/**
 * Rete peer-to-peer: ogni giocatore è connesso direttamente agli altri (WebRTC).
 * I relay pubblici Nostr servono solo a far "trovare" i browser all'inizio.
 * Modello "client autorevole": ognuno controlla il proprio personaggio, chi spara
 * decide se ha colpito e il bersaglio si toglie la vita da solo.
 */
type Handler = (data: any, from: string) => void;

/** Il "tubo" che trasporta i messaggi: Trystero (online) oppure BroadcastChannel (prove locali). */
interface Transport {
  selfId: Promise<string>;
  send(type: string, data: unknown, target?: string): void;
  on(type: string, h: Handler): void;
  onJoin(h: (id: string) => void): void;
  onLeave(h: (id: string) => void): void;
  peerCount(): number;
  leave(): void;
}

function trysteroTransport(code: string): Transport {
  const room: Room = joinRoom(
    { appId: 'zippo-app/arena-pvp', password: `arena-${code}`, maxUsers: 6, identity: 'none' },
    code,
  );
  const actions = new Map<string, MessageAction<any>>();
  const action = (type: string) => {
    let a = actions.get(type);
    if (!a) { a = room.makeAction<any>(type); actions.set(type, a); }
    return a;
  };
  return {
    selfId: room.getSelf().then((s) => s.peerId),
    send: (type, data, target) => { void action(type).send(data, target ? { target } : undefined).catch(() => {}); },
    on: (type, h) => action(type).onMessage((d, c) => h(d, c.peerId)),
    onJoin: (h) => room.onPeerJoin(({ peerId }) => h(peerId)),
    onLeave: (h) => room.onPeerLeave(({ peerId }) => h(peerId)),
    peerCount: () => Object.keys(room.getPeers()).length,
    leave: () => void room.leave(),
  };
}

/** Prove in locale: più schede dello stesso browser, senza internet. Si attiva con ?locale nell'indirizzo. */
function localTransport(code: string): Transport {
  const id = Math.random().toString(36).slice(2, 10);
  const ch = new BroadcastChannel(`arena-${code}`);
  const handlers = new Map<string, Handler[]>();
  const peers = new Map<string, number>();
  let join: (id: string) => void = () => {};
  let leave: (id: string) => void = () => {};
  const post = (type: string, data: unknown, to?: string) => ch.postMessage({ from: id, to, type, data });
  ch.onmessage = (e) => {
    const m = e.data as { from: string; to?: string; type: string; data: unknown };
    if (m.to && m.to !== id) return;
    if (!peers.has(m.from)) { peers.set(m.from, performance.now()); join(m.from); }
    peers.set(m.from, performance.now());
    for (const h of handlers.get(m.type) ?? []) h(m.data, m.from);
  };
  const beat = setInterval(() => {
    post('_ping', null);
    for (const [p, t] of peers) if (performance.now() - t > 10000) { peers.delete(p); leave(p); }
  }, 500);
  return {
    selfId: Promise.resolve(id),
    send: (type, data, target) => post(type, data, target),
    on: (type, h) => handlers.set(type, [...(handlers.get(type) ?? []), h]),
    onJoin: (h) => (join = h),
    onLeave: (h) => (leave = h),
    peerCount: () => peers.size,
    leave: () => { clearInterval(beat); ch.close(); },
  };
}

/**
 * Rete peer-to-peer: ogni giocatore è connesso direttamente agli altri (WebRTC).
 * I relay pubblici Nostr servono solo a far "trovare" i browser all'inizio.
 * Modello "client autorevole": ognuno controlla il proprio personaggio, chi spara
 * decide se ha colpito e il bersaglio si toglie la vita da solo.
 */
export class Net {
  private t: Transport;
  selfId = '';
  /** si risolve quando conosciamo il nostro identificativo */
  ready: Promise<string>;

  onState: (id: string, s: PlayerState) => void = () => {};
  onShot: (id: string, s: ShotMsg) => void = () => {};
  onHit: (from: string, h: HitMsg) => void = () => {};
  onKill: (k: KillMsg) => void = () => {};
  onAbility: (id: string, a: AbilityMsg) => void = () => {};
  onLobby: (l: LobbyMsg, from: string) => void = () => {};
  onMe: (m: MeMsg, from: string) => void = () => {};
  onRound: (r: RoundMsg, from: string) => void = () => {};
  onRoundEnd: (r: RoundEndMsg, from: string) => void = () => {};
  onLeave: (id: string) => void = () => {};
  onJoin: (id: string) => void = () => {};

  constructor(public code: string, local = false) {
    this.t = local ? localTransport(code) : trysteroTransport(code);
    this.t.on('st', (s, id) => this.onState(id, s));
    this.t.on('sh', (s, id) => this.onShot(id, s));
    this.t.on('hit', (h, id) => this.onHit(id, h));
    this.t.on('kill', (k) => this.onKill(k));
    this.t.on('ab', (a, id) => this.onAbility(id, a));
    this.t.on('lob', (l, id) => this.onLobby(l, id));
    this.t.on('me', (m, id) => this.onMe(m, id));
    this.t.on('rnd', (r, id) => this.onRound(r, id));
    this.t.on('rend', (r, id) => this.onRoundEnd(r, id));
    this.t.onJoin((id) => this.onJoin(id));
    this.t.onLeave((id) => this.onLeave(id));
    this.ready = this.t.selfId.then((id) => (this.selfId = id));
  }

  get peerCount() { return this.t.peerCount(); }

  sendState(s: PlayerState) { this.t.send('st', s); }
  sendShot(s: ShotMsg) { this.t.send('sh', s); }
  sendHit(target: string, h: HitMsg) { this.t.send('hit', h, target); }
  sendKill(k: KillMsg) { this.t.send('kill', k); }
  sendAbility(a: AbilityMsg) { this.t.send('ab', a); }
  sendLobby(l: LobbyMsg) { this.t.send('lob', l); }
  sendMe(m: MeMsg, host: string) { this.t.send('me', m, host); }
  sendRound(r: RoundMsg) { this.t.send('rnd', r); }
  sendRoundEnd(r: RoundEndMsg) { this.t.send('rend', r); }

  leave() { this.t.leave(); }
}
