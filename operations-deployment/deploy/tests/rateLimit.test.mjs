/**
 * rateLimit 单元测试（登录防爆破语义）
 * 运行：node deploy/tests/rateLimit.test.mjs
 * 钉住的语义：
 *  1. 窗口内达到上限后拒绝，并给出 Retry-After；
 *  2. record=false 的预检查询**不占额度**（登录成功不消耗自己配额的前提）；
 *  3. 被封后查询同样返回拒绝（先查后拦不能漏判）；
 *  4. 窗口滑过后自动放行；
 *  5. 不同 key 互不影响（IP 维度隔离）。
 */
import { check, finish } from "./harness.mjs";
import { rateLimit } from "../../../shared-web-app/src/lib/rateLimit.ts";

const DAY = 24 * 60 * 60 * 1000;

/* 假时钟：只前进不后退，测完必须还原 */
const realNow = Date.now;
let offset = 0;
Date.now = () => realNow() + offset;
const advance = (ms) => {
  offset += ms;
};

try {
  /* 1 基本计数：limit=3 */
  check("第1次放行", rateLimit("t:a", 3, DAY).ok, true);
  check("第2次放行", rateLimit("t:a", 3, DAY).ok, true);
  check("第3次放行", rateLimit("t:a", 3, DAY).ok, true);
  const blocked = rateLimit("t:a", 3, DAY);
  check("第4次拒绝", blocked.ok, false);
  check("拒绝带 Retry-After>=1", blocked.retryAfter >= 1, true);

  /* 2 预检查询不占额：全新 key 连查 10 次仍有余量 */
  for (let i = 0; i < 10; i++) {
    if (rateLimit("t:b", 3, DAY, false).ok !== true) check("预检不占额(第" + (i + 1) + "次)", false, true);
  }
  check("预检 10 次后仍满额可写", rateLimit("t:b", 3, DAY).ok, true);

  /* 3 被封后预检同样返回拒绝（不能因不计数就漏判） */
  rateLimit("t:c", 1, DAY); // 占满
  const preBlocked = rateLimit("t:c", 1, DAY, false);
  check("被封后预检也拒绝", preBlocked.ok, false);

  /* 4 窗口滑过后放行 */
  advance(DAY + 1);
  check("窗口滑过后放行", rateLimit("t:a", 3, DAY).ok, true);

  /* 5 key 隔离：a 被封不影响 d */
  advance(-DAY - 1); // 时间拉回（仅测试内使用，两桶同时过期无所谓）
  rateLimit("t:e", 1, DAY); // e 占满
  check("key 隔离（e 封不影响 d）", rateLimit("t:d", 3, DAY).ok, true);
  check("key 隔离（e 本身已封）", rateLimit("t:e", 1, DAY).ok, false);
} finally {
  Date.now = realNow;
}

finish("rateLimit");
