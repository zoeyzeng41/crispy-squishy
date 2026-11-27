// 全部用 Web Audio API 实时合成，没有使用任何录音素材。
// 三层声音：
//   crunch()  —— 脆皮碎裂：一串随机的高频噪声颗粒 + 偶尔的低频“噗”
//   squish    —— 持续挤压：带通滤波噪声，随挤压速度/强度改变音量和音色
//   rebound() —— 回弹：柔和的滑音“啵”+ 气流声 + 零星碎屑声
export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.muted = false;
    this.volume = 0.8;
    this.error = null;
  }

  get ready() { return !!this.ctx && this.ctx.state === 'running'; }

  /** 必须在用户手势（点击/触摸/按键）里调用 */
  async unlock() {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) throw new Error('当前浏览器不支持 Web Audio');
        this.ctx = new AC({ latencyHint: 'interactive' });
        this._build();
      }
      if (this.ctx.state !== 'running') await this.ctx.resume();
      this.enabled = this.ctx.state === 'running';
      this.error = this.enabled ? null : new Error('音频仍被浏览器暂停');
    } catch (e) {
      this.error = e;
      this.enabled = false;
    }
    return this.enabled;
  }

  _build() {
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 10;
    comp.ratio.value = 4;
    comp.attack.value = 0.002;
    comp.release.value = 0.12;
    this.master.connect(comp).connect(ctx.destination);

    // 噪声缓冲
    const len = ctx.sampleRate * 2;
    this.white = ctx.createBuffer(1, len, ctx.sampleRate);
    const w = this.white.getChannelData(0);
    for (let i = 0; i < len; i++) w[i] = Math.random() * 2 - 1;
    this.brown = ctx.createBuffer(1, len, ctx.sampleRate);
    const b = this.brown.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      b[i] = last * 3.5;
    }

    // 持续挤压层
    const src = ctx.createBufferSource();
    src.buffer = this.brown;
    src.loop = true;
    this.squishBP = ctx.createBiquadFilter();
    this.squishBP.type = 'bandpass';
    this.squishBP.frequency.value = 500;
    this.squishBP.Q.value = 1.4;
    this.squishLP = ctx.createBiquadFilter();
    this.squishLP.type = 'lowpass';
    this.squishLP.frequency.value = 1400;
    this.squishGain = ctx.createGain();
    this.squishGain.gain.value = 0;
    // 用低频振荡调制音量，产生“咕啾咕啾”的湿润感
    this.squishAM = ctx.createGain();
    this.squishAM.gain.value = 0.6;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 22;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 0.4;
    lfo.connect(lfoDepth).connect(this.squishAM.gain);
    this.squishLFO = lfo;
    src.connect(this.squishBP).connect(this.squishLP).connect(this.squishAM).connect(this.squishGain).connect(this.master);
    src.start();
    lfo.start();

    // 黏稠流浆层（蛋黄浆、内馅流动时的“咕噜”声）
    const gsrc = ctx.createBufferSource();
    gsrc.buffer = this.brown;
    gsrc.loop = true;
    this.gooBP = ctx.createBiquadFilter();
    this.gooBP.type = 'bandpass';
    this.gooBP.frequency.value = 320;
    this.gooBP.Q.value = 3;
    this.gooAM = ctx.createGain();
    this.gooAM.gain.value = 0.5;
    const glfo = ctx.createOscillator();
    glfo.frequency.value = 7;
    const gdepth = ctx.createGain();
    gdepth.gain.value = 0.5;
    glfo.connect(gdepth).connect(this.gooAM.gain);
    this.gooLFO = glfo;
    this.gooGain = ctx.createGain();
    this.gooGain.gain.value = 0;
    gsrc.connect(this.gooBP).connect(this.gooAM).connect(this.gooGain).connect(this.master);
    gsrc.start();
    glfo.start();
    this._lastPlop = 0;
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.03);
  }

  setVolume(v) {
    this.volume = v;
    if (this.master && !this.muted) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.03);
  }

  _grain(t, { freq, q, decay, gain, type = 'bandpass', buffer = this.white }) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = 0.8 + Math.random() * 0.5;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.0007);
    g.gain.exponentialRampToValueAtTime(0.0008, t + decay);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 1.5, decay + 0.03);
  }

  /**
   * 脆皮碎裂声
   * @param intensity 0..1 力度（捏得越快越用力越大）
   * @param crisp 0..1 外壳“酥脆度”（反复捏同一处会变低，声音变细碎）
   */
  crunch(intensity = 0.5, crisp = 1) {
    if (!this.ready || this.muted) return;
    const t0 = this.ctx.currentTime + 0.002;
    const n = 2 + Math.round((3 + Math.random() * 6) * intensity * (0.4 + crisp * 0.6));
    const spread = 0.02 + Math.random() * 0.07 * (0.5 + intensity);
    for (let i = 0; i < n; i++) {
      const t = t0 + Math.pow(Math.random(), 1.6) * spread;
      this._grain(t, {
        freq: 1800 + Math.random() * 5200 * (0.6 + crisp * 0.4),
        q: 0.7 + Math.random() * 2.5,
        decay: 0.004 + Math.random() * 0.02,
        gain: (0.25 + Math.random() * 0.75) * (0.35 + intensity * 0.65) * (0.45 + crisp * 0.55),
      });
    }
    // 大的碎裂：加一点中低频的“咔”体感
    if (intensity * crisp > 0.35 || Math.random() < 0.2) {
      this._grain(t0, {
        freq: 500 + Math.random() * 700,
        q: 0.9,
        decay: 0.03 + Math.random() * 0.03,
        gain: 0.5 * intensity * crisp,
        type: 'lowpass',
      });
    }
    // 偶尔一个尖锐的“啪”
    if (Math.random() < 0.35 * crisp) {
      const ctx = this.ctx;
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = 2400 + Math.random() * 2600;
      const g = ctx.createGain();
      const t = t0 + Math.random() * spread;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.12 * intensity, t + 0.0005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.006);
      o.connect(g).connect(this.master);
      o.start(t);
      o.stop(t + 0.02);
    }
  }

  /** 每帧调用：根据挤压速度/强度更新持续的挤压声；profile 由玩具决定音色 */
  squishUpdate(strength, velocity, profile = {}) {
    if (!this.ready) return;
    const P = { base: 280, range: 650, q: 1.2, lfo: 14, gain: 0.55, ...profile };
    const t = this.ctx.currentTime;
    const v = Math.max(0, velocity);
    const back = Math.max(0, -velocity) * 0.35; // 松开时也有轻微的“吸气”声
    const amt = Math.min(1, (v + back) * 1.8) * (0.25 + 0.75 * Math.min(1, strength + 0.2));
    this.squishGain.gain.setTargetAtTime(amt * P.gain, t, 0.04);
    const f = P.base + strength * P.range + Math.random() * 120 + v * 300;
    this.squishBP.frequency.setTargetAtTime(f, t, 0.05);
    this.squishBP.Q.setTargetAtTime(P.q + strength * 2.5, t, 0.08);
    this.squishLFO.frequency.setTargetAtTime(P.lfo + Math.random() * 20 + strength * 10, t, 0.1);
  }

  /** 流浆声：level 0..1 */
  gooUpdate(level) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.gooGain.gain.setTargetAtTime(Math.min(1, level) * 0.7, t, 0.08);
    this.gooBP.frequency.setTargetAtTime(220 + Math.random() * 180 + level * 120, t, 0.12);
    this.gooLFO.frequency.setTargetAtTime(5 + Math.random() * 6, t, 0.2);
  }

  /** 回弹声，amount = 松手前的最大强度 */
  rebound(amount = 0.5, crumbs = 0) {
    if (!this.ready || this.muted) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + 0.01;
    // 柔和的“啵~”
    const o = ctx.createOscillator();
    o.type = 'sine';
    const f0 = 95 + Math.random() * 40;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f0 * (1.7 + amount * 0.8), t + 0.09);
    o.frequency.exponentialRampToValueAtTime(f0 * 1.15, t + 0.35);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 600;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.32 * amount, t + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    o.connect(lp).connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.5);
    // 气流 / 软芯复原
    const n = ctx.createBufferSource();
    n.buffer = this.brown;
    const nf = ctx.createBiquadFilter();
    nf.type = 'bandpass';
    nf.frequency.setValueAtTime(300, t);
    nf.frequency.exponentialRampToValueAtTime(900 + amount * 600, t + 0.25);
    nf.Q.value = 0.8;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.linearRampToValueAtTime(0.25 * amount, t + 0.06);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    n.connect(nf).connect(ng).connect(this.master);
    n.start(t, Math.random(), 0.45);
    // 零星碎屑“簌簌”
    const cn = Math.round(crumbs * (2 + Math.random() * 5));
    for (let i = 0; i < cn; i++) {
      this._grain(t + 0.08 + Math.random() * 0.45, {
        freq: 3000 + Math.random() * 5000,
        q: 1.5,
        decay: 0.004 + Math.random() * 0.008,
        gain: 0.05 + Math.random() * 0.12,
      });
    }
  }

  _tone(t, { type = 'sine', f0, f1, dur, gain, lp = 0, curve = 'exp' }) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (curve === 'exp') o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur * 0.8);
    else o.frequency.linearRampToValueAtTime(f1, t + dur * 0.8);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + Math.min(0.01, dur * 0.1));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = o.connect(g);
    if (lp) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = lp;
      node = g.connect(f);
    }
    node.connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  _noiseSweep(t, { f0, f1, q = 1.2, dur, gain, buffer = this.white, type = 'bandpass' }) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + Math.min(0.015, dur * 0.15));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 1.2, dur + 0.05);
  }

  get _ok() { return this.ready && !this.muted; }

  /** 蛋壳裂纹：清脆、短促、偏高频的“咔” */
  shellCrack(intensity = 0.5) {
    if (!this._ok) return;
    const t0 = this.ctx.currentTime + 0.002;
    const n = 2 + Math.round(intensity * (2 + Math.random() * 4));
    for (let i = 0; i < n; i++) {
      this._grain(t0 + Math.random() * 0.025 * (1 + intensity), {
        freq: 3500 + Math.random() * 5000, q: 3 + Math.random() * 5,
        decay: 0.002 + Math.random() * 0.006, gain: (0.4 + Math.random() * 0.6) * (0.4 + intensity * 0.6),
      });
    }
    this._tone(t0, { type: 'triangle', f0: 2800 + Math.random() * 2400, f1: 2000, dur: 0.012, gain: 0.12 * intensity });
    this._grain(t0, { freq: 900 + Math.random() * 500, q: 2, decay: 0.02, gain: 0.25 * intensity });
  }

  /** 破壳爆浆：一大串碎裂 + 低频“噗” + 湿润的“啪叽” */
  burst(intensity = 1) {
    if (!this._ok) return;
    const t = this.ctx.currentTime + 0.005;
    this.crunch(1, 1);
    this.shellCrack(1);
    setTimeout(() => this.shellCrack(0.7), 40);
    this._tone(t, { f0: 110, f1: 42, dur: 0.22, gain: 0.55 * intensity, lp: 400 });
    this._tone(t + 0.02, { f0: 260, f1: 620, dur: 0.09, gain: 0.25 * intensity, curve: 'lin' });
    this._noiseSweep(t + 0.03, { f0: 2200, f1: 260, q: 1.1, dur: 0.35, gain: 0.5 * intensity, buffer: this.brown });
    this._noiseSweep(t + 0.06, { f0: 900, f1: 180, q: 2.5, dur: 0.45, gain: 0.35 * intensity, buffer: this.brown });
  }

  /** 液体落下的“啪嗒” */
  plop(intensity = 0.4) {
    if (!this._ok) return;
    const now = this.ctx.currentTime;
    if (now - this._lastPlop < 0.045) return; // 限频
    this._lastPlop = now;
    const t = now + 0.002;
    const f0 = 380 + Math.random() * 260;
    this._tone(t, { f0, f1: f0 * 0.32, dur: 0.07 + Math.random() * 0.04, gain: 0.18 * intensity, lp: 1400 });
    this._noiseSweep(t, { f0: 1200, f1: 400, q: 1.5, dur: 0.05, gain: 0.08 * intensity, buffer: this.brown });
  }

  /** 喷汁：带通扫频的“噗呲” + 一串水滴 */
  squirt(intensity = 0.6) {
    if (!this._ok) return;
    const t = this.ctx.currentTime + 0.003;
    this._noiseSweep(t, { f0: 3200 + Math.random() * 800, f1: 700, q: 1.6, dur: 0.16 + intensity * 0.1, gain: 0.45 * intensity });
    this._noiseSweep(t, { f0: 700, f1: 220, q: 2.2, dur: 0.22, gain: 0.3 * intensity, buffer: this.brown });
    const n = 2 + Math.round(intensity * 4);
    for (let i = 0; i < n; i++) {
      const f0 = 700 + Math.random() * 900;
      this._tone(t + 0.05 + Math.random() * 0.2, { f0, f1: f0 * 0.45, dur: 0.05, gain: 0.08 + Math.random() * 0.06 });
    }
  }

  /** 酥皮碎：很多细小、干燥、层层叠叠的“沙沙咔” */
  flakes(intensity = 0.5) {
    if (!this._ok) return;
    const t0 = this.ctx.currentTime + 0.002;
    const n = 8 + Math.round(intensity * 16);
    const spread = 0.08 + intensity * 0.12;
    for (let i = 0; i < n; i++) {
      this._grain(t0 + Math.pow(Math.random(), 1.4) * spread, {
        freq: 1500 + Math.random() * 4500, q: 0.6 + Math.random() * 1.5,
        decay: 0.003 + Math.random() * 0.012, gain: (0.12 + Math.random() * 0.35) * (0.4 + intensity * 0.6),
      });
    }
    this._grain(t0, { freq: 600 + Math.random() * 300, q: 0.8, decay: 0.04, gain: 0.3 * intensity, type: 'lowpass' });
  }

  /** 果冻：带颤音的“啵嘤~” + 晃荡水声 */
  wobble(amount = 0.5) {
    if (!this._ok) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + 0.005;
    const o = ctx.createOscillator();
    o.type = 'sine';
    const f0 = 150 + Math.random() * 60;
    o.frequency.setValueAtTime(f0 * 0.8, t);
    o.frequency.exponentialRampToValueAtTime(f0 * 1.6, t + 0.08);
    o.frequency.exponentialRampToValueAtTime(f0, t + 0.5);
    const vib = ctx.createOscillator();
    vib.frequency.value = 8 + Math.random() * 4;
    const vg = ctx.createGain();
    vg.gain.value = f0 * 0.18;
    vib.connect(vg).connect(o.frequency);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.3 * amount, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.65);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    o.connect(lp).connect(g).connect(this.master);
    o.start(t); vib.start(t);
    o.stop(t + 0.7); vib.stop(t + 0.7);
    this._noiseSweep(t + 0.02, { f0: 500, f1: 900, q: 3, dur: 0.3, gain: 0.15 * amount, buffer: this.brown });
  }

  /** 气泡“啵” */
  bubble(intensity = 0.4) {
    if (!this._ok) return;
    const t = this.ctx.currentTime + 0.002;
    const f0 = 500 + Math.random() * 500;
    this._tone(t, { f0, f1: f0 * 2.4, dur: 0.05, gain: 0.12 * intensity, curve: 'exp' });
  }
}
