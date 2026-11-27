// 入口：把 手势识别（双手）/ 指针输入 / 多款 3D 玩具 / 音效 / 界面 串起来。
import * as THREE from 'three';
import { Stage } from './scene/Stage.js';
import { TOYS, DEFAULT_TOY } from './toys/registry.js';
import { HandTracker, CameraError } from './gesture/HandTracker.js';
import { HandManager } from './gesture/HandManager.js';
import { PointerPinch } from './input/PointerPinch.js';
import { PinchComposer } from './interaction/PinchComposer.js';
import { SoundEngine } from './audio/SoundEngine.js';
import { SoundDirector } from './audio/SoundDirector.js';
import { UI, HAND_COLORS } from './ui/UI.js';
import { AUDIO } from './config.js';

const ui = new UI();
const canvas = document.getElementById('scene');
const overlay = document.getElementById('overlay');
const octx = overlay.getContext('2d');
const isNarrow = () => innerWidth < 720;

// ---------- 3D 舞台 ----------
let stage;
try {
  stage = new Stage(canvas);
  const panel = document.querySelector('.panel');
  const syncLayout = () => {
    document.documentElement.style.setProperty('--panel-h', panel.offsetHeight + 'px');
    stage.resize();
  };
  stage.bottomInset = () => (isNarrow() ? panel.offsetHeight + 100 : 0);
  stage.topInset = () => (isNarrow() ? 100 : 0);
  stage.leftInset = () => (isNarrow() ? 0 : 140);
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
const director = new SoundDirector(sound);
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

// ---------- 玩具 ----------
const toyCache = new Map();
let toy = null;
function selectToy(id) {
  const T = TOYS.find((t) => t.meta.id === id) || TOYS[0];
  if (toy && toy.constructor === T) return;
  if (toy) { toy.reset(); toy.setActive(false); }
  let next = toyCache.get(T.meta.id);
  if (!next) {
    next = new T({ scene: stage.scene, sound });
    toyCache.set(T.meta.id, next);
  }
  next.reset();
  next.setActive(true);
  toy = next;
  stage.placeUnder(toy.bottomY);
  director.setToy(toy);
  composer.reset();
  sound.squishUpdate(0, 0);
  ui.setActiveToy(T.meta);
  try { localStorage.setItem('squishy.toy', T.meta.id); } catch { /* 无痕模式等 */ }
}

// ---------- 输入 ----------
const pointer = new PointerPinch(canvas);
const hands = new HandManager();
const composer = new PinchComposer();
const tracker = new HandTracker(document.getElementById('video'));
let cameraBusy = false;
let cameraTried = false;
let modelReady = false;
let gestureFailed = false;

tracker.onResult = (dets, t) => hands.update(dets, t);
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
  const modelP = tracker.loadModel(() => modelReady || ui.setStatus('loading'));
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
  hands.reset();
  tracker.start();
  ui.setCamera(true);
  ui.setStatus('searching');
}

function stopCamera() {
  tracker.stop(); // 停止所有摄像头轨道
  hands.reset();
  ui.setCamera(false);
  ui.setStatus(gestureFailed ? 'error' : 'off');
}

ui.buildToyBar(TOYS, (id) => selectToy(id));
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
  .on('sensitivity', (v) => { hands.sensitivity = v; })
  .on('reset', () => {
    toy.reset();
    director.reset();
    hands.reset();
    composer.reset();
    ui.toast(`已经换上一个新的${toy.constructor.meta.name}啦～`, { type: 'info', timeout: 2200 });
  });

let initial = DEFAULT_TOY;
try { initial = localStorage.getItem('squishy.toy') || DEFAULT_TOY; } catch { /* ignore */ }
selectToy(new URLSearchParams(location.search).get('toy') || initial);

// ---------- 坐标映射 ----------
const raycaster = new THREE.Raycaster();
const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
const ndc = new THREE.Vector2();
const tmpV = new THREE.Vector3();

function screenToToy(x, y, out) {
  ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, stage.camera);
  if (!raycaster.ray.intersectPlane(plane, out)) out.set(0, 0, 0);
  return out;
}
function toScreen(v) {
  tmpV.copy(v).project(stage.camera);
  return { x: ((tmpV.x + 1) / 2) * innerWidth, y: ((1 - tmpV.y) / 2) * innerHeight };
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

const markerAnim = new Map(); // key -> {a, b, alpha, engaged}
function dot(p, r, color) {
  const g = octx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 1.8);
  g.addColorStop(0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.45, color);
  g.addColorStop(1, 'rgba(255,255,255,0)');
  octx.fillStyle = g;
  octx.beginPath(); octx.arc(p.x, p.y, r * 1.8, 0, Math.PI * 2); octx.fill();
}
function drawMarkers(dt, markers) {
  octx.clearRect(0, 0, innerWidth, innerHeight);
  const seen = new Set();
  for (const m of markers) {
    const key = m.kind === 'hand' ? m.side : m.kind;
    seen.add(key);
    let st = markerAnim.get(key);
    if (!st) markerAnim.set(key, (st = { a: new THREE.Vector3(), b: new THREE.Vector3(), alpha: 0, engaged: 0, init: false }));
    const tr = m.track;
    const reach = tr.half * (1 - 0.42 * tr.strength) + 0.06;
    const ca = tr.pinchCenter.clone().addScaledVector(tr.axis, -reach).setZ(0.5);
    const cb = tr.pinchCenter.clone().addScaledVector(tr.axis, reach).setZ(0.5);
    const engagedTarget = m.kind === 'hand' ? (m.pinching ? 1 : 0) : 1;
    st.engaged += (engagedTarget - st.engaged) * Math.min(1, dt * 12);
    st.alpha += (1 - st.alpha) * Math.min(1, dt * 10);
    if (m.kind === 'hand') {
      const rawA = m.thumb.clone().setZ(0.5), rawB = m.index.clone().setZ(0.5);
      // 保证拇指/食指与接触点的对应关系一致
      if (rawA.distanceTo(ca) + rawB.distanceTo(cb) > rawA.distanceTo(cb) + rawB.distanceTo(ca)) { const t = ca.clone(); ca.copy(cb); cb.copy(t); }
      st.a.lerpVectors(rawA, ca, st.engaged);
      st.b.lerpVectors(rawB, cb, st.engaged);
    } else { st.a.copy(ca); st.b.copy(cb); }
    const pa = toScreen(st.a), pb = toScreen(st.b);
    const color = m.kind === 'hand' ? HAND_COLORS[m.side] : m.kind === 'combo' ? '#a46bff' : '#ff8a65';
    octx.globalAlpha = st.alpha * (m.kind === 'combo' ? Math.min(1, tr.strength * 3) : 1);
    if (m.kind === 'combo') {
      // 双手合力：画一条带箭头的虚线
      octx.strokeStyle = color; octx.lineWidth = 3; octx.setLineDash([10, 8]);
      octx.beginPath(); octx.moveTo(pa.x, pa.y); octx.lineTo(pb.x, pb.y); octx.stroke();
      octx.setLineDash([]);
      const mid = { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 };
      octx.font = 'bold 13px sans-serif'; octx.fillStyle = color; octx.textAlign = 'center';
      octx.fillText(`双手挤压 ${Math.round(tr.strength * 100)}%`, mid.x, mid.y - 12);
      continue;
    }
    octx.strokeStyle = color; octx.lineWidth = 2; octx.setLineDash([4, 6]);
    octx.beginPath(); octx.moveTo(pa.x, pa.y); octx.lineTo(pb.x, pb.y); octx.stroke();
    octx.setLineDash([]);
    const r = 10 + 6 * tr.strength;
    dot(pa, r, color + 'cc');
    dot(pb, r, color + 'cc');
    if (m.kind === 'hand') {
      octx.font = 'bold 12px sans-serif'; octx.textAlign = 'center';
      octx.lineWidth = 3; octx.strokeStyle = '#fff'; octx.fillStyle = color;
      const lx = (pa.x + pb.x) / 2, ly = Math.min(pa.y, pb.y) - 18;
      const label = m.side === 'left' ? '左手' : '右手';
      octx.strokeText(label, lx, ly); octx.fillText(label, lx, ly);
    }
  }
  octx.globalAlpha = 1;
  for (const k of markerAnim.keys()) if (!seen.has(k)) markerAnim.delete(k);
}

// ---------- 状态提示 ----------
function updateStatus(ptr, result) {
  const pct = (v) => `${Math.round(v * 100)}%`;
  const L = hands.slots.left, R = hands.slots.right;
  const info = {
    count: hands.count,
    left: { present: L.present, pinching: L.present && L.state.pinching, strength: composer.tracks.left.strength },
    right: { present: R.present, pinching: R.present && R.state.pinching, strength: composer.tracks.right.strength },
  };
  ui.setHands(tracker.active && !cameraBusy, info);
  if (ptr.active) return ui.setStatus('pointer', `· 力度 ${pct(result.total)}`);
  if (cameraBusy) return;
  if (!tracker.active) return ui.setStatus(gestureFailed ? 'error' : 'off');
  const lp = info.left.pinching, rp = info.right.pinching;
  if (info.count === 0) {
    ui.setStatus('searching');
  } else if (info.count === 1) {
    const name = L.present ? '左手' : '右手';
    const other = L.present ? '右手' : '左手';
    if (lp || rp) ui.setStatus('one-pinch', `${name}捏压中 · 力度 ${pct(result.total)}（未识别到${other}）`);
    else ui.setStatus('one', `已识别${name} · 拇指和食指捏一下；再伸出${other}可双手挤压`);
  } else if (lp && rp) {
    ui.setStatus('two-pinch', `双手挤压中 · 力度 ${pct(result.total)}`);
  } else if (lp || rp) {
    ui.setStatus('two-one', `${lp ? '左手' : '右手'}捏压中 · ${lp ? '右手' : '左手'}就位，一起捏更用力`);
  } else {
    ui.setStatus('two', '双手就位，可以挤压 · 两只手一起捏');
  }
}

// ---------- 主循环 ----------
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dtMs = Math.min(100, now - last);
  last = now;
  const dt = dtMs / 1000;

  const ptr = pointer.update(dt);
  const result = composer.update(dt, { toy, pointer: ptr, hands: tracker.active ? hands : null, screenToToy });
  toy.setPinches(result.pinches);
  toy.update(dt);
  director.update(dt, result.total);

  drawMarkers(dt, result.markers);
  updateStatus(ptr, result);
  ui.setMeter(result.total);
  ui.setToyState(toy.stateText);
  ui.drawPreviewHands(tracker.active ? hands : null);

  stage.render();
  stage.trackPerformance(dtMs);
}
requestAnimationFrame(frame);

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { sound.squishUpdate(0, 0); sound.gooUpdate(0); }
});
addEventListener('pagehide', () => tracker.stop());

// 调试/自动化测试入口
window.__squishy = { get toy() { return toy; }, hands, tracker, sound, director, stage, composer, selectToy };
