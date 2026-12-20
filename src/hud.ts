import * as THREE from 'three';

const $ = (id: string) => document.getElementById(id)!;

export class Hud {
  private hitmarker = $('hitmarker');
  private hpFill = $('hp-fill');
  private hpText = $('hp-text');
  private dodgeCd = $('slot-dodge').querySelector('.cd') as HTMLElement;
  private layer = $('damage-layer');
  private hitTimer = 0;
  private vignette = $('vignette');
  private vigTimer = 0;
  private feed = $('killfeed');
  private death = $('death');
  private board = $('scoreboard');
  private badge = $('room-badge');

  hurt() {
    this.vignette.classList.add('on');
    this.vigTimer = 0.12;
  }

  killFeed(killer: string, victim: string, involvesMe: boolean) {
    const el = document.createElement('div');
    if (involvesMe) el.className = 'me';
    const esc = (t: string) => t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
    el.innerHTML = `<b>${esc(killer)}</b> ⚔ ${esc(victim)}`;
    this.feed.appendChild(el);
    setTimeout(() => el.remove(), 5000);
  }

  setDeath(text: string | null, sub = '') {
    this.death.innerHTML = '';
    if (!text) return;
    this.death.textContent = text;
    const s = document.createElement('small');
    s.textContent = sub;
    this.death.appendChild(s);
  }

  setRoom(text: string) { this.badge.innerHTML = text; }

  showScoreboard(show: boolean, rows: { name: string; k: number; d: number; me: boolean }[] = []) {
    this.board.classList.toggle('show', show);
    if (!show) return;
    const tbody = this.board.querySelector('tbody')!;
    tbody.innerHTML = '';
    for (const r of [...rows].sort((a, b) => b.k - a.k || a.d - b.d)) {
      const tr = document.createElement('tr');
      if (r.me) tr.className = 'me';
      for (const v of [r.name, r.k, r.d]) {
        const td = document.createElement('td');
        td.textContent = String(v);
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
  }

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
    if (this.vigTimer > 0) {
      this.vigTimer -= dt;
      if (this.vigTimer <= 0) this.vignette.classList.remove('on');
    }
    if (this.hitTimer > 0) {
      this.hitTimer -= dt;
      if (this.hitTimer <= 0) this.hitmarker.classList.remove('show');
    }
  }
}
