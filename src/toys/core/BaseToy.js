// 所有玩具的基类：整体晃动、捏合输入、椭球近似（用于捏合弦计算和液体碰撞）、
// 粒子系统管理、裂纹管理。子类实现 build / updateToy / resetToy / onStress。
import * as THREE from 'three';
import { Particles } from './Particles.js';
import { vec4List } from './surfaceShader.js';

const tmp = new THREE.Vector3();

export class CrackSet {
  constructor(n, fadeSeconds = Infinity) {
    this.list = vec4List(n);
    this.items = [];
    this.fade = fadeSeconds;
  }
  add(pos, intensity) {
    const near = this.items.find((c) => c.pos.distanceTo(pos) < 0.2);
    if (near) { near.life = Math.min(1, near.life + intensity * 0.5); return near; }
    if (this.items.length >= this.list.length) {
      this.items.sort((a, b) => a.life - b.life);
      this.items.shift();
    }
    const c = { pos: pos.clone(), life: Math.min(1, 0.35 + intensity * 0.65) };
    this.items.push(c);
    return c;
  }
  update(dt) {
    if (this.fade !== Infinity) {
      for (const c of this.items) c.life -= dt / this.fade;
      this.items = this.items.filter((c) => c.life > 0);
    }
    for (let i = 0; i < this.list.length; i++) {
      const c = this.items[i];
      if (c) this.list[i].set(c.pos.x, c.pos.y, c.pos.z, Math.min(1, c.life * 1.4));
      else this.list[i].set(0, 0, 0, 0);
    }
  }
  clear() { this.items = []; this.update(0); }
  get total() { return this.items.reduce((a, c) => a + c.life, 0); }
}

export class BaseToy {
  constructor({ scene, sound }) {
    this.scene = scene;
    this.sfx = sound;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.particles = [];
    this.pinches = [];
    this.time = 0;
    // 物体空间的椭球近似：中心 + 半轴
    this.ellipsoid = { center: new THREE.Vector3(0, 0, 0), radii: new THREE.Vector3(1.2, 0.85, 1.1) };
    this.bottomY = -0.8;
    this.wob = { rz: 0, vrz: 0, rx: 0, vrx: 0, sq: 0, vsq: 0 };
    this.wobble = { k: 60, d: 3.2, kSq: 90, dSq: 4.5, amp: 1 };
    this.squishProfile = { base: 280, range: 650, q: 1.2, lfo: 14, gain: 0.55 };
    this.kernelScale = 1;
  }

  // ---------- 子类可覆盖 ----------
  updateToy(_dt) {}
  resetToy() {}
  onStress(_intensity, _crisp, _pinch) {}
  onRelease(peak) { this.kick(peak); }
  /** 状态说明（例如“已破壳”），显示在提示里 */
  get stateText() { return ''; }

  // ---------- 通用 ----------
  setPinches(list) { this.pinches = list; }

  get maxStrength() {
    let m = 0;
    for (const p of this.pinches) m = Math.max(m, p.strength);
    return m;
  }

  addParticles(opts) {
    const p = new Particles(this.scene, {
      floor: () => ({ plateY: this.bottomY, plateR: 1.68, groundY: this.bottomY - 0.16 }),
      ...opts,
    });
    this.particles.push(p);
    return p;
  }

  /** 世界空间椭球（给液体碰撞用），略微放大避免穿进表面 */
  worldBody(scale = 1.04) {
    return {
      center: this.ellipsoid.center.clone().add(this.group.position),
      radii: this.ellipsoid.radii.clone().multiplyScalar(scale),
    };
  }

  /** 直线 center + t*axis 与椭球的两个交点 t1 < t2 */
  chordAlong(center, axis) {
    const { center: c0, radii: r } = this.ellipsoid;
    const ax = axis.x / r.x, ay = axis.y / r.y, az = axis.z / r.z;
    const cx = (center.x - c0.x) / r.x, cy = (center.y - c0.y) / r.y, cz = (center.z - c0.z) / r.z;
    const A = ax * ax + ay * ay + az * az;
    const B = 2 * (ax * cx + ay * cy + az * cz);
    const C = cx * cx + cy * cy + cz * cz - 1;
    const disc = B * B - 4 * A * C;
    if (disc <= 1e-4) return null;
    const s = Math.sqrt(disc);
    return { t1: (-B - s) / (2 * A), t2: (-B + s) / (2 * A) };
  }

  /** 把屏幕平面上的点限制在玩具轮廓内 */
  clampInside(v, margin = 0.9) {
    const { center: c0, radii: r } = this.ellipsoid;
    const ex = (v.x - c0.x) / r.x, ey = (v.y - c0.y) / r.y;
    const l = Math.hypot(ex, ey);
    if (l > margin) {
      v.x = c0.x + (ex / l) * margin * r.x;
      v.y = c0.y + (ey / l) * margin * r.y;
    }
    return v;
  }

  /** 椭球正面（朝向镜头）上 x/y 处的表面点 */
  frontPoint(x, y, out = new THREE.Vector3()) {
    const { center: c0, radii: r } = this.ellipsoid;
    const ex = (x - c0.x) / r.x, ey = (y - c0.y) / r.y;
    const k = Math.max(0, 1 - ex * ex - ey * ey);
    return out.set(x, y, c0.z + Math.sqrt(k) * r.z);
  }

  /** 椭球表面在某点的外法线 */
  normalAt(p, out = new THREE.Vector3()) {
    const { center: c0, radii: r } = this.ellipsoid;
    return out.set((p.x - c0.x) / (r.x * r.x), (p.y - c0.y) / (r.y * r.y), (p.z - c0.z) / (r.z * r.z)).normalize();
  }

  /** 随机挑一个当前捏合（按强度加权） */
  pickPinch() {
    const ps = this.pinches.filter((p) => p.strength > 0.02);
    if (!ps.length) return null;
    let sum = ps.reduce((a, p) => a + p.strength, 0);
    let r = Math.random() * sum;
    for (const p of ps) { r -= p.strength; if (r <= 0) return p; }
    return ps[0];
  }

  /** 捏合手指在玩具表面的两个接触点（物体空间，靠前） */
  contactPoints(p) {
    const ch = this.chordAlong(p.center, p.axis);
    const half = ch ? (ch.t2 - ch.t1) / 2 : 0.5;
    const a = p.center.clone().addScaledVector(p.axis, -half * (1 - 0.4 * p.strength));
    const b = p.center.clone().addScaledVector(p.axis, half * (1 - 0.4 * p.strength));
    return [a, b].map((v) => {
      const f = this.frontPoint(v.x, v.y);
      v.z = f.z * 0.55; // 侧前方
      return v;
    });
  }

  kick(amount) {
    const a = this.wobble.amp;
    const ax = this.pinches[0]?.axis;
    this.wob.vrz += ((Math.random() - 0.5) * 1.2 * amount + (ax ? ax.y : 0) * amount * 0.6) * a;
    this.wob.vrx += (Math.random() - 0.5) * 0.8 * amount * a;
    this.wob.vsq -= amount * 2.6 * a;
  }

  update(dt) {
    dt = Math.min(dt, 1 / 30);
    this.time += dt;
    const wb = this.wob, W = this.wobble;
    wb.vrz += (-wb.rz * W.k - wb.vrz * W.d) * dt; wb.rz += wb.vrz * dt;
    wb.vrx += (-wb.rx * W.k - wb.vrx * W.d) * dt; wb.rx += wb.vrx * dt;
    wb.vsq += (-wb.sq * W.kSq - wb.vsq * W.dSq) * dt; wb.sq += wb.vsq * dt;
    const sq = wb.sq + Math.sin(this.time * 1.6) * 0.008;
    this.group.rotation.set(wb.rx * 0.12, 0, wb.rz * 0.12);
    this.group.scale.set(1 - sq * 0.5, 1 + sq, 1 - sq * 0.5);
    this.group.position.y = this.bottomY * -(this.group.scale.y - 1);
    this.updateToy(dt);
    for (const p of this.particles) p.update(dt);
  }

  reset() {
    Object.assign(this.wob, { rz: 0, vrz: 0, rx: 0, vrx: 0, sq: 0, vsq: 2.2 });
    for (const p of this.particles) p.clear();
    this.resetToy();
  }

  setActive(v) {
    this.group.visible = v;
    for (const p of this.particles) p.setVisible(v);
  }

  /** 物体空间 → 世界空间 */
  toWorld(v, out = new THREE.Vector3()) {
    return this.group.localToWorld(out.copy(v));
  }

  /** 让共享的投影阴影设置一致 */
  shadowed(mesh, cast = true, receive = true) {
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    return mesh;
  }
}

export { tmp as _tmp };
