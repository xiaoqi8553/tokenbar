'use strict';

/**
 * Codex 授权 / 实时额度 IPC handlers（W3 拆分自 main.cjs）。
 * 所有 channel 名与参数签名逐字不变（preload 白名单依赖）。
 */

/**
 * 实时额度（复用本机 Codex 授权）：弹窗与完整看板共用同一组 handler。
 * 与科研通签到不同，这里不需要用户再登录——本机 auth.json 已有 token。
 */
function registerCodexAuthHandlers(ctx) {
  ctx.ipcMain.handle("codex-auth:list", () => {
    if (!ctx.codexAuthStore) return { accounts: [], codexHome: "", activeId: null };
    try { return ctx.codexAuthStore.list(); }
    catch (e) { return { accounts: [], codexHome: "", activeId: null, error: e.message }; }
  });
  ctx.ipcMain.handle("codex-auth:fetch", async (_event, accountId, opts) => {
    if (!ctx.codexAuthStore) throw new Error("授权模块尚未就绪");
    const result = await ctx.codexAuthStore.fetchQuota(accountId, opts || {});
    // 取到额度后立刻覆盖当前快照，让 5 小时 / 7 天卡片显示实时值
    ctx.applyLiveQuota(ctx, result);
    return result;
  });
  ctx.ipcMain.handle("codex-auth:active", async (_event, opts) => {
    if (!ctx.codexAuthStore) return null;
    const result = await ctx.codexAuthStore.activeQuota(opts || {});
    if (result) ctx.applyLiveQuota(ctx, result);
    return result;
  });

  // OAuth Device Code 授权：配对码只在主进程内存里，token 只落本机
  ctx.ipcMain.handle("codex-auth:device-start", async () => {
    if (!ctx.codexAuthStore) throw new Error("授权模块尚未就绪");
    return ctx.codexAuthStore.startDeviceAuth();
  });
  ctx.ipcMain.handle("codex-auth:device-poll", async (_event, sessionId) => {
    if (!ctx.codexAuthStore) throw new Error("授权模块尚未就绪");
    return ctx.codexAuthStore.pollDeviceAuth(sessionId);
  });
  ctx.ipcMain.handle("codex-auth:device-status", (_event, sessionId) => {
    if (!ctx.codexAuthStore) return null;
    return ctx.codexAuthStore.deviceStatus(sessionId);
  });
  ctx.ipcMain.handle("codex-auth:device-cancel", (_event, sessionId) => {
    if (!ctx.codexAuthStore) return false;
    return ctx.codexAuthStore.cancelDeviceAuth(sessionId);
  });

  // 隐藏 / 恢复账号：只改 TokenBar 自己的清单，不碰本机 auth.json
  ctx.ipcMain.handle("codex-auth:hide", (_event, accountId) => {
    if (!ctx.codexAuthStore) return false;
    return ctx.codexAuthStore.hideAccount(accountId);
  });
  ctx.ipcMain.handle("codex-auth:unhide", (_event, accountId) => {
    if (!ctx.codexAuthStore) return false;
    return ctx.codexAuthStore.unhideAccount(accountId);
  });

  // Antigravity 实时额度：复用本机钥匙串 `gemini:antigravity` 与 CC Switch 账号表（只读）
  ctx.ipcMain.handle("antigravity-auth:list", () => {
    if (!ctx.agyQuotaStore) return { accounts: [], activeId: null };
    try { return ctx.agyQuotaStore.list(); }
    catch (e) { return { accounts: [], activeId: null, error: e.message }; }
  });
  ctx.ipcMain.handle("antigravity-auth:fetch", async (_event, accountId, opts) => {
    if (!ctx.agyQuotaStore) throw new Error("Antigravity 额度模块尚未就绪");
    const result = await ctx.agyQuotaStore.fetchQuota(accountId, opts || {});
    ctx.applyAntigravityQuota(ctx, result);
    return result;
  });
  ctx.ipcMain.handle("antigravity-auth:active", async (_event, opts) => {
    if (!ctx.agyQuotaStore) return null;
    const result = await ctx.agyQuotaStore.activeQuota(opts || {});
    if (result) ctx.applyAntigravityQuota(ctx, result);
    return result;
  });

  // ------------------------------------------------------------------
  // Antigravity（Gemini）多账号：额度面板里「＋ 添加账号」
  // 两条通道——浏览器 OAuth（推荐）与手动粘贴 refresh_token（兜底）。
  // 令牌只在主进程与 antigravity-accounts-store 之间流转，IPC 只回脱敏邮箱。
  // ------------------------------------------------------------------

  function requireAgyAccounts() {
    if (!ctx.agyAccountsStore) throw new Error("账号模块尚未就绪");
    return ctx.agyAccountsStore;
  }

  /** 新账号加完立刻查一次额度，让卡片一出现就有数字（失败不影响添加结果） */
  async function warmNewAgyAccount(accountId) {
    if (!ctx.agyQuotaStore || !accountId) return null;
    try {
      return await ctx.agyQuotaStore.fetchQuota(accountId, { force: true });
    } catch {
      return null;
    }
  }

  /** poll 会被 UI 反复调用：同一个会话只补查一次额度 */
  const warmedSessions = new Set();

  ctx.ipcMain.handle("antigravity-auth:add-start", async () => {
    const store = requireAgyAccounts();
    const session = await store.startOAuth();
    // state / redirect_uri 留在主进程，只回可展示的授权页地址
    return { sessionId: session.sessionId, authUrl: session.authUrl };
  });

  ctx.ipcMain.handle("antigravity-auth:add-poll", async (_event, sessionId) => {
    const store = requireAgyAccounts();
    const result = store.pollOAuth(sessionId);
    if (result.status !== "success" || !result.account) return result;
    if (warmedSessions.has(sessionId)) return result;
    warmedSessions.add(sessionId);
    const entry = await warmNewAgyAccount(result.account.id);
    return {
      ...result,
      quota: entry ? entry.quota : null,
      quotaError: entry ? null : "额度暂未取到，可稍后点该账号重试"
    };
  });

  ctx.ipcMain.handle("antigravity-auth:add-cancel", (_event, sessionId) => {
    if (!ctx.agyAccountsStore) return false;
    warmedSessions.delete(sessionId);
    return ctx.agyAccountsStore.cancelOAuth(sessionId);
  });

  ctx.ipcMain.handle("antigravity-auth:add-token", async (_event, refreshToken) => {
    const store = requireAgyAccounts();
    const account = await store.addFromRefreshToken(refreshToken);
    const entry = await warmNewAgyAccount(account.id);
    return { account, quota: entry ? entry.quota : null };
  });

  ctx.ipcMain.handle("antigravity-auth:remove", (_event, accountId) => {
    if (!ctx.agyAccountsStore) return false;
    return ctx.agyAccountsStore.remove(accountId);
  });
}

function installAuthIpc(ctx) {
  ctx.registerCodexAuthHandlers = registerCodexAuthHandlers;
  return ctx;
}

module.exports = { installAuthIpc, registerCodexAuthHandlers };
