@echo off
chcp 65001 >nul
title Music Holo - 局域网放行 (3001)

:: 自提权：双击后自动请求管理员权限并执行 open-lan-3001.ps1
net session >nul 2>&1
if %errorlevel% neq 0 (
    powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b
)

cd /d "%~dp0..\..\.."
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0open-lan-3001.ps1"

echo.
echo 按任意键关闭窗口...
pause >nul
