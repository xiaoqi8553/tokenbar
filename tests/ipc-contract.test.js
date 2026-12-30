"use strict";

/**
 * IPC 契约锁死（V6.3 移除废弃托盘小窗 popover 后仅保留完整看板契约）。
 * 把 preload 白名单与 core/ipc/** 逐字比对，任何漂移都会 fail。
 */

const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { test } = require("node:test");

const root = path.resolve(__dirname, "..");
const read = rel => fs.readFileSync(path.join(root, rel), "utf8");

function channels(source, api, method) {
  const re = new RegExp(api + "\\." + method + "\\(\\s*[\"']([^\"']+)[\"']", "g");
  return [...source.matchAll(re)].map(match => match[1]);
}

function methods(source) {
  return [...source.matchAll(/^ {2}([A-Za-z_$][\w$]*)\s*[:(]/gm)].map(match => match[1]);
}

const dashboardPreload = read("desktop/dashboard-preload.cjs");
const ipcFileSources = [
  read("desktop/core/ipc/dashboard.cjs"),
  read("desktop/core/ipc/auth.cjs")
];
const ipcSources = ipcFileSources.join("\n");

const mainInvokes = new Set(ipcFileSources.flatMap(src => channels(src, "ctx.ipcMain", "handle")));
const mainEvents = new Set(ipcFileSources.flatMap(src => channels(src, "ctx.ipcMain", "on")));

const DASHBOARD_INVOKE = [
  "dashboard:get-detail", "dashboard:refresh", "dashboard:status", "dashboard:meta",
  "dashboard:workbuddy-detail", "dashboard:workbuddy-refresh", "dashboard:open-workbuddy",
  "dashboard:antigravity-detail", "dashboard:antigravity-refresh", "dashboard:open-antigravity",
  "dashboard:open-sessions", "dashboard:open-external",
  "ablesci:list", "ablesci:add", "ablesci:remove", "ablesci:sign", "ablesci:open-site",
  "codex-auth:list", "codex-auth:fetch", "codex-auth:active",
  "codex-auth:device-start", "codex-auth:device-poll", "codex-auth:device-status",
  "codex-auth:device-cancel", "codex-auth:hide", "codex-auth:unhide",
  "antigravity-auth:list", "antigravity-auth:fetch", "antigravity-auth:active",
  "antigravity-auth:add-start", "antigravity-auth:add-poll", "antigravity-auth:add-cancel",
  "antigravity-auth:add-token", "antigravity-auth:remove"
];
const DASHBOARD_METHODS = [
  "getDetail", "refresh", "getStatus", "getMeta", "workbuddyDetail", "workbuddyRefresh",
  "openWorkBuddy", "antigravityDetail", "antigravityRefresh", "openAntigravity",
  "onProgress", "onStatus", "openSessions", "openExternal",
  "ablesciList", "ablesciAdd", "ablesciRemove", "ablesciSign", "ablesciOpenSite",
  "codexAuthList", "codexAuthFetch", "codexAuthActive", "codexAuthDeviceStart",
  "codexAuthDevicePoll", "codexAuthDeviceStatus", "codexAuthDeviceCancel",
  "codexAuthHide", "codexAuthUnhide",
  "antigravityAuthList", "antigravityAuthFetch", "antigravityAuthActive",
  "antigravityAuthAddStart", "antigravityAuthAddPoll", "antigravityAuthAddCancel",
  "antigravityAuthAddToken", "antigravityAuthRemove"
];

test("dashboard-preload 白名单逐字锁死：36 个方法、34 个 invoke channel", () => {
  const names = methods(dashboardPreload);
  assert.ok(names.length >= 22, `window.dashboard 方法数 ${names.length} < 22`);
  assert.deepEqual([...names].sort(), [...DASHBOARD_METHODS].sort());

  const invokes = channels(dashboardPreload, "ipcRenderer", "invoke");
  assert.deepEqual([...invokes].sort(), [...DASHBOARD_INVOKE].sort());
  assert.deepEqual([...new Set(channels(dashboardPreload, "ipcRenderer", "on"))].sort(),
    ["dashboard:progress", "dashboard:status"]);

  assert.equal((dashboardPreload.match(/removeListener\(/g) || []).length, 2);
  assert.equal((dashboardPreload.match(/contextBridge\.exposeInMainWorld\("dashboard"/g) || []).length, 1);
});

test("双向契约：渲染侧每个 invoke channel 都有主进程 handler", () => {
  const renderInvokes = new Set(channels(dashboardPreload, "ipcRenderer", "invoke"));
  const orphan = [...renderInvokes].filter(channel => !mainInvokes.has(channel)).sort();
  assert.deepEqual(orphan, [], "preload 暴露了但 core/ipc/** 没有 handler：" + orphan.join(", "));

  const renderEvents = new Set([
    ...channels(dashboardPreload, "ipcRenderer", "on"),
    ...channels(dashboardPreload, "ipcRenderer", "send")
  ]);
  const pushSources = fs.readdirSync(path.join(root, "desktop/core"))
    .filter(name => name.endsWith(".cjs"))
    .map(name => read(path.join("desktop/core", name)))
    .join("\n") + ipcSources;
  const pushOnly = new Set(["dashboard:progress", "dashboard:status"]);
  const missingEvent = [...renderEvents].filter(channel =>
    !mainEvents.has(channel) &&
    !(pushOnly.has(channel) && pushSources.includes('webContents.send("' + channel + '"'))
  ).sort();
  assert.deepEqual(missingEvent, [], "渲染侧订阅的事件主进程没有来源：" + missingEvent.join(", "));

  const extra = [...mainInvokes].filter(channel => !renderInvokes.has(channel)).sort();
  assert.deepEqual(extra, [], "主进程存在无人调用的 handler：" + extra.join(", "));
});

test("已删除的旧版通道与小窗不得复活（openLegacy / openPricing / popover）", () => {
  const production = [dashboardPreload, ...ipcSources].join("\n");
  for (const dead of ["openLegacy", "openPricing", "legacy-dashboard", "open-legacy", "popover:"]) {
    assert.equal(production.includes(dead), false, `已删除通道 ${dead} 不应出现在生产代码`);
  }
  const main = read("desktop/main.cjs");
  assert.equal(/ipcMain\.handle\(/.test(main), false);
  for (const name of ["installDashboardIpc", "installAuthIpc"]) {
    assert.ok(main.includes(name), `main.cjs 门面应安装 ${name}`);
  }
  assert.equal(fs.existsSync(path.join(root, "desktop/popover.html")), false);
  assert.equal(fs.existsSync(path.join(root, "desktop/preload.cjs")), false);
  assert.equal(fs.existsSync(path.join(root, "desktop/core/ipc/popover.cjs")), false);
});

test("建窗安全配置逐字存在：contextIsolation/nodeIntegration/sandbox/webSecurity", () => {
  const windows = read("desktop/core/windows.cjs");
  for (const snippet of [
    "contextIsolation: true",
    "nodeIntegration: false",
    "sandbox: true",
    "webSecurity: true"
  ]) {
    assert.ok(windows.includes(snippet), `windows.cjs 缺少 ${snippet}`);
  }
  assert.equal(/nodeIntegration:\s*true/.test(windows), false);
  assert.equal(/sandbox:\s*false/.test(windows), false);
  assert.equal(/contextIsolation:\s*false/.test(windows), false);
});
