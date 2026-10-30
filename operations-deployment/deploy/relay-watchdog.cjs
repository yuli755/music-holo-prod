#!/usr/bin/env node
/**
 * Music Holo · 出网中继看护（relay-watchdog）
 * ==================================================================
 * 为什么需要它
 * ------------------------------------------------------------------
 * 曾经出过这样一次故障：宿主机重启/中继进程意外退出后没人拉起它，
 * 于是容器的 HTTP_PROXY 指向一个死端口，**所有**容器出网全部失败。
 * 表现极具误导性 ——
 *   · 搜索、榜单、歌词全部正常（那些请求走手机端直连，不经容器）
 *   · 唯独点了播放就"一直卡、一直转圈"，因为 /api/sources/resolve
 *     整条链路全在容器里执行，一个都出不去。
 * 排查绕了很远，最后才发现只是 8890 没有进程在监听。
 *
 * 本脚本做的事：每隔 POLL_INTERVAL_MS 探一次中继端口，
 * 不在监听就把它拉起来。极轻量，不代理任何流量。
 *
 * 为什么不写 systemd / 服务
 * ------------------------------------------------------------------
 * Windows 上最省事且够用的方式是「登录时启动的计划任务」：
 *   schtasks /create /tn "MusicHoloNetRelayWatchdog" /sc onlogon /rl highest ^
 *     /tr "node C:\...\deploy\relay-watchdog.cjs" /f
 * 真正需要常驻不依赖登录的场景再换成 nssm 注册成服务。
 *
 * 运行方式
 * ------------------------------------------------------------------
 *   node deploy/relay-watchdog.cjs          # 前台看护
 *   node deploy/relay-watchdog.cjs --once   # 只检查/拉起一次就退出
 */

"use strict";

const net = require("node:net");
const { spawn } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");

const PORT = Number(process.env.RELAY_PORT || 8890);
const RELAY = path.join(__dirname, "net-relay.cjs");
const LOG = path.join(__dirname, "..", ".tmp-relay.log");
const POLL_INTERVAL_MS = Number(process.env.RELAY_POLL_MS || 30000);
const ONCE = process.argv.includes("--once");

function log(msg) {
  const line = `[watchdog ${new Date().toISOString()}] ${msg}`;
  console.log(line);
  try { fs.appendFileSync(LOG, line + "\n"); } catch (_) {}
}

/** 端口是否已有东西在监听（不区分是不是我们的中继，占住了就说明链路通） */
function portAlive() {
  return new Promise((resolve) => {
    const sock = net.connect({ host: "127.0.0.1", port: PORT });
    const done = (ok) => {
      try { sock.destroy(); } catch (_) {}
      resolve(ok);
    };
    sock.setTimeout(2000);
    sock.once("connect", () => done(true));
    sock.once("timeout", () => done(false));
    sock.once("error", () => done(false));
  });
}

/** 拉起中继，完全脱离本进程（detached），不会随看护退出而被带走 */
function startRelay() {
  const out = fs.openSync(LOG, "a");
  const child = spawn(process.execPath, [RELAY], {
    detached: true,
    stdio: ["ignore", out, out],
    env: process.env,
  });
  child.unref();
  return child.pid;
}

async function ensure() {
  if (await portAlive()) {
    if (ONCE) log(`端口 ${PORT} 正常，无需操作`);
    return true;
  }
  const pid = startRelay();
  log(`端口 ${PORT} 无监听 → 已拉起中继（pid=${pid}）`);
  // 给中继一点时间 listen，再确认一次，确认失败要把话说清楚
  await new Promise((r) => setTimeout(r, 1200));
  const ok = await portAlive();
  log(ok ? `中继确认就绪（${PORT}）` : `⚠️ 中继拉起后仍不可达，请检查 ${LOG}`);
  return ok;
}

(async () => {
  log(`看护启动：端口 ${PORT}，轮询 ${POLL_INTERVAL_MS / 1000}s`);
  await ensure();
  if (ONCE) return;

  setInterval(async () => {
    try {
      if (await portAlive()) return;
      log(`检测到中继掉线，尝试重启`);
      await ensure();
    } catch (e) {
      log(`检查出错：${e && e.message}`);
    }
  }, POLL_INTERVAL_MS);

  // 看护本身也别被信号莫名带走
  const stop = (sig) => { log(`收到 ${sig}，看护退出`); process.exit(0); };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
})();
