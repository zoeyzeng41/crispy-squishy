# 脆皮捏捏 · 线上解压玩具

Three.js + MediaPipe Hand Landmarker + Web Audio 实现的 3D “脆皮捏捏”。
用摄像头做拇指-食指捏合手势，或者用鼠标/触屏/空格键来捏。

## 启动

```bash
npm install
npm run dev          # 打开 http://localhost:5173
```

- `npm run dev` 前会自动执行 `scripts/setup-assets.mjs`：把 MediaPipe wasm 复制到 `public/mediapipe/wasm`，并下载手部模型到 `public/models/`。
  下载失败也没关系，运行时会自动改用 CDN。
- 手机测试：`npm run dev:https`，用手机访问终端里显示的 `https://<局域网IP>:5173`，信任自签名证书即可（摄像头只能在 HTTPS 或 localhost 下使用）。
- 生产构建：`npm run build`，产物在 `dist/`，可用 `npm run preview` 本地预览。

## 目录结构

```
src/
  config.js                 所有可调参数（灵敏度阈值、形变幅度、弹簧、音效节奏）
  main.js                   入口：把各模块连起来，坐标映射与主循环
  gesture/HandTracker.js    摄像头 + MediaPipe 加载/识别/停止（关闭时停止所有轨道）
  gesture/PinchDetector.js  捏合判断：手掌尺寸归一化、One Euro 滤波、迟滞+连续帧防抖
  gesture/OneEuroFilter.js  平滑滤波器
  input/PointerPinch.js     鼠标/触屏（单指按住、双指捏合）/空格键 替代输入
  toy/SquishyToy.js         3D 玩具：逐顶点捏合形变 + 逐顶点弹簧回弹 + 裂纹着色器
  toy/crustTexture.js       程序化生成的脆皮贴图和表情（换外观改这里）
  audio/SoundEngine.js      Web Audio 合成：咔嚓碎裂、挤压、回弹
  audio/SoundDirector.js    根据力度/速度/节奏触发音效与裂纹
  scene/Stage.js            渲染器、灯光、阴影、台座、自适应分辨率
  ui/UI.js                  状态提示、按钮、提示条、权限说明对话框
```
