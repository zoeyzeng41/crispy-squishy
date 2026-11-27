// 准备 MediaPipe 运行所需的本地资源：
// 1) 把 wasm 运行时从 node_modules 复制到 public/mediapipe/wasm
// 2) 下载手部关键点模型到 public/models/hand_landmarker.task
// 任一步失败都不会中断启动——运行时会自动回退到 CDN 加载。
import { cpSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const wasmSrc = join(root, 'node_modules/@mediapipe/tasks-vision/wasm');
const wasmDst = join(root, 'public/mediapipe/wasm');
const modelDst = join(root, 'public/models/hand_landmarker.task');
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

try {
  if (existsSync(wasmSrc)) {
    mkdirSync(wasmDst, { recursive: true });
    cpSync(wasmSrc, wasmDst, { recursive: true });
    console.log('[assets] MediaPipe wasm 已复制到 public/mediapipe/wasm');
  } else {
    console.warn('[assets] 未找到 @mediapipe/tasks-vision/wasm，运行时将使用 CDN');
  }
} catch (e) {
  console.warn('[assets] 复制 wasm 失败，运行时将使用 CDN：', e.message);
}

if (existsSync(modelDst) && statSync(modelDst).size > 1_000_000) {
  console.log('[assets] 手部模型已存在');
} else {
  try {
    console.log('[assets] 正在下载手部模型…');
    const res = await fetch(MODEL_URL);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const buf = Buffer.from(await res.arrayBuffer());
    mkdirSync(dirname(modelDst), { recursive: true });
    writeFileSync(modelDst, buf);
    console.log(`[assets] 模型已保存（${(buf.length / 1e6).toFixed(1)} MB）`);
  } catch (e) {
    console.warn('[assets] 模型下载失败，运行时将从 CDN 加载：', e.message);
  }
}
