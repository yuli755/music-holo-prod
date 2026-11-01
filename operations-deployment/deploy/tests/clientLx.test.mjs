/**
 * 端侧 LX 运行时 · 纯函数单测
 * ------------------------------------------------------------------
 * 覆盖两处最容易出错、且出错后极难定位的地方：
 *   1. 端侧哈希（MD5 / SHA1 / SHA256）—— 音源脚本靠它拼签名，算错就是
 *      上游静默 403，没有堆栈、没有提示，只能靠对拍标准向量发现。
 *   2. 直链提取 —— 脚本返回值形态千奇百怪（裸字符串 / 对象 / 嵌套 / JSON 串），
 *      提取失败等于解析功能整体失效。
 *
 * 运行：node --experimental-strip-types --no-warnings operations-deployment/deploy/tests/clientLx.test.mjs
 */

import { md5Hex, sha1Hex, sha256Hex, utf8Bytes } from "../../../src/lib/clientCrypto.ts";
import { extractClientUrl } from "../../../src/lib/lxUrlExtract.ts";

let passed = 0;
let failed = 0;

function check(name, actual, expected) {
  const ok = actual === expected;
  if (ok) {
    passed++;
    console.log(`  PASS  ${name}`);
  } else {
    failed++;
    console.log(`  FAIL  ${name}\n        期望: ${expected}\n        实际: ${actual}`);
  }
}

function throws(name, fn, pattern) {
  try {
    fn();
    failed++;
    console.log(`  FAIL  ${name}（应当抛出异常但没有）`);
  } catch (err) {
    const message = err?.message || String(err);
    if (pattern && !pattern.test(message)) {
      failed++;
      console.log(`  FAIL  ${name}（异常信息不匹配）\n        期望匹配: ${pattern}\n        实际: ${message}`);
    } else {
      passed++;
      console.log(`  PASS  ${name}`);
    }
  }
}

console.log("\n端侧哈希（与 Node crypto 对拍）");

// 标准测试向量
check("md5(空串)", md5Hex(""), "d41d8cd98f00b204e9800998ecf8427e");
check("md5(abc)", md5Hex("abc"), "900150983cd24fb0d6963f7d28e17f72");
check("md5(The quick brown fox jumps over the lazy dog)", md5Hex("The quick brown fox jumps over the lazy dog"), "9e107d9d372bb6826bd81d3542a419d6");

check("sha1(空串)", sha1Hex(""), "da39a3ee5e6b4b0d3255bfef95601890afd80709");
check("sha1(abc)", sha1Hex("abc"), "a9993e364706816aba3e25717850c26c9cd0d89d");
check("sha1(长文本)", sha1Hex("The quick brown fox jumps over the lazy dog"), "2fd4e1c67a2d28fced849ee1bb76e7391b93eb12");

check("sha256(空串)", sha256Hex(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
check("sha256(abc)", sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
check("sha256(长文本)", sha256Hex("The quick brown fox jumps over the lazy dog"), "d7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592");

// UTF-8 编码正确性：中文必须按 UTF-8 多字节参与哈希，而不是按 UTF-16 码元
check("utf8Bytes(音乐) 字节数", utf8Bytes("音乐").length, 6);
check("utf8Bytes(A) 字节数", utf8Bytes("A").length, 1);
check("utf8Bytes(emoji) 字节数", utf8Bytes("🎵").length, 4);

/*
 * 与 Node 内置 crypto 直接对拍。
 * 不手写期望常量：凭记忆写的哈希值一旦有误，测试失败时根本分不清
 * 是实现错了还是期望值错了。拿标准库当基准，这个歧义就不存在。
 * 覆盖重点：中文多字节、以及跨 55/56/64 字节填充分块边界的长度
 * （MD5/SHA 的填充规则在 56 字节处会多出一个分块，是最易写错的地方）。
 */
const { createHash } = await import("node:crypto");
const ref = (algo, input) => createHash(algo).update(input, "utf8").digest("hex");

const crossCases = [
  ["音乐", "中文两字"],
  ["网易云音乐 VIP 歌曲", "中英混排"],
  ["a".repeat(55), "55 字节（填充边界前）"],
  ["a".repeat(56), "56 字节（填充需多一分块）"],
  ["a".repeat(63), "63 字节"],
  ["a".repeat(64), "64 字节（整分块）"],
  ["a".repeat(65), "65 字节（跨两分块）"],
  ["a".repeat(119), "119 字节"],
  ["a".repeat(120), "120 字节"],
  ["🎵🎶", "代理对 emoji"],
];

for (const [input, label] of crossCases) {
  check(`md5 对拍 · ${label}`, md5Hex(input), ref("md5", input));
  check(`sha1 对拍 · ${label}`, sha1Hex(input), ref("sha1", input));
  check(`sha256 对拍 · ${label}`, sha256Hex(input), ref("sha256", input));
}

console.log("\n直链提取");

check("裸 URL 字符串", extractClientUrl("https://cdn.example.com/a.mp3"), "https://cdn.example.com/a.mp3");
check("协议相对 URL", extractClientUrl("//cdn.example.com/a.mp3"), "https://cdn.example.com/a.mp3");
check("http 自动升级为 https", extractClientUrl("http://cdn.example.com/a.mp3"), "https://cdn.example.com/a.mp3");
check("对象里的 url 字段", extractClientUrl({ url: "https://cdn.example.com/b.flac" }), "https://cdn.example.com/b.flac");
check("playUrl 字段", extractClientUrl({ playUrl: "https://cdn.example.com/c.mp3" }), "https://cdn.example.com/c.mp3");
check("嵌套 data 字段", extractClientUrl({ data: { url: "https://cdn.example.com/d.mp3" } }), "https://cdn.example.com/d.mp3");
check("JSON 字符串返回值", extractClientUrl('{"url":"https://cdn.example.com/e.mp3"}'), "https://cdn.example.com/e.mp3");
check("带空格的字符串", extractClientUrl("  https://cdn.example.com/f.mp3  "), "https://cdn.example.com/f.mp3");

throws("空值", () => extractClientUrl(null), /未返回音频直链/);
throws("空字符串", () => extractClientUrl(""), /未返回音频直链/);
throws("非 URL 字符串", () => extractClientUrl("not a url"), /未返回音频直链/);
throws("404 页面地址", () => extractClientUrl("https://music.163.com/404"), /无可用播放权限/);
throws("带 404 后缀", () => extractClientUrl("https://cdn.example.com/404?x=1"), /无可用播放权限/);
// ftp:// 不匹配 URL 识别规则，走「未返回直链」分支（而非「不合法」），这是预期行为
throws("非 http 协议", () => extractClientUrl("ftp://cdn.example.com/a.mp3"), /未返回音频直链/);
// 协议被识别但非 http(s) 的情况：对象字段里显式给了 ws:// 才会触发「不合法」
throws("对象里的非 http 协议", () => extractClientUrl({ url: "ws://cdn.example.com/a.mp3" }), /不合法/);
throws("超长地址", () => extractClientUrl("https://cdn.example.com/" + "a".repeat(2100)), /不合法/);

/*
 * Worker 源码必须是浏览器能直接执行的纯 JavaScript。
 *
 * 这组用例补的是一个真实踩过的坑：原先 Worker 写成独立的 .worker.ts，
 * 用 `new Worker(new URL("./x.worker.ts", import.meta.url))` 加载。
 * Turbopack 不转译它，产物是带 `interface` / `: Uint8Array` 的 .ts 文件，
 * 浏览器一加载就 SyntaxError —— 端侧音源在真机上 100% 启动失败，
 * 而当时的纯函数单测全绿，完全照不出来。
 *
 * 所以这里直接对 Worker 源码求值：语法错误、以及 Worker 侧哈希
 * 与宿主侧哈希不一致，都会在这里失败。
 */
console.log("\nWorker 源码可执行性与哈希一致性");

const { CLIENT_LX_WORKER_SOURCE, CLIENT_LX_HASH_SOURCE } = await import(
  "../../../src/lib/clientLxWorkerSource.ts"
);

// ① 语法必须合法：含任何 TS 类型语法或语法错误，new Function 会直接抛
let workerSyntaxOk = true;
let workerSyntaxErr = "";
try {
  // Worker 源码引用 self，这里注入一个替身让它能被求值
  new Function("self", CLIENT_LX_WORKER_SOURCE);
} catch (err) {
  workerSyntaxOk = false;
  workerSyntaxErr = err?.message || String(err);
}
check(
  `Worker 源码是合法 JS${workerSyntaxOk ? "" : `（${workerSyntaxErr}）`}`,
  workerSyntaxOk,
  true
);

// ② 确认源码里不含 TypeScript 专有语法（打包器未转译的特征）
check("Worker 源码不含 interface 声明", /\binterface\s+\w+\s*\{/.test(CLIENT_LX_WORKER_SOURCE), false);
check("Worker 源码不含类型注解", /:\s*(Uint8Array|string|number|boolean)\s*[),=;]/.test(CLIENT_LX_WORKER_SOURCE), false);
check("Worker 源码不含 as 断言", /\bas\s+(unknown|any)\b/.test(CLIENT_LX_WORKER_SOURCE), false);

// ③ Worker 侧哈希与宿主侧哈希必须逐字节一致。
//    两份实现分开写（Blob Worker 没有模块解析上下文，不能 import），
//    一旦漂移，脚本签名在 Worker 里算错而本地测试照样通过。
const hashSandbox = new Function(`${CLIENT_LX_HASH_SOURCE}\nreturn { md5Hex, sha1Hex, sha256Hex };`)();

for (const [input, label] of crossCases) {
  check(`Worker md5 == 宿主 md5 · ${label}`, hashSandbox.md5Hex(input), md5Hex(input));
  check(`Worker sha1 == 宿主 sha1 · ${label}`, hashSandbox.sha1Hex(input), sha1Hex(input));
  check(`Worker sha256 == 宿主 sha256 · ${label}`, hashSandbox.sha256Hex(input), sha256Hex(input));
}
// 同时再与 Node 标准库对一次，确保两份实现不是「一起错」
check("Worker md5 与 Node 一致", hashSandbox.md5Hex("音乐"), ref("md5", "音乐"));
check("Worker sha256 与 Node 一致", hashSandbox.sha256Hex("abc"), ref("sha256", "abc"));

console.log(`\n结果: ${passed} 通过 / ${failed} 失败\n`);
if (failed > 0) process.exit(1);
