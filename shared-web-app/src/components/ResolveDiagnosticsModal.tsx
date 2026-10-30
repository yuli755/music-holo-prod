"use client";

import React from "react";
import { AlertTriangle, Braces, ChevronDown, Radio, RefreshCcw, ServerCrash, X } from "lucide-react";
import type { MusicInfo, ResolveAttempt } from "@/types/music";
import { ERROR_META, type ErrorCode } from "@/lib/errors";

interface ResolveFailure {
  code?: string;
  error?: string;
  platform?: string;
  attempts?: ResolveAttempt[];
  lxMusicInfo?: Record<string, unknown> | null;
  suggestions?: string[];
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

export default function ResolveDiagnosticsModal({
  isOpen,
  failure,
  track,
  onClose,
  onRetry128,
  onOpenSourceManager,
}: Props) {
  if (!isOpen || !failure) return null;
  const attempts = failure.attempts ?? [];
  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
      <div className="animate-fade-in w-full max-w-[760px] overflow-hidden rounded-2xl bg-white text-[#333] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#eee] px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-rose-100 text-[#c20c0c]">
              <ServerCrash className="h-5 w-5" />
            </span>
            <div>
              <h2 className="font-bold">音源解析诊断</h2>
              <p className="text-xs text-[#888]">
                {codeLabel(failure.code)}
                {track ? ` · ${track.name} / ${track.artist}` : ""}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="rounded-full p-2 text-[#999] hover:bg-[#f5f5f5]">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid max-h-[70vh] grid-cols-1 gap-4 overflow-y-auto p-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="space-y-3">
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5">
              <div className="mb-1.5 flex items-center gap-2 text-sm font-semibold text-[#b20b0b]">
                <AlertTriangle className="h-4 w-4" /> 错误详情
              </div>
              <p className="break-words text-xs leading-relaxed text-[#7a2525]">{failure.error || "未知解析错误"}</p>
            </div>

            {attempts.length > 0 && (
              <details className="group rounded-xl border border-[#eee] bg-white" open>
                <summary className="flex cursor-pointer list-none items-center gap-2 px-3.5 py-2.5 text-sm font-semibold">
                  <Radio className="h-4 w-4 text-[#c20c0c]" />
                  解析尝试轨迹（{attempts.length}）
                  <ChevronDown className="ml-auto h-4 w-4 text-[#bbb] transition-transform group-open:rotate-180" />
                </summary>
                <ol className="max-h-56 space-y-2 overflow-y-auto border-t border-[#f0f0f0] p-3.5">
                  {attempts.map((item, index) => (
                    <li key={`${item.sourceId}-${index}`} className="rounded-lg border border-[#eee] p-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-semibold">
                          {index + 1}. {item.sourceName}
                        </span>
                        <span className={`shrink-0 ${item.success ? "text-emerald-600" : "text-[#c20c0c]"}`}>
                          {item.success ? "成功" : "失败"}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[#777]">音质：{item.quality || "default"}</p>
                      {item.error && <p className="mt-1 break-words text-[#999]">{item.error}</p>}
                    </li>
                  ))}
                </ol>
              </details>
            )}

            {!!failure.suggestions?.length && (
              <div className="rounded-xl border border-[#eee] bg-white p-3.5">
                <h3 className="mb-2 text-sm font-semibold">建议处理方式</h3>
                <ul className="list-inside list-disc space-y-1.5 text-xs leading-relaxed text-[#666]">
                  {failure.suggestions.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="flex max-h-[52vh] min-h-[260px] flex-col overflow-hidden rounded-xl bg-[#171717] text-white md:max-h-none">
            <div className="flex shrink-0 items-center gap-2 border-b border-white/10 px-4 py-2.5 text-xs text-white/70">
              <Braces className="h-3.5 w-3.5 text-[#ff6b6b]" />
              实际传给脚本的 musicInfo
            </div>
            <pre className="no-scrollbar flex-1 overflow-auto p-4 text-[11px] leading-relaxed text-[#d7e6f5]">
              {JSON.stringify(failure.lxMusicInfo ?? track ?? {}, null, 2)}
            </pre>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-[#eee] bg-[#fafafa] px-6 py-4">
          <button onClick={onOpenSourceManager} className="text-xs text-[#c20c0c] hover:underline">
            打开音源管理并测试脚本
          </button>
          <div className="flex gap-2">
            <button onClick={onClose} className="rounded-lg border border-[#ddd] px-4 py-2 text-sm text-[#666] hover:bg-white">
              关闭
            </button>
            <button
              onClick={onRetry128}
              className="flex items-center gap-2 rounded-lg bg-[#c20c0c] px-4 py-2 text-sm font-semibold text-white hover:bg-[#d51717]"
            >
              <RefreshCcw className="h-4 w-4" /> 用 128k 重试
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
