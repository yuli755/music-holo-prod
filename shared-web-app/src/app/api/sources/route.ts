import { NextResponse } from "next/server";
import { eq, ne } from "drizzle-orm";
import { db } from "@/db";
import { customSources } from "@/db/schema";
import { checkAdmin } from "@/lib/adminAuth";
import { BUILTIN_LX_SOURCE_CODE, BUILTIN_LX_SOURCE_NAME } from "@/lib/defaultScripts";
import { isLxScript, loadLxScript } from "@/lib/lxRuntime";
import { parseScriptMeta } from "@/lib/scriptMeta";
import { ALL_PLATFORM_IDS, LX_KEY_TO_PLATFORM } from "@/lib/platforms";

const MAX_BYTES = 512 * 1024;

const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * 校验并描述脚本：LX 脚本会真正执行一次初始化（等待 inited），
 * 从而得到其声明的源与可用平台；失败则直接拒绝入库。
 */
async function describeScript(code: string) {
  const meta = parseScriptMeta(code);
  if (!isLxScript(code)) {
    return { meta, platforms: [...ALL_PLATFORM_IDS], sourceNames: ["旧版 resolveMusic 脚本"] };
  }
  const loaded = await loadLxScript(code);
  const platforms = Object.keys(loaded.sources)
    .map((k) => LX_KEY_TO_PLATFORM[k] ?? (k === "qs" ? "qs" : undefined))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));
  if (!platforms.length) {
    throw new Error("该脚本未声明任何在线平台音源（wy / tx / kg / kw / mg）");
  }
  return {
    meta: { ...meta, name: loaded.meta.name || meta.name },
    platforms,
    sourceNames: Object.values(loaded.sources).map((s) => s.name),
  };
}

/**
 * 确保内置 LX 源存在且为最新版本。
 * 按 is_builtin 标记匹配（而非名称），使内置脚本升级时能自动同步到数据库。
 */
async function ensureBuiltin() {
  const [builtin] = await db
    .select()
    .from(customSources)
    .where(eq(customSources.isBuiltin, true))
    .limit(1);

  if (builtin) {
    // 代码有更新则同步（内置源随宿主版本演进）
    if (builtin.code !== BUILTIN_LX_SOURCE_CODE || builtin.name !== BUILTIN_LX_SOURCE_NAME) {
      await db
        .update(customSources)
        .set({
          name: BUILTIN_LX_SOURCE_NAME,
          code: BUILTIN_LX_SOURCE_CODE,
          version: "3.0.0",
          description:
            "网易云官方 enhance + 星海公开聚合 + GD 公开聚合三通道降级，覆盖免费与 VIP 曲目",
          supportedPlatforms: ["netease"],
          updatedAt: new Date(),
        })
        .where(eq(customSources.id, builtin.id));
    }
    return;
  }

  await db.update(customSources).set({ enabled: false });
  await db.insert(customSources).values({
    name: BUILTIN_LX_SOURCE_NAME,
    version: "3.0.0",
    author: "Music Holo",
    description:
      "网易云官方 enhance + 星海公开聚合 + GD 公开聚合三通道降级，覆盖免费与 VIP 曲目",
    code: BUILTIN_LX_SOURCE_CODE,
    enabled: true,
    isBuiltin: true,
    supportedPlatforms: ["netease"],
  });
}

export async function GET() {
  try {
    await ensureBuiltin();
    const list = await db.select().from(customSources).orderBy(customSources.id);
    return NextResponse.json({ success: true, data: list });
  } catch (error) {
    return NextResponse.json({ success: false, error: errorMessage(error) }, { status: 500 });
  }
}

export async function POST(request: Request) {
  // 音源脚本会在服务端执行（vm 非安全边界），写入必须过管理员鉴权
  const denied = await checkAdmin(request);
  if (denied) return denied;
  try {
    const body = await request.json();
    const code = String(body?.code ?? "");
    if (!code.trim()) {
      return NextResponse.json({ success: false, error: "脚本内容不能为空" }, { status: 400 });
    }
    if (Buffer.byteLength(code) > MAX_BYTES) {
      return NextResponse.json({ success: false, error: "脚本体积超过 512KB 限制" }, { status: 413 });
    }

    let desc;
    try {
      desc = await describeScript(code);
    } catch (e) {
      return NextResponse.json(
        { success: false, error: `脚本校验失败：${errorMessage(e)}` },
        { status: 422 }
      );
    }

    const [row] = await db
      .insert(customSources)
      .values({
        name: (body?.name && String(body.name).trim()) || desc.meta.name,
        version: desc.meta.version,
        author: desc.meta.author || "未知作者",
        description: desc.meta.description || body?.description || "",
        code,
        enabled: true,
        supportedPlatforms: desc.platforms,
        isBuiltin: false,
      })
      .returning();

    // 新导入的源自动设为生效，其余源取消启用（同一时间只有一个生效音源）
    await db.update(customSources).set({ enabled: false }).where(ne(customSources.id, row.id));

    return NextResponse.json({
      success: true,
      data: row,
      info: { platforms: desc.platforms, sourceNames: desc.sourceNames },
    });
  } catch (error) {
    return NextResponse.json({ success: false, error: errorMessage(error) }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const denied = await checkAdmin(request);
  if (denied) return denied;
  try {
    const body = await request.json();
    const { id, enabled, code, name, description } = body ?? {};
    if (!id) {
      return NextResponse.json({ success: false, error: "缺少音源 ID" }, { status: 400 });
    }

    const updateData: Record<string, unknown> = { updatedAt: new Date() };
    if (typeof code === "string") {
      try {
        const desc = await describeScript(code);
        updateData.code = code;
        updateData.version = desc.meta.version;
        updateData.supportedPlatforms = desc.platforms;
      } catch (e) {
        return NextResponse.json(
          { success: false, error: `脚本校验失败：${errorMessage(e)}` },
          { status: 422 }
        );
      }
    }
    if (typeof name === "string" && name.trim()) updateData.name = name.trim();
    if (typeof description === "string") updateData.description = description;
    if (typeof enabled === "boolean") updateData.enabled = enabled;

    const [row] = await db
      .update(customSources)
      .set(updateData)
      .where(eq(customSources.id, Number(id)))
      .returning();
    if (!row) {
      return NextResponse.json({ success: false, error: "音源不存在" }, { status: 404 });
    }

    if (enabled === true) {
      await db.update(customSources).set({ enabled: false }).where(ne(customSources.id, row.id));
    }
    return NextResponse.json({ success: true, data: row });
  } catch (error) {
    return NextResponse.json({ success: false, error: errorMessage(error) }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const denied = await checkAdmin(request);
  if (denied) return denied;
  try {
    const { searchParams } = new URL(request.url);
    const id = parseInt(searchParams.get("id") || "", 10);
    if (!id) {
      return NextResponse.json({ success: false, error: "缺少 ID" }, { status: 400 });
    }

    const [target] = await db.select().from(customSources).where(eq(customSources.id, id)).limit(1);
    if (!target) {
      return NextResponse.json({ success: false, error: "音源不存在" }, { status: 404 });
    }
    if (target.isBuiltin) {
      return NextResponse.json({ success: false, error: "内置音源不可删除" }, { status: 403 });
    }

    await db.delete(customSources).where(eq(customSources.id, id));

    // 若删除的是生效源，则回退到内置源（按 is_builtin 标记查找）
    if (target.enabled) {
      const [builtin] = await db
        .select({ id: customSources.id })
        .from(customSources)
        .where(eq(customSources.isBuiltin, true))
        .limit(1);
      if (builtin) {
        await db.update(customSources).set({ enabled: true }).where(eq(customSources.id, builtin.id));
      }
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ success: false, error: errorMessage(error) }, { status: 500 });
  }
}
