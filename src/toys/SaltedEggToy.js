// 咸鸭蛋：三层结构
//   蛋壳（淡青色，带细斑点和小表情）→ 蛋白（光滑乳白）→ 咸蛋黄（橙红、油亮、起沙）
// 捏压流程：
//   1. 蛋壳较硬，只轻微变形，每次用力都会多几道裂纹
//   2. 裂纹累积到阈值且捏得够紧 → 破壳：锯齿状碎壳飞出，露出蛋白和蛋黄
//   3. 咸蛋黄被挤着从裂口顶出来，浓稠的蛋黄浆喷溅、沿蛋壳往下流、在盘子上摊开
//   4. 继续捏会持续挤出蛋黄浆，裂口变大；点“重新开始”换一颗新蛋
import * as THREE from 'three';
import { BaseToy, CrackSet } from './core/BaseToy.js';
import { DeformableBody } from './core/DeformableBody.js';
import { patchSurface, vec4List } from './core/surfaceShader.js';
import { shapedSphere, softFloor, minY, canvasTexture, noiseBump, rng, drawFace } from './core/geometry.js';

const MAX_HOLES = 3;
const YOLK_C = new THREE.Vector3(-0.04, 0.03, 0);
const YOLK_R = 0.5;

function eggShape(x, y, z) {
  const k = 1 - 0.12 * x; // 一头大一头小
  return [x * 1.25, softFloor(y, -0.55, 0.55, 0.45) * 0.88 * k, z * 0.88 * k];
}

function shellTexture() {
  const rand = rng(7);
  return canvasTexture(2048, 1024, (g, W, H) => {
    const grad = g.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#c6eadc');
    grad.addColorStop(0.55, '#b2dccb');
    grad.addColorStop(1, '#98c9b6');
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
    // 柔和的色斑
    for (let i = 0; i < 160; i++) {
      const x = rand() * W, y = rand() * H, r = 40 + rand() * 120;
      const rg = g.createRadialGradient(x, y, 0, x, y, r);
      const c = rand() < 0.5 ? '240,255,248' : '120,175,155';
      rg.addColorStop(0, `rgba(${c},0.18)`);
      rg.addColorStop(1, `rgba(${c},0)`);
      g.fillStyle = rg;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // 细小斑点
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = `rgba(${60 + rand() * 40},${95 + rand() * 30},${85 + rand() * 30},${0.12 + rand() * 0.25})`;
      const s = 0.8 + rand() * 2.2;
      g.fillRect(rand() * W, rand() * H, s, s);
    }
    drawFace(g, W * 0.25, H * 0.52, 0.72, { eye: '#3d3a36', blush: 'rgba(255,140,150,0.5)' });
  });
}

function yolkTexture() {
  const rand = rng(11);
  return canvasTexture(512, 256, (g, W, H) => {
    g.fillStyle = '#f06a0c';
    g.fillRect(0, 0, W, H);
    // “起沙”颗粒
    for (let i = 0; i < 9000; i++) {
      const v = rand();
      g.fillStyle = v < 0.5 ? `rgba(255,170,60,${0.15 + rand() * 0.3})` : `rgba(190,60,0,${0.1 + rand() * 0.25})`;
      g.fillRect(rand() * W, rand() * H, 1.5, 1.5);
    }
  });
}

export class SaltedEggToy extends BaseToy {
  static meta = {
    id: 'egg',
    name: '咸鸭蛋',
    tag: '破壳爆浆',
    tip: '先捏出裂纹，再用力捏紧到底 → 破壳，咸蛋黄爆浆流出！点“重新开始”换一颗新蛋。',
  };

  constructor(ctx) {
    super(ctx);
    const geo = shapedSphere(120, 84, eggShape);
    this.bottomY = minY(geo);
    this.ellipsoid.center.set(0, 0.02, 0);
    this.ellipsoid.radii.set(1.25, 0.84, 0.88);
    this.squishProfile = { base: 220, range: 380, q: 1.6, lfo: 10, gain: 0.35 };
    this.wobble = { k: 70, d: 4, kSq: 110, dSq: 6, amp: 0.7 };

    this.body = new DeformableBody(geo, {
      kernel: { compress: 0.42, bulge: 0.36, lateralSigma: 0.42, dent: 0.08, zPush: 0.35 },
      spring: { pressStiffness: 170, releaseStiffness: 38, pressDamping: 18, releaseDamping: 5 },
      floorY: this.bottomY,
    });

    // ---------- 蛋壳 ----------
    this.cracks = new CrackSet(12, Infinity);
    this.holeList = vec4List(MAX_HOLES);
    this.whiteHoleList = vec4List(MAX_HOLES);
    const shellMat = new THREE.MeshPhysicalMaterial({
      map: shellTexture(),
      bumpMap: noiseBump(3, { blobs: 600, grain: 9000, rMax: 4 }),
      bumpScale: 0.6,
      roughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.35,
      side: THREE.DoubleSide,
    });
    patchSurface(shellMat, {
      cracks: { list: this.cracks.list, inner: '#5d544c', scale: 6.5, width: 0.55, rimDark: 0.12, mix: 0.85 },
      holes: { list: this.holeList, scale: 7.5 },
      backColor: '#f3efe4', // 蛋壳内膜
    });
    this.shell = this.shadowed(new THREE.Mesh(geo, shellMat));

    // ---------- 蛋白（与蛋壳共享形变，沿法线内缩） ----------
    const whiteMat = new THREE.MeshPhysicalMaterial({
      color: '#fbf9f1', roughness: 0.18, clearcoat: 0.9, clearcoatRoughness: 0.1,
      sheen: 0.6, sheenColor: new THREE.Color('#fffef6'), side: THREE.DoubleSide,
    });
    patchSurface(whiteMat, { inset: 0.055, smoothHoles: { list: this.whiteHoleList }, backColor: '#ede9dc' });
    this.white = this.shadowed(new THREE.Mesh(geo, whiteMat), false, true);

    // ---------- 咸蛋黄（独立的小可变形体，同一套捏合核） ----------
    const yGeo = new THREE.SphereGeometry(YOLK_R, 56, 40);
    yGeo.scale(1.05, 0.9, 0.95);
    yGeo.translate(YOLK_C.x, YOLK_C.y, YOLK_C.z);
    this.yolkBody = new DeformableBody(yGeo, {
      kernel: { compress: 0.42, bulge: 0.3, lateralSigma: 0.42, dent: 0.05, zPush: 0.3, maxOffset: 0.9 },
      spring: { pressStiffness: 120, releaseStiffness: 26, pressDamping: 12, releaseDamping: 4 },
    });
    this.yolkBody.extraTargets = (T) => this._yolkTargets(T);
    const yolkMat = new THREE.MeshPhysicalMaterial({
      map: yolkTexture(), bumpMap: noiseBump(5, { blobs: 300, grain: 8000, rMax: 3 }), bumpScale: 0.8,
      roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.12,
      sheen: 0.8, sheenColor: new THREE.Color('#ffb15a'),
      emissive: new THREE.Color('#6a1c00'), emissiveIntensity: 0.35,
    });
    this.yolk = this.shadowed(new THREE.Mesh(yGeo, yolkMat));
    this.group.add(this.yolk, this.white, this.shell);

    // ---------- 粒子：蛋黄浆 + 碎蛋壳 ----------
    const gooMat = new THREE.MeshPhysicalMaterial({
      color: '#ff7410', roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.08,
      emissive: new THREE.Color('#8a2c00'), emissiveIntensity: 0.4, sheen: 0.6, sheenColor: new THREE.Color('#ffc070'),
    });
    this.goo = this.addParticles({
      max: 320, geometry: new THREE.SphereGeometry(1, 16, 12), material: gooMat,
      gravity: 4.2, drag: 1.6, stretch: 0.14, splatScale: 2.4, life: 9999, bodyFriction: 0.9,
      body: null,
      onLand: (p) => { if (Math.random() < 0.5) this.sfx.plop(0.3 + p.size * 3); },
    });
    const chipMat = new THREE.MeshStandardMaterial({ color: '#b8dfd0', roughness: 0.5 });
    this.chips = this.addParticles({
      max: 60, geometry: new THREE.BoxGeometry(1, 1, 1), material: chipMat,
      gravity: 7, drag: 0.4, chip: true, life: 9999,
    });

    this.holes = [];
    this._resetState();
  }

  _resetState() {
    this.damage = 0;
    this.damageSinceHole = 0;
    this.broken = false;
    this.yolkPush = 0;
    this.yolkLeft = 1; // 剩余蛋黄浆
    this.oozeBoost = 0; // 破壳瞬间的额外流量
    this.emitAcc = 0;
    this.holes = [];
    this.holeList.forEach((v) => v.set(0, 0, 0, 0));
    this.whiteHoleList.forEach((v) => v.set(0, 0, 0, 0));
    this.cracks.clear();
  }

  get stateText() {
    if (this.broken) return this.yolkLeft > 0.05 ? '已破壳 · 继续捏会挤出更多蛋黄' : '蛋黄挤光啦 · 点“重新开始”换一颗';
    if (this.damage > 0.05) return `蛋壳开裂中 ${Math.min(99, Math.round(this.damage * 100))}%`;
    return '';
  }

  onStress(intensity, _crisp, strength) {
    const p = this.pickPinch();
    if (!p) return;
    // 裂纹：靠近手指接触点和捏合中心的正面
    const [a, b] = this.contactPoints(p);
    const near = [a, b, p.center][Math.floor(Math.random() * 3)];
    const fp = this.frontPoint(near.x + (Math.random() - 0.5) * 0.25, near.y + (Math.random() - 0.5) * 0.25);
    this.cracks.add(fp, 0.5 + intensity * 0.5);
    this.damage = Math.min(2, this.damage + intensity * 0.13);
    this.damageSinceHole += intensity * 0.13;
    this.sfx.shellCrack(intensity * (this.broken ? 0.6 : 1));

    const canBurst = this.holes.length < MAX_HOLES && strength > 0.62;
    if (!this.broken && canBurst && this.damage > 0.8) this._burst(p, strength);
    else if (this.broken && canBurst && this.damageSinceHole > 0.9) {
      const hp = this.frontPoint(p.center.x, p.center.y);
      if (this.holes.every((h) => h.pos.distanceTo(hp) > 0.75)) this._burst(p, strength);
    }
  }

  _burst(p, strength) {
    const pos = this.frontPoint(p.center.x, p.center.y);
    pos.multiplyScalar(0.985);
    const vIdx = this.body.nearestVertex(pos);
    const R = this.body.rest;
    pos.set(R[vIdx * 3], R[vIdx * 3 + 1], R[vIdx * 3 + 2]); // 贴在真实蛋壳表面
    const hole = { pos, r: 0, target: 0.3 + 0.08 * strength, vIdx };
    this.holes.push(hole);
    this.broken = true;
    this.damageSinceHole = 0;
    this.oozeBoost = 1;
    this.sfx.burst(0.8 + 0.2 * strength);
    this.kick(0.9);

    // 碎壳飞出
    const wp = this.toWorld(pos);
    const n = this.normalAt(pos);
    for (let i = 0; i < 18; i++) {
      const v = n.clone().multiplyScalar(1.2 + Math.random() * 2.2)
        .add(new THREE.Vector3((Math.random() - 0.5) * 2.4, 1 + Math.random() * 2, (Math.random() - 0.5) * 1.6));
      const off = new THREE.Vector3((Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.4, 0);
      this.chips.emit(wp.clone().add(off), v, 0.06 + Math.random() * 0.09, { aspect: 0.6 + Math.random() * 0.8 });
    }
    // 第一下爆浆：高速喷溅的蛋黄浆
    for (let i = 0; i < 18; i++) {
      const v = n.clone().multiplyScalar(1.2 + Math.random() * 2.0)
        .add(new THREE.Vector3((Math.random() - 0.5) * 2.2, 0.6 + Math.random() * 1.8, (Math.random() - 0.5) * 1.2));
      this.goo.emit(wp.clone().addScaledVector(n, 0.05), v, 0.03 + Math.random() * 0.045);
    }
  }

  _yolkTargets(T) {
    const yb = this.yolkBody;
    if (this.yolkPush < 1e-3 && this.yolkLeft > 0.999) { yb.forceAwake = false; return; }
    yb.forceAwake = true;
    const hole = this.holes[0];
    const dir = hole ? hole.pos.clone().sub(YOLK_C).normalize() : new THREE.Vector3(0, 0, 1);
    const R = yb.rest;
    const deflate = 0.14 * (1 - this.yolkLeft);
    for (let i = 0, j = 0; i < yb.count; i++, j += 3) {
      const nx = R[j] - YOLK_C.x, ny = R[j + 1] - YOLK_C.y, nz = R[j + 2] - YOLK_C.z;
      const l = Math.hypot(nx, ny, nz) || 1;
      const f = Math.max(0, (nx * dir.x + ny * dir.y + nz * dir.z) / l);
      const push = this.yolkPush * (0.3 + 0.9 * f * f * f);
      T[j] += dir.x * push - (nx / l) * deflate;
      T[j + 1] += dir.y * push - (ny / l) * deflate;
      T[j + 2] += dir.z * push - (nz / l) * deflate;
    }
  }

  updateToy(dt) {
    const s = this.maxStrength;
    // 破壳前蛋壳更硬，形变小；破壳后变软
    const kScale = this.broken ? 1 : 0.42;
    this.body.update(dt, this.pinches, kScale);

    // 破洞张开、被继续挤压时慢慢变大
    for (const h of this.holes) {
      h.target = Math.min(0.56, h.target + s * dt * 0.05);
      h.r += (h.target - h.r) * Math.min(1, dt * 14);
    }
    this.holes.forEach((h, i) => {
      this.holeList[i].set(h.pos.x, h.pos.y, h.pos.z, h.r);
      this.whiteHoleList[i].set(h.pos.x, h.pos.y, h.pos.z, Math.max(0, h.r * 0.78 - 0.03));
    });

    // 蛋黄被顶出来
    const pushTarget = this.broken ? (0.3 + 0.2 * s) * (0.55 + 0.45 * this.yolkLeft) : 0;
    this.yolkPush += (pushTarget - this.yolkPush) * Math.min(1, dt * (this.broken ? 7 : 3));
    this.yolkBody.update(dt, this.pinches, kScale);

    // 蛋黄浆持续流出
    let rate = 0;
    if (this.broken && this.yolkLeft > 0) {
      rate = (8 + 40 * s) * (0.3 + 0.7 * this.yolkLeft) + this.oozeBoost * 26;
      this.oozeBoost = Math.max(0, this.oozeBoost - dt * 0.45);
      this.emitAcc += rate * dt;
      const body = this.worldBody(1.02);
      this.goo.opts.body = body;
      while (this.emitAcc >= 1) {
        this.emitAcc -= 1;
        this._emitOoze(s);
        this.yolkLeft = Math.max(0, this.yolkLeft - 0.0042 * (0.5 + s));
      }
    }
    this.sfx.gooUpdate(Math.min(1, rate / 40));
    this.cracks.update(dt);
  }

  _emitOoze(s) {
    const h = this.holes[Math.floor(Math.random() * this.holes.length)];
    if (!h) return;
    const p = this.body.vertexPos(h.vIdx, new THREE.Vector3());
    const n = this.normalAt(h.pos);
    const t1 = new THREE.Vector3().crossVectors(n, new THREE.Vector3(0, 1, 0)).normalize();
    const t2 = new THREE.Vector3().crossVectors(n, t1);
    const ang = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * h.r * 0.55;
    p.addScaledVector(t1, Math.cos(ang) * rr).addScaledVector(t2, Math.sin(ang) * rr).addScaledVector(n, 0.12 + this.yolkPush * 0.4);
    const wp = this.toWorld(p);
    // 低速挤出：贴着蛋壳往下流，形成连续的浆流
    const v = n.clone().multiplyScalar((0.2 + Math.random() * 0.45) * (0.5 + s) + this.oozeBoost * 0.9)
      .add(new THREE.Vector3((Math.random() - 0.5) * 0.3, 0.05 + Math.random() * 0.2 * s, (Math.random() - 0.5) * 0.25));
    this.goo.emit(wp, v, 0.045 + Math.random() * 0.05 + s * 0.015);
  }

  onRelease(peak) {
    this.kick(peak * 0.6);
    if (!this.broken) this.sfx.rebound(peak * 0.5, 0);
    else this.sfx.plop(0.6);
  }

  resetToy() {
    this.body.reset();
    this.yolkBody.reset();
    this._resetState();
    this.sfx.gooUpdate(0);
  }

  setActive(v) {
    super.setActive(v);
    if (!v) this.sfx.gooUpdate(0);
  }
}
