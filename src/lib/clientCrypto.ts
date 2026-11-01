/**
 * 端侧同步哈希实现（MD5 / SHA1 / SHA256）
 * ------------------------------------------------------------------
 * 为什么不用 WebCrypto：`crypto.subtle.digest` 是**异步**的，而且不提供 MD5。
 * LX 音源脚本里的 `lx.utils.crypto.md5(str)` 是**同步返回十六进制字符串**，
 * 大量脚本用它拼签名参数（例如 `sign = md5(params + salt)`）后立刻发请求。
 * 返回 Promise 或返回一个"看起来像哈希"的假值，都会让脚本拿到错误签名，
 * 上游只回 403/参数错误 —— 这种失败极难排查，所以必须是真算法。
 *
 * 三个算法都按 RFC 实现，输入按 UTF-8 编码，输出小写十六进制。
 */

/** UTF-8 编码为字节数组（与 Node Buffer.from(str, "utf8") 一致） */
export function utf8Bytes(input: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < input.length; i++) {
    let c = input.charCodeAt(i);
    if (c < 0x80) {
      out.push(c);
    } else if (c < 0x800) {
      out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < input.length) {
      // 代理对：合成为单个码位后按 4 字节编码
      const next = input.charCodeAt(i + 1);
      c = 0x10000 + ((c - 0xd800) << 10) + (next - 0xdc00);
      i++;
      out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    } else {
      out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
  }
  return out;
}

/** 任意输入归一化为字节数组 */
function toBytes(data: unknown): number[] {
  if (typeof data === "string") return utf8Bytes(data);
  if (data instanceof Uint8Array) return Array.from(data);
  if (Array.isArray(data)) return data.map((n) => Number(n) & 0xff);
  if (data instanceof ArrayBuffer) return Array.from(new Uint8Array(data));
  return utf8Bytes(String(data ?? ""));
}

/** 供 utils 复用的内部字节序列化 */
export function bytesToHex(bytes: number[]): string {
  let out = "";
  for (const b of bytes) out += (b & 0xff).toString(16).padStart(2, "0");
  return out;
}

/** 追加 64 位小端长度（MD5 用） */
function pushU64LE(out: number[], value: number): void {
  const lo = value % 4294967296;
  const hi = Math.floor(value / 4294967296);
  out.push(lo & 0xff, (lo >>> 8) & 0xff, (lo >>> 16) & 0xff, (lo >>> 24) & 0xff);
  out.push(hi & 0xff, (hi >>> 8) & 0xff, (hi >>> 16) & 0xff, (hi >>> 24) & 0xff);
}

/** 追加 64 位大端长度（SHA 系列用） */
function pushU64BE(out: number[], value: number): void {
  const lo = value % 4294967296;
  const hi = Math.floor(value / 4294967296);
  out.push((hi >>> 24) & 0xff, (hi >>> 16) & 0xff, (hi >>> 8) & 0xff, hi & 0xff);
  out.push((lo >>> 24) & 0xff, (lo >>> 16) & 0xff, (lo >>> 8) & 0xff, lo & 0xff);
}

/* ============================== MD5 ============================== */

/** MD5 循环左移位数表 */
const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

/** MD5 混淆常量 K[i] = floor(abs(sin(i + 1)) * 2^32) */
const MD5_K = (() => {
  const k = new Array<number>(64);
  for (let i = 0; i < 64; i++) k[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296);
  return k;
})();

const rotl32 = (x: number, n: number): number => ((x << n) | (x >>> (32 - n))) >>> 0;

/** MD5 摘要（输入字节 → 16 字节） */
function md5Bytes(input: number[]): number[] {
  // 追加填充位：0x80 + 若干 0x00，使长度 ≡ 56 (mod 64)
  const bitLen = input.length * 8;
  const padded = input.slice();
  padded.push(0x80);
  while (padded.length % 64 !== 56) padded.push(0);
  // 追加 64 位小端长度。用除法而非 >>> 取高 32 位：位运算会把操作数截成 32 位，
  // 输入超过 512MB 时长度字段就错了（而 JS number 本可精确表示到 2^53）。
  pushU64LE(padded, bitLen);

  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;

  for (let chunk = 0; chunk < padded.length; chunk += 64) {
    const M = new Array<number>(16);
    for (let j = 0; j < 16; j++) {
      const o = chunk + j * 4;
      M[j] = padded[o] | (padded[o + 1] << 8) | (padded[o + 2] << 16) | (padded[o + 3] << 24);
    }
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F: number, g: number;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }
      F = (F + A + MD5_K[i] + M[g]) >>> 0;
      A = D;
      D = C;
      C = B;
      B = (B + rotl32(F, MD5_S[i])) >>> 0;
    }
    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  const out: number[] = [];
  for (const word of [a0, b0, c0, d0]) {
    out.push(word & 0xff, (word >>> 8) & 0xff, (word >>> 16) & 0xff, (word >>> 24) & 0xff);
  }
  return out;
}

/** MD5 十六进制摘要（32 位小写） */
export function md5Hex(data: unknown): string {
  const bytes = md5Bytes(toBytes(data));
  let out = "";
  for (const b of bytes) out += b.toString(16).padStart(2, "0");
  return out;
}

/* ============================== SHA1 ============================== */

/**
 * SHA1 摘要（输入字节 → 20 字节）
 *
 * 注意：SHA-1 主循环的左移量是**固定 5 位**，没有 MD5 那样的逐轮位移表。
 */
function sha1Bytes(input: number[]): number[] {
  const bitLen = input.length * 8;
  const padded = input.slice();
  padded.push(0x80);
  while (padded.length % 64 !== 56) padded.push(0);
  pushU64BE(padded, bitLen);

  let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0;

  for (let chunk = 0; chunk < padded.length; chunk += 64) {
    const w = new Array<number>(80);
    for (let j = 0; j < 16; j++) {
      const o = chunk + j * 4;
      w[j] = (padded[o] << 24) | (padded[o + 1] << 16) | (padded[o + 2] << 8) | padded[o + 3];
    }
    for (let j = 16; j < 80; j++) {
      w[j] = rotl32(w[j - 3] ^ w[j - 8] ^ w[j - 14] ^ w[j - 16], 1);
    }
    let A = h0, B = h1, C = h2, D = h3, E = h4;
    for (let i = 0; i < 80; i++) {
      let F: number, K: number;
      if (i < 20) {
        F = (B & C) | (~B & D);
        K = 0x5a827999;
      } else if (i < 40) {
        F = B ^ C ^ D;
        K = 0x6ed9eba1;
      } else if (i < 60) {
        F = (B & C) | (B & D) | (C & D);
        K = 0x8f1bbcdc;
      } else {
        F = B ^ C ^ D;
        K = 0xca62c1d6;
      }
      // 规范固定左移 5 位
      const temp = (rotl32(A, 5) + F + E + K + w[i]) >>> 0;
      E = D;
      D = C;
      C = rotl32(B, 30);
      B = A;
      A = temp;
    }
    h0 = (h0 + A) >>> 0;
    h1 = (h1 + B) >>> 0;
    h2 = (h2 + C) >>> 0;
    h3 = (h3 + D) >>> 0;
    h4 = (h4 + E) >>> 0;
  }

  const out: number[] = [];
  for (const word of [h0, h1, h2, h3, h4]) {
    out.push((word >>> 24) & 0xff, (word >>> 16) & 0xff, (word >>> 8) & 0xff, word & 0xff);
  }
  return out;
}

/** SHA1 十六进制摘要（40 位小写） */
export function sha1Hex(data: unknown): string {
  const bytes = sha1Bytes(toBytes(data));
  let out = "";
  for (const b of bytes) out += b.toString(16).padStart(2, "0");
  return out;
}

/* ============================= SHA256 ============================= */

/** SHA256 混淆常量（前 64 个素数立方根小数部分的前 32 位） */
const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

/** SHA256 摘要（输入字节 → 32 字节） */
function sha256Bytes(input: number[]): number[] {
  const bitLen = input.length * 8;
  const padded = input.slice();
  padded.push(0x80);
  while (padded.length % 64 !== 56) padded.push(0);
  pushU64BE(padded, bitLen);

  const h = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];

  const rotr = (x: number, n: number): number => ((x >>> n) | (x << (32 - n))) >>> 0;

  for (let chunk = 0; chunk < padded.length; chunk += 64) {
    const w = new Array<number>(64);
    for (let j = 0; j < 16; j++) {
      const o = chunk + j * 4;
      w[j] = (padded[o] << 24) | (padded[o + 1] << 16) | (padded[o + 2] << 8) | padded[o + 3];
    }
    for (let j = 16; j < 64; j++) {
      const s0 = rotr(w[j - 15], 7) ^ rotr(w[j - 15], 18) ^ (w[j - 15] >>> 3);
      const s1 = rotr(w[j - 2], 17) ^ rotr(w[j - 2], 19) ^ (w[j - 2] >>> 10);
      w[j] = (w[j - 16] + s0 + w[j - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  }

  const out: number[] = [];
  for (const word of h) {
    out.push((word >>> 24) & 0xff, (word >>> 16) & 0xff, (word >>> 8) & 0xff, word & 0xff);
  }
  return out;
}

/** SHA256 十六进制摘要（64 位小写） */
export function sha256Hex(data: unknown): string {
  const bytes = sha256Bytes(toBytes(data));
  let out = "";
  for (const b of bytes) out += b.toString(16).padStart(2, "0");
  return out;
}
