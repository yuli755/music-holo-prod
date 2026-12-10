/**
 * App 端音源清单规范化
 * ------------------------------------------------------------------
 * 内置源（id=0）自 3.0.0 起携带真实 LX 多通道脚本并默认启用：
 * 网易云解析先走端侧 LX 运行时，失败再退回宿主的公开直链通道。
 *
 * 这里做成独立纯模块的原因：
 *   1. 旧版本存储里的内置源 code 是空占位，升级后必须自动刷新成新脚本，
 *      否则用户升级了却还在用旧行为；
 *   2. 纯函数便于 Node 直跑测试（不依赖 Capacitor / localStorage）。
 */

import type { CustomSourceScript } from "@/types/music";
import { BUILTIN_LX_SOURCE_CODE } from "./defaultScripts.ts";

export const BUILTIN_SOURCE_ID = 0;

/** 当前版本内置源的固定形状 */
export function builtinAppSource(): CustomSourceScript {
  return {
    id: BUILTIN_SOURCE_ID,
    name: "Holo 多通道高可用直链源",
    code: BUILTIN_LX_SOURCE_CODE,
    description: "App 内置公开直链通道（官方 enhance + 星海 + GD 竞速）",
    version: "3.0.0",
    author: "Music Holo",
    enabled: true,
    supportedPlatforms: ["netease"],
    isBuiltin: true,
  };
}

/**
 * 规范化存储中的音源列表。
 *
 * - 内置源始终使用当前版本内置脚本（自动升级）；
 * - 内置源必须存在且唯一（旧数据可能把它删掉）；
 * - 用户导入的脚本逐条补齐缺失字段（早期版本没有 version / author）。
 */
export function normalizeAppSources(raw: unknown): CustomSourceScript[] {
  const builtin = builtinAppSource();
  if (!Array.isArray(raw)) return [builtin];

  const userSources: CustomSourceScript[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const value = item as Record<string, unknown>;
    if (!!value.isBuiltin || Number(value.id) === BUILTIN_SOURCE_ID) continue;
    userSources.push({
      id: Number(value.id) || Date.now(),
      name: String(value.name || "未命名音源"),
      code: String(value.code || ""),
      description: String(value.description || ""),
      version: String(value.version || "1.0.0"),
      author: String(value.author || "本机用户"),
      enabled: value.enabled !== false,
      supportedPlatforms: Array.isArray(value.supportedPlatforms)
        ? (value.supportedPlatforms as string[])
        : ["netease"],
      isBuiltin: false,
    } as CustomSourceScript);
  }
  return [builtin, ...userSources];
}

/** 选取用于端侧解析的脚本：已启用且声明支持该平台 > 任一支持该平台的可用脚本 */
export function pickActiveSourceCode(
  sources: readonly CustomSourceScript[],
  platform: string
): string {
  const usable = sources.filter((item) => item.code && item.code.trim());
  if (!usable.length) return "";
  const supports = (item: CustomSourceScript) =>
    !item.supportedPlatforms?.length || item.supportedPlatforms.includes(platform);
  const enabled = usable.find((item) => item.enabled && supports(item));
  if (enabled) return enabled.code;
  const declared = usable.find(supports);
  return declared ? declared.code : "";
}
