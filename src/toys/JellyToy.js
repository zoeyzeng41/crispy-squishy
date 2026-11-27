// 透明果冻：半透明的白桃果冻，里面有果粒和小气泡。
// 弹簧阻尼很小 → 捏完会 Q 弹地晃好几下；内部果粒/气泡挂在附加点上，跟着一起晃。
// 用力挤会从顶部溅出果汁，气泡偶尔“啵”地上浮。
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { BaseToy } from './core/BaseToy.js';
import { DeformableBody } from './core/DeformableBody.js';
import { patchSurface } from './core/surfaceShader.js';
import { shapedSphere, minY, rng } from './core/geometry.js';

function jellyShape(x, y, z) {
  const e = 3.2;
  const d = Math.pow(Math.abs(x) ** e + Math.abs(y) ** e + Math.abs(z) ** e, 1 / e);
  const px = x / d, py = y / d, pz = z / d;
  const taper = 1 - 0.1 * py;
  return [px * 1.02 * taper, py * 0.78, pz * 0.98 * taper];
}

export class JellyToy extends BaseToy {
  static meta = {
    id: 'jelly',
    name: '透明果冻',
    tag: 'Q弹晃晃',
    tip: '捏完松手看它晃！用力挤会溅出果汁，里面的果粒和气泡也会跟着晃。',
  };

  constructor(ctx) {
    super(ctx);
    const geo = shapedSphere(72, 56, jellyShape);
    this.bottomY = minY(geo);
    this.ellipsoid.center.set(0, -0.02, 0);
    this.ellipsoid.radii.set(1.08, 0.8, 1.04);
    this.squishProfile = { base: 380, range: 700, q: 3, lfo: 30, gain: 0.6 };
    this.wobble = { k: 45, d: 1.4, kSq: 70, dSq: 1.8, amp: 1.8 };

    // 内部物件：果粒 + 气泡（作为附加点参与形变）
    const rand = rng(55);
    this.items = [];
    const fruitMat = new THREE.MeshPhysicalMaterial({ color: '#ffb36b', roughness: 0.35, clearcoat: 0.6, sheen: 0.5, sheenColor: new THREE.Color('#fff0c0') });
    const berryMat = new THREE.MeshPhysicalMaterial({ color: '#e0284a', roughness: 0.25, clearcoat: 0.8 });
    const bubbleMat = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.05, transparent: true, opacity: 0.45, clearcoat: 1, depthWrite: false });
    const cube = new RoundedBoxGeometry(0.3, 0.3, 0.3, 3, 0.07);
    const sph = new THREE.SphereGeometry(1, 14, 10);
    const pts = [];
    const place = (mesh, p, spin) => {
      this.items.push({ mesh, base: p.clone(), spin, phase: rand() * 6 });
      pts.push(p);
      this.group.add(mesh);
    };
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(cube, fruitMat);
      m.rotation.set(rand() * 3, rand() * 3, rand() * 3);
      m.scale.setScalar(0.7 + rand() * 0.5);
      place(m, new THREE.Vector3((rand() - 0.5) * 1.1, -0.35 + rand() * 0.6, (rand() - 0.5) * 1.0), 0.3);
    }
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(sph, berryMat);
      m.scale.setScalar(0.1 + rand() * 0.04);
      place(m, new THREE.Vector3((rand() - 0.5) * 1.2, -0.3 + rand() * 0.5, (rand() - 0.5) * 1.0), 0.1);
    }
    this.bubbleStart = this.items.length;
    for (let i = 0; i < 28; i++) {
      const m = new THREE.Mesh(sph, bubbleMat);
      m.scale.setScalar(0.02 + rand() * 0.045);
      place(m, new THREE.Vector3((rand() - 0.5) * 1.5, -0.5 + rand() * 1.0, (rand() - 0.5) * 1.4), 0);
    }

    this.body = new DeformableBody(geo, {
      kernel: { compress: 0.5, bulge: 0.5, lateralSigma: 0.45, dent: 0.1, zPush: 0.5 },
      spring: { pressStiffness: 130, releaseStiffness: 60, pressDamping: 12, releaseDamping: 2.0 },
      extraPoints: pts,
      floorY: this.bottomY,
      stiffnessField: (x, y, z) => (1.05 - 0.25 * (y + 0.8)) * (1 + 0.15 * Math.sin(3 * x + 2 * z)),
    });

    // 双层渲染：先画背面再画正面，看起来更有体积感
    const mk = (side, opacity, order) => {
      const m = new THREE.MeshPhysicalMaterial({
        color: '#ff7fa6', roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.03,
        transparent: true, opacity, side, depthWrite: false, sheen: 0.3, sheenColor: new THREE.Color('#ffffff'),
      });
      patchSurface(m, { fresnel: { color: '#ffd6e2', power: 2.2, strength: 0.5, alpha: 0.4 }, squeezeTint: { color: '#ff5f8c', amount: 0.35 } });
      const mesh = new THREE.Mesh(geo, m);
      mesh.renderOrder = order;
      return mesh;
    };
    this.back = mk(THREE.BackSide, 0.32, 1);
    this.front = mk(THREE.FrontSide, 0.38, 2);
    this.front.castShadow = true;
    this.group.add(this.back, this.front);

    this.splash = this.addParticles({
      max: 200, geometry: new THREE.SphereGeometry(1, 10, 8),
      material: new THREE.MeshPhysicalMaterial({ color: '#ff8fae', roughness: 0.03, clearcoat: 1, transparent: true, opacity: 0.6, depthWrite: false }),
      gravity: 6.5, drag: 0.5, stretch: 0.45, splatScale: 2.4, life: 25,
      onLand: () => { if (Math.random() < 0.25) this.sfx.plop(0.2); },
    });
    this.cooldown = 0;
    this.bubbleRise = new Float32Array(this.items.length);
    this._v = new THREE.Vector3();
  }

  onStress(intensity, _crisp, strength) {
    if (Math.random() < 0.5) this.sfx.bubble(0.3 + intensity * 0.4);
    // 挤压时部分气泡往上冒
    for (let k = this.bubbleStart; k < this.items.length; k++) if (Math.random() < 0.15) this.bubbleRise[k] = 1;
    if (strength > 0.68 && this.cooldown <= 0) {
      this.cooldown = 0.22;
      this.sfx.squirt(0.35 + strength * 0.3);
      const p = this.pickPinch();
      const top = this.toWorld(new THREE.Vector3(p ? p.center.x * 0.6 : 0, 0.75, 0.2));
      const n = 8 + Math.round(strength * 14);
      for (let i = 0; i < n; i++) {
        const v = new THREE.Vector3((Math.random() - 0.5) * 2.4, 2 + Math.random() * 2.5, (Math.random() - 0.2) * 1.6);
        this.splash.emit(top, v, 0.025 + Math.random() * 0.04);
      }
    }
  }

  onRelease(peak) {
    this.kick(peak * 1.2);
    this.sfx.wobble(Math.min(1, 0.4 + peak));
  }

  updateToy(dt) {
    this.cooldown -= dt;
    this.body.update(dt, this.pinches);
    for (let k = 0; k < this.items.length; k++) {
      const it = this.items[k];
      this.body.extraPos(k, this._v);
      if (k >= this.bubbleStart) {
        // 冒泡：短暂上浮再回到原位
        this.bubbleRise[k] = Math.max(0, this.bubbleRise[k] - dt * 0.8);
        this._v.y += Math.sin(this.bubbleRise[k] * Math.PI) * 0.25 + Math.sin(this.time * 1.3 + it.phase) * 0.01;
      } else {
        it.mesh.rotation.y += it.spin * dt * 0.2;
        it.mesh.rotation.x = this.wob.rx * 0.3 + it.phase;
      }
      it.mesh.position.copy(this._v);
    }
  }

  resetToy() {
    this.body.reset();
    this.bubbleRise.fill(0);
  }
}
