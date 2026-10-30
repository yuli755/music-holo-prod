# ============================================================================
# Music Holo · 局域网访问放行（手机安装 PWA 前置）
# ============================================================================
# 用途：让同一 WiFi 下的手机能访问本机 3001 端口（生产容器）。
#
# 为什么需要它：
#   当前 WiFi 被 Windows 判定为「公用网络（Public）」，系统默认阻止一切入站连接，
#   所以手机访问 http://本机IP:3001 一直超时——本机 127.0.0.1 却能打开。
#
# 使用方法：
#   1. 开始菜单搜索 PowerShell → 右键「以管理员身份运行」
#   2. 执行：  powershell -ExecutionPolicy Bypass -File scripts\windows\open-lan-3001.ps1
#      （在项目根目录下运行；也可把本文件拖进管理员窗口回车）
#   3. 看到「✅ 已完成」即可，手机重新访问
# ============================================================================

$ErrorActionPreference = "Stop"

if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Write-Host "❌ 需要管理员权限。请右键以管理员身份运行 PowerShell 后重试。" -ForegroundColor Red
    exit 1
}

$ruleName = "Music Holo 3001 (LAN)"
Write-Host "==> 1/3 清理旧规则（如有）"
Remove-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue

Write-Host "==> 2/3 新增入站放行：TCP 3001（私有/域网络）"
New-NetFirewallRule `
    -DisplayName $ruleName `
    -Direction Inbound `
    -Protocol TCP `
    -LocalPort 3001 `
    -Action Allow `
    -Profile Private, Domain `
    -Description "允许局域网手机访问 Music Holo 应用（3001）" | Out-Null

Write-Host "==> 3/3 将当前 WLAN 网络改为「专用网络」（否则 Public 配置下规则不生效）"
$wlan = Get-NetConnectionProfile -InterfaceAlias "WLAN*" -ErrorAction SilentlyContinue
if ($wlan) {
    foreach ($p in $wlan) {
        if ($p.NetworkCategory -eq "Public") {
            try {
                Set-NetConnectionProfile -InterfaceIndex $p.InterfaceIndex -NetworkCategory Private
                Write-Host "    已将「$($p.Name)」切换为专用网络"
            } catch {
                Write-Host "    ⚠ 切换失败：$($_.Exception.Message)" -ForegroundColor Yellow
            }
        } else {
            Write-Host "    「$($p.Name)」已是 $($p.NetworkCategory)，无需切换"
        }
    }
} else {
    Write-Host "    ⚠ 未找到 WLAN 网卡，若用有线请手动确认网络类别" -ForegroundColor Yellow
}

Write-Host ""
Write-Host "✅ 已完成。请用手机浏览器访问下面地址（需同一 WiFi）：" -ForegroundColor Green
$ips = Get-NetIPAddress -AddressFamily IPv4 |
    Where-Object { $_.IPAddress -notmatch '^(127\.|169\.254\.)' -and $_.IPAddress -notmatch '^192\.168\.137\.' } |
    Select-Object -ExpandProperty IPAddress
foreach ($ip in $ips) { Write-Host "    http://${ip}:3001" -ForegroundColor Cyan }
Write-Host ""
Write-Host "如需撤销：Remove-NetFirewallRule -DisplayName '$ruleName'"
