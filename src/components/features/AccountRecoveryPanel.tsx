"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Download,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { SECURITY_QUESTIONS } from "@/lib/accountRecoveryQuestions";
import { errMsg } from "@/lib/errors";

interface RecoveryStatus {
  recoveryCodesRemaining: number;
  securityQuestion: string | null;
  hasSecurityAnswer: boolean;
}

type Notice = { type: "ok" | "err"; text: string } | null;

async function postJson(url: string, body: Record<string, unknown>) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await response.json().catch(() => null);
  if (!response.ok || !json?.success) {
    throw new Error(json?.error || "操作失败，请稍后重试");
  }
  return json;
}

export default function AccountRecoveryPanel({
  userId: _userId,
}: {
  userId: number;
}) {
  const [status, setStatus] = useState<RecoveryStatus | null>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [question, setQuestion] = useState<string>(SECURITY_QUESTIONS[0]);
  const [customQuestion, setCustomQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const response = await fetch("/api/auth/recovery", { cache: "no-store" });
      const json = await response.json();
      if (response.ok && json?.success) setStatus(json.data);
    } catch {
      /* 页面其余部分仍可使用 */
    }
  }, []);


  useEffect(() => {
    const timer = globalThis.setTimeout(() => void loadStatus(), 0);
    return () => globalThis.clearTimeout(timer);
  }, [loadStatus]);

  const regenerate = async () => {
    if (!currentPassword) {
      setNotice({ type: "err", text: "请先输入当前密码" });
      return;
    }
    setBusy("regenerate");
    setNotice(null);
    try {
      const json = await postJson("/api/auth/recovery", {
        action: "regenerateRecoveryCodes",
        currentPassword,
      });
      setRecoveryCodes(json.data?.recoveryCodes ?? []);
      setCurrentPassword("");
      setNotice({ type: "ok", text: "新的恢复码已生成，旧恢复码已全部失效" });
      await loadStatus();
    } catch (error) {
      setNotice({ type: "err", text: errMsg(error) });
    } finally {
      setBusy(null);
    }
  };

  const saveQuestion = async () => {
    if (!currentPassword) {
      setNotice({ type: "err", text: "请先输入当前密码" });
      return;
    }
    const finalQuestion = customQuestion.trim() || question;
    if (finalQuestion.trim().length < 4) {
      setNotice({ type: "err", text: "密保问题至少需要 4 个字符" });
      return;
    }
    if (answer.trim().length < 2) {
      setNotice({ type: "err", text: "密保答案至少需要 2 个字符" });
      return;
    }
    setBusy("question");
    setNotice(null);
    try {
      await postJson("/api/auth/recovery", {
        action: "setSecurityQuestion",
        currentPassword,
        question: finalQuestion,
        answer,
      });
      setCurrentPassword("");
      setCustomQuestion("");
      setAnswer("");
      setNotice({ type: "ok", text: "密保问题已保存" });
      await loadStatus();
    } catch (error) {
      setNotice({ type: "err", text: errMsg(error) });
    } finally {
      setBusy(null);
    }
  };

  const clearQuestion = async () => {
    if (!currentPassword) {
      setNotice({ type: "err", text: "请先输入当前密码" });
      return;
    }
    setBusy("clear-question");
    try {
      await postJson("/api/auth/recovery", {
        action: "clearSecurityQuestion",
        currentPassword,
      });
      setCurrentPassword("");
      setNotice({ type: "ok", text: "密保问题已清除" });
      await loadStatus();
    } catch (error) {
      setNotice({ type: "err", text: errMsg(error) });
    } finally {
      setBusy(null);
    }
  };

  const copyCodes = async () => {
    if (!recoveryCodes) return;
    await navigator.clipboard.writeText(recoveryCodes.join("\n"));
    setNotice({ type: "ok", text: "恢复码已复制，请粘贴到安全的位置保存" });
  };

  const downloadCodes = () => {
    if (!recoveryCodes) return;
    const blob = new Blob(
      [`Music Holo 账号恢复码（每组仅可使用一次）\n生成时间：${new Date().toLocaleString("zh-CN")}\n\n${recoveryCodes.join("\n")}\n`],
      { type: "text/plain;charset=utf-8" },
    );
    const anchor = document.createElement("a");
    anchor.href = URL.createObjectURL(blob);
    anchor.download = `music-holo-recovery-codes-${Date.now()}.txt`;
    anchor.click();
    URL.revokeObjectURL(anchor.href);
  };


  return (
    <div data-testid="account-recovery-panel" className="border-t border-[var(--holo-border)] p-4">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--holo-tint-9)] text-[var(--holo-red)]">
            <ShieldCheck className="h-4 w-4" />
          </span>
          <div>
            <p className="text-xs font-bold text-[var(--holo-text-strong)]">恢复码与密保问题</p>
            <p className="text-[10px] text-[var(--holo-text-subtle)]">无需邮件服务也能安全找回账号密码</p>
          </div>
        </div>
        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
          剩余 {status?.recoveryCodesRemaining ?? 0}/8 组
        </span>
      </div>

      {notice && (
        <div
          role="status"
          className={`mb-3 flex items-center gap-1.5 rounded-lg border p-2 text-[11px] ${
            notice.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
              : "border-rose-200 bg-rose-50 text-rose-700"
          }`}
        >
          {notice.type === "ok" ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertCircle className="h-3.5 w-3.5" />}
          <span>{notice.text}</span>
        </div>
      )}

      <div className="space-y-4">
        <section className="rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface-sunken)]/50 p-3">
          <div className="mb-2 flex items-center justify-between">
            <div>
              <p className="text-[12px] font-semibold text-[var(--holo-text-strong)]">一次性恢复码</p>
              <p className="text-[10px] text-[var(--holo-text-subtle)]">离线保存；重置密码后全部自动失效</p>
            </div>
            <button
              type="button"
              data-testid="recovery-regenerate"
              onClick={regenerate}
              disabled={busy !== null}
              className="flex items-center gap-1 rounded-lg border border-[var(--holo-border)] bg-[var(--holo-surface)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--holo-text-muted)] hover:border-[var(--holo-red)] hover:text-[var(--holo-red)] disabled:opacity-50"
            >
              {busy === "regenerate" ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
              重新生成
            </button>
          </div>
          <input
            data-testid="recovery-current-password"
            type="password"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            placeholder="输入当前密码以确认身份"
            className="h-8 w-full rounded-lg border border-[var(--holo-border)] bg-[var(--holo-surface)] px-2.5 text-xs outline-none focus:border-[var(--holo-red)]"
          />
          {recoveryCodes && (
            <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
              <p className="mb-2 text-[11px] font-semibold text-amber-900">请立即保存，明文只显示这一次</p>
              <ul data-testid="recovery-codes-list" className="grid grid-cols-2 gap-1.5 font-mono text-[12px] font-bold text-amber-950 sm:grid-cols-4">
                {recoveryCodes.map((code) => <li key={code}>{code}</li>)}
              </ul>
              <div className="mt-2 flex gap-2">
                <button type="button" onClick={copyCodes} className="flex items-center gap-1 rounded-lg border border-amber-300 bg-[var(--holo-surface)] px-2.5 py-1.5 text-[10px] font-semibold text-amber-900">
                  <Copy className="h-3 w-3" />复制
                </button>
                <button type="button" onClick={downloadCodes} className="flex items-center gap-1 rounded-lg border border-amber-300 bg-[var(--holo-surface)] px-2.5 py-1.5 text-[10px] font-semibold text-amber-900">
                  <Download className="h-3 w-3" />下载
                </button>
              </div>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface-sunken)]/50 p-3">
          <p className="text-[12px] font-semibold text-[var(--holo-text-strong)]">密保问题</p>
          <p className="mb-2 text-[10px] text-[var(--holo-text-subtle)]">
            {status?.securityQuestion ? `当前问题：${status.securityQuestion}` : "尚未设置；答案只以 scrypt 哈希保存"}
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <select
              data-testid="recovery-question"
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              className="h-8 rounded-lg border border-[var(--holo-border)] bg-[var(--holo-surface)] px-2 text-xs outline-none focus:border-[var(--holo-red)]"
            >
              {SECURITY_QUESTIONS.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
            <input
              type="text"
              value={customQuestion}
              onChange={(event) => setCustomQuestion(event.target.value)}
              placeholder="或输入自定义问题（留空则使用上方问题）"
              className="h-8 rounded-lg border border-[var(--holo-border)] bg-[var(--holo-surface)] px-2.5 text-xs outline-none focus:border-[var(--holo-red)]"
            />
            <input
              data-testid="recovery-answer"
              type="password"
              value={answer}
              onChange={(event) => setAnswer(event.target.value)}
              placeholder="密保答案"
              className="h-8 rounded-lg border border-[var(--holo-border)] bg-[var(--holo-surface)] px-2.5 text-xs outline-none focus:border-[var(--holo-red)]"
            />
            <div className="flex gap-2">
              <button
                type="button"
                data-testid="recovery-save-question"
                onClick={saveQuestion}
                disabled={busy !== null}
                className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-[var(--holo-fill)] px-3 text-[11px] font-semibold text-white disabled:opacity-50"
              >
                {busy === "question" ? <Loader2 className="h-3 w-3 animate-spin" /> : <KeyRound className="h-3 w-3" />}
                保存密保
              </button>
              {status?.hasSecurityAnswer && (
                <button type="button" onClick={clearQuestion} disabled={busy !== null} className="rounded-lg border border-rose-200 px-2.5 text-[10px] font-semibold text-rose-600">
                  清除
                </button>
              )}
            </div>
          </div>
        </section>


      </div>
    </div>
  );
}
