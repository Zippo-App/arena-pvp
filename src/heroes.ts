import type { HeroLook } from './character';
import type { Element } from './fx';

/** forma del proiettile */
export type ShotShape = 'orb' | 'rock' | 'streak' | 'crescent' | 'bubble' | 'wisp' | 'bolt';

export interface ShotDef {
  /** elemento: decide scia e impatto */
  el: Element;
  shape: ShotShape;
  color: number;
  size: number;
  speed: number;
  damage: number;
  /** secondi di volo prima di sparire (gittata = speed × life) */
  life?: number;
  /** esplosione all'impatto */
  aoe?: { radius: number; damage: number };
  /** rallentamento (secondi) inflitto a chi viene colpito */
  slow?: number;
  /** accecamento (secondi) inflitto a chi viene colpito */
  blind?: number;
  /** segue un po' il bersaglio più vicino per qualche istante */
  homing?: { time: number; turn: number };
}

export type Slot = 'rmb' | 'e' | 'f' | 'q';

export interface AbilityInfo { name: string; cd: number; desc: string; icon: string }

/** tipo di schivata: ogni eroe ha la sua */
export type DodgeKind = 'dig' | 'rocket' | 'breath' | 'skate' | 'volt' | 'soul';

export interface HeroDef {
  id: 'earth' | 'fire' | 'air' | 'water' | 'lightning' | 'shadow';
  name: string;
  role: string;
  hp: number;
  speed: number;
  jump: number;
  look: HeroLook;
  /** pausa minima tra due attacchi base */
  fireRate: number;
  shot: ShotDef;
  baseName: string;
  baseDesc: string;
  dodge: { kind: DodgeKind; name: string; icon: string; desc: string; speed: number; time: number; cd: number };
  /** abilità: clic destro, E, F, ultimate Q (cd = 0 per l'ultimate) */
  abilities: Record<Slot, AbilityInfo>;
  desc: string;
  /** difficoltà da 1 a 3, solo informativa */
  difficulty: number;
}

export const HEROES: HeroDef[] = [
  {
    id: 'earth',
    name: 'Oren',
    role: 'Terra · Difensore',
    hp: 260,
    speed: 6.2,
    jump: 8.8,
    look: { kind: 'earth', sex: 'm', skin: 0xb07a5c, body: 0x6c7f5a, accent: 0x5e3426, glow: 0x7be05a, hair: 0x3a2a20 },
    fireRate: 0.8,
    shot: { el: 'earth', shape: 'rock', color: 0xa89070, size: 0.3, speed: 50, damage: 40 },
    baseName: 'Rock Slab',
    baseDesc: 'Batte un piede a terra, ne esce una roccia e la calcia dove miri.',
    dodge: { kind: 'dig', name: 'Dig Dash', icon: '🕳️', desc: 'Si tuffa sotto terra come una talpa e riemerge più avanti. Mentre scava non può essere colpito.', speed: 16, time: 0.55, cd: 4 },
    abilities: {
      rmb: { name: 'Stomping Ground', icon: '💥', cd: 7, desc: 'Unisce le mani e le sbatte al suolo: danni e nemici respinti tutto attorno.' },
      e: { name: 'Wall', icon: '🧱', cd: 10, desc: 'Si accovaccia e solleva un muro di roccia. Premi di nuovo E per calciare il muro dove miri.' },
      f: { name: 'Metal Skin', icon: '🛡️', cd: 12, desc: 'Un\'armatura di metallo lo ricopre per 4 secondi: subisce metà dei danni.' },
      q: { name: 'Rock Stomp', icon: '🪨', cd: 0, desc: 'Un enorme macigno cade dove miri dopo un avviso a terra.' },
    },
    desc: 'Lento e resistentissimo. Protegge la squadra e schiaccia chi si avvicina.',
    difficulty: 1,
  },
  {
    id: 'fire',
    name: 'Ignis',
    role: 'Fuoco · Attaccante',
    hp: 180,
    speed: 7.6,
    jump: 9.2,
    look: { kind: 'fire', sex: 'm', skin: 0xd8a080, body: 0xb5402c, accent: 0x3d2420, glow: 0xffa53c, hair: 0xff7a2a },
    fireRate: 0.2,
    shot: { el: 'fire', shape: 'wisp', color: 0xff8a3c, size: 0.13, speed: 46, damage: 13, life: 1.4, homing: { time: 0.45, turn: 5 } },
    baseName: 'Will O Wisp',
    baseDesc: 'Apre la mano e lancia 3 fiammelle che inseguono un po\' il bersaglio più vicino. Si riusa quando sono sparite tutte.',
    dodge: { kind: 'rocket', name: 'Rocket Dash', icon: '🚀', desc: 'Si inclina e scatta con il fuoco sotto i piedi.', speed: 26, time: 0.22, cd: 2.5 },
    abilities: {
      rmb: { name: 'Flamethrower', icon: '🔥', cd: 7, desc: 'Tieni premuto: unisce le mani e spara una fiammata continua. Fermo sul posto, anche sospeso in aria.' },
      e: { name: 'Fire Ball', icon: '☄️', cd: 6, desc: 'Carica una palla di fuoco nella mano destra e la lancia: esplode con danno ad area.' },
      f: { name: 'Flame Pillar', icon: '🌋', cd: 9, desc: 'Una colonna di fuoco sale dove miri dopo un avviso a terra.' },
      q: { name: 'Meteor', icon: '🌠', cd: 0, desc: 'Si alza in aria e si lancia dove miri come una meteora, esplodendo all\'impatto.' },
    },
    desc: 'Veloce e fragile. Tantissimi danni, da usare con astuzia.',
    difficulty: 2,
  },
  {
    id: 'air',
    name: 'Bree',
    role: 'Aria · Mobilità',
    hp: 170,
    speed: 8.2,
    jump: 9.4,
    look: { kind: 'air', sex: 'f', skin: 0xe8c0a0, body: 0xd8e4e8, accent: 0x5a7f9a, glow: 0x8ee8ff, hair: 0xf4f4f0 },
    fireRate: 0.28,
    shot: { el: 'air', shape: 'streak', color: 0xc8f4ff, size: 0.14, speed: 95, damage: 18 },
    baseName: 'Air Blast',
    baseDesc: 'Un pugno all\'aria che lancia un getto dove miri, alternando mano destra e sinistra.',
    dodge: { kind: 'breath', name: 'Breath Dash', icon: '💨', desc: 'Si inclina e fluttua nella direzione scelta, portata dal vento.', speed: 15, time: 0.45, cd: 2.5 },
    abilities: {
      rmb: { name: 'Fly Step', icon: '🪽', cd: 4, desc: 'In aria: un secondo salto più alto con una capriola. A terra: un salto potenziato.' },
      e: { name: 'Air Slash', icon: '🌬️', cd: 6, desc: 'Batte le mani e crea un cono d\'aria tagliente dove miri.' },
      f: { name: 'Wind Stream', icon: '🧲', cd: 9, desc: 'Allunga le braccia e tira verso di sé tutti i nemici nel cono.' },
      q: { name: 'Hurricane', icon: '🌪️', cd: 0, desc: 'Un tornado dove miri che insegue il nemico più vicino e rallenta chi colpisce.' },
    },
    desc: 'Agilissima e sfuggente. Sposta i nemici dove vuole.',
    difficulty: 3,
  },
  {
    id: 'water',
    name: 'Koralia',
    role: 'Acqua · Controllo',
    hp: 220,
    speed: 6.9,
    jump: 9,
    look: { kind: 'water', sex: 'f', skin: 0xc8946e, body: 0x2f6f9a, accent: 0xd8e4e8, glow: 0x4fc3ff, hair: 0x1f5f8a },
    fireRate: 0.42,
    shot: { el: 'water', shape: 'streak', color: 0x4fc3ff, size: 0.16, speed: 80, damage: 24, life: 0.32 },
    baseName: 'Water Whip',
    baseDesc: 'Fruste d\'acqua dove miri, alternando mano destra e sinistra. Media distanza.',
    dodge: { kind: 'skate', name: 'Skate Dash', icon: '⛸️', desc: 'Si inclina e scivola, lasciando ghiaccio sotto i piedi.', speed: 20, time: 0.32, cd: 2.5 },
    abilities: {
      rmb: { name: 'Ice Spikes', icon: '🧊', cd: 8, desc: 'Una pozza da cui crescono schegge di ghiaccio verso dove miri: danneggia e rallenta.' },
      e: { name: 'Bubble Shot', icon: '🫧', cd: 6, desc: 'Spara rapidamente 5 bolle: ognuna fa danno separato.' },
      f: { name: 'Healing Water', icon: '💧', cd: 12, desc: 'Un piccolo mulinello d\'acqua la circonda e la cura di 120 punti in 4 secondi.' },
      q: { name: 'Tsunami', icon: '🌊', cd: 0, desc: 'Un\'onda gigante dove miri che travolge, danneggia e rallenta.' },
    },
    desc: 'Resistente e insidiosa. Rallenta, controlla e si cura.',
    difficulty: 2,
  },
  {
    id: 'lightning',
    name: 'Zoom',
    role: 'Fulmine · Area',
    hp: 175,
    speed: 7.8,
    jump: 9.2,
    look: { kind: 'lightning', sex: 'm', skin: 0xd8b090, body: 0x3a3f6a, accent: 0xe8c84a, glow: 0xfff06a, hair: 0xf8f0c0 },
    fireRate: 0.5,
    shot: { el: 'lightning', shape: 'bolt', color: 0xfff06a, size: 0.1, speed: 170, damage: 28 },
    baseName: 'Lightning Strike',
    baseDesc: 'Un colpo quasi istantaneo dove miri, alternando mano destra e sinistra.',
    dodge: { kind: 'volt', name: 'Volt Dash', icon: '⚡', desc: 'Si sposta in un lampo alla fine dello scatto, con scariche alla partenza e all\'arrivo.', speed: 0, time: 0, cd: 3 },
    abilities: {
      rmb: { name: 'Electric Chain', icon: '🔗', cd: 7, desc: 'Un fulmine dove miri: se colpisce salta su altri due nemici, o ricolpisce lo stesso se è solo.' },
      e: { name: 'Thunderbolt', icon: '🌩️', cd: 8, desc: 'Una saetta compare nella mano destra e viene scagliata dove miri: lui scatta dietro di lei, danno ad area.' },
      f: { name: 'Conduit', icon: '🔋', cd: 14, desc: 'Si circonda di elettricità per 5 secondi: più veloce e più danni.' },
      q: { name: 'Tempest', icon: '⛈️', cd: 0, desc: 'Lancia una saetta in cielo: sei fulmini cadono attorno al punto in cui miri.' },
    },
    desc: 'Preciso e rapido. Colpisce più nemici insieme.',
    difficulty: 2,
  },
  {
    id: 'shadow',
    name: 'Lilyx',
    role: 'Ombra · Assassino',
    hp: 165,
    speed: 8,
    jump: 9.6,
    look: { kind: 'shadow', sex: 'f', skin: 0xb8a0b0, body: 0x2a2236, accent: 0x5a3a7a, glow: 0xb57aff, hair: 0x2a1838 },
    fireRate: 0.22,
    shot: { el: 'shadow', shape: 'crescent', color: 0xb57aff, size: 0.18, speed: 80, damage: 16, life: 0.4 },
    baseName: 'Void Slash',
    baseDesc: 'Fendenti d\'ombra dove miri, alternando mano destra e sinistra.',
    dodge: { kind: 'soul', name: 'Soul Dash', icon: '👻', desc: 'Si dissolve in fumo e ricompare alla fine dello scatto.', speed: 30, time: 0.22, cd: 2 },
    abilities: {
      rmb: { name: 'Hex', icon: '🔮', cd: 8, desc: 'Una palla d\'ombra: chi viene colpito resta accecato per un attimo.' },
      e: { name: 'Back Stab', icon: '🗡️', cd: 8, desc: 'Compare alle spalle del nemico che miri (lo vedi evidenziato) e lo accoltella.' },
      f: { name: 'Shadow Recall', icon: '⏪', cd: 9, desc: 'Svanisce nella sua ombra e ricompare dove si trovava 2 secondi fa.' },
      q: { name: 'Eternal Night', icon: '🌑', cd: 0, desc: 'Una cupola di buio: danneggia e acceca chi è dentro. Nessuno vede attraverso, tranne lei.' },
    },
    desc: 'Sfuggente e letale da vicino. Colpisce e sparisce.',
    difficulty: 3,
  },
];

/** colpi speciali, identificati da un nome nei messaggi di rete */
export const SPECIAL_SHOTS: Record<string, ShotDef> = {
  fireball: { el: 'fire', shape: 'orb', color: 0xff5a2a, size: 0.42, speed: 36, damage: 25, aoe: { radius: 4.5, damage: 55 } },
  bubble: { el: 'water', shape: 'bubble', color: 0x7fd4ff, size: 0.24, speed: 42, damage: 14, life: 1.2 },
  thunderbolt: { el: 'lightning', shape: 'bolt', color: 0xfff06a, size: 0.22, speed: 90, damage: 30, aoe: { radius: 3.5, damage: 45 } },
  hex: { el: 'shadow', shape: 'orb', color: 0x7a3aff, size: 0.32, speed: 48, damage: 30, blind: 1.5 },
};

/** danni necessari per caricare l'ultimate (si carica anche col tempo) */
export const ULT_DAMAGE = 900;
export const ULT_PER_SECOND = 0.012;
/** uccisioni per vincere uno scontro */
export const MATCH_KILLS = 15;

/** danni al secondo dell'attacco base, per le statistiche */
export const dps = (h: HeroDef) => Math.round((h.shot.damage * (h.id === 'fire' ? 3 : 1)) / (h.id === 'fire' ? 0.75 : h.fireRate));
