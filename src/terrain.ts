/**
 * Collisioni dell'arena modellata: una griglia (celle da 50 cm) calcolata in anticipo dal modello 3D.
 * Per ogni cella ci sono fino a K superfici incontrate scendendo dall'alto, dalla più bassa:
 * positive = rivolte verso l'alto (ci si può stare sopra), negative = verso il basso (sotto chiome, archi…).
 * Le celle vuote sono fuori dall'arena: muro invisibile ai piedi delle montagne.
 */
export const STEP = 0.6;

export class Terrain {
  private W: number;
  private D: number;
  private K: number;
  private x0: number;
  private z0: number;
  private R: number;
  private data: Int16Array;

  constructor(buf: ArrayBuffer) {
    const h = new Int32Array(buf, 0, 8);
    [this.W, this.D, this.K] = [h[0], h[1], h[2]];
    this.x0 = h[3] / 1000;
    this.z0 = h[4] / 1000;
    this.R = h[5] / 1000;
    this.data = new Int16Array(buf, 32);
  }

  /** indice della prima superficie della cella, oppure -1 se fuori dalla griglia */
  private cell(x: number, z: number) {
    const i = Math.floor((x - this.x0) / this.R), j = Math.floor((z - this.z0) / this.R);
    if (i < 0 || j < 0 || i >= this.W || j >= this.D) return -1;
    return (j * this.W + i) * this.K;
  }

  private value(c: number, k: number) {
    const v = this.data[c + k];
    return v === 0 ? null : { y: Math.abs(v) / 100 - 20, up: v > 0 };
  }

  /** altezza su cui appoggiano i piedi a quota y (la superficie più alta raggiungibile con un gradino) */
  ground(x: number, z: number, y: number): number | null {
    const c = this.cell(x, z);
    if (c < 0) return null;
    let best: number | null = null;
    for (let k = 0; k < this.K; k++) {
      const s = this.value(c, k);
      if (!s) break;
      if (s.up && s.y <= y + STEP) best = s.y;
    }
    return best;
  }

  /** un corpo alto h con i piedi a quota y non può stare in questa cella */
  blocked(x: number, z: number, y: number, h: number, step = STEP) {
    const c = this.cell(x, z);
    if (c < 0 || this.data[c] === 0) return true;
    for (let k = 0; k < this.K; k++) {
      const s = this.value(c, k);
      if (!s) return false;
      if (s.y > y + step) return s.up || s.y < y + h; // dentro la roccia, oppure soffitto basso
    }
    return false;
  }

  /** cilindro di raggio r: controlla il centro e otto punti sul bordo */
  blockedDisc(x: number, z: number, y: number, h: number, r: number) {
    if (this.blocked(x, z, y, h)) return true;
    for (let a = 0; a < 8; a++) {
      const t = (a / 8) * Math.PI * 2;
      // sul bordo del cilindro si tollera un po' di pendenza in più: scale e rampe ripide si salgono camminando
      if (this.blocked(x + Math.cos(t) * r, z + Math.sin(t) * r, y, h, STEP + 0.3)) return true;
    }
    return false;
  }

  /** il punto è dentro la roccia (o fuori dall'arena) */
  solid(x: number, y: number, z: number) {
    const c = this.cell(x, z);
    if (c < 0 || this.data[c] === 0) return true;
    for (let k = 0; k < this.K; k++) {
      const s = this.value(c, k);
      if (!s) return false;
      if (s.y > y) return s.up;
    }
    return false;
  }

  /** altezza del suolo più basso camminabile (per posare manichini e punti di partenza) */
  floor(x: number, z: number, from = 3) {
    return this.ground(x, z, from) ?? 0;
  }
}
