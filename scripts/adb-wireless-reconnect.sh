# 无线调试自愈助手（Windows / Git Bash）
#
# 解决 MIUI 的一个坑：无线调试开关在设置里显示「开」，但息屏一段时间后
# 底层监听进程会被系统回收 —— 此时 mDNS 不广播、历史端口全部 refused，
# 电脑侧看起来就像「设备突然消失」，实际手机一直在线（ping 通）。
#
# 用法：
#   bash scripts/adb-wireless-reconnect.sh            # 守护：发现并连接，兼做隧道
#   bash scripts/adb-wireless-reconnect.sh --once     # 只查一次
#   bash scripts/adb-wireless-reconnect.sh --port 9222 # 连上后额外建 CDP 隧道
#
# 依赖：adb 在 PATH，或用 ADB 环境变量指定完整路径
#   export ADB='D:/SDK/APK/platform-tools/adb.exe'

set -u

ADB="${ADB:-D:/SDK/APK/platform-tools/adb.exe}"
ONCE=0
CDP_PORT=""
while [ $# -gt 0 ]; do
  case "$1" in
    --once) ONCE=1 ;;
    --port) shift; CDP_PORT="${1:-}" ;;
    *) echo "未知参数: $1" >&2; exit 2 ;;
  esac
  shift
done

if [ ! -x "$ADB" ] && ! command -v "$ADB" >/dev/null 2>&1; then
  echo "找不到 adb：$ADB" >&2
  exit 1
fi

echo "== 无线调试自愈 =="
echo "adb: $ADB"

# 第 1 步：mDNS 发现（无线调试开着时会广播 _adb-tls-connect）
discover() {
  "$ADB" mdns services 2>/dev/null | awk '/_adb-tls-connect/ {print $3}' | head -1
}

connect_phone() {
  local addr
  addr="$(discover)"
  if [ -z "$addr" ]; then
    return 1
  fi
  echo "发现设备: $addr"
  "$ADB" connect "$addr" || return 1
  return 0
}

# 隧道：调试套接字 ID 就是应用 PID
setup_tunnel() {
  local port="$1"
  local serial pid sock
  serial="$("$ADB" devices | awk '/\sdevice$/ {print $1; exit}')"
  [ -z "$serial" ] && { echo "没有在线设备，跳过隧道"; return 1; }
  pid="$("$ADB" -s "$serial" shell pidof com.musicholo.app 2>/dev/null | tr -d '\r\n ')"
  [ -z "$pid" ] && { echo "应用未运行（com.musicholo.app），跳过隧道"; return 1; }
  sock="webview_devtools_remote_$pid"
  "$ADB" -s "$serial" forward "tcp:$port" "localabstract:$sock" || return 1
  echo "CDP 隧道: 127.0.0.1:$port -> $sock (serial=$serial)"
  echo "  注意：无线调试一掉线，forward 立即失效，需重跑本脚本。"
  return 0
}

if [ "$ONCE" = "1" ]; then
  if connect_phone; then
    "$ADB" devices -l
    [ -n "$CDP_PORT" ] && setup_tunnel "$CDP_PORT"
  else
    echo "未发现设备。请在手机上把「开发者选项 → 无线调试」开关拨一下（关→开）。"
    exit 1
  fi
  exit 0
fi

echo "守护中：每 5 秒查一次 mDNS，发现即连接。Ctrl+C 退出。"
while true; do
  if connect_phone; then
    "$ADB" devices -l
    [ -n "$CDP_PORT" ] && setup_tunnel "$CDP_PORT"
    echo "已连接。退出守护（如需重连请重跑脚本）。"
    break
  fi
  sleep 5
done
