/**
 * 按网络类型自动选择音质档位
 * ------------------------------------------------------------------
 * 实测背景（2026-10-31，真机逐档测量 Content-Length 反推码率）：
 *   br=128 → 128 kbps mp3
 *   br=320 → 321 kbps mp3
 *   br=740 → 1660 kbps flac
 * 无损比高品质多约 5 倍流量。固定用无损会在移动数据下既烧流量又更容易
 * 因带宽不足而卡顿；固定用 320k 则浪费了 WiFi 下本可享受的无损音质。
 *
 * 所以这里按连接类型给出目标档位，并保留「用户显式选择优先」的原则：
 * 自动策略只在用户没有手动锁定音质时生效。
 *
 * 本模块是零依赖纯函数，便于直接用 Node 测试。
 */

/** 连接类型，取自 Capacitor Network 或 navigator.connection */
export type ConnectionKind = "wifi" | "cellular" | "ethernet" | "unknown" | "none";

/** 蜂窝网络世代，用于在移动数据内部再做区分 */
export type CellularGeneration = "2g" | "3g" | "4g" | "5g" | "unknown";

/** 本模块关心的音质档位子集（与 platforms.ts 的 QualityKey 对应） */
export type AutoQuality = "128k" | "320k" | "flac";

export interface NetworkState {
  kind: ConnectionKind;
  /** 仅蜂窝网络有意义 */
  generation?: CellularGeneration;
  /** 用户在系统层面开启了「省流量模式」 */
  saveData?: boolean;
}

export interface QualityDecision {
  quality: AutoQuality;
  /** 给用户看的中文理由，直接用于提示文案 */
  reason: string;
}

/**
 * 决定目标音质。
 *
 * 规则（从高优先级到低）：
 *   1. 省流量模式：无条件降到 128k，这是用户的系统级明确意愿；
 *   2. 无网络：保持 128k，减少恢复连接后的首包体积；
 *   3. WiFi / 以太网：无损；
 *   4. 蜂窝 5G：无损（带宽足够）；
 *   5. 蜂窝 4G：320k（够听且流量可控）；
 *   6. 蜂窝 2G/3G：128k；
 *   7. 未知：320k，取中间值最稳。
 */
export function decideQuality(state: NetworkState): QualityDecision {
  if (state.saveData) {
    return { quality: "128k", reason: "已开启省流量模式，使用标准音质" };
  }
  if (state.kind === "none") {
    return { quality: "128k", reason: "当前无网络连接，暂用标准音质" };
  }
  if (state.kind === "wifi" || state.kind === "ethernet") {
    return { quality: "flac", reason: "WiFi 网络，已切换无损音质" };
  }
  if (state.kind === "cellular") {
    const gen = state.generation ?? "unknown";
    if (gen === "5g") return { quality: "flac", reason: "5G 网络，已切换无损音质" };
    if (gen === "4g") return { quality: "320k", reason: "4G 移动数据，使用高品质音质" };
    if (gen === "2g" || gen === "3g") {
      return { quality: "128k", reason: "移动网络较慢，使用标准音质以减少卡顿" };
    }
    return { quality: "320k", reason: "移动数据，使用高品质音质" };
  }
  return { quality: "320k", reason: "网络类型未知，使用高品质音质" };
}

/**
 * 把 navigator.connection 的 effectiveType 归一成本模块的世代枚举。
 * Web 端只能拿到这个近似值，Capacitor 侧能拿到更准确的连接类型。
 */
export function normalizeEffectiveType(effectiveType: string | undefined): CellularGeneration {
  switch ((effectiveType || "").toLowerCase()) {
    case "slow-2g":
    case "2g":
      return "2g";
    case "3g":
      return "3g";
    case "4g":
      return "4g";
    case "5g":
      return "5g";
    default:
      return "unknown";
  }
}

/**
 * 是否需要为新的网络状态调整音质。
 *
 * 只有目标档位真的变化时才返回 true，避免网络事件抖动导致反复切换音源
 * ——切换会打断正在播放的流，频繁切换比音质略低难受得多。
 */
export function shouldSwitchQuality(current: string, next: AutoQuality): boolean {
  return current !== next;
}

/**
 * 自动策略是否适用。
 *
 * 用户显式挑过音质就不再自动改动：尊重明确意愿优先于自动优化。
 * 这也是为什么设置里要单独存一个「是否自动」的开关，而不是靠猜。
 */
export function autoQualityApplies(autoEnabled: boolean, userLocked: boolean): boolean {
  return autoEnabled && !userLocked;
}
