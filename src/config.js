// 所有可调参数集中在这里，方便调节手感 / 灵敏度 / 外观。

export const GESTURE = {
  // 捏合比值 = 拇指尖-食指尖距离 / 手掌尺寸（手腕→中指根）
  ratioOpen: 0.54,   // 强度映射的起点（比值高于此为 0）
  ratioClosed: 0.14, // 低于此值视为“捏到底”（强度 1）
  engageRatio: 0.5,  // 进入捏合状态的阈值（迟滞下限）
  releaseRatio: 0.58, // 退出捏合状态的阈值（迟滞上限）
  engageFrames: 2,   // 连续多少帧满足条件才进入捏合（防抖）
  releaseFrames: 3,  // 连续多少帧满足条件才退出捏合
  lostGraceMs: 350,  // 手短暂丢失的容忍时间
  detectIntervalMs: 33, // 识别最高频率 ~30fps，限制 CPU/GPU 负载
  // One Euro 滤波参数（越小越平滑，越大越跟手）
  filterMinCutoff: 1.4,
  filterBeta: 0.02,
  // 摄像头画面 → 玩具空间的映射增益（画面中心 ±0.5 映射到 ±mapGain）
  mapGainX: 3.4,
  mapGainY: 2.8,
};

// 各款玩具的形变 / 弹簧 / 材质参数写在各自的文件里（src/toys/*.js 的 kernel / spring）。

export const AUDIO = {
  masterVolume: 0.8,
  crackStepMin: 0.035, // 强度每增加这么多就可能“咔嚓”一下（随机区间）
  crackStepMax: 0.11,
  crustRegenPerSecond: 0.09, // 脆皮“酥脆度”恢复速度
};
