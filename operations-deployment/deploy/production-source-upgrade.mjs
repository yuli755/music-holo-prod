import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const BASE = "http://127.0.0.1:3001";
const URL = "https://yy.kxwa.top/lx/xinghai-music-sourcev3.2.23.js";
const BACKUP = path.resolve("../music-aggregator-backups/2026-12-08-source-upgrade");
const inspect = JSON.parse(execFileSync("docker", ["inspect", "music-aggregator-app"], { encoding: "utf8" }))[0];
const env = Object.fromEntries(inspect.Config.Env.map((entry) => {
  const index = entry.indexOf("=");
  return [entry.slice(0, index), entry.slice(index + 1)];
}));
assert(env.ADMIN_TOKEN, "生产 ADMIN_TOKEN 未配置");
const headers = { "content-type": "application/json", "x-admin-token": env.ADMIN_TOKEN };
const hash = (value) => createHash("sha256").update(value).digest("hex");
async function api(route, method = "GET", body) {
  const response = await fetch(BASE + route, {
    method, headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(45000),
  });
  const json = await response.json();
  assert(response.ok && json.success, `${method} ${route}: HTTP ${response.status} ${json.error || "响应失败"}`);
  return json;
}
const mode = process.argv[2];
if (mode === "snapshot") {
  mkdirSync(BACKUP, { recursive: true });
  const dump = execFileSync("docker", ["exec", "music-aggregator-db", "pg_dump", "-U", "postgres", "-d", "music_holo"], { maxBuffer: 100 * 1024 * 1024 });
  assert(dump.length > 10000, "数据库备份过小");
  writeFileSync(path.join(BACKUP, "music_holo.sql"), dump);
  const sources = (await api("/api/sources")).data;
  writeFileSync(path.join(BACKUP, "sources-before.json"), JSON.stringify(sources, null, 2));
  writeFileSync(path.join(BACKUP, "snapshot.json"), JSON.stringify({ image: inspect.Image, created: inspect.Created, dumpBytes: dump.length, dumpSha256: hash(dump), sources: sources.map(({ id, name, version, enabled }) => ({ id, name, version, enabled })) }, null, 2));
  execFileSync("docker", ["image", "tag", inspect.Image, "music-aggregator-app:rollback-20261208"]);
  console.log(JSON.stringify({ backup: BACKUP, databaseBytes: dump.length, sourceIds: sources.map((source) => source.id), rollbackImage: "music-aggregator-app:rollback-20261208" }));
} else if (mode === "upgrade") {
  const remote = await api("/api/sources/import", "POST", { url: URL });
  assert.match(remote.meta.version, /3\.2\.23/);
  assert.match(remote.code, /primary:\s*'yy\.kxwa\.top'/);
  const local = readFileSync("artifacts/xinghai-music-sourcev3.2.23.js", "utf8");
  assert.equal(hash(remote.code), hash(local), "容器下载内容与已检查脚本不一致");
  const previous = (await api("/api/sources")).data;
  const targets = previous.filter((source) => !source.isBuiltin && /xinghai|星海|XingHaiMusicSource/i.test(source.name + "\n" + source.code));
  assert.equal(targets.length, 1, "需唯一定位现有星海音源以避免重复记录");
  const updated = (await api("/api/sources", "PUT", { id: targets[0].id, code: remote.code, name: remote.meta.name, description: remote.meta.description, enabled: true })).data;
  const current = (await api("/api/sources")).data;
  assert.equal(current.filter((source) => source.enabled).length, 1);
  assert.equal(current.find((source) => source.enabled).id, updated.id);
  assert.equal(current.find((source) => source.id === updated.id).code, remote.code);
  const result = { id: updated.id, name: updated.name, version: updated.version, enabled: updated.enabled, supportedPlatforms: updated.supportedPlatforms, scriptSha256: hash(remote.code), sourceIds: current.map((source) => source.id) };
  writeFileSync("artifacts/production-source-upgrade.json", JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
} else if (mode === "verify-crud") {
  const before = (await api("/api/sources")).data;
  const active = before.find((source) => source.enabled);
  assert(active, "没有当前音源");
  let temporaryId;
  try {
    const code = `/**\n * @name CRUD 临时验证\n * @version 1.0.0\n */
const {EVENT_NAMES,on,send}=globalThis.lx;
on(EVENT_NAMES.request,()=>Promise.resolve('https://example.com/test.mp3'));
send(EVENT_NAMES.inited,{sources:{wy:{name:'临时验证',type:'music',actions:['musicUrl'],qualitys:['128k']}}});`;
    const created = (await api("/api/sources", "POST", { name: "__production_crud_probe__", code })).data;
    temporaryId = created.id;
    await api("/api/sources", "PUT", { id: active.id, enabled: true });
    const edited = (await api("/api/sources", "PUT", { id: temporaryId, name: "__production_crud_probe_edited__", code: code + "\n// roundtrip edit" })).data;
    assert.equal(edited.name, "__production_crud_probe_edited__");
    assert.match(edited.code, /roundtrip edit/);
    const roundtrip = (await api("/api/sources")).data.find((source) => source.id === temporaryId);
    assert.equal(roundtrip.code, edited.code);
    await api(`/api/sources?id=${temporaryId}`, "DELETE");
    temporaryId = undefined;
    const after = (await api("/api/sources")).data;
    assert.deepEqual(after.map((source) => source.id), before.map((source) => source.id));
    assert.equal(after.find((source) => source.enabled).id, active.id);
    const response = await fetch(BASE + `/api/sources?id=${before.find((source) => source.isBuiltin).id}`, { method: "DELETE", headers });
    assert.equal(response.status, 403);
    console.log("PASS 生产 API 新增、编辑、回读、删除；内置源删除拒绝 403；原记录与激活源保持正确");
  } finally {
    if (temporaryId) await api(`/api/sources?id=${temporaryId}`, "DELETE");
    await api("/api/sources", "PUT", { id: active.id, enabled: true });
  }
} else {
  throw new Error("用法：snapshot | upgrade | verify-crud");
}
