@echo off
REM ============================================================================
REM Music Holo . Web build precheck (build-web.bat)
REM ----------------------------------------------------------------------------
REM What it does: run "next build" on the host BEFORE handing the image to
REM Docker. Compile errors show up in seconds instead of waiting for the
REM Docker layer build to fail minutes later. Big time saver while
REM iterating on the frontend.
REM
REM Usage (from repo root):
REM     scripts\build-web.bat
REM When you see "BUILD_EXIT=0", run:
REM     docker compose up -d --build app
REM
REM Requires: node_modules installed (pnpm i).
REM ============================================================================

cd /d "%~dp0..\..\.."
echo [build-web] running next build ...
call pnpm run build > .tmp-build.log 2>&1
echo BUILD_EXIT=%errorlevel%
echo [build-web] tail of the log:
powershell -NoProfile -Command "Get-Content '.tmp-build.log' -Tail 12 | ForEach-Object { '    ' + $_ }"
exit /b 0
