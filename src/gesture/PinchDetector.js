// 把原始手部关键点转成稳定的捏合状态：
// - 用手掌尺寸归一化拇指-食指距离（与手离镜头远近无关）
// - One Euro 滤波平滑位置和比值
// - 迟滞 + 连续帧计数防抖，避免轻微移动误触发
import { OneEuroFilter } from './OneEuroFilter.js';
import { GESTURE } from '../config.js';

const THUMB_TIP = 4, INDEX_TIP = 8, WRIST = 0, INDEX_MCP = 5, MIDDLE_MCP = 9, PINKY_MCP = 17;

const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z - b.z) * 0.6);

export class PinchDetector {
  constructor() {
    const mk = () => new OneEuroFilter(GESTURE.filterMinCutoff, GESTURE.filterBeta);
    this.f = { tx: mk(), ty: mk(), ix: mk(), iy: mk(), ratio: new OneEuroFilter(3.0, 0.4) };
    this.sensitivity = 1; // 0.5 ~ 1.6，越大越容易捏到底
    this.reset();
  }

  reset() {
    Object.values(this.f).forEach((f) => f.reset());
    this.engaged = false;
    this.engageCount = 0;
    this.releaseCount = 0;
    this.lastSeen = -Infinity;
    this.state = { handPresent: false, pinching: false, strength: 0, ratio: 1, thumb: null, index: null, wrist: null, landmarks: null };
  }

  /** landmarks: 21 个归一化关键点（或 null）；返回当前状态 */
  update(landmarks, tMs) {
    const s = this.state;
    if (!landmarks) {
      if (tMs - this.lastSeen > GESTURE.lostGraceMs) {
        if (s.handPresent) this.reset();
      }
      return this.state;
    }
    this.lastSeen = tMs;
    const t = landmarks[THUMB_TIP], i = landmarks[INDEX_TIP];
    // 手掌尺寸：取两种度量的较大者，对手掌旋转更鲁棒
    const palm = Math.max(
      dist3(landmarks[WRIST], landmarks[MIDDLE_MCP]),
      dist3(landmarks[INDEX_MCP], landmarks[PINKY_MCP]) * 1.25,
      1e-4,
    );
    const rawRatio = dist3(t, i) / palm;
    const ratio = this.f.ratio.filter(rawRatio, tMs);

    // 画面镜像：x 取 1 - x，让屏幕上的方向和你的手一致
    s.thumb = { x: this.f.tx.filter(1 - t.x, tMs), y: this.f.ty.filter(t.y, tMs) };
    s.index = { x: this.f.ix.filter(1 - i.x, tMs), y: this.f.iy.filter(i.y, tMs) };
    s.wrist = { x: 1 - landmarks[WRIST].x, y: landmarks[WRIST].y };
    s.landmarks = landmarks; // 原始关键点，仅用于本地预览叠加显示
    s.handPresent = true;
    s.ratio = ratio;

    // 灵敏度：放大阈值区间
    const sens = this.sensitivity;
    const open = GESTURE.ratioOpen * (0.75 + 0.25 * sens);
    const engageAt = GESTURE.engageRatio * (0.75 + 0.25 * sens);
    const releaseAt = GESTURE.releaseRatio * (0.75 + 0.25 * sens);

    if (!this.engaged) {
      this.engageCount = ratio < engageAt ? this.engageCount + 1 : 0;
      if (this.engageCount >= GESTURE.engageFrames) { this.engaged = true; this.releaseCount = 0; }
    } else {
      this.releaseCount = ratio > releaseAt ? this.releaseCount + 1 : 0;
      if (this.releaseCount >= GESTURE.releaseFrames) { this.engaged = false; this.engageCount = 0; }
    }

    let strength = 0;
    if (this.engaged) {
      const k = (open - ratio) / (open - GESTURE.ratioClosed);
      strength = Math.min(1, Math.max(0, k));
      strength = Math.pow(strength, 0.85); // 稍微提前响应
    }
    s.pinching = this.engaged;
    s.strength = strength;
    return s;
  }
}
