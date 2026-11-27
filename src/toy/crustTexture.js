// 用 Canvas 程序化生成脆皮外壳的颜色贴图（含可爱表情）和凹凸贴图。
// 想换外观：改这里的配色 / 表情，或替换为自己的贴图即可。
import * as THREE from 'three';

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// 在水平方向可无缝平铺地画（球面 UV 的左右边界相接）
function wrapDraw(ctx, W, x, r, fn) {
  fn(x);
  if (x - r < 0) fn(x + W);
  if (x + r > W) fn(x - W);
}

export function createCrustTextures({ faceU = 0.25, palette } = {}) {
  const P = {
    top: '#9a4a16',
    upper: '#c26a26',
    mid: '#df9640',
    low: '#efc074',
    toast: 'rgba(130,62,18,',
    ...palette,
  };
  const W = 2048, H = 1024;
  const rand = rng(20261127);

  // ---------- 颜色贴图 ----------
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0.0, P.top);
  grad.addColorStop(0.22, P.upper);
  grad.addColorStop(0.5, P.mid);
  grad.addColorStop(0.75, P.low);
  grad.addColorStop(1.0, '#e9b86e');
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);

  // 烘烤色斑（集中在顶部）
  for (let i = 0; i < 260; i++) {
    const y = Math.pow(rand(), 1.6) * H * 0.75;
    const x = rand() * W;
    const r = 20 + rand() * 90 * (1 - y / H);
    const a = 0.08 + rand() * 0.22 * (1 - y / H);
    wrapDraw(g, W, x, r, (xx) => {
      const rg = g.createRadialGradient(xx, y, 0, xx, y, r);
      rg.addColorStop(0, P.toast + a + ')');
      rg.addColorStop(1, P.toast + '0)');
      g.fillStyle = rg;
      g.beginPath();
      g.ellipse(xx, y, r * 1.4, r, 0, 0, Math.PI * 2);
      g.fill();
    });
  }
  // 细碎的面包屑纹理
  for (let i = 0; i < 9000; i++) {
    const x = rand() * W, y = rand() * H;
    const dark = rand() < 0.55;
    g.fillStyle = dark
      ? `rgba(120,60,20,${0.05 + rand() * 0.12})`
      : `rgba(255,240,200,${0.06 + rand() * 0.16})`;
    const s = 1 + rand() * 3;
    g.fillRect(x, y, s, s * (0.6 + rand()));
  }
  // 糖霜颗粒（亮点）
  for (let i = 0; i < 1600; i++) {
    const x = rand() * W, y = rand() * H * 0.8;
    g.fillStyle = `rgba(255,252,240,${0.35 + rand() * 0.5})`;
    const s = 1 + rand() * 2.2;
    g.fillRect(x, y, s, s);
  }

  // ---------- 表情 ----------
  const fx = faceU * W;
  const fy = H * 0.5;
  const eyeDX = 92, eyeY = fy - 6;
  // 腮红
  for (const sx of [-1, 1]) {
    const bx = fx + sx * 150, by = fy + 52;
    const rg = g.createRadialGradient(bx, by, 0, bx, by, 64);
    rg.addColorStop(0, 'rgba(255,120,130,0.55)');
    rg.addColorStop(1, 'rgba(255,120,130,0)');
    g.fillStyle = rg;
    g.beginPath();
    g.ellipse(bx, by, 70, 44, 0, 0, Math.PI * 2);
    g.fill();
  }
  // 眼睛
  for (const sx of [-1, 1]) {
    const ex = fx + sx * eyeDX;
    g.fillStyle = '#3a2216';
    g.beginPath();
    g.ellipse(ex, eyeY, 24, 31, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.95)';
    g.beginPath();
    g.ellipse(ex - 8, eyeY - 11, 8.5, 10, 0, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.arc(ex + 8, eyeY + 10, 4, 0, Math.PI * 2);
    g.fill();
  }
  // 小嘴巴（ω）
  g.strokeStyle = '#3a2216';
  g.lineWidth = 7;
  g.lineCap = 'round';
  g.beginPath();
  g.arc(fx - 15, fy + 36, 15, Math.PI * 0.05, Math.PI * 0.95);
  g.stroke();
  g.beginPath();
  g.arc(fx + 15, fy + 36, 15, Math.PI * 0.05, Math.PI * 0.95);
  g.stroke();

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = 8;

  // ---------- 凹凸贴图（脆皮的细孔与颗粒） ----------
  const BW = 1024, BH = 512;
  const b = document.createElement('canvas');
  b.width = BW; b.height = BH;
  const bg = b.getContext('2d');
  bg.fillStyle = '#808080';
  bg.fillRect(0, 0, BW, BH);
  for (let i = 0; i < 2400; i++) {
    const x = rand() * BW, y = rand() * BH;
    const r = 1.5 + rand() * 7;
    const v = rand() < 0.5 ? 40 + rand() * 50 : 170 + rand() * 70;
    wrapDraw(bg, BW, x, r, (xx) => {
      const rg = bg.createRadialGradient(xx, y, 0, xx, y, r);
      rg.addColorStop(0, `rgba(${v},${v},${v},0.55)`);
      rg.addColorStop(1, `rgba(${v},${v},${v},0)`);
      bg.fillStyle = rg;
      bg.beginPath();
      bg.arc(xx, y, r, 0, Math.PI * 2);
      bg.fill();
    });
  }
  for (let i = 0; i < 14000; i++) {
    const v = Math.floor(90 + rand() * 90);
    bg.fillStyle = `rgba(${v},${v},${v},0.5)`;
    bg.fillRect(rand() * BW, rand() * BH, 1.3, 1.3);
  }
  // 表情区域更平滑
  const fbx = faceU * BW, fby = BH * 0.52;
  const smooth = bg.createRadialGradient(fbx, fby, 0, fbx, fby, 140);
  smooth.addColorStop(0, 'rgba(128,128,128,0.85)');
  smooth.addColorStop(1, 'rgba(128,128,128,0)');
  bg.fillStyle = smooth;
  bg.fillRect(fbx - 160, fby - 160, 320, 320);

  const bump = new THREE.CanvasTexture(b);
  bump.wrapS = THREE.RepeatWrapping;
  return { map, bump };
}
