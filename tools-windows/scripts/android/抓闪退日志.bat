@echo off
chcp 65001 >nul
REM ==========================================================================
REM  Music Holo - capture crash log (double-click me)
REM  Phone must be connected by USB with USB debugging enabled.
REM ==========================================================================
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0抓闪退日志.ps1"