/**
 * 图片上传处理（P0 第 4 步）
 * ------------------------------------------------------------------
 * 口径：
 * - 15MB 硬上限：超过直接拒绝，不尝试压缩（压缩无法可靠把超限原图压到限内的场景太多）；
 * - HEIC/HEIF：浏览器普遍无法解码，给出转换提示（转 JPG/PNG 后再上传）；
 * - EXIF 方向：统一走 createImageBitmap({ imageOrientation: "from-image" }) 归一化，
 *   避免手机拍摄的旋转照片在舞台背景里横躺；
 * - 压缩：长边限 1920、目标体积限 2.8MB（localStorage 口径），质量阶梯回退；
 * - 错误反馈：所有失败抛 ImageProcessError，携带中文 message 供 UI 直接展示。
 *
 * 纯函数（classifyImageFile / computeScaledSize / formatBytes）不依赖浏览器，可单测。
 */

/** 上传硬上限：15MB */
export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
/** 背景图压缩后长边上限（1080p 舞台足够，控制体积） */
export const BG_IMAGE_MAX_EDGE = 1920;
/** 压缩后 dataURL 体积上限（与 settings.normalize 的 2.8MB 口径一致） */
export const BG_IMAGE_MAX_BYTES = 2_800_000;
/** JPEG 质量阶梯：从高到低回退，直到满足体积上限 */
const QUALITY_LADDER = [0.86, 0.75, 0.62, 0.5];

export type ImageProcessErrorCode =
  | "TOO_LARGE"
  | "UNSUPPORTED"
  | "HEIC_NEEDS_CONVERSION"
  | "COMPRESS_FAILED";

export class ImageProcessError extends Error {
  readonly code: ImageProcessErrorCode;
  constructor(code: ImageProcessErrorCode, message: string) {
    super(message);
    this.name = "ImageProcessError";
    this.code = code;
  }
}

/** 纯输入描述（不依赖 File，便于单测） */
export interface ImageFileLike {
  name: string;
  type: string;
  size: number;
}

export interface ImageFileReport {
  ok: boolean;
  /** 不通过时的分类码（ok 时为 undefined） */
  code?: ImageProcessErrorCode;
  /** 面向用户的中文提示 */
  message?: string;
}

const HEIC_MIME = new Set(["image/heic", "image/heif"]);
const HEIC_EXT = /\.(heic|heif)$/i;

/**
 * 上传前校验（纯函数）：尺寸上限 → HEIC → 类型。
 * 校验通过不代表能解码，解码失败由压缩流程抛 COMPRESS_FAILED。
 */
export function classifyImageFile(file: ImageFileLike): ImageFileReport {
  if (file.size > MAX_UPLOAD_BYTES) {
    return {
      ok: false,
      code: "TOO_LARGE",
      message: `图片超过 15MB 上传上限（当前 ${formatBytes(file.size)}），请压缩或更换图片`,
    };
  }
  const mime = (file.type || "").toLowerCase();
  if (HEIC_MIME.has(mime) || HEIC_EXT.test(file.name)) {
    return {
      ok: false,
      code: "HEIC_NEEDS_CONVERSION",
      message: "HEIC/HEIF 格式需先转换为 JPG 或 PNG 后再上传（浏览器无法直接解码）",
    };
  }
  const isImage = mime.startsWith("image/") || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(file.name);
  if (!isImage) {
    return {
      ok: false,
      code: "UNSUPPORTED",
      message: "仅支持图片文件（JPG / PNG / WebP 等）",
    };
  }
  return { ok: true };
}

/** 等比缩放后的尺寸（纯函数）：长边不超 maxEdge，短边不小于 1 */
export function computeScaledSize(
  width: number,
  height: number,
  maxEdge: number
): { width: number; height: number } {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const scale = Math.min(1, maxEdge / Math.max(w, h));
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

/** 体积格式化（纯函数）：错误反馈与提示用 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "未知";
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
}

export interface CompressOptions {
  maxEdge?: number;
  maxBytes?: number;
}

export interface CompressResult {
  dataUrl: string;
  originalSize: number;
  compressedSize: number;
}

/**
 * 浏览器端压缩流水线：EXIF 归一 → 等比缩放 → 质量阶梯回退。
 * 仅在浏览器环境可用（依赖 createImageBitmap / canvas）。
 */
export async function compressImageToDataUrl(
  file: File,
  options: CompressOptions = {}
): Promise<CompressResult> {
  const maxEdge = options.maxEdge ?? BG_IMAGE_MAX_EDGE;
  const maxBytes = options.maxBytes ?? BG_IMAGE_MAX_BYTES;

  // EXIF 方向归一：from-image = 按 EXIF 自动纠正旋转
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new ImageProcessError(
      "COMPRESS_FAILED",
      "图片解码失败，可能已损坏或为浏览器不支持的格式，请更换图片"
    );
  }

  try {
    const { width, height } = computeScaledSize(bitmap.width, bitmap.height, maxEdge);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new ImageProcessError("COMPRESS_FAILED", "当前环境不支持图片处理，请更换图片");
    }
    ctx.drawImage(bitmap, 0, 0, width, height);

    // 质量阶梯回退：优先保质量，超体积上限再逐级降质
    let lastError: Error | null = null;
    for (const quality of QUALITY_LADDER) {
      try {
        const dataUrl = canvas.toDataURL("image/jpeg", quality);
        if (dataUrl.length <= maxBytes) {
          return { dataUrl, originalSize: file.size, compressedSize: Math.round(dataUrl.length * 0.75) };
        }
        lastError = new ImageProcessError(
          "COMPRESS_FAILED",
          `压缩后仍超过体积上限（${formatBytes(Math.round(dataUrl.length * 0.75))}），请更换图片`
        );
      } catch (e) {
        lastError = e as Error;
      }
    }
    throw lastError ?? new ImageProcessError("COMPRESS_FAILED", "图片压缩失败，请更换图片");
  } finally {
    bitmap.close?.();
  }
}
