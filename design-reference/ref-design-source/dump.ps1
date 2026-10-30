# 参考 App UI 抓取助手：截图 + uiautomator 层级 + 紧凑文本解析
# 用法: pwsh -File .tmp-ref\dump.ps1 <名称前缀>
param([Parameter(Mandatory=$true)][string]$Name)

$adb  = "D:\SDK\APK\platform-tools\adb.exe"
$dir  = "C:\Users\Ocelo\Desktop\Demo\music-aggregator-system-architecture\.tmp-ref"

# 1. 截图
& $adb shell screencap -p /sdcard/$Name.png | Out-Null
& $adb pull /sdcard/$Name.png $dir\$Name.png | Out-Null

# 2. UI 层级
& $adb shell uiautomator dump /sdcard/$Name.xml | Out-Null
& $adb pull /sdcard/$Name.xml $dir\$Name.xml | Out-Null

# 3. UTF-8 正确解码后解析（关键是手动转码，PowerShell 默认按 ANSI 读会乱码）
$bytes = [System.IO.File]::ReadAllBytes("$dir\$Name.xml")
$xml = [xml][System.Text.Encoding]::UTF8.GetString($bytes)

$lines = foreach ($n in $xml.hierarchy.node) {
    $txt = $n.text
    if (-not $txt) { $txt = $n.GetAttribute("content-desc") }
    if (-not $txt) { continue }
    $cls = ($n.class -split '\.')[-1]
    $rid = ($n.GetAttribute("resource-id") -split '/')[-1]
    if ($rid) { "{0,-22}| {1,-14}| {2,-38}| {3}" -f $rid, $cls, $txt, $n.bounds }
    else       { "{0,-14}| {1,-38}| {2}" -f $cls, $txt, $n.bounds }
}
$lines | Out-File -FilePath "$dir\$Name.txt" -Encoding utf8
Write-Host "== $Name : 截图 $dir\$Name.png | 层级 $dir\$Name.xml | 文本 $dir\$Name.txt ($($lines.Count) 个有文本的节点) =="
