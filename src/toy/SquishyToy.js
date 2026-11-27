// 3D 脆皮捏捏：外层是带裂纹的薄脆壳，里面是有弹性的软芯。
// 形变方式：CPU 逐顶点计算“捏合目标偏移”，再用每个顶点独立的弹簧追随目标，
// 从而得到局部挤压、鼓包、慢回弹和轻微晃动；裂纹在着色器里按“静止空间坐标”绘制，
// 会随着形变一起被拉伸。
import * as THREE from 'three';
import { TOY } from '../config.js';
import { createCrustTextures } from './crustTexture.js';

const tmp = new THREE.Vector3();

function softFloor(y) {
  // 让底部平滑地变平，像放在桌面上的面团
  const start = -0.45;
  const t = Math.max(0, start - y);
  return y + 0.6 * (t * t) / (2 * 0.55);
}

export class SquishyToy {
  constructor(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);

    const geo = new THREE.SphereGeometry(TOY.radius, TOY.widthSegments, TOY.heightSegments);
    const pos = geo.attributes.position;
    const n = pos.count;
    this.count = n;

    // 静止形状
    const [sx, sy, sz] = TOY.scale;
    this.rest = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      // 顶部稍微更鼓一点
      const dome = 1 + 0.06 * Math.max(0, y) * Math.max(0, y);
      x *= sx * dome; z *= sz * dome;
      y = softFloor(y) * sy;
      this.rest[i * 3] = x; this.rest[i * 3 + 1] = y; this.rest[i * 3 + 2] = z;
      pos.setXYZ(i, x, y, z);
    }
    this.bottomY = Infinity;
    for (let i = 0; i < n; i++) this.bottomY = Math.min(this.bottomY, this.rest[i * 3 + 1]);

    geo.setAttribute('restPos', new THREE.BufferAttribute(this.rest.slice(), 3));
    this.squeezeAttr = new THREE.BufferAttribute(new Float32Array(n), 1);
    this.squeezeAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('squeeze', this.squeezeAttr);
    pos.setUsage(THREE.DynamicDrawUsage);
    geo.computeVertexNormals();
    this.geo = geo;

    // 接缝/极点处位置重合的顶点 → 法线需要合并，否则会出现一条缝
    const keyMap = new Map();
    for (let i = 0; i < n; i++) {
      const k = `${this.rest[i * 3].toFixed(4)},${this.rest[i * 3 + 1].toFixed(4)},${this.rest[i * 3 + 2].toFixed(4)}`;
      if (!keyMap.has(k)) keyMap.set(k, []);
      keyMap.get(k).push(i);
    }
    this.seams = [...keyMap.values()].filter((g) => g.length > 1);

    // 弹簧状态
    this.offset = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.target = new Float32Array(n * 3);
    this.kVar = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      // 顶部更软更“拖”；刚度在空间上平滑变化（不能逐顶点随机，否则相邻顶点相位不同会起毛刺），
      // 让回弹从下往上、从一侧到另一侧有层次地晃
      const x = this.rest[i * 3], y = this.rest[i * 3 + 1], z = this.rest[i * 3 + 2];
      const h = (y + 1) / 2;
      this.kVar[i] = (1.1 - 0.4 * h) * (1 + 0.12 * Math.sin(2.1 * x + 1.3 * z + 0.7));
    }

    // 材质
    const { map, bump } = createCrustTextures({ faceU: 0.25 });
    this.material = new THREE.MeshPhysicalMaterial({
      map,
      bumpMap: bump,
      bumpScale: 2.4,
      roughness: 0.58,
      metalness: 0,
      clearcoat: 0.4,
      clearcoatRoughness: 0.35,
      sheen: 0.25,
      sheenRoughness: 0.6,
      sheenColor: new THREE.Color('#ffd9a0'),
    });
    this.crackUniform = { value: Array.from({ length: TOY.maxCracks }, () => new THREE.Vector4(0, 0, 0, 0)) };
    this._patchMaterial();

    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.group.add(this.mesh);

    // 整体晃动（简单的二阶弹簧）
    this.wob = { rz: 0, vrz: 0, rx: 0, vrx: 0, sq: 0, vsq: 0 };
    this.pinch = { active: false, strength: 0, center: new THREE.Vector3(), axis: new THREE.Vector3(1, 0, 0) };
    this.cracks = []; // {pos: Vector3, life}
    this.time = 0;
    this.prevStrength = 0;
  }

  _patchMaterial() {
    const uniforms = this.crackUniform;
    this.material.onBeforeCompile = (shader) => {
      shader.uniforms.uCracks = uniforms;
      shader.uniforms.uInner = { value: new THREE.Color('#fff1cf') };
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute vec3 restPos;
          attribute float squeeze;
          varying vec3 vRest;
          varying float vSqueeze;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vRest = restPos;
          vSqueeze = squeeze;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          #define MAX_CRACKS ${TOY.maxCracks}
          uniform vec4 uCracks[MAX_CRACKS];
          uniform vec3 uInner;
          varying vec3 vRest;
          varying float vSqueeze;
          vec3 hash33(vec3 p){
            p = fract(p * vec3(0.1031, 0.1030, 0.0973));
            p += dot(p, p.yxz + 33.33);
            return fract((p.xxy + p.yxx) * p.zyx);
          }
          // Voronoi 边界距离（F2 - F1），用于生成碎裂纹路
          float vEdge(vec3 p){
            vec3 i = floor(p); vec3 f = fract(p);
            float d1 = 8.0, d2 = 8.0;
            for (int z=-1; z<=1; z++) for (int y=-1; y<=1; y++) for (int x=-1; x<=1; x++){
              vec3 g = vec3(float(x), float(y), float(z));
              vec3 o = hash33(i + g);
              vec3 r = g + o - f;
              float d = dot(r, r);
              if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
            }
            return sqrt(d2) - sqrt(d1);
          }`,
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          float crackLine = 0.0;
          {
            float ck = 0.0;
            for (int i = 0; i < MAX_CRACKS; i++) {
              vec4 c = uCracks[i];
              if (c.w > 0.002) {
                float d = distance(vRest, c.xyz);
                float r = 0.12 + 0.24 * c.w;
                ck += c.w * (1.0 - smoothstep(r * 0.45, r, d));
              }
            }
            ck = clamp(ck, 0.0, 1.0);
            if (ck > 0.01) {
              vec3 p = vRest * 5.2;
              float e = vEdge(p) + vEdge(p * 2.7) * 0.18;
              float w = 0.03 + 0.06 * ck;
              float line = 1.0 - smoothstep(0.0, w, e);
              float rim = 1.0 - smoothstep(w, w * 2.6, e);
              diffuseColor.rgb *= 1.0 - 0.45 * rim * ck;          // 裂缝边缘的焦色
              diffuseColor.rgb = mix(diffuseColor.rgb, uInner, line * ck * 0.9); // 露出的软芯
              crackLine = line * ck;
            }
            // 被拉伸的地方颜色变浅
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.1 + vec3(0.05, 0.045, 0.03), clamp(vSqueeze, 0.0, 1.0) * 0.55);
          }`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, 0.9, crackLine);`,
        );
    };
  }

  /** 设置捏合输入（物体空间） */
  setPinch({ active, strength, center, axis }) {
    const p = this.pinch;
    p.active = active;
    p.strength = active ? strength : 0;
    if (center) p.center.copy(center);
    if (axis && axis.lengthSq() > 1e-6) p.axis.copy(axis).normalize();
  }

  /** 在捏合区域附近添加一个裂纹，返回其位置 */
  addCrack(intensity = 0.6) {
    const { center, axis } = this.pinch;
    // 在捏合影响区域里挑一个靠前的顶点
    let best = -1;
    for (let tries = 0; tries < 40; tries++) {
      const i = (Math.random() * this.count) | 0;
      const rx = this.rest[i * 3], ry = this.rest[i * 3 + 1], rz = this.rest[i * 3 + 2];
      if (rz < 0.25 && tries < 30) continue; // 优先放在朝向镜头的一面
      tmp.set(rx - center.x, ry - center.y, rz - center.z);
      const proj = tmp.dot(axis);
      tmp.addScaledVector(axis, -proj);
      tmp.z = 0;
      if (tmp.length() < TOY.lateralSigma * 0.9) { best = i; break; }
      if (best < 0) best = i;
    }
    if (best < 0) return null;
    const pos = new THREE.Vector3(this.rest[best * 3], this.rest[best * 3 + 1], this.rest[best * 3 + 2]);
    // 和已有裂纹很近就合并加深
    const near = this.cracks.find((c) => c.pos.distanceTo(pos) < 0.22);
    if (near) {
      near.life = Math.min(1, near.life + intensity * 0.5);
    } else {
      if (this.cracks.length >= TOY.maxCracks) {
        this.cracks.sort((a, b) => a.life - b.life);
        this.cracks.shift();
      }
      this.cracks.push({ pos, life: Math.min(1, 0.35 + intensity * 0.65) });
    }
    return pos;
  }

  reset() {
    this.offset.fill(0);
    this.vel.fill(0);
    this.cracks = [];
    Object.assign(this.wob, { rz: 0, vrz: 0, rx: 0, vrx: 0, sq: 0, vsq: 0 });
    this.wob.vsq = 2.2; // 小小地蹦一下
  }

  /** 全局轻推一下（比如松手的瞬间） */
  kick(amount) {
    const ax = this.pinch.axis;
    this.wob.vrz += (Math.random() - 0.5) * 1.2 * amount + ax.y * amount * 0.6;
    this.wob.vrx += (Math.random() - 0.5) * 0.8 * amount;
    this.wob.vsq -= amount * 2.6;
  }

  _computeTargets() {
    const { center: c, axis: a } = this.pinch;
    const s = this.pinch.strength;
    const T = this.target;
    const R = this.rest;
    if (s < 1e-4) { T.fill(0); return; }
    const sig2 = TOY.lateralSigma * TOY.lateralSigma;
    const sigB = TOY.lateralSigma * 1.9;
    const sigD2 = (TOY.lateralSigma * 0.38) ** 2;
    const comp = TOY.compress * s;
    const bulge = TOY.bulge * s;
    const dent = TOY.dentDepth * s;
    const ax = a.x, ay = a.y, az = a.z;
    for (let i = 0, j = 0; i < this.count; i++, j += 3) {
      const dx = R[j] - c.x, dy = R[j + 1] - c.y, dz = R[j + 2] - c.z;
      const p = dx * ax + dy * ay + dz * az;
      const lx = dx - p * ax, ly = dy - p * ay, lz = dz - p * az;
      // 横向距离只看屏幕平面（x/y）：手指像指腹一样把前后一整片都捏住
      const lat2 = lx * lx + ly * ly;
      const lat = Math.sqrt(lat2) + 1e-6;
      const w = Math.exp(-lat2 / sig2);
      // 1) 沿捏合轴向中间挤
      let along = -p * comp * w;
      // 2) 指尖压出的小窝
      const wd = Math.exp(-lat2 / sigD2);
      along -= Math.sign(p) * dent * wd * Math.min(1, Math.abs(p) * 2.5);
      // 3) 被挤出去的部分向四周鼓起（体积大致守恒）：平面内沿横向，同时朝前后鼓
      const xb = lat / sigB;
      const pb = p / 1.1;
      const bulgeAmt = bulge * 2.72 * xb * xb * Math.exp(-xb * xb) * Math.exp(-pb * pb);
      const inv = bulgeAmt / lat;
      const zPush = bulge * 0.45 * w * Math.exp(-pb * pb) * Math.sign(dz) * Math.min(1, Math.abs(dz) * 1.5);
      // 底部贴着桌面，不往下鼓
      const floorK = R[j + 1] < this.bottomY + 0.15 ? 0.2 : 1;
      T[j] = (along * ax + lx * inv) * floorK + along * ax * (1 - floorK);
      T[j + 1] = (along * ay + ly * inv) * floorK;
      T[j + 2] = (along * az + zPush) * floorK + along * az * (1 - floorK);
    }
  }

  update(dt) {
    dt = Math.min(dt, 1 / 30);
    this.time += dt;
    const s = this.pinch.strength;
    const pressing = s >= this.prevStrength - 0.002 && s > 0.01;
    this.prevStrength = s;
    this._computeTargets();

    const k0 = pressing ? TOY.pressStiffness : TOY.releaseStiffness;
    const c0 = pressing ? TOY.damping * 2.2 : TOY.releaseDamping;
    const O = this.offset, V = this.vel, T = this.target;
    const steps = 2;
    const h = dt / steps;
    let energy = 0;
    for (let st = 0; st < steps; st++) {
      for (let i = 0, j = 0; i < this.count; i++, j += 3) {
        const k = k0 * this.kVar[i];
        const c = c0 * Math.sqrt(this.kVar[i]);
        for (let a = 0; a < 3; a++) {
          const idx = j + a;
          V[idx] += ((T[idx] - O[idx]) * k - V[idx] * c) * h;
          O[idx] += V[idx] * h;
        }
      }
    }

    // 整体晃动弹簧
    const wb = this.wob;
    const spring = (x, v, k, d) => v + (-x * k - v * d) * dt;
    wb.vrz = spring(wb.rz, wb.vrz, 60, 3.2); wb.rz += wb.vrz * dt;
    wb.vrx = spring(wb.rx, wb.vrx, 55, 3.2); wb.rx += wb.vrx * dt;
    wb.vsq = spring(wb.sq, wb.vsq, 90, 4.5); wb.sq += wb.vsq * dt;
    const breathe = Math.sin(this.time * 1.6) * 0.008;
    const sq = wb.sq + breathe;
    this.group.rotation.set(wb.rx * 0.12, 0, wb.rz * 0.12);
    this.group.scale.set(1 - sq * 0.5, 1 + sq, 1 - sq * 0.5);
    // 以底部为支点缩放，保持贴着桌面
    this.group.position.y = this.bottomY * -(this.group.scale.y - 1);

    // 写回几何体
    const pos = this.geo.attributes.position.array;
    const sqz = this.squeezeAttr.array;
    const R = this.rest;
    for (let i = 0, j = 0; i < this.count; i++, j += 3) {
      const ox = O[j], oy = O[j + 1], oz = O[j + 2];
      pos[j] = R[j] + ox; pos[j + 1] = R[j + 1] + oy; pos[j + 2] = R[j + 2] + oz;
      const m = ox * ox + oy * oy + oz * oz;
      energy += m;
      sqz[i] = Math.min(1, Math.sqrt(m) * 3.2);
    }
    this.geo.attributes.position.needsUpdate = true;
    this.squeezeAttr.needsUpdate = true;
    this._updateNormals();

    // 裂纹慢慢“愈合”
    for (const c of this.cracks) c.life -= dt / TOY.crackFadeSeconds;
    this.cracks = this.cracks.filter((c) => c.life > 0);
    const u = this.crackUniform.value;
    for (let i = 0; i < TOY.maxCracks; i++) {
      const c = this.cracks[i];
      if (c) u[i].set(c.pos.x, c.pos.y, c.pos.z, Math.min(1, c.life * 1.4));
      else u[i].set(0, 0, 0, 0);
    }
    return { energy: Math.sqrt(energy / this.count) };
  }

  _updateNormals() {
    this.geo.computeVertexNormals();
    const nArr = this.geo.attributes.normal.array;
    for (const g of this.seams) {
      let x = 0, y = 0, z = 0;
      for (const i of g) { x += nArr[i * 3]; y += nArr[i * 3 + 1]; z += nArr[i * 3 + 2]; }
      const l = Math.hypot(x, y, z) || 1;
      x /= l; y /= l; z /= l;
      for (const i of g) { nArr[i * 3] = x; nArr[i * 3 + 1] = y; nArr[i * 3 + 2] = z; }
    }
  }

  /** 直线 center + t*axis 与玩具（椭球近似）的两个交点参数 t1 < t2；不相交返回 null */
  chordAlong(center, axis) {
    const [sx, sy, sz] = TOY.scale;
    const syEff = sy * 0.92;
    const ax = axis.x / sx, ay = axis.y / syEff, az = axis.z / sz;
    const cx = center.x / sx, cy = (center.y - 0.06) / syEff, cz = center.z / sz;
    const A = ax * ax + ay * ay + az * az;
    const B = 2 * (ax * cx + ay * cy + az * cz);
    const C = cx * cx + cy * cy + cz * cz - 1;
    const disc = B * B - 4 * A * C;
    if (disc <= 1e-4) return null;
    const q = Math.sqrt(disc);
    return { t1: (-B - q) / (2 * A), t2: (-B + q) / (2 * A) };
  }
}
