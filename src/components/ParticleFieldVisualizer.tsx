"use client";

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { getLyricSpectrum, ensureLyricSpectrumRunning } from "@/hooks/useLyricEnergy";

interface ParticleFieldVisualizerProps {
  isPlaying: boolean;
  intensity?: number;
  /** 音频元素获取器：接入全局共享频谱（或 Android 原生 FFT 推送） */
  getAudio?: () => HTMLAudioElement | null;
  /** 速度倍率：微档传 0.6，正常传 1.0 */
  pace?: number;
  /** 微档（motionTier=lite）：粒子数降到三分之一，shader 不变 */
  lite?: boolean;
  className?: string;
}

/**
 * 沉浸式声场粒子矩阵（Phase 1 GPU 粒子场）
 * ------------------------------------------------------------------
 * 依据 docs/plans/2026-10-31-immersive-visual-design.md：
 *   - 20000 个粒子全部由单个 THREE.Points + 自定义 ShaderMaterial 驱动（单 Draw Call）
 *   - 粒子位移完全在 GPU 顶点着色器完成，JS 线程每帧仅写入 4 个标量 uniform
 *   - 低频（Bass）：推动粒子向外径向扩张，形成重音冲击波
 *   - 中频（Mid）：驱动中心带聚拢与旋转扰动
 *   - 高频（Treble）：驱动粒子大小脉冲与表面闪烁
 *   - 严格电量与生命周期：离屏、隐藏或暂停时降频休眠
 */

/**
 * 粒子数按动效档位分级（方案里的性能预算）。
 * 同一套 shader 只改数量，不需要第二份实现。
 */
const PARTICLE_COUNT_FULL = 16000;
const PARTICLE_COUNT_LITE = 5000;

const PARTICLE_VERTEX = /* glsl */ `
  attribute float aPhase;
  attribute float aSpeed;
  attribute float aSize;
  attribute vec3 aDirection;

  uniform float uTime;
  uniform float uBass;
  uniform float uMid;
  uniform float uTreble;
  uniform float uPR;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec3 p = position;

    // 基础环形旋转（随时间推移缓转）
    float ang = uTime * (0.12 * aSpeed);
    float c = cos(ang);
    float s = sin(ang);
    vec3 rot = vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z);

    // ① 低频能量：沿法向/随机方向向外剧烈冲击扩散
    float disp = uBass * 2.8 * sin(uTime * 2.0 + aPhase);
    rot += aDirection * disp;

    // ② 中频能量：中心向外轻微上下波浪起伏
    rot.y += sin(length(rot.xz) * 1.5 - uTime * 3.0) * (uMid * 0.8);

    vec4 mv = modelViewMatrix * vec4(rot, 1.0);

    // ③ 粒子大小：受高频能量激励膨胀
    float size = aSize * (1.0 + uTreble * 1.6);
    gl_PointSize = clamp(size * (72.0 / -mv.z) * uPR, 1.0, 24.0);
    gl_Position = projectionMatrix * mv;

    // ④ 粒子色彩：从冷深蓝(基线)到青蓝(中频)再到亮金/粉紫(低频重音)
    vec3 cCold = vec3(0.32, 0.48, 0.95);
    vec3 cMid = vec3(0.25, 0.85, 0.88);
    vec3 cBass = vec3(0.98, 0.35, 0.65);

    vec3 col = mix(cCold, cMid, clamp(uMid * 1.4, 0.0, 1.0));
    col = mix(col, cBass, clamp(uBass * 1.2, 0.0, 1.0));
    vColor = col;

    // 远近淡化景深
    float depthFade = clamp((-mv.z - 5.0) / 35.0, 0.15, 1.0);
    vAlpha = (0.35 + uTreble * 0.5) * depthFade;
  }
`;

const PARTICLE_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    // 柔化光点边缘
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float a = smoothstep(0.5, 0.04, d);
    a = a * a * vAlpha;
    gl_FragColor = vec4(vColor * (1.0 + a * 0.5), a);
  }
`;

export default function ParticleFieldVisualizer({
  isPlaying,
  intensity = 1.0,
  getAudio,
  pace = 1.0,
  lite = false,
  className = "",
}: ParticleFieldVisualizerProps) {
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

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x060814, 0.02);

    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
    camera.position.set(0, 4.2, 16.5);
    camera.lookAt(0, 0, 0);

    const createRenderer = (): THREE.WebGLRenderer | null => {
      try {
        const r = new THREE.WebGLRenderer({ alpha: true, antialias: false, powerPreference: "low-power" });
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
      requestAnimationFrame(() => {
        if (!cancelled) setFallback(true);
      });
      return () => {
        cancelled = true;
      };
    }

    const disposables: Array<{ dispose: () => void }> = [];

    // ===== 构建粒子几何体（数量按动效档位分级）=====
    const count = lite ? PARTICLE_COUNT_LITE : PARTICLE_COUNT_FULL;
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const speeds = new Float32Array(count);
    const sizes = new Float32Array(count);
    const directions = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      // 空间环状与球壳复合分布
      const radius = 2.5 + Math.pow(Math.random(), 1.6) * 11.5;
      const theta = Math.random() * Math.PI * 2;
      const phi = (Math.random() - 0.5) * Math.PI * 0.75;

      const x = radius * Math.cos(phi) * Math.cos(theta);
      const y = radius * Math.sin(phi) * 0.65;
      const z = radius * Math.cos(phi) * Math.sin(theta);

      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;

      // 归一化位移法向量
      const len = Math.sqrt(x * x + y * y + z * z) || 1;
      directions[i * 3] = x / len;
      directions[i * 3 + 1] = y / len;
      directions[i * 3 + 2] = z / len;

      phases[i] = Math.random() * Math.PI * 2;
      speeds[i] = 0.5 + Math.random() * 0.9;
      sizes[i] = 1.0 + Math.random() * 2.5;
    }

    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));
    geo.setAttribute("aSpeed", new THREE.BufferAttribute(speeds, 1));
    geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute("aDirection", new THREE.BufferAttribute(directions, 3));
    disposables.push(geo);

    const mat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERTEX,
      fragmentShader: PARTICLE_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uBass: { value: 0 },
        uMid: { value: 0 },
        uTreble: { value: 0 },
        uPR: { value: renderer.getPixelRatio() },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    disposables.push(mat);

    const points = new THREE.Points(geo, mat);
    scene.add(points);

    // ===== 频谱读取平滑器 =====
    const band = { bass: 0, mid: 0, treble: 0 };
    const readSpectrum = () => {
      const bin = getLyricSpectrum(getAudio);
      if (!bin || bin.length === 0) return;
      const n = bin.length;
      let b = 0, m = 0, t = 0;
      for (let i = 0; i < n; i++) {
        const v = bin[i] / 255;
        if (i < n * 0.12) b += v;
        else if (i < n * 0.45) m += v;
        else t += v;
      }
      b /= n * 0.12;
      m /= n * 0.33;
      t /= n * 0.55;
      band.bass = Math.max(b, band.bass * 0.88);
      band.mid = Math.max(m, band.mid * 0.88);
      band.treble = Math.max(t, band.treble * 0.88);
    };

    let clockTime = 0;
    const clock = new THREE.Clock();

    const animate = (now: number) => {
      if (disposed) return;
      animationFrameId = requestAnimationFrame(animate);
      if (!visible || document.hidden) return;

      const fpsInterval = playingRef.current ? 33 : 90; // ~30fps 节省能耗
      if (now - lastPaint < fpsInterval) return;
      lastPaint = now;

      const dt = Math.min(clock.getDelta(), 0.1);
      const active = playingRef.current;
      const p = paceRef.current;
      const k = intensityRef.current;

      readSpectrum();
      const bass = active ? Math.max(band.bass, 0.18 + Math.sin(clockTime * 2.2) * 0.05) : 0;
      const mid = active ? Math.max(band.mid, 0.14) : 0;
      const treble = active ? Math.max(band.treble, 0.1) : 0;

      clockTime += dt * p * (active ? 1.0 : 0.2);

      const u = mat.uniforms;
      u.uTime.value = clockTime;
      u.uBass.value = bass * k;
      u.uMid.value = mid * k;
      u.uTreble.value = treble * k;

      // 相机微动纵深呼吸
      camera.position.z = 16.5 - bass * 1.5 * k;
      camera.position.x = Math.sin(clockTime * 0.15) * 1.2;
      camera.position.y = 4.2 + Math.cos(clockTime * 0.12) * 0.6;
      camera.lookAt(0, 0, 0);

      renderer?.render(scene, camera);
    };

    animationFrameId = requestAnimationFrame(animate);

    const resize = () => {
      if (!renderer || !container.clientWidth || !container.clientHeight) return;
      camera.aspect = container.clientWidth / container.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
      mat.uniforms.uPR.value = renderer.getPixelRatio();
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
    // lite 改变需要重建几何体（粒子数变了）；getAudio 是稳定读取器，频谱每帧现取
  }, [getAudio, lite]);

  return (
    <div
      ref={containerRef}
      className={`relative flex h-full w-full items-center justify-center overflow-hidden ${className}`}
      aria-hidden="true"
    >
      {fallback && (
        <div className="relative h-full w-full bg-[radial-gradient(circle_at_center,rgba(56,88,180,0.25),transparent_70%)]" />
      )}
    </div>
  );
}
