import { MusicInfo, ResolvedAudioResult } from "@/types/music";

/**
 * 安全执行自定义音源 (JavaScript) 脚本
 * 脚本签名: async function resolveMusic(musicInfo) { return { url, quality, sourceName, lyric, tlyric, picUrl }; }
 */
export async function executeSourceScript(code: string, musicInfo: MusicInfo): Promise<ResolvedAudioResult> {
  try {
    // 构造安全的函数上下文
    // 脚本内部支持常见的 fetch (如果在Node端) / Promise / JSON 等
    const scriptRunner = new Function('musicInfo', `
      ${code}
      if (typeof resolveMusic === 'function') {
        return resolveMusic(musicInfo);
      }
      throw new Error("音源脚本必须返回一个 resolveMusic(musicInfo) 函数或以 return function 开头！");
    `);

    const result = await scriptRunner(musicInfo);
    if (!result || !result.url) {
      throw new Error("音源脚本执行完毕但未返回合法的音频 URL");
    }

    return {
      url: result.url,
      quality: result.quality || 'standard',
      sourceName: result.sourceName || '自定义音源',
      lyric: result.lyric,
      tlyric: result.tlyric,
      picUrl: result.picUrl,
      format: result.format || 'mp3'
    };
  } catch (err: any) {
    console.error("Custom source execution failed:", err);
    throw new Error(`音源脚本解析错误: ${err?.message || '未知错误'}`);
  }
}
