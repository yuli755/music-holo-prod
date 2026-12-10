#!/usr/bin/env node
/**
 * Music Holo · 宿主机出网中继（net-relay）
 * ==================================================================
 * 解决什么问题
 * ------------------------------------------------------------------
 * Docker 容器「桥接网络」的出口流量会被 Windows 上运行的代理客户端
 * （Clash 等 TUN 模式）截走：容器解析到的是网易云「真实 IP」，于是这条
 * 连接按 IP 规则匹配、被送到境外节点 —— 而网易云音乐会主动重置或返回
 * 502 拒绝境外节点。实测表现：
 *   · 宿主机进程：API 233ms、音频 CDN 114ms，全部 200/206，稳定；
 *   · 容器直连：间歇性 ECONNRESET / 502，坏窗口可持续数分钟，
 *     音频直链 6/6 全 502（等于「歌能搜到却播不了」）。
 *
 * 为什么不让容器直连系统代理（Clash mixed port）
 * ------------------------------------------------------------------
 * 试过：HTTPS_PROXY=host.docker.internal:7897。Clash 对 music.163.com
 * 的 CONNECT 走了境外节点，同样被重置；而宿主机本机请求之所以没事，是
 * 因为它走的是「域名 sniffing + DIRECT」分支。让容器复刻这条分支，最稳
 * 的办法就是把出网动作搬回宿主机进程。
 *
 * 本脚本做的事（极简，只做一件事）
 * ------------------------------------------------------------------
 *   监听 8890，接受 HTTP CONNECT，校验目标主机在白名单内后，
 *   用「宿主机自己的网络栈」net.connect 出去，然后双向 pipe。
 *   TLS 全程端到端（证书、SNI 一概不碰），对上层完全透明。
 *   另外支持「绝对地址」形式的普通 HTTP 转发（网易云音频直链是
 *   http://，不走 CONNECT，必须放行 80 端口，否则歌能搜到播不了）。
 *
 * 安全边界
 * ------------------------------------------------------------------
 *   · 目标主机白名单：仅音乐业务所需 CDN，其余一律 403
 *   · 目标端口仅 443 与 80
 *   · 为让 Docker 容器经 host.docker.internal 可达，必须监听 0.0.0.0；
 *     安全边界靠上面的白名单：即使被同局域网发现，也只能转发到音乐
 *     CDN 的 80/443，无法用于翻墙或打内网。
 *
 * 运行方式
 * ------------------------------------------------------------------
 *   计划任务（开机自启，推荐）：
 *     schtasks /create /tn "MusicHoloNetRelay" /sc onlogon /rl highest ^
 *       /tr "node C:\...\deploy\net-relay.cjs" /f
 *   手动：
 *     node deploy/net-relay.cjs
 *
 * 容器侧配套（docker-compose.yml 的 app 服务）：
 *   extra_hosts:
 *     - "host.docker.internal:host-gateway"
 *   environment:
 *     - NODE_OPTIONS=--use-env-proxy
 *     - HTTPS_PROXY=http://host.docker.internal:8890
 *     - HTTP_PROXY=http://host.docker.internal:8890
 *     - NO_PROXY=localhost,127.0.0.1,postgres
 */

"use strict";

const net = require("node:net");

/* ------------------------------------------------------------------ */
/* 配置                                                                */
/* ------------------------------------------------------------------ */

const PORT = Number(process.env.RELAY_PORT || 8890);
/**
 * 白名单：音乐业务实际会用到的 CDN / API 主机后缀。
 *
 * ⚠️ 这里漏过一个大坑：早期只写了「网易云官方域名」，结果**音源插件自己的
 * 域名不在里面**，所有解析请求都被中继 403 拒掉，表现为「歌能搜到但一直
 * 卡、一直在重试」。加新音源时务必同步把它的域名补进这份名单。
 *
 * 判断边界始终是「音乐业务需要的域名」——不要为了省事写通配后缀。
 */
const HOST_SUFFIXES = [
  "music.163.com", // 官方 API：榜单 / 搜索 / 歌词 / 歌单 / 歌手
  "music.126.net", // 封面 + 音频 CDN（含 m7 / m10 / p2 等动态子域）
  "126.net", // 兜底：个别图床裸域
  "y.qq.com", // QQ 音乐（多平台换源用）
  "qq.com", // QQ 图床 / 音频 CDN
  "gtimg.cn", // ★ QQ 封面图床（y.gtimg.cn）：漏掉时表现是「搜索结果封面全裂」
  "qpic.cn", // ★ QQ 图床另一域（图片/头像），与 /api/img 白名单保持同步
  "kugou.com", // 酷狗
  "kuwo.cn", // 酷我
  "kwcdn.kuwo.cn", // 酷我图床 CDN
  "migu.cn", // 咪咕
  "xinghai.world", // ★ 星海音源插件自身域名
  /**
   * ★ 以下三个是星海脚本真正发请求的「中转域名」（从 custom_sources 表的
   *   code 字段里抽出来的实际 URL，不是插件名）：
   *     https://zddyr.top / https://yy.zddyr.top  → 搜索、解析主通道
   *     http://gc.kxwa.top                        → 备用解析通道
   *     https://music-api.gdstudio.xyz            → 公开聚合 API
   *   漏掉它们 = 音源全挂，表现就是「歌能搜到、点了之后一直转圈/卡顿重试」。
   */
  "zddyr.top",
  "kxwa.top",
  "gdstudio.xyz",
  "chksz.com",
];
const PORT_ALLOW = new Set([443, 80]); // 443 = API/图床；80 = 网易云音频直链（http://）
const PORT_ALLOW_DEFAULT = 443;
const MAX_HEADER_BYTES = 16 * 1024;

function hostAllowed(host) {
  const h = String(host || "").toLowerCase().replace(/\.$/, "");
  if (!h || /[^a-z0-9.\-]/.test(h)) return false;
  return HOST_SUFFIXES.some((s) => h === s || h.endsWith("." + s));
}

/* ------------------------------------------------------------------ */
/* 服务器                                                              */
/* ------------------------------------------------------------------ */

const server = net.createServer((clientSocket) => {
  let handshakeDone = false;
  let upstream = null;
  let buffer = Buffer.alloc(0);

  const replyText = (line) => {
    try { clientSocket.end(`HTTP/1.1 ${line}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`); } catch (_) {}
  };

  const kill = () => {
    try { clientSocket.destroy(); } catch (_) {}
    try { if (upstream) upstream.destroy(); } catch (_) {}
  };

  clientSocket.on("error", () => kill());

  clientSocket.on("data", (chunk) => {
    if (handshakeDone) return; // 已由 pipe 接管，理论上不会再进来
    buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk;

    const text = buffer.toString("latin1");
    const headerEnd = text.indexOf("\r\n\r\n");
    if (headerEnd === -1) {
      if (buffer.length > MAX_HEADER_BYTES) kill();
      return;
    }

    const requestLine = text.slice(0, text.indexOf("\r\n")).trim().split(/\s+/);
    const method = requestLine[0].toUpperCase();
    const rawTarget = requestLine[1] || "";
    const extra = buffer.subarray(headerEnd + 4); // 客户端可能在头部后抢跑了几字节数据
    buffer = Buffer.alloc(0);

    /* ---------- 分支 A：CONNECT host:443（TLS 隧道） ---------- */
    if (method === "CONNECT") {
      const lastColon = rawTarget.lastIndexOf(":");
      const host = lastColon === -1 ? rawTarget : rawTarget.slice(0, lastColon);
      const port = lastColon === -1 ? PORT_ALLOW_DEFAULT : Number(rawTarget.slice(lastColon + 1));

      if (!PORT_ALLOW.has(port) || !hostAllowed(host)) {
        replyText("403 Forbidden");
        return;
      }

      upstream = net.connect(port, host);
      upstream.on("error", () => { replyText("502 Bad Gateway"); kill(); });
      upstream.on("connect", () => {
        handshakeDone = true;
        try { clientSocket.write("HTTP/1.1 200 Connection established\r\n\r\n"); } catch (_) {}
        if (extra.length) upstream.write(extra);
        clientSocket.pipe(upstream);
        upstream.pipe(clientSocket);
      });
      return;
    }

    /* ---------- 分支 B：绝对地址 HTTP（http://CDN/...） ----------
     * 代理形式的请求目标是完整 URL，改成源站形式（只留 path）再转发，
     * 其余请求头原样带上；Host 头若缺失则按目标主机补一个。        */
    if (!rawTarget.startsWith("http://")) {
      kill();
      return;
    }

    let target;
    try { target = new URL(rawTarget); } catch (_) { kill(); return; }
    const host = target.hostname;
    const port = Number(target.port || 80);

    if (!PORT_ALLOW.has(port) || !hostAllowed(host)) {
      replyText("403 Forbidden");
      return;
    }

    const headerText = text.slice(0, headerEnd);
    const fixedLines = headerText.split("\r\n").map((line) => {
      if (/^[A-Z]+\s+http:\/\//i.test(line)) {
        return line.replace(/^([A-Z]+)\s+http:\/\/[^/]+(\S*)/i, `$1${target.pathname}${target.search}`);
      }
      return line;
    });
    if (!/^host:/im.test(headerText)) fixedLines.splice(1, 0, `Host: ${target.host}`);

    upstream = net.connect(port, host);
    upstream.on("error", () => { replyText("502 Bad Gateway"); kill(); });
    upstream.on("connect", () => {
      handshakeDone = true;
      upstream.write(fixedLines.join("\r\n") + "\r\n\r\n");
      if (extra.length) upstream.write(extra);
      clientSocket.pipe(upstream);
      upstream.pipe(clientSocket);
    });
  });
});

server.on("error", (e) => {
  const code = e && e.code;
  // 端口被占用：说明已经有一个中继在服务，安静退出（退出码 2 让守护脚本别重启）
  if (code === "EADDRINUSE") {
    console.log(`[net-relay] ${PORT} 已被占用（已有实例在跑），本实例退出`);
    process.exit(2);
  }
  console.error(`[net-relay] listen failed: ${code || e.message}`);
  process.exit(1);
});

server.listen(PORT, process.env.RELAY_BIND || "0.0.0.0", () => {
  const shown = process.env.RELAY_BIND || "0.0.0.0";
  console.log(`[net-relay] listening on ${shown}:${PORT} (music CDN allowlist, CONNECT + http-forward)`);
});
