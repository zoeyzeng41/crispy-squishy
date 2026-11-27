// 通用可变形体：所有玩具共用的“捏压形变 + 逐点弹簧回弹”核心。
// - 支持多个捏合点同时作用（单手、双手、双手合力挤压），位移叠加后限幅
// - 除了网格顶点，还可以挂“附加点”（内部气泡、草莓籽、叶子、蛋黄…），让它们跟着一起变形
// - 静止时自动休眠，不再重算法线，节省性能
import * as THREE from 'three';

const DEFAULT_KERNEL = {
  compress: 0.46, // 沿捏合轴的最大压缩比例
  bulge: 0.4, // 被挤出的鼓包
  lateralSigma: 0.38, // 横向影响范围
  dent: 0.1, // 指尖小窝
  zPush: 0.45, // 前后鼓起
  maxOffset: 0.75, // 叠加后的最大位移
};

const DEFAULT_SPRING = {
  pressStiffness: 150,
  releaseStiffness: 30,
  pressDamping: 16,
  releaseDamping: 4.2,
};

export class DeformableBody {
  /**
   * @param {THREE.BufferGeometry} geometry 已经是静止形状的几何体
   * @param {object} opts { kernel, spring, extraPoints: Vector3[], floorY, stiffnessField(x,y,z) }
   */
  constructor(geometry, opts = {}) {
    this.geo = geometry;
    this.kernel = { ...DEFAULT_KERNEL, ...opts.kernel };
    this.spring = { ...DEFAULT_SPRING, ...opts.spring };
    this.floorY = opts.floorY ?? -Infinity;

    const pos = geometry.attributes.position;
    pos.setUsage(THREE.DynamicDrawUsage);
    this.vertCount = pos.count;
    const extra = opts.extraPoints || [];
    this.count = this.vertCount + extra.length;
    const n = this.count;

    this.rest = new Float32Array(n * 3);
    for (let i = 0; i < this.vertCount; i++) {
      this.rest[i * 3] = pos.getX(i);
      this.rest[i * 3 + 1] = pos.getY(i);
      this.rest[i * 3 + 2] = pos.getZ(i);
    }
    extra.forEach((p, k) => {
      const j = (this.vertCount + k) * 3;
      this.rest[j] = p.x; this.rest[j + 1] = p.y; this.rest[j + 2] = p.z;
    });

    geometry.setAttribute('restPos', new THREE.BufferAttribute(this.rest.slice(0, this.vertCount * 3), 3));
    this.squeezeAttr = new THREE.BufferAttribute(new Float32Array(this.vertCount), 1);
    this.squeezeAttr.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('squeeze', this.squeezeAttr);
    if (!geometry.attributes.normal) geometry.computeVertexNormals();

    // 位置重合的顶点（接缝、极点）合并法线
    const map = new Map();
    for (let i = 0; i < this.vertCount; i++) {
      const k = `${this.rest[i * 3].toFixed(4)},${this.rest[i * 3 + 1].toFixed(4)},${this.rest[i * 3 + 2].toFixed(4)}`;
      let g = map.get(k);
      if (!g) map.set(k, (g = []));
      g.push(i);
    }
    this.seams = [...map.values()].filter((g) => g.length > 1);
    this._updateNormals();

    this.offset = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.target = new Float32Array(n * 3);
    this.kVar = new Float32Array(n);
    const field = opts.stiffnessField || ((x, y, z) => (1.1 - 0.2 * (y + 1)) * (1 + 0.12 * Math.sin(2.1 * x + 1.3 * z + 0.7)));
    for (let i = 0; i < n; i++) this.kVar[i] = field(this.rest[i * 3], this.rest[i * 3 + 1], this.rest[i * 3 + 2]);

    this.sleeping = false;
    this.prevStrength = 0;
    this.energy = 0;
    this.forceAwake = false; // 玩具有自定义目标时设为 true，避免休眠
    this.extraTargets = null; // 可选：(T) => void，玩具在这里叠加自定义目标（比如蛋挞内馅被挤高）
  }

  /** 附加点 k 的当前（物体空间）位置 */
  extraPos(k, out) {
    const j = (this.vertCount + k) * 3;
    return out.set(this.rest[j] + this.offset[j], this.rest[j + 1] + this.offset[j + 1], this.rest[j + 2] + this.offset[j + 2]);
  }

  vertexPos(i, out) {
    const j = i * 3;
    return out.set(this.rest[j] + this.offset[j], this.rest[j + 1] + this.offset[j + 1], this.rest[j + 2] + this.offset[j + 2]);
  }

  /** 找离某个静止位置最近的顶点（只在初始化时用） */
  nearestVertex(p, filter) {
    let best = 0, bd = Infinity;
    for (let i = 0; i < this.vertCount; i++) {
      if (filter && !filter(i)) continue;
      const dx = this.rest[i * 3] - p.x, dy = this.rest[i * 3 + 1] - p.y, dz = this.rest[i * 3 + 2] - p.z;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  reset() {
    this.offset.fill(0);
    this.vel.fill(0);
    this.target.fill(0);
    this.sleeping = false;
    this._write();
  }

  /**
   * @param pinches [{strength, center: Vector3, axis: Vector3, width}] 物体空间
   * @param kernelScale 可动态改变（比如鸭蛋破壳后变软）
   */
  update(dt, pinches, kernelScale = 1) {
    dt = Math.min(dt, 1 / 30);
    const T = this.target;
    T.fill(0);
    let total = 0;
    for (const p of pinches) {
      if (p.strength > 1e-4) {
        this._accumulate(p, kernelScale);
        total = Math.max(total, p.strength);
      }
    }
    this.extraTargets?.(T, total);
    if (total > 1e-4 || this.forceAwake) this._clampTargets();

    const pressing = total >= this.prevStrength - 0.002 && total > 0.01;
    this.prevStrength = total;

    // 休眠：没有捏合、几乎静止时跳过计算
    if (total < 1e-4 && !this.forceAwake && this.sleeping) return;

    const S = this.spring;
    const k0 = pressing ? S.pressStiffness : S.releaseStiffness;
    const c0 = pressing ? S.pressDamping : S.releaseDamping;
    const O = this.offset, V = this.vel;
    const steps = 2, h = dt / steps;
    for (let st = 0; st < steps; st++) {
      for (let i = 0, j = 0; i < this.count; i++, j += 3) {
        const kv = this.kVar[i];
        const k = k0 * kv, c = c0 * Math.sqrt(kv);
        V[j] += ((T[j] - O[j]) * k - V[j] * c) * h; O[j] += V[j] * h;
        V[j + 1] += ((T[j + 1] - O[j + 1]) * k - V[j + 1] * c) * h; O[j + 1] += V[j + 1] * h;
        V[j + 2] += ((T[j + 2] - O[j + 2]) * k - V[j + 2] * c) * h; O[j + 2] += V[j + 2] * h;
      }
    }
    // 地面约束
    const R = this.rest;
    if (this.floorY > -Infinity) {
      for (let i = 0, j = 0; i < this.vertCount; i++, j += 3) {
        const y = R[j + 1] + O[j + 1];
        if (y < this.floorY) { O[j + 1] = this.floorY - R[j + 1]; if (V[j + 1] < 0) V[j + 1] = 0; }
      }
    }
    let e = 0, v = 0;
    for (let j = 0; j < this.count * 3; j++) { e += O[j] * O[j]; v += V[j] * V[j]; }
    this.energy = Math.sqrt(e / this.count);
    const moving = Math.sqrt(v / this.count);
    this._write();
    this.sleeping = !this.forceAwake && total < 1e-4 && this.energy < 2e-4 && moving < 2e-3;
    if (this.sleeping) { O.fill(0); V.fill(0); this._write(); }
  }

  _accumulate(p, kernelScale) {
    const K = this.kernel;
    const width = p.width || 1;
    const sigma = K.lateralSigma * width;
    const sig2 = sigma * sigma;
    const sigB = sigma * 1.9;
    const sigD2 = (sigma * 0.38) ** 2;
    const s = p.strength * kernelScale;
    const comp = K.compress * s, bulge = K.bulge * s, dent = K.dent * s, zp = K.zPush * s;
    const c = p.center, a = p.axis;
    const ax = a.x, ay = a.y, az = a.z;
    const R = this.rest, T = this.target;
    for (let i = 0, j = 0; i < this.count; i++, j += 3) {
      const dx = R[j] - c.x, dy = R[j + 1] - c.y, dz = R[j + 2] - c.z;
      const pr = dx * ax + dy * ay + dz * az;
      const lx = dx - pr * ax, ly = dy - pr * ay;
      // 横向距离只看屏幕平面：手指像指腹一样把前后一整片都捏住
      const lat2 = lx * lx + ly * ly;
      const lat = Math.sqrt(lat2) + 1e-6;
      const w = Math.exp(-lat2 / sig2);
      let along = -pr * comp * w;
      const wd = Math.exp(-lat2 / sigD2);
      along -= Math.sign(pr) * dent * wd * Math.min(1, Math.abs(pr) * 2.5);
      const xb = lat / sigB, pb = pr / 1.1;
      const fall = Math.exp(-pb * pb);
      const inv = (bulge * 2.72 * xb * xb * Math.exp(-xb * xb) * fall) / lat;
      const zPush = zp * w * fall * Math.sign(dz) * Math.min(1, Math.abs(dz) * 1.5);
      T[j] += along * ax + lx * inv;
      T[j + 1] += along * ay + ly * inv;
      T[j + 2] += along * az + zPush;
    }
  }

  _clampTargets() {
    const T = this.target, m = this.kernel.maxOffset, m2 = m * m;
    for (let j = 0; j < this.count * 3; j += 3) {
      const l2 = T[j] * T[j] + T[j + 1] * T[j + 1] + T[j + 2] * T[j + 2];
      if (l2 > m2) {
        // 软限幅：超出部分逐渐压缩，避免两只手叠加时穿模
        const l = Math.sqrt(l2);
        const soft = m * (1 + Math.tanh((l - m) / m) * 0.25);
        const f = soft / l;
        T[j] *= f; T[j + 1] *= f; T[j + 2] *= f;
      }
    }
  }

  _write() {
    const pos = this.geo.attributes.position.array;
    const sq = this.squeezeAttr.array;
    const R = this.rest, O = this.offset;
    for (let i = 0, j = 0; i < this.vertCount; i++, j += 3) {
      pos[j] = R[j] + O[j]; pos[j + 1] = R[j + 1] + O[j + 1]; pos[j + 2] = R[j + 2] + O[j + 2];
      sq[i] = Math.min(1, Math.sqrt(O[j] * O[j] + O[j + 1] * O[j + 1] + O[j + 2] * O[j + 2]) * 3.2);
    }
    this.geo.attributes.position.needsUpdate = true;
    this.squeezeAttr.needsUpdate = true;
    this._updateNormals();
  }

  _updateNormals() {
    this.geo.computeVertexNormals();
    const nA = this.geo.attributes.normal.array;
    for (const g of this.seams) {
      let x = 0, y = 0, z = 0;
      for (const i of g) { x += nA[i * 3]; y += nA[i * 3 + 1]; z += nA[i * 3 + 2]; }
      const l = Math.hypot(x, y, z) || 1;
      for (const i of g) { nA[i * 3] = x / l; nA[i * 3 + 1] = y / l; nA[i * 3 + 2] = z / l; }
    }
    this.geo.attributes.normal.needsUpdate = true;
  }
}
