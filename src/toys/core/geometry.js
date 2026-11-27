// 几何工具：从球体出发，用形状函数变出各种玩具外形
import * as THREE from 'three';

/**
 * shape(x, y, z, u, v) => [X, Y, Z]，(x,y,z) 是单位球面坐标
 */
export function shapedSphere(widthSeg, heightSeg, shape) {
  const geo = new THREE.SphereGeometry(1, widthSeg, heightSeg);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const r = shape(pos.getX(i), pos.getY(i), pos.getZ(i), uv.getX(i), uv.getY(i));
    pos.setXYZ(i, r[0], r[1], r[2]);
  }
  geo.computeVertexNormals();
  return geo;
}

export function minY(geo) {
  const p = geo.attributes.position;
  let m = Infinity;
  for (let i = 0; i < p.count; i++) m = Math.min(m, p.getY(i));
  return m;
}

/** 底部平滑压平（像放在桌面上的软物） */
export function softFloor(y, start = -0.45, k = 0.6, span = 0.55) {
  const t = Math.max(0, start - y);
  return y + (k * t * t) / (2 * span);
}

export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function canvasTexture(w, h, draw, { srgb = true, repeat = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** 通用的噪点凹凸贴图 */
export function noiseBump(seed, { w = 1024, h = 512, blobs = 2000, grain = 12000, rMin = 1.5, rMax = 7 } = {}) {
  const rand = rng(seed);
  return canvasTexture(w, h, (g) => {
    g.fillStyle = '#808080';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < blobs; i++) {
      const x = rand() * w, y = rand() * h, r = rMin + rand() * (rMax - rMin);
      const v = rand() < 0.5 ? 40 + rand() * 50 : 170 + rand() * 70;
      const rg = g.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, `rgba(${v},${v},${v},0.55)`);
      rg.addColorStop(1, `rgba(${v},${v},${v},0)`);
      g.fillStyle = rg;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    for (let i = 0; i < grain; i++) {
      const v = Math.floor(90 + rand() * 90);
      g.fillStyle = `rgba(${v},${v},${v},0.5)`;
      g.fillRect(rand() * w, rand() * h, 1.3, 1.3);
    }
  }, { srgb: false });
}

/** 在画布上画一个可爱的表情（眼睛 + 腮红 + ω 嘴） */
export function drawFace(g, cx, cy, s = 1, { eye = '#3a2216', blush = 'rgba(255,120,130,0.55)' } = {}) {
  for (const sx of [-1, 1]) {
    const bx = cx + sx * 150 * s, by = cy + 52 * s;
    const rg = g.createRadialGradient(bx, by, 0, bx, by, 64 * s);
    rg.addColorStop(0, blush);
    rg.addColorStop(1, 'rgba(255,120,130,0)');
    g.fillStyle = rg;
    g.beginPath(); g.ellipse(bx, by, 70 * s, 44 * s, 0, 0, Math.PI * 2); g.fill();
  }
  for (const sx of [-1, 1]) {
    const ex = cx + sx * 92 * s, ey = cy - 6 * s;
    g.fillStyle = eye;
    g.beginPath(); g.ellipse(ex, ey, 24 * s, 31 * s, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.95)';
    g.beginPath(); g.ellipse(ex - 8 * s, ey - 11 * s, 8.5 * s, 10 * s, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(ex + 8 * s, ey + 10 * s, 4 * s, 0, Math.PI * 2); g.fill();
  }
  g.strokeStyle = eye;
  g.lineWidth = 7 * s;
  g.lineCap = 'round';
  for (const sx of [-1, 1]) {
    g.beginPath();
    g.arc(cx + sx * 15 * s, cy + 36 * s, 15 * s, Math.PI * 0.05, Math.PI * 0.95);
    g.stroke();
  }
}
