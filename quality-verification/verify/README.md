# 全链路验收脚本说明

真实浏览器（Chrome + Playwright）驱动的端到端验证。**保留下来的都是可复跑资产**（2026-10-23 收官归档，一次性调试探针已清理）：

| 脚本 | 覆盖 | 期望 |
|---|---|---|
| `e2e.mjs` | 首页/搜索/播放/歌词页/三视图/评论/歌曲面板/音质音源 | `结果: 10/10` |
| `dev-mobile-ui.mjs` | 移动端 UI（430×900 真实交互） | 12/12 |
| `api-smoke.mjs` | 18 个 API 路由冒烟（只读+鉴权负向，零写入） | 26/26 |
| `ui-matrix.mjs` | 收藏/队列/定时关闭/seek/设置持久化（aria 断言+localStorage 对账） | 10/10 |
| `probe-overlay-writeback.mjs` | 悬浮窗设置 Web→原生桩桥写回 | 8/8 |
| `probe-drawer-audit.mjs` | 设置抽屉与音源中枢面板 | 11/11 |
| `probe-unfav-login.mjs` | 未登录点心形 → toast「需要登录」+ 自动弹登录 | 5/5 |
| `error-isolation.mjs` | L1 `__ERROR_TRACKER__` 账本/上报通道/边界不误伤 | 6/6 |
| `chunk-reload.mjs` | L3 chunk 失败自愈 + 60s 防重载死循环 | 4/4 |
| `overlay-config-device.mjs` + `overlay-config-analyze.py` / `overlay-panel-probe.py` / `overlay-palette-scan.py` | 真机悬浮窗工具链 | 配合 adb |
| `probe-phone-webview.mjs` | **真机 App 内 WebView** 端到端（页面水合/同源探活/搜索/起播进度/原生桥/渲染异常） | 7/7 |
| `phone-set-server-url.mjs` | 真机「启动地址」切换/复位（免重打包切开发环境；`--reset` 回内置） | 配合 adb |
| ↳ `baseline-verify.mjs` | 数据库首次初始化验证：执行 `database-migrations/db-init.sql` 后检查 8 张表 | `tables=8` |
| `probe-stage-three-levels.mjs` | 真机三层递进（首页播放条→播放器层→歌词层→逐层返回），逐层断言 DOM 与播放心跳 | 配合 adb |
| `probe-background-playback.mjs` | 真机后台播放：切后台后连采 MediaSession 位置，验证进度**持续推进** | 配合 adb |
| `probe-service-matrix.mjs` | 真机服务矩阵：媒体按键 / 音频焦点抢占 / 失效源恢复 / 悬浮歌词开关 / 后台保活 | 配合 adb |
| `probe-bg-mediacontrol.mjs` | 真机**后台态**媒体键控（pause→PAUSED、play→PLAYING 且位置推进）；原生直控修复的验证探针 | 配合 adb |
| `probe-lockscreen-keys.mjs` | 系统媒体按键通道等价验证锁屏键控（上下曲 / 播放暂停 + 通知可渲染性证据） | 配合 adb |
| `probe-mediaplay-pause.mjs` | 播放/暂停往返的聚焦复测（起播→暂停→恢复 + 原生日志） | 配合 adb |
| `probe-source-recovery.mjs` | 真机失效源自动恢复：制造失效 → error 事件 → 自动换源续播 + 心跳对比 | 配合 adb |

## 一次性准备

```powershell
# Playwright 装在独立目录，不污染项目依赖
New-Item -ItemType Directory -Force -Path verify | Out-Null
'{"name":"verify","private":true,"version":"1.0.0"}' | Out-File verify\package.json -Encoding utf8
npm --prefix verify install playwright
```

## 跑验收

```powershell
# 环境切换用 BASE（dev=:3211 开发 / prod=:3001 容器 / 隧道=https://…），TAG 决定截图后缀
$env:BASE="http://localhost:3211"; $env:TAG="dev"
node quality-verification/verify/e2e.mjs

$env:BASE="http://localhost:3001"; $env:TAG="prod"
node quality-verification/verify/e2e.mjs
```

## 真机 App 内验收（probe-phone-webview.mjs）

手机上的 APK 是 WebView 壳，浏览器探针管不到它，要经 CDP 直连真机页面：

```powershell
$adb = "D:\SDK\APK\platform-tools\adb.exe"
$serial = (& $adb devices | Select-String '\sdevice$' | Select-Object -First 1).Line.Split("`t")[0]
$pid = ((& $adb -s $serial shell pidof com.musicholo.app) -join '').Trim()
& $adb -s $serial forward tcp:9222 "localabstract:webview_devtools_remote_$pid"
node quality-verification/verify/probe-phone-webview.mjs
```

真机侧还要盯两项浏览器证明不了的（前台服务/通知栏）：

```powershell
& $adb -s $serial shell dumpsys activity services com.musicholo.app | Select-String 'isForeground'
& $adb -s $serial shell dumpsys notification --noredact | Select-String 'pkg=com.musicholo.app'
```

注意：**USB/无线调试一掉线，`adb forward` 一起失效**（端口仍占着但连不上），重连后必须重跑一次 forward。

### 把真机指到某个环境：用 `adb reverse`，不要用局域网 IP

```powershell
& $adb -s $serial reverse tcp:3211 tcp:3211   # 开发服
& $adb -s $serial reverse tcp:3001 tcp:3001   # 生产容器
node quality-verification/verify/phone-set-server-url.mjs http://localhost:3211
```

`reverse` 让手机经自己的 `localhost` 回连宿主机端口，一次解决三个问题：

1. **免开防火墙**。直接填宿主机 LAN IP（`192.168.0.195:3001`）会被 Windows 防火墙挡掉，而放行规则需要管理员权限。
2. **开发服在真机上能水合**。填 LAN IP 时 WebView 里 `/_next/webpack-hmr` 的 WebSocket 握手失败，页面 SSR 文字全在但 React 不接管（探针表现为 `fiber=0`、搜索 0 行）——**看着像产品坏了，其实只是地址写法**。填 `localhost` 则一切正常。
3. 与 APK 内置地址（https 隧道）互不干扰，`phone-set-server-url.mjs` 写的是设置页同一个 localStorage 键。

`phone-set-server-url.mjs` 默认会在页内探活、不通就不改（避免把 App 带进死路）。但从 **https 隧道页**去探 **http 地址**会被混合内容策略拦下、必然失败；此时先 `adb shell curl` 独立证明可达，再加 `--force`。

### 跑之前先确认这三个进程活着

| 组件 | 挂了会怎样 | 拉起 |
|---|---|---|
| Docker Desktop | `docker` 全部命令报错；`design-opsbrain-postgres`（宿主 5432）没了 → 开发服 `/api/health` **500** | `Start-Process 'C:\Program Files\Docker\Docker\Docker Desktop.exe'` 后 `docker compose up -d`；**它还会自己退出并带走中继**，重启后两者都要补 |
| 宿主中继 `deploy/net-relay.cjs` :8890 | 容器出网全挂（compose 里 `HTTP(S)_PROXY=host.docker.internal:8890`），真机表现为「平台目录接口不可用 fetch failed」，但 `/api/health` 仍 200 | `node deploy/net-relay.cjs` |
| cpolar 隧道 | 真机内置地址打不开；免费隧道本身**会间歇 `ERR_CONNECTION_CLOSED`**，同一条命令连跑 7 次可能 1 次全绿 4 次连不上 | 见 `docs/项目经验总结与反思.md` 中继链路 |

## 必须知道的坑

1. **不要用 `127.0.0.1` 访问 Next 16 开发服。** 开发资源（`/_next/webpack-hmr` 等）会被跨源策略拦截，页面内容看起来完全正常，但**从不水合，所有点击/输入静默失效**，极易误判成产品 bug。用 `localhost`，或在 `next.config` 里加 `allowedDevOrigins: ['127.0.0.1']`。真机同理，见上文 `adb reverse`。

2. **音频元素不在 DOM 上。** `usePlayer` 用 `new Audio()` 播放，`document.querySelector('audio')` 恒为 `null`。判断是否在播，要看进度条 `[role="slider"][aria-label="播放进度"]` 的 `aria-valuenow` 是否递增。

3. **本机跑 Node 探针前先清代理变量。** 环境里若带着 `HTTP_PROXY`/`NODE_OPTIONS=--use-env-proxy`，`fetch('http://127.0.0.1:9222/…')` 会被代理劫持并报 `UND_ERR_SOCKET`：
   ```powershell
   $env:HTTP_PROXY=''; $env:HTTPS_PROXY=''; $env:NODE_OPTIONS=''
   $env:NO_PROXY='127.0.0.1,localhost'
   ```

4. **开发服的封面图代理会偶发 500，不是产品缺陷。** `/api/img` 直连上游图床，不经中继，实测 6 次挂 1 次（经中继的生产容器 6/6 全过）。表现为 `e2e.mjs` 的「页面零JS异常」偶发 FAIL，复跑即绿。顺带记一笔：该上游原图可达 19.6MB，`next/image` 靠 `w=` 参数缩放兜住，别去掉。

## 通过标准

`e2e.mjs` 输出 `结果: N/N 通过`，退出码 0。401 属于预期的鉴权响应（已有注册用户时必须登录），不计入 JS 异常。
