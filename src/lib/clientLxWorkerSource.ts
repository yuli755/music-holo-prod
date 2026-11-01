/**
 * 端侧 LX 执行器的 Worker 源码（纯 JavaScript 字符串）
 * ------------------------------------------------------------------
 * 为什么是字符串而不是独立的 .worker.ts 文件：
 *   `new Worker(new URL("./x.worker.ts", import.meta.url))` 在当前
 *   Next 16 / Turbopack 下不会被转译 —— 实测产物是
 *   `.next/static/media/clientLx.worker.*.ts`，里面仍带 interface、
 *   `: Uint8Array` 等类型语法，浏览器一加载就是 SyntaxError。
 *   也就是说端侧音源在真机上会 100% 启动失败，而纯函数单测照样全绿。
 *
 *   把源码作为字符串常量参与打包，再在运行时用 Blob URL 起 Worker，
 *   就绕开了打包器对 worker 入口的特殊处理：字符串一定是代码、
 *   一定被原样保留，没有任何转译假设。
 *
 * 代价：这段代码不受 TypeScript 检查。所以它被刻意写得很薄 ——
 * 只做「跑脚本 + 转发消息」，所有能静态检查的逻辑（哈希、直链提取、
 * 音质降级）都留在宿主侧的 .ts 文件里，由单测覆盖。
 *
 * 哈希实现通过 `__HASH_IMPL__` 占位注入，与宿主共用 clientCrypto.ts
 * 的同一份算法源码，避免两处各写一遍导致签名结果不一致。
 */

/** Worker 主体（不含哈希实现，由 buildWorkerSource 注入） */
const WORKER_BODY = String.raw`
'use strict';

/* ---------- 工具：字节与编码 ---------- */

function strToBytes(str) {
  return Array.from(new TextEncoder().encode(String(str == null ? '' : str)));
}

function b64ToBytes(b64) {
  var binary = atob(b64);
  var arr = new Uint8Array(binary.length);
  for (var i = 0; i < binary.length; i++) arr[i] = binary.charCodeAt(i);
  return arr;
}

function hexToBytes(hex) {
  var clean = String(hex).replace(/[^0-9a-f]/gi, '');
  var arr = new Uint8Array(Math.floor(clean.length / 2));
  for (var i = 0; i < arr.length; i++) arr[i] = parseInt(clean.substr(i * 2, 2), 16);
  return arr;
}

function toBytes(data, enc) {
  if (data instanceof Uint8Array) return data;
  if (Array.isArray(data)) return new Uint8Array(data);
  if (typeof data === 'string') {
    if (enc === 'base64') return b64ToBytes(data);
    if (enc === 'hex') return hexToBytes(data);
    return new TextEncoder().encode(data);
  }
  return new Uint8Array(0);
}

function bytesToStr(buf, format) {
  if (buf == null) return '';
  if (typeof buf === 'string') return buf;
  var bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (format === 'base64') {
    var binary = '';
    var CHUNK = 0x8000;
    for (var i = 0; i < bytes.length; i += CHUNK) {
      binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + CHUNK)));
    }
    return btoa(binary);
  }
  if (format === 'hex') {
    var out = '';
    for (var j = 0; j < bytes.length; j++) out += bytes[j].toString(16).padStart(2, '0');
    return out;
  }
  return new TextDecoder().decode(bytes);
}

function concatBytes(list) {
  var total = 0;
  for (var i = 0; i < list.length; i++) total += list[i] ? list[i].length : 0;
  var out = new Uint8Array(total);
  var off = 0;
  for (var j = 0; j < list.length; j++) {
    if (list[j]) { out.set(list[j], off); off += list[j].length; }
  }
  return out;
}

/* ---------- Buffer 兼容层 ---------- */

function makeBufferShim() {
  var B = function (input, enc) { return toBytes(input, enc); };
  B.from = function (data, enc) { return toBytes(data, enc); };
  B.isBuffer = function (v) { return v instanceof Uint8Array; };
  B.byteLength = function (v) { return toBytes(v).length; };
  B.concat = concatBytes;
  B.alloc = function (n) { return new Uint8Array(Number(n) || 0); };
  return B;
}

/* ---------- 音源声明规范化 ---------- */

var SOURCE_KEYS = ['kw', 'kg', 'tx', 'wy', 'mg', 'local', 'qs'];

function normalizeSources(raw) {
  var out = {};
  if (!raw || typeof raw !== 'object') return out;
  Object.keys(raw).forEach(function (key) {
    var value = raw[key];
    if (SOURCE_KEYS.indexOf(key) < 0 || !value || typeof value !== 'object') return;
    var actions = Array.isArray(value.actions) ? value.actions.map(String) : ['musicUrl'];
    var qualitys = Array.isArray(value.qualitys) ? value.qualitys.map(String) : [];
    out[key] = {
      key: key,
      name: String(value.name == null ? key : value.name),
      type: String(value.type == null ? 'music' : value.type),
      actions: actions.length ? actions : ['musicUrl'],
      qualitys: qualitys
    };
  });
  return out;
}

/* ---------- Worker 消息循环 ---------- */

var requestHandler = null;
var httpSeq = 0;
var httpCallbacks = new Map();

self.onmessage = function (event) {
  var msg = event.data || {};
  try {
    if (msg.type === 'load') { handleLoad(msg.code || '', msg.scriptInfo || {}); return; }
    if (msg.type === 'invoke') { handleInvoke(msg.id || 0, msg.source || '', msg.action || '', msg.info || {}); return; }
    if (msg.type === 'httpResult' || msg.type === 'httpError') {
      var cb = httpCallbacks.get(msg.id);
      if (cb) {
        httpCallbacks.delete(msg.id);
        if (msg.type === 'httpError') cb(new Error(msg.message || '网络请求失败'));
        else cb(null, msg.resp, msg.body);
      }
      return;
    }
  } catch (err) {
    self.postMessage({ type: 'loadError', message: (err && err.message) || String(err) });
  }
};

function handleLoad(code, scriptInfo) {
  if (!String(code).trim()) {
    self.postMessage({ type: 'loadError', message: '音源脚本为空' });
    return;
  }

  var lx = {
    version: '2.0.0',
    env: 'mobile',
    currentScriptInfo: scriptInfo,
    EVENT_NAMES: { inited: 'inited', request: 'request', updateAlert: 'updateAlert' },
    on: function (eventName, handler) {
      if (eventName === 'request' && typeof handler === 'function') requestHandler = handler;
    },
    send: function (eventName, data) {
      if (eventName === 'inited') {
        self.postMessage({ type: 'loaded', sources: normalizeSources(data && data.sources) });
      } else if (eventName === 'updateAlert') {
        self.postMessage({
          type: 'updateAlert',
          log: String((data && data.log) || '').slice(0, 1024)
        });
      }
    },
    request: function (url, options, callback) {
      var id = ++httpSeq;
      httpCallbacks.set(id, callback);
      // Worker 里没有 CapacitorHttp，网络一律委托主线程代发
      self.postMessage({ type: 'httpRequest', id: id, url: url, options: options || {} });
      return function () { httpCallbacks.delete(id); };
    },
    utils: {
      buffer: {
        from: function (data, enc) { return toBytes(data, enc); },
        bufToString: bytesToStr,
        byteLength: function (str) { return strToBytes(str).length; },
        concat: concatBytes
      },
      crypto: {
        md5: function (d) { return md5Hex(d); },
        sha1: function (d) { return sha1Hex(d); },
        sha256: function (d) { return sha256Hex(d); },
        randomBytes: function (size) {
          var arr = new Uint8Array(Number(size) || 16);
          if (self.crypto && self.crypto.getRandomValues) self.crypto.getRandomValues(arr);
          else for (var i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
          var out = '';
          for (var j = 0; j < arr.length; j++) out += arr[j].toString(16).padStart(2, '0');
          return out;
        },
        aesEncrypt: function () { throw new Error('端侧环境暂不支持 AES 加密'); },
        aesDecrypt: function () { throw new Error('端侧环境暂不支持 AES 解密'); },
        rsaEncrypt: function () { throw new Error('端侧环境暂不支持 RSA 加密'); }
      },
      zlib: {
        inflate: function () { return Promise.reject(new Error('端侧环境暂不支持 zlib 解压')); },
        deflate: function () { return Promise.reject(new Error('端侧环境暂不支持 zlib 压缩')); }
      }
    }
  };

  try {
    var fn = new Function('lx', 'globalThis', 'window', 'Buffer', code);
    fn(lx, { lx: lx, console: console, setTimeout: setTimeout, clearTimeout: clearTimeout,
             setInterval: setInterval, clearInterval: clearInterval },
       { lx: lx }, makeBufferShim());
  } catch (err) {
    self.postMessage({
      type: 'loadError',
      message: '音源脚本执行错误：' + ((err && err.message) || String(err))
    });
  }
}

function handleInvoke(id, source, action, info) {
  if (!requestHandler) {
    self.postMessage({ type: 'invokeError', id: id, message: '音源脚本未注册 request 事件处理器' });
    return;
  }
  try {
    Promise.resolve(requestHandler({ source: source, action: action, info: info })).then(
      function (value) { self.postMessage({ type: 'invokeResult', id: id, value: value }); },
      function (err) {
        self.postMessage({
          type: 'invokeError', id: id, message: (err && err.message) || String(err)
        });
      }
    );
  } catch (err) {
    self.postMessage({
      type: 'invokeError', id: id, message: (err && err.message) || String(err)
    });
  }
}
`;

/**
 * 哈希算法源码（与 clientCrypto.ts 同一套算法，手写为 ES5 以便在 Worker 里直接求值）。
 *
 * 这里不能 import clientCrypto —— Blob Worker 没有模块解析上下文。
 * 两份实现的一致性由 clientLx.test.mjs 的「Worker 哈希与宿主哈希对拍」用例保证。
 */
const HASH_IMPL = String.raw`
function __utf8(input) {
  var out = [];
  for (var i = 0; i < input.length; i++) {
    var c = input.charCodeAt(i);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < input.length) {
      var next = input.charCodeAt(i + 1);
      c = 0x10000 + ((c - 0xd800) << 10) + (next - 0xdc00);
      i++;
      out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    } else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
  }
  return out;
}

function __toBytes(data) {
  if (typeof data === 'string') return __utf8(data);
  if (data instanceof Uint8Array) return Array.from(data);
  if (Array.isArray(data)) return data.map(function (n) { return Number(n) & 0xff; });
  return __utf8(String(data == null ? '' : data));
}

function __rotl(x, n) { return ((x << n) | (x >>> (32 - n))) >>> 0; }

function __pushU64LE(out, value) {
  var lo = value % 4294967296, hi = Math.floor(value / 4294967296);
  out.push(lo & 0xff, (lo >>> 8) & 0xff, (lo >>> 16) & 0xff, (lo >>> 24) & 0xff);
  out.push(hi & 0xff, (hi >>> 8) & 0xff, (hi >>> 16) & 0xff, (hi >>> 24) & 0xff);
}

function __pushU64BE(out, value) {
  var lo = value % 4294967296, hi = Math.floor(value / 4294967296);
  out.push((hi >>> 24) & 0xff, (hi >>> 16) & 0xff, (hi >>> 8) & 0xff, hi & 0xff);
  out.push((lo >>> 24) & 0xff, (lo >>> 16) & 0xff, (lo >>> 8) & 0xff, lo & 0xff);
}

function __hex(bytes) {
  var out = '';
  for (var i = 0; i < bytes.length; i++) out += (bytes[i] & 0xff).toString(16).padStart(2, '0');
  return out;
}

var __MD5_S = [7,12,17,22,7,12,17,22,7,12,17,22,7,12,17,22,
               5,9,14,20,5,9,14,20,5,9,14,20,5,9,14,20,
               4,11,16,23,4,11,16,23,4,11,16,23,4,11,16,23,
               6,10,15,21,6,10,15,21,6,10,15,21,6,10,15,21];
var __MD5_K = (function () {
  var k = [];
  for (var i = 0; i < 64; i++) k.push(Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296));
  return k;
})();

function md5Hex(data) {
  var input = __toBytes(data);
  var bitLen = input.length * 8;
  var p = input.slice();
  p.push(0x80);
  while (p.length % 64 !== 56) p.push(0);
  __pushU64LE(p, bitLen);
  var a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (var chunk = 0; chunk < p.length; chunk += 64) {
    var M = [];
    for (var j = 0; j < 16; j++) {
      var o = chunk + j * 4;
      M.push(p[o] | (p[o+1] << 8) | (p[o+2] << 16) | (p[o+3] << 24));
    }
    var A = a0, B = b0, C = c0, D = d0;
    for (var i = 0; i < 64; i++) {
      var F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      F = (F + A + __MD5_K[i] + M[g]) >>> 0;
      A = D; D = C; C = B;
      B = (B + __rotl(F, __MD5_S[i])) >>> 0;
    }
    a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
  }
  var out = [];
  [a0, b0, c0, d0].forEach(function (w) {
    out.push(w & 0xff, (w >>> 8) & 0xff, (w >>> 16) & 0xff, (w >>> 24) & 0xff);
  });
  return __hex(out);
}

function sha1Hex(data) {
  var input = __toBytes(data);
  var bitLen = input.length * 8;
  var p = input.slice();
  p.push(0x80);
  while (p.length % 64 !== 56) p.push(0);
  __pushU64BE(p, bitLen);
  var h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0;
  for (var chunk = 0; chunk < p.length; chunk += 64) {
    var w = [];
    for (var j = 0; j < 16; j++) {
      var o = chunk + j * 4;
      w.push((p[o] << 24) | (p[o+1] << 16) | (p[o+2] << 8) | p[o+3]);
    }
    for (var m = 16; m < 80; m++) w.push(__rotl(w[m-3] ^ w[m-8] ^ w[m-14] ^ w[m-16], 1));
    var A = h0, B = h1, C = h2, D = h3, E = h4;
    for (var i = 0; i < 80; i++) {
      var F, K;
      if (i < 20) { F = (B & C) | (~B & D); K = 0x5a827999; }
      else if (i < 40) { F = B ^ C ^ D; K = 0x6ed9eba1; }
      else if (i < 60) { F = (B & C) | (B & D) | (C & D); K = 0x8f1bbcdc; }
      else { F = B ^ C ^ D; K = 0xca62c1d6; }
      var temp = (__rotl(A, 5) + F + E + K + w[i]) >>> 0;
      E = D; D = C; C = __rotl(B, 30); B = A; A = temp;
    }
    h0 = (h0 + A) >>> 0; h1 = (h1 + B) >>> 0; h2 = (h2 + C) >>> 0;
    h3 = (h3 + D) >>> 0; h4 = (h4 + E) >>> 0;
  }
  var out = [];
  [h0, h1, h2, h3, h4].forEach(function (w) {
    out.push((w >>> 24) & 0xff, (w >>> 16) & 0xff, (w >>> 8) & 0xff, w & 0xff);
  });
  return __hex(out);
}

var __SHA256_K = [
  0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
  0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
  0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
  0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
  0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
];

function sha256Hex(data) {
  var input = __toBytes(data);
  var bitLen = input.length * 8;
  var p = input.slice();
  p.push(0x80);
  while (p.length % 64 !== 56) p.push(0);
  __pushU64BE(p, bitLen);
  var h = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  var rotr = function (x, n) { return ((x >>> n) | (x << (32 - n))) >>> 0; };
  for (var chunk = 0; chunk < p.length; chunk += 64) {
    var w = [];
    for (var j = 0; j < 16; j++) {
      var o = chunk + j * 4;
      w.push((p[o] << 24) | (p[o+1] << 16) | (p[o+2] << 8) | p[o+3]);
    }
    for (var m = 16; m < 64; m++) {
      var s0 = rotr(w[m-15], 7) ^ rotr(w[m-15], 18) ^ (w[m-15] >>> 3);
      var s1 = rotr(w[m-2], 17) ^ rotr(w[m-2], 19) ^ (w[m-2] >>> 10);
      w.push((w[m-16] + s0 + w[m-7] + s1) >>> 0);
    }
    var a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
    for (var i = 0; i < 64; i++) {
      var S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      var ch = (e & f) ^ (~e & g);
      var t1 = (hh + S1 + ch + __SHA256_K[i] + w[i]) >>> 0;
      var S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      var maj = (a & b) ^ (a & c) ^ (b & c);
      var t2 = (S0 + maj) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0]=(h[0]+a)>>>0; h[1]=(h[1]+b)>>>0; h[2]=(h[2]+c)>>>0; h[3]=(h[3]+d)>>>0;
    h[4]=(h[4]+e)>>>0; h[5]=(h[5]+f)>>>0; h[6]=(h[6]+g)>>>0; h[7]=(h[7]+hh)>>>0;
  }
  var out = [];
  h.forEach(function (w) {
    out.push((w >>> 24) & 0xff, (w >>> 16) & 0xff, (w >>> 8) & 0xff, w & 0xff);
  });
  return __hex(out);
}
`;

/** 完整的 Worker 源码（哈希实现 + 主体） */
export const CLIENT_LX_WORKER_SOURCE = `${HASH_IMPL}\n${WORKER_BODY}`;

/** 单独导出哈希片段，供单测与宿主实现对拍 */
export const CLIENT_LX_HASH_SOURCE = HASH_IMPL;
