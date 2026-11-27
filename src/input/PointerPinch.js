// 鼠标 / 触屏 / 键盘的替代捏压操作：
// - 鼠标或单指：按住玩具即可捏，按得越久越用力（支持压感笔/3D Touch 压力）
// - 双指：两指在屏幕上做捏合手势，距离越近越用力，方向决定捏合轴
// - 键盘：按住空格捏玩具中间
export class PointerPinch {
  constructor(el) {
    this.el = el;
    this.pointers = new Map(); // id -> {x, y, pressure}
    this.holdTime = 0;
    this.startDist = 0;
    this.key = false;
    this.state = { active: false, strength: 0, x: 0, y: 0, ax: 1, ay: 0, kind: null };
    this.onFirstInteract = null;

    el.addEventListener('pointerdown', (e) => {
      this.onFirstInteract?.();
      el.setPointerCapture?.(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, pressure: e.pressure });
      if (this.pointers.size === 2) this.startDist = this._dist();
      if (this.pointers.size === 1) this.holdTime = 0;
      e.preventDefault();
    });
    el.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      p.x = e.clientX; p.y = e.clientY; p.pressure = e.pressure;
    });
    const up = (e) => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.startDist = 0;
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && !e.repeat && !(e.target instanceof HTMLButtonElement || e.target instanceof HTMLInputElement)) {
        this.onFirstInteract?.();
        this.key = true;
        this.holdTime = 0;
        e.preventDefault();
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') this.key = false;
    });
    window.addEventListener('blur', () => { this.pointers.clear(); this.key = false; });
  }

  _dist() {
    const [a, b] = [...this.pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  update(dt) {
    const s = this.state;
    const n = this.pointers.size;
    if (n >= 2) {
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (!this.startDist) this.startDist = d;
      s.active = true;
      s.kind = 'touch2';
      s.x = (a.x + b.x) / 2; s.y = (a.y + b.y) / 2;
      if (d > 4) { s.ax = (b.x - a.x) / d; s.ay = (b.y - a.y) / d; }
      const target = Math.min(1, Math.max(0, (this.startDist - d) / (this.startDist * 0.65)));
      s.strength += (target - s.strength) * Math.min(1, dt * 20);
    } else if (n === 1 || this.key) {
      this.holdTime += dt;
      const p = n === 1 ? [...this.pointers.values()][0] : null;
      s.active = true;
      s.kind = p ? 'pointer' : 'key';
      if (p) { s.x = p.x; s.y = p.y; } else { s.x = innerWidth / 2; s.y = innerHeight * 0.48; }
      s.ax = 1; s.ay = 0;
      // 有真实压力（压感笔、部分触屏）就用压力，否则按住时长逐渐加力
      const hasPressure = p && p.pressure > 0 && p.pressure !== 0.5 && p.pressure !== 1;
      const target = hasPressure
        ? Math.min(1, p.pressure * 1.3)
        : 0.25 + 0.7 * (1 - Math.exp(-this.holdTime / 0.45));
      s.strength += (target - s.strength) * Math.min(1, dt * 14);
    } else {
      s.active = false;
      s.kind = null;
      s.strength = 0;
    }
    return s;
  }
}
