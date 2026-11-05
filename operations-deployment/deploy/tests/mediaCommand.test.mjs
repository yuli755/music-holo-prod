/**
 * 系统媒体命令的网页侧处置 —— 回归测试
 * ------------------------------------------------------------------
 * 真机事故（2026-11-05）：App 在后台时通知栏暂停键无效。
 *
 * 两阶段踩坑：
 *   1. 旧实现只把指令转发给网页 → 后台 WebView 的 JS 被冻结，
 *      指令无人执行 → 暂停无效。修法：原生直控 ExoPlayer。
 *   2. 原生直控后网页侧仍对同一条指令 toggle 一次 → 两边对着干，
 *      状态错乱。修法：网页只同步界面状态，不再操作音频。
 *
 * 这里钉死第 2 条：play/pause 在网页侧只做状态同步。
 */
import { resolveMediaCommandAction, shouldSyncPlayingState } from "../../../src/lib/mediaCommand.ts";
import { check, finish } from "./harness.mjs";

console.log("resolveMediaCommandAction —— 媒体命令的网页侧处置\n");

check("play → 只同步播放状态", resolveMediaCommandAction("play"), "sync-playing");
check("pause → 只同步暂停状态", resolveMediaCommandAction("pause"), "sync-paused");
check("next → 网页推进队列", resolveMediaCommandAction("next"), "next");
check("previous → 网页回退队列", resolveMediaCommandAction("previous"), "previous");
check("seek:1234 → 网页按时间戳跳转", resolveMediaCommandAction("seek:1234"), "seek");
check("like → 原样透传", resolveMediaCommandAction("like"), "passthrough");
check("lyric → 原样透传", resolveMediaCommandAction("lyric"), "passthrough");

console.log("\nshouldSyncPlayingState —— 只有播放/暂停需要同步界面状态\n");

check("play 需要同步", shouldSyncPlayingState("sync-playing"), true);
check("pause 需要同步", shouldSyncPlayingState("sync-paused"), true);
check("next 不需要同步播放状态", shouldSyncPlayingState("next"), false);
check("seek 不需要同步播放状态", shouldSyncPlayingState("seek"), false);
check("透传动作不碰播放状态", shouldSyncPlayingState("passthrough"), false);

console.log("");
finish();
