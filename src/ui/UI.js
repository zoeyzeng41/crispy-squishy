// 界面状态：状态提示、按钮、提示条、力度条、对话框、玩具选择、左右手状态、预览叠加。
// 和业务逻辑解耦，只暴露回调。
import { TOY_ICONS } from './icons.js';

const $ = (id) => document.getElementById(id);
export const HAND_COLORS = { left: '#3d8ff0', right: '#ff5c8f' };

export const STATUS = {
  off: '摄像头未开启 · 按住玩具也能捏',
  requesting: '正在请求摄像头权限…',
  loading: '正在加载手势识别模型…',
  searching: '正在寻找你的手… 把一只或两只手放到镜头前',
  pinching: '正在捏',
  pointer: '正在捏',
  error: '手势识别不可用 · 请用鼠标/触屏',
};

export class UI {
  constructor() {
    this.el = {
      status: $('status'),
      statusText: $('status').querySelector('.text'),
      camBtn: $('camBtn'),
      previewBtn: $('previewBtn'),
      soundBtn: $('soundBtn'),
      volume: $('volume'),
      resetBtn: $('resetBtn'),
      sens: $('sens'),
      meter: $('meterFill'),
      soundHint: $('soundHint'),
      toasts: $('toasts'),
      dialog: $('camDialog'),
      camOk: $('camOk'),
      camCancel: $('camCancel'),
      preview: $('preview'),
      video: $('video'),
      toyBar: $('toyBar'),
      toyTip: $('toyTip'),
      toyState: $('toyState'),
      hands: $('hands'),
      handsCount: $('handsCount'),
      previewOverlay: $('previewOverlay'),
    };
    this.handEls = {};
    for (const el of this.el.hands.querySelectorAll('.hand')) {
      this.handEls[el.dataset.side] = { el, state: el.querySelector('.hand-state'), bar: el.querySelector('.hand-bar b') };
    }
    this.handlers = {};
    this._state = null;
    const e = this.el;
    e.camBtn.addEventListener('click', () => this.handlers.camera?.());
    e.previewBtn.addEventListener('click', () => this.handlers.preview?.());
    e.soundBtn.addEventListener('click', () => this.handlers.sound?.());
    e.volume.addEventListener('input', () => this.handlers.volume?.(+e.volume.value));
    e.resetBtn.addEventListener('click', () => this.handlers.reset?.());
    e.sens.addEventListener('input', () => this.handlers.sensitivity?.(+e.sens.value));
    e.soundHint.addEventListener('click', () => this.handlers.unlockAudio?.());
  }

  on(name, fn) { this.handlers[name] = fn; return this; }

  setStatus(state, extra = '') {
    const base = STATUS[state];
    const text = base ? base + (extra ? ` ${extra}` : '') : extra;
    if (this._state === state && this._text === text) return;
    this._state = state;
    this._text = text;
    this.el.status.dataset.state = state;
    this.el.statusText.textContent = text;
  }

  setCamera(on, busy = false) {
    const b = this.el.camBtn;
    b.disabled = busy;
    b.classList.toggle('on', on);
    b.textContent = busy ? '⏳ 正在开启…' : on ? '⏹ 关闭摄像头' : '📷 开启摄像头';
    this.el.previewBtn.disabled = !on;
    if (!on) this.showPreview(false);
  }

  setCameraRetry() {
    this.el.camBtn.textContent = '🔁 重新开启摄像头';
  }

  showPreview(show) {
    const { preview, video, previewBtn } = this.el;
    if (show) {
      preview.prepend(video);
      preview.hidden = false;
      video.play().catch(() => {}); // 移动 DOM 后部分浏览器会暂停
    } else {
      document.body.appendChild(video);
      preview.hidden = true;
      if (video.srcObject) video.play().catch(() => {});
    }
    previewBtn.textContent = show ? '隐藏画面' : '显示画面';
    this.previewShown = show;
  }

  setSound({ muted, unlocked }) {
    const b = this.el.soundBtn;
    b.textContent = muted ? '🔇 声音关' : '🔊 声音开';
    b.setAttribute('aria-pressed', String(!muted));
    this.el.soundHint.hidden = unlocked || muted;
  }

  setMeter(v) {
    this.el.meter.style.width = `${Math.round(v * 100)}%`;
  }

  askCameraPermission() {
    const d = this.el.dialog;
    if (typeof d.showModal !== 'function') return Promise.resolve(true);
    return new Promise((resolve) => {
      const done = (ok) => {
        d.close();
        this.el.camOk.removeEventListener('click', okH);
        this.el.camCancel.removeEventListener('click', noH);
        d.removeEventListener('cancel', noH);
        resolve(ok);
      };
      const okH = () => done(true);
      const noH = (ev) => { ev?.preventDefault?.(); done(false); };
      this.el.camOk.addEventListener('click', okH);
      this.el.camCancel.addEventListener('click', noH);
      d.addEventListener('cancel', noH);
      d.showModal();
    });
  }

  /** 玩具选择卡片 */
  buildToyBar(toys, onSelect) {
    const bar = this.el.toyBar;
    bar.innerHTML = '';
    this.toyCards = {};
    for (const T of toys) {
      const m = T.meta;
      const b = document.createElement('button');
      b.className = 'toy-card';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', 'false');
      b.dataset.id = m.id;
      b.title = m.tip;
      b.innerHTML = `${TOY_ICONS[m.id] || ''}<span class="name">${m.name}</span><span class="tag">${m.tag}</span>`;
      b.addEventListener('click', () => onSelect(m.id));
      bar.appendChild(b);
      this.toyCards[m.id] = b;
    }
    // 方向键切换
    bar.addEventListener('keydown', (e) => {
      if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      const ids = toys.map((T) => T.meta.id);
      const cur = ids.indexOf(this.activeToy);
      const next = ids[(cur + (e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : ids.length - 1)) % ids.length];
      onSelect(next);
      this.toyCards[next].focus();
      e.preventDefault();
    });
  }

  setActiveToy(meta) {
    this.activeToy = meta.id;
    for (const [id, b] of Object.entries(this.toyCards || {})) {
      b.setAttribute('aria-checked', String(id === meta.id));
      b.tabIndex = id === meta.id ? 0 : -1;
    }
    this.el.toyTip.innerHTML = `<b>${meta.name}</b>：${meta.tip}`;
    this.toyCards?.[meta.id]?.scrollIntoView?.({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }

  setToyState(text) {
    const e = this.el.toyState;
    if (this._toyState === text) return;
    this._toyState = text;
    e.hidden = !text;
    e.textContent = text;
  }

  /** 左右手状态 */
  setHands(visible, info) {
    this.el.hands.hidden = !visible;
    if (!visible) return;
    this.el.handsCount.textContent = `识别到 ${info.count}/2 只手`;
    for (const side of ['left', 'right']) {
      const h = info[side];
      const ui = this.handEls[side];
      const st = !h.present ? 'none' : h.pinching ? 'pinch' : 'seen';
      if (ui.el.dataset.state !== st) ui.el.dataset.state = st;
      const text = st === 'none' ? '未识别' : st === 'pinch' ? '捏压中' : '已识别';
      if (ui.state.textContent !== text) ui.state.textContent = text;
      ui.bar.style.width = `${Math.round(h.strength * 100)}%`;
    }
  }

  /** 在本地预览画面上画出手部关键点（与镜像后的画面一致） */
  drawPreviewHands(hands) {
    const cv = this.el.previewOverlay;
    if (!this.previewShown || !cv) return;
    const w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== w * 2) { cv.width = w * 2; cv.height = h * 2; }
    const g = cv.getContext('2d');
    g.setTransform(2, 0, 0, 2, 0, 0);
    g.clearRect(0, 0, w, h);
    // 视频是 object-fit: cover，这里按 4:3 近似
    for (const side of ['left', 'right']) {
      const s = hands?.slots[side];
      if (!s?.present || !s.state.landmarks) continue;
      const lm = s.state.landmarks;
      g.fillStyle = HAND_COLORS[side];
      for (const p of lm) {
        g.beginPath();
        g.arc((1 - p.x) * w, p.y * h, 2, 0, Math.PI * 2);
        g.fill();
      }
      const t = lm[4], i = lm[8];
      g.strokeStyle = HAND_COLORS[side];
      g.lineWidth = 2;
      g.beginPath(); g.moveTo((1 - t.x) * w, t.y * h); g.lineTo((1 - i.x) * w, i.y * h); g.stroke();
      const wr = lm[0];
      g.font = 'bold 12px sans-serif';
      g.fillStyle = '#fff';
      g.strokeStyle = HAND_COLORS[side];
      g.lineWidth = 3;
      const label = side === 'left' ? '左手' : '右手';
      g.strokeText(label, (1 - wr.x) * w - 12, Math.min(h - 4, wr.y * h + 14));
      g.fillText(label, (1 - wr.x) * w - 12, Math.min(h - 4, wr.y * h + 14));
    }
  }

  /** 弹出提示；actions: [{label, onClick}] */
  toast(message, { type = 'warn', timeout = 6000, actions = [] } = {}) {
    const t = document.createElement('div');
    t.className = `toast ${type}`;
    const body = document.createElement('div');
    body.className = 'msg';
    body.textContent = message;
    if (actions.length) {
      const row = document.createElement('div');
      row.className = 'act';
      for (const a of actions) {
        const b = document.createElement('button');
        b.className = 'btn';
        b.textContent = a.label;
        b.addEventListener('click', () => { a.onClick(); t.remove(); });
        row.appendChild(b);
      }
      body.appendChild(row);
    }
    const x = document.createElement('button');
    x.className = 'close';
    x.setAttribute('aria-label', '关闭');
    x.textContent = '×';
    x.addEventListener('click', () => t.remove());
    t.append(body, x);
    this.el.toasts.appendChild(t);
    while (this.el.toasts.children.length > 3) this.el.toasts.firstChild.remove();
    if (timeout) setTimeout(() => t.remove(), timeout);
    return t;
  }
}
