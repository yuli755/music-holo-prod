# ============================================================================
# Music Holo - 抓闪退日志（第一步：连接）
# ============================================================================
# 用途：把手机连上电脑，拿到崩溃日志。
# 这一步只负责「连上 + 确认装的是什么包」，不需要先开 App。
# ============================================================================

chcp 65001 > $null
$ErrorActionPreference = "Continue"

$adb = "D:\SDK\APK\platform-tools\adb.exe"

Write-Host ""
Write-Host "======================================================" -ForegroundColor Cyan
Write-Host "  Music Holo - 第 1 步：连接手机" -ForegroundColor Cyan
Write-Host "======================================================" -ForegroundColor Cyan
Write-Host ""

if (-not (Test-Path $adb)) {
    Write-Host "找不到 adb：$adb" -ForegroundColor Red
    Read-Host "按回车退出"
    exit 1
}

Write-Host "正在启动 adb 服务并搜索手机..." -ForegroundColor White
& $adb kill-server 2>&1 | Out-Null
& $adb start-server 2>&1 | Out-Null
Start-Sleep -Seconds 2

& $adb devices -l 2>&1 | ForEach-Object { Write-Host "    $_" -ForegroundColor Gray }

$devices = & $adb devices 2>&1
$connected = $devices | Where-Object { $_ -match "^\S+\s+device$" }

Write-Host ""
if ($connected) {
    Write-Host "? 手机已连接！" -ForegroundColor Green
    Write-Host ""
    Write-Host "已安装的相关应用：" -ForegroundColor White
    $pkgs = & $adb shell pm list packages 2>&1 | Select-String "musicholo"
    if ($pkgs) {
        $pkgs | ForEach-Object { Write-Host "    $($_.Line)" -ForegroundColor Gray }
    } else {
        Write-Host "    （没找到 com.musicholo.app，可能装的是别的包名）" -ForegroundColor Yellow
    }
} else {
    Write-Host "? 没检测到手机" -ForegroundColor Red
    Write-Host ""
    Write-Host "请按顺序检查（任何一步没过都会连不上）：" -ForegroundColor Yellow
    Write-Host ""
    Write-Host "  1. 数据线插好（有些线只能充电，换一根）" -ForegroundColor White
    Write-Host "  2. 手机弹出「USB 连接方式」-> 选「传输文件 / MTP」" -ForegroundColor White
    Write-Host "  3. 设置 -> 关于手机 -> 连点「版本号」7 次，开启开发者选项" -ForegroundColor White
    Write-Host "  4. 开发者选项 -> 打开「USB 调试」" -ForegroundColor White
    Write-Host "  5. 手机上弹出的「允许 USB 调试吗？」-> 点「允许」" -ForegroundColor White
    Write-Host "     （如果没弹，把数据线拔了重插）" -ForegroundColor Gray
    Write-Host ""
    Write-Host "  不想用数据线？安卓 11 以上可以用「无线调试」：" -ForegroundColor Cyan
    Write-Host "     开发者选项 -> 无线调试 -> 使用配对码配对设备" -ForegroundColor Cyan
    Write-Host "     把上面显示的 IP:端口 和配对码告诉助手即可" -ForegroundColor Cyan
    Write-Host ""
    Write-Host "  （注意：同一 WiFi 下才能用无线调试）" -ForegroundColor Gray
}

Write-Host ""
Write-Host "点右上角 X 关闭，或按回车退出"
Read-Host
