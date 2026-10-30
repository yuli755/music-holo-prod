/**
 * 出网通道看门狗（egress guard）
 * ==================================================================
 * 背景：docker-compose 把容器的上游请求都交给宿主机中继
 * （`deploy/net-relay.cjs`，见 docs/容器出网被代理劫持-修复说明.md）。
 * 中继在 Windows 上以普通进程运行 —— 它一旦被杀掉 / 开机没自启成功，
 * 容器里所有 fetch 都会因为「代理连不上」而失败，整个业务瘫痪。
 *
 * 这就把中继变成了单点。本模块负责把这个单点补掉：
 *
 *   · 定期 TCP 探测中继端口是否可连（30s 一次，1.5s 超时，成本可忽略）；
 *   · 中继不可达 → 删掉 process.env.HTTP(S)_PROXY：实测 Node 的
 *     --use-env-proxy 是**每次请求现读**环境变量的（见下方实测记录），
 *     所以清掉之后下一个请求立刻改走直连，不需要重启进程；
 *   · 中继恢复 → 把变量写回去，自动回到「借道宿主机」的稳定路径。
 *
 * 实测记录（node:22-alpine 容器内，NODE_OPTIONS=--use-env-proxy）：
 *   走中继      -> HTTP 200 248ms
 *   清掉env后   -> HTTP 200 107ms     ← 证实了运行期切换可行
 *
 * 注意：直连路径在「宿主机开着 TUN 代理」时会被送去境外节点而失败，
 * 所以这里的策略是**优先中继、挂了就退直连**：中继活着用最优路径，
 * 中继挂了至少还有一条能用的路，而不是 100% 卡死。
 */

import net from "node:net";

/**
 * 探测间隔与超时。
 * 间隔取 15s：中继万一挂在半路，最坏 15 秒内自动退到直连，
 * 对「正在听歌」的用户基本无感；TCP 连接探测的成本可以忽略。
 */
const PROBE_INTERVAL_MS = 15_000;
const PROBE_TIMEOUT_MS = 1_500;

type GuardState = {
  started: boolean;
  /** 当前是否处于「临时直连」兜底状态 */
  bypassed: boolean;
  /** 备份的原始代理配置，恢复时原样写回 */
  saved: { HTTP_PROXY?: string; HTTPS_PROXY?: string };
  host: string;
  port: number;
};

const state: GuardState = {
  started: false,
  bypassed: false,
  saved: {},
  host: "",
  port: 0,
};

/** 一次性 TCP 连接探测：连通即 true */
function probe(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const sock = net.connect({ host, port });
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      sock.destroy();
      resolve(ok);
    };
    sock.setTimeout(PROBE_TIMEOUT_MS);
    sock.once("connect", () => finish(true));
    sock.once("timeout", () => finish(false));
    sock.once("error", () => finish(false));
  });
}

function applyBypass(): void {
  if (state.bypassed) return;
  state.bypassed = true;
  delete process.env.HTTP_PROXY;
  delete process.env.HTTPS_PROXY;
  delete process.env.http_proxy;
  delete process.env.https_proxy;
  console.warn(
    `[egress-guard] 出网中继 ${state.host}:${state.port} 不可达 → 已临时改走直连` +
      `（若上游仍报错，请在电脑上运行 deploy\\net-relay-autostart.cmd）`
  );
}

function restoreProxy(): void {
  if (!state.bypassed) return;
  state.bypassed = false;
  if (state.saved.HTTP_PROXY) process.env.HTTP_PROXY = state.saved.HTTP_PROXY;
  if (state.saved.HTTPS_PROXY) process.env.HTTPS_PROXY = state.saved.HTTPS_PROXY;
  console.log(`[egress-guard] 出网中继已恢复 → 回到借道宿主机的出网方式`);
}

/**
 * 启动看门狗。只在「配置了 HTTP(S)_PROXY 且目标是 host.docker.internal」
 * 时启用 —— 那是本项目中继方案的特征；任何其它部署（例如直连的云服务器）
 * 下本模块完全不动，保持原语义。
 */
export function startEgressGuard(): void {
  if (state.started) return;
  state.started = true;

  const proxyUrl = process.env.HTTPS_PROXY || process.env.HTTP_PROXY;
  if (!proxyUrl) return; // 本来就没走代理：没得可守护

  let target: URL;
  try {
    target = new URL(proxyUrl);
  } catch {
    return; // 不是标准 URL（例如 socks 之类），不接管
  }

  const host = target.hostname;
  const port = Number(target.port || (target.protocol === "https:" ? 443 : 80));
  // 只认宿主机中继这一个目标，避免把用户自己的代理配置搅乱
  if (host !== "host.docker.internal") {
    console.log(`[egress-guard] 代理目标是 ${host}（非本机中继），不启用看门狗`);
    return;
  }

  state.host = host;
  state.port = port;
  state.saved = {
    HTTP_PROXY: process.env.HTTP_PROXY,
    HTTPS_PROXY: process.env.HTTPS_PROXY,
  };

  const tick = async () => {
    const ok = await probe(host, port);
    if (ok) restoreProxy();
    else applyBypass();
  };

  // unref：看门狗绝不能阻止进程退出（测试 / 热重载场景）
  const timer = setInterval(() => {
    void tick().catch(() => {
      /* 探测自身异常不影响服务 */
    });
  }, PROBE_INTERVAL_MS);
  timer.unref?.();

  // 启动时立刻探一次：开机时中继若没起来，第一秒就切直连，不等 30 秒
  void tick().catch(() => {});
  console.log(`[egress-guard] 已监听出网中继 ${host}:${port}（每 ${PROBE_INTERVAL_MS / 1000}s 探一次）`);
}
