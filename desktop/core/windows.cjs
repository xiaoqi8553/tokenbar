'use strict';

/**
 * 窗口管理：完整看板窗口（V6.3 已移除废弃的托盘小窗 popover）。
 * 四个安全配置 contextIsolation:true / nodeIntegration:false / sandbox:true /
 * webSecurity:true 逐字保留。所有依赖通过 ctx 注入。
 */

const { WINDOW_WIDTH, WINDOW_HEIGHT, WINDOW_MIN_WIDTH, WINDOW_MIN_HEIGHT } = require('./constants.cjs');

/**
 * 完整看板窗口：直接加载本地 dashboard.html，由 preload 从各 Store 取数。
 */
function createWindow(ctx) {
  if (ctx.mainWindow && !ctx.mainWindow.isDestroyed()) return ctx.mainWindow;
  const { BrowserWindow, path } = ctx;

  ctx.mainWindow = new BrowserWindow({
    width: WINDOW_WIDTH,
    height: WINDOW_HEIGHT,
    minWidth: WINDOW_MIN_WIDTH,
    minHeight: WINDOW_MIN_HEIGHT,
    show: false,
    title: `${ctx.PRODUCT_NAME} · 用量看板`,
    backgroundColor: "#eef2f8",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(ctx.DESKTOP_DIR, "dashboard-preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  });

  ctx.mainWindow.loadFile(path.join(ctx.DESKTOP_DIR, "dashboard.html"));
  ctx.mainWindow.once("ready-to-show", () => {
    if (ctx.mainWindow && !ctx.mainWindow.isDestroyed()) ctx.mainWindow.show();
  });
  ctx.mainWindow.on("close", event => {
    if (ctx.allowWindowClose || ctx.quitting) return;
    event.preventDefault();
    ctx.mainWindow.hide();
  });
  ctx.mainWindow.on("closed", () => {
    ctx.mainWindow = null;
  });
  ctx.mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) ctx.shell.openExternal(url);
    return { action: "deny" };
  });
  return ctx.mainWindow;
}

async function showWindow(ctx) {
  const win = ctx.createWindow(ctx);
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

async function toggleWindow(ctx) {
  if (ctx.mainWindow && !ctx.mainWindow.isDestroyed() && ctx.mainWindow.isVisible() && ctx.mainWindow.isFocused()) {
    ctx.mainWindow.hide();
    return;
  }
  await showWindow(ctx);
}

function installWindows(ctx) {
  ctx.createWindow = createWindow;
  ctx.showWindow = showWindow;
  ctx.toggleWindow = toggleWindow;
  return ctx;
}

module.exports = { installWindows, createWindow, showWindow, toggleWindow };
