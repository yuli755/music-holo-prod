# Music Holo · iOS 开发环境准备与真机验收清单

## 当前边界

当前 Windows 工作区已完成跨端职责整理，但尚无 `ios/` 工程。创建、编译、签名和安装 iOS App 必须在 macOS + Xcode 上完成。

当前仅有 iPhone 15 Pro，没有 Mac/Xcode，因此以下步骤需要用户在 Mac 上执行；执行结果再回传到本项目继续开发。

## Mac 端一次性准备

1. 安装 macOS 最新可用更新；
2. 从 Mac App Store 安装 Xcode；
3. 打开 Xcode 一次，接受 License 并安装额外组件；
4. 登录 Apple ID：Xcode → Settings → Accounts；
5. 使用数据线连接 iPhone 15 Pro，解锁并在手机上信任此 Mac；
6. 在 iPhone 设置中打开开发者模式（若系统提示）；
7. 在终端确认工具链：

```bash
xcode-select --install
xcodebuild -version
node --version
npm --version
```

## 获取项目

推荐使用 Git；当前项目此前没有可靠 Git 仓库时，可先用压缩包或外接盘复制，但不要把以下内容复制进项目交付包：

- `node_modules/`
- `.next/`
- Android 构建产物
- `.env`、`.env.local` 中的真实密钥
- 验收截图和临时输出

在项目根目录执行：

```bash
npm install
# 或按项目锁文件使用 pnpm install
npx cap add ios
npx cap sync ios
```

如果 `ios/` 已由其他方式创建，不要重复执行 `npx cap add ios`；先确认工程是否包含 `ios/App/App.xcworkspace`。

## Xcode 首次配置

1. 打开 `ios/App/App.xcworkspace`，不要优先打开 `.xcodeproj`；
2. 选择 App target → Signing & Capabilities；
3. 设置 Bundle Identifier，例如 `com.musicholo.app`；
4. 选择 Team；
5. 确认 Automatically manage signing；
6. 在 Signing & Capabilities 添加 Background Modes：
   - Audio, AirPlay, and Picture in Picture；
7. 确认应用的网络访问策略与当前服务器地址相符；
8. 首次构建先选择 iPhone 15 Pro，执行 Build/Run。

## iOS 首期实现范围

### 必须实现

- 共享 Web 页面加载；
- 搜索、榜单、歌词、播放和设置；
- `AVAudioSession` 后台音频；
- `MPNowPlayingInfoCenter` 锁屏曲目信息；
- `MPRemoteCommandCenter` 播放、暂停、上一首、下一首；
- 应用进入后台后音频持续；
- 音频中断和耳机拔出后的恢复。

### 不直接移植

- Android 跨应用悬浮歌词；
- Android 前台服务；
- Android Manifest 权限和通知图标。

### 后续可选

- Live Activity；
- Widget Extension；
- Siri/系统媒体深度集成。

## iPhone 15 Pro 验收步骤

1. 冷启动 App，确认首页完整渲染；
2. 搜索歌曲并启动播放；
3. 按 Home，确认播放继续；
4. 锁屏 30 秒，确认音频继续；
5. 在锁屏控制中心执行暂停/继续/上一首/下一首；
6. 确认锁屏显示曲名、歌手、封面和进度；
7. 返回 App，确认 Web 播放状态与锁屏状态一致；
8. 插拔耳机或切换音频输出，确认状态恢复；
9. 切换 Wi-Fi/蜂窝网络，确认播放或错误提示可恢复；
10. 杀掉 App 后冷启动，确认不会崩溃，必要时验证续播。

## 回传给 Windows 工作区的证据

请保存并回传：

- macOS 版本；
- Xcode 版本；
- iOS 版本；
- Bundle Identifier；
- `npx cap add ios` / `npx cap sync ios` 输出；
- Xcode Build/Run 结果；
- 真机验收每一步的 PASS/FAIL；
- 崩溃日志或 Xcode 控制台错误；
- 如有签名问题，完整错误文本和截图。

收到这些信息后，再在本项目实现 iOS 原生后台音频桥和锁屏控制，不在没有 Apple 工具链时伪造 iOS 代码或声称已完成真机验收。
