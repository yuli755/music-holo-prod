"use client";

import React, { useState } from "react";
import { Lock, LogIn, User, UserPlus, X, ShieldCheck } from "lucide-react";
import type { SessionUser } from "@/lib/session";
import { errMsg } from "@/lib/errors";
import { isAppRuntime, readLocalAuth, writeLocalAuth, localPasswordHash, appFetch } from "@/lib/appRuntime";

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (user: SessionUser) => void;
}

export default function AuthModal({ isOpen, onClose, onSuccess }: AuthModalProps) {
  const [tab, setTab] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!username.trim() || !password) {
      setError("请填写用户名与密码");
      return;
    }

    setLoading(true);
    try {
      if (isAppRuntime) {
        const existing = readLocalAuth();
        const user = { id: 0, username: username.trim(), displayName: displayName.trim() || username.trim(), isAdmin: false };
        if (tab === "login" && !existing.authenticated) throw new Error("本机尚未注册账号，请先切换到注册");
        if (tab === "login" && existing.user?.username !== username.trim()) throw new Error("用户名或密码不正确");
        if (tab === "login" && existing.passwordHash && existing.passwordHash !== localPasswordHash(password)) throw new Error("用户名或密码不正确");
        if (tab === "login" && !existing.passwordHash) writeLocalAuth({ ...existing, passwordHash: localPasswordHash(password) });
        if (tab === "register" && existing.authenticated) throw new Error("本机已有账号，请直接登录或先注销");
        writeLocalAuth({ authenticated: true, passwordHash: localPasswordHash(password), user }); onSuccess(user); onClose(); return;
      }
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
      onClose();
    } catch (err: unknown) {
      setError(errMsg(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div role="dialog" aria-modal="true" aria-label="账号登录" data-testid="auth-dialog" className="w-full max-w-sm overflow-hidden rounded-2xl bg-[var(--holo-surface)] shadow-2xl ring-1 ring-black/5">
        {/* 头部 */}
        <div className="flex items-center justify-between border-b border-[var(--holo-border)] px-5 py-4">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--holo-red)]/10 text-[var(--holo-red)]">
              {tab === "login" ? <LogIn className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
            </span>
            <div>
              <h3 className="text-sm font-bold text-[var(--holo-text-strong)]">
                {tab === "login" ? "账号登录" : "创建新账号"}
              </h3>
              <p className="text-[11px] text-[var(--holo-text-subtle)]">多端同步收藏、歌单与播放历史</p>
            </div>
          </div>
          <button
            onClick={onClose}
             data-testid="auth-close"
            className="flex h-10 w-10 items-center justify-center rounded-full p-1 text-[var(--holo-text-subtle)] active:scale-95 hover:bg-[var(--holo-surface-hover)] hover:text-[var(--holo-text-strong)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 切换 Tab */}
        <div className="flex border-b border-[var(--holo-border)] bg-[var(--holo-surface-sunken)]">
          <button
            type="button"
            data-testid="auth-tab-login"
            onClick={() => {
              setTab("login");

              setError(null);
            }}
            className={`flex-1 py-2.5 text-center text-xs font-semibold transition ${
              tab === "login"
                ? "border-b-2 border-[var(--holo-red)] bg-[var(--holo-surface)] text-[var(--holo-red)]"
                : "text-[var(--holo-text-muted)] hover:text-[var(--holo-text-strong)]"
            }`}
          >
            登录
          </button>
          <button
            type="button"
            data-testid="auth-tab-register"
            onClick={() => {
              setTab("register");
              setError(null);
            }}
            className={`flex-1 py-2.5 text-center text-xs font-semibold transition ${
              tab === "register"
                ? "border-b-2 border-[var(--holo-red)] bg-[var(--holo-surface)] text-[var(--holo-red)]"
                : "text-[var(--holo-text-muted)] hover:text-[var(--holo-text-strong)]"
            }`}
          >
            注册
          </button>
        </div>

        {/* 表单 */}
        <form onSubmit={handleSubmit} className="space-y-3.5 p-5">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-600">
              {error}
            </div>
          )}

          <div>
            <label className="mb-1 block text-[11px] font-medium text-[var(--holo-text-muted)]">用户名</label>
            <div className="relative flex items-center">
              <User className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[var(--holo-text-subtle)]" />
              <input
                autoFocus
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="2-24 位字母、数字或中文"
                 data-testid="auth-username"
                className="h-9 w-full rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface)] pl-9 pr-3 text-xs text-[var(--holo-text-strong)] outline-none transition focus:border-[var(--holo-red)] focus:ring-2 focus:ring-[var(--holo-red)]/15"
              />
            </div>
          </div>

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
          </div>

          {tab === "register" && (
            <div className="flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[10px] text-amber-800">
              <ShieldCheck className="h-3 w-3 shrink-0 text-amber-600" />
              <span>首位注册用户将自动成为系统管理员</span>
            </div>
          )}

          <button
            type="submit"
             data-testid="auth-submit"
            disabled={loading}
            className="holo-button mt-1 flex h-9 w-full items-center justify-center rounded-xl bg-[var(--holo-red)] text-xs font-semibold text-white shadow-[0_4px_12px_rgba(215,36,54,0.25)] transition hover:brightness-105 disabled:opacity-50"
          >
            {loading ? "处理中…" : tab === "login" ? "立即登录" : "注册账号"}
          </button>
        </form>
      </div>
    </div>
  );
}
