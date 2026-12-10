export const AUDIT_MAX_DETAIL_BYTES = 4096;

export const AUDIT_RETENTION_DAYS = {
  high: 365,
  medium: 180,
  low: 90,
} as const;

export type AuditRisk = keyof typeof AUDIT_RETENTION_DAYS;

const HIGH_RISK = new Set([
  "user.delete",
  "user.set_password",
  "user.promote",
  "user.demote",
  "user.disable",
]);
const MEDIUM_RISK = new Set([
  "user.force_logout",
  "user.reset_link",
  "system.registration",
  "system.audit_cleanup",
]);
const SENSITIVE_KEY = /password|token|hash|secret|cookie|authorization|credential/i;

export function auditRiskOf(action: string): AuditRisk {
  if (HIGH_RISK.has(action)) return "high";
  if (MEDIUM_RISK.has(action)) return "medium";
  return "low";
}

export function auditCutoffFor(action: string, now = new Date()): Date {
  const days = AUDIT_RETENTION_DAYS[auditRiskOf(action)];
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

function sanitize(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[truncated]";
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => sanitize(item, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      if (SENSITIVE_KEY.test(key)) continue;
      out[key] = sanitize(item, depth + 1);
    }
    return out;
  }
  if (typeof value === "string") return value.slice(0, 1000);
  if (["string", "number", "boolean"].includes(typeof value) || value === null) return value;
  return String(value);
}

export function sanitizeAuditDetail(value: Record<string, unknown>): Record<string, unknown> {
  return sanitize(value) as Record<string, unknown>;
}

export function compactAuditDetail(value: Record<string, unknown>): Record<string, unknown> {
  const clean = sanitizeAuditDetail(value);
  if (Buffer.byteLength(JSON.stringify(clean), "utf8") <= AUDIT_MAX_DETAIL_BYTES) return clean;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(clean)) {
    out[key] = item;
    if (Buffer.byteLength(JSON.stringify(out), "utf8") > AUDIT_MAX_DETAIL_BYTES) {
      delete out[key];
      out._truncated = true;
      break;
    }
  }
  return out;
}
