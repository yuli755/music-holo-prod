import assert from "node:assert/strict";
import { test } from "node:test";
import { register } from "node:module";
register(new URL("./aliasHooks.mjs", import.meta.url));
const { toLxMusicInfo } = await import("../../../src/lib/platforms.ts");
const { loadLxScript } = await import("../../../src/lib/lxRuntime.ts");

function script(handler) {
  return `const {EVENT_NAMES,on,send}=globalThis.lx;
on(EVENT_NAMES.request,${handler});
send(EVENT_NAMES.inited,{sources:{wy:{name:'兼容回归',type:'music',actions:['musicUrl'],qualitys:['320k']}}});`;
}
const sample = (platform, nativeParams) => ({ id: "186016", platform, name: "测试歌曲", artist: "测试歌手", album: "测试专辑", duration: 269, picUrl: "", nativeParams });

test("非酷狗平台的空 hash 不得遮住有效 songmid", () => {
  for (const platform of ["netease", "qq", "kuwo", "migu"]) {
    const info = toLxMusicInfo(sample(platform, { songmid: "186016", hash: "" }));
    assert.equal(info.hash ?? info.songmid ?? info.id, "186016", platform);
  }
});

test("酷狗曲目保留真实 hash 与音质 hash", () => {
  const info = toLxMusicInfo(sample("kugou", { hash: "AABBCCDD" }), ["320k"]);
  assert.equal(info.hash, "AABBCCDD");
  assert.equal(info.types[0].hash, "AABBCCDD");
});

test("新版星海的 nullish ID 选择在真实 VM 中获得网易云 ID", async () => {
  // 与 v3.2.23 的 ID 选择逻辑一致，离线复现，不请求任何上游。
  const loaded = await loadLxScript(script(`({info})=>{
    const musicInfo=info.musicInfo;
    const id=musicInfo.hash ?? musicInfo.songmid ?? musicInfo.id;
    if(!id) throw new Error('缺少 songId');
    return 'https://example.com/'+id+'.mp3';
  }`));
  const info = toLxMusicInfo(sample("netease", { songmid: "186016" }));
  assert.equal(await loaded.invoke("wy", "musicUrl", { musicInfo: info, type: "320k" }), "https://example.com/186016.mp3");
});

test("跨 VM 的脚本异常保留原因，避免吞成无详细信息", async () => {
  const loaded = await loadLxScript(script(`()=>{throw new Error('缺少 songId：兼容性回归');}`));
  await assert.rejects(() => loaded.invoke("wy", "musicUrl", {}), /缺少 songId：兼容性回归/);
});
