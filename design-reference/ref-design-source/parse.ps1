# 解析已抓取的 uiautomator XML → 紧凑文本表（UTF-8 正确解码）
param([Parameter(Mandatory=$true)][string]$XmlPath)

$bytes = [System.IO.File]::ReadAllBytes($XmlPath)
$xml = [xml][System.Text.Encoding]::UTF8.GetString($bytes)

$out = foreach ($n in $xml.hierarchy.node) {
    $txt = $n.text
    if (-not $txt) { $txt = $n.GetAttribute("content-desc") }
    if (-not $txt) { continue }
    $cls = ($n.class -split '\.')[-1]
    $rid = ($n.GetAttribute("resource-id") -split '/')[-1]
    if ($rid) { "{0,-26}| {1,-14}| {2,-40}| {3}" -f $rid, $cls, $txt, $n.bounds }
    else       { "{0,-14}| {1,-40}| {2}" -f $cls, $txt, $n.bounds }
}
$out | Out-File -FilePath ([System.IO.Path]::ChangeExtension($XmlPath, ".txt")) -Encoding utf8
"共 $($out.Count) 个含文本节点 → $([System.IO.Path]::ChangeExtension($XmlPath, '.txt'))"
