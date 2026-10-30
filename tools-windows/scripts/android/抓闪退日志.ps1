# ============================================================================
# Music Holo - 闪退诊断（在电脑上双击运行，需要手机用数据线连着）
# ============================================================================
# 用途：把手机上的 App 崩溃日志抓到电脑上，交给助手分析。
#
# 前提：
#   1. 手机用 USB 数据线连到这台电脑
#   2. 手机「设置 -> 关于手机 -> 连点版本号 7 次」打开开发者选项
#   3. 开发者选项里打开「USB 调试」
#   4. 手机上弹出「允许 USB 调试吗？」点「允许」
#
# 然后双击本文件，再打开 App 复现闪退，日志会自动保存。
# ============================================================================

$ErrorActionPreference = "Continue"
chcp 65001 > $null

$adb = "D:\SDK\APK\platform-tools\adb.exe"
$outDir = Join-Path $PSScriptRoot "..\logs"
$outFile = Join-Path $outDir "crash-log.txt"

if (-not (Test-Path $adb)) {
    Write-Host "找不到 adb：$adb" -ForegroundColor Red
    Write-Host "说明 Android SDK 不在预期位置，请把这段截图给助手看。"
    Read-Host "按回车退出"
    exit 1
}

New-Item -ItemType Directory -Force $outDir | Out-Null

Write-Host ""
Write-Host "======================================================" -ForegroundColor Cyan
Write-Host "  Music Holo - 闪退诊断" -ForegroundColor Cyan
Write-Host "======================================================" -ForegroundColor Cyan
Write-Host ""

Write-Host "==> 1/3 检查手机连接..." -ForegroundColor White
& $adb start-server 2>&1 | Out-Null
$devices = & $adb devices 2>&1
$deviceLines = $devices | Where-Object { $_ -match "^\S+\s+device$" }

if (-not $deviceLines) {
    Write-Host ""
    & $adb devices -l 2>&1 | ForEach-Object { Write-Host "    $_" -ForegroundColor Gray }
    Write-Host ""
    Write-Host "? 没有检测到手机。请依次检查：" -ForegroundColor Red
    Write-Host "   1. 数据线是不是只充电的线（换一根试试）" -ForegroundColor Yellow
    Write-Host "   2. 手机开发者选项里「USB 调试」打开了没" -ForegroundColor Yellow
    Write-Host "   3. 手机上有没有弹出「允许 USB 调试」的框，点了「允许」没" -ForegroundColor Yellow
    Write-Host "   4. 手机的 USB 连接方式选「传输文件 / MTP」（不能选「仅充电」）" -ForegroundColor Yellow
    Write-Host ""
    Read-Host "按回车退出"
    exit 1
}

Write-Host "    ? 已连接" -ForegroundColor Green
Write-Host ""

Write-Host "==> 2/3 清空旧日志，准备抓取" -ForegroundColor White
& $adb logcat -c 2>&1 | Out-Null
Write-Host "    已清空" -ForegroundColor Green
Write-Host ""

Write-Host "======================================================" -ForegroundColor Yellow
Write-Host "  现在请在手机上打开 Music Holo，等它闪退" -ForegroundColor Yellow
Write-Host "  （停在这里 30 秒后再按回车）" -ForegroundColor Yellow
Write-Host "======================================================" -ForegroundColor Yellow
Write-Host ""

# 后台抓 60 秒日志
$job = Start-Job -ScriptBlock {
    param($adbPath, $file)
    & $adbPath logcat -v time *:V 2>&1 | Out-File -FilePath $file -Encoding utf8
} -ArgumentList $adb, $outFile

Start-Sleep -Seconds 45
Read-Host "按回车停止抓取"

Stop-Job $job -ErrorAction SilentlyContinue
Remove-Job $job -Force -ErrorAction SilentlyContinue

Write-Host ""
Write-Host "==> 3/3 分析日志" -ForegroundColor White

if (-not (Test-Path $outFile)) {
    Write-Host "    没抓到日志，请重试" -ForegroundColor Red
    Read-Host "按回车退出"
    exit 1
}

$content = Get-Content $outFile -ErrorAction SilentlyContinue
$crashLines = $content | Select-String -Pattern "FATAL EXCEPTION", "AndroidRuntime", "musicholo", "MusicHoloBG", "MusicHoloPlugin", "ANR in"

Write-Host ""
if ($crashLines) {
    Write-Host "    找到 $(($crashLines | Measure-Object).Count) 条相关日志：" -ForegroundColor Green
    Write-Host ""
    $crashLines | Select-Object -First 60 | ForEach-Object { Write-Host "    $($_.Line)" }
} else {
    Write-Host "    日志里没有明显崩溃记录（可能被系统直接杀了，没有留下异常）" -ForegroundColor Yellow
}

Write-Host ""
Write-Host "======================================================" -ForegroundColor Cyan
Write-Host "  完整日志已保存到：" -ForegroundColor Cyan
Write-Host "  $outFile" -ForegroundColor White
Write-Host "======================================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "请把上面「找到 N 条相关日志」那一段截图发给助手。" -ForegroundColor White
Write-Host ""
Read-Host "按回车退出"
