"use strict";

/**
 * V5.1 侧边栏「账号额度」面板契约：
 * 1) 产物里必须存在三层结构（Agent → 账号 → 额度窗口）与倒计时节点；
 * 2) 倒计时 / 剩余比例 / 配色 / 标签压缩是纯函数，直接抠出来真跑；
 * 3) 旧的「两条总量微缩条」必须零残留，避免两套渲染并存。
 */

const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { test } = require("node:test");

const dashboard = fs.readFileSync(
  path.join(__dirname, "..", "desktop", "dashboard.html"),
  "utf8"
);

/** 从产物里抠出整个函数声明并去掉两层缩进 */
function grab(name) {
  const re = new RegExp("(?:^|\\n)(  function " + name + "\\([\\s\\S]*?\\n  \\}\\n)");
  const match = dashboard.match(re);
  assert.ok(match, "dashboard.html 里应存在函数 " + name);
  return match[1]
    .split("\n")
    .map(line => (line.startsWith("  ") ? line.slice(2) : line))
    .join("\n");
}

function loadQuotaHelpers() {
  const names = ["quotaRemaining", "quotaTone", "shortQuotaLabel", "quotaRowsFor", "fmtEta"];
  const source = names.map(grab).join("\n");
  return new Function(
    source + "\nreturn { " + names.join(", ") + " };"
  )();
}

const helpers = loadQuotaHelpers();

test("侧边栏额度面板结构：Agent 分组 + 账号卡 + 倒计时节点", () => {
  assert.ok(dashboard.includes('id="quota-board"'), "额度面板容器必须存在");
  assert.ok(dashboard.includes('id="qb-body"'), "额度面板滚动区必须存在");
  assert.ok(dashboard.includes('id="qb-refresh"'), "顶部刷新按钮必须存在");
  assert.ok(dashboard.includes("data-qb-toggle"), "Agent 分组应可折叠");
  assert.ok(dashboard.includes("data-qb-fetch"), "无缓存额度的账号应可点击查询");
  assert.ok(dashboard.includes("qb-row"), "额度窗口行必须存在");
  assert.ok(dashboard.includes("qb-eta-t"), "倒计时文本节点必须存在");
  assert.ok(dashboard.includes("data-reset-at"), "倒计时依赖重置时刻属性");
  assert.equal(dashboard.includes("qb-models"), false, "账号下方的今日模型用量已移除，避免与顶部总量卡重复");
  assert.equal(dashboard.includes("todayModelUsage"), false, "今日用量渲染逻辑应一并删除");
});

test("旧版两条微缩额度条零残留", () => {
  assert.equal(dashboard.includes('id="sidebar-quotas"'), false);
  assert.equal(dashboard.includes("sq-row"), false);
  assert.equal(dashboard.includes("sq-bar"), false);
});

test("fmtEta：天 / 时 / 分三档，过期与缺失各有说法", () => {
  const now = Date.UTC(2026, 11, 5, 2, 0, 0);
  const at = seconds => Math.floor(now / 1000) + seconds;
  assert.equal(helpers.fmtEta(at(3 * 3600 + 52 * 60), now), "3h 52m");
  assert.equal(helpers.fmtEta(at(5 * 86400 + 12 * 3600), now), "5d 12h");
  assert.equal(helpers.fmtEta(at(3 * 3600), now), "3h");
  assert.equal(helpers.fmtEta(at(42 * 60), now), "42m");
  assert.equal(helpers.fmtEta(at(-60), now), "已重置");
  assert.equal(helpers.fmtEta(at(20), now), "不足 1m");
  assert.equal(helpers.fmtEta(null, now), "");
  assert.equal(helpers.fmtEta(0, now), "");
});

test("quotaRemaining：缺字段按已用反推，越界夹到 0~100", () => {
  assert.equal(helpers.quotaRemaining({ usedPercent: 68 }), 32);
  assert.equal(helpers.quotaRemaining({ remainingPercent: 7.4 }), 7.4);
  assert.equal(helpers.quotaRemaining({ remainingPercent: 120 }), 100);
  assert.equal(helpers.quotaRemaining({ remainingPercent: -5 }), 0);
  assert.equal(helpers.quotaRemaining({}), null);
  assert.equal(helpers.quotaRemaining(null), null);
});

test("quotaTone：≤10% 红、≤30% 橙、其余绿", () => {
  assert.equal(helpers.quotaTone(0), "bad");
  assert.equal(helpers.quotaTone(10), "bad");
  assert.equal(helpers.quotaTone(11), "warn");
  assert.equal(helpers.quotaTone(30), "warn");
  assert.equal(helpers.quotaTone(31), "ok");
  assert.equal(helpers.quotaTone(100), "ok");
  assert.equal(helpers.quotaTone(null), "muted");
});

test("shortQuotaLabel：官方长标签压成侧边栏短标签", () => {
  assert.equal(helpers.shortQuotaLabel("5 小时"), "5h");
  assert.equal(helpers.shortQuotaLabel("每周"), "周");
  assert.equal(helpers.shortQuotaLabel("Gemini 5 小时"), "Gemini 5h");
  assert.equal(helpers.shortQuotaLabel("Gemini 每周"), "Gemini 周");
  assert.equal(helpers.shortQuotaLabel("Claude/GPT 5 小时"), "Claude 5h");
  assert.equal(helpers.shortQuotaLabel("Claude/GPT 每周"), "Claude 周");
  assert.equal(helpers.shortQuotaLabel(""), "额度");
});

test("quotaRowsFor：Codex 两档窗口带剩余与倒计时", () => {
  const rows = helpers.quotaRowsFor("codex", {
    quota: {
      session: { usedPercent: 68, resetsAt: 1765000000 },
      weekly: { usedPercent: 95, resetsAt: 1765400000 }
    }
  });
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], { label: "5h", remaining: 32, resetsAt: 1765000000, tone: "ok" });
  assert.deepEqual(rows[1], { label: "周", remaining: 5, resetsAt: 1765400000, tone: "bad" });
});

test("quotaRowsFor：Antigravity 按 order 展开每一档，标签压缩", () => {
  const rows = helpers.quotaRowsFor("antigravity", {
    quota: {
      tiers: [
        { order: 3, label: "Claude/GPT 5 小时", usedPercent: 70, resetsAt: 1765000300 },
        { order: 0, label: "Gemini 5 小时", usedPercent: 12, resetsAt: 1765000100 },
        { order: 1, label: "Gemini 每周", usedPercent: 30, resetsAt: 1765400200 }
      ]
    }
  });
  assert.deepEqual(rows.map(row => row.label), ["Gemini 5h", "Gemini 周", "Claude 5h"]);
  assert.deepEqual(rows.map(row => row.remaining), [88, 70, 30]);
  assert.deepEqual(rows.map(row => row.tone), ["ok", "ok", "warn"]);
  assert.equal(rows[0].resetsAt, 1765000100);
});

test("quotaRowsFor：没有缓存额度时返回空数组，交给查询按钮", () => {
  assert.deepEqual(helpers.quotaRowsFor("codex", { quota: null }), []);
  assert.deepEqual(helpers.quotaRowsFor("antigravity", {}), []);
});

// ---------------------------------------------------------------- V5.2 添加账号

test("添加账号入口：每个 Agent 组都有 ＋ 按钮与内嵌面板", () => {
  assert.ok(dashboard.includes('data-qb-add="'), "分组底部应有「＋ 添加账号」按钮");
  assert.ok(dashboard.includes("qb-addpanel"), "添加面板应内嵌在分组里（不另开弹窗）");
  assert.ok(dashboard.includes("data-qb-addcancel"), "面板必须能关闭");
  assert.ok(dashboard.includes("data-qb-addopen"), "浏览器打不开时应能手动重开授权页");
  assert.ok(dashboard.includes("data-qb-addtoken"), "Gemini 要有「手动粘贴令牌」兜底");
  assert.ok(dashboard.includes("data-qb-addretry"), "失败后应能原地重试");
  // 移除按钮只给自管账号（source === "tokenbar"）
  assert.ok(dashboard.includes('data-qb-del="'), "自管账号应有移除按钮");
  assert.match(dashboard, /source === "tokenbar"/, "移除按钮必须按来源判定，只读账号不给按钮");
});

test("添加账号走的是真实 IPC：Codex 设备码 + Antigravity OAuth 双链路", () => {
  for (const fn of ["codexAuthDeviceStart", "codexAuthDevicePoll", "codexAuthDeviceCancel",
    "antigravityAuthAddStart", "antigravityAuthAddPoll", "antigravityAuthAddCancel",
    "antigravityAuthAddToken", "antigravityAuthRemove"]) {
    assert.ok(dashboard.includes("." + fn), "看板应调用 " + fn);
  }
  // 轮询必须能被打断：关闭面板 / 换会话后要丢弃迟到结果
  assert.match(dashboard, /quotaAdd\.sessionId !== sessionId/, "轮询结果要按会话校验，避免串号");
});

test("添加账号样式齐全：面板 / 配对码 / 小按钮 / 移除按钮", () => {
  const css = fs.readFileSync(path.join(__dirname, "..", "desktop", "ui", "layout.css"), "utf8");
  for (const cls of [".qb-group-foot", ".qb-add ", ".qb-addpanel", ".qb-addhead", ".qb-addstatus",
    ".qb-code", ".qb-addrow", ".qb-mini", ".qb-token", ".qb-del"]) {
    assert.ok(css.includes(cls), "layout.css 缺少 " + cls);
  }
  // 移除按钮平时隐形，hover 才出现，避免侧边栏一排 ×
  assert.match(css, /\.qb-acct:hover \.qb-del \{ opacity: \.75; \}/);
});
