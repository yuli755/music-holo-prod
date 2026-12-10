@echo off
REM Build a self-contained APK from the current static export and native sources.
REM The Node entry validates each step and publishes a versioned APK + SHA-256 manifest.
REM Usage from repository root: tools-windows\scripts\android\build-apk.bat
node "%~dp0build-apk.mjs"
exit /b %errorlevel%
