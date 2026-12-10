#!/usr/bin/env node
/**
 * 离线找回管理员密码（仅限自托管实例的自有账号）
 * ---------------------------------------------------------------------------
 * 做法：读取本机 PostgreSQL 中 admin 的 scrypt 哈希，在 CPU 上离线枚举候选口令，
 *       不经过 HTTP，因此不会触发登录限流、不会锁定账号、不会改变任何数据。
 *
 * 用法：
 *   node operations-deployment/deploy/recover-admin-password.mjs            # 默认规则批量枚举
 *   node operations-deployment/deploy/recover-admin-password.mjs --extended # 额外允许数字位数变化
 *   node operations-deployment/deploy/recover-admin-password.mjs --check '某个候选口令'
 *
 * 候选规则（与需求一致）：
 *   数字部分：7 8 9 4 5 6 的排列（--extended 时允许 1~6 位的无重复排列）
 *   字母部分：admin，兼容「最多一个大写」与「全大写」
 *   分隔符：@ 可位于数字与字母之间、数字之前或结尾
 */
import { fork } from "node:child_process";
import { scryptSync, timingSafeEqual } from "node:crypto";
import { fileURLToPath } from "node:url";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { Client } from "pg";

const DIGITS = "789456";
const WORD = "admin";
const PLACEMENTS = [
  (digits, word) => `${digits}@${word}`,
  (digits, word) => `@${digits}${word}`,
  (digits, word) => `${digits}${word}@`,
];

/** 扩展：数字/@/字母三块的全部 6 种排列 + 不含 @ 的两种排列 */
const PLACEMENTS_ALL = [
  ...PLACEMENTS,
  (digits, word) => `@${word}${digits}`,
  (digits, word) => `${word}@${digits}`,
  (digits, word) => `${digits}${word}`,
  (digits, word) => `${word}${digits}`,
];

function permutations(items) {
  if (items.length <= 1) return [items.join("")];
  const out = [];
  for (let i = 0; i < items.length; i++) {
    const rest = [...items.slice(0, i), ...items.slice(i + 1)];
    for (const tail of permutations(rest)) out.push(items[i] + tail);
  }
  return out;
}

function sequences(items, minLen, maxLen) {
  const out = [];
  const walk = (prefix, remaining) => {
    if (prefix.length >= minLen) out.push(prefix);
    if (prefix.length >= maxLen) return;
    for (let i = 0; i < remaining.length; i++) {
      walk(prefix + remaining[i], remaining.slice(0, i) + remaining.slice(i + 1));
    }
  };
  walk("", items);
  return out;
}

/** admin：全小写 / 全大写 / 恰好一个大写（只允许单词自身字母变大写） */
function wordVariants(word) {
  const lower = word.toLowerCase();
  const set = new Set([lower, word.toUpperCase()]);
  const letters = [...new Set(lower.split("").map((ch) => ch.toUpperCase()))];
  for (let i = 0; i < lower.length; i++) {
    for (const ch of letters) {
      if (ch === lower[i].toUpperCase()) continue;
      set.add(lower.slice(0, i) + ch + lower.slice(i + 1));
    }
  }
  return [...set];
}

function verify(password, salt, expectedHex) {
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

/* ----------------------------- worker 模式 ----------------------------- */
if (process.argv.includes("--worker")) {
  const salt = process.env.SC_SALT;
  const expected = process.env.SC_HASH;
  const start = Number(process.env.SC_START || 0);
  const end = Number(process.env.SC_END || 0);
  const mode = process.env.SC_MODE || "full";
  const placements = process.env.SC_PLACEMENTS === "all" ? PLACEMENTS_ALL : PLACEMENTS;
  const digitList =
    mode === "extended"
      ? sequences(DIGITS.split(""), 1, DIGITS.length)
      : permutations(DIGITS.split(""));
  const variants = wordVariants(WORD);
  for (let index = start; index < end && index < digitList.length; index++) {
    const digits = digitList[index];
    let hit = null;
    for (const variant of variants) {
      for (const place of placements) {
        const candidate = place(digits, variant);
        if (verify(candidate, salt, expected)) {
          hit = candidate;
          break;
        }
      }
      if (hit) break;
    }
    if (hit) {
      process.send?.({ found: hit }, () => process.exit(0));
      break;
    }
  }
  process.send?.({ found: null }, () => process.exit(0));
}

/* ------------------------------ 主流程 ------------------------------ */
const args = process.argv.slice(2);
const checkIndex = args.indexOf("--check");
const extended = args.includes("--extended");
const useAllPlacements = args.includes("--all-placements");
const outIndex = args.indexOf("--out");
const outPath = path.resolve(
  outIndex >= 0 ? args[outIndex + 1] : "artifacts/admin-recovered-password.txt",
);
mkdirSync(path.dirname(outPath), { recursive: true });

const client = new Client({
  host: process.env.PGHOST || "127.0.0.1",
  port: Number(process.env.PGPORT || 5432),
  user: process.env.PGUSER || "postgres",
  password: process.env.PGPASSWORD || "postgres123",
  database: process.env.PGDATABASE || "music_holo",
});
await client.connect();
const [admin] = (
  await client.query(
    "select username, password_hash from users where is_admin = true order by id limit 1",
  )
).rows;
await client.end();
if (!admin) {
  console.error("未找到管理员账号");
  process.exit(1);
}
const [scheme, salt, expectedHex] = String(admin.password_hash).split(":");
if (scheme !== "scrypt" || !salt || !expectedHex) {
  console.error(`不支持的哈希格式：${scheme}`);
  process.exit(1);
}

if (checkIndex >= 0) {
  const candidate = args[checkIndex + 1] || "";
  console.log(
    verify(candidate, salt, expectedHex)
      ? `匹配成功：管理员 ${admin.username} 的密码就是该候选口令`
      : "不匹配",
  );
  process.exit(0);
}

const started = Date.now();
const singleStart = Date.now();
verify("timing-probe", salt, expectedHex);
const perVerifyMs = Date.now() - singleStart;
const workerCount = Math.max(1, Math.min(16, os.cpus().length - 1));
const digitList = extended
  ? sequences(DIGITS.split(""), 1, DIGITS.length)
  : permutations(DIGITS.split(""));
const variants = wordVariants(WORD);
const placements = useAllPlacements ? PLACEMENTS_ALL : PLACEMENTS;
const total = digitList.length * variants.length * placements.length;
console.log(
  `管理员账号：${admin.username}\n规则：数字 ${DIGITS} 的${extended ? " 1~6 位无重复排列" : "全排列"} × 字母 ${variants.length} 种大小写 × ${placements.length} 种分隔/排序 = ${total} 个候选`,
);
console.log(
  `单次校验约 ${perVerifyMs}ms，${workerCount} 进程并行，预计 ${Math.ceil((total * perVerifyMs) / workerCount / 1000)} 秒\n`,
);

let found = null;
let finished = 0;
const chunk = Math.ceil(digitList.length / workerCount);
const children = [];
for (let i = 0; i < workerCount; i++) {
  const start = i * chunk;
  const end = Math.min(digitList.length, start + chunk);
  if (start >= end) break;
  const child = fork(fileURLToPath(import.meta.url), ["--worker"], {
    env: {
      ...process.env,
      SC_SALT: salt,
      SC_HASH: expectedHex,
      SC_START: String(start),
      SC_END: String(end),
      SC_MODE: extended ? "extended" : "full",
      SC_PLACEMENTS: useAllPlacements ? "all" : "basic",
      SC_OUT: outPath,
    },
    stdio: ["ignore", "inherit", "inherit", "ipc"],
  });
  children.push(child);
  child.on("message", (message) => {
    if (message?.found && !found) {
      found = message.found;
      const target = process.env.SC_OUT || "artifacts/admin-recovered-password.txt";
      writeFileSync(target, `${found}\n`, { mode: 0o600 });
      const masked = `${found.slice(0, 2)}${"*".repeat(Math.max(0, found.length - 4))}${found.slice(-2)}`;
      console.log(`\n找到匹配口令（已写入 ${target}）：${masked}（长度 ${found.length}）`);
      for (const other of children) if (other !== child) other.kill();
    }
    finished++;
    if (!found && finished === children.length) {
      console.log(`\n未在当前规则内找到匹配口令（已校验 ${total} 个候选，用时 ${Math.round((Date.now() - started) / 1000)} 秒）`);
    }
  });
}

await new Promise((resolve) => {
  const timer = setInterval(() => {
    if (found || children.every((child) => child.exitCode !== null || child.signalCode !== null)) {
      clearInterval(timer);
      resolve();
    }
  }, 200);
});
for (const child of children) child.kill();

if (found) {
  // 用找到的口令做一次真实登录验证（只输出状态，不回显口令）。
  const base = process.env.BASE || "http://127.0.0.1:3001";
  const response = await fetch(`${base}/api/auth`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "login", username: admin.username, password: found }),
    signal: AbortSignal.timeout(20000),
  });
  const json = await response.json().catch(() => null);
  console.log(
    json?.success
      ? `登录验证成功：${admin.username} 可用该口令登录 ${base}`
      : `登录验证失败：HTTP ${response.status} ${json?.error || ""}`,
  );
}
process.exit(found ? 0 : 2);
