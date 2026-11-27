// 把各种输入（左手、右手、鼠标/触屏）合成为玩具能理解的“捏合点”列表：
//   每只手 → 一个独立的捏合（自己的位置、方向、强度，分别平滑）
//   两只手同时捏 → 额外加一个“双手合力挤压”，沿两手连线向中间挤，两手靠近时更用力
// 输出的坐标都在玩具物体空间里（屏幕平面 z = 0）。
import * as THREE from 'three';
import { GESTURE } from '../config.js';

const CENTER_Y = -0.05;
const tmp = new THREE.Vector3();

class Track {
  constructor(id) {
    this.id = id;
    this.center = new THREE.Vector3(0, CENTER_Y, 0);
    this.axis = new THREE.Vector3(1, 0, 0);
    this.pinchCenter = new THREE.Vector3(0, CENTER_Y, 0);
    this.strength = 0;
    this.half = 0.5;
    this.width = 1;
    this.fresh = true;
  }
  approach(target, dt) {
    const rate = target > this.strength ? 16 : 22;
    this.strength += (target - this.strength) * Math.min(1, dt * rate);
    if (this.strength < 0.002 && target === 0) this.strength = 0;
  }
  setTarget(center, axis, dt, snap = false) {
    if (snap || this.fresh) { this.center.copy(center); this.axis.copy(axis); this.fresh = false; return; }
    this.center.lerp(center, Math.min(1, dt * 14));
    if (axis.dot(this.axis) < 0) axis.negate(); // 方向无所谓正反，避免翻转
    this.axis.lerp(axis, Math.min(1, dt * 10)).normalize();
  }
  resolve(toy) {
    const ch = toy.chordAlong(this.center, this.axis);
    if (ch) this.pinchCenter.copy(this.center).addScaledVector(this.axis, (ch.t1 + ch.t2) / 2);
    else this.pinchCenter.copy(this.center);
    this.half = ch ? (ch.t2 - ch.t1) / 2 : 0.4;
  }
  toPinch() {
    return { id: this.id, strength: this.strength, center: this.pinchCenter, axis: this.axis, width: this.width };
  }
}

export class PinchComposer {
  constructor() {
    this.tracks = { left: new Track('left'), right: new Track('right'), pointer: new Track('pointer'), combo: new Track('combo') };
    this.tracks.combo.width = 1.7;
    this.comboD0 = 0;
    this.thumb = { left: new THREE.Vector3(), right: new THREE.Vector3() };
    this.index = { left: new THREE.Vector3(), right: new THREE.Vector3() };
  }

  reset() {
    for (const t of Object.values(this.tracks)) { t.strength = 0; t.fresh = true; }
  }

  static handToToy(p, out) {
    return out.set((p.x - 0.5) * GESTURE.mapGainX, -(p.y - 0.5) * GESTURE.mapGainY + CENTER_Y, 0);
  }

  /**
   * @param ctx { toy, pointer (PointerPinch.state), hands (HandManager|null), screenToToy(x,y,out) }
   */
  update(dt, { toy, pointer, hands, screenToToy }) {
    const T = this.tracks;
    const pinches = [];
    const markers = [];

    // ---- 鼠标 / 触屏 ----
    if (pointer.active) {
      screenToToy(pointer.x, pointer.y, tmp);
      toy.clampInside(tmp);
      T.pointer.setTarget(tmp, new THREE.Vector3(pointer.ax, -pointer.ay, 0).normalize(), dt, true);
      T.pointer.approach(pointer.strength, dt);
    } else T.pointer.approach(0, dt);

    // ---- 双手 ----
    for (const side of ['left', 'right']) {
      const tr = T[side];
      const slot = hands?.slots[side];
      if (slot?.present && slot.state.thumb) {
        const s = slot.state;
        PinchComposer.handToToy(s.thumb, this.thumb[side]);
        PinchComposer.handToToy(s.index, this.index[side]);
        const mid = tmp.addVectors(this.thumb[side], this.index[side]).multiplyScalar(0.5);
        toy.clampInside(mid);
        const d = this.index[side].clone().sub(this.thumb[side]);
        const axis = d.length() > 0.05 ? d.normalize() : tr.axis.clone();
        tr.setTarget(mid, axis, dt);
        tr.approach(s.pinching ? s.strength : 0, dt);
        markers.push({ kind: 'hand', side, present: true, pinching: s.pinching, track: tr,
          thumb: this.thumb[side], index: this.index[side] });
      } else {
        tr.approach(0, dt);
        if (!slot?.present) tr.fresh = tr.strength === 0;
      }
    }

    // ---- 双手合力挤压 ----
    const L = T.left, R = T.right, C = T.combo;
    const both = L.strength > 0.05 && R.strength > 0.05;
    if (both) {
      const d = L.center.distanceTo(R.center);
      if (C.strength < 0.01) this.comboD0 = d;
      const center = tmp.addVectors(L.center, R.center).multiplyScalar(0.5);
      toy.clampInside(center);
      const axis = d > 0.35 ? R.center.clone().sub(L.center).normalize() : new THREE.Vector3(1, 0, 0);
      C.setTarget(center, axis, dt);
      const closer = Math.min(1.6, Math.max(0.7, 1 + ((this.comboD0 - d) / Math.max(0.3, this.comboD0)) * 1.2));
      C.approach(Math.min(1, Math.sqrt(L.strength * R.strength) * closer), dt);
    } else C.approach(0, dt);

    for (const tr of [T.pointer, L, R, C]) {
      tr.resolve(toy);
      if (tr.strength > 0.003) pinches.push(tr.toPinch());
    }
    if (T.pointer.strength > 0.003 || pointer.active) markers.push({ kind: 'pointer', track: T.pointer, pinching: pointer.active });
    if (C.strength > 0.01) markers.push({ kind: 'combo', track: C });

    // 总强度：最大的那个 + 其余的一部分（双手一起捏时更强烈）
    const ss = pinches.map((p) => p.strength).sort((a, b) => b - a);
    const total = Math.min(1, (ss[0] || 0) + 0.35 * ss.slice(1).reduce((a, b) => a + b, 0));
    return { pinches, markers, total, combo: C.strength };
  }
}
