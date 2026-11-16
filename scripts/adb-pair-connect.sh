#!/usr/bin/env bash
# 一次性无线调试配对 + 连接 + CDP 隧道
# 用法: bash scripts/adb-pair-connect.sh <host:pairPort> <pairCode> [cdpPort]
set -u
ADB="D:/SDK/APK/platform-tools/adb.exe"
HOSTPORT="${1:?需要 host:pairPort}"
CODE="${2:?需要配对码}"
CDP_PORT="${3:-9222}"

echo "== 1) pair $HOSTPORT =="
"$ADB" pair "$HOSTPORT" "$CODE" 2>&1

echo "== 2) mdns services =="
"$ADB" mdns services 2>&1 | head -20

ADDR=""
while IFS= read -r line; do
  case "$line" in
    *_adb-tls-connect*) ADDR="${line##* }" ;;
  esac
done < <("$ADB" mdns services 2>/dev/null)

if [ -z "$ADDR" ]; then
  echo "mDNS 未发现 _adb-tls-connect，改用已知端口探测"
  ADDR=""
fi

echo "== 3) connect =="
CONNECT_TARGET="$ADDR"
if [ -z "$CONNECT_TARGET" ]; then
  # 配对端口通常不同于连接端口，这里从 mdns 拿不到就试配对端口本身
  CONNECT_TARGET="$HOSTPORT"
fi
"$ADB" connect "$CONNECT_TARGET" 2>&1

echo "== 4) devices =="
"$ADB" devices -l 2>&1
