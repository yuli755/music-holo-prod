/**
 * WebAudio 保活参数回归。
 *
 * 钉住两条真机验证过的约束：
 *  1. 振幅必须非零 —— 零振幅会被 Chromium 判为静音会话，后台约 19 分钟后
 *     页面仍被 page freeze，宏任务（timer/fetch/桥回调）停摆，预置耗尽即停播；
 *  2. 频率必须远低于人耳下限 —— 用户不该听见任何保活声。
 */

import { register } from "node:module";
import { check, finish } from "./harness.mjs";

register(new URL("./aliasHooks.mjs", import.meta.url));

const { KEEP_ALIVE_FREQUENCY_HZ, KEEP_ALIVE_GAIN } = await import("../../../src/lib/keepAlive.ts");

console.log("WebAudio 保活参数");

check("振幅非零（否则 Chromium 判静音并冻结页面）", KEEP_ALIVE_GAIN > 0, true);
check("振幅足够低（听不见）", KEEP_ALIVE_GAIN <= 0.2, true);
check("频率低于人耳下限 20 Hz", KEEP_ALIVE_FREQUENCY_HZ > 0 && KEEP_ALIVE_FREQUENCY_HZ < 20, true);

finish();
