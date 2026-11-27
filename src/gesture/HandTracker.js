// 摄像头 + MediaPipe HandLandmarker 封装。
// 画面只在本地 <video> 元素中解码并交给 WebAssembly 模型处理，不上传、不保存。
import { GESTURE } from '../config.js';

const BASE = import.meta.env.BASE_URL;
const LOCAL_WASM = `${BASE}mediapipe/wasm`;
const LOCAL_MODEL = `${BASE}models/hand_landmarker.task`;
const CDN_WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm';
const CDN_MODEL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export class CameraError extends Error {
  constructor(code, message, cause) {
    super(message);
    this.code = code; // denied | no-camera | busy | insecure | unsupported | model | unknown
    this.cause = cause;
  }
}

async function exists(url) {
  try {
    const r = await fetch(url, { method: 'HEAD' });
    return r.ok;
  } catch {
    return false;
  }
}

export class HandTracker {
  constructor(videoEl) {
    this.video = videoEl;
    this.stream = null;
    this.landmarker = null;
    this.loadingPromise = null;
    this.running = false;
    this.lastDetect = 0;
    this.lastVideoTime = -1;
    this.onResult = null; // (hands[], tMs) => void
    this._raf = 0;
  }

  get active() { return !!this.stream; }

  /** 预加载模型（可与请求摄像头权限并行） */
  loadModel(onProgress) {
    if (this.landmarker) return Promise.resolve(this.landmarker);
    if (this.loadingPromise) return this.loadingPromise;
    this.loadingPromise = (async () => {
      onProgress?.('正在加载手势识别模型…');
      const vision = await import('@mediapipe/tasks-vision');
      const [hasWasm, hasModel] = await Promise.all([
        exists(`${LOCAL_WASM}/vision_wasm_internal.wasm`),
        exists(LOCAL_MODEL),
      ]);
      const fileset = await vision.FilesetResolver.forVisionTasks(hasWasm ? LOCAL_WASM : CDN_WASM);
      const modelAssetPath = hasModel ? LOCAL_MODEL : CDN_MODEL;
      const make = (delegate) =>
        vision.HandLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath, delegate },
          runningMode: 'VIDEO',
          numHands: 2, // 同时检测最多两只手
          minHandDetectionConfidence: 0.6,
          minHandPresenceConfidence: 0.55,
          minTrackingConfidence: 0.5,
        });
      try {
        this.landmarker = await make('GPU');
      } catch (e) {
        console.warn('GPU delegate 不可用，改用 CPU：', e);
        this.landmarker = await make('CPU');
      }
      return this.landmarker;
    })().catch((e) => {
      this.loadingPromise = null;
      throw new CameraError('model', '手势识别模型加载失败，请检查网络后重试。', e);
    });
    return this.loadingPromise;
  }

  async startCamera() {
    if (!window.isSecureContext) {
      throw new CameraError('insecure', '浏览器只允许在 HTTPS 或 localhost 下使用摄像头。');
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new CameraError('unsupported', '当前浏览器不支持摄像头访问。');
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: 'user',
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 30, max: 30 },
        },
      });
    } catch (e) {
      const map = {
        NotAllowedError: ['denied', '你拒绝了摄像头权限。可以在地址栏的权限设置里重新允许，或者直接用鼠标/触屏来捏。'],
        SecurityError: ['denied', '摄像头被浏览器安全策略阻止了。'],
        NotFoundError: ['no-camera', '没有找到可用的摄像头。可以用鼠标/触屏来捏。'],
        OverconstrainedError: ['no-camera', '摄像头不满足要求。可以用鼠标/触屏来捏。'],
        NotReadableError: ['busy', '摄像头可能被其他应用占用了，请关闭它们后重试。'],
        AbortError: ['busy', '摄像头启动被中断，请重试。'],
      };
      const [code, msg] = map[e?.name] || ['unknown', '无法打开摄像头：' + (e?.message || e)];
      throw new CameraError(code, msg, e);
    }
    this.video.srcObject = this.stream;
    this.video.muted = true;
    this.video.playsInline = true;
    await this.video.play().catch(() => {});
    // 用户在系统设置中拔掉 / 关闭摄像头
    this.stream.getVideoTracks().forEach((t) => {
      t.addEventListener('ended', () => this.onEnded?.());
    });
  }

  start() {
    this.running = true;
    const loop = () => {
      if (!this.running) return;
      this._raf = requestAnimationFrame(loop);
      this._tick();
    };
    loop();
  }

  _tick() {
    const v = this.video;
    if (!this.landmarker || !this.stream || v.readyState < 2) return;
    const now = performance.now();
    if (now - this.lastDetect < GESTURE.detectIntervalMs) return; // 限频
    if (v.currentTime === this.lastVideoTime) return; // 没有新帧
    this.lastDetect = now;
    this.lastVideoTime = v.currentTime;
    let res;
    try {
      res = this.landmarker.detectForVideo(v, now);
    } catch (e) {
      console.error(e);
      this.onError?.(new CameraError('model', '手势识别运行出错，已暂停。', e));
      this.stop();
      return;
    }
    // 每只手：21 个关键点 + MediaPipe 给出的左右手判断
    const hands = (res?.landmarks || []).map((lm, i) => {
      const h = res.handedness?.[i]?.[0] || res.handednesses?.[i]?.[0];
      return { landmarks: lm, label: h?.categoryName || null, score: h?.score ?? 0 };
    });
    this.onResult?.(hands, now);
  }

  /** 关闭摄像头：停止所有轨道并释放 video */
  stop() {
    this.running = false;
    cancelAnimationFrame(this._raf);
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.video.pause();
    this.video.srcObject = null;
    this.lastVideoTime = -1;
  }
}
