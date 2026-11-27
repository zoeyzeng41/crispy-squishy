// 把“捏合强度随时间的变化”翻译成音效事件，并同步触发玩具上的裂纹。
// 让声音随力度和节奏变化：
// - 强度上升越快、越大 → 碎裂越响越密
// - 外壳酥脆度会随碎裂减少、随时间恢复 → 连续猛捏时声音变得细碎
// - 每次触发阈值随机 → 不会每次都一样
import { AUDIO } from '../config.js';

const randStep = () => AUDIO.crackStepMin + Math.random() * (AUDIO.crackStepMax - AUDIO.crackStepMin);

export class SoundDirector {
  constructor(sound, toy) {
    this.sound = sound;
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
    if (dt <= 0) return;
    const d = strength - this.prev;
    this.prev = strength;
    const instVel = d / dt;
    this.vel += (instVel - this.vel) * Math.min(1, dt * 18);

    this.crisp = Math.min(1, this.crisp + AUDIO.crustRegenPerSecond * dt);
    this.recentCracks = Math.max(0, this.recentCracks - dt * 1.5);

    if (d > 0) {
      this.accum += d;
      // 刚开始捏（强度很小）时阈值更低，第一下“咔”更明显
      const step = this.nextStep * (strength < 0.2 ? 0.6 : 1);
      while (this.accum >= step) {
        this.accum -= step;
        this.nextStep = randStep();
        const speed = Math.min(1, Math.abs(this.vel) / 3);
        const intensity = Math.min(1, 0.25 + speed * 0.55 + strength * 0.3) * (0.85 + Math.random() * 0.3);
        this.sound.crunch(intensity, this.crisp);
        this.toy.addCrack(intensity * (0.4 + this.crisp * 0.6));
        this.crisp = Math.max(0.15, this.crisp - 0.05 - intensity * 0.05);
        this.recentCracks += 1;
        if (this.accum > 0.3) this.accum = 0; // 防止一帧里爆发太多
      }
    } else if (d < 0) {
      this.accum = Math.max(0, this.accum + d * 0.5);
    }

    this.peak = Math.max(this.peak, strength);
    // 松手：强度明显回落
    if (this.peak > 0.12 && strength < this.peak * 0.35 && this.vel < -0.6) {
      this.sound.rebound(Math.min(1, this.peak * 1.1), Math.min(1, this.recentCracks / 4));
      this.toy.kick(this.peak);
      this.peak = strength;
    }
    if (strength < 0.02) this.peak = 0;

    this.sound.squishUpdate(strength, this.vel);
  }
}
