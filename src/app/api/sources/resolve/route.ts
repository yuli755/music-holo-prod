import { NextResponse } from "next/server";
import { checkAdmin } from "@/lib/adminAuth";
import { getCandidateSources, type ResolvedSourceCode } from "@/lib/sourceStore";
import { executeSourceScript } from "@/lib/orchestrator";
import { extractUrl, isLxScript, loadLxScript, requestMusicUrl } from "@/lib/lxRuntime";
import { getPlatform, toLxMusicInfo, type QualityKey } from "@/lib/platforms";
import { probeAudioUrl, resolvePublicDirectLink } from "@/lib/publicChannels";
import { findNeteaseEquivalentDetailed } from "@/lib/crossPlatform";
import { sizeMatchesDuration, verifyNeteaseIdentity, type RealSongInfo } from "@/lib/identity";
import type { MusicInfo, ResolveAttempt, ResolvedAudioResult } from "@/types/music";
import { ERROR_CODE, ERROR_META, inferErrorCode, type ErrorCode } from "@/lib/errors";
import { isHealthCircuitOpen, recordHealthEvent } from "@/lib/healthEvents";

const guessFormat = (url: string) => {
  const m = url.match(/\.(flac|m4a|mp3|ogg|aac|wav)(?:$|\?)/i);
  return m ? m[1].toLowerCase() : "audio";
};

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * 解析结果缓存（进程内）。
 *
 * 为什么放进程内而不是 Redis/DB：URL 有效期只有 20~30 分钟，
 * 进程重启统统失效即可，不值得为它引入外部依赖。
 * 容量上限 500 条，超出后按插入顺序丢最旧的（Map 保序，天然 FIFO）。
 */
type CacheEntry = { data: ResolvedAudioResult; expiresAt: number };
const RESOLVE_CACHE = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 500;

function cachePut(key: string, data: ResolvedAudioResult) {
  if (RESOLVE_CACHE.size >= CACHE_MAX) {
    const oldest = RESOLVE_CACHE.keys().next().value;
    if (oldest !== undefined) RESOLVE_CACHE.delete(oldest);
  }
  RESOLVE_CACHE.set(key, { data, expiresAt: Date.now() + CACHE_TTL_MS });
}

// 全局解析熔断：保证服务端始终在 14s 内返回 JSON，
// 避免音源上游过慢时整个请求被前端代理网关超时切断（返回 HTML 错误页）
const RESOLVE_DEADLINE_MS = 14000;

/** 错误码推断与建议文案统一取自全站错误字典（src/lib/errors.ts），服务端与客户端同源 */
const reasonCode = (message: string): ErrorCode => inferErrorCode(message);

function suggestionsFor(code: string, platformName: string): string[] {
  const meta = ERROR_META[code as ErrorCode] ?? ERROR_META.UNKNOWN;
  // 在通用建议基础上附加平台上下文
  const contextual =
    code === ERROR_CODE.MISSING_NATIVE_ID || code === ERROR_CODE.UNSUPPORTED_PLATFORM
      ? [`当前平台：${platformName}`]
      : [];
  return [...meta.suggestions, ...contextual];
}

async function getCandidates(body: any, musicInfo: MusicInfo): Promise<ResolvedSourceCode[]> {
  if (typeof body?.customCode === "string" && body.customCode.trim()) {
    return [{ id: null, name: "编辑器测试脚本", code: body.customCode }];
  }
  const sourceId = Number(body?.sourceId) || null;
  return getCandidateSources({
    platform: musicInfo.platform,
    sourceId,
    auto: body?.sourceMode === "auto",
  });
}

/**
 * 统一解析编排：
 * 平台目录 musicInfo（保留原生 ID）→ 用户授权音源 → LX request/musicUrl → 音质降级 → 统一播放器。
 *
 * dryRun=true：只验证音源能力并返回将传入脚本的 LX musicInfo JSON，不请求音频。
 */
export async function POST(request: Request) {
  const startedAt = Date.now();
  const attempts: ResolveAttempt[] = [];
  let lastLxInfo: Record<string, unknown> | null = null;
  let platformName = "当前平台";
  /**
   * 分阶段耗时（ms）：用于回答"解析为什么慢"这类问题。
   * 之前排查一次播放卡顿，就是因为没有这个数据只能猜；
   * 现在每次响应都带上，慢在哪一段一眼可见。
   */
  const timings: Record<string, number> = {};
  /** 给一段异步逻辑计时的便捷封装 */
  const timed = async <T>(key: string, fn: () => Promise<T>): Promise<T> => {
    const t = Date.now();
    try {
      return await fn();
    } finally {
      timings[key] = (timings[key] ?? 0) + (Date.now() - t);
    }
  };
  // 身份校验结果：官方确认的曲目信息，以及用于体积校验的期望时长
  let verifiedTrack: RealSongInfo | null = null;
  let expectedDuration = 0;

  const orchestrate = async (): Promise<NextResponse> => {
    const body = await request.json();
    const musicInfo = body?.musicInfo as MusicInfo | undefined;
    if (!musicInfo?.id || !musicInfo?.platform) {
      return NextResponse.json(
        { success: false, error: "缺少规范化 musicInfo（需要 id 与 platform）" },
        { status: 400 }
      );
    }

    const platform = getPlatform(musicInfo.platform);
    platformName = platform?.name ?? musicInfo.platform;
    const lxKey = platform?.lxKey ?? null;
    const preferred = (typeof body?.quality === "string" ? body.quality : "320k") as QualityKey;

    // ===== 安全闸门：customCode 允许请求者直接注入服务端执行的脚本（vm 非安全边界）=====
    // 仅试听台"编辑器测试脚本"场景使用；已配置 ADMIN_TOKEN 时必须持令牌，防止未认证 RCE。
    if (typeof body?.customCode === "string" && body.customCode.trim()) {
      const denied = await checkAdmin(request);
      if (denied) return denied;
    }

    // ===== 曲目身份校验①：ID ↔ 标题 =====
    // 网易云曲目先查官方详情，确认该 ID 真的是用户选中的那首歌；不符则拒绝解析，绝不播放错歌
    if (musicInfo.platform === "netease" && body?.verifyIdentity !== false && !body?.customCode) {
      const identity = await timed("identity", () =>
        verifyNeteaseIdentity(String(musicInfo.id), musicInfo.name)
      );
      if (identity.status === "mismatch") {
        return NextResponse.json(
          {
            success: false,
            code: "ID_MISMATCH",
            error: `曲目身份校验未通过：${identity.reason}`,
            platform: platformName,
            realTrack: identity.real,
            attempts: [
              {
                sourceId: null,
                sourceName: "曲目身份校验",
                quality: preferred,
                success: false,
                error: identity.reason,
              },
            ],
            suggestions: [
              "该条目的平台 ID 与标题不符（多为旧版缓存或历史记录中的脏数据）",
              "请重新搜索该歌曲，从实时搜索结果中选择",
            ],
          },
          { status: 409 }
        );
      }
      if (identity.status === "match" && identity.real) {
        verifiedTrack = identity.real;
        // 以官方时长为准，供后续体积校验使用
        if (identity.real.duration > 0) expectedDuration = identity.real.duration;
      }
    }

    // 无 LX key 的平台（如 B 站）：跳过音源阶段，直接进入跨平台换源
    if (!lxKey) {
      attempts.push({
        sourceId: null,
        sourceName: "LX 音源阶段",
        quality: preferred,
        success: false,
        error: `${platformName} 不在 LX 在线音源协议范围内（wy/tx/kg/kw/mg/qs），尝试跨平台换源`,
      });
    }

    const candidates = lxKey ? await timed("candidates", () => getCandidates(body, musicInfo)) : [];
    if (lxKey && !candidates.length) {
      attempts.push({
        sourceId: null,
        sourceName: "LX 音源阶段",
        quality: preferred,
        success: false,
        error: `没有已授权且支持 ${platformName} 的音源`,
      });
    }

    // 诊断辅助：debug=true 时在响应中附带候选链快照
    const debugInfo = body?.debug
      ? { debugCandidates: candidates.map((c: any) => ({ id: c.id, name: c.name, enabled: c.enabled })) }
      : {};

    // ===== 单源解析与校验执行器 =====
    const attemptCandidate = async (src: any): Promise<{
      ok: boolean;
      data?: any;
      attempts: typeof attempts;
      lxInfo?: any;
    }> => {
      const localAttempts: typeof attempts = [];
      const circuitId = `source:${src.id ?? src.name ?? "custom"}`;
      if (isHealthCircuitOpen(circuitId)) {
        localAttempts.push({ sourceId: src.id, sourceName: src.name, quality: preferred, success: false, error: "音源处于冷却熔断状态，等待恢复探测" });
        return { ok: false, attempts: localAttempts };
      }
      try {
        if (!isLxScript(src.code)) {
          const legacy = await executeSourceScript(src.code, musicInfo);
          const url = extractUrl(legacy);
          const legacyProbe =
            body?.probe === false ? { ok: true } : await probeAudioUrl(url);
          if (!legacyProbe.ok) {
            localAttempts.push({
              sourceId: src.id,
              sourceName: src.name,
              quality: legacy.quality,
              success: false,
              error: `直链探针未通过：${legacyProbe.reason ?? "非音频响应"}`,
            });
            void recordHealthEvent({ endpointId: `source:${src.id ?? "custom"}`, scope: "resolve", ok: false, latencyMs: Date.now() - startedAt, error: localAttempts.at(-1)?.error, platform: musicInfo.platform, quality: preferred });
            return { ok: false, attempts: localAttempts };
          }
          localAttempts.push({ sourceId: src.id, sourceName: src.name, quality: legacy.quality, success: true });
          return {
            ok: true,
            data: {
              url,
              quality: legacy.quality,
              requestedQuality: preferred,
              sourceId: src.id,
              sourceName: legacy.sourceName ?? src.name,
              format: legacy.format ?? guessFormat(url),
              engine: "legacy",
              lxMusicInfo: musicInfo,
            },
            attempts: localAttempts,
          };
        }

        if (!lxKey) {
          return { ok: false, attempts: localAttempts };
        }

        const loaded = await loadLxScript(src.code);
        const sourceDef = loaded.sources[lxKey];
        if (!sourceDef) {
          localAttempts.push({
            sourceId: src.id,
            sourceName: loaded.meta.name || src.name,
            success: false,
            error: `未声明 ${lxKey} 平台源`,
          });
          return { ok: false, attempts: localAttempts };
        }

        const lxInfo = toLxMusicInfo(musicInfo, sourceDef.qualitys);

        const result = await requestMusicUrl(loaded, lxKey, lxInfo, preferred);

        // 交付前探针：确认拿到的是真实音频流，过滤失效/404页面
        let probeOk = true;
        let probeDetail = "";
        let probeMeta: { contentType?: string; contentLength?: number } = {};
        if (body?.probe !== false && Date.now() - startedAt < RESOLVE_DEADLINE_MS - 3000) {
          const check = await timed("probe", () => probeAudioUrl(result.url));
          probeOk = check.ok;
          probeDetail = check.reason || "";
          probeMeta = { contentType: check.contentType, contentLength: check.contentLength };

          if (probeOk) {
            const sizeCheck = sizeMatchesDuration(
              check.contentLength,
              result.url,
              expectedDuration || Number(musicInfo.duration) || 0,
              check.contentType
            );
            if (!sizeCheck.ok) {
              probeOk = false;
              probeDetail = sizeCheck.reason || "音频时长与曲目不符";
            }
          }
        }

        result.attempts.forEach((item) =>
          localAttempts.push({
            sourceId: src.id,
            sourceName: loaded.meta.name || src.name,
            quality: item.quality,
            success: !item.error && probeOk,
            error: item.error ?? (probeOk ? undefined : `直链探针未通过：${probeDetail}`),
            ms: item.ms,
          })
        );

        if (!probeOk) {
          return { ok: false, attempts: localAttempts, lxInfo };
        }

        return {
          ok: true,
          data: {
            url: result.url,
            quality: result.quality,
            requestedQuality: preferred,
            sourceId: src.id,
            sourceName: `${loaded.meta.name || src.name} · ${sourceDef.name}`,
            format: guessFormat(result.url),
            engine: "lx",
            probed: true,
            contentType: probeMeta.contentType,
            contentLength: probeMeta.contentLength,
            lxMusicInfo: lxInfo,
            verified: verifiedTrack,
          },
          attempts: localAttempts,
          lxInfo,
        };
      } catch (error) {
        localAttempts.push({
          sourceId: src.id,
          sourceName: src.name,
          quality: preferred,
          success: false,
          error: messageOf(error),
        });
        return { ok: false, attempts: localAttempts };
      }
    };

    // 智能并发竞速池：前 4 个有效音源并发竞速，首个成功且通过探针校验的音源立即胜出交付
    const candidatePool = candidates.slice(0, 4);

    /**
     * 解析结果缓存 —— 治「同一首歌反复解析把上游打到限流」。
     *
     * 踩过的坑：为压低解析耗时做了压测，一分钟内对同一首歌打了十几次，
     * 结果 126.net 音频 CDN 直接回 403，后面连续 12 次解析全部失败。
     * 真实用户不会这样，但「单曲循环 / 上下曲切回同一首 / 播放失败重试」
     * 都足以造成同样的密集请求。
     *
     * 做法：曲目平台 + ID + 音质做键，成功后缓存 URL。
     * TTL 取 10 分钟 —— 网易云音频直链的签名（vuutv 参数）有效期约 20~30 分钟，
     * 取一半，宁可在临界点多解析一次，也不要把失效的链接交给播放器
     * （那会变成 MEDIA_ERR_SRC_NOT_SUPPORTED，用户听到的是"放不出来"，
     *   比慢一秒更难排查）。
     */
    const cacheKey = `${musicInfo.platform}|${musicInfo.id}|${preferred}`;
    const hit = RESOLVE_CACHE.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) {
      attempts.push({
        sourceId: hit.data.sourceId ?? null,
        sourceName: hit.data.sourceName ?? "缓存直链",
        quality: hit.data.quality ?? null,
        success: true,
      });
      return NextResponse.json({
        success: true,
        data: { ...hit.data, attempts, cached: true },
        ...debugInfo,
        timings: { cache: 0, ...timings },
        totalMs: Date.now() - startedAt,
      });
    }
    if (hit) RESOLVE_CACHE.delete(cacheKey); // 已过期，清掉避免 Map 无限增长

    if (body?.dryRun && candidatePool.length > 0) {
      const src = candidatePool[0];
      return NextResponse.json({
        success: true,
        dryRun: true,
        data: {
          sourceId: src.id,
          sourceName: src.name,
          platform: platform?.name,
          lxSource: lxKey,
          engine: isLxScript(src.code) ? "lx" : "legacy",
          requestedQuality: preferred,
          musicInfo,
        },
      });
    }

    if (candidatePool.length > 0) {
      let winner: { data: any; attempts: typeof attempts } | null = null;

      // 真正实现智能多源并发竞速（谁先解析成功通过探针就播放谁，消除排队串行延迟）
      await timed("race", () => new Promise<void>((resolveRace) => {
        let remaining = candidatePool.length;

        candidatePool.forEach((src) => {
          attemptCandidate(src)
            .then((res) => {
              attempts.push(...res.attempts);
              if (res.lxInfo) lastLxInfo = res.lxInfo;

              // 首个成功通过探针校验的音源立即胜出！
              if (res.ok && res.data && !winner) {
                winner = { data: res.data, attempts: res.attempts };
                resolveRace();
              }
            })
            .catch((err) => {
              attempts.push({
                sourceId: src.id,
                sourceName: src.name,
                quality: preferred,
                success: false,
                error: messageOf(err),
              });
            })
            .finally(() => {
              remaining--;
              if (remaining === 0) resolveRace();
            });
        });
      }));

      if (winner && (winner as any).data) {
        cachePut(cacheKey, (winner as any).data);
        return NextResponse.json({
          success: true,
          data: {
            ...(winner as any).data,
            attempts,
          },
          ...debugInfo,
          timings,
          totalMs: Date.now() - startedAt,
        });
      }
    }

    // ===== 宿主级「平台公开直链」兜底（快速换源）=====
    // 所有已授权自定义音源都未产出可播放直链时启用；每条直链交付播放器前先探针校验。
    if (body?.publicFallback !== false && Date.now() - startedAt < RESOLVE_DEADLINE_MS - 2500) {
      const remaining = RESOLVE_DEADLINE_MS - 2500 - (Date.now() - startedAt);
      const publicRes = await timed("publicFallback", () =>
        resolvePublicDirectLink(musicInfo, preferred, {
          probe: true,
          expectedDuration: expectedDuration || Number(musicInfo.duration) || 0,
          deadlineMs: Math.max(2000, Math.min(8000, remaining)),
        })
      );
      publicRes.trace.forEach((t) =>
        attempts.push({
          sourceId: null,
          sourceName: `公开直链 · ${t.channel}`,
          quality: preferred,
          success: t.ok,
          error: t.ok ? undefined : t.detail,
        })
      );
      if (publicRes.result) {
        const fallbackData: ResolvedAudioResult = {
          url: publicRes.result.url,
          quality: publicRes.result.quality,
          requestedQuality: preferred,
          sourceId: null,
          sourceName: publicRes.result.channel,
          format: guessFormat(publicRes.result.url),
          engine: "public-direct",
          probed: publicRes.result.probed,
          contentType: publicRes.result.contentType,
          contentLength: publicRes.result.contentLength,
          // 其余通过探针的通道地址，供播放器在媒体错误时逐个容灾
          candidates: publicRes.candidates,
          attempts,
          lxMusicInfo: lastLxInfo ?? toLxMusicInfo(musicInfo, []),
              verified: verifiedTrack,
        };
        cachePut(cacheKey, fallbackData);
        return NextResponse.json({
          success: true,
          data: fallbackData,
          ...debugInfo,
          timings,
          totalMs: Date.now() - startedAt,
        });
      }
    }

    // ===== 跨平台同曲换源（宿主能力）=====
    // QQ / 酷狗 / 酷我 / 咪咕 曲目在全部音源与公开通道均失败时，
    // 按歌名+歌手+时长在网易云匹配同一首歌，再走网易云通道解析。
    if (
      body?.crossPlatform !== false &&
      musicInfo.platform !== "netease" &&
      Date.now() - startedAt < RESOLVE_DEADLINE_MS - 4000
    ) {
      const outcome = await findNeteaseEquivalentDetailed(musicInfo, 6000);
      const match = outcome.match;
      if (match) {
        attempts.push({
          sourceId: null,
          sourceName: `跨平台换源 · 匹配到网易云「${match.musicInfo.name}」(${match.reason}，得分 ${match.score})`,
          quality: preferred,
          success: true,
        });
        const remaining = RESOLVE_DEADLINE_MS - 2000 - (Date.now() - startedAt);
        const viaNetease = await resolvePublicDirectLink(match.musicInfo, preferred, {
          probe: true,
          expectedDuration: Number(match.musicInfo.duration) || 0,
          deadlineMs: Math.max(2000, Math.min(8000, remaining)),
        });
        viaNetease.trace.forEach((t) =>
          attempts.push({
            sourceId: null,
            sourceName: `换源 · 网易云 · ${t.channel}`,
            quality: preferred,
            success: t.ok,
            error: t.ok ? undefined : t.detail,
          })
        );
        if (viaNetease.result) {
          const crossData: ResolvedAudioResult = {
            url: viaNetease.result.url,
            quality: viaNetease.result.quality,
            requestedQuality: preferred,
            sourceId: null,
            sourceName: `跨平台换源 → 网易云 · ${viaNetease.result.channel}`,
            format: guessFormat(viaNetease.result.url),
            engine: "cross-platform",
            probed: viaNetease.result.probed,
            contentType: viaNetease.result.contentType,
            contentLength: viaNetease.result.contentLength,
            candidates: viaNetease.candidates,
            substitute: {
                platform: "netease",
                id: match.musicInfo.id,
                name: match.musicInfo.name,
                artist: match.musicInfo.artist,
                score: match.score,
                reason: match.reason,
              },
              attempts,
              lxMusicInfo: lastLxInfo ?? toLxMusicInfo(musicInfo, []),
              verified: verifiedTrack,
            };
            cachePut(cacheKey, crossData);
            return NextResponse.json({
              success: true,
              data: crossData,
              ...debugInfo,
              timings,
              totalMs: Date.now() - startedAt,
            });
        }
      } else {
        const n = outcome.nearest;
        const detail = n
          ? `网易云最接近的是「${n.name} - ${n.artist}」(${n.reason}，得分 ${n.score} < 60)。原唱可能为 ${platformName} 独家版权，系统不会用翻唱冒充原唱`
          : outcome.searched === 0
          ? "网易云目录搜索无结果或超时"
          : "网易云目录中未找到同一首歌";
        attempts.push({
          sourceId: null,
          sourceName: "跨平台换源",
          quality: preferred,
          success: false,
          error: detail,
        });
      }
    }

    const finalError = attempts[attempts.length - 1]?.error || "所有授权音源均未返回音频直链";
    const code = reasonCode(finalError);
    return NextResponse.json(
      {
        success: false,
        code,
        error: finalError,
        platform: platformName,
        attempts,
        lxMusicInfo: lastLxInfo,
        suggestions: suggestionsFor(code, platformName),
        ...debugInfo,
        timings,
        totalMs: Date.now() - startedAt,
      },
      { status: code === "UNSUPPORTED_PLATFORM" ? 422 : 502 }
    );
  };

  try {
    // 全局熔断：即使某个音源脚本仍在缓慢执行，也保证 24s 内返回 JSON
    return await Promise.race([
      orchestrate(),
      new Promise<NextResponse>((resolve) =>
        setTimeout(
          () =>
            resolve(
              NextResponse.json(
                {
                  success: false,
                  code: "UPSTREAM_UNAVAILABLE",
                  error: `解析整体超过 ${RESOLVE_DEADLINE_MS / 1000}s（音源上游过慢），已提前熔断`,
                  platform: platformName,
                  attempts,
                  lxMusicInfo: lastLxInfo,
                  suggestions: [
                    "降低音质（如 128k）后重试",
                    "切换到「指定音源」减少尝试次数",
                    "音源远程服务可能繁忙，稍后再试",
                  ],
                },
                { status: 504 }
              )
            ),
          RESOLVE_DEADLINE_MS
        )
      ),
    ]);
  } catch (error: unknown) {
    const message = messageOf(error);
    const code = reasonCode(message);
    return NextResponse.json(
      {
        success: false,
        code,
        error: `音源脚本解析错误: ${message}`,
        platform: platformName,
        attempts,
        lxMusicInfo: lastLxInfo,
        suggestions: suggestionsFor(code, platformName),
      },
      { status: 500 }
    );
  }
}
