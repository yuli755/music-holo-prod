@echo off
REM ============================================================================
REM Music Holo . APK packaging (build-apk.bat)
REM ----------------------------------------------------------------------------
REM Steps:
REM   1. capacitor copy android   sync latest web assets into the android
REM                                project. MUST run after any web change,
REM                                otherwise the APK ships stale pages.
REM   2. gradlew assembleDebug    produce app-debug.apk
REM   3. copy it to D:\SDK\APK\MusicHolo.apk (the file you install on phone)
REM
REM Usage (from repo root):
REM     scripts\android\build-apk.bat
REM Then follow docs\android-apk-install-notes (Chinese filename:
REM   docs\<CJK>APK<CJK>.md) to push + install on the phone.
REM
REM NOTE: after WEB-only changes the APK does NOT need a rebuild -- it pulls
REM the page from the server on every start. Rebuild only after changing
REM android/ native code (foreground playback, floating lyrics, etc).
REM
REM JDK: the AGP in this project compiles with source/target 21. A machine
REM whose JAVA_HOME points at JDK 17 or 18 fails with the very unhelpful
REM   "Java compilation initialization error / invalid source release: 21"
REM so we probe for a 21+ JDK before invoking gradle instead of trusting
REM whatever happens to be on PATH.
REM ============================================================================

cd /d "%~dp0..\..\.."

REM ---- pick a JDK 21+ (JAVA_HOME wins if it is already new enough) ----
set "HOLO_JDK="
call :probe_jdk "%JAVA_HOME%"
if defined HOLO_JDK goto :jdk_ready
for %%D in (
    "D:\JAVA\JDK\jdk-21"
    "C:\Program Files\Java\jdk-21"
    "C:\Program Files\Eclipse Adoptium\jdk-21.0.5.11-hotspot"
    "C:\Program Files\Android\Android Studio\jbr"
    "%LOCALAPPDATA%\Programs\Android Studio\jbr"
) do (
    if not defined HOLO_JDK call :probe_jdk "%%~D"
)
if not defined HOLO_JDK (
    echo [build-apk] no JDK 21+ found. Android Gradle needs it here.
    echo [build-apk] install one, or set JAVA_HOME to a 21+ JDK, then retry.
    exit /b 1
)

:jdk_ready
echo [build-apk] using JDK: %HOLO_JDK%
set "JAVA_HOME=%HOLO_JDK%"
set "PATH=%JAVA_HOME%\bin;%PATH%"

echo [build-apk] syncing web assets to platform-android\android ...
if not exist "platform-android\android\app\src\main\assets\public" mkdir "platform-android\android\app\src\main\assets\public"
robocopy "public" "platform-android\android\app\src\main\assets\public" /MIR /NFL /NDL /NJH /NJS /NP >nul
copy /y "capacitor.config.json" "platform-android\android\app\src\main\assets\capacitor.config.json" >nul
if errorlevel 8 (
    echo [build-apk] web asset copy failed, aborting
    exit /b 1
)

echo [build-apk] gradle assembleDebug ...
cd platform-android\android
call gradlew.bat assembleDebug --no-daemon > ..\..\.tmp-gradle.log 2>&1
echo GRADLE_EXIT=%errorlevel%
cd ..\..

powershell -NoProfile -Command "Get-Content '.tmp-gradle.log' -Tail 15 | ForEach-Object { '    ' + $_ }"

if not exist "platform-android\android\app\build\outputs\apk\debug\app-debug.apk" (
    echo [build-apk] app-debug.apk not found, build failed
    exit /b 1
)

if not exist "D:\SDK\APK" mkdir "D:\SDK\APK"
copy /y "android\app\build\outputs\apk\debug\app-debug.apk" "D:\SDK\APK\MusicHolo.apk" >nul
if errorlevel 1 (
    echo [build-apk] copy to D:\SDK\APK failed (drive missing?)
    exit /b 1
)

echo [build-apk] done:
powershell -NoProfile -Command "$f = Get-Item 'D:\SDK\APK\MusicHolo.apk'; '    ' + $f.FullName + '  ' + ('{0:N2} MB' -f ($f.Length/1MB))"
exit /b 0

REM ---------------------------------------------------------------------------
REM :probe_jdk <dir> -- sets HOLO_JDK when <dir> holds a java capable of 21+.
REM Reads release file (no JVM spawn needed, so it also works for a bare JRE).
REM ---------------------------------------------------------------------------
:probe_jdk
if "%~1"=="" goto :eof
if defined HOLO_JDK goto :eof
if not exist "%~1\bin\java.exe" goto :eof
set "HOLO_REL=%~1\release"
if not exist "%HOLO_REL%" (
    REM no release file: accept anyway, java will complain if it is too old
    set "HOLO_JDK=%~1"
    goto :eof
)
for /f "tokens=2 delims==" %%V in ('findstr /b /c:"JAVA_VERSION=" "%HOLO_REL%"') do set "HOLO_VER=%%~V"
for /f "tokens=1 delims=." %%M in ("%HOLO_VER%") do set "HOLO_MAJOR=%%M"
if not defined HOLO_MAJOR goto :eof
if %HOLO_MAJOR% GEQ 21 set "HOLO_JDK=%~1"
goto :eof
