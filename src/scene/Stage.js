// 渲染器、相机、灯光、阴影和背景台座。
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export class Stage {
  constructor(canvas) {
    const isMobile = matchMedia('(pointer: coarse)').matches;
    this.maxDpr = Math.min(devicePixelRatio || 1, isMobile ? 1.6 : 2);
    this.dpr = this.maxDpr;

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(this.dpr);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.95;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer = renderer;

    const scene = new THREE.Scene();
    this.scene = scene;
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.4;

    this.camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
    this.lookAt = new THREE.Vector3(0, -0.1, 0);

    // 灯光
    scene.add(new THREE.HemisphereLight('#fff4e6', '#f3c7cf', 0.9));
    const key = new THREE.DirectionalLight('#fff1dc', 2.4);
    key.position.set(2.5, 4.2, 3.2);
    key.castShadow = true;
    key.shadow.mapSize.set(isMobile ? 1024 : 2048, isMobile ? 1024 : 2048);
    key.shadow.camera.left = -2.5; key.shadow.camera.right = 2.5;
    key.shadow.camera.top = 2.5; key.shadow.camera.bottom = -2.5;
    key.shadow.camera.near = 1; key.shadow.camera.far = 12;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.025;
    key.shadow.radius = 6;
    scene.add(key);
    const rim = new THREE.DirectionalLight('#ffb7c8', 1.6);
    rim.position.set(-3, 2, -3);
    scene.add(rim);
    const fill = new THREE.DirectionalLight('#cfe3ff', 0.5);
    fill.position.set(-3, 0.5, 2.5);
    scene.add(fill);

    this._buildPedestal();
    this.bottomInset = null; // 由外部提供：底部被界面遮挡的高度
    this.resize();
    addEventListener('resize', () => this.resize());
    this._frameTimes = [];
  }

  _buildPedestal() {
    // 软软的圆形小垫子（旋转体）
    const pts = [];
    const R = 1.75, H = 0.16, r = 0.12;
    pts.push(new THREE.Vector2(0, 0));
    for (let i = 0; i <= 12; i++) {
      const a = (i / 12) * (Math.PI / 2);
      pts.push(new THREE.Vector2(R - r + Math.sin(a) * r, -r + Math.cos(a) * r));
    }
    pts.push(new THREE.Vector2(R, -H));
    pts.push(new THREE.Vector2(0, -H));
    const geo = new THREE.LatheGeometry(pts.reverse(), 96);
    const mat = new THREE.MeshPhysicalMaterial({ color: '#ffd6dc', roughness: 0.85, sheen: 1, sheenColor: '#fff', sheenRoughness: 0.8 });
    this.pedestal = new THREE.Mesh(geo, mat);
    this.pedestal.receiveShadow = true;
    this.scene.add(this.pedestal);

    // 地面只显示阴影
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.ShadowMaterial({ opacity: 0.12 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.ground = ground;
    this.scene.add(ground);
  }

  placeUnder(bottomY) {
    this.pedestal.position.y = bottomY + 0.002;
    this.ground.position.y = bottomY - 0.16;
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false);
    const cam = this.camera;
    cam.aspect = w / h;
    // 界面遮挡的区域（手机底部面板、顶部玩具栏、桌面左侧玩具栏）：把玩具“居中”到剩余的可见区域
    const inset = Math.max(0, Math.min(h * 0.5, this.bottomInset?.() || 0));
    const top = Math.max(0, this.topInset?.() || 0);
    const left = Math.max(0, this.leftInset?.() || 0);
    const tanH = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    const needH = 3.9, needW = 4.1;
    const dist = Math.max(
      (needH / 2 / tanH) * (h / Math.max(200, h - inset - top)),
      (needW / 2 / (tanH * cam.aspect)) * (w / Math.max(200, w - left)),
    );
    // 稍微俯视，能看到蛋挞内馅、果冻顶面
    cam.position.set(0, dist * 0.34, dist);
    cam.lookAt(this.lookAt);
    const sy = (inset - top) / 2; // 正值：画面中心上移
    const sx = left / 2; // 正值：画面中心右移
    if (Math.abs(sy) > 0.5 || Math.abs(sx) > 0.5) {
      const fullW = w + 2 * Math.abs(sx), fullH = h + 2 * Math.abs(sy);
      cam.setViewOffset(fullW, fullH, sx > 0 ? 0 : 2 * Math.abs(sx), sy > 0 ? 2 * sy : 0, w, h);
    } else cam.clearViewOffset();
    cam.updateProjectionMatrix();
  }

  /** 简单的自适应分辨率：帧时间过长时降低像素比 */
  trackPerformance(dtMs) {
    const ft = this._frameTimes;
    ft.push(dtMs);
    if (ft.length < 90) return;
    const avg = ft.reduce((a, b) => a + b, 0) / ft.length;
    ft.length = 0;
    let next = this.dpr;
    if (avg > 26 && this.dpr > 1) next = Math.max(1, this.dpr - 0.25);
    else if (avg < 15 && this.dpr < this.maxDpr) next = Math.min(this.maxDpr, this.dpr + 0.25);
    if (next !== this.dpr) {
      this.dpr = next;
      this.renderer.setPixelRatio(next);
      this.resize();
    }
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}
