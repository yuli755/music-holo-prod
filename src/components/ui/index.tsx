"use client";

/**
 * Music Holo · UI 基础组件库（Design System Primitives）
 * ------------------------------------------------------------------
 * 全站唯一的视觉原子来源。所有业务组件只组合这些原子，
 * 保证风格统一、可热替换、可独立演进。
 */

import React from "react";
import { AlertTriangle, CheckCircle2, Info, Loader2, XCircle } from "lucide-react";

/* ========================= 工具 ========================= */
export const cx = (...parts: Array<string | false | null | undefined>) =>
  parts.filter(Boolean).join(" ");

/* ========================= Surface / Card ========================= */
type SurfaceTone = "glass" | "solid" | "sunken" | "accent";

const SURFACE_TONE: Record<SurfaceTone, string> = {
  glass: "border border-[var(--holo-border)] bg-[var(--holo-surface)]/82 backdrop-blur-xl shadow-[0_8px_28px_rgba(28,35,66,.055)]",
  solid: "border border-[var(--holo-border)] bg-[var(--holo-surface)] shadow-[0_2px_10px_rgba(28,35,66,.04)]",
  sunken: "border border-[var(--holo-border)] bg-[var(--holo-surface-sunken)]",
  accent:
    "border border-[color-mix(in_srgb,var(--holo-red)_18%,transparent)] bg-[color-mix(in_srgb,var(--holo-red)_5%,white)]",
};

export function Surface({
  tone = "glass",
  interactive = false,
  className,
  children,
  ...rest
}: React.HTMLAttributes<HTMLDivElement> & { tone?: SurfaceTone; interactive?: boolean }) {
  return (
    <div
      className={cx(
        "rounded-2xl",
        SURFACE_TONE[tone],
        interactive &&
          "transition-all duration-300 hover:-translate-y-0.5 hover:border-[color-mix(in_srgb,var(--holo-red)_22%,transparent)] hover:shadow-[0_18px_44px_rgba(28,35,66,.12)]",
        className
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

/* ========================= SectionHeader ========================= */
export function SectionHeader({
  icon: Icon,
  eyebrow,
  title,
  hint,
  actions,
  accent,
  className,
}: {
  icon?: React.ElementType;
  eyebrow?: string;
  title: React.ReactNode;
  hint?: React.ReactNode;
  actions?: React.ReactNode;
  accent?: string;
  className?: string;
}) {
  return (
    <div className={cx("flex items-end justify-between gap-3", className)}>
      <div className="flex min-w-0 items-center gap-2.5">
        {Icon && (
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
            style={{
              background: `color-mix(in srgb, ${accent ?? "var(--holo-red)"} 12%, transparent)`,
              color: accent ?? "var(--holo-red)",
            }}
          >
            <Icon className="h-4 w-4" />
          </span>
        )}
        <div className="min-w-0">
          {eyebrow && (
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[var(--holo-text-subtle)]">
              {eyebrow}
            </p>
          )}
          <h2 className="truncate text-base font-bold tracking-tight text-[var(--holo-text-strong)]">{title}</h2>
          {hint && <p className="mt-0.5 truncate text-[11px] text-[var(--holo-text-subtle)]">{hint}</p>}
        </div>
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

/* ========================= Button ========================= */
type BtnVariant = "primary" | "secondary" | "ghost" | "outline" | "danger";
type BtnSize = "xs" | "sm" | "md";

const BTN_VARIANT: Record<BtnVariant, string> = {
  primary:
    "holo-primary-button text-white shadow-[0_6px_18px_color-mix(in_srgb,var(--holo-red)_26%,transparent)] hover:brightness-105",
  secondary: "bg-[var(--holo-surface-hover)] text-[var(--holo-text-muted)] hover:bg-[var(--holo-surface-hover)]",
  ghost: "text-[var(--holo-text-subtle)] hover:bg-[var(--holo-surface-sunken)] hover:text-[var(--holo-red)]",
  outline:
    "border border-[var(--holo-border)] bg-[var(--holo-surface)]/70 text-[var(--holo-text-muted)] hover:border-[var(--holo-red)] hover:text-[var(--holo-red)]",
  danger: "bg-rose-50 text-rose-600 ring-1 ring-rose-100 hover:bg-rose-100",
};

const BTN_SIZE: Record<BtnSize, string> = {
  xs: "h-7 gap-1 px-2.5 text-[11px]",
  sm: "h-8 gap-1.5 px-3 text-xs",
  md: "h-10 gap-2 px-4 text-[13px]",
};

export function Button({
  variant = "secondary",
  size = "sm",
  icon: Icon,
  loading = false,
  pill = true,
  className,
  children,
  disabled,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: BtnVariant;
  size?: BtnSize;
  icon?: React.ElementType;
  loading?: boolean;
  pill?: boolean;
}) {
  return (
    <button
      className={cx(
        "holo-button inline-flex shrink-0 items-center justify-center font-semibold transition-all duration-200",
        pill ? "rounded-full" : "rounded-lg",
        BTN_SIZE[size],
        BTN_VARIANT[variant],
        "disabled:cursor-not-allowed disabled:opacity-45",
        className
      )}
      disabled={disabled || loading}
      {...rest}
    >
      {loading ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : (
        Icon && <Icon className={size === "md" ? "h-4 w-4" : "h-3.5 w-3.5"} />
      )}
      {children}
    </button>
  );
}

/* ========================= IconButton ========================= */
export function IconButton({
  icon: Icon,
  label,
  active = false,
  tone = "default",
  size = "sm",
  className,
  ...rest
}: Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  icon: React.ElementType;
  label: string;
  active?: boolean;
  tone?: "default" | "accent" | "violet";
  size?: "sm" | "md";
}) {
  const toneCls = active
    ? tone === "violet"
      ? "text-[var(--holo-violet)] bg-violet-50 dark:bg-violet-500/15"
      : "text-[var(--holo-red)] bg-[color-mix(in_srgb,var(--holo-red)_9%,transparent)]"
    : tone === "violet"
    ? "text-[var(--holo-text-subtle)] hover:text-[var(--holo-violet)] hover:bg-violet-50 dark:bg-violet-500/15"
    : "text-[var(--holo-text-subtle)] hover:text-[var(--holo-red)] hover:bg-[var(--holo-surface-sunken)]";
  return (
    <button
      title={label}
      aria-label={label}
      aria-pressed={active || undefined}
      className={cx(
        "inline-flex items-center justify-center rounded-full transition-all duration-200 disabled:opacity-30",
        size === "md" ? "p-2" : "p-1.5",
        toneCls,
        className
      )}
      {...rest}
    >
      <Icon className={size === "md" ? "h-[18px] w-[18px]" : "h-4 w-4"} />
    </button>
  );
}

/* ========================= Badge ========================= */
type BadgeTone = "neutral" | "success" | "warning" | "danger" | "info" | "accent";

const BADGE_TONE: Record<BadgeTone, string> = {
  neutral: "bg-[var(--holo-surface-hover)] text-[var(--holo-text-subtle)]",
  success: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100",
  warning: "bg-amber-50 text-amber-700 ring-1 ring-amber-100",
  danger: "bg-rose-50 text-rose-600 ring-1 ring-rose-100",
  info: "bg-sky-50 text-sky-700 ring-1 ring-sky-100",
  accent: "text-white",
};

export function Badge({
  tone = "neutral",
  color,
  icon: Icon,
  className,
  children,
}: {
  tone?: BadgeTone;
  /** tone="accent" 时的自定义底色（平台品牌色） */
  color?: string;
  icon?: React.ElementType;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cx(
        "inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium leading-none",
        BADGE_TONE[tone],
        className
      )}
      style={tone === "accent" && color ? { background: color } : undefined}
    >
      {Icon && <Icon className="h-2.5 w-2.5" />}
      {children}
    </span>
  );
}

/* ========================= StatusDot ========================= */
export function StatusDot({ ok, title }: { ok: boolean; title?: string }) {
  return (
    <span
      title={title}
      className={cx("h-1.5 w-1.5 shrink-0 rounded-full", ok ? "bg-emerald-500" : "bg-[var(--holo-surface-hover)]")}
    />
  );
}

/* ========================= EmptyState ========================= */
export function EmptyState({
  icon: Icon,
  title,
  hint,
  action,
  className,
}: {
  icon: React.ElementType;
  title: string;
  hint?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cx(
        "flex min-h-[220px] flex-col items-center justify-center px-6 py-12 text-center",
        className
      )}
    >
      <span className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-[#f1f2f8] to-white text-[var(--holo-text-subtle)] shadow-inner">
        <Icon className="h-6 w-6" />
      </span>
      <p className="max-w-[440px] text-sm font-semibold text-[var(--holo-text-muted)]">{title}</p>
      {hint && <p className="mt-1.5 max-w-[440px] text-xs leading-relaxed text-[var(--holo-text-muted)]">{hint}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/* ========================= Skeleton ========================= */
export function Skeleton({ className }: { className?: string }) {
  return <span className={cx("block holo-skeleton rounded", className)} />;
}

export function TrackListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-2.5 p-4">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 rounded-xl px-2 py-2">
          <Skeleton className="h-4 w-5" />
          <Skeleton className="h-11 w-11 rounded-xl" />
          <span className="flex-1 space-y-2">
            <Skeleton className="h-3 w-3/5" />
            <Skeleton className="h-2.5 w-2/5" />
          </span>
          <Skeleton className="hidden h-3 w-24 sm:block" />
          <Skeleton className="hidden h-3 w-28 md:block" />
        </div>
      ))}
    </div>
  );
}

/* ========================= Alert ========================= */
const ALERT_TONE = {
  info: { cls: "border-sky-200 bg-sky-50 text-sky-800", Icon: Info },
  warning: { cls: "border-amber-200 bg-amber-50 text-amber-800", Icon: AlertTriangle },
  danger: { cls: "border-rose-200 bg-rose-50 text-rose-700", Icon: XCircle },
  success: { cls: "border-emerald-200 bg-emerald-50 text-emerald-800", Icon: CheckCircle2 },
} as const;

export function Alert({
  tone = "info",
  title,
  children,
  action,
  className,
}: {
  tone?: keyof typeof ALERT_TONE;
  title?: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  const { cls, Icon } = ALERT_TONE[tone];
  return (
    <div
      role="status"
      className={cx("flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs leading-relaxed", cls, className)}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={title ? "mt-0.5" : ""}>{children}</div>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/* ========================= Toast ========================= */
export function Toast({
  tone,
  text,
}: {
  tone: "ok" | "err" | "info";
  text: string;
}) {
  const map = {
    ok: { cls: "bg-emerald-600", Icon: CheckCircle2 },
    err: { cls: "bg-[var(--holo-red)]", Icon: XCircle },
    info: { cls: "bg-[#2f3246]", Icon: Info },
  } as const;
  const { cls, Icon } = map[tone];
  return (
    <div
      role="status"
      aria-live="polite"
      className={cx(
        "animate-slide-up pointer-events-none fixed left-1/2 top-[132px] z-[85] flex max-w-[86vw] -translate-x-1/2 items-center gap-2 rounded-full px-4 py-2 text-sm text-white shadow-[0_12px_32px_rgba(20,24,50,.26)]",
        cls
      )}
    >
      <Icon className="h-4 w-4 shrink-0" />
      <span className="truncate">{text}</span>
    </div>
  );
}

/* ========================= Modal / Drawer 外壳 ========================= */
export function ModalShell({
  isOpen,
  onClose,
  children,
  maxWidth = "max-w-[860px]",
  zIndex = 70,
  label,
}: {
  isOpen: boolean;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
  zIndex?: number;
  label: string;
}) {
  React.useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;
  return (
    <div
      className="fixed inset-0 flex items-center justify-center bg-[#10121f]/55 p-3 backdrop-blur-sm sm:p-4"
      style={{ zIndex }}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className={cx(
          "animate-fade-in flex max-h-[94vh] w-full flex-col overflow-hidden rounded-2xl bg-[var(--holo-surface-sunken)] shadow-[0_30px_80px_rgba(16,19,40,.38)]",
          maxWidth
        )}
      >
        {children}
      </div>
    </div>
  );
}

/** 弹层标题栏（统一渐变头部） */
export function ModalHeader({
  icon: Icon,
  title,
  subtitle,
  onClose,
  extra,
}: {
  icon: React.ElementType;
  title: string;
  subtitle?: string;
  onClose: () => void;
  extra?: React.ReactNode;
}) {
  return (
    <header
      className="flex shrink-0 items-center gap-3 px-4 py-3.5 text-white sm:px-5"
      style={{
        background: "linear-gradient(105deg, var(--holo-secondary), var(--holo-red) 62%)",
      }}
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15">
        <Icon className="h-4.5 w-4.5" />
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-base font-bold">{title}</h2>
        {subtitle && <p className="truncate text-[11px] text-white/75">{subtitle}</p>}
      </div>
      {extra}
      <IconButton
        icon={XCircle}
        label="关闭"
        onClick={onClose}
        className="shrink-0 text-white/85 hover:bg-white/15 hover:text-white"
      />
    </header>
  );
}

/* ========================= SegmentedControl ========================= */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  className,
}: {
  options: Array<{ id: T; label: string; icon?: React.ElementType; title?: string }>;
  value: T;
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div className={cx("grid gap-1.5", `grid-cols-${options.length}`, className)}>
      {options.map((o) => {
        const Icon = o.icon;
        const active = value === o.id;
        return (
          <button
            key={o.id}
            onClick={() => onChange(o.id)}
            aria-pressed={active}
            title={o.title ?? o.label}
            className={cx(
              "flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] transition-all duration-200",
              active
                ? "border-[var(--holo-red)] bg-[color-mix(in_srgb,var(--holo-red)_7%,white)] font-semibold text-[var(--holo-red)]"
                : "border-[var(--holo-border)] text-[var(--holo-text-muted)] hover:border-[var(--holo-border)]"
            )}
          >
            {Icon && <Icon className="h-3 w-3" />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/* ========================= Equalizer ========================= */
export function Equalizer({ color = "var(--holo-red)", bars = 3 }: { color?: string; bars?: number }) {
  return (
    <span className="inline-flex h-4 items-end gap-[2px]" aria-label="正在播放">
      {Array.from({ length: bars }).map((_, i) => (
        <span
          key={i}
          className="eq-bar inline-block h-full w-[3px] rounded-sm"
          style={{ background: color, animationDelay: `${i * 0.13}s` }}
        />
      ))}
    </span>
  );
}
