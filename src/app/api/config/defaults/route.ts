import { DEFAULT_CONFIG } from "@/lib/defaultConfig";

export const dynamic = "force-dynamic";

/**
 * 默认初始化配置清单（只读）
 * ------------------------------------------------------------------
 * 对外暴露「这套系统默认应该长什么样」，供：
 *   - 部署基线核查（自动化脚本比对实际环境变量与默认值）；
 *   - 客户端初始化时兜底拉取；
 *   - 文档与排障时快速确认出厂状态。
 *
 * 安全边界：**不回传任何实际生效的密钥**。服务端默认值里的
 * adminPassword / adminToken 是「内置回退值」而非部署实例的真实取值 ——
 * 部署实例应以环境变量覆盖它们。把内置回退值暴露给前端没有额外风险
 * （它们本来就写在开源代码里），但绝不读取 process.env，避免把
 * 运维改过的真实口令泄露到浏览器。
 */
export async function GET() {
  return Response.json({
    success: true,
    data: {
      client: DEFAULT_CONFIG.client,
      floating: DEFAULT_CONFIG.floating,
      source: DEFAULT_CONFIG.source,
      // 只暴露非敏感的连接信息；口令与令牌不在此列
      server: {
        port: DEFAULT_CONFIG.server.port,
        databaseName: DEFAULT_CONFIG.server.databaseName,
        adminUsername: DEFAULT_CONFIG.server.adminUsername,
        adminDisplayName: DEFAULT_CONFIG.server.adminDisplayName,
        egressRelay: DEFAULT_CONFIG.server.egressRelay,
        egressAllowlist: DEFAULT_CONFIG.server.egressAllowlist,
      },
    },
  });
}
