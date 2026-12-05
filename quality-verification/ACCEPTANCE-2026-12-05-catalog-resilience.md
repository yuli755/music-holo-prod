# 采集与解析韧性 · 真机验收记录

日期：2026-12-05
设备：Redmi K40S（`22021211RC` / `munch`）· Android 14
应用：`com.musicholo.app` versionCode 1 · versionName 1.0
产物：`MusicHolo-03ee29ef-3f794338bc1f-debug.apk`
SHA-256：`3f794338bc1fe7792bcb339406c7bc3e7a8182cb9ed7177974be5eec7ad92c52`
连接方式：无线调试 `adb pair` + `connect`（172.20.10.2）

---

## 一、验收矩阵

| # | 项目 | 结果 | 证据 |
|---|---|---|---|
| 1 | APK 安装与启动 | 通过 | `adb install -r` Success；`am start` 正常 |
| 2 | 目录接口（CapacitorHttp 真实路径） | **通过 9/9 端点** | 见 §2 |
| 3 | 搜索（4 平台聚合） | 通过 | 关键词「李荣浩」→ 60 条，无错误横幅 |
| 4 | 干净安装可播（内置音源默认启用） | 通过 | 《恋人》播放中，媒体会话 `PLAYING`, position 0→70322ms |
| 5 | 跨平台换源（QQ → 网易云） | 通过 | QQ《老街》(ID 102069682) → 换源提示出现，进度 `00:08/05:18` |
| 6 | 离线场景 | **通过 10/10** | 见 §3 |
| 7 | 诊断账本与脱敏 | **通过 8/8** | 见 §4 |

---

## 二、真机目录矩阵（3 轮）

`node quality-verification/verify/probe-catalog-matrix.mjs device 9222 3`

| 端点 | 成功率 | 平均耗时 | 备注 |
|---|---|---|---|
| netease.search | 3/3 | 571ms | |
| netease.charts | 3/3 | 421ms | |
| netease.detail | 3/3 | 187ms | |
| qq.search.shc | 3/3 | 711ms | 主端点稳定 |
| qq.search.c | 3/3 | 4429ms | 可用但慢 5 倍 |
| kugou.search | 3/3 | 484ms | |
| kuwo.search | 3/3 | 356ms | |
| channel.xinghai | **1/3** | 8319ms | 2 次 12s 连接超时 |
| channel.gd.320 | 3/3 | 4901ms | |
| channel.gd.740 | 3/3 | 1573ms | |

### 桌面 vs 真机对比（同一探针）

| 通道 | 桌面 | 真机 | 结论 |
|---|---|---|---|
| 星海聚合 | 50% | **33%**（连接超时） | 移动网络下明显更差 |
| GD br=320 | 50%（503） | **100%** | 桌面被限流，手机正常 |
| GD br=740 | 0% | **100%** | 同上 |

**这组数据直接支撑通道健康度设计**：星海在手机上频繁超时，连续失败后会被排到队尾，
不再让每次播放都先白等 12 秒；GD 在手机上反而稳定，会自然被优先选用。

---

## 三、离线场景（CDP 网络模拟，10/10）

`node quality-verification/verify/probe-device-offline.mjs 9222`

| 断言 | 结果 |
|---|---|
| 基线在线、无离线横幅、有内容（60 行） | 通过 |
| `navigator.onLine` 变为 false | 通过 |
| 出现离线横幅 | 通过 |
| 已加载内容仍可见（不白屏，60 行保留） | 通过 |
| 离线搜索不产生「未知错误」 | 通过 |
| 离线时给出可见状态（离线横幅 + **缓存横幅** + 60 行） | 通过 |
| 恢复在线、横幅消失 | 通过 |

**关键结论**：离线状态下搜索仍返回 60 条并显示「本机缓存」提示 —— 目录持久缓存按设计生效，
用户不会再看到空白页。

> 备注：初次尝试用「关闭手机 WiFi」做离线测试，导致无线调试通道同步中断（adb 走同一网卡）。
> 后续改用 CDP `Network.emulateNetworkConditions`，不触碰真实网络。

---

## 四、诊断账本（8/8）

`node quality-verification/verify/probe-device-diagnostics.mjs 9222`

- 有真实记录，端点名/耗时/成功状态齐全；
- 不含 `vuutv` 签名参数；
- 不含 `token/key/sign/auth` 明文；
- 不含完整直链（含路径的 http(s) URL）；
- 不含账号字段。

样例（脱敏后即最终形态）：

```json
{ "t": 1796479148744, "scope": "catalog", "op": "netease.search.main", "ok": true, "ms": 440, "status": 200 }
{ "t": 1796479148745, "scope": "catalog", "op": "qq.search.shc",       "ok": true, "ms": 441, "status": 200 }
{ "t": 1796479148791, "scope": "catalog", "op": "kuwo.search.https",   "ok": true, "ms": 488, "status": 200 }
```

---

## 五、浏览器侧补充验证

离线横幅逻辑在浏览器环境中独立复验：`probe-web-offline.mjs` **6/6 通过**
（在线基线 → 断网出现横幅 → 恢复后消失），确认不是仅真机偶然成立。

---

## 六、未覆盖 / 遗留

1. **断网时队列不自动跳歌**：逻辑已由 `failureClass` 单测覆盖（15 项），
   真机未单独构造「队列多首 + 全程断网」场景，建议下轮补一次长测。
2. **网易云匿名目录不含周杰伦原唱**：真机结果与桌面一致，属平台侧限制。
3. **星海通道稳定性**：真机仅 33%，已有健康度兜底，但若长期如此建议降低其默认优先级。
