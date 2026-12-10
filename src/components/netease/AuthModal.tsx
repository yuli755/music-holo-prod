"use client";

import React, { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Download,
  Info,
  KeyRound,
  LifeBuoy,
  Lock,
  LogIn,
  User,
  UserPlus,
  X,
  ShieldCheck,
} from "lucide-react";
import type { SessionUser } from "@/lib/session";
import { errMsg } from "@/lib/errors";
import { isAppRuntime, appFetch } from "@/lib/appRuntime";

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (user: SessionUser) => void;
  /** 管理员临时重置链接中的 token；存在时直接进入“设置新密码”。 */
  resetToken?: string | null;
  onRecovered?: () => void;
}

type AuthTab = "login" | "register" | "recover";
type RecoverMethod = "recoveryCode" | "securityAnswer" | "token";

const RECOVER_METHODS: Array<{ id: RecoverMethod; label: string }> = [
  { id: "recoveryCode", label: "恢复码" },
  { id: "securityAnswer", label: "密保答案" },
  { id: "token", label: "管理员链接" },
];

export default function AuthModal({
  isOpen,
  onClose,
  onSuccess,
  resetToken,
  onRecovered,
}: AuthModalProps) {
  const [tab, setTab] = useState<AuthTab>(resetToken && !isAppRuntime ? "recover" : "login");
  const [recoverMethod, setRecoverMethod] = useState<RecoverMethod>(resetToken ? "token" : "recoveryCode");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [recoverCredential, setRecoverCredential] = useState("");
  const [recoverPassword, setRecoverPassword] = useState("");
  const [registeredCodes, setRegisteredCodes] = useState<string[] | null>(null);
  const [recovered, setRecovered] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 找回失败后展示「联系管理员重置」的兜底引导 */
  const [recoverHintAdmin, setRecoverHintAdmin] = useState(false);

  if (!isOpen) return null;

  const switchTab = (next: AuthTab) => {
    setTab(next);
    setError(null);
    setRecovered(false);
    setRecoverHintAdmin(false);
    if (next !== "recover") {
      setRecoverCredential("");
      setRecoverPassword("");
    }
  };

  const handleRecover = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (recoverMethod !== "token" && !username.trim()) {
      setError("请填写用户名");
      return;
    }
    if (recoverMethod !== "token" && !recoverCredential.trim()) {
      setError(recoverMethod === "recoveryCode" ? "请填写恢复码" : "请填写密保答案");
      return;
    }
    if (recoverPassword.length < 8) {
      setError("新密码至少需要 8 位");
      return;
    }
    setLoading(true);
    try {
      const action =
        recoverMethod === "recoveryCode"
          ? "resetByRecoveryCode"
          : recoverMethod === "securityAnswer"
            ? "resetBySecurityAnswer"
            : "resetByToken";
      const payload: Record<string, unknown> = { action, newPassword: recoverPassword };
      if (recoverMethod === "recoveryCode") payload.recoveryCode = recoverCredential;
      if (recoverMethod === "securityAnswer") payload.securityAnswer = recoverCredential;
      if (recoverMethod === "token") payload.token = resetToken || "";
      const response = await fetch("/api/auth/recovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.success) {
        throw new Error(json?.error || "找回失败，请检查后重试");
      }
      setRecovered(true);
      setRecoverCredential("");
      setRecoverPassword("");
      // 重置成功后直接回到登录页，用户可立即用新密码登录。
      setTab("login");
      onRecovered?.();
    } catch (err: unknown) {
      setError(errMsg(err));
      /**
       * 兜底引导：恢复码 / 密保都失败时，用户只剩「联系管理员」这一条路。
       * 管理员侧已能签发 15 分钟一次性重置链接（`/api/auth/admin` → action=resetLink），
       * 所以这里必须把这条路径说清楚，否则用户会以为彻底没救了。
       * 令牌方式本身不可自助获取，因此只在非 token 方式失败时提示。
       */
      if (recoverMethod !== "token") setRecoverHintAdmin(true);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (tab === "recover") {
      await handleRecover(e);
      return;
    }
    if (!username.trim() || !password) {
      setError("请填写用户名与密码");
      return;
    }

    setLoading(true);
    try {
      const res = await appFetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: tab,
          username: username.trim(),
          password,
          displayName: displayName.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        throw new Error(json.error || (tab === "login" ? "登录失败" : "注册失败"));
      }

      onSuccess(json.data);
      const codes = Array.isArray(json.recoveryCodes) ? (json.recoveryCodes as string[]) : [];
      if (tab === "register" && codes.length) {
        setRegisteredCodes(codes);
        setPassword("");
      } else {
        onClose();
      }
    } catch (err: unknown) {
      setError(errMsg(err));
    } finally {
      setLoading(false);
    }
  };

  const copyRegisteredCodes = async () => {
    if (!registeredCodes) return;
    await navigator.clipboard.writeText(registeredCodes.join("\n"));
  };

  const downloadRegisteredCodes = () => {
    if (!registeredCodes) return;
    const blob = new Blob(
      [`Music Holo 账号恢复码（每组仅可使用一次）\n生成时间：${new Date().toLocaleString("zh-CN")}\n\n${registeredCodes.join("\n")}\n`],
      { type: "text/plain;charset=utf-8" },
    );
    const anchor = document.createElement("a");
    anchor.href = URL.createObjectURL(blob);
    anchor.download = `music-holo-recovery-codes-${Date.now()}.txt`;
    anchor.click();
    URL.revokeObjectURL(anchor.href);
  };

  const title = tab === "login" ? "账号登录" : tab === "register" ? "创建新账号" : "找回账号密码";
  const Icon = tab === "login" ? LogIn : tab === "register" ? UserPlus : LifeBuoy;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div role="dialog" aria-modal="true" aria-label="账号登录" data-testid="auth-dialog" className="w-full max-w-sm overflow-hidden rounded-2xl bg-[var(--holo-surface)] shadow-2xl ring-1 ring-black/5">
        <div className="flex items-center justify-between border-b border-[var(--holo-border)] px-5 py-4">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--holo-red)]/10 text-[var(--holo-red)]">
              <Icon className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-sm font-bold text-[var(--holo-text-strong)]">{title}</h3>
              <p className="text-[11px] text-[var(--holo-text-subtle)]">
                {isAppRuntime
                  ? "本机账号与个人库保存在此设备，不与 Web 账号同步"
                  : tab === "recover"
                    ? "可用恢复码、密保答案或管理员临时链接重置"
                    : "登录后访问账号中的收藏、歌单与播放历史"}
              </p>
            </div>
          </div>
          <button onClick={onClose} data-testid="auth-close" className="flex h-10 w-10 items-center justify-center rounded-full p-1 text-[var(--holo-text-subtle)] active:scale-95 hover:bg-[var(--holo-surface-hover)] hover:text-[var(--holo-text-strong)]">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex border-b border-[var(--holo-border)] bg-[var(--holo-surface-sunken)]">
          <button
            type="button"
            data-testid="auth-tab-login"
            onClick={() => switchTab("login")}
            className={`flex-1 py-2.5 text-center text-xs font-semibold transition ${tab === "login" ? "border-b-2 border-[var(--holo-red)] bg-[var(--holo-surface)] text-[var(--holo-red)]" : "text-[var(--holo-text-muted)] hover:bg-[var(--holo-surface-hover)] hover:text-[var(--holo-text-strong)]"}`}
          >
            登录
          </button>
          <button
            type="button"
            data-testid="auth-tab-register"
            onClick={() => switchTab("register")}
            className={`flex-1 py-2.5 text-center text-xs font-semibold transition ${tab === "register" ? "border-b-2 border-[var(--holo-red)] bg-[var(--holo-surface)] text-[var(--holo-red)]" : "text-[var(--holo-text-muted)] hover:bg-[var(--holo-surface-hover)] hover:text-[var(--holo-text-strong)]"}`}
          >
            注册
          </button>
          {!isAppRuntime && (
            <button
              type="button"
              data-testid="auth-tab-recover"
              onClick={() => switchTab("recover")}
              className={`flex-1 py-2.5 text-center text-xs font-semibold transition ${tab === "recover" ? "border-b-2 border-[var(--holo-red)] bg-[var(--holo-surface)] text-[var(--holo-red)]" : "text-[var(--holo-text-muted)] hover:bg-[var(--holo-surface-hover)] hover:text-[var(--holo-text-strong)]"}`}
            >
              找回
            </button>
          )}
        </div>

        {registeredCodes ? (
          <div data-testid="auth-recovery-codes" className="space-y-3 p-5">
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] leading-relaxed text-amber-900">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
              <span>账号已创建。请立即保存以下恢复码；每组仅可使用一次，关闭后将不再显示原文。</span>
            </div>
            <ul className="grid grid-cols-2 gap-2 rounded-xl bg-[var(--holo-surface-sunken)] p-3 font-mono text-xs font-bold text-[var(--holo-text-strong)]">
              {registeredCodes.map((code) => <li key={code}>{code}</li>)}
            </ul>
            <div className="flex gap-2">
              <button type="button" onClick={copyRegisteredCodes} className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-[var(--holo-border)] px-3 py-2 text-xs font-semibold text-[var(--holo-text-muted)]">
                <Copy className="h-3.5 w-3.5" />复制
              </button>
              <button type="button" onClick={downloadRegisteredCodes} className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-[var(--holo-border)] px-3 py-2 text-xs font-semibold text-[var(--holo-text-muted)]">
                <Download className="h-3.5 w-3.5" />下载
              </button>
            </div>
            <button type="button" onClick={onClose} className="holo-button w-full rounded-xl bg-[var(--holo-fill)] py-2.5 text-xs font-semibold text-white">我已安全保存</button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5 p-5">
            {error && (
              <div role="alert" className="flex items-start gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-600">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            {recovered && (
              <div role="status" className="flex items-start gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>密码已重置，请使用新密码登录</span>
              </div>
            )}

            {tab === "recover" && !isAppRuntime && (
              <div className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--holo-surface-sunken)] p-1">
                {RECOVER_METHODS.map((method) => (
                  <button
                    key={method.id}
                    type="button"
                    data-testid={`auth-recover-method-${method.id}`}
                    aria-pressed={recoverMethod === method.id}
                    onClick={() => {
                      setRecoverMethod(method.id);
                      setError(null);
                    }}
                    className={`rounded-lg px-2 py-1.5 text-[11px] font-semibold transition ${recoverMethod === method.id ? "bg-[var(--holo-surface)] text-[var(--holo-red)] shadow-sm" : "text-[var(--holo-text-muted)]"}`}
                  >
                    {method.label}
                  </button>
                ))}
              </div>
            )}

            {tab !== "recover" || recoverMethod !== "token" ? (
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[var(--holo-text-muted)]">用户名</label>
                <div className="relative flex items-center">
                  <User className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[var(--holo-text-subtle)]" />
                  <input
                    autoFocus={tab !== "recover" || recoverMethod !== "token"}
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="2-24 位字母、数字或中文"
                    data-testid="auth-username"
                    className="h-9 w-full rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface)] pl-9 pr-3 text-xs text-[var(--holo-text-strong)] outline-none transition focus:border-[var(--holo-red)] focus:ring-2 focus:ring-[var(--holo-red)]/15"
                  />
                </div>
              </div>
            ) : null}

            {tab === "register" && (
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[var(--holo-text-muted)]">昵称（可选）</label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="显示的昵称"
                  className="h-9 w-full rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface)] px-3 text-xs text-[var(--holo-text-strong)] outline-none transition focus:border-[var(--holo-red)] focus:ring-2 focus:ring-[var(--holo-red)]/15"
                />
              </div>
            )}

            {(tab === "login" || tab === "register") && (
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[var(--holo-text-muted)]">密码</label>
                <div className="relative flex items-center">
                  <Lock className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[var(--holo-text-subtle)]" />
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="至少 6 位"
                    data-testid="auth-password"
                    className="h-9 w-full rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface)] pl-9 pr-3 text-xs text-[var(--holo-text-strong)] outline-none transition focus:border-[var(--holo-red)] focus:ring-2 focus:ring-[var(--holo-red)]/15"
                  />
                </div>
                {tab === "login" && !isAppRuntime && (
                  <button type="button" onClick={() => switchTab("recover")} className="mt-1.5 text-[11px] font-medium text-[var(--holo-red)] hover:underline">
                    忘记密码？
                  </button>
                )}
              </div>
            )}

            {tab === "recover" && (
              <>
                {recoverMethod === "token" ? (
                  <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-[11px] leading-relaxed text-blue-800">
                    正在使用管理员提供的 15 分钟临时链接。设置新密码后，该链接会立即失效。
                  </div>
                ) : (
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[var(--holo-text-muted)]">
                      {recoverMethod === "recoveryCode" ? "恢复码" : "密保答案"}
                    </label>
                    <div className="relative flex items-center">
                      <KeyRound className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[var(--holo-text-subtle)]" />
                      <input
                        autoFocus
                        type={recoverMethod === "securityAnswer" ? "password" : "text"}
                        value={recoverCredential}
                        onChange={(e) => setRecoverCredential(e.target.value)}
                        placeholder={recoverMethod === "recoveryCode" ? "例如 ABCD-2345" : "请输入你设置的答案"}
                        data-testid="auth-recover-credential"
                        className="h-9 w-full rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface)] pl-9 pr-3 text-xs text-[var(--holo-text-strong)] outline-none transition focus:border-[var(--holo-red)] focus:ring-2 focus:ring-[var(--holo-red)]/15"
                      />
                    </div>
                  </div>
                )}
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[var(--holo-text-muted)]">新密码</label>
                  <div className="relative flex items-center">
                    <Lock className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[var(--holo-text-subtle)]" />
                    <input
                      type="password"
                      value={recoverPassword}
                      onChange={(e) => setRecoverPassword(e.target.value)}
                      placeholder="至少 8 位"
                      data-testid="auth-recover-password"
                      className="h-9 w-full rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface)] pl-9 pr-3 text-xs text-[var(--holo-text-strong)] outline-none transition focus:border-[var(--holo-red)] focus:ring-2 focus:ring-[var(--holo-red)]/15"
                    />
                  </div>
                </div>
              </>
            )}

            {tab === "register" && !isAppRuntime && (
              <div className="flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[10px] text-amber-800">
                <ShieldCheck className="h-3 w-3 shrink-0 text-amber-600" />
                <span>注册成功后会显示 8 组一次性恢复码，请妥善保存</span>
              </div>
            )}

            {/**
             * 找回失败的兜底引导（对应缺口 G3）。
             * 恢复码与密保都试过还失败时，用户并非无路可走：管理员可签发
             * 15 分钟一次性重置链接。这里把该路径与所需信息说清楚，
             * 避免用户停在「找回失败」的死胡同里。
             */}
            {tab === "recover" && recoverHintAdmin && (
              <div
                role="status"
                data-testid="auth-recover-admin-hint"
                className="flex items-start gap-2 rounded-xl border border-blue-200 bg-blue-50 p-3 text-[11px] leading-relaxed text-blue-800"
              >
                <Info className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  恢复码与密保都没通过？还可以<b>联系管理员重置</b>：
                  管理员在后台为你签发一个 15 分钟有效的一次性链接，你点开即可设置新密码。
                  请把用户名 <b className="font-mono">{username || "（未填写）"}</b> 告诉管理员。
                </span>
              </div>
            )}

            <button
              type="submit"
              data-testid={tab === "recover" ? "auth-recover-submit" : "auth-submit"}
              disabled={loading}
              className="holo-button mt-1 flex h-9 w-full items-center justify-center rounded-xl bg-[var(--holo-fill)] text-xs font-semibold text-white shadow-[0_4px_12px_rgba(215,36,54,0.25)] transition hover:brightness-105 disabled:opacity-50"
            >
              {loading ? "处理中…" : tab === "login" ? "立即登录" : tab === "register" ? "注册账号" : "重置密码"}
            </button>
            {tab === "recover" && (
              <button type="button" onClick={() => switchTab("login")} className="w-full text-center text-[11px] font-medium text-[var(--holo-text-muted)] hover:text-[var(--holo-red)]">
                返回登录
              </button>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
