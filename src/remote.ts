import * as THREE from 'three';
import { HeroModel, type HeroLook } from './character';
import type { PlayerState } from './net';

interface Snap { t: number; p: THREE.Vector3; y: number; pi: number }

/** Colori per distinguere i giocatori finché non arrivano gli eroi del passo 3. */
export const LOOKS: HeroLook[] = [
  { skin: 0xb9765a, body: 0x6f8fae, accent: 0x8a4f38, glow: 0x3fd6b0 },
  { skin: 0xc9906e, body: 0xb5533c, accent: 0x5e3426, glow: 0xffb35c },
  { skin: 0x9c6a52, body: 0x6c8f5a, accent: 0x4a3a2a, glow: 0xd9f06a },
  { skin: 0xd8a888, body: 0x7d5e9e, accent: 0x3d2d4a, glow: 0xff7ad9 },
  { skin: 0xa8705a, body: 0xd9a441, accent: 0x6b4a1e, glow: 0x6ad9ff },
  { skin: 0xc08468, body: 0x4f6b7a, accent: 0x2a3a42, glow: 0xff5a5a },
];

export function lookFor(id: string) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) | 0;
  return LOOKS[Math.abs(h) % LOOKS.length];
}

const INTERP_DELAY = 100; // ms: si mostra il passato recente per avere movimenti fluidi

/** Targhetta sopra la testa: nome + barra della vita, ridisegnata solo quando cambia. */
class NameTag {
  sprite: THREE.Sprite;
  private canvas = document.createElement('canvas');
  private tex: THREE.CanvasTexture;
  private key = '';

  constructor(private color: number) {
    this.canvas.width = 256; this.canvas.height = 80;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, depthTest: false }));
    this.sprite.scale.set(2, 0.625, 1);
    this.sprite.renderOrder = 20;
  }

  draw(name: string, hpFrac: number) {
    const key = `${name}|${Math.round(hpFrac * 50)}`;
    if (key === this.key) return;
    this.key = key;
    const g = this.canvas.getContext('2d')!;
    g.clearRect(0, 0, 256, 80);
    g.font = 'bold 32px Nunito, sans-serif';
    g.textAlign = 'center';
    g.lineWidth = 6;
    g.strokeStyle = '#1b1418';
    g.strokeText(name, 128, 36);
    g.fillStyle = '#' + this.color.toString(16).padStart(6, '0');
    g.fillText(name, 128, 36);
    g.fillStyle = '#1b1418';
    g.fillRect(48, 50, 160, 16);
    g.fillStyle = '#ff6a4a';
    g.fillRect(51, 53, 154 * hpFrac, 10);
    this.tex.needsUpdate = true;
  }
}

/** Un altro giocatore visto da noi. */
export class RemotePlayer {
  model: HeroModel;
  hitbox: THREE.Mesh;
  state: PlayerState | null = null;
  private snaps: Snap[] = [];
  private tag: NameTag;
  look: HeroLook;

  constructor(public id: string, private scene: THREE.Scene, lookIndex: number) {
    this.look = LOOKS[lookIndex % LOOKS.length] ?? lookFor(id);
    this.model = new HeroModel(this.look);
    this.hitbox = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1.9, 8), new THREE.MeshBasicMaterial({ visible: false }));
    this.hitbox.position.y = 0.95;
    this.hitbox.userData.remoteId = id;
    this.model.root.add(this.hitbox);
    this.tag = new NameTag(this.look.glow);
    this.tag.sprite.position.y = 2.6;
    this.model.root.add(this.tag.sprite);
    this.model.root.visible = false;
    scene.add(this.model.root);
  }

  get name() { return this.state?.n ?? '...'; }
  get alive() { return !!this.state && !this.state.dead; }

  receive(s: PlayerState) {
    this.state = s;
    this.snaps.push({ t: performance.now(), p: new THREE.Vector3(...s.p), y: s.y, pi: s.pi });
    if (this.snaps.length > 20) this.snaps.shift();
    this.tag.draw(s.n, Math.max(0, s.hp) / 200);
  }

  update(dt: number) {
    const s = this.state;
    if (!s || this.snaps.length === 0) return;
    this.model.root.visible = !s.dead;
    this.hitbox.visible = false;

    const rt = performance.now() - INTERP_DELAY;
    let a = this.snaps[0], b = this.snaps[this.snaps.length - 1];
    for (let i = 0; i < this.snaps.length - 1; i++) {
      if (this.snaps[i].t <= rt && this.snaps[i + 1].t >= rt) { a = this.snaps[i]; b = this.snaps[i + 1]; break; }
    }
    const k = b.t === a.t ? 1 : THREE.MathUtils.clamp((rt - a.t) / (b.t - a.t), 0, 1);
    const pos = a.p.clone().lerp(b.p, k);
    // se i pacchetti sono in ritardo, prosegui un po' con la velocità (max 0.25 s)
    if (rt > b.t) pos.copy(b.p).addScaledVector(new THREE.Vector3(...s.v), Math.min((rt - b.t) / 1000, 0.25));
    let dy = b.y - a.y;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    const yaw = a.y + dy * k;
    const pitch = a.pi + (b.pi - a.pi) * k;

    this.model.root.position.copy(pos);
    this.model.root.rotation.y = yaw + Math.PI;
    this.model.animate(dt, Math.hypot(s.v[0], s.v[2]), !!s.g, s.a, pitch);
  }

  dispose() {
    this.scene.remove(this.model.root);
  }
}
