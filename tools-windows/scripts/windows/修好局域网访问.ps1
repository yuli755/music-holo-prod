# ============================================================================
# Music Holo - 一键修好局域网访问（安卓 App / 手机浏览器都能用）
# ============================================================================
# 双击同目录下的「修好局域网访问.bat」即可，脚本会自己弹出管理员授权。
#
# 为什么需要它：
#   当前 WiFi 被 Windows 判定为「公用网络（Public）」，系统默认阻止一切入站
#   连接，所以手机访问 http://本机IP:3001 一直超时，而电脑自己开 127.0.0.1
#   却正常。结果就是手机只能用临时隧道地址，隧道一重启就断，体验很差。
#
# 本脚本做两件事：
#   1. 新增防火墙入站放行规则（TCP 3001）
#   2. 把当前 WLAN 从「公用网络」改成「专用网络」（否则放行规则不生效）
#
# 撤销办法：
#   Remove-NetFirewallRule -DisplayName 'Music Holo 3001 (LAN)'
# ============================================================================

$ErrorActionPreference = "Stop"

$ruleName = "Music Holo 3001 (LAN)"

# --- 自动提权 --------------------------------------------------------------
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = New-Object Security.Principal.WindowsPrincipal($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Write-Host "正在申请管理员权限，请在弹窗中点「是」..." -ForegroundColor Yellow
    $scriptPath = $MyInvocation.MyCommand.Path
    Start-Process -FilePath "powershell.exe" `
        -ArgumentList @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "`"$scriptPath`"") `
        -Verb RunAs
    exit 0
}

Write-Host ""
Write-Host "======================================================" -ForegroundColor Cyan
Write-Host "  Music Holo - 局域网访问修复" -ForegroundColor Cyan
Write-Host "======================================================" -ForegroundColor Cyan
Write-Host ""

# --- 1) 防火墙入站规则 -----------------------------------------------------
Write-Host "==> 1/3 清理旧规则" -ForegroundColor White
Remove-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue

Write-Host "==> 2/3 放行 TCP 3001（专用 / 域网络）" -ForegroundColor White
New-NetFirewallRule `
    -DisplayName $ruleName `
    -Direction Inbound `
    -Protocol TCP `
    -LocalPort 3001 `
    -Action Allow `
    -Profile Private, Domain `
    -Description "允许局域网手机访问 Music Holo 应用（3001）" | Out-Null
Write-Host "    已放行" -ForegroundColor Green

# --- 2) 网络类别改成专用 ---------------------------------------------------
Write-Host "==> 3/3 把网络类别改为「专用」" -ForegroundColor White
$changed = $false
$profiles = Get-NetConnectionProfile -ErrorAction SilentlyContinue
foreach ($p in $profiles) {
    if ($p.InterfaceAlias -like "*Loopback*") { continue }
    if ($p.NetworkCategory -eq "Public") {
        try {
            Set-NetConnectionProfile -InterfaceIndex $p.InterfaceIndex -NetworkCategory Private
            Write-Host "    $($p.Name) -> 专用网络" -ForegroundColor Green
            $changed = $true
        } catch {
            Write-Host "    $($p.Name) 切换失败：$($_.Exception.Message)" -ForegroundColor Yellow
        }
    } else {
        Write-Host "    $($p.Name) 已是 $($p.NetworkCategory)，无需切换" -ForegroundColor Gray
    }
}
if (-not $changed) { Write-Host "    （没有需要切换的网络）" -ForegroundColor Gray }

# --- 3) 自检 ---------------------------------------------------------------
Write-Host ""
Write-Host "==> 自检" -ForegroundColor White

$ips = Get-NetIPAddress -AddressFamily IPv4 |
    Where-Object {
        $_.IPAddress -notmatch '^(127\.|169\.254\.)' -and
        $_.IPAddress -notmatch '^192\.168\.137\.'
    } |
    Select-Object -ExpandProperty IPAddress

$ok = $false
foreach ($ip in $ips) {
    $url = "http://${ip}:3001/api/health"
    try {
        $r = Invoke-WebRequest -Uri $url -TimeoutSec 8 -UseBasicParsing
        if ($r.StatusCode -eq 200) {
            Write-Host "    OK  $url  ->  $($r.StatusCode)" -ForegroundColor Green
            $ok = $true
        }
    } catch {
        Write-Host "    NG  $url  连不上：$($_.Exception.Message)" -ForegroundColor Red
    }
}

Write-Host ""
if ($ok) {
    Write-Host "======================================================" -ForegroundColor Green
    Write-Host "  修好了！手机现在可以走局域网了" -ForegroundColor Green
    Write-Host "======================================================" -ForegroundColor Green
    Write-Host ""
    Write-Host "在 App 里的设置步骤：" -ForegroundColor White
    Write-Host "  设置 -> 播放与歌词 -> 启动地址（安卓 App 专用）" -ForegroundColor White
    foreach ($ip in $ips) {
        Write-Host "  填入：${ip}:3001" -ForegroundColor Cyan
    }
    Write-Host "  点「保存并重启」" -ForegroundColor White
    Write-Host ""
    Write-Host "局域网比隧道快得多，而且隧道重启换域名也不影响。" -ForegroundColor Gray
} else {
    Write-Host "======================================================" -ForegroundColor Yellow
    Write-Host "  防火墙放行了，但仍连不上" -ForegroundColor Yellow
    Write-Host "======================================================" -ForegroundColor Yellow
    Write-Host ""
    Write-Host "常见原因：" -ForegroundColor White
    Write-Host "  1. Docker 容器没在跑 -> 执行：docker compose up -d app" -ForegroundColor White
    Write-Host "  2. 本机装了其它安全软件（360 / 火绒）拦截入站" -ForegroundColor White
    Write-Host "  3. 路由器开了「AP 隔离」，同一 WiFi 下设备互相不通" -ForegroundColor White
}

Write-Host ""
Write-Host "按回车退出..." -ForegroundColor Gray
$null = Read-Host
