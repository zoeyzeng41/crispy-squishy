// 脆皮小面包：外皮咔嚓碎裂，露出软芯；裂纹会慢慢愈合。
import * as THREE from 'three';
import { BaseToy, CrackSet } from './core/BaseToy.js';
import { DeformableBody } from './core/DeformableBody.js';
import { patchSurface } from './core/surfaceShader.js';
import { shapedSphere, softFloor, minY } from './core/geometry.js';
import { createCrustTextures } from './bunTexture.js';

const SX = 1.18, SY = 0.92, SZ = 1.1;

export class BunToy extends BaseToy {
  static meta = {
    id: 'bun',
    name: '脆皮小面包',
    tag: '咔嚓脆皮',
    tip: '捏一下外皮会咔嚓裂开，露出软软的芯；裂纹会慢慢愈合。',
  };

  constructor(ctx) {
    super(ctx);
    const geo = shapedSphere(112, 80, (x, y, z) => {
      const dome = 1 + 0.06 * Math.max(0, y) ** 2;
      return [x * SX * dome, softFloor(y) * SY, z * SZ * dome];
    });
    this.bottomY = minY(geo);
    this.ellipsoid.center.set(0, 0.06, 0);
    this.ellipsoid.radii.set(SX, SY * 0.92, SZ);
    this.body = new DeformableBody(geo, {
      kernel: { compress: 0.46, bulge: 0.4, lateralSigma: 0.38, dent: 0.1 },
      spring: { pressStiffness: 150, releaseStiffness: 30, pressDamping: 16, releaseDamping: 4.2 },
      floorY: this.bottomY,
    });
    this.cracks = new CrackSet(8, 14);
    const { map, bump } = createCrustTextures({ faceU: 0.25 });
    const mat = new THREE.MeshPhysicalMaterial({
      map, bumpMap: bump, bumpScale: 2.4, roughness: 0.58, clearcoat: 0.4, clearcoatRoughness: 0.35,
      sheen: 0.25, sheenRoughness: 0.6, sheenColor: new THREE.Color('#ffd9a0'),
    });
    patchSurface(mat, {
      cracks: { list: this.cracks.list, inner: '#fff1cf' },
      squeezeTint: { color: '#ffe2a8', amount: 0.3 },
    });
    this.mesh = this.shadowed(new THREE.Mesh(geo, mat));
    this.group.add(this.mesh);
  }

  onStress(intensity, crisp) {
    this.sfx.crunch(intensity, crisp);
    const p = this.pickPinch();
    if (!p) return;
    // 在捏合区域里挑一个靠前的点放裂纹
    const v = p.center.clone().addScaledVector(p.axis, (Math.random() - 0.5) * 1.2);
    v.x += (Math.random() - 0.5) * 0.3; v.y += (Math.random() - 0.5) * 0.4;
    this.cracks.add(this.frontPoint(v.x, v.y), intensity * (0.4 + crisp * 0.6));
  }

  onRelease(peak, crumbs) {
    this.kick(peak);
    this.sfx.rebound(Math.min(1, peak * 1.1), crumbs);
  }

  updateToy(dt) {
    this.body.update(dt, this.pinches);
    this.cracks.update(dt);
  }

  resetToy() {
    this.body.reset();
    this.cracks.clear();
  }
}
