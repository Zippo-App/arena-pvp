import type { HeroLook } from './character';
import type { Element } from './fx';

export interface ShotDef {
  /** elemento: decide scia e impatto */
  el: Element;
  color: number;
  size: number;
  speed: number;
  damage: number;
  /** esplosione all'impatto */
  aoe?: { radius: number; damage: number };
  /** rallentamento (secondi) inflitto a chi viene colpito */
  slow?: number;
}

export type Slot = 'rmb' | 'e' | 'f' | 'q';

export interface AbilityInfo { name: string; cd: number; desc: string; icon: string }

export interface HeroDef {
  id: 'earth' | 'fire' | 'air' | 'water' | 'lightning' | 'shadow';
  name: string;
  role: string;
  hp: number;
  speed: number;
  jump: number;
  /** doppio salto (Aria) */
  doubleJump?: boolean;
  look: HeroLook;
  fireRate: number;
  shot: ShotDef;
  baseName: string;
  baseDesc: string;
  dodge: { speed: number; time: number; cd: number };
  /** abilità: clic destro, E, F, ultimate Q (cd = 0 per l'ultimate) */
  abilities: Record<Slot, AbilityInfo>;
  desc: string;
  /** difficoltà da 1 a 3, solo informativa */
  difficulty: number;
}

export const HEROES: HeroDef[] = [
  {
    id: 'earth',
    name: 'Macigno',
    role: 'Terra · Difensore',
    hp: 260,
    speed: 6.2,
    jump: 8.8,
    look: { kind: 'earth', skin: 0xa8705a, body: 0x6c7f5a, accent: 0x5e3426, glow: 0x7be05a, hair: 0xeeeae2 },
    fireRate: 0.55,
    shot: { el: 'earth', color: 0xa89070, size: 0.26, speed: 48, damage: 38 },
    baseName: 'Scaglia di pietra',
    baseDesc: 'Proiettile lento e pesante.',
    dodge: { speed: 17, time: 0.22, cd: 3 },
    abilities: {
      rmb: { name: 'Scossa', icon: '💥', cd: 7, desc: 'Onda d\'urto attorno a sé: danni e nemici sbalzati in aria.' },
      e: { name: 'Muro di roccia', icon: '🧱', cd: 10, desc: 'Alza un muro davanti a sé per 6 secondi. Ferma colpi e giocatori.' },
      f: { name: 'Pelle di pietra', icon: '🛡️', cd: 12, desc: 'Per 4 secondi subisce il 60% di danni in meno.' },
      q: { name: 'Frana', icon: '🪨', cd: 0, desc: 'Un enorme macigno cade dove miri dopo un avviso a terra.' },
    },
    desc: 'Lento e resistente. Protegge, blocca e schiaccia.',
    difficulty: 1,
  },
  {
    id: 'fire',
    name: 'Vampa',
    role: 'Fuoco · Attaccante',
    hp: 180,
    speed: 7.6,
    jump: 9.8,
    look: { kind: 'fire', skin: 0xd8a080, body: 0xb5402c, accent: 0x3d2420, glow: 0xffa53c, hair: 0xff7a2a },
    fireRate: 0.13,
    shot: { el: 'fire', color: 0xff8a3c, size: 0.12, speed: 72, damage: 13 },
    baseName: 'Raffica di fiammelle',
    baseDesc: 'Colpi rapidissimi con danno basso.',
    dodge: { speed: 24, time: 0.2, cd: 2 },
    abilities: {
      rmb: { name: 'Ali di fiamma', icon: '🪽', cd: 8, desc: 'Balzo in alto e planata lenta.' },
      e: { name: 'Palla di fuoco', icon: '☄️', cd: 6, desc: 'Sfera lenta che esplode all\'impatto con danno ad area.' },
      f: { name: 'Fiammata', icon: '🔥', cd: 7, desc: 'Getto di fuoco a cono davanti a sé, a corto raggio.' },
      q: { name: 'Supernova', icon: '🌟', cd: 0, desc: 'Si alza in aria ed esplode, colpendo tutto attorno.' },
    },
    desc: 'Veloce e fragile. Tanti danni, da usare con astuzia.',
    difficulty: 2,
  },
  {
    id: 'air',
    name: 'Brezza',
    role: 'Aria · Mobilità',
    hp: 170,
    speed: 8.2,
    jump: 9.5,
    doubleJump: true,
    look: { kind: 'air', skin: 0xe0b896, body: 0xd8e4e8, accent: 0x5a7f9a, glow: 0x8ee8ff, hair: 0xf4f4f0 },
    fireRate: 0.28,
    shot: { el: 'air', color: 0xc8f4ff, size: 0.1, speed: 110, damage: 20 },
    baseName: 'Lama di vento',
    baseDesc: 'Colpo velocissimo e preciso. Passiva: doppio salto.',
    dodge: { speed: 26, time: 0.18, cd: 2 },
    abilities: {
      rmb: { name: 'Raffica', icon: '🌬️', cd: 6, desc: 'Folata a cono che respinge lontano i nemici.' },
      e: { name: 'Ventaglio', icon: '🍃', cd: 7, desc: 'Cinque lame di vento a ventaglio, come un fucile a pompa.' },
      f: { name: 'Passo del vento', icon: '💨', cd: 6, desc: 'Teletrasporto di 9 metri nella direzione in cui guardi.' },
      q: { name: 'Uragano', icon: '🌪️', cd: 0, desc: 'Un tornado dove miri: per 4 secondi solleva e ferisce i nemici.' },
    },
    desc: 'Agilissimo e sfuggente. Sposta i nemici e sparisce.',
    difficulty: 3,
  },
  {
    id: 'water',
    name: 'Marea',
    role: 'Acqua · Controllo',
    hp: 220,
    speed: 6.9,
    jump: 9.2,
    look: { kind: 'water', skin: 0xb88a70, body: 0x2f6f9a, accent: 0xd8e4e8, glow: 0x4fc3ff, hair: 0x1f4f7a },
    fireRate: 0.32,
    shot: { el: 'water', color: 0x4fc3ff, size: 0.18, speed: 58, damage: 22 },
    baseName: 'Sfera d\'acqua',
    baseDesc: 'Colpo di media velocità e buon danno.',
    dodge: { speed: 20, time: 0.2, cd: 2.5 },
    abilities: {
      rmb: { name: 'Sorgente', icon: '💧', cd: 10, desc: 'Si cura di 80 punti vita.' },
      e: { name: 'Onda', icon: '🌊', cd: 7, desc: 'Un\'onda avanza davanti a sé: danni e nemici spinti via.' },
      f: { name: 'Pozza', icon: '🫧', cd: 9, desc: 'Una pozza dove miri: per 4 secondi rallenta e ferisce chi ci sta sopra.' },
      q: { name: 'Tsunami', icon: '🌀', cd: 0, desc: 'Un\'onda gigante che travolge e rallenta tutti davanti a sé.' },
    },
    desc: 'Resistente e insidiosa. Rallenta, respinge e si cura.',
    difficulty: 2,
  },
  {
    id: 'lightning',
    name: 'Saetta',
    role: 'Fulmine · Cecchino',
    hp: 175,
    speed: 7.8,
    jump: 9.6,
    look: { kind: 'lightning', skin: 0xd8b090, body: 0x3a3f6a, accent: 0xe8c84a, glow: 0xfff06a, hair: 0xf8f0c0 },
    fireRate: 0.4,
    shot: { el: 'lightning', color: 0xfff06a, size: 0.1, speed: 170, damage: 30 },
    baseName: 'Dardo elettrico',
    baseDesc: 'Colpo quasi istantaneo, perfetto da lontano.',
    dodge: { speed: 24, time: 0.18, cd: 2.5 },
    abilities: {
      rmb: { name: 'Catena', icon: '⚡', cd: 7, desc: 'Un fulmine colpisce il nemico più vicino davanti a sé e salta su altri due.' },
      e: { name: 'Scatto elettrico', icon: '🏃', cd: 8, desc: 'Scatta di 12 metri in avanti folgorando chi attraversa.' },
      f: { name: 'Campo statico', icon: '🔋', cd: 10, desc: 'Una zona elettrica dove miri: rallenta e ferisce per 3 secondi.' },
      q: { name: 'Tempesta', icon: '🌩️', cd: 0, desc: 'Sei fulmini cadono attorno al punto in cui miri.' },
    },
    desc: 'Preciso e letale da lontano. Colpisce più nemici insieme.',
    difficulty: 2,
  },
  {
    id: 'shadow',
    name: 'Eclissi',
    role: 'Ombra · Assassino',
    hp: 165,
    speed: 8,
    jump: 9.6,
    look: { kind: 'shadow', skin: 0x8a7a8a, body: 0x2a2236, accent: 0x5a3a7a, glow: 0xb57aff, hair: 0x1a1424 },
    fireRate: 0.18,
    shot: { el: 'shadow', color: 0xb57aff, size: 0.11, speed: 85, damage: 15 },
    baseName: 'Pugnali d\'ombra',
    baseDesc: 'Lame rapide a media distanza.',
    dodge: { speed: 26, time: 0.18, cd: 2 },
    abilities: {
      rmb: { name: 'Velo d\'ombra', icon: '👻', cd: 10, desc: 'Diventa invisibile agli avversari per 3 secondi.' },
      e: { name: 'Colpo alle spalle', icon: '🗡️', cd: 8, desc: 'Appare dietro al nemico più vicino davanti a sé e lo colpisce forte.' },
      f: { name: 'Ritorno', icon: '⏪', cd: 9, desc: 'Torna dove si trovava 3 secondi fa e recupera un po\' di vita.' },
      q: { name: 'Notte eterna', icon: '🌑', cd: 0, desc: 'Una cupola di buio attorno a sé: acceca e ferisce i nemici all\'interno.' },
    },
    desc: 'Sfuggente e pericoloso da vicino. Colpisce e sparisce.',
    difficulty: 3,
  },
];

/** colpi speciali, identificati da un nome nei messaggi di rete */
export const SPECIAL_SHOTS: Record<string, ShotDef> = {
  fireball: { el: 'fire', color: 0xff5a2a, size: 0.4, speed: 34, damage: 25, aoe: { radius: 4.5, damage: 55 } },
  blade: { el: 'air', color: 0xc8f4ff, size: 0.12, speed: 90, damage: 16 },
};

/** danni necessari per caricare l'ultimate (si carica anche col tempo) */
export const ULT_DAMAGE = 900;
export const ULT_PER_SECOND = 0.012;
/** uccisioni per vincere uno scontro */
export const MATCH_KILLS = 15;

/** danni al secondo dell'attacco base, per le statistiche */
export const dps = (h: HeroDef) => Math.round(h.shot.damage / h.fireRate);
