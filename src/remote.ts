import * as THREE from 'three';
import { createHero, type HeroAvatar } from './character';
import { HEROES, type HeroDef } from './heroes';
import type { PlayerState } from './net';

interface Snap { t: number; p: THREE.Vector3; y: number; pi: number }

const INTERP_DELAY = 100; // ms: si mostra il passato recente per avere movimenti fluidi

/** Targhetta sopra la testa: nome + barra della vita, ridisegnata solo quando cambia. */
class NameTag {
  sprite: THREE.Sprite;
  private canvas = document.createElement('canvas');
  private tex: THREE.CanvasTexture;
  private key = '';
  /** compagno di squadra: barra verde invece che rossa */
  ally = false;

  constructor(private color: number) {
    this.canvas.width = 256; this.canvas.height = 80;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, depthTest: false }));
    this.sprite.scale.set(2, 0.625, 1);
    this.sprite.renderOrder = 20;
  }

  draw(name: string, hpFrac: number) {
    const key = `${name}|${Math.round(hpFrac * 50)}|${this.ally}`;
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
    g.fillStyle = this.ally ? '#6ad06a' : '#ff6a4a';
    g.fillRect(51, 53, 154 * hpFrac, 10);
    this.tex.needsUpdate = true;
  }
}

/** Un altro giocatore visto da noi. */
export class RemotePlayer {
  model: HeroAvatar;
  hitbox: THREE.Mesh;
  state: PlayerState | null = null;
  private snaps: Snap[] = [];
  private tag: NameTag;
  hero: HeroDef;
  private heroIndex: number;

  constructor(public id: string, private scene: THREE.Scene, heroIndex: number) {
    this.heroIndex = heroIndex;
    this.hero = HEROES[heroIndex] ?? HEROES[0];
    this.model = createHero(this.hero.look);
    this.hitbox = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1.9, 8), new THREE.MeshBasicMaterial({ visible: false }));
    this.hitbox.position.y = 0.95;
    this.hitbox.userData.remoteId = id;
    this.hitbox.userData.head = (out: THREE.Vector3) => this.model.headPos(out);
    this.model.root.add(this.hitbox);
    this.tag = new NameTag(this.hero.look.glow);
    this.tag.sprite.position.y = 2.6;
    this.model.root.add(this.tag.sprite);
    this.model.root.visible = false;
    scene.add(this.model.root);
  }

  /** false = non partecipa al round in corso (spettatore o in attesa): non si vede */
  active = true;
  private ally = false;
  setAlly(on: boolean) {
    if (on === this.ally) return;
    this.ally = on;
    this.tag.ally = on;
    if (this.state) this.tag.draw(this.state.n, Math.max(0, this.state.hp) / this.hero.hp);
  }

  get name() { return this.state?.n ?? '...'; }
  get alive() { return !!this.state && !this.state.dead; }
  /** si può colpire: vivo e non sotto terra */
  get targetable() { return this.alive && !/d/.test(this.state!.fl ?? ''); }

  receive(s: PlayerState) {
    if (s.c !== this.heroIndex && HEROES[s.c]) this.setHero(s.c);
    if (this.state && s.hp < this.state.hp && !s.dead) this.model.flash(Math.min(1.5, 0.6 + (this.state.hp - s.hp) / 80));
    this.state = s;
    this.snaps.push({ t: performance.now(), p: new THREE.Vector3(...s.p), y: s.y, pi: s.pi });
    if (this.snaps.length > 20) this.snaps.shift();
    this.tag.draw(s.n, Math.max(0, s.hp) / this.hero.hp);
  }

  update(dt: number) {
    const s = this.state;
    if (!s || this.snaps.length === 0) return;
    this.model.root.visible = this.active;
    if (!this.active) return;
    this.model.setStatus(s.dead ? '' : s.fl ?? '');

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
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    this.model.animate(dt, Math.hypot(s.v[0], s.v[2]), !!s.g, s.a, pitch, s.v[0] * fx + s.v[2] * fz, s.v[0] * -fz + s.v[2] * fx, !!s.dead);
  }

  /** l'altro giocatore ha cambiato eroe: ricostruisci il modello */
  private setHero(i: number) {
    this.heroIndex = i;
    this.hero = HEROES[i];
    const old = this.model.root;
    this.model = createHero(this.hero.look);
    this.model.root.add(this.hitbox);
    this.scene.remove(old);
    this.scene.add(this.model.root);
    this.tag = new NameTag(this.hero.look.glow);
    this.tag.ally = this.ally;
    this.tag.sprite.position.y = 2.6;
    this.model.root.add(this.tag.sprite);
  }

  dispose() {
    this.scene.remove(this.model.root);
  }
}
