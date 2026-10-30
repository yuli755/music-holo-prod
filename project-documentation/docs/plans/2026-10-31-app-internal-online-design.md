# Music Holo App 内部化设计

## 目标

保留原有 Music Holo Android 页面与交互，将原 Next.js/容器提供的业务能力迁移到单个 APK 内部；App 联网时继续使用在线音乐能力，无网络时使用本地音乐与本地数据，不依赖云端服务或单独启动的服务进程。

## 约束

- 不替换原有主界面为简化页面。
- 不把 Node/Next/PostgreSQL/Docker 容器原样打包进 APK。
- 所有本地持久化改为 Android SQLite/Preferences。
- 所有在线请求由 App 内部网络层发起，并提供失败后的本地兜底。
- 原有 Web 版服务端代码暂时保留作为协议与行为参考，Android 构建不得依赖它。

## 方案

1. 恢复原 `src/app/page.tsx` 作为正式 UI。
2. 将 `src/lib/services` 抽象为 `MusicGateway`，根据运行平台选择 App 内部实现或 Web API 实现。
3. 新增 Android `LocalMusic` 与 `AppGateway` Capacitor 插件，负责本地媒体库、网络请求、图片/音频响应和本地数据存储。
4. 将用户数据模型转换为 SQLite 表：users/device_identity、favorites、playlists、playlist_tracks、play_history、custom_sources、settings。
5. 让原 Hook 和组件只依赖统一服务契约，保持页面交互不变。
6. 保留在线源适配器；请求失败时自动切换本地库，不影响本地播放。
7. Android 端通过 `assets/public` 打包完整前端构建产物，`capacitor.config.json` 不设置远程 URL。

## 阶段

- 阶段 1：服务契约与 App 运行模式检测，恢复原 UI。
- 阶段 2：SQLite 本地数据仓库，替换账号/收藏/歌单/历史接口。
- 阶段 3：在线音乐 Gateway，迁移搜索、榜单、歌词、评论和解析请求。
- 阶段 4：本地音乐库与在线/本地统一播放器。
- 阶段 5：原生后台播放、MediaSession、锁屏和通知同步。
- 阶段 6：无服务器联网/断网实机验收。

## 验收

- APK 首次安装不配置服务器即可启动原页面。
- 联网时原页面的搜索、榜单、歌词、评论和播放入口可用。
- 断网时原页面仍可打开本地音乐、收藏、历史、队列和播放。
- App 重启后本地数据保留。
- 不启动 Docker/Node/PostgreSQL，不访问 cpolar 作为页面入口。
- Android Debug APK 可构建、安装并在无线调试真机运行。
