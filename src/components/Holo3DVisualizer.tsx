"use client";

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { getLyricSpectrum, ensureLyricSpectrumRunning } from "@/hooks/useLyricEnergy";

interface VisualizerProps {
  isPlaying: boolean;
  intensity?: number;
  mode?: "sphere" | "rings" | "cyberwave";
  /** 音频元素获取器：接入全局共享频谱，驱动顶点形变 / 相机推拉 */
  getAudio?: () => HTMLAudioElement | null;
  /** 速度倍率：微档（lite）传 0.6 —— 3D 节奏同步放慢（WebGL 侧遵守动效三档） */
  pace?: number;
  className?: string;
}

const PALETTES = {
  sphere: { outer: 0x42d9ff, inner: 0x9872ff, ring: 0xff5e9d, particle: 0xb8f4ff },
  rings: { outer: 0xff6384, inner: 0xffbd6b, ring: 0xffefff, particle: 0xffd4e8 },
  cyberwave: { outer: 0x42ffe1, inner: 0x6d8aff, ring: 0xbf75ff, particle: 0xc3fff7 },
};

export default function Holo3DVisualizer({
  isPlaying,
  intensity = 1,
  mode = "sphere",
  getAudio,
  pace = 1,
  className = "",
}: VisualizerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const playingRef = useRef(isPlaying);
  const modeRef = useRef(mode);
  const intensityRef = useRef(intensity);
  const paceRef = useRef(pace);
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    playingRef.current = isPlaying;
    modeRef.current = mode;
    intensityRef.current = intensity;
    paceRef.current = pace;
  }, [isPlaying, mode, intensity, pace]);

  /** 挂载即激活共享频谱链路（AudioContext 被autoplay策略挂起时这里尝试 resume） */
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
    let palette = PALETTES[modeRef.current];
    const audioGetter = getAudio;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 1000);
    camera.position.z = 24;

    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "low-power" });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      renderer.setSize(container.clientWidth || 300, container.clientHeight || 300);
      renderer.domElement.setAttribute("aria-hidden", "true");
      renderer.domElement.style.display = "block";
      renderer.domElement.style.width = "100%";
      renderer.domElement.style.height = "100%";
      container.replaceChildren(renderer.domElement);
    } catch {
      // WebGL 初始化失败：异步切 CSS 兜底（避免 effect 同步级联渲染）
      requestAnimationFrame(() => setFallback(true));
      return () => {};
    }

    /* 场景纵深：雾 + 相机微俯视，立体感的关键之一 */
    scene.fog = new THREE.FogExp2(0x070a1c, 0.012);
    camera.position.y = 1.6;
    camera.lookAt(0, 0, 0);

    const group = new THREE.Group();
    group.rotation.x = 0.22; // 音核整体前倾，露出「球体置于环阵中央」的空间关系
    scene.add(group);

    /* ---- 主声核：细分二十面体，顶点随低频位移（音频驱动形变） ---- */
    const sphereGeo = new THREE.IcosahedronGeometry(7, 3);
    const basePositions = Float32Array.from(
      (sphereGeo.attributes.position as THREE.BufferAttribute).array as Float32Array
    );
    const sphereMat = new THREE.MeshBasicMaterial({ color: palette.outer, wireframe: true, transparent: true, opacity: 0.4 });
    const sphere = new THREE.Mesh(sphereGeo, sphereMat);
    group.add(sphere);

    const innerGeo = new THREE.IcosahedronGeometry(4, 1);
    const innerMat = new THREE.MeshBasicMaterial({ color: palette.inner, wireframe: true, transparent: true, opacity: 0.72 });
    const inner = new THREE.Mesh(innerGeo, innerMat);
    group.add(inner);

    /* 音核心脏：半透明发光内胆，随低频鼓点涨缩，穿透线框看见「活的」核心 */
    const heartMat = new THREE.MeshBasicMaterial({
      color: palette.inner,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const heart = new THREE.Mesh(new THREE.IcosahedronGeometry(2.6, 2), heartMat);
    group.add(heart);

    const ringGeo = new THREE.RingGeometry(9.6, 9.95, 96);
    const ringMat = new THREE.MeshBasicMaterial({ color: palette.ring, side: THREE.DoubleSide, transparent: true, opacity: 0.52 });
    const ring1 = new THREE.Mesh(ringGeo, ringMat);
    ring1.rotation.x = Math.PI / 3;
    ring1.rotation.y = Math.PI / 6;
    group.add(ring1);

    const ring2Geo = new THREE.RingGeometry(11.4, 11.65, 96);
    const ring2Mat = new THREE.MeshBasicMaterial({ color: palette.outer, side: THREE.DoubleSide, transparent: true, opacity: 0.28 });
    const ring2 = new THREE.Mesh(ring2Geo, ring2Mat);
    ring2.rotation.x = -Math.PI / 4;
    ring2.rotation.y = Math.PI / 4;
    group.add(ring2);

    /* ---- 星尘壳：三层半径扩散，加法混合 → 相机移动时产生视差纵深 ---- */
    const particleCount = 220;
    const particleGeo = new THREE.BufferGeometry();
    const positions = new Float32Array(particleCount * 3);
    const origins = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      const i3 = i * 3;
      const r = 10 + Math.random() * 9;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(Math.random() * 2 - 1);
      positions[i3] = origins[i3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i3 + 1] = origins[i3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      positions[i3 + 2] = origins[i3 + 2] = r * Math.cos(phi);
    }
    particleGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const particleMat = new THREE.PointsMaterial({
      size: 0.34,
      color: palette.particle,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    group.add(new THREE.Points(particleGeo, particleMat));

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    // THREE.Timer 取代已弃用的 THREE.Clock：Timer 必须先 update() 再读，
    // 语义与 Clock 等价（autoStart 首帧 delta=0），且不受弃用警告刷屏。
    const timer = new THREE.Timer();
    /** 频谱平滑读数：bass/mid/treble 经快攻慢放，驱动形变与光效 */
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
      // 快攻击、慢释放：鼓点瞬间顶出，回落柔和
      band.bass = Math.max(b, band.bass * 0.86);
      band.mid = Math.max(m, band.mid * 0.86);
      band.treble = Math.max(t, band.treble * 0.86);
    };

    const animate = (now: number) => {
      if (disposed) return;
      animationFrameId = requestAnimationFrame(animate);
      // Timer.update 必须在所有早退之前：被节流跳过的帧仍要累计 delta，
      // 否则画面会在重新进入时一次性跳变。
      timer.update();
      if (!visible || document.hidden) return;
      const fpsInterval = reducedMotion.matches ? 1000 : playingRef.current ? 33 : 80;
      if (now - lastPaint < fpsInterval) return;
      lastPaint = now;

      const currentMode = modeRef.current;
      const nextPalette = PALETTES[currentMode];
      if (palette !== nextPalette) {
        palette = nextPalette;
        sphereMat.color.setHex(palette.outer);
        innerMat.color.setHex(palette.inner);
        heartMat.color.setHex(palette.inner);
        ringMat.color.setHex(palette.ring);
        ring2Mat.color.setHex(palette.outer);
        particleMat.color.setHex(palette.particle);
      }

      const time = timer.getElapsed();
      const active = playingRef.current && !reducedMotion.matches;
      const pace = paceRef.current;
      const t = time * pace; // 微档（pace<1）→ 全部节奏等比放慢，3D 与 CSS 同步
      readSpectrum();
      // 无频谱（上下文被挂起）时退回正弦假能量，画面永不断气
      const bass = active ? Math.max(band.bass, 0.28 + Math.sin(t * 3.8) * 0.12) : 0;
      const mid = active ? Math.max(band.mid, 0.2 + Math.sin(t * 2.2) * 0.08) : 0;
      const treble = active ? Math.max(band.treble, 0.14 + Math.sin(t * 5.1) * 0.06) : 0;
      const k = intensityRef.current;

      const speed = active ? 1.4 : 0.16;
      group.rotation.y = t * 0.19 * speed + bass * 0.35; // 鼓点推着音核转向
      group.rotation.x = 0.22 + Math.sin(t * 0.22) * 0.12 * speed + mid * 0.1;
      ring1.rotation.z = t * (active ? 0.34 : 0.035) + treble * 0.5;
      ring2.rotation.z = -t * (active ? 0.25 : 0.025);

      /* 低频形变：顶点沿法线向外爆开（真实频谱驱动，「声音把球撑开」） */
      if (active && bass > 0.02) {
        const pos = sphereGeo.attributes.position as THREE.BufferAttribute;
        const arr = pos.array as Float32Array;
        const disp = bass * 1.9 * k;
        for (let i = 0; i < arr.length; i += 3) {
          const ox = basePositions[i], oy = basePositions[i + 1], oz = basePositions[i + 2];
          const inv = 1 / Math.hypot(ox, oy, oz);
          arr[i] = ox + ox * inv * disp * (0.7 + 0.3 * Math.sin(t * 6 + i));
          arr[i + 1] = oy + oy * inv * disp * (0.7 + 0.3 * Math.cos(t * 5.2 + i));
          arr[i + 2] = oz + oz * inv * disp;
        }
        pos.needsUpdate = true;
      } else {
        sphereGeo.attributes.position.needsUpdate = false;
      }

      const pulse = active ? 1 + bass * 0.14 * k : 1;
      sphere.scale.setScalar(pulse);
      inner.scale.setScalar(active ? 1 + Math.cos(t * 4.5) * 0.075 + bass * 0.2 : 1);
      heart.scale.setScalar(active ? 1 + bass * 0.55 * k : 0.92);
      heartMat.opacity = active ? 0.1 + bass * 0.3 + mid * 0.12 : 0.12;
      sphereMat.opacity = 0.38 + mid * 0.3; // 人声亮时线框更清晰
      ringMat.opacity = 0.42 + treble * 0.5; // 镲片闪烁时光环提亮
      particleMat.opacity = 0.7 + treble * 0.3;

      if (active) {
        const pos = particleGeo.attributes.position as THREE.BufferAttribute;
        const arr = pos.array as Float32Array;
        for (let i = 0; i < particleCount; i++) {
          const i3 = i * 3;
          const wv = Math.sin(t * 2.4 + i * 0.7) * 0.28 * (1 + bass * 1.6);
          arr[i3] = origins[i3] + wv;
          arr[i3 + 1] = origins[i3 + 1] + Math.cos(t * 1.8 + i) * 0.28 * (1 + mid * 1.2);
          arr[i3 + 2] = origins[i3 + 2] + wv;
        }
        pos.needsUpdate = true;
      }
      /* 相机随低频轻微推拉 + 随中频摇晃 → 屏幕外的「空间感」 */
      camera.position.z = 24 - bass * 1.4 * k;
      camera.position.x = Math.sin(t * 0.4) * mid * 1.1;
      camera.lookAt(0, 0, 0);

      renderer?.render(scene, camera);
    };
    animationFrameId = requestAnimationFrame(animate);

    const resize = () => {
      if (!renderer || !container.clientWidth || !container.clientHeight) return;
      camera.aspect = container.clientWidth / container.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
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
      renderer?.dispose();
      sphereGeo.dispose();
      innerGeo.dispose();
      ringGeo.dispose();
      ring2Geo.dispose();
      particleGeo.dispose();
      sphereMat.dispose();
      innerMat.dispose();
      heartMat.dispose();
      ringMat.dispose();
      ring2Mat.dispose();
      particleMat.dispose();
      if (renderer && container.contains(renderer.domElement)) container.removeChild(renderer.domElement);
    };
    // 挂载一次即可：audioGetter 实为稳定 ref 读取器，频谱每帧经 getLyricSpectrum(audioGetter) 现取
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      ref={containerRef}
      className={`relative flex h-full w-full items-center justify-center overflow-hidden rounded-full ${className}`}
      aria-hidden="true"
    >
      {fallback && (
        <div className="holo-orb-fallback relative h-4/5 w-4/5 rounded-full border border-cyan-100/35">
          <div className="absolute inset-[13%] rounded-full border border-violet-100/55" />
          <div className="absolute inset-[27%] rounded-full border border-white/30" />
          <div className="absolute inset-[35%] rounded-full bg-gradient-to-br from-cyan-200/45 via-violet-300/35 to-rose-300/40 blur-md" />
          <div className="absolute inset-[-8%] rounded-full border border-dashed border-cyan-100/30" />
        </div>
      )}
    </div>
  );
}
