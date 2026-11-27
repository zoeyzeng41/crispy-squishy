# 脆皮捏捏 · 线上解压玩具

Three.js + MediaPipe Hand Landmarker + Web Audio 实现的 3D 捏捏玩具。
用摄像头做拇指-食指捏合手势（支持**两只手同时**），或者用鼠标/触屏/空格键来捏。

## 玩具款式

| 款式 | 外形 / 材质 | 捏压效果 | 音效 |
| --- | --- | --- | --- |
| 咸鸭蛋 | 淡青色蛋壳 + 乳白蛋白 + 橙红咸蛋黄（三层） | 蛋壳先裂纹 → 达到阈值破壳（锯齿碎壳飞出）→ 蛋黄从裂口顶出，蛋黄浆喷溅、沿蛋壳流下、在盘上摊开 | 清脆裂壳、破壳爆浆、黏稠流浆、滴落 |
| 草莓 | 红色果肉、表面嵌籽、绿叶果柄 | 柔软凹陷；七八成力喷果汁，捏到底挤出果酱 | 湿润挤压、噗呲喷汁、水滴 |
| 蛋挞 | 花边酥皮挞壳 + 嫩黄内馅 | 酥皮裂纹、掉渣；内馅被挤得鼓起并从挞边溢出 | 层层酥脆的沙沙声、流浆 |
| 透明果冻 | 半透明白桃果冻，内有果粒和气泡 | Q 弹大幅晃动，果粒气泡跟着晃，用力挤溅出果汁 | 颤音“啵嘤”、气泡、溅水 |
| 脆皮小面包 | 金黄脆皮 + 软芯 | 外皮咔嚓裂开露出软芯，裂纹慢慢愈合 | 咔嚓碎裂、回弹 |

每款都可以点“重新开始”恢复成新的。切换玩具不会重新请求摄像头权限。

## 启动

```bash
npm install
npm run dev          # 打开 http://localhost:5173
```

- `npm run dev` 前会自动执行 `scripts/setup-assets.mjs`：把 MediaPipe wasm 复制到 `public/mediapipe/wasm`，并下载手部模型到 `public/models/`。
  下载失败也没关系，运行时会自动改用 CDN。
- 手机测试：`npm run dev:https`，用手机访问终端里显示的 `https://<局域网IP>:5173`，信任自签名证书即可（摄像头只能在 HTTPS 或 localhost 下使用）。
- 生产构建：`npm run build`，产物在 `dist/`，可用 `npm run preview` 本地预览。

## 双手识别

- `HandTracker` 以 `numHands: 2` 运行 MediaPipe Hand Landmarker，每帧返回最多两只手的关键点和左右手判断。
- `HandManager` 把检测结果稳定地分到“左手 / 右手”两个槽位：两只手都在时按镜像画面中的左右位置分配，并用它校准 MediaPipe 的左右标签；只有一只手时优先保持连续性。新出现的手需连续 3 帧才算识别到，丢失有 350ms 宽限。
- 每个槽位有独立的 `PinchDetector`（手掌尺寸归一化、One Euro 滤波、迟滞+连续帧防抖），独立计算捏合强度和位置。
- `PinchComposer` 把左手、右手各自变成一个局部捏合；两只手同时捏时再加一个“双手合力挤压”，两手越靠近越用力。
- 界面显示“识别到 N/2 只手”和左右手各自的状态/力度；本地预览画面是镜像的，上面叠加的左右手关键点与交互位置一致。

## 目录结构

```
src/
  config.js                    可调参数（手势阈值、映射增益、音效节奏）
  main.js                      入口：玩具切换、输入合成、状态提示、主循环
  gesture/HandTracker.js       摄像头 + MediaPipe（最多 2 只手），关闭时停止所有轨道
  gesture/HandManager.js       左右手槽位分配、出现/丢失防抖、标签校准
  gesture/PinchDetector.js     单只手的捏合判断
  gesture/OneEuroFilter.js     平滑滤波器
  interaction/PinchComposer.js 各输入 → 玩具捏合点（含双手合力）
  input/PointerPinch.js        鼠标/触屏（单指按住、双指捏合）/空格键
  toys/registry.js             玩具清单（新增款式加在这里）
  toys/core/DeformableBody.js  通用形变核心：多点捏合叠加、逐点弹簧、附加点、休眠
  toys/core/BaseToy.js         玩具基类：晃动、椭球近似、粒子、裂纹
  toys/core/Particles.js       实例化粒子：液体（沿表面流下、落地摊开）、碎片
  toys/core/surfaceShader.js   材质注入：裂纹、碎壳破洞、内缩分层、菲涅尔
  toys/core/geometry.js        外形/贴图工具
  toys/SaltedEggToy.js 等      各款玩具
  audio/SoundEngine.js         Web Audio 合成音效
  audio/SoundDirector.js       力度节奏 → 玩具事件
  scene/Stage.js               渲染器、灯光、阴影、台座、构图
  ui/UI.js, ui/icons.js        界面
```
