// 把“捏合强度随时间的变化”翻译成事件，交给当前玩具决定具体的音效和视觉反馈：
// - 强度每增加一个随机步长 → toy.onStress(力度, 酥脆度, 捏合点)
// - 明显松手 → toy.onRelease(峰值) + 回弹声
// - 每帧更新持续的挤压声（音色由玩具的 squishProfile 决定）
// 强度上升越快、越大 → 事件越密越响；外壳“酥脆度”随碎裂下降、随时间恢复；阈值随机 → 每次都不一样
import { AUDIO } from '../config.js';

const randStep = () => AUDIO.crackStepMin + Math.random() * (AUDIO.crackStepMax - AUDIO.crackStepMin);

export class SoundDirector {
  constructor(sound) {
    this.sound = sound;
    this.toy = null;
    this.reset();
  }

  setToy(toy) {
    this.toy = toy;
    this.reset();
  }

  reset() {
    this.prev = 0;
    this.vel = 0;
    this.accum = 0;
    this.nextStep = randStep();
    this.crisp = 1;
    this.peak = 0;
    this.recentCracks = 0;
  }

  update(dt, strength) {
    if (dt <= 0 || !this.toy) return;
    const d = strength - this.prev;
    this.prev = strength;
    this.vel += (d / dt - this.vel) * Math.min(1, dt * 18);
    this.crisp = Math.min(1, this.crisp + AUDIO.crustRegenPerSecond * dt);
    this.recentCracks = Math.max(0, this.recentCracks - dt * 1.5);

    if (d > 0) {
      this.accum += d;
      const step = this.nextStep * (strength < 0.2 ? 0.6 : 1);
      while (this.accum >= step) {
        this.accum -= step;
        this.nextStep = randStep();
        const speed = Math.min(1, Math.abs(this.vel) / 3);
        const intensity = Math.min(1, 0.25 + speed * 0.55 + strength * 0.3) * (0.85 + Math.random() * 0.3);
        this.toy.onStress(intensity, this.crisp, strength);
        this.crisp = Math.max(0.15, this.crisp - 0.05 - intensity * 0.05);
        this.recentCracks += 1;
        if (this.accum > 0.3) this.accum = 0;
      }
    } else if (d < 0) {
      this.accum = Math.max(0, this.accum + d * 0.5);
    }

    this.peak = Math.max(this.peak, strength);
    if (this.peak > 0.12 && strength < this.peak * 0.35 && this.vel < -0.6) {
      this.toy.onRelease(this.peak, Math.min(1, this.recentCracks / 4));
      this.peak = strength;
    }
    if (strength < 0.02) this.peak = 0;
    this.sound.squishUpdate(strength, this.vel, this.toy.squishProfile);
  }
}
