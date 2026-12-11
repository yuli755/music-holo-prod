/**
 * 图片上传处理（P0 第 4 步）· 单测
 * ------------------------------------------------------------------
 * 覆盖纯函数：15MB 硬上限、HEIC/HEIF 转换提示、类型校验、
 * 等比缩放尺寸计算、体积格式化。
 *
 * 运行：node --experimental-strip-types --no-warnings operations-deployment/deploy/tests/imageProcess.test.mjs
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BG_IMAGE_MAX_EDGE,
  MAX_UPLOAD_BYTES,
  classifyImageFile,
  computeScaledSize,
  formatBytes,
} from "../../../src/lib/imageProcess.ts";

test("15MB 硬上限：超过即拒绝，不尝试压缩", () => {
  assert.equal(MAX_UPLOAD_BYTES, 15 * 1024 * 1024);
  const report = classifyImageFile({ name: "a.jpg", type: "image/jpeg", size: MAX_UPLOAD_BYTES + 1 });
  assert.equal(report.ok, false);
  assert.equal(report.code, "TOO_LARGE");
  assert.match(report.message, /15MB/);
  assert.match(report.message, /15\.0MB/);
});

test("15MB 边界内（含等于上限）通过", () => {
  const report = classifyImageFile({ name: "a.jpg", type: "image/jpeg", size: MAX_UPLOAD_BYTES });
  assert.equal(report.ok, true);
});

test("HEIC：mime 与扩展名两种识别都给出转换提示", () => {
  const byMime = classifyImageFile({ name: "a", type: "image/heic", size: 1024 });
  assert.equal(byMime.ok, false);
  assert.equal(byMime.code, "HEIC_NEEDS_CONVERSION");
  assert.match(byMime.message, /HEIC/);
  assert.match(byMime.message, /JPG|PNG/);

  const byExt = classifyImageFile({ name: "photo.HEIF", type: "", size: 1024 });
  assert.equal(byExt.ok, false);
  assert.equal(byExt.code, "HEIC_NEEDS_CONVERSION");
});

test("非图片类型拒绝", () => {
  const report = classifyImageFile({ name: "notes.txt", type: "text/plain", size: 1024 });
  assert.equal(report.ok, false);
  assert.equal(report.code, "UNSUPPORTED");
});

test("常见图片类型放行（jpg/png/webp/gif/无 mime 仅扩展名）", () => {
  for (const f of [
    { name: "a.jpg", type: "image/jpeg", size: 1024 },
    { name: "a.png", type: "image/png", size: 1024 },
    { name: "a.webp", type: "image/webp", size: 1024 },
    { name: "a.gif", type: "image/gif", size: 1024 },
    { name: "a.jpeg", type: "", size: 1024 },
  ]) {
    const report = classifyImageFile(f);
    assert.equal(report.ok, true, `应放行 ${f.name}`);
  }
});

test("等比缩放：长边不超上限，短边不小于 1，小图不放大", () => {
  assert.deepEqual(computeScaledSize(3840, 2160, BG_IMAGE_MAX_EDGE), { width: 1920, height: 1080 });
  assert.deepEqual(computeScaledSize(2160, 3840, BG_IMAGE_MAX_EDGE), { width: 1080, height: 1920 });
  assert.deepEqual(computeScaledSize(800, 600, BG_IMAGE_MAX_EDGE), { width: 800, height: 600 });
  assert.deepEqual(computeScaledSize(1, 1, BG_IMAGE_MAX_EDGE), { width: 1, height: 1 });
  // 极端长宽比不产生 0 尺寸
  assert.deepEqual(computeScaledSize(10000, 1, 1920), { width: 1920, height: 1 });
});

test("体积格式化：B / KB / MB", () => {
  assert.equal(formatBytes(512), "512B");
  assert.equal(formatBytes(2048), "2.0KB");
  assert.equal(formatBytes(15 * 1024 * 1024), "15.0MB");
  assert.equal(formatBytes(-1), "未知");
});
