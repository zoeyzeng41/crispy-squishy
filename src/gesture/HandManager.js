// 双手管理：把每帧最多两只手的检测结果稳定地分配到“左手 / 右手”两个槽位，
// 每个槽位有独立的 PinchDetector（独立的平滑、迟滞和防抖）。
//
// 左右手判断：
// - 两只手同时在画面里：按镜像画面中的左右位置分配（屏幕左边 = 你的左手），
//   位置很接近时优先保持上一帧的分配，避免来回跳；
//   同时用这些帧“校准”MediaPipe 的 handedness 标签是否需要反转（不同设备/镜像设置可能相反）。
// - 只有一只手：优先保持连续性（离哪个槽位上一帧的位置近就是哪只），否则用校准后的标签。
// - 新出现的手需连续 3 帧才算“识别到”，短暂丢失有宽限时间，避免误触发和闪烁。
import { PinchDetector } from './PinchDetector.js';

const APPEAR_FRAMES = 3;
const NEAR = 0.2;

class HandSlot {
  constructor(name) {
    this.name = name;
    this.detector = new PinchDetector();
    this.seen = 0;
    this.last = null; // 上一帧手腕位置（镜像坐标）
  }
  get state() { return this.detector.state; }
  get present() { return this.detector.state.handPresent && this.seen >= APPEAR_FRAMES; }
  update(det, t) {
    if (det) {
      this.seen++;
      this.detector.update(det.landmarks, t);
      this.last = { x: 1 - det.landmarks[0].x, y: det.landmarks[0].y };
    } else {
      this.detector.update(null, t);
      if (!this.detector.state.handPresent) { this.seen = 0; this.last = null; }
    }
  }
  reset() { this.detector.reset(); this.seen = 0; this.last = null; }
}

const wrist = (d) => ({ x: 1 - (d.landmarks[0].x + d.landmarks[9].x) / 2, y: (d.landmarks[0].y + d.landmarks[9].y) / 2 });
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export class HandManager {
  constructor() {
    this.slots = { left: new HandSlot('left'), right: new HandSlot('right') };
    this.labelVote = 0; // >0：标签与本人左右一致；<0：需要反转
    this.flip = 0;
    this.rawCount = 0;
  }

  set sensitivity(v) {
    this.slots.left.detector.sensitivity = v;
    this.slots.right.detector.sensitivity = v;
  }

  reset() {
    this.slots.left.reset();
    this.slots.right.reset();
    this.flip = 0;
  }

  _mapLabel(label) {
    if (label !== 'Left' && label !== 'Right') return null;
    const direct = label === 'Left' ? 'left' : 'right';
    if (this.labelVote >= 0) return direct;
    return direct === 'left' ? 'right' : 'left';
  }

  /** dets: [{landmarks, label, score}] */
  update(dets, t) {
    const { left: L, right: R } = this.slots;
    this.rawCount = dets.length;
    const items = dets.slice(0, 2).map((d) => ({ ...d, w: wrist(d) }));
    let aL = null, aR = null;

    if (items.length === 2) {
      let [p, q] = items[0].w.x <= items[1].w.x ? [items[0], items[1]] : [items[1], items[0]];
      // 两只手很靠近（甚至交叉）时，按与上一帧的距离保持分配
      if (Math.abs(p.w.x - q.w.x) < 0.1 && L.last && R.last) {
        const keep = dist(p.w, L.last) + dist(q.w, R.last);
        const swap = dist(q.w, L.last) + dist(p.w, R.last);
        if (swap < keep) [p, q] = [q, p];
      }
      aL = p; aR = q;
      // 校准标签方向
      for (const [it, slot] of [[p, 'left'], [q, 'right']]) {
        if (!it.label) continue;
        const direct = it.label === 'Left' ? 'left' : 'right';
        this.labelVote = Math.max(-40, Math.min(40, this.labelVote + (direct === slot ? 1 : -1)));
      }
    } else if (items.length === 1) {
      const it = items[0];
      const byLabel = this._mapLabel(it.label);
      const dl = L.last ? dist(it.w, L.last) : Infinity;
      const dr = R.last ? dist(it.w, R.last) : Infinity;
      let slot;
      if (Math.min(dl, dr) < NEAR) {
        slot = dl <= dr ? 'left' : 'right';
        // 连续性优先，但标签持续不一致超过 ~0.4 秒时以标签为准
        if (byLabel && byLabel !== slot) {
          this.flip++;
          if (this.flip > 12) { slot = byLabel; this.flip = 0; this.slots[slot === 'left' ? 'right' : 'left'].reset(); }
        } else this.flip = 0;
      } else {
        slot = byLabel || (it.w.x < 0.5 ? 'left' : 'right');
        this.flip = 0;
      }
      if (slot === 'left') aL = it; else aR = it;
    }
    L.update(aL, t);
    R.update(aR, t);
  }

  get count() {
    return (this.slots.left.present ? 1 : 0) + (this.slots.right.present ? 1 : 0);
  }
}
