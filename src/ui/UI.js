// 界面状态：状态提示、按钮、提示条、力度条、对话框。和业务逻辑解耦，只暴露回调。
const $ = (id) => document.getElementById(id);

export const STATUS = {
  off: '摄像头未开启 · 按住玩具也能捏',
  requesting: '正在请求摄像头权限…',
  loading: '正在加载手势识别模型…',
  searching: '正在寻找你的手… 把手放到镜头前',
  detected: '检测到手 · 拇指和食指捏一下试试',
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
    };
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
    const text = (STATUS[state] || state) + (extra ? ` ${extra}` : '');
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
