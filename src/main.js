// 入口：把 手势识别 / 指针输入 / 3D 玩具 / 音效 / 界面 串起来。
import * as THREE from 'three';
import { Stage } from './scene/Stage.js';
import { SquishyToy } from './toy/SquishyToy.js';
import { HandTracker, CameraError } from './gesture/HandTracker.js';
import { PinchDetector } from './gesture/PinchDetector.js';
import { PointerPinch } from './input/PointerPinch.js';
import { SoundEngine } from './audio/SoundEngine.js';
import { SoundDirector } from './audio/SoundDirector.js';
import { UI } from './ui/UI.js';
import { GESTURE, AUDIO, TOY } from './config.js';

const ui = new UI();
const canvas = document.getElementById('scene');
const overlay = document.getElementById('overlay');
const octx = overlay.getContext('2d');

// ---------- 3D ----------
let stage, toy;
try {
  stage = new Stage(canvas);
  toy = new SquishyToy(stage.scene);
  stage.placeUnder(toy.bottomY);
  const panel = document.querySelector('.panel');
  const syncLayout = () => {
    document.documentElement.style.setProperty('--panel-h', panel.offsetHeight + 'px');
    stage.resize();
  };
  stage.bottomInset = () => (innerWidth < 720 ? panel.offsetHeight + 70 : 0);
  addEventListener('resize', syncLayout);
  new ResizeObserver(syncLayout).observe(panel);
  syncLayout();
} catch (e) {
  console.error(e);
  ui.setStatus('error');
  ui.toast('你的浏览器无法初始化 WebGL 3D 渲染，请换用新版 Chrome / Edge / Safari / Firefox。', { type: 'error', timeout: 0 });
  throw e;
}

// ---------- 音效 ----------
const sound = new SoundEngine();
sound.volume = AUDIO.masterVolume;
const director = new SoundDirector(sound, toy);
let audioUnlockTried = false;
async function unlockAudio() {
  if (sound.ready) return true;
  const ok = await sound.unlock();
  ui.setSound({ muted: sound.muted, unlocked: ok });
  if (!ok && !audioUnlockTried) {
    ui.toast('浏览器暂时阻止了声音播放，再点一下页面或“声音”按钮试试。', { type: 'warn' });
  }
  audioUnlockTried = true;
  return ok;
}
// 浏览器的自动播放限制：首次用户交互时再启用声音
const firstGesture = () => { if (!sound.muted) unlockAudio(); };
['pointerdown', 'keydown', 'touchend'].forEach((ev) =>
  addEventListener(ev, firstGesture, { capture: true, passive: true }),
);
ui.setSound({ muted: false, unlocked: false });

// ---------- 输入 ----------
const pointer = new PointerPinch(canvas);
const detector = new PinchDetector();
const tracker = new HandTracker(document.getElementById('video'));
let hand = detector.state;
let cameraBusy = false;
let cameraTried = false;
let modelReady = false;
let gestureFailed = false;

tracker.onResult = (lm, t) => { hand = detector.update(lm, t); };
tracker.onError = (err) => {
  gestureFailed = true;
  stopCamera();
  ui.toast(err.message + ' 你可以继续用鼠标/触屏捏。', { type: 'error', actions: [{ label: '重试', onClick: startCamera }] });
};
tracker.onEnded = () => {
  stopCamera();
  ui.toast('摄像头已断开。', { type: 'warn', actions: [{ label: '重新开启', onClick: startCamera }] });
};

async function startCamera() {
  if (cameraBusy || tracker.active) return;
  if (!cameraTried) {
    const ok = await ui.askCameraPermission();
    if (!ok) return;
  }
  cameraTried = true;
  cameraBusy = true;
  gestureFailed = false;
  ui.setCamera(false, true);
  ui.setStatus('requesting');
  // 模型和摄像头并行准备
  const modelP = tracker.loadModel((msg) => modelReady || ui.setStatus('loading', ''));
  modelP.catch(() => {}); // 错误在下面统一处理
  try {
    await tracker.startCamera();
  } catch (e) {
    cameraBusy = false;
    ui.setCamera(false);
    ui.setCameraRetry();
    ui.setStatus('off');
    const err = e instanceof CameraError ? e : new CameraError('unknown', String(e));
    const actions = err.code === 'denied' || err.code === 'insecure' || err.code === 'unsupported'
      ? [{ label: '知道了，用鼠标/触屏', onClick: () => {} }]
      : [{ label: '重试', onClick: startCamera }];
    let msg = err.message;
    if (err.code === 'denied') msg += ' （Chrome：点击地址栏左侧的图标 → 网站设置 → 摄像头 → 允许，然后点“重新开启摄像头”。）';
    ui.toast(msg, { type: 'error', timeout: 12000, actions });
    return;
  }
  ui.setStatus('loading');
  try {
    await modelP;
    modelReady = true;
  } catch (e) {
    cameraBusy = false;
    gestureFailed = true;
    tracker.stop();
    ui.setCamera(false);
    ui.setCameraRetry();
    ui.setStatus('error');
    ui.toast(e.message + ' 现在可以先用鼠标/触屏捏。', { type: 'error', timeout: 12000, actions: [{ label: '重试', onClick: startCamera }] });
    return;
  }
  cameraBusy = false;
  detector.reset();
  hand = detector.state;
  tracker.start();
  ui.setCamera(true);
  ui.setStatus('searching');
}

function stopCamera() {
  tracker.stop(); // 停止所有摄像头轨道
  detector.reset();
  hand = detector.state;
  ui.setCamera(false);
  ui.setStatus(gestureFailed ? 'error' : 'off');
}

ui.on('camera', () => (tracker.active ? stopCamera() : startCamera()))
  .on('preview', () => ui.showPreview(!ui.previewShown))
  .on('unlockAudio', unlockAudio)
  .on('sound', async () => {
    if (!sound.ready) {
      sound.setMuted(false);
      await unlockAudio();
    } else {
      sound.setMuted(!sound.muted);
    }
    ui.setSound({ muted: sound.muted, unlocked: sound.ready });
  })
  .on('volume', (v) => {
    sound.setVolume(v);
    if (v > 0 && sound.muted) { sound.setMuted(false); ui.setSound({ muted: false, unlocked: sound.ready }); }
  })
  .on('sensitivity', (v) => { detector.sensitivity = v; })
  .on('reset', () => {
    toy.reset();
    director.reset();
    detector.reset();
    hand = detector.state;
    ui.toast('已经恢复成新的脆皮捏捏啦～', { type: 'info', timeout: 2200 });
  });

// ---------- 坐标映射 ----------
const raycaster = new THREE.Raycaster();
const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
const ndc = new THREE.Vector2();
const tmpV = new THREE.Vector3();
const CENTER_Y = -0.05;

function screenToToy(x, y, out) {
  ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, stage.camera);
  if (!raycaster.ray.intersectPlane(plane, out)) out.set(0, CENTER_Y, 0);
  return out;
}
// 摄像头归一化坐标（已镜像）→ 玩具空间
function handToToy(p, out) {
  return out.set((p.x - 0.5) * GESTURE.mapGainX, -(p.y - 0.5) * GESTURE.mapGainY + CENTER_Y, 0);
}
function clampToToy(v) {
  const ex = v.x / 1.05, ey = (v.y - CENTER_Y) / 0.72;
  const r = Math.hypot(ex, ey);
  if (r > 0.88) { v.x *= 0.88 / r; v.y = CENTER_Y + (v.y - CENTER_Y) * (0.88 / r); }
  return v;
}
function toScreen(v) {
  tmpV.copy(v).project(stage.camera);
  return { x: (tmpV.x + 1) / 2 * innerWidth, y: (1 - tmpV.y) / 2 * innerHeight };
}

// ---------- 指尖标记 ----------
function resizeOverlay() {
  const d = Math.min(devicePixelRatio || 1, 2);
  overlay.width = innerWidth * d;
  overlay.height = innerHeight * d;
  octx.setTransform(d, 0, 0, d, 0, 0);
}
resizeOverlay();
addEventListener('resize', resizeOverlay);

const markers = { a: new THREE.Vector3(), b: new THREE.Vector3(), alpha: 0, engaged: 0 };
function drawMarkers(dt, show, aRaw, bRaw, aContact, bContact, engaged, strength) {
  markers.alpha += ((show ? 1 : 0) - markers.alpha) * Math.min(1, dt * 10);
  markers.engaged += ((engaged ? 1 : 0) - markers.engaged) * Math.min(1, dt * 12);
  octx.clearRect(0, 0, innerWidth, innerHeight);
  if (markers.alpha < 0.02) return;
  if (aRaw) {
    markers.a.lerpVectors(aRaw, aContact, markers.engaged);
    markers.b.lerpVectors(bRaw, bContact, markers.engaged);
  }
  const pa = toScreen(markers.a), pb = toScreen(markers.b);
  octx.globalAlpha = markers.alpha;
  octx.strokeStyle = 'rgba(255,138,101,0.5)';
  octx.setLineDash([4, 6]);
  octx.lineWidth = 2;
  octx.beginPath(); octx.moveTo(pa.x, pa.y); octx.lineTo(pb.x, pb.y); octx.stroke();
  octx.setLineDash([]);
  for (const p of [pa, pb]) {
    const r = 11 + 5 * strength;
    const g = octx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 1.8);
    g.addColorStop(0, `rgba(255,255,255,${0.95})`);
    g.addColorStop(0.45, `rgba(255,170,140,${0.75})`);
    g.addColorStop(1, 'rgba(255,170,140,0)');
    octx.fillStyle = g;
    octx.beginPath(); octx.arc(p.x, p.y, r * 1.8, 0, Math.PI * 2); octx.fill();
  }
  octx.globalAlpha = 1;
}

// ---------- 主循环 ----------
const center = new THREE.Vector3(0, CENTER_Y, 0);
const pinchCenter = new THREE.Vector3(0, CENTER_Y, 0);
const axis = new THREE.Vector3(1, 0, 0);
const thumbW = new THREE.Vector3(), indexW = new THREE.Vector3();
const cA = new THREE.Vector3(), cB = new THREE.Vector3();
let last = performance.now();
let smoothStrength = 0;

function frame(now) {
  requestAnimationFrame(frame);
  const dtMs = Math.min(100, now - last);
  last = now;
  const dt = dtMs / 1000;

  const ptr = pointer.update(dt);
  let active = false, strength = 0, show = false, raw = false;

  if (ptr.active) {
    // 指针优先
    active = true;
    strength = ptr.strength;
    clampToToy(screenToToy(ptr.x, ptr.y, center));
    axis.set(ptr.ax, -ptr.ay, 0).normalize();
    show = true;
  } else if (tracker.active && hand.handPresent && hand.thumb) {
    handToToy(hand.thumb, thumbW);
    handToToy(hand.index, indexW);
    const mid = tmpV.addVectors(thumbW, indexW).multiplyScalar(0.5);
    center.lerp(clampToToy(mid.clone()), Math.min(1, dt * 14));
    const d = indexW.clone().sub(thumbW);
    if (d.length() > 0.05) axis.lerp(d.normalize(), Math.min(1, dt * 10)).normalize();
    active = hand.pinching;
    strength = hand.strength;
    show = true;
    raw = true;
  }

  // 手指总是捏住“穿过捏合点的那一段玩具”：把捏合中心移到这段弦的中点，两侧对称地挤
  const chord = toy.chordAlong(center, axis);
  if (chord) pinchCenter.copy(center).addScaledVector(axis, (chord.t1 + chord.t2) / 2);
  else pinchCenter.copy(center);
  const half = chord ? (chord.t2 - chord.t1) / 2 : 0.3;

  // 再平滑一次强度，避免突变
  smoothStrength += ((active ? strength : 0) - smoothStrength) * Math.min(1, dt * (active ? 16 : 22));
  toy.setPinch({ active: smoothStrength > 0.003, strength: smoothStrength, center: pinchCenter, axis });
  toy.update(dt);
  director.update(dt, smoothStrength);

  // 指尖标记：接触时贴在玩具表面上
  const reach = half * (1 - TOY.compress * 0.9 * smoothStrength) + 0.06;
  cA.copy(pinchCenter).addScaledVector(axis, -reach).setZ(0.5);
  cB.copy(pinchCenter).addScaledVector(axis, reach).setZ(0.5);
  if (raw) { thumbW.setZ(0.5); indexW.setZ(0.5); }
  drawMarkers(dt, show, raw ? thumbW : cA, raw ? indexW : cB, cA, cB, active || !raw, smoothStrength);

  // 状态提示
  const pct = `· 力度 ${Math.round(smoothStrength * 100)}%`;
  if (ptr.active) ui.setStatus('pointer', pct);
  else if (cameraBusy) { /* 由 startCamera 设置 */ }
  else if (tracker.active) {
    if (!hand.handPresent) ui.setStatus('searching');
    else if (hand.pinching) ui.setStatus('pinching', pct);
    else ui.setStatus('detected');
  } else ui.setStatus(gestureFailed ? 'error' : 'off');
  ui.setMeter(smoothStrength);

  stage.render();
  stage.trackPerformance(dtMs);
}
requestAnimationFrame(frame);

document.addEventListener('visibilitychange', () => {
  if (document.hidden) sound.squishUpdate(0, 0);
});
addEventListener('pagehide', () => tracker.stop());

// 调试/自动化测试入口
window.__squishy = { toy, detector, tracker, sound, director, stage };
