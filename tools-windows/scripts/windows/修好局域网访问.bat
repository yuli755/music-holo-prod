@echo off
chcp 65001 >nul
REM ==========================================================================
REM  Music Holo - LAN access fix (double-click me)
REM  A UAC prompt will appear; click "Yes".
REM ==========================================================================
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0修好局域网访问.ps1"
if errorlevel 1 (
    echo.
    echo [FAILED] See the message above.
    pause
)