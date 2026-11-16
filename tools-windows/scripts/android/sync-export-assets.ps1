$a = 'C:\Users\Ocelo\Desktop\Demo\music-aggregator-system-architecture\platform-android\android\app\src\main\assets'
Remove-Item "$a\public", "$a\out" -Recurse -Force -ErrorAction SilentlyContinue
Copy-Item 'C:\Users\Ocelo\Desktop\Demo\music-aggregator-system-architecture\out' "$a\public" -Recurse -Force
Get-ChildItem 'C:\Users\Ocelo\Desktop\Demo\music-aggregator-system-architecture\public' -Force | ForEach-Object {
    Copy-Item $_.FullName "$a\public\$($_.Name)" -Recurse -Force
}
Get-ChildItem "$a\public" -Name
