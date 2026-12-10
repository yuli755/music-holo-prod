"use client";

/**
 * 本地音乐页（独立路由 /local-music）
 *
 * 为什么不放在 page.tsx 里作为普通视图：
 *   本地音乐只需要「设备文件 + 一个 <audio>」，不依赖在线目录、队列与解析链路。
 *   把它做成独立路由有三个好处：
 *     1. App 首次安装 / 断网时可以直接进这一页，不必先加载整个在线首页；
 *     2. 失败（未安装 App / 未授权 / 扫不到文件）时页面本身就是唯一的反馈面，
 *        不会被在线首页的错误条盖住；
 *     3. 不会被在线播放器的状态更新牵连，扫描大列表时不会整棵主页面重渲染。
 *
 * 权限与扫描口径见 design-reference/design/prototype/10-finals-all.html 的运行态表。
 */

import LocalPlayerApp from "@/components/LocalPlayerApp";

export default function LocalMusicPage() {
  return <LocalPlayerApp />;
}
