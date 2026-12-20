import * as THREE from 'three';

const $ = (id: string) => document.getElementById(id)!;

export class Hud {
  private hitmarker = $('hitmarker');
  private crosshair = $('crosshair');
  private hpFill = $('hp-fill');
  private hpText = $('hp-text');
  private slots: { cd: HTMLElement; el: HTMLElement }[] = [];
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

  /** crea le caselle delle abilità: [tasto, nome, icona, è l'ultimate] */
  buildSlots(heroName: string, slots: [string, string, string, boolean][]) {
    $('hero-label').textContent = heroName.toUpperCase();
    const box = $('bottom-right');
    box.innerHTML = '';
    this.slots = slots.map(([key, name, icon, ult]) => {
      const el = document.createElement('div');
      el.className = 'slot' + (ult ? ' ult' : '') + (key === 'SHIFT' ? ' dodge' : '');
      const cd = document.createElement('div');
      cd.className = 'cd';
      const ic = document.createElement('div');
      ic.className = 'icon';
      ic.textContent = icon;
      const b = document.createElement('b');
      b.textContent = key;
      const sm = document.createElement('small');
      sm.textContent = name;
      el.title = name;
      el.append(cd, ic, b, sm);
      box.appendChild(el);
      return { cd, el };
    });
  }

  /** frazioni di ricarica (0 = pronta); per l'ultimate la carica (1 = pronta) */
  setSlots(values: number[]) {
    values.forEach((v, i) => {
      const s = this.slots[i];
      if (!s) return;
      if (s.el.classList.contains('ult')) {
        s.cd.style.height = `${(1 - v) * 100}%`;
        s.el.classList.toggle('ready', v >= 1);
        s.el.classList.toggle('cooling', v < 1);
        (s.el.querySelector('b') as HTMLElement).textContent = v >= 1 ? 'Q' : `${Math.floor(v * 100)}%`;
      } else {
        s.cd.style.height = `${v * 100}%`;
        s.el.classList.toggle('cooling', v > 0.001);
      }
    });
  }

  /** conferma del colpo: segno sul mirino (rosso alla testa, oro per l'eliminazione) che "scatta" */
  hit(kill: boolean, head = false) {
    const m = this.hitmarker;
    m.classList.remove('pop', 'head', 'kill');
    void m.offsetWidth; // riavvia l'animazione
    m.classList.add('show', 'pop');
    if (head) m.classList.add('head');
    if (kill) m.classList.add('kill');
    this.hitTimer = kill ? 0.3 : 0.12;
    this.crosshair.classList.remove('kick');
    void this.crosshair.offsetWidth;
    this.crosshair.classList.add('kick');
  }

  /** head = colpo alla testa (numero più grande e rosso) */
  damageNumber(world: THREE.Vector3, cam: THREE.Camera, n: number, head = false) {
    const p = world.clone().project(cam);
    if (p.z > 1) return;
    const el = document.createElement('div');
    el.className = head ? 'dmg head' : 'dmg';
    el.textContent = head ? `${n}!` : String(n);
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
