/**
 * 并发请求合并 —— 语义测试
 *
 * 关键断言：同一 key 的并发调用只执行一次任务；
 * 不同 key 互不影响；失败会传播给所有等待者；失败后可以重试。
 */

import { createInflight } from "../../../src/lib/inflight.ts";

let pass = 0;
let fail = 0;

function check(name, actual, expected) {
  const ok = Object.is(actual, expected);
  if (ok) pass += 1;
  else {
    fail += 1;
    console.log(`  失败: ${name}\n    期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`);
  }
}

function ok(name, cond, detail = "") {
  if (cond) pass += 1;
  else {
    fail += 1;
    console.log(`  失败: ${name}${detail ? ` :: ${detail}` : ""}`);
  }
}

const tick = () => new Promise((r) => setTimeout(r, 0));

console.log("并发合并 · 同一 key 只执行一次");
{
  const inflight = createInflight();
  let calls = 0;
  const task = async () => {
    calls += 1;
    await tick();
    return "value";
  };
  const [a, b, c] = await Promise.all([
    inflight.run("k", task),
    inflight.run("k", task),
    inflight.run("k", task),
  ]);
  check("任务只执行一次", calls, 1);
  check("三个调用拿到同一结果", `${a}|${b}|${c}`, "value|value|value");
  check("完成后清理", inflight.size(), 0);
}

console.log("并发合并 · 不同 key 独立");
{
  const inflight = createInflight();
  let calls = 0;
  const task = async (v) => {
    calls += 1;
    await tick();
    return v;
  };
  const [a, b] = await Promise.all([
    inflight.run("a", () => task("A")),
    inflight.run("b", () => task("B")),
  ]);
  check("两个 key 各执行一次", calls, 2);
  check("结果各自独立", `${a}|${b}`, "A|B");
}

console.log("并发合并 · 失败传播与重试");
{
  const inflight = createInflight();
  let calls = 0;
  const failing = async () => {
    calls += 1;
    await tick();
    throw new Error("upstream down");
  };
  const results = await Promise.allSettled([
    inflight.run("k", failing),
    inflight.run("k", failing),
  ]);
  check("两个等待者都收到失败", results.filter((r) => r.status === "rejected").length, 2);
  check("失败原因一致", results[0].reason.message, "upstream down");
  check("失败后清理", inflight.size(), 0);

  let recovered = false;
  await inflight.run("k", async () => {
    recovered = true;
    return "ok";
  });
  ok("失败后可以重新发起", recovered);
  check("重试也算一次调用", calls, 1);
}

console.log("并发合并 · 串行调用不共享");
{
  const inflight = createInflight();
  let calls = 0;
  const task = async () => {
    calls += 1;
    return calls;
  };
  const first = await inflight.run("k", task);
  const second = await inflight.run("k", task);
  check("先完成后再次调用会重新执行", `${first}|${second}`, "1|2");
}

console.log("并发合并 · clear 不误删新 Promise");
{
  const inflight = createInflight();
  const slow = () => new Promise((r) => setTimeout(() => r("slow"), 5));
  const p = inflight.run("k", slow);
  inflight.clear();
  check("clear 后计数归零", inflight.size(), 0);
  const fresh = inflight.run("k", async () => "fresh");
  check("clear 后可注册新请求", await fresh, "fresh");
  check("旧请求仍能完成", await p, "slow");
}

console.log(`\n并发合并: ${pass} 通过, ${fail} 失败`);
if (fail > 0) process.exit(1);
