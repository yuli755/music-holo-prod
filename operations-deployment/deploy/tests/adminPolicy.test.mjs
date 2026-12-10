import assert from "node:assert/strict";
import { test } from "node:test";
import { register } from "node:module";
register(new URL("./aliasHooks.mjs", import.meta.url));

const { canPerform } = await import("../../../src/lib/adminPolicy.ts");

const admin = { id: 1, isAdmin: true };
const normal = { id: 9, isAdmin: false };
const target = (over = {}) => ({ id: 9, isAdmin: false, status: "active", ...over });
const ctx = { activeAdminCount: 2 };

test("非管理员一律拒绝", () => {
  const outcome = canPerform(normal, target(), "disable", ctx);
  assert.equal(outcome.ok, false);
  assert.match(outcome.reason, /管理员权限/);
});

test("管理员不能禁用、降权或删除自己", () => {
  const self = { id: 1, isAdmin: true, status: "active" };
  for (const action of ["disable", "demote", "delete"]) {
    const outcome = canPerform(admin, self, action, { activeAdminCount: 2 });
    assert.equal(outcome.ok, false, action);
    assert.match(outcome.reason, /自己/);
  }
});

test("最后一个可用管理员不能被禁用、降权或删除", () => {
  const otherAdmin = { id: 2, isAdmin: true, status: "active" };
  for (const action of ["disable", "demote", "delete"]) {
    const outcome = canPerform(admin, otherAdmin, action, { activeAdminCount: 1 });
    assert.equal(outcome.ok, false, action);
    assert.match(outcome.reason, /至少保留一个/);
  }
});

test("有第二个管理员时允许禁用其他管理员", () => {
  const otherAdmin = { id: 2, isAdmin: true, status: "active" };
  assert.equal(canPerform(admin, otherAdmin, "disable", { activeAdminCount: 2 }).ok, true);
});

test("禁用要求当前为启用状态，启用要求当前为禁用状态", () => {
  assert.equal(canPerform(admin, target(), "disable", ctx).ok, true);
  const disableAgain = canPerform(admin, target({ status: "disabled" }), "disable", ctx);
  assert.equal(disableAgain.ok, false);
  assert.match(disableAgain.reason, /启用状态/);
  assert.equal(canPerform(admin, target({ status: "disabled" }), "enable", ctx).ok, true);
  const enableAgain = canPerform(admin, target(), "enable", ctx);
  assert.equal(enableAgain.ok, false);
  assert.match(enableAgain.reason, /禁用状态/);
});

test("提权与降权要求角色匹配", () => {
  assert.equal(canPerform(admin, target(), "promote", ctx).ok, true);
  const promoteAgain = canPerform(admin, target({ isAdmin: true }), "promote", ctx);
  assert.equal(promoteAgain.ok, false);
  assert.match(promoteAgain.reason, /已经是管理员/);
  assert.equal(canPerform(admin, target({ isAdmin: true }), "demote", ctx).ok, true);
  const demoteNormal = canPerform(admin, target(), "demote", ctx);
  assert.equal(demoteNormal.ok, false);
  assert.match(demoteNormal.reason, /不是管理员/);
});

test("改密、强制下线与生成重置链接对普通账号放行", () => {
  for (const action of ["setPassword", "forceLogout", "createResetLink"]) {
    assert.equal(canPerform(admin, target(), action, ctx).ok, true, action);
  }
});
