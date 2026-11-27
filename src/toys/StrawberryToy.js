// 草莓：软软的红色果肉，表面嵌着黄色小籽，顶上一圈绿叶和果柄。
// 籽、叶子都挂在可变形体的“附加点”上，会跟着一起被挤扁；
// 挤得足够用力时从指尖位置喷出果汁，再用力会挤出浓稠的果酱，在盘子上留下红色的一摊。
import * as THREE from 'three';
import { BaseToy } from './core/BaseToy.js';
import { DeformableBody } from './core/DeformableBody.js';
import { patchSurface } from './core/surfaceShader.js';
import { shapedSphere, softFloor, minY, canvasTexture, noiseBump, rng, drawFace } from './core/geometry.js';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function berryShape(x, y, z) {
  const w = 0.56 + 0.44 * smooth(-1.0, 0.35, y);
  let yy = y > 0.55 ? 0.55 + (y - 0.55) * 0.5 : y;
  const lump = 1 + 0.018 * Math.sin(x * 9 + y * 5) * Math.sin(z * 8 - y * 4);
  yy = softFloor(yy, -0.7, 0.5, 0.3);
  return [x * w * 1.06 * lump, yy * 1.02, z * w * 0.98 * lump];
}

function berryTexture() {
  const rand = rng(21);
  return canvasTexture(1024, 512, (g, W, H) => {
    const grad = g.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#ffe3cf');
    grad.addColorStop(0.13, '#ffb3a0');
    grad.addColorStop(0.26, '#ff4b57');
    grad.addColorStop(0.6, '#e8192f');
    grad.addColorStop(1, '#c10f27');
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 300; i++) {
      const x = rand() * W, y = H * 0.2 + rand() * H * 0.8, r = 10 + rand() * 40;
      const rg = g.createRadialGradient(x, y, 0, x, y, r);
      const c = rand() < 0.5 ? '255,110,110' : '160,0,25';
      rg.addColorStop(0, `rgba(${c},0.18)`);
      rg.addColorStop(1, `rgba(${c},0)`);
      g.fillStyle = rg;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    drawFace(g, W * 0.25, H * 0.56, 0.38, { eye: '#3b0e10', blush: 'rgba(255,190,200,0.55)' });
  });
}

function leafGeometry(L = 0.62) {
  const g = new THREE.PlaneGeometry(1, 1, 10, 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = p.getX(i) + 0.5, side = p.getY(i);
    const w = 0.13 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.05)), 0.75) * (1 - 0.45 * t) + 0.01;
    const X = t * L;
    p.setXYZ(i, X, 0.03 - 0.62 * X * X + Math.abs(side) * 0.05, side * 2 * w);
  }
  g.computeVertexNormals();
  return g;
}

export class StrawberryToy extends BaseToy {
  static meta = {
    id: 'berry',
    name: '草莓',
    tag: '挤压爆汁',
    tip: '软软地捏会凹下去；捏到七八成力会喷果汁，捏到底会挤出果酱。',
  };

  constructor(ctx) {
    super(ctx);
    const geo = shapedSphere(96, 72, berryShape);
    this.bottomY = minY(geo);
    this.ellipsoid.center.set(0, 0.05, 0);
    this.ellipsoid.radii.set(0.98, 0.86, 0.92);
    this.squishProfile = { base: 200, range: 520, q: 2.2, lfo: 26, gain: 0.7 };
    this.wobble = { k: 50, d: 3.6, kSq: 80, dSq: 5, amp: 0.9 };

    // 籽：用斐波那契螺旋均匀撒在表面上
    const seedDirs = [];
    const N = 130;
    for (let i = 0; i < N; i++) {
      const y = 0.62 - (i / (N - 1)) * 1.55;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const a = i * 2.39996;
      seedDirs.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
    }
    const seedPts = seedDirs.map((d) => new THREE.Vector3(...berryShape(d.x, d.y, d.z)).multiplyScalar(0.995));
    const topY = berryShape(0, 1, 0)[1];
    this.topIdx = seedPts.length;
    const extra = [...seedPts, new THREE.Vector3(0, topY, 0)];

    this.body = new DeformableBody(geo, {
      kernel: { compress: 0.55, bulge: 0.45, lateralSigma: 0.36, dent: 0.14, zPush: 0.5 },
      spring: { pressStiffness: 140, releaseStiffness: 18, pressDamping: 15, releaseDamping: 5.5 },
      extraPoints: extra,
      floorY: this.bottomY,
    });
    this.seedVert = seedPts.map((p) => this.body.nearestVertex(p));

    const mat = new THREE.MeshPhysicalMaterial({
      map: berryTexture(), bumpMap: noiseBump(9, { blobs: 900, grain: 4000, rMax: 5 }), bumpScale: 0.9,
      roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.18, sheen: 0.4, sheenColor: new THREE.Color('#ff9aa0'),
    });
    patchSurface(mat, { squeezeTint: { color: '#a5001c', amount: 0.35 } });
    this.mesh = this.shadowed(new THREE.Mesh(geo, mat));
    this.group.add(this.mesh);

    // 籽
    const seedGeo = new THREE.SphereGeometry(1, 8, 6);
    seedGeo.scale(0.5, 0.95, 0.35);
    this.seeds = new THREE.InstancedMesh(seedGeo, new THREE.MeshPhysicalMaterial({ color: '#ffd95a', roughness: 0.3, clearcoat: 0.6 }), N);
    this.seeds.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.seeds);

    // 叶子 + 果柄
    this.crown = new THREE.Group();
    const leafMat = new THREE.MeshStandardMaterial({ color: '#3da34a', roughness: 0.55, side: THREE.DoubleSide });
    const lg = leafGeometry();
    for (let i = 0; i < 7; i++) {
      const leaf = this.shadowed(new THREE.Mesh(lg, leafMat));
      leaf.rotation.y = (i / 7) * Math.PI * 2 + 0.3;
      leaf.scale.setScalar(0.9 + (i % 3) * 0.12);
      this.crown.add(leaf);
    }
    const stem = this.shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.06, 0.34, 10), new THREE.MeshStandardMaterial({ color: '#2f7d37', roughness: 0.6 })));
    stem.position.set(0.02, 0.17, 0);
    stem.rotation.z = -0.25;
    this.crown.add(stem);
    this.crown.position.y = topY - 0.02;
    this.crownBase = this.crown.position.clone();
    this.group.add(this.crown);

    // 果汁（细小、飞得远）+ 果酱（浓稠、顺着往下流）
    const juiceMat = new THREE.MeshPhysicalMaterial({ color: '#f0142e', roughness: 0.05, clearcoat: 1, transparent: true, opacity: 0.85, emissive: new THREE.Color('#4a0008') });
    this.juice = this.addParticles({
      max: 220, geometry: new THREE.SphereGeometry(1, 10, 8), material: juiceMat,
      gravity: 6.5, drag: 0.6, stretch: 0.45, splatScale: 2.6, life: 40,
      onLand: () => { if (Math.random() < 0.25) this.sfx.plop(0.25); },
    });
    const jamMat = new THREE.MeshPhysicalMaterial({ color: '#b5061f', roughness: 0.12, clearcoat: 1, emissive: new THREE.Color('#3a0006'), sheen: 0.5, sheenColor: new THREE.Color('#ff6070') });
    this.jam = this.addParticles({
      max: 160, geometry: new THREE.SphereGeometry(1, 14, 10), material: jamMat,
      gravity: 4, drag: 1.5, stretch: 0.3, splatScale: 2.1, life: 60, bodyFriction: 0.92,
      onLand: () => { if (Math.random() < 0.4) this.sfx.plop(0.35); },
    });
    this.squirts = 0;
    this.cooldown = 0;
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._v = new THREE.Vector3();
    this._n = new THREE.Vector3();
    this._s = new THREE.Vector3(0.035, 0.035, 0.035);
    this._writeSeeds();
  }

  get stateText() {
    return this.squirts ? `已经喷了 ${this.squirts} 次果汁` : '';
  }

  onStress(intensity, _crisp, strength) {
    if (Math.random() < 0.35) this.sfx.plop(0.15 + intensity * 0.2);
    if (strength > 0.55 && this.cooldown <= 0) {
      const p = this.pickPinch();
      if (!p) return;
      this.cooldown = 0.16;
      this.squirts++;
      const amt = Math.min(1, (strength - 0.5) * 2);
      this.sfx.squirt(0.4 + amt * 0.6);
      const contacts = this.contactPoints(p);
      for (const c of contacts) {
        const wp = this.toWorld(c);
        const n = this.normalAt(c);
        const cnt = 6 + Math.round(amt * 12);
        for (let i = 0; i < cnt; i++) {
          const v = n.clone().multiplyScalar(1.2 + Math.random() * 2.6 * (0.5 + amt))
            .add(new THREE.Vector3((Math.random() - 0.5) * 1.6, 1.2 + Math.random() * 2.2, 0.4 + Math.random() * 1.2));
          this.juice.emit(wp, v, 0.02 + Math.random() * 0.035);
        }
        if (strength > 0.82) {
          this.jam.opts.body = this.worldBody(1.02);
          for (let i = 0; i < 4 + Math.round(amt * 5); i++) {
            const v = n.clone().multiplyScalar(0.4 + Math.random() * 0.8).add(new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.2, 0.3));
            this.jam.emit(wp.clone().addScaledVector(n, 0.04), v, 0.05 + Math.random() * 0.06);
          }
        }
      }
    }
  }

  onRelease(peak, crumbs) {
    this.kick(peak);
    this.sfx.rebound(Math.min(1, peak), 0);
  }

  updateToy(dt) {
    this.cooldown -= dt;
    this.body.update(dt, this.pinches);
    if (!this.body.sleeping || this._seedsDirty) this._writeSeeds();
    this.body.extraPos(this.topIdx, this._v);
    this.crown.position.copy(this._v).y -= 0.02;
    const s = this.maxStrength;
    this.crown.rotation.z = Math.sin(this.time * 2.2) * 0.02 * (1 + s * 3) + this.wob.rz * 0.1;
  }

  _writeSeeds() {
    const nA = this.body.geo.attributes.normal.array;
    for (let k = 0; k < this.seedVert.length; k++) {
      const vi = this.seedVert[k];
      this._n.set(nA[vi * 3], nA[vi * 3 + 1], nA[vi * 3 + 2]);
      this.body.extraPos(k, this._v).addScaledVector(this._n, -0.006);
      this._q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), this._n);
      this._m.compose(this._v, this._q, this._s);
      this.seeds.setMatrixAt(k, this._m);
    }
    this.seeds.instanceMatrix.needsUpdate = true;
    this._seedsDirty = false;
  }

  resetToy() {
    this.body.reset();
    this.squirts = 0;
    this._seedsDirty = true;
    this._writeSeeds();
  }
}
