/**
 * 运行态失败分支 —— 回归测试
 *
 * 钉死「失败必须可见、可恢复」这条产品底线：
 *   1. 评论面板：加载用骨架屏；失败给原因 + 「重新加载」按钮（不重载页面）。
 *   2. 专辑曲目：失败不能只弹 toast（toast 一闪即逝），页面上要有内联错误 + 重试。
 *   3. 公共歌单详情：失败给「重试」按钮。
 *
 * 这些分支曾经存在「有错误文案但没有恢复动作」或「只有 toast、页面看不出原因」的问题。
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");
const read = (rel) => readFileSync(resolve(repo, rel), "utf8");

const comments = read("src/components/netease/CommentsPanel.tsx");
const catalog = read("src/hooks/useCatalog.ts");
const page = read("src/app/page.tsx");
const playlistSquare = read("src/components/netease/PlaylistSquare.tsx");

let pass = 0;
let fail = 0;

function check(name, actual, expected) {
  const ok = Object.is(actual, expected);
  if (ok) {
    pass += 1;
    console.log(`  PASS  ${name}`);
  } else {
    fail += 1;
    console.log(`  FAIL  ${name}`);
    console.log(`        期望 ${JSON.stringify(expected)}`);
    console.log(`        实际 ${JSON.stringify(actual)}`);
  }
}

console.log("① 评论面板：骨架加载 + 失败可重试");

check(
  "加载态使用骨架屏（不再只是转圈）",
  /animate-pulse/.test(comments),
  true
);
check(
  "加载态不再是居中转圈",
  /正在加载评论…/.test(comments),
  false
);
check(
  "失败态有 role=alert",
  /role="alert"/.test(comments),
  true
);
check(
  "失败态标题为「评论加载失败」",
  /评论加载失败/.test(comments),
  true
);
check(
  "失败态说明不影响播放",
  /不影响歌曲继续播放/.test(comments),
  true
);
check(
  "失败态提供「重新加载」按钮",
  /重新加载/.test(comments),
  true
);
check(
  "重试按钮绑定 retry 回调",
  /onClick=\{retry\}/.test(comments),
  true
);
check(
  "重试通过自增 nonce 重新取数（不重载页面）",
  /setRetryNonce\(\(n\) => n \+ 1\)/.test(comments) && /\[trackKey, retryNonce\]/.test(comments),
  true
);
check(
  "重试时先清空旧错误（事件处理器内，不在 effect 里同步 setState）",
  /const retry = useCallback\(\(\) => \{\s*\n\s*setError\(null\);/.test(comments),
  true
);
check(
  "effect 内没有同步 setState（避免级联渲染）",
  !/useEffect\([\s\S]{0,900}?\n\s{4}setError\(null\);/.test(comments),
  true
);
check(
  "错误归属请求 key，换歌/重试后旧错误不显示",
  /const visibleError = errorKey === requestKey \? error : null;/.test(comments),
  true
);
check(
  "并发响应有请求序号保护",
  /requestId !== requestIdRef\.current/.test(comments),
  true
);

console.log("② 专辑曲目：内联错误 + 就地重试");

check(
  "useCatalog 暴露 albumError",
  /albumError,/.test(catalog),
  true
);
check(
  "useCatalog 暴露 retryAlbum",
  /retryAlbum,/.test(catalog),
  true
);
check(
  "失败时写入内联错误原因",
  /setAlbumError\(reason\)/.test(catalog),
  true
);
check(
  "失败原因取服务端详情而非硬编码",
  /res\.error\?\.detail \|\| res\.error\?\.title/.test(catalog),
  true
);
check(
  "页面渲染专辑错误区块",
  /catalog\.albumError/.test(page),
  true
);
check(
  "页面错误区块带 role=alert",
  /role="alert"/.test(page) && /专辑曲目加载失败/.test(page),
  true
);
check(
  "页面提供重试按钮并调用 retryAlbum",
  /catalog\.retryAlbum\(\)/.test(page),
  true
);
check(
  "专辑错误时空列表不再显示误导性的空态",
  /displayTracks\.length === 0 && !catalog\.albumError/.test(page),
  true
);
check(
  "切回热门歌曲时清掉专辑错误",
  /backFromAlbum[\s\S]{0,200}setAlbumError\(null\)/.test(catalog),
  true
);

console.log("③ 公共歌单详情：失败可重试");

check(
  "详情页有重试 nonce",
  /retryNonce/.test(playlistSquare),
  true
);
check(
  "详情失败态带 role=alert",
  /role="alert"/.test(playlistSquare),
  true
);
check(
  "详情失败态提供重试按钮",
  /setRetryNonce\(\(n\) => n \+ 1\)/.test(playlistSquare) && /重试/.test(playlistSquare),
  true
);
check(
  "详情失败态按钮文案为「重试」",
  />\s*重试\s*</.test(playlistSquare),
  true
);

console.log(`\n运行态失败分支：${pass} 通过, ${fail} 失败`);
if (fail > 0) process.exitCode = 1;
