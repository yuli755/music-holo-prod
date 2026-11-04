@echo off
REM ============================================================================
REM Music Holo . egress relay supervisor (MusicHoloNetRelay.cmd)
REM Companion: deploy\net-relay.cjs (see its header for the full reasoning)
REM
REM Why it exists: outbound traffic of the Docker container is captured by the
REM proxy client on Windows (TUN mode) and matched by REAL IP, so it gets sent
REM to an overseas node. NetEase then resets the connection / answers 502.
REM Symptoms: charts 502, lyric 500, cover 504, audio direct link 502 (you can
REM search songs but cannot play them). This relay lets the container egress
REM through the host network stack instead.
REM
REM Why an absolute REPO path and NOT %~dp0: this file lives in the Windows
REM startup folder, so %~dp0 points at ...\Programs\Startup, where net-relay.cjs
REM does not exist. A relative path made node fail instantly ("Cannot find
REM module") and the loop restarted it every 5s forever. If the project is moved
REM or cloned elsewhere, update REPO below (that is the only line to touch).
REM
REM Why a supervisor loop instead of "start /min node ...": a single node
REM process dies for good if anything kills it (task manager, antivirus, crash).
REM The loop restarts it 5 seconds after any exit, so the relay is effectively
REM always-on while the PC is on. The app container also has its own guard: it
REM falls back to a direct connection whenever this relay is unreachable.
REM
REM Why a .cmd instead of schtasks: creating scheduled tasks requires admin
REM rights and normal users get "Access is denied". The startup folder needs
REM no elevation and can be deleted by the user at any time.
REM
REM Duplicate protection: a second relay instance finds port 8890 taken, logs
REM "already running" and exits with code 2, which this loop treats as fatal
REM (goto :eof) so it does not spin. Repeated runs are therefore harmless.
REM
REM Manual single run (no supervisor):  node deploy\net-relay.cjs
REM To stop permanently: delete this file from the startup folder, then kill
REM the "MusicHolo net-relay" window in Task Manager (or just reboot).
REM ============================================================================

title MusicHolo net-relay supervisor
set "REPO=C:\Users\Ocelo\Desktop\Demo\music-aggregator-system-architecture"

if not exist "%REPO%\operations-deployment\deploy\net-relay.cjs" (
  echo [supervisor] relay script not found: %REPO%\operations-deployment\deploy\net-relay.cjs
  echo [supervisor] edit REPO in this file, then run it again.
  timeout /t 30 /nobreak >nul
  goto :eof
)

cd /d "%REPO%"

:loop
node "%REPO%\operations-deployment\deploy\net-relay.cjs"
REM exit 2 = port already in use (another instance is serving): stop looping.
if errorlevel 2 if not errorlevel 3 goto :eof
REM anything else (crash, killed, clean exit) -> wait a moment and restart.
timeout /t 5 /nobreak >nul
goto loop
