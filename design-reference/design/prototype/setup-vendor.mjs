/**
 * 把 three.js 从 node_modules 复制到原型目录，让 3D 原型页面可以独立打开。
 *
 * 为什么不在仓库里直接存一份：那是 2MB 的依赖副本，会和 package.json
 * 的版本脱节。改成这个脚本后，任何时候都能按当前依赖重新生成。
 *
 * 用法：node design-reference/design/prototype/setup-vendor.mjs
 */
import { cpSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..", "..");
const three = join(repoRoot, "node_modules", "three");

if (!existsSync(three)) {
  console.error("未找到 node_modules/three，请先在仓库根目录执行 pnpm install");
  process.exit(1);
}

const vendor = join(here, "vendor");
mkdirSync(join(vendor, "addons", "postprocessing"), { recursive: true });
mkdirSync(join(vendor, "addons", "shaders"), { recursive: true });

cpSync(join(three, "build", "three.module.js"), join(vendor, "three.module.js"));
cpSync(join(three, "build", "three.core.js"), join(vendor, "three.core.js"));

for (const name of ["EffectComposer", "RenderPass", "UnrealBloomPass", "ShaderPass", "MaskPass", "Pass"]) {
  cpSync(
    join(three, "examples", "jsm", "postprocessing", `${name}.js`),
    join(vendor, "addons", "postprocessing", `${name}.js`)
  );
}
for (const name of ["CopyShader", "LuminosityHighPassShader"]) {
  cpSync(
    join(three, "examples", "jsm", "shaders", `${name}.js`),
    join(vendor, "addons", "shaders", `${name}.js`)
  );
}

console.log("vendor 已就绪：", vendor);
