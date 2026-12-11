/**
 * 画中画（PiP）决策逻辑回归测试。
 *
 * 钉住三条核心语义：
 *  1. 非原生 / 平台不支持 / API 过低 → 不渲染按钮、不可进入；
 *  2. 未在播放 → 按钮可显示但不可进入（没有播放内容进 PiP 没意义）；
 *  3. 已在 PiP → 不可重复进入，reason 给出 already-in-pip。
 * 与 mediaSync / mediaProgress 的测试套路一致：纯函数 + 边界值。
 */

import { register } from "node:module";
import { check, finish } from "./harness.mjs";

register(new URL("./aliasHooks.mjs", import.meta.url));

const { decidePiP, buildPiPParams, PIP_MIN_API } = await import("../../../src/lib/pipDecision.ts");

console.log("画中画决策逻辑");

check("Android 播放中可进入", decidePiP({
  isNative: true, platform: "android", apiLevel: 33, playing: true, inPiP: false,
}).canEnter, true);

check("非原生环境不渲染按钮", decidePiP({
  isNative: false, platform: "android", apiLevel: 33, playing: true, inPiP: false,
}).showButton, false);

check("非原生环境 reason 为 not-native", decidePiP({
  isNative: false, platform: "android", apiLevel: 33, playing: true, inPiP: false,
}).reason, "not-native");

check("iOS 平台不支持 PiP", decidePiP({
  isNative: true, platform: "ios", apiLevel: 33, playing: true, inPiP: false,
}).reason, "platform-unsupported");

check("API 低于 26 不支持", decidePiP({
  isNative: true, platform: "android", apiLevel: PIP_MIN_API - 1, playing: true, inPiP: false,
}).reason, "api-too-low");

check("API 边界值 26 支持", decidePiP({
  isNative: true, platform: "android", apiLevel: PIP_MIN_API, playing: true, inPiP: false,
}).canEnter, true);

check("未播放时按钮显示但不可进入", (() => {
  const d = decidePiP({ isNative: true, platform: "android", apiLevel: 33, playing: false, inPiP: false });
  return d.showButton && !d.canEnter && d.reason === "not-playing";
})(), true);

check("已在 PiP 时不可重复进入", (() => {
  const d = decidePiP({ isNative: true, platform: "android", apiLevel: 33, playing: true, inPiP: true });
  return !d.canEnter && d.showButton && d.reason === "already-in-pip";
})(), true);

check("参数构建：空标题回落应用名", buildPiPParams({ title: "", subtitle: "", artwork: "" }).title, "Music Holo");

check("参数构建：去空白与空封面兜底", (() => {
  const p = buildPiPParams({ title: "  晴天 ", subtitle: " 周杰伦 ", artwork: "  " });
  return p.title === "晴天" && p.subtitle === "周杰伦" && p.artwork === "";
})(), true);

check("参数构建：artwork 保留有效直链", buildPiPParams({
  title: "晴天", subtitle: "周杰伦", artwork: "https://img.test/a.jpg",
}).artwork, "https://img.test/a.jpg");

finish();
