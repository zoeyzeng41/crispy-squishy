// 蛋挞：花边酥皮挞壳 + 嫩黄的蛋液内馅（两层各自是可变形体，共用同一套捏合）。
// 捏压时酥皮出现层层裂纹、掉落酥皮屑；捏得更紧时内馅被挤得鼓起来，并从挞边溢出流下。
import * as THREE from 'three';
import { BaseToy, CrackSet } from './core/BaseToy.js';
import { DeformableBody } from './core/DeformableBody.js';
import { patchSurface } from './core/surfaceShader.js';
import { canvasTexture, rng } from './core/geometry.js';

const FLUTES = 18;

function crustGeometry() {
  // 剖面：底部中心 → 底边圆角 → 外壁（向外张开）→ 挞边圆唇 → 内壁
  const prof = [];
  const add = (r, y, flute) => prof.push({ r, y, flute });
  for (let i = 0; i <= 6; i++) add((i / 6) * 0.86, -0.62, 0);
  for (let i = 1; i <= 6; i++) { const a = (i / 6) * Math.PI / 2; add(0.86 + Math.sin(a) * 0.14, -0.48 - Math.cos(a) * 0.14, i / 6); }
  for (let i = 1; i <= 10; i++) { const t = i / 10; add(1.0 + 0.16 * t, -0.48 + t * 0.5, 1); }
  for (let i = 1; i <= 8; i++) { const a = (i / 8) * Math.PI; add(1.08 + Math.cos(a) * 0.08, 0.02 + Math.sin(a) * 0.07, 1); }
  for (let i = 1; i <= 5; i++) { const t = i / 5; add(1.0 - 0.04 * t, 0.02 - t * 0.2, 0.6); }
  const A = 144;
  const pos = [], uv = [], idx = [];
  for (let j = 0; j < prof.length; j++) {
    const { r, y, flute } = prof[j];
    for (let i = 0; i <= A; i++) {
      const th = (i / A) * Math.PI * 2;
      const rr = r * (1 + 0.05 * flute * Math.cos(th * FLUTES));
      pos.push(Math.cos(th) * rr, y, Math.sin(th) * rr);
      uv.push(i / A, 1 - j / (prof.length - 1));
    }
  }
  for (let j = 0; j < prof.length - 1; j++) {
    for (let i = 0; i < A; i++) {
      const a = j * (A + 1) + i, b = a + A + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function crustTexture() {
  const rand = rng(33);
  return canvasTexture(1024, 512, (g, W, H) => {
    const grad = g.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#e8a04a');
    grad.addColorStop(0.25, '#b8661f');
    grad.addColorStop(0.45, '#d98a35');
    grad.addColorStop(0.75, '#e6a24c');
    grad.addColorStop(1, '#a9561a');
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
    // 一层层的酥皮纹
    for (let i = 0; i < 520; i++) {
      const y = rand() * H, x = rand() * W, len = 40 + rand() * 260;
      g.strokeStyle = rand() < 0.5 ? `rgba(255,235,180,${0.15 + rand() * 0.25})` : `rgba(150,80,20,${0.1 + rand() * 0.2})`;
      g.lineWidth = 1 + rand() * 2.5;
      g.beginPath();
      g.moveTo(x, y);
      g.bezierCurveTo(x + len * 0.3, y + (rand() - 0.5) * 6, x + len * 0.7, y + (rand() - 0.5) * 6, x + len, y + (rand() - 0.5) * 4);
      g.stroke();
    }
  });
}

function custardTexture() {
  const rand = rng(44);
  return canvasTexture(512, 512, (g, W, H) => {
    const grad = g.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#ffc81a');
    grad.addColorStop(0.7, '#ffb800');
    grad.addColorStop(1, '#e89400');
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
    // 轻微焦糖斑
    for (let i = 0; i < 26; i++) {
      const x = rand() * W, y = rand() * H * 0.75, r = 12 + rand() * 40;
      const rg = g.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, `rgba(170,80,10,${0.25 + rand() * 0.3})`);
      rg.addColorStop(1, 'rgba(170,80,10,0)');
      g.fillStyle = rg;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
  });
}

export class EggTartToy extends BaseToy {
  static meta = {
    id: 'tart',
    name: '蛋挞',
    tag: '酥皮流心',
    tip: '捏挞边酥皮会碎、掉渣；捏紧一点内馅会鼓起来并从边上溢出。',
  };

  constructor(ctx) {
    super(ctx);
    this.bottomY = -0.62;
    this.ellipsoid.center.set(0, -0.22, 0);
    this.ellipsoid.radii.set(1.22, 0.5, 1.22);
    this.squishProfile = { base: 300, range: 500, q: 1.4, lfo: 18, gain: 0.5 };
    this.wobble = { k: 75, d: 4.5, kSq: 110, dSq: 6, amp: 0.6 };

    const cGeo = crustGeometry();
    this.crustBody = new DeformableBody(cGeo, {
      kernel: { compress: 0.32, bulge: 0.22, lateralSigma: 0.55, dent: 0.1, zPush: 0.2 },
      spring: { pressStiffness: 170, releaseStiffness: 34, pressDamping: 18, releaseDamping: 5 },
      floorY: this.bottomY,
    });
    this.cracks = new CrackSet(12, 22);
    const crustMat = new THREE.MeshPhysicalMaterial({
      map: crustTexture(), roughness: 0.62, clearcoat: 0.2, clearcoatRoughness: 0.5,
      sheen: 0.2, sheenColor: new THREE.Color('#ffd080'), side: THREE.DoubleSide,
    });
    patchSurface(crustMat, { cracks: { list: this.cracks.list, inner: '#fff0c2', scale: 7, width: 1.1, rimDark: 0.55 } });
    this.crust = this.shadowed(new THREE.Mesh(cGeo, crustMat));

    const fGeo = new THREE.SphereGeometry(1, 96, 24, 0, Math.PI * 2, 0, Math.PI / 2);
    fGeo.scale(0.99, 0.26, 0.99);
    fGeo.translate(0, -0.12, 0);
    this.fillBody = new DeformableBody(fGeo, {
      kernel: { compress: 0.42, bulge: 0.55, lateralSigma: 0.5, dent: 0.08, zPush: 0.1 },
      spring: { pressStiffness: 120, releaseStiffness: 22, pressDamping: 12, releaseDamping: 4 },
    });
    this.fillBody.extraTargets = (T, total) => this._fillTargets(T, total);
    const fillMat = new THREE.MeshPhysicalMaterial({
      map: custardTexture(), roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.1,
      sheen: 0.2, sheenColor: new THREE.Color('#ffe060'),
    });
    patchSurface(fillMat, { squeezeTint: { color: '#ffe680', amount: 0.3 } });
    this.fill = this.shadowed(new THREE.Mesh(fGeo, fillMat));
    this.group.add(this.crust, this.fill);

    this.flakes = this.addParticles({
      max: 120, geometry: new THREE.BoxGeometry(1, 1, 1),
      material: new THREE.MeshStandardMaterial({ color: '#e8a650', roughness: 0.7 }),
      gravity: 6, drag: 0.8, chip: true, life: 40,
    });
    this.custard = this.addParticles({
      max: 200, geometry: new THREE.SphereGeometry(1, 14, 10),
      material: new THREE.MeshPhysicalMaterial({ color: '#ffd23f', roughness: 0.18, clearcoat: 1, emissive: new THREE.Color('#4a3000') }),
      gravity: 3.6, drag: 1.8, stretch: 0.3, splatScale: 2.2, life: 60, bodyFriction: 0.94,
      onLand: () => { if (Math.random() < 0.3) this.sfx.plop(0.3); },
    });
    this.rise = 0;
    this.spillAcc = 0;
    this.flakeCount = 0;
  }

  get stateText() {
    return this.flakeCount > 0 ? `酥皮掉了 ${this.flakeCount} 片` : '';
  }

  _fillTargets(T, total) {
    // 被挤压的内馅往上鼓
    const fb = this.fillBody;
    if (this.rise < 1e-3) { fb.forceAwake = false; return; }
    fb.forceAwake = true;
    const R = fb.rest;
    for (let i = 0, j = 0; i < fb.count; i++, j += 3) {
      const r2 = R[j] * R[j] + R[j + 2] * R[j + 2];
      T[j + 1] += this.rise * 0.3 * Math.exp(-r2 * 1.4);
    }
  }

  onStress(intensity, crisp, strength) {
    const p = this.pickPinch();
    if (!p) return;
    this.sfx.flakes(intensity * (0.5 + crisp * 0.5));
    const contacts = this.contactPoints(p);
    for (const c of contacts) {
      const fp = new THREE.Vector3(c.x, Math.min(0.02, Math.max(-0.5, c.y)), 0);
      fp.z = Math.sqrt(Math.max(0, 1.12 * 1.12 - fp.x * fp.x)); // 挞壳正面
      this.cracks.add(fp, intensity * (0.5 + crisp * 0.5));
      // 酥皮屑掉落
      const n = Math.round(1 + intensity * 4 * crisp);
      const wp = this.toWorld(fp);
      for (let i = 0; i < n; i++) {
        this.flakeCount++;
        const v = new THREE.Vector3((Math.random() - 0.5) * 1.2, 0.5 + Math.random() * 1.2, 0.4 + Math.random() * 0.8);
        this.flakes.emit(wp.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.2, (Math.random() - 0.3) * 0.3, 0)), v, 0.04 + Math.random() * 0.06, { aspect: 0.6 + Math.random() });
      }
    }
  }

  onRelease(peak, crumbs) {
    this.kick(peak * 0.7);
    this.sfx.rebound(peak * 0.7, crumbs);
  }

  updateToy(dt) {
    const s = this.maxStrength;
    this.crustBody.update(dt, this.pinches);
    this.rise += ((s > 0.25 ? (s - 0.25) * 1.4 : 0) - this.rise) * Math.min(1, dt * 5);
    this.fillBody.update(dt, this.pinches);
    this.cracks.update(dt);

    // 内馅溢出：从挞边靠近手指的位置流下
    if (s > 0.55) {
      this.spillAcc += (s - 0.5) * 34 * dt;
      this.custard.opts.body = this.worldBody(1.0);
      while (this.spillAcc >= 1) {
        this.spillAcc -= 1;
        const p = this.pickPinch();
        if (!p) break;
        const c = this.contactPoints(p)[Math.random() < 0.5 ? 0 : 1];
        const ang = Math.atan2(0.75, c.x) + (Math.random() - 0.5) * 0.5;
        const rim = new THREE.Vector3(Math.cos(ang) * 1.02, 0.12 + this.rise * 0.2, Math.sin(ang) * 1.02);
        const out = new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang));
        const v = out.multiplyScalar(0.5 + Math.random() * 0.6 * s).add(new THREE.Vector3(0, 0.6 + Math.random() * 0.5, 0));
        this.custard.emit(this.toWorld(rim), v, 0.05 + Math.random() * 0.06);
      }
    }
    this.sfx.gooUpdate(s > 0.55 ? (s - 0.5) * 1.2 : 0);
  }

  resetToy() {
    this.crustBody.reset();
    this.fillBody.reset();
    this.cracks.clear();
    this.rise = 0;
    this.flakeCount = 0;
    this.sfx.gooUpdate(0);
  }

  setActive(v) {
    super.setActive(v);
    if (!v) this.sfx.gooUpdate(0);
  }
}
