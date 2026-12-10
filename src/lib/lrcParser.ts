import type { LyricChar, LyricLine } from "@/types/music";

/**
 * 制作信息行识别。
 *
 * 真机发现（网易云 ID 2668397359《晴天 (原唱 周杰伦)》）：LRC 开头有长达
 * 约 30 秒的「制作信息块」——作词 / 作曲 / 曲 / 编曲 / 制作人 / 吉他 /
 * 录音 / 混曲 … 旧实现把它们当歌词逐行显示，结果播放刚开始时：
 *   · 全屏歌词页显示「曲：周杰伦」
 *   · 锁屏 / 通知栏副标题也显示「曲：周杰伦」
 * 用户第一眼看到的不是歌词而是制作名单。
 *
 * 判定口径刻意保守：必须命中「角色词 + 冒号」的结构，
 * 且只过滤**开头连续**的那一段，避免误伤正文里偶然出现的同类文本。
 */
const CREDIT_LINE_RE =
  /^(作词|作曲|编曲|编曲人|制作人|制作|出品人|出品|发行人|发行|统筹|策划|监制|录音|录音师|录音助理|录音工程|混音|混音师|母带|母带后期|吉他|贝斯|鼓|和声|和音|和声编导|演唱|歌手|词|曲|歌词|配唱|合声|音乐制作|音乐制作人|键盘|弦乐|打击乐|OP|SP|Lyricist|Lyrics|Writer|Composer|Composed|Arranger|Arrangement|Producer|Production|Mixer|Mixing|Mastering|Master|Recording|Recorded|Recording\s+Studio|Recording\s+Engineer|Mixing\s+Engineer|Mastering\s+Engineer|Guitar|Bass|Drums|Vocals|Vocal|Session|Sessions|Studio)\s*[:：]/i;

/** 去掉时间戳后的正文是否属于制作信息行 */
function isCreditLine(text: string): boolean {
  const body = text.replace(/\[[^\]]*\]/g, "").trim();
  if (!body) return false;
  // 「晴天 - 周杰伦 (Jay Chou)」这类标题行同样不是歌词，但它没有冒号，
  // 交给下面的「制作块」整体判定处理。
  return CREDIT_LINE_RE.test(body);
}

/** 标题行：不含冒号，但形如「歌名 - 歌手」或纯「歌名 - 歌手 (English)」 */
const TITLE_LINE_RE = /^[^:：]{1,40}\s+[-–—]\s+[^:：]{1,40}(?:\s*\([^)]{1,40}\))?$/;

export function parseLrc(lrcText: string): LyricLine[] {
  if (!lrcText) return [];
  const lines = lrcText.split(/\r?\n/);
  const result: LyricLine[] = [];
  const timeRegex = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

  for (const line of lines) {
    timeRegex.lastIndex = 0;
    const matches = [...line.matchAll(timeRegex)];
    if (matches.length === 0) continue;
    const text = line.replace(timeRegex, "").trim();
    if (!text) continue;
    for (const match of matches) {
      const min = parseInt(match[1], 10);
      const sec = parseInt(match[2], 10);
      const ms = match[3] ? parseInt(match[3].padEnd(3, "0").slice(0, 3), 10) : 0;
      result.push({ time: min * 60 + sec + ms / 1000, text });
    }
  }
  result.sort((a, b) => a.time - b.time);

  /**
   * 过滤开头的「制作信息块」。
   *
   * 规则：从第一行开始，连续命中「制作信息行」或「标题行」的行一律丢掉；
   * 一旦遇到第一行既不是制作信息、也不是标题的文本，就认为制作块结束，
   * 后面的内容全部原样保留。
   *
   * 为什么只处理开头：制作名单几乎总在歌头，而正文中间出现「曲：…」
   * 这种文本时，更可能是歌词本身（例如对白歌词），不该被误杀。
   */
  const out: LyricLine[] = [];
  let inCreditBlock = true;
  for (const line of result) {
    if (inCreditBlock) {
      const body = line.text.replace(/\[[^\]]*\]/g, "").trim();
      const credit = isCreditLine(body);
      const title = TITLE_LINE_RE.test(body) && body.includes(" - ");
      if (credit || title) continue; // 丢弃制作信息 / 标题行
      inCreditBlock = false; // 第一行真实歌词 → 制作块结束
    }
    out.push(line);
  }
  return out;
}

/** 合并原文与翻译歌词（按时间戳对齐，容差 0.3s） */
export function mergeLyrics(lyric: string, tlyric = ""): LyricLine[] {
  const main = parseLrc(lyric);
  if (!tlyric || main.length === 0) return main;
  const translated = parseLrc(tlyric);
  if (translated.length === 0) return main;
  let j = 0;
  return main.map((line) => {
    while (j < translated.length - 1 && translated[j].time < line.time - 0.3) j++;
    const candidate = translated[j];
    if (candidate && Math.abs(candidate.time - line.time) < 0.3) {
      return { ...line, translation: candidate.text };
    }
    return line;
  });
}

/* ======================================================================
 * 逐字时间轴（卡拉OK 式逐字染色）
 * ==================================================================== */

/** 归一化文本：去掉空白，便于 yrc 行与 lrc 行做宽松比对 */
const normalizeText = (s: string) => s.replace(/\s+/g, "");

/** 把一行文本按 [start, end] 均分成逐字时间片（无逐字歌词时的兜底估算） */
function spreadChars(text: string, start: number, end: number): LyricChar[] {
  const chars = [...text];
  if (!chars.length) return [];
  const span = Math.max(0.05, end - start);
  return chars.map((ch, i) => ({
    ch,
    start: start + (span * i) / chars.length,
    end: start + (span * (i + 1)) / chars.length,
  }));
}

/**
 * 解析网易云 yrc 逐字歌词。
 * 格式：`[行起始ms,行长ms](字起始ms,字时长ms,0)字(字起始ms,...)字…`
 * 兼容两种时间基准：字时间是绝对毫秒（常见）或相对行起始的毫秒（少数实现）。
 */
export function parseYrc(yrcText: string): LyricLine[] {
  if (!yrcText) return [];
  const out: LyricLine[] = [];
  const wordRe = /\((\d+),(\d+)(?:,\d+)?\)([^(]*)/g;

  for (const raw of yrcText.split(/\r?\n/)) {
    const lineTag = raw.match(/^\s*\[(\d+),(\d+)\]/);
    if (!lineTag) continue;
    const lineStartMs = Number(lineTag[1]);
    const body = raw.slice(lineTag[0].length);
    wordRe.lastIndex = 0;
    const words: Array<{ start: number; dur: number; text: string }> = [];
    let m: RegExpExecArray | null;
    while ((m = wordRe.exec(body))) {
      const text = m[3] ?? "";
      if (!text) continue;
      words.push({ start: Number(m[1]), dur: Number(m[2]), text });
    }
    if (!words.length) continue;

    // 基准判定：首字时间明显早于行起始 → 相对毫秒；否则绝对毫秒
    const base = words[0].start < lineStartMs - 50 ? lineStartMs : 0;
    const chars: LyricChar[] = [];
    for (const w of words) {
      const wStart = (w.start - base) / 1000;
      const wEnd = (w.start + w.dur - base) / 1000;
      const pieces = [...w.text];
      const span = Math.max(0.01, wEnd - wStart);
      pieces.forEach((ch, i) => {
        chars.push({
          ch,
          start: wStart + (span * i) / pieces.length,
          end: wStart + (span * (i + 1)) / pieces.length,
        });
      });
    }
    out.push({ time: lineStartMs / 1000, text: chars.map((c) => c.ch).join(""), chars });
  }
  return out.sort((a, b) => a.time - b.time);
}

/**
 * 为每行歌词补齐逐字时间轴：
 *   1) 有 yrc → 按时间戳对齐取精确的逐字切片；
 *   2) 无 yrc（多数歌曲）→ 按「本行起始 → 下一行起始」的行时长线性估算，
 *      保证「随播放逐字颜色流转」对所有歌曲都成立，而不是只有卡拉OK 歌曲才有。
 */
export function attachCharTimings(lines: LyricLine[], yrc = ""): LyricLine[] {
  if (!lines.length) return lines;

  let yrcLines: LyricLine[] = [];
  if (yrc) {
    try {
      yrcLines = parseYrc(yrc);
    } catch {
      yrcLines = [];
    }
  }

  return lines.map((line, i) => {
    if (yrcLines.length) {
      let best: LyricLine | null = null;
      let bestDelta = Number.POSITIVE_INFINITY;
      for (const y of yrcLines) {
        const delta = Math.abs(y.time - line.time);
        if (delta < bestDelta) {
          bestDelta = delta;
          best = y;
        }
      }
      // 同一首歌 lrc 与 yrc 共用时间栅格：0.05s 内视为精确命中；
      // 放宽到 0.35s 时额外要求文本一致，避免错位染色。
      const usable =
        best?.chars?.length &&
        (bestDelta < 0.05 ||
          (bestDelta < 0.35 &&
            (normalizeText(best.text) === normalizeText(line.text) ||
              normalizeText(best.text).includes(normalizeText(line.text).slice(0, 6)))));
      if (usable && best) return { ...line, chars: best.chars };
    }

    const next = lines[i + 1];
    const start = line.time;
    const rawEnd = next ? next.time : start + 4;
    // 行时长夹在 0.8s ~ 12s：过短会闪、过长会拖
    const end = Math.min(Math.max(rawEnd, start + 0.8), start + 12);
    return { ...line, chars: spreadChars(line.text, start, end) };
  });
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
}
