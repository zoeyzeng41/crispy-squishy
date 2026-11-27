// 给 MeshPhysicalMaterial 注入玩具表面效果（都基于“静止空间坐标”，会随形变一起拉伸）：
//   cracks      裂纹（Voronoi 纹路，可设置裂缝颜色/边缘焦色）
//   holes       破洞：按 Voronoi 碎片整块剔除，边缘是锯齿状的碎壳
//   smoothHoles 圆滑的破洞（蛋白层）
//   inset       沿法线向内收缩（让多层共享同一份形变几何）
//   squeezeTint 被挤压处颜色变化
//   fresnel     边缘发光（果冻）
//   backColor   背面颜色（破洞里看到的内壁）
import * as THREE from 'three';

let uid = 0;

const VORONOI = /* glsl */ `
vec3 hash33(vec3 p){
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
// 返回 F2-F1（边界距离），并输出最近特征点（碎片中心）
float vEdge(vec3 p, out vec3 cell){
  vec3 i = floor(p); vec3 f = fract(p);
  float d1 = 8.0, d2 = 8.0; cell = vec3(0.0);
  for (int z=-1; z<=1; z++) for (int y=-1; y<=1; y++) for (int x=-1; x<=1; x++){
    vec3 g = vec3(float(x), float(y), float(z));
    vec3 o = hash33(i + g);
    vec3 r = g + o - f;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; cell = i + g + o; } else if (d < d2) { d2 = d; }
  }
  return sqrt(d2) - sqrt(d1);
}
`;

export function patchSurface(material, opts = {}) {
  const U = {
    uCracks: { value: opts.cracks ? opts.cracks.list : [] },
    uCrackInner: { value: new THREE.Color(opts.cracks?.inner || '#fff1cf') },
    uHoles: { value: opts.holes ? opts.holes.list : opts.smoothHoles ? opts.smoothHoles.list : [] },
    uBack: { value: new THREE.Color(opts.backColor || '#ffffff') },
    uInset: { value: opts.inset || 0 },
    uFresnel: { value: new THREE.Color(opts.fresnel?.color || '#ffffff') },
    uSqueezeTint: { value: new THREE.Color(opts.squeezeTint?.color || '#ffffff') },
  };
  const nC = opts.cracks ? opts.cracks.list.length : 0;
  const nH = opts.holes ? opts.holes.list.length : opts.smoothHoles ? opts.smoothHoles.list.length : 0;
  const key = `surf${uid++}`;
  material.customProgramCacheKey = () => key;

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, U);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec3 restPos;
        attribute float squeeze;
        uniform float uInset;
        varying vec3 vRest;
        varying float vSqueeze;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vRest = restPos;
        vSqueeze = squeeze;
        transformed -= objectNormal * uInset;`,
      );

    let fragHead = `#include <common>
      varying vec3 vRest;
      varying float vSqueeze;
      uniform vec3 uBack;
      uniform vec3 uFresnel;
      uniform vec3 uSqueezeTint;
      ${VORONOI}`;
    if (nC) fragHead += `\nuniform vec4 uCracks[${nC}]; uniform vec3 uCrackInner;`;
    if (nH) fragHead += `\nuniform vec4 uHoles[${nH}];`;

    let clip = '';
    if (opts.holes) {
      const sc = opts.holes.scale || 6.0;
      clip = `
      {
        vec3 cellP; float eH = vEdge(vRest * ${sc.toFixed(2)}, cellP);
        vec3 cellR = cellP / ${sc.toFixed(2)};
        for (int i = 0; i < ${nH}; i++) {
          vec4 h = uHoles[i];
          if (h.w > 0.001) {
            float dd = distance(cellR, h.xyz);
            if (dd < h.w) discard;
          }
        }
      }`;
    } else if (opts.smoothHoles) {
      clip = `
      for (int i = 0; i < ${nH}; i++) {
        vec4 h = uHoles[i];
        if (h.w > 0.001) {
          float wob = sin(vRest.x * 23.0) * sin(vRest.y * 19.0 + vRest.z * 7.0) * 0.04;
          if (distance(vRest, h.xyz) < h.w + wob) discard;
        }
      }`;
    }

    let surf = `float crackLine = 0.0;`;
    if (nC) {
      const sc = opts.cracks.scale || 5.2;
      const width = opts.cracks.width || 1.0;
      const rimDark = opts.cracks.rimDark ?? 0.45;
      const mixAmt = opts.cracks.mix ?? 0.9;
      surf += `
      {
        float ck = 0.0;
        for (int i = 0; i < ${nC}; i++) {
          vec4 c = uCracks[i];
          if (c.w > 0.002) {
            float d = distance(vRest, c.xyz);
            float r = 0.12 + 0.26 * c.w;
            ck += c.w * (1.0 - smoothstep(r * 0.45, r, d));
          }
        }
        ck = clamp(ck, 0.0, 1.0);
        if (ck > 0.01) {
          vec3 cc; vec3 p = vRest * ${sc.toFixed(2)};
          float e = vEdge(p, cc) + vEdge(p * 2.7, cc) * 0.18;
          float w = (0.03 + 0.06 * ck) * ${width.toFixed(2)};
          float line = 1.0 - smoothstep(0.0, w, e);
          float rim = 1.0 - smoothstep(w, w * 2.6, e);
          diffuseColor.rgb *= 1.0 - ${rimDark.toFixed(2)} * rim * ck;
          diffuseColor.rgb = mix(diffuseColor.rgb, uCrackInner, line * ck * ${mixAmt.toFixed(2)});
          crackLine = line * ck;
        }
      }`;
    }
    if (opts.squeezeTint) {
      surf += `\n diffuseColor.rgb = mix(diffuseColor.rgb, uSqueezeTint, clamp(vSqueeze, 0.0, 1.0) * ${(opts.squeezeTint.amount ?? 0.4).toFixed(2)});`;
    }
    if (opts.backColor) {
      surf += `\n if (!gl_FrontFacing) diffuseColor.rgb = uBack;`;
    }

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', fragHead)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${clip}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\n${surf}`)
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.9, crackLine);`,
      );
    if (opts.fresnel) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `{
          float fr = pow(1.0 - clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0), ${(opts.fresnel.power || 2.5).toFixed(2)});
          outgoingLight += uFresnel * fr * ${(opts.fresnel.strength || 0.6).toFixed(2)};
          diffuseColor.a = clamp(diffuseColor.a + fr * ${(opts.fresnel.alpha || 0.35).toFixed(2)}, 0.0, 1.0);
        }
        #include <opaque_fragment>`,
      );
    }
  };
  return U;
}

/** 生成 n 个 Vector4 的列表（xyz 位置 + w 强度/半径） */
export const vec4List = (n) => Array.from({ length: n }, () => new THREE.Vector4(0, 0, 0, 0));
