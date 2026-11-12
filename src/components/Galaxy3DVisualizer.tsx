"use client";

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { getLyricSpectrum, ensureLyricSpectrumRunning } from "@/hooks/useLyricEnergy";

interface GalaxyVisualizerProps {
  isPlaying: boolean;
  intensity?: number;
  /** 音频元素获取器：接入全局共享频谱，驱动星球闪耀 / 星野闪烁 */
  getAudio?: () => HTMLAudioElement | null;
  /** 速度倍率：微档（lite）传 0.6 —— 3D 节奏同步放慢（WebGL 侧遵守动效三档） */
  pace?: number;
  className?: string;
}

/**
 * 「星辰大海」舞台主视觉：WebGL 星轨仪（Orrery）。
 * 与全息声核同技术栈，同一时刻全站 ≤1 个 WebGL 上下文（LyricStage 互斥门保证）。
 *
 * 三个层次回应「场景总纲」承诺（nebula 场景 hint：行星慢转 · 星点随歌声明灭）：
 *   ① 星星随音频闪烁：自定义 ShaderMaterial，每颗星独立相位/频率属性，
 *      亮度 = sin(时间×频率 + 相位) × 频谱幅度 —— 高频驱动闪烁深度，低频提升整体亮度；
 *   ② 一切星辰沿轨道运转：4 颗行星（含一颗带金环的气态巨行星）用真正的
 *      MeshStandardMaterial 球体 + 点光源光照，沿**可见的轨道环线**（EllipseCurve
 *      采样 LineLoop）公转；520 颗银河尘带星在顶点着色器里**差速旋转**（内圈快、
 *      外圈慢，真实星系的较差自转），星野球壳整体缓旋；
 *   ③ 3D 形态特征：指数雾 + 抬升俯视相机 + 行星远端被雾压暗 → 天然景深；
 *      轨道线穿过行星形成「星图盘」 - 一眼可读的空间结构。
 *
 * 音频映射：低频=恒星脉动/相机推近/公转加速，中频=尘带亮度，高频=星野闪烁。
 * 暂停时行星几乎停转、闪烁回落基线；微档 pace<1 全部节奏等比放慢。
 */
const BG_STAR_COUNT = 420; // 远景星野
const BAND_STAR_COUNT = 520; // 银河尘带（差速旋转的「海」）
const ORBIT_SEGMENTS = 128;

/** 行星配置：轨道半径 / 半径 / 颜色 / 角速度 / 轨道面倾角 */
const PLANETS: Array<{
  r: number;
  size: number;
  color: number;
  w: number;
  tiltX: number;
  tiltZ: number;
  ring?: boolean;
}> = [
  { r: 5.6, size: 0.95, color: 0x8fa8ff, w: 0.34, tiltX: 0.1, tiltZ: -0.06, ring: true }, // 淡蓝气巨星 + 金环
  { r: 8.6, size: 0.58, color: 0xb46bff, w: 0.2, tiltX: -0.14, tiltZ: 0.08 }, // 紫冰星
  { r: 11.6, size: 0.78, color: 0xf0c987, w: 0.13, tiltX: 0.2, tiltZ: -0.12 }, // 金色岩星
  { r: 14.2, size: 0.46, color: 0x6d8cff, w: 0.085, tiltX: -0.24, tiltZ: 0.05 }, // 远海蓝星
];

function makeGlowTexture(inner: string, outer: string): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, inner);
  grad.addColorStop(0.35, outer);
  grad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 近似高斯抖动（-1..1 偏中心分布） */
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;

/** 星野着色器（每星相位 + 频谱闪烁 + 尘带差速轨道旋转） */
const STAR_VERTEX = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute float aSpeed;
  attribute float aTint;
  attribute float aBand;
  uniform float uTime;
  uniform float uSpinT;
  uniform float uTreble;
  uniform float uBass;
  uniform float uPR;
  varying float vBright;
  varying vec3 vStarColor;
  void main() {
    vec3 p = position;
    // 尘带星沿轨道差速旋转：内圈角速度大（真实星系较差自转），随节奏整体加速
    if (aBand > 0.5) {
      float r = length(p.xz);
      float ang = uSpinT * (2.4 / (r + 2.6));
      float c = cos(ang);
      float s = sin(ang);
      p = vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z);
    }
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    // 每颗星独立频率/相位：高频能量提升闪烁频率与深度，低频提升整体亮度
    float speed = aSpeed * (1.0 + uTreble * 1.8);
    float tw = 0.5 + 0.5 * sin(uTime * speed + aPhase);
    float amp = min(0.34 + uTreble * 0.5, 0.78);
    float glow = 1.0 - amp + tw * amp * 2.0;
    vBright = glow * (0.78 + uBass * 0.4);
    vStarColor = mix(vec3(0.84, 0.9, 1.0), vec3(1.0, 0.86, 0.62), aTint);
    gl_PointSize = clamp(aSize * (0.8 + uBass * 0.45) * (58.0 / -mv.z) * uPR, 1.0, 15.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const STAR_FRAGMENT = /* glsl */ `
  uniform float uFade;
  varying float vBright;
  varying vec3 vStarColor;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.06, d);
    a *= a; // 柔化边缘 → 光点而非实心圆
    vec3 col = vStarColor * vBright;
    gl_FragColor = vec4(col * a * uFade, a * uFade);
  }
`;

export default function Galaxy3DVisualizer({
  isPlaying,
  intensity = 1,
  getAudio,
  pace = 1,
  className = "",
}: GalaxyVisualizerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const playingRef = useRef(isPlaying);
  const intensityRef = useRef(intensity);
  const paceRef = useRef(pace);
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    playingRef.current = isPlaying;
    intensityRef.current = intensity;
    paceRef.current = pace;
  }, [isPlaying, intensity, pace]);

  /** 挂载即激活共享频谱链路（AudioContext 被 autoplay 策略挂起时尝试 resume） */
  useEffect(() => {
    ensureLyricSpectrumRunning(getAudio);
  }, [getAudio, isPlaying]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer | null = null;
    let animationFrameId = 0;
    let lastPaint = 0;
    let visible = true;
    let disposed = false;
    let cancelled = false;
    const audioGetter = getAudio;

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x03040f, 0.014); // 深空雾：远端行星/轨道线被压暗 → 景深
    const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 1000);
    camera.position.set(0, 8.6, 20.5);
    camera.lookAt(0, 0.3, 0);

    const createRenderer = (): THREE.WebGLRenderer | null => {
      try {
        const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "low-power" });
        r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
        r.setSize(container.clientWidth || 300, container.clientHeight || 300);
        r.domElement.setAttribute("aria-hidden", "true");
        r.domElement.style.display = "block";
        r.domElement.style.width = "100%";
        r.domElement.style.height = "100%";
        container.replaceChildren(r.domElement);
        return r;
      } catch {
        return null;
      }
    };
    renderer = createRenderer();
    if (!renderer) {
      // WebGL 不可用：下一帧再切到纯 CSS 兜底星空（异步回调里 setState，避免 effect 同步级联渲染）
      requestAnimationFrame(() => {
        if (!cancelled) setFallback(true);
      });
      return () => {
        cancelled = true;
      };
    }

    const disposables: Array<{ dispose: () => void }> = [];

    /* ---- 光照：中央恒星点光源（衰减关闭，色温恒定） + 冷蓝环境光 ---- */
    scene.add(new THREE.AmbientLight(0x36406b, 0.85));
    const sunLight = new THREE.PointLight(0xfff1d8, 1.5, 0, 0);
    scene.add(sunLight);

    /* ---- 中央恒星：自发光球体 + 光晕精灵，低频脉动 ---- */
    const sunMat = new THREE.MeshBasicMaterial({ color: 0xfff3d2 });
    const sun = new THREE.Mesh(new THREE.SphereGeometry(1.5, 32, 24), sunMat);
    scene.add(sun);
    disposables.push(sun.geometry, sunMat);
    const sunTex = makeGlowTexture("rgba(255,246,220,1)", "rgba(240,201,135,0.32)");
    let sunGlow: THREE.Sprite | null = null;
    if (sunTex) {
      const glowMat = new THREE.SpriteMaterial({ map: sunTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.9 });
      sunGlow = new THREE.Sprite(glowMat);
      sunGlow.scale.setScalar(6.8);
      scene.add(sunGlow);
      disposables.push(sunTex, glowMat);
    }

    /* ---- 行星系统：真实球体 + 可见轨道环线，沿轨迹公转 ---- */
    type PlanetRig = {
      group: THREE.Group;
      mesh: THREE.Mesh;
      orbitR: number;
      angle: number;
      w: number;
    };
    const rigs: PlanetRig[] = [];
    PLANETS.forEach((p, i) => {
      const group = new THREE.Group();
      group.rotation.x = p.tiltX;
      group.rotation.z = p.tiltZ;
      scene.add(group);

      // 轨道环线：轨迹本身可见，行星在其上运行（星图盘的可读结构）
      const curve = new THREE.EllipseCurve(0, 0, p.r, p.r);
      const ringGeo = new THREE.BufferGeometry().setFromPoints(
        curve.getPoints(ORBIT_SEGMENTS).map((v) => new THREE.Vector3(v.x, 0, v.y))
      );
      const ringMat = new THREE.LineBasicMaterial({
        color: new THREE.Color(p.color).lerp(new THREE.Color(0xffffff), 0.45),
        transparent: true,
        opacity: 0.16,
      });
      group.add(new THREE.LineLoop(ringGeo, ringMat));
      disposables.push(ringGeo, ringMat);

      // 行星球体：标准材质 + 恒星光照，暗面被环境光微微托起
      const mat = new THREE.MeshStandardMaterial({
        color: p.color,
        emissive: p.color,
        emissiveIntensity: 0.16,
        roughness: 0.55,
        metalness: 0.15,
      });
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(p.size, 28, 20), mat);
      group.add(mesh);
      disposables.push(mesh.geometry, mat);

      // 金环（仅最大的行星）：斜置光环是 3D 形态的最强识别特征
      if (p.ring) {
        const haloGeo = new THREE.RingGeometry(p.size * 1.5, p.size * 2.3, 64);
        const haloMat = new THREE.MeshBasicMaterial({ color: 0xf0c987, transparent: true, opacity: 0.32, side: THREE.DoubleSide });
        const halo = new THREE.Mesh(haloGeo, haloMat);
        halo.rotation.x = Math.PI / 2 - 0.3;
        mesh.add(halo);
        disposables.push(haloGeo, haloMat);
      }

      rigs.push({ group, mesh, orbitR: p.r, angle: i * 2.1 + 0.7, w: p.w });
    });

    /* ---- 星野（背景球壳 + 银河尘带，单 Geometry 两类群体，着色器分管） ---- */
    const starCount = BG_STAR_COUNT + BAND_STAR_COUNT;
    const starGeo = new THREE.BufferGeometry();
    const sPos = new Float32Array(starCount * 3);
    const sSize = new Float32Array(starCount);
    const sPhase = new Float32Array(starCount);
    const sSpeed = new Float32Array(starCount);
    const sTint = new Float32Array(starCount);
    const sBand = new Float32Array(starCount);
    const pickTint = () => {
      const r = Math.random();
      return r < 0.78 ? 0 : r < 0.92 ? 1 : 0.5; // 冷白 / 暖金 / 紫白
    };
    for (let i = 0; i < BG_STAR_COUNT; i++) {
      const i3 = i * 3;
      const r = 24 + Math.random() * 20;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(Math.random() * 2 - 1);
      sPos[i3] = r * Math.sin(phi) * Math.cos(theta);
      sPos[i3 + 1] = r * Math.sin(phi) * Math.sin(theta) * 0.62;
      sPos[i3 + 2] = r * Math.cos(phi) * 0.55;
      sSize[i] = Math.random() < 0.08 ? 2.2 + Math.random() * 0.9 : 0.8 + Math.random() * 1.1; // 少量亮主星
      sPhase[i] = Math.random() * Math.PI * 2;
      sSpeed[i] = 0.6 + Math.random() * 1.8;
      sTint[i] = pickTint();
      sBand[i] = 0;
    }
    for (let i = BG_STAR_COUNT; i < starCount; i++) {
      const i3 = i * 3;
      const rr = 5.5 + Math.pow(Math.random(), 0.7) * 15;
      const theta = Math.random() * Math.PI * 2;
      sPos[i3] = Math.cos(theta) * rr;
      sPos[i3 + 1] = gauss() * 0.85 * (1 - rr / 26);
      sPos[i3 + 2] = Math.sin(theta) * rr;
      sSize[i] = 0.45 + Math.random() * 0.85;
      sPhase[i] = Math.random() * Math.PI * 2;
      sSpeed[i] = 0.5 + Math.random() * 1.5;
      sTint[i] = Math.random() < 0.6 ? 1 : pickTint(); // 尘带偏暖金
      sBand[i] = 1;
    }
    starGeo.setAttribute("position", new THREE.BufferAttribute(sPos, 3));
    starGeo.setAttribute("aSize", new THREE.BufferAttribute(sSize, 1));
    starGeo.setAttribute("aPhase", new THREE.BufferAttribute(sPhase, 1));
    starGeo.setAttribute("aSpeed", new THREE.BufferAttribute(sSpeed, 1));
    starGeo.setAttribute("aTint", new THREE.BufferAttribute(sTint, 1));
    starGeo.setAttribute("aBand", new THREE.BufferAttribute(sBand, 1));
    const starMat = new THREE.ShaderMaterial({
      vertexShader: STAR_VERTEX,
      fragmentShader: STAR_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uSpinT: { value: 0 },
        uTreble: { value: 0 },
        uBass: { value: 0 },
        uPR: { value: renderer.getPixelRatio() },
        uFade: { value: 0.9 },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const starField = new THREE.Points(starGeo, starMat);
    scene.add(starField);
    disposables.push(starGeo, starMat);

    /* ---- 远景星云团（CanvasTexture，零网络） ---- */
    const nebulaTex = makeGlowTexture("rgba(150,170,255,0.5)", "rgba(120,90,220,0.16)");
    if (nebulaTex) {
      for (const [x, y, z, s, o] of [
        [-11, 4, -14, 17, 0.5],
        [10, -5, -12, 20, 0.38],
        [2, 7, -16, 13, 0.3],
      ] as const) {
        const mat = new THREE.SpriteMaterial({ map: nebulaTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: o });
        const sp = new THREE.Sprite(mat);
        sp.position.set(x, y, z);
        sp.scale.setScalar(s);
        scene.add(sp);
        disposables.push(mat);
      }
      disposables.push(nebulaTex);
    }

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    // THREE.Timer 取代已弃用的 THREE.Clock：必须先 update() 再读 delta，
    // 且 update 要落在 animate 的节流早退之前，跳过的帧才不会丢时间。
    const timer = new THREE.Timer();
    /** 频谱平滑读数：bass=恒星/公转，mid=尘带亮度，treble=闪烁 */
    const band = { bass: 0, mid: 0, treble: 0 };
    const readSpectrum = () => {
      const fft = getLyricSpectrum(audioGetter);
      if (!fft || !fft.length) return;
      const n = fft.length;
      let b = 0, m = 0, t = 0;
      for (let i = 0; i < n; i++) {
        const v = fft[i] / 255;
        if (i < n * 0.12) b += v;
        else if (i < n * 0.45) m += v;
        else t += v;
      }
      b /= n * 0.12;
      m /= n * 0.33;
      t /= n * 0.55;
      band.bass = Math.max(b, band.bass * 0.86);
      band.mid = Math.max(m, band.mid * 0.86);
      band.treble = Math.max(t, band.treble * 0.86);
    };

    /** 自积累轨道时钟：速度随节奏连续变化不跳变（差速旋转/公转共用） */
    let spinT = 0;
    let time = 0;

    const animate = (now: number) => {
      if (disposed) return;
      animationFrameId = requestAnimationFrame(animate);
      // 节流跳过的帧仍需累计 delta，否则恢复可见时差速旋转会跳变
      timer.update();
      if (!visible || document.hidden) return;
      const fpsInterval = reducedMotion.matches ? 1000 : playingRef.current ? 33 : 90;
      if (now - lastPaint < fpsInterval) return;
      lastPaint = now;
      const dt = Math.min(timer.getDelta(), 0.1);

      const active = playingRef.current && !reducedMotion.matches;
      const pace = paceRef.current;
      const k = intensityRef.current;
      readSpectrum();
      // 无频谱（上下文被挂起）时退回正弦假能量，画面永不断气
      const bass = active ? Math.max(band.bass, 0.2 + Math.sin(time * 2.6 * pace) * 0.08) : 0;
      const mid = active ? Math.max(band.mid, 0.15 + Math.sin(time * 1.9 * pace) * 0.06) : 0;
      const treble = active ? Math.max(band.treble, 0.12 + Math.sin(time * 3.4 * pace) * 0.05) : 0;
      const run = active ? 1 : 0.15; // 暂停时一切轨道运动近乎冻结但仍缓慢呼吸

      time += dt * pace * run;
      // 轨道时钟：音乐能量越强，星系整体转得越快（鼓点「搅动」星海）
      spinT += dt * pace * run * (1 + bass * 1.1);

      /* ① 行星沿可见轨道环公转（轨迹运转）：低频加速 + 行星自转 */
      for (const rig of rigs) {
        rig.angle += dt * pace * run * rig.w * (1 + bass * 0.5 * k);
        rig.mesh.position.set(Math.cos(rig.angle) * rig.orbitR, 0, Math.sin(rig.angle) * rig.orbitR);
        rig.mesh.rotation.y += dt * pace * run * 0.5;
      }

      /* ② 星野着色器：闪烁 + 差速轨道旋转 */
      const u = starMat.uniforms;
      u.uTime.value = time;
      u.uSpinT.value = spinT;
      u.uTreble.value = treble * k;
      u.uBass.value = bass * k;
      starField.rotation.y = time * 0.014; // 远景星野极缓巡航

      /* ③ 中央恒星脉动：低频真实鼓点驱动 */
      const pulse = active ? 1 + bass * 0.3 * k : 0.97 + Math.sin(time * 0.8) * 0.02;
      sun.scale.setScalar(pulse);
      if (sunGlow) {
        sunGlow.scale.setScalar(6.8 * pulse);
        (sunGlow.material as THREE.SpriteMaterial).opacity = active ? 0.72 + bass * 0.3 : 0.66;
      }

      /* 相机：鼓点推近 + 缓慢环绕漂移（屏幕外空间感） */
      camera.position.z = 20.5 - bass * 1.3 * k;
      camera.position.x = Math.sin(time * 0.11) * 1.5 * (0.5 + mid * 1.5);
      camera.position.y = 8.6 + Math.sin(time * 0.07) * 0.6;
      camera.lookAt(0, 0.3, 0);

      renderer?.render(scene, camera);
    };
    animationFrameId = requestAnimationFrame(animate);

    const resize = () => {
      if (!renderer || !container.clientWidth || !container.clientHeight) return;
      camera.aspect = container.clientWidth / container.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
      starMat.uniforms.uPR.value = renderer.getPixelRatio();
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);
    const intersection = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
    });
    intersection.observe(container);

    return () => {
      disposed = true;
      cancelAnimationFrame(animationFrameId);
      resizeObserver.disconnect();
      intersection.disconnect();
      for (const d of disposables) d.dispose();
      renderer?.dispose();
      if (renderer && container.contains(renderer.domElement)) container.removeChild(renderer.domElement);
    };
    // 挂载一次即可：audioGetter 实为稳定 ref 读取器，频谱每帧经 getLyricSpectrum(audioGetter) 现取
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      ref={containerRef}
      className={`relative flex h-full w-full items-center justify-center overflow-hidden ${className}`}
      aria-hidden="true"
    >
      {fallback && (
        <div className="holo-galaxy-fallback relative h-full w-full">
          <div className="absolute left-[-10%] top-[30%] h-[26%] w-[120%] rotate-[-24deg] rounded-[50%] bg-[radial-gradient(ellipse_at_center,rgba(207,224,255,0.5),rgba(150,170,255,0.18)_45%,transparent_75%)] blur-md" />
          <div className="absolute left-[36%] top-[36%] h-[22%] w-[22%] rounded-full bg-[radial-gradient(circle,rgba(255,246,221,0.9),rgba(255,226,176,0.35)_40%,transparent_70%)] blur-sm" />
          <div className="absolute inset-0 bg-[radial-gradient(circle_2px_at_18%_22%,rgba(255,255,255,0.8),transparent_60%),radial-gradient(circle_1.5px_at_64%_14%,rgba(255,255,255,0.7),transparent_60%),radial-gradient(circle_2px_at_82%_58%,rgba(255,255,255,0.65),transparent_60%),radial-gradient(circle_1.5px_at_36%_74%,rgba(255,255,255,0.6),transparent_60%)]" />
        </div>
      )}
    </div>
  );
}
