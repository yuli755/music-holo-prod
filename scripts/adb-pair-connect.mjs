// 无线调试配对 + 连接（配对码从环境变量读取，避免明文出现在命令行）
// 用法: node scripts/adb-pair-connect.mjs <host:pairPort>
import { execFileSync } from "node:child_process";

const ADB = process.env.ADB_PATH || "D:/SDK/APK/platform-tools/adb.exe";
const HOSTPORT = process.argv[2] || process.env.PAIR_ADDR;
const CODE = process.env.PAIR_CODE;
const CDP_PORT = process.argv[3] || process.env.CDP_PORT || "9222";

const adb = (...a) => {
  try {
    return execFileSync(ADB, a, { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
  } catch (e) {
    return (e.stdout || "") + (e.stderr || "") + `\n[exit=${e.status}]`;
  }
};

console.log("== 1) pair ==");
console.log(adb("pair", HOSTPORT, CODE).trim());

console.log("== 2) mdns ==");
const mdns = adb("mdns", "services");
console.log(mdns.trim());

const lines = mdns.split(/\r?\n/);
const connectAddr = lines
  .filter((l) => l.includes("_adb-tls-connect"))
  .map((l) => l.trim().split(/\s+/).pop())
  .filter(Boolean)[0];

console.log("== 3) connect ==");
console.log(adb("connect", connectAddr || HOSTPORT).trim());

console.log("== 4) devices ==");
console.log(adb("devices", "-l").trim());
