/**
 * 默认初始化配置清单 —— 不变式测试
 *
 * 这份清单是「全新环境应该长什么样」的唯一事实来源。测试的作用是
 * 把它和真正生效的各处默认值钉在一起：任何一边被单独改动而另一边
 * 没跟上，这里立刻失败，避免「重装后拿到半新半旧的初始状态」。
 */

import {
  DEFAULT_CLIENT_CONFIG,
  DEFAULT_CONFIG,
  DEFAULT_FLOATING_CONFIG,
  DEFAULT_SERVER_CONFIG,
  DEFAULT_SOURCE_CONFIG,
  createDefaultConfig,
  serializeDefaultConfig,
} from "../../../src/lib/defaultConfig.ts";
import { DEFAULT_SETTINGS } from "../../../src/lib/settings.ts";
import { DEFAULT_FLOATING_SETTINGS } from "../../../src/lib/floatingLyric.ts";

let pass = 0;
let fail = 0;

function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) {
    pass += 1;
    console.log(`  PASS  ${name}`);
  } else {
    fail += 1;
    console.log(`  FAIL  ${name}`);
    console.log(`        期望 ${JSON.stringify(expected)}`);
    console.log(`        实际 ${JSON.stringify(actual)}`);
  }
}

console.log("清单 ↔ 运行时默认值必须一致");

// DEFAULT_SETTINGS 比清单多一个 floating 子对象，其余字段逐项比对
const { floating: _settingsFloating, ...settingsRest } = DEFAULT_SETTINGS;
check("DEFAULT_SETTINGS 与清单 client 一致", settingsRest, DEFAULT_CLIENT_CONFIG);
check("DEFAULT_SETTINGS.floating 与清单 floating 一致", DEFAULT_SETTINGS.floating, DEFAULT_FLOATING_CONFIG);
check("DEFAULT_FLOATING_SETTINGS 与清单 floating 一致", DEFAULT_FLOATING_SETTINGS, DEFAULT_FLOATING_CONFIG);

console.log("\n清单内部一致性");

check("清单 client.floating 与清单 floating 一致", DEFAULT_CONFIG.client.floating, DEFAULT_CONFIG.floating);
check("清单 server 与 DEFAULT_SERVER_CONFIG 一致", DEFAULT_CONFIG.server, DEFAULT_SERVER_CONFIG);
check("清单 source 与 DEFAULT_SOURCE_CONFIG 一致", DEFAULT_CONFIG.source, DEFAULT_SOURCE_CONFIG);

console.log("\n关键默认值（出厂状态的硬性约定）");

check("主题为深空棱镜", DEFAULT_CONFIG.client.visualTheme, "prism");
check("解析策略为智能路由", DEFAULT_CONFIG.client.strategy, "auto");
check("默认音质 atmos", DEFAULT_CONFIG.client.quality, "atmos");
check("按网络自动选音质默认开", DEFAULT_CONFIG.client.autoQuality, true);
check("自动信任音源默认开", DEFAULT_CONFIG.client.autoTrustSources, true);
check("公开直链兜底默认开", DEFAULT_CONFIG.client.publicFallback, true);
check("音量 100%", DEFAULT_CONFIG.client.volume, 1);
check("播放模式为顺序播放", DEFAULT_CONFIG.client.playMode, "order");
check("倍速 1x", DEFAULT_CONFIG.client.playbackRate, 1);
check("默认均衡器原声", DEFAULT_CONFIG.client.eqPreset, "flat");
check("舞台场景自动匹配", DEFAULT_CONFIG.client.stageScene, "auto");
check("动效档位 on", DEFAULT_CONFIG.client.motionTier, "on");
check("歌词字号特大档", DEFAULT_CONFIG.client.stageLyricSize, 3);
check("双语译文默认显示", DEFAULT_CONFIG.client.stageShowTranslation, true);
check("逐字染色默认开", DEFAULT_CONFIG.client.stageWordFlow, true);
check("逐字律动默认开", DEFAULT_CONFIG.client.stageLyricWave, true);
check("动效速度 1.4x", DEFAULT_CONFIG.client.stageAnimSpeed, 1.4);
check("无自定义舞台背景", DEFAULT_CONFIG.client.stageBgDataUrl, "");
check("自定义背景 Ken Burns 默认开", DEFAULT_CONFIG.client.stageBgMotion, true);
check("动态背景默认时光机", DEFAULT_CONFIG.client.stageBgMode, "timemachine");
check("动态背景运动方式默认呼吸", DEFAULT_CONFIG.client.stageBgPreset, "breathe");
check("动态背景运动强度默认 0.6", DEFAULT_CONFIG.client.stageBgIntensity, 0.6);
check("动态背景速度默认 1", DEFAULT_CONFIG.client.stageBgSpeed, 1);
check("动态背景光晕默认开", DEFAULT_CONFIG.client.stageBgLight, true);
check("动态背景粒子默认开", DEFAULT_CONFIG.client.stageBgParticles, true);
check("动态背景焦点默认居中", DEFAULT_CONFIG.client.stageBgFocusX, 50);
check("动态背景焦点默认居中 Y", DEFAULT_CONFIG.client.stageBgFocusY, 50);
check("暂停歌曲背景默认继续运动", DEFAULT_CONFIG.client.stageBgContinueWhenPaused, true);
check("歌词配色跟随场景", DEFAULT_CONFIG.client.stageLyricColorKey, "scene");
check("歌词形态跟随场景", DEFAULT_CONFIG.client.lyricSceneForm, true);
check("页面悬浮歌词默认关", DEFAULT_CONFIG.client.floatingLyric, false);
check("默认昵称", DEFAULT_CONFIG.client.nickname, "音乐旅人");
check("网页版无启动地址覆盖", DEFAULT_CONFIG.client.serverUrl, "");

console.log("\n浮窗默认值");

check("浮窗字号 22", DEFAULT_CONFIG.floating.fontSize, 22);
check("浮窗字体 rounded", DEFAULT_CONFIG.floating.fontFamily, "rounded");
check("浮窗配色 cyan", DEFAULT_CONFIG.floating.color, "cyan");
check("浮窗模式双行", DEFAULT_CONFIG.floating.mode, "dual");
check("长句智能换行默认开", DEFAULT_CONFIG.floating.wordWrap, true);
check("抗环境描边默认关", DEFAULT_CONFIG.floating.textStroke, false);
check("跨应用歌词默认关（需系统授权）", DEFAULT_CONFIG.floating.overlayLyric, false);
check("小窗不透明度 100", DEFAULT_CONFIG.floating.overlayAlpha, 100);
check("小窗无底衬", DEFAULT_CONFIG.floating.overlayBg, 0);
check("锁屏歌词 2 行", DEFAULT_CONFIG.floating.mediaLyricLines, 2);
check("失败自动跳过 30 秒", DEFAULT_CONFIG.floating.autoSkipSec, 30);

console.log("\n服务端默认值");

check("对外端口 3001", DEFAULT_CONFIG.server.port, 3001);
check("数据库名 music_holo", DEFAULT_CONFIG.server.databaseName, "music_holo");
check("管理员账号 admin", DEFAULT_CONFIG.server.adminUsername, "admin");
check("出网中继地址", DEFAULT_CONFIG.server.egressRelay, "host.docker.internal:8890");
check(
  "白名单含网易云官方域名",
  DEFAULT_CONFIG.server.egressAllowlist.includes("music.163.com"),
  true
);
check(
  "白名单含 QQ 图床 gtimg.cn（漏了会封面全裂）",
  DEFAULT_CONFIG.server.egressAllowlist.includes("gtimg.cn"),
  true
);
check(
  "白名单含音源脚本域名 zddyr.top（漏了音源全挂）",
  DEFAULT_CONFIG.server.egressAllowlist.includes("zddyr.top"),
  true
);

console.log("\n数据源默认值");

check("内置音源名", DEFAULT_CONFIG.source.builtinName, "Holo 多通道高可用直链源");
check("内置音源版本", DEFAULT_CONFIG.source.builtinVersion, "3.0.0");
check(
  "目录平台含四个已接入平台",
  DEFAULT_CONFIG.source.catalogPlatforms,
  ["netease", "qq", "kugou", "kuwo"]
);

console.log("\n副本隔离");

const copy = createDefaultConfig();
copy.client.visualTheme = "crimson";
copy.client.floating.fontSize = 36;
copy.server.egressAllowlist.push("evil.example");
check("改副本不影响全局默认主题", DEFAULT_CONFIG.client.visualTheme, "prism");
check("改副本不影响全局默认浮窗字号", DEFAULT_CONFIG.floating.fontSize, 22);
check("改副本不影响全局默认白名单", DEFAULT_CONFIG.server.egressAllowlist.length, 15);

console.log("\n序列化");

const round = JSON.parse(serializeDefaultConfig());
check("序列化后可完整还原清单", round, JSON.parse(JSON.stringify(DEFAULT_CONFIG)));

console.log(`\n结果: ${pass} 通过 / ${fail} 失败`);
process.exit(fail === 0 ? 0 : 1);
