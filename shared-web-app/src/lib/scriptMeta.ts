// 客户端与服务端共用：解析 LX 风格脚本头部注释元信息（@name / @version / @author / @description / @homepage）
export interface LxScriptMeta {
  name: string;
  description: string;
  version: string;
  author: string;
  homepage: string;
}

// 长度限制与 LX Music 官方一致
const LIMITS = { name: 24, description: 36, version: 36, author: 56, homepage: 1024 } as const;

function readHeader(code: string): string {
  const match = code.match(/\/\*[\s\S]*?\*\//);
  return match ? match[0] : "";
}

function readTag(header: string, tag: string, max: number): string {
  const match = header.match(new RegExp(`@${tag}[ \\t]+([^\\r\\n]+)`));
  if (!match) return "";
  return match[1].replace(/\*\/\s*$/, "").trim().slice(0, max);
}

export function parseScriptMeta(code: string): LxScriptMeta {
  const header = readHeader(code);
  return {
    name: readTag(header, "name", LIMITS.name) || "未命名音源",
    description: readTag(header, "description", LIMITS.description),
    version: readTag(header, "version", LIMITS.version) || "1.0.0",
    author: readTag(header, "author", LIMITS.author),
    homepage: readTag(header, "homepage", LIMITS.homepage),
  };
}
