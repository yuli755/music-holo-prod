# Web / Android 全功能核验与修复

> 状态：第一轮修复已完成并回归。真机（Android）仍未接入设备，相关能力维持「未验证」。
> 结论：**不能宣称两端已完整满足普通用户基本业务需求。** Web 已覆盖日常听歌主链路且可正常使用；Android 侧尚有原生能力缺口与全部真机验收项。

## 一、核验范围

- 当前工作区源码（保留用户既有未提交改动，未提交、未重置、未改动既有用户数据）
- 生产容器 `http://localhost:3001`（已按当前源码 `docker compose up -d --build` 重建，覆盖真实运行代码）
- 浏览器探针（Playwright + Chrome，430/1280 视口）
- Android 源码 + Gradle 编译/单测（`adb devices` 无设备，真机项未验证）

## 二、基线（修复前）实测结果

| 检查 | 结果 | 说明 |
|---|---|---|
| 既有逻辑测试（38 个文件） | 通过 | 未覆盖下述业务缺陷 |
| `tsc --noEmit` / `eslint .` | 通过 | — |
| API 冒烟 | 26/26 | — |
| Web E2E | 9/10 | 唯一失败：资源 500 导致「零 JS 异常」不通过 |
| UI 功能矩阵 | 7/11 | 失败集中在 `page.reload` 60s 超时 + 同类资源 500 |
| 音源管理（拦截写接口） | 9/9 | 不等于生产管理员写入实测 |
| Android 真机 | 未验证 | 无设备 |

## 三、已定位缺陷与修复状态

| 编号 | 问题（根因） | 修复 | 状态 |
|---|---|---|---|
| F01 | 歌单导入：Web 直连上游必被 CORS 拦；App 取到曲目后不入库 | Web 改走同源 `/api/music/playlist-import`；App 一次保存完整曲目快照 | ✅ 已修 + 已验（Web 按钮 8/8；API 导 226 首落库） |
| F12 | 鉴权顺序：未登录先花数秒抓完整歌单才被告知要登录 | 把 `hasAnyUser/getSessionUser` 提到解析与抓取之前 | ✅ 已修 + 已验（未登录 46ms 即 401） |
| F02 | Android 退出登录删除本机账号凭据，无法再次登录；且覆盖昵称 | 拆出 `localAuth`，退出只清会话、保留凭据与昵称 | ✅ 已修（9/9 回归） |
| F03 | Android 改密只提示成功；注销未验密、未清个人库 | 真实校验旧密码并更新；注销核验密码后清收藏/歌单/历史/头像/会话 | ✅ 已修（含回归） |
| F04 | Android「听歌排行/收藏公共歌单」调用 APK 中不存在的 API | 改为 `appLocalStore` 本机存储 + 去重切换 | ✅ 已修 |
| F05 | Android 历史无时间戳，分页与周/月窗口不生效 | `recordPlay` 记 `playedAt`，新增 `localHistoryPage` 聚合/分页/窗口 | ✅ 已修（旧数据无时间戳，仅兼容边界见下） |
| F06 | 备份导出含历史但恢复忽略历史；写入失败仍报成功 | 恢复覆盖全部四个集合（收藏/歌单/历史/公共歌单）+ 合并去重 + 回滚 | ✅ 已修（含回归） |
| F07 | 歌单按钮吞掉失败：创建失败输入消失、移除未保存却消失、加入失败提示为重复 | 服务层保留结构化错误；UI 仅在成功后更新，失败给错误与登录引导 | ✅ 已修 |
| F08 | 试听台搜索硬编码 `/api`（APK 不可用）；关闭后音频残留 | 改用 `catalogService.search`；关闭/送出播放器前停止音频；异步结果加代数守卫 | ✅ 已修（抽屉探针 11/11 复开无异常） |
| F09 | 「开放公网注册」开关只 setState+alert，服务端规则未变 | 删除假开关，改为展示服务端真实生效状态（`/api/auth` 增补 `publicRegisterEnabled`） | ✅ 已修 |
| F10 | 网页版也显示「本机数据备份」，用户误以为账号库已备份 | 仅原生端展示该卡片；Web 明确数据在服务端、由管理员备份数据库 | ✅ 已修 |
| F11 | 本地音乐扫描桥存在但无业务入口；权限 alias 混用两个互斥系统版本权限 | 未伪称已实现；`LocalMusicPlugin` 按 SDK 版本取单一权限 | ✅ 已修（入口仍属待补，见下） |
| — | Android 音量/倍速只改 Web 状态，不达 Media3；均衡器只有 Web 实现 | `NativeAudioPlugin` 新增 `setVolume/setPlaybackRate`，`usePlayer` 三个入口同步；均衡器在 App 内标注不支持 | ✅ 已修（真机未验） |

## 四、第一轮修复后实测结果

| 检查 | 结果 |
|---|---|
| `node --test` 全量（39 个文件，含新增 `businessFlows`） | **通过（exit 0）** |
| `tsc --noEmit` | **通过（exit 0）** |
| `eslint .` | **通过（0 error 0 warning）** |
| API 冒烟 | **26/26** |
| Web E2E | **10/10**（复跑两次：一次 10/10；一次因采样时机偶发 `rows=0`，复跑即 10/10） |
| UI 功能矩阵 | **10/10**（含刷新持久化、零 JS 异常） |
| 音源管理 | **9/9** |
| 设置抽屉/试听台 | **11/11** |
| 桌面键盘可达性 | **10/10** |
| 歌单导入按钮（新增探针） | **8/8** |
| Android `compileDebugJavaWithJavac` | **BUILD SUCCESSFUL** |
| Android `testDebugUnitTest` | **BUILD SUCCESSFUL** |
| Web `pnpm build` | **Compiled successfully** |

## 五、仍存在的问题（未在本轮闭环）

1. **Android 真机全项未验证**：后台播放、锁屏/通知媒体键、音频焦点抢占、失效源恢复、悬浮歌词开关、后台保活、真机导入与音量/倍速生效。`adb devices` 无设备，必须接入设备后重跑 `probe-service-matrix.mjs` / `probe-bg-mediacontrol.mjs` / `probe-source-recovery.mjs` / `probe-phone-webview.mjs` 等。
2. ~~`e2e.mjs` 存在采样型抖动~~ **已修**：改为轮询到列表真正渲染出可点击行（最多 20s），且行选择器收紧为 `ul.md\:hidden > div.cursor-pointer` / `div.hidden.md\:block ul > li.cursor-pointer`（避免把播放条进度条的 `div.cursor-pointer` 误判为列表行）。连续 3 次复跑均 10/10。
3. **Android 本地音乐（扫描设备文件）仍无业务入口**：`LocalMusicPlugin` 已就绪但前端无调用方，属待补功能而非缺损。
4. **`historyTop` 的旧数据窗口**：历史记录没有 `playedAt` 的旧数据无法归入「最近一周/一月」，会在时间线里显示但不进统计窗口。
5. **`F12` 之后的资源 500 现象已消失**：与 UI 矩阵/E2E 的「零 JS 异常」转绿相互印证，但根因未单独立项；若再现需按 `quality-verification/verify` 的记录方式抓取 URL 定位。
6. **Android 均衡器**：设置项在 App 内明确标注不支持，属已知边界，未实现原生 EQ。

## 六、Android 侧按钮能力结论

| 能力 | 代码层结论 | 验证状态 |
|---|---|---|
| 搜索/榜单/歌手/专辑 | 可用 | 逻辑与浏览器同源已验 |
| 播放/暂停/切歌/进度/seek | 可用 | 真机未验 |
| 音量、倍速、播放模式 | 已接通原生 | 真机未验 |
| 收藏/歌单/导入/备份恢复 | 本机持久化已修 | 真机未验 |
| 排行、历史窗口分页 | 已接通本机存储 | 真机未验 |
| 后台播放、锁屏控制、焦点抢占 | 原生实现齐备 | **真机未验** |
| 跨应用悬浮歌词 | 原生实现齐备 | **真机未验** |
| 本地音乐扫描 | 桥就绪、无入口 | 待补 |

## 七、复现与验收入口

- 逻辑回归：`pnpm test`（含 `operations-deployment/deploy/tests/businessFlows.test.mjs`）
- Web 综合：`node quality-verification/verify/e2e.mjs`、`ui-matrix.mjs`、`api-smoke.mjs`、`probe-playlist-import.mjs`
- Android 打包：`node tools-windows/scripts/android/build-apk.mjs`（需 JDK21 + Android SDK）
- 真机：见 `quality-verification/verify/README.md` 的 CDP/adb 章节