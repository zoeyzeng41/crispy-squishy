// 实例化粒子系统：蛋黄浆、果酱、果汁、蛋挞内馅、碎壳、酥皮屑都用它。
// - 重力 + 粘滞阻力；可以和玩具外形（椭球近似）碰撞，沿表面往下流
// - 落到台面/地面后变成扁平的“一摊”并留下
// - 液滴会沿速度方向拉长，看起来像在流动
import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);
const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const v1 = new THREE.Vector3();
const sc = new THREE.Vector3();
const eul = new THREE.Euler();

export class Particles {
  /**
   * opts: {
   *   max, geometry, material, gravity, drag, stretch, splat(bool), splatScale,
   *   chip(bool: 翻滚的碎片), life, floor: ()=>({plateY, plateR, groundY}),
   *   body: { center: Vector3, radii: Vector3 } 世界空间椭球（可选，液体会沿它流下）
   *   bodyFriction, onLand(p)
   * }
   */
  constructor(scene, opts) {
    this.opts = { gravity: 5.5, drag: 1.2, stretch: 0.25, splat: true, splatScale: 1.8, life: 60, bodyFriction: 0.9, ...opts };
    this.max = opts.max || 200;
    this.mesh = new THREE.InstancedMesh(opts.geometry, opts.material, this.max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.items = [];
  }

  get alive() { return this.items.length; }

  emit(pos, vel, size = 0.08, extra = {}) {
    if (this.items.length >= this.max) {
      // 替换最早落地的那个
      const idx = this.items.findIndex((p) => p.landed);
      if (idx < 0) return null;
      this.items.splice(idx, 1);
    }
    const p = {
      pos: pos.clone(), vel: vel.clone(), size, age: 0, landed: false, onBody: false,
      spread: 0, rot: new THREE.Vector3(Math.random() * 6, Math.random() * 6, Math.random() * 6),
      spin: new THREE.Vector3((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14),
      aspect: extra.aspect || 1, life: extra.life ?? this.opts.life,
    };
    this.items.push(p);
    return p;
  }

  clear() {
    this.items.length = 0;
    this.mesh.count = 0;
  }

  setVisible(v) { this.mesh.visible = v; }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }

  update(dt) {
    const o = this.opts;
    const fl = o.floor();
    const items = this.items;
    for (let i = items.length - 1; i >= 0; i--) {
      const p = items[i];
      p.age += dt;
      if (p.age > p.life) { items.splice(i, 1); continue; }
      if (p.landed) {
        p.spread = Math.min(1, p.spread + dt * 3.5);
        continue;
      }
      p.vel.y -= o.gravity * dt;
      const drag = p.onBody ? o.drag * 3 : o.drag;
      p.vel.multiplyScalar(Math.max(0, 1 - drag * dt));
      p.pos.addScaledVector(p.vel, dt);
      if (o.chip) p.rot.addScaledVector(p.spin, dt);

      // 与玩具外形碰撞：粘稠的液体贴着表面往下流
      p.onBody = false;
      if (o.body) {
        const b = o.body;
        v1.subVectors(p.pos, b.center).divide(b.radii);
        const l = v1.length();
        if (l < 1 && l > 1e-4 && p.age > 0.06) {
          // 推到表面
          v1.multiplyScalar(1 / l);
          p.pos.copy(v1).multiply(b.radii).add(b.center);
          const n = v1.divide(b.radii).normalize();
          const vn = p.vel.dot(n);
          if (vn < 0) p.vel.addScaledVector(n, -vn);
          p.vel.multiplyScalar(o.bodyFriction);
          p.onBody = true;
        }
      }
      // 落地
      const r2 = p.pos.x * p.pos.x + p.pos.z * p.pos.z;
      const fy = r2 < fl.plateR * fl.plateR ? fl.plateY : fl.groundY;
      if (p.pos.y - p.size * 0.3 < fy) {
        if (o.chip) {
          p.pos.y = fy + p.size * 0.12;
          if (Math.abs(p.vel.y) > 0.6) {
            p.vel.y = -p.vel.y * 0.3; p.vel.x *= 0.6; p.vel.z *= 0.6; p.spin.multiplyScalar(0.5);
          } else {
            p.landed = true; p.rot.x = Math.round(p.rot.x / Math.PI) * Math.PI; p.rot.z = 0;
          }
        } else {
          p.pos.y = fy + 0.005;
          p.landed = true;
          o.onLand?.(p);
        }
      }
    }
    this._write();
  }

  _write() {
    const o = this.opts;
    const items = this.items;
    for (let i = 0; i < items.length; i++) {
      const p = items[i];
      const fade = p.life - p.age < 1 ? Math.max(0, p.life - p.age) : 1;
      const grow = Math.min(1, p.age * 12);
      if (o.chip) {
        eul.set(p.rot.x, p.rot.y, p.rot.z);
        q.setFromEuler(eul);
        sc.set(p.size * p.aspect, p.size * 0.18, p.size).multiplyScalar(fade);
      } else if (p.landed) {
        q.identity();
        const s = p.size * (1 + (o.splatScale - 1) * p.spread) * fade;
        sc.set(s, p.size * (0.42 - 0.2 * p.spread) * fade, s);
      } else {
        const sp = p.vel.length();
        if (sp > 1e-3) q.setFromUnitVectors(UP, v1.copy(p.vel).multiplyScalar(1 / sp));
        else q.identity();
        const st = 1 + Math.min(0.9, sp * o.stretch);
        const s = p.size * grow * fade;
        sc.set(s / Math.sqrt(st), s * st, s / Math.sqrt(st));
      }
      m4.compose(p.pos, q, sc);
      this.mesh.setMatrixAt(i, m4);
    }
    this.mesh.count = items.length;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
