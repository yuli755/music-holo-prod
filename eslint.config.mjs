import { defineConfig, globalIgnores } from "eslint/config";
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";

export default defineConfig([
  // Keep the starter on the flat config export that actually runs under the pinned ESLint/Next toolchain.
  ...nextCoreWebVitals,
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Gradle 构建产物（含 Capacitor 注入的 native-bridge.js）：每次构建重新生成，
    // 不属于源码；lint 它们只会报出产物自身的规则定义缺失。
    "platform-android/android/app/build/**",
    "platform-android/android/build/**",
    "platform-android/android/capacitor-cordova-android-plugins/build/**",
    // 原型演示用的第三方 WebGL 库：由 design/prototype/setup-vendor.mjs 从 node_modules
    // 复制而来，本身已在 .gitignore 中。它含名为 useMultisampledRTT 的内部函数，
    // 会被 react-hooks 规则误判，不属于本仓库源码。
    "design-reference/design/prototype/vendor/**",
  ]),
]);
