import type { HeroLook } from './character';

export interface ShotDef {
  color: number;
  size: number;
  speed: number;
  damage: number;
  /** esplosione all'impatto */
  aoe?: { radius: number; damage: number };
}

export interface HeroDef {
  id: 'earth' | 'fire';
  name: string;
  role: string;
  hp: number;
  speed: number;
  jump: number;
  look: HeroLook;
  fireRate: number;
  shot: ShotDef;
  dodge: { speed: number; time: number; cd: number };
  /** abilità: E, clic destro, ultimate Q */
  abilities: { e: { name: string; cd: number }; rmb: { name: string; cd: number }; q: { name: string } };
  desc: string;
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
    shot: { color: 0xa89070, size: 0.26, speed: 48, damage: 38 },
    dodge: { speed: 17, time: 0.22, cd: 3 },
    abilities: {
      e: { name: 'Muro di roccia', cd: 10 },
      rmb: { name: 'Scossa', cd: 7 },
      q: { name: 'Frana' },
    },
    desc: 'Lento e resistente. Alza muri, scuote il terreno e fa piovere un macigno.',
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
    shot: { color: 0xff8a3c, size: 0.12, speed: 72, damage: 13 },
    dodge: { speed: 24, time: 0.2, cd: 2 },
    abilities: {
      e: { name: 'Palla di fuoco', cd: 6 },
      rmb: { name: 'Ali di fiamma', cd: 8 },
      q: { name: 'Supernova' },
    },
    desc: 'Veloce e fragile. Raffiche rapide, esplosioni e salti in volo.',
  },
];

/** palla di fuoco dell'abilità E di Vampa */
export const FIREBALL: ShotDef = { color: 0xff5a2a, size: 0.4, speed: 34, damage: 25, aoe: { radius: 4.5, damage: 55 } };

/** danni necessari per caricare l'ultimate (si carica anche col tempo) */
export const ULT_DAMAGE = 900;
export const ULT_PER_SECOND = 0.012;
