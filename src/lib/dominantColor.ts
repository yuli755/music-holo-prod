/**
 * 从图片中提取主色调（无第三方依赖）。
 *
 * 思路：把图片缩到 24×24 采样，跳过近黑/近白/低饱和像素，
 * 用「色相分桶 + 饱和度×亮度加权」找出最具代表性的颜色。
 * 结果用于播放页氛围光与歌词页背景染色（对标 QQ 音乐 / 网易云的封面取色）。
 */

export interface DominantColor {
  /** 主色，形如 "r, g, b"（直接拼进 rgb()/rgba() 用，避免再转 hex） */
  rgb: string;
  /** 主色的 HSL 三值，便于派生深/浅变体 */
  h: number;
  s: number;
  l: number;
}

const CACHE = new Map<string, DominantColor>();
const MAX_CACHE = 120;

/** 默认色（未取到或图片跨域失败时使用）：品牌冷紫 */
export const FALLBACK_COLOR: DominantColor = { rgb: "94, 84, 158", h: 250, s: 30, l: 47 };

function rgbToHsl(r: number, g: number, b: number) {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l: Math.round(l * 100) };
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
  else if (max === gn) h = ((bn - rn) / d + 2) / 6;
  else h = ((rn - gn) / d + 4) / 6;
  return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
}

function remember(key: string, c: DominantColor) {
  if (CACHE.size >= MAX_CACHE) {
    const first = CACHE.keys().next().value;
    if (first !== undefined) CACHE.delete(first);
  }
  CACHE.set(key, c);
}

/**
 * 读取图片主色。同一 URL 结果缓存，重复调用不重复解码。
 * 失败（跨域污染 / 加载失败）时返回 null，由调用方回退。
 */
export function extractDominantColor(url: string): Promise<DominantColor | null> {
  const hit = CACHE.get(url);
  if (hit) return Promise.resolve(hit);
  if (typeof document === "undefined") return Promise.resolve(null);

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => {
      try {
        const size = 24;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return resolve(null);
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        // 色相分桶（12 桶 / 30°），按「饱和度 × 亮度权重」累加
        const buckets = new Map<number, { w: number; r: number; g: number; b: number }>();
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
          if (a < 128) continue;
          const { h, s, l } = rgbToHsl(r, g, b);
          if (l < 12 || l > 92) continue; // 跳过近黑近白
          if (s < 12) continue;           // 跳过灰调噪点
          const bin = Math.floor(h / 30) % 12;
          // 中亮、较饱和的颜色更有氛围感
          const weight = (s / 100) * (1 - Math.abs(l - 55) / 100);
          const cur = buckets.get(bin) ?? { w: 0, r: 0, g: 0, b: 0 };
          cur.w += weight;
          cur.r += r * weight;
          cur.g += g * weight;
          cur.b += b * weight;
          buckets.set(bin, cur);
        }

        let best: { w: number; r: number; g: number; b: number } | null = null;
        for (const v of buckets.values()) if (!best || v.w > best.w) best = v;
        if (!best || best.w <= 0) return resolve(null);

        const r = Math.round(best.r / best.w);
        const g = Math.round(best.g / best.w);
        const b = Math.round(best.b / best.w);
        const hsl = rgbToHsl(r, g, b);
        const color: DominantColor = { rgb: `${r}, ${g}, ${b}`, ...hsl };
        remember(url, color);
        resolve(color);
      } catch {
        // canvas 被跨域图片污染时 getImageData 会抛 SecurityError
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}
