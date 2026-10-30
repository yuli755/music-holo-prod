# 精确定位 com.musicholo.app 的 APPLICATION_OVERLAY 窗口，输出 frame 和 flags
$adb = "D:\SDK\APK\platform-tools\adb.exe"
$w = (& $adb shell "dumpsys window windows" 2>&1) -join "`n"
$lines = $w -split "`r?`n"

$start = -1
for ($i = 0; $i -lt $lines.Count; $i++) {
    if ($lines[$i] -match "Window #\d+ Window\{[0-9a-f]+ u0 com\.musicholo\.app\}:") {
        # 往后看 8 行内是否出现 APPLICATION_OVERLAY
        for ($j = $i; $j -lt [Math]::Min($i + 8, $lines.Count); $j++) {
            if ($lines[$j] -match "ty=APPLICATION_OVERLAY") { $start = $i; break }
        }
        if ($start -ge 0) { break }
    }
}

if ($start -lt 0) {
    Write-Host "OVERLAY=absent"
    exit 0
}

$flagLine = ""
$frameLine = ""
$attrsLine = ""
for ($j = $start; $j -lt [Math]::Min($start + 20, $lines.Count); $j++) {
    $l = ($lines[$j] -replace "\s+", " ").Trim()
    if ($l -match "^fl=") { $flagLine = $l }
    if ($l -match "^Frames:" -and $l -match "frame=\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]") {
        $frameLine = "$($matches[1]),$($matches[2]),$($matches[3]),$($matches[4])"
    }
    if ($l -match "ty=APPLICATION_OVERLAY") { $attrsLine = $l }
}

Write-Host "OVERLAY=present"
Write-Host "FRAME=$frameLine"
Write-Host "FLAGS=$flagLine"
Write-Host "ATTRS=$attrsLine"
