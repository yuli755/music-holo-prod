"use client";

import React from "react";
import { AlertTriangle, Braces, Check, ChevronDown, Copy, Radio, RefreshCcw, ServerCrash, X } from "lucide-react";
import type { MusicInfo, ResolveAttempt } from "@/types/music";
import { ERROR_META, type ErrorCode } from "@/lib/errors";

interface ResolveFailure {
  code?: string;
  error?: string;
  platform?: string;
  attempts?: ResolveAttempt[];
  lxMusicInfo?: Record<string, unknown> | null;
  suggestions?: string[];
  /**
   * 跨平台匹配结论：匹配到哪首、或为什么没匹配。
   * 「为什么这首 QQ 的歌放不了」多数答案在这里。
   */
  matchNote?: string;
}

interface Props {
  isOpen: boolean;
  failure: ResolveFailure | null;
  track: MusicInfo | null;
  onClose: () => void;
  onRetry128: () => void;
  onOpenSourceManager: () => void;
}

/** 错误码标题统一取自全站错误字典，避免多处重复维护 */
const codeLabel = (code?: string) =>
  (code && ERROR_META[code as ErrorCode]?.title) || "解析失败";

/**
 * 把技术错误码翻译成用户能行动的结论。
 *
 * 面板会列出 3~5 条失败轨迹，但多数用户不会去读它们；
 * 一句「最可能的原因 + 该做什么」比十条技术细节有用。
 */
const VERDICT: Record<string, { headline: string; action: string }> = {
  UPSTREAM_UNAVAILABLE: {
    headline: "音源服务当前不可用",
    action: "多半是暂时的，点「重试」或稍后再试；持续失败可在音源中枢换一个音源。",
  },
  NO_AUDIO_URL: {
    headline: "所有通道都没拿到可播放地址",
    action: "该曲目可能需要会员或已下架。换个音质重试，或从其他平台搜索同一首歌。",
  },
  NO_AUTHORIZED_SOURCE: {
    headline: "还没有可用的音源脚本",
    action: "到音源中枢导入一个 LX 音源，导入后会自动启用。",
  },
  UNSUPPORTED_PLATFORM: {
    headline: "当前音源不支持这个平台",
    action: "切换到声明支持该平台的音源，或在设置里打开「智能路由」。",
  },
  ID_MISMATCH: {
    headline: "曲目信息与实际不符",
    action: "这条记录可能来自旧缓存或历史数据，请重新搜索并从实时结果中选择。",
  },
  NETWORK_ERROR: {
    headline: "网络请求失败",
    action: "检查网络连接后点「重试」。",
  },
  SOURCE_ERROR: {
    headline: "音源脚本执行出错",
    action: "到音源中枢的试听台测试该脚本，或换用其他音源。",
  },
};

function verdictFor(code?: string): { headline: string; action: string } | null {
  if (!code) return null;
  return VERDICT[code] ?? null;
}

export default function ResolveDiagnosticsModal({
  isOpen,
  failure,
  track,
  onClose,
  onRetry128,
  onOpenSourceManager,
}: Props) {
  const [copied, setCopied] = React.useState(false);
  /** musicInfo JSON 在移动端默认折叠，避免双层滚动；桌面端由 CSS 强制展开 */
  const [jsonOpen, setJsonOpen] = React.useState(false);
  if (!isOpen || !failure) return null;
  const attempts = failure.attempts ?? [];

  /**
   * 一键复制诊断摘要。
   * 目的：用户遇到「放不了」时，粘贴一段文本就能让问题可定位，
   * 不必口头描述现象、也不必去找导出文件。
   */
  const copySummary = async () => {
    const lines = [
      "Music Holo 播放诊断",
      `时间：${new Date().toLocaleString()}`,
      track ? `曲目：${track.name} - ${track.artist}（${track.platform} ${track.id}）` : "曲目：未知",
      `错误码：${failure.code ?? "UNKNOWN"}（${codeLabel(failure.code)}）`,
      `错误详情：${failure.error || "无"}`,
      failure.matchNote ? `跨平台匹配：${failure.matchNote}` : "",
      attempts.length ? `尝试轨迹（${attempts.length}）：` : "",
      ...attempts.map(
        (a, i) => `  ${i + 1}. ${a.sourceName}｜音质 ${a.quality || "-"}｜${a.success ? "成功" : "失败"}${a.error ? `｜${a.error}` : ""}`
      ),
      failure.suggestions?.length ? "建议：" : "",
      ...(failure.suggestions ?? []).map((s) => `  - ${s}`),
    ].filter(Boolean);
    const text = lines.join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      globalThis.setTimeout(() => setCopied(false), 2000);
    } catch {
      // 剪贴板不可用（旧 WebView / 无权限）：退化为选中文本让用户手动复制
      globalThis.prompt?.("复制以下诊断信息：", text);
    }
  };

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
      <div className="animate-fade-in w-full max-w-[760px] overflow-hidden rounded-2xl bg-[var(--holo-surface)] text-[var(--holo-text-strong)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--holo-border)] px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-rose-100 text-[var(--holo-red)]">
              <ServerCrash className="h-5 w-5" />
            </span>
            <div>
              <h2 className="font-bold">音源解析诊断</h2>
              <p className="text-xs text-[var(--holo-text-subtle)]">
                {codeLabel(failure.code)}
                {track ? ` · ${track.name} / ${track.artist}` : ""}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="rounded-full p-2 text-[var(--holo-text-subtle)] hover:bg-[var(--holo-surface-hover)]">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid max-h-[70vh] grid-cols-1 gap-4 overflow-y-auto p-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="space-y-3">
            {/* 结论先行：用户先知道「为什么」和「怎么办」，技术轨迹放在下面 */}
            {(() => {
              const verdict = verdictFor(failure.code);
              if (!verdict) return null;
              return (
                <div
                  data-testid="diagnostics-verdict"
                  className="rounded-xl border border-amber-200 bg-amber-50 p-3.5"
                >
                  <div className="mb-1 text-sm font-semibold text-amber-800">{verdict.headline}</div>
                  <p className="text-xs leading-relaxed text-amber-700">{verdict.action}</p>
                </div>
              );
            })()}

            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5">
              <div className="mb-1.5 flex items-center gap-2 text-sm font-semibold text-[var(--holo-red)]">
                <AlertTriangle className="h-4 w-4" /> 错误详情
              </div>
              <p className="break-words text-xs leading-relaxed text-[var(--holo-text-muted)]">{failure.error || "未知解析错误"}</p>
            </div>

            {/* 跨平台匹配结论：回答「为什么这首非网易云的歌放不了」 */}
            {failure.matchNote && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5">
                <div className="mb-1.5 flex items-center gap-2 text-sm font-semibold text-amber-800">
                  <RefreshCcw className="h-4 w-4" /> 跨平台匹配
                </div>
                <p className="break-words text-xs leading-relaxed text-amber-700">{failure.matchNote}</p>
              </div>
            )}

            {attempts.length > 0 && (
              <details className="group rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface)]" open>
                <summary className="flex cursor-pointer list-none items-center gap-2 px-3.5 py-2.5 text-sm font-semibold">
                  <Radio className="h-4 w-4 text-[var(--holo-red)]" />
                  解析尝试轨迹（{attempts.length}）
                  <ChevronDown className="ml-auto h-4 w-4 text-[var(--holo-text-subtle)] transition-transform group-open:rotate-180" />
                </summary>
                <ol className="max-h-56 space-y-2 overflow-y-auto border-t border-[var(--holo-border)] p-3.5">
                  {attempts.map((item, index) => (
                    <li key={`${item.sourceId}-${index}`} className="rounded-lg border border-[var(--holo-border)] p-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-semibold">
                          {index + 1}. {item.sourceName}
                        </span>
                        <span className={`shrink-0 ${item.success ? "text-emerald-600" : "text-[var(--holo-red)]"}`}>
                          {item.success ? "成功" : "失败"}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[var(--holo-text-muted)]">音质：{item.quality || "default"}</p>
                      {item.error && <p className="mt-1 break-words text-[var(--holo-text-subtle)]">{item.error}</p>}
                    </li>
                  ))}
                </ol>
              </details>
            )}

            {!!failure.suggestions?.length && (
              <div className="rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface)] p-3.5">
                <h3 className="mb-2 text-sm font-semibold">建议处理方式</h3>
                <ul className="list-inside list-disc space-y-1.5 text-xs leading-relaxed text-[var(--holo-text-muted)]">
                  {failure.suggestions.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/*
            移动端：musicInfo JSON 默认折叠。
            面板本身有外层滚动，JSON 高达数十行，展开时会挤掉真正重要的
            结论与轨迹，并形成「面板 + 内容」双层滚动。
            桌面端空间充裕，始终展开（summary 不可点击）。
          */}
          <div className="overflow-hidden rounded-xl bg-[#171717] text-white">
            <button
              type="button"
              onClick={() => setJsonOpen((v) => !v)}
              aria-expanded={jsonOpen}
              data-testid="diagnostics-json-toggle"
              className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-xs text-white/70 md:pointer-events-none"
            >
              <Braces className="h-3.5 w-3.5 text-[#ff6b6b]" />
              实际传给脚本的 musicInfo
              <ChevronDown
                className={`ml-auto h-4 w-4 text-white/40 transition-transform md:hidden ${jsonOpen ? "rotate-180" : ""}`}
              />
            </button>
            <pre
              className={`no-scrollbar max-h-[52vh] overflow-auto border-t border-white/10 p-4 text-[11px] leading-relaxed text-sky-200 md:block md:max-h-none ${jsonOpen ? "block" : "hidden"}`}
            >
              {JSON.stringify(failure.lxMusicInfo ?? track ?? {}, null, 2)}
            </pre>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-[var(--holo-border)] bg-[var(--holo-surface-sunken)] px-6 py-4">
          <button onClick={onOpenSourceManager} className="text-xs text-[var(--holo-red)] hover:underline">
            打开音源管理并测试脚本
          </button>
          <div className="flex gap-2">
            {/* 一键复制：把「你说不清的现象」变成「一粘贴就能定位的文本」 */}
            <button
              onClick={() => void copySummary()}
              data-testid="diagnostics-copy"
              className="flex items-center gap-2 rounded-lg border border-[var(--holo-border)] px-4 py-2 text-sm text-[var(--holo-text-muted)] transition hover:bg-[var(--holo-surface)]"
            >
              {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
              {copied ? "已复制" : "复制诊断"}
            </button>
            <button onClick={onClose} className="rounded-lg border border-[var(--holo-border)] px-4 py-2 text-sm text-[var(--holo-text-muted)] hover:bg-[var(--holo-surface)]">
              关闭
            </button>
            <button
              onClick={onRetry128}
              className="flex items-center gap-2 rounded-lg bg-[var(--holo-fill)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--holo-fill)]"
            >
              <RefreshCcw className="h-4 w-4" /> 用 128k 重试
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
