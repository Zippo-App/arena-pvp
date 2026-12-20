import * as THREE from 'three';

const $ = (id: string) => document.getElementById(id)!;

export class Hud {
  private hitmarker = $('hitmarker');
  private hpFill = $('hp-fill');
  private hpText = $('hp-text');
  private dodgeCd = $('slot-dodge').querySelector('.cd') as HTMLElement;
  private layer = $('damage-layer');
  private hitTimer = 0;

  setHp(hp: number, max: number) {
    this.hpFill.style.width = `${(hp / max) * 100}%`;
    this.hpText.textContent = `${Math.ceil(hp)} / ${max}`;
  }

  setCooldown(frac: number) {
    this.dodgeCd.style.height = `${frac * 100}%`;
  }

  hit(kill: boolean) {
    this.hitmarker.classList.add('show');
    this.hitmarker.style.filter = kill ? 'hue-rotate(-20deg) brightness(1.4)' : '';
    this.hitTimer = 0.08;
  }

  damageNumber(world: THREE.Vector3, cam: THREE.Camera, n: number) {
    const p = world.clone().project(cam);
    if (p.z > 1) return;
    const el = document.createElement('div');
    el.className = 'dmg';
    el.textContent = String(n);
    el.style.left = `${(p.x * 0.5 + 0.5) * innerWidth + (Math.random() - 0.5) * 20}px`;
    el.style.top = `${(-p.y * 0.5 + 0.5) * innerHeight}px`;
    this.layer.appendChild(el);
    setTimeout(() => el.remove(), 800);
  }

  update(dt: number) {
    if (this.hitTimer > 0) {
      this.hitTimer -= dt;
      if (this.hitTimer <= 0) this.hitmarker.classList.remove('show');
    }
  }
}
