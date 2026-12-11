"use strict";

/**
 * 完整看板的 preload：只暴露白名单方法，页面保持沙箱。
 * 数据全部来自主进程的 CodexStore，不经过任何 HTTP 服务。
 */

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("dashboard", {
  /** 拉取明细数据（首次会触发扫描，进度通过 onProgress 推送） */
  getDetail: () => ipcRenderer.invoke("dashboard:get-detail"),
  /** 重新扫描（增量，未变更文件会命中缓存） */
  refresh: () => ipcRenderer.invoke("dashboard:refresh"),
  /** 轻量快照：配额、今日，用于首屏先显示 */
  getStatus: () => ipcRenderer.invoke("dashboard:status"),
  /** 版本号与仓库地址：界面右上角显示版本徽标 */
  getMeta: () => ipcRenderer.invoke("dashboard:meta"),
  /** WorkBuddy 明细（第二个数据源，结构与 Codex 明细一致） */
  workbuddyDetail: () => ipcRenderer.invoke("dashboard:workbuddy-detail"),
  workbuddyRefresh: () => ipcRenderer.invoke("dashboard:workbuddy-refresh"),
  /** 打开 ~/.workbuddy/projects */
  openWorkBuddy: () => ipcRenderer.invoke("dashboard:open-workbuddy"),
  /** Antigravity 明细（第三个数据源，结构与 Codex 明细一致） */
  antigravityDetail: () => ipcRenderer.invoke("dashboard:antigravity-detail"),
  antigravityRefresh: () => ipcRenderer.invoke("dashboard:antigravity-refresh"),
  /** 打开 Antigravity brain 日志目录 */
  openAntigravity: () => ipcRenderer.invoke("dashboard:open-antigravity"),
  /** 扫描进度与状态推送 */
  onProgress: callback => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on("dashboard:progress", handler);
    return () => ipcRenderer.removeListener("dashboard:progress", handler);
  },
  onStatus: callback => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on("dashboard:status", handler);
    return () => ipcRenderer.removeListener("dashboard:status", handler);
  },
  /** 在资源管理器中打开日志目录 */
  openSessions: () => ipcRenderer.invoke("dashboard:open-sessions"),
  /** 打开周报/外部链接（仅 https） */
  openExternal: url => ipcRenderer.invoke("dashboard:open-external", url),
  /** 科研通签到（与托盘弹窗共用同一套主进程逻辑） */
  ablesciList: () => ipcRenderer.invoke("ablesci:list"),
  ablesciAdd: (email, password) => ipcRenderer.invoke("ablesci:add", email, password),
  ablesciRemove: id => ipcRenderer.invoke("ablesci:remove", id),
  ablesciSign: () => ipcRenderer.invoke("ablesci:sign"),
  ablesciOpenSite: () => ipcRenderer.invoke("ablesci:open-site"),
  /** 实时额度：复用本机 Codex 授权（只读本地 auth.json + 官方用量接口） */
  codexAuthList: () => ipcRenderer.invoke("codex-auth:list"),
  codexAuthFetch: (accountId, opts) => ipcRenderer.invoke("codex-auth:fetch", accountId, opts),
  codexAuthActive: opts => ipcRenderer.invoke("codex-auth:active", opts),
  codexAuthDeviceStart: () => ipcRenderer.invoke("codex-auth:device-start"),
  codexAuthDevicePoll: sessionId => ipcRenderer.invoke("codex-auth:device-poll", sessionId),
  codexAuthDeviceStatus: sessionId => ipcRenderer.invoke("codex-auth:device-status", sessionId),
  codexAuthDeviceCancel: sessionId => ipcRenderer.invoke("codex-auth:device-cancel", sessionId),
  codexAuthHide: accountId => ipcRenderer.invoke("codex-auth:hide", accountId),
  codexAuthUnhide: accountId => ipcRenderer.invoke("codex-auth:unhide", accountId),
  /** Antigravity 实时额度（只读本机钥匙串 gemini:antigravity 与官方用量接口） */
  antigravityAuthList: () => ipcRenderer.invoke("antigravity-auth:list"),
  antigravityAuthFetch: (accountId, opts) => ipcRenderer.invoke("antigravity-auth:fetch", accountId, opts),
  antigravityAuthActive: opts => ipcRenderer.invoke("antigravity-auth:active", opts),
  /** Antigravity 多账号：添加（浏览器 OAuth / 粘贴 refresh_token）与移除 */
  antigravityAuthAddStart: () => ipcRenderer.invoke("antigravity-auth:add-start"),
  antigravityAuthAddPoll: sessionId => ipcRenderer.invoke("antigravity-auth:add-poll", sessionId),
  antigravityAuthAddCancel: sessionId => ipcRenderer.invoke("antigravity-auth:add-cancel", sessionId),
  antigravityAuthAddToken: refreshToken => ipcRenderer.invoke("antigravity-auth:add-token", refreshToken),
  antigravityAuthRemove: accountId => ipcRenderer.invoke("antigravity-auth:remove", accountId)
});
