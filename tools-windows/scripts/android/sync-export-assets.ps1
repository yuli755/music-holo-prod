$ErrorActionPreference = 'Stop'
# Compatibility entry: validate and sync the existing out/ export into Android assets.
# For a new APK use build-apk.bat, which first produces a fresh static export.
& node (Join-Path $PSScriptRoot 'build-apk.mjs') --sync-only
if ($LASTEXITCODE -ne 0) { throw "Static export sync failed (exit $LASTEXITCODE)" }
