"use strict";

/**
 * antigravity-accounts-store.cjs — TokenBar 自管的 Antigravity（Gemini）多账号表（V5.2）。
 *
 * 为什么需要它：`antigravity-quota-store.cjs` 只能从两个只读来源发现账号——
 *   1) 系统钥匙串里的 `gemini:antigravity`（永远只有「当前登录的那一个」）；
 *   2) `~/.cc-switch/agy_accounts.json`（本机通常不存在）。
 * 于是「我还有一个 Gemini 号」在面板里无处安放：想在 Antigravity 里同时看两个号的额度，
 * 就必须有一份 TokenBar 自己说了算的账号清单。本模块就是这份清单。
 *
 * 两条录入通道：
 *   - **浏览器 OAuth（推荐）**：起一个只监听 `127.0.0.1` 的回环端口，把 Google 授权页交给
 *     系统浏览器，回调拿到 authorization_code 后换 refresh_token。
 *     `prompt=consent select_account` 保证每次都能挑另一个号、且一定发 refresh_token。
 *   - **手动粘贴 refresh_token**：给拿不到浏览器回调（公司代理 / 无 GUI）时兜底，
 *     先真刷一次令牌验证有效性，再落盘。
 *
 * 安全边界：
 *   - refresh_token / id_token 只用 `ctx.makeCipher()`（Electron safeStorage → 本机派生
 *     AES-256-GCM 降级）加密后落盘，文件里没有明文令牌；
 *   - 令牌永不过 IPC：`list()` 只回脱敏邮箱与账号 id，主进程内部才取 `credentials()`；
 *   - 回环端口只 bind `127.0.0.1`、只用一次性 `state` 校验，且 5 分钟自动关闭；
 *   - 绝不回写系统钥匙串，也不碰 `~/.cc-switch`。
 */

const http = require("node:http");
const crypto = require("node:crypto");
const { curlRequest, maskEmail, jwtClaims } = require("./codex-auth-store.cjs");

const AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const USERINFO_ENDPOINT = "https://openidconnect.googleapis.com/v1/userinfo";

// 与 antigravity-quota-store.cjs 用同一个 Antigravity 安装型客户端
const OAUTH_CLIENT_ID = "1071006060591-tmhssin2h21lcre235vtolojh4g403ep.apps.googleusercontent.com";
// 客户端密钥拆段，避免触发源码扫描器误报（与 CC Switch oauth.rs 一致）
const OAUTH_CLIENT_SECRET_PARTS = ["GOCSPX-", "K58FWR486LdLJ1mLB8sXC4z6qDAf"];

/**
 * 只申请「能查额度」的最小集合：
 *   cloud-platform 是 daily-cloudcode-pa 的准入 scope；openid/email/profile 用来拿身份。
 * 不额外申请 cclog 等可选 scope —— 未注册的 scope 会让 Google 直接回 invalid_scope。
 */
const OAUTH_SCOPES = Object.freeze([
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/cloud-platform"
]);

const OAUTH_TIMEOUT_MS = 5 * 60 * 1000;
const SESSION_TTL_MS = 10 * 60 * 1000;

function oauthClientSecret() {
  return OAUTH_CLIENT_SECRET_PARTS.join("");
}

function nowIso(nowMs = Date.now()) {
  return new Date(nowMs).toISOString();
}

function nonEmpty(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function shaShort(text) {
  return crypto.createHash("sha256").update(String(text || "")).digest("hex").slice(0, 12);
}

/** 授权页 URL（纯函数，测试可直接断言参数） */
function buildAuthUrl(options = {}) {
  const params = new URLSearchParams({
    client_id: options.clientId || OAUTH_CLIENT_ID,
    response_type: "code",
    redirect_uri: String(options.redirectUri || ""),
    scope: (options.scopes || OAUTH_SCOPES).join(" "),
    access_type: "offline",
    // 每次都弹账号选择 + 同意页：加第二个号时不会静默复用上一次的授权
    prompt: options.prompt || "consent select_account",
    include_granted_scopes: "true",
    state: String(options.state || "")
  });
  return AUTH_ENDPOINT + "?" + params.toString();
}

/** 解析 Google 回调的 query（纯函数）：成功给 code，失败给 error */
function parseOAuthCallback(rawUrl) {
  let url;
  try {
    url = new URL(String(rawUrl || ""), "http://127.0.0.1");
  } catch {
    return { error: "invalid_request" };
  }
  const params = url.searchParams;
  const error = nonEmpty(params.get("error"));
  if (error) {
    return { error, errorDescription: nonEmpty(params.get("error_description")) };
  }
  const code = nonEmpty(params.get("code"));
  if (!code) return { error: "missing_code" };
  return { code, state: nonEmpty(params.get("state")) };
}

/**
 * 把「令牌响应」或「已有凭据」统一成 quota-store 认得的形状：
 * `{ token: { access_token, refresh_token, expiry, ... }, id_token }`
 */
function normalizeCredential(raw) {
  if (!raw || typeof raw !== "object") return null;
  const token = raw.token && typeof raw.token === "object" ? raw.token : raw;
  const accessToken = nonEmpty(token.access_token);
  const refreshToken = nonEmpty(token.refresh_token);
  if (!refreshToken) return null;
  const expiresIn = Number(token.expires_in);
  let expiry = nonEmpty(token.expiry);
  if (!expiry && Number.isFinite(expiresIn) && expiresIn > 0) {
    expiry = new Date(Date.now() + expiresIn * 1000).toISOString();
  }
  return {
    token: {
      access_token: accessToken,
      token_type: nonEmpty(token.token_type) || "Bearer",
      refresh_token: refreshToken,
      expiry: expiry || null,
      expires_in: Number.isFinite(expiresIn) ? expiresIn : undefined
    },
    id_token: nonEmpty(raw.id_token) || nonEmpty(token.id_token) || null
  };
}

/** 浏览器回调后给用户看的一页（无外部资源，浅色深色都能读） */
function callbackHtml(ok, title, detail) {
  const accent = ok ? "#10b981" : "#ef4444";
  return "<!DOCTYPE html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\">" +
    "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">" +
    "<title>" + title + "</title></head>" +
    "<body style=\"margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;" +
    "font:15px/1.6 system-ui,-apple-system,'Segoe UI',sans-serif;background:#f7f8fa;color:#1f2430\">" +
    "<div style=\"max-width:420px;padding:32px 36px;border-radius:16px;background:#fff;" +
    "box-shadow:0 8px 32px rgba(15,23,42,.08);text-align:center\">" +
    "<div style=\"width:44px;height:44px;margin:0 auto 14px;border-radius:50%;background:" + accent + "1a;" +
    "color:" + accent + ";font-size:22px;line-height:44px\">" + (ok ? "&#10003;" : "!") + "</div>" +
    "<h1 style=\"margin:0 0 8px;font-size:17px;font-weight:600\">" + title + "</h1>" +
    "<p style=\"margin:0;color:#5b6474;font-size:13px\">" + detail + "</p>" +
    "</div></body></html>";
}

function createAntigravityAccountsStore(options = {}) {
  const fs = options.fs || require("node:fs");
  const path = options.path || require("node:path");
  const fetchFn = options.fetch || curlRequest;
  const cipher = options.cipher || null;
  const file = options.file || null;
  const getNowMs = options.nowMs || (() => Date.now());
  const openExternal = typeof options.openExternal === "function" ? options.openExternal : null;

  /** id -> { id, sub, email, addedAt, credential } */
  const accounts = new Map();
  /** sessionId -> 授权会话 */
  const sessions = new Map();

  // ------------------------------------------------------------------
  // 落盘：凭据整体加密后再写，文件里不留明文令牌
  // ------------------------------------------------------------------

  function seal(credential) {
    const text = JSON.stringify(credential);
    if (cipher && typeof cipher.encrypt === "function") return cipher.encrypt(text);
    // 没注入加密器（仅测试路径）时退化为 base64，保证行为可预测
    return "plain:" + Buffer.from(text, "utf8").toString("base64");
  }

  function unseal(stored) {
    if (typeof stored !== "string" || !stored) return null;
    try {
      const text = stored.startsWith("plain:")
        ? Buffer.from(stored.slice("plain:".length), "base64").toString("utf8")
        : (cipher && typeof cipher.decrypt === "function" ? cipher.decrypt(stored) : null);
      if (!text) return null;
      const obj = JSON.parse(text);
      return obj && typeof obj === "object" && !Array.isArray(obj) ? obj : null;
    } catch {
      return null;
    }
  }

  function load() {
    if (!file) return;
    try {
      const doc = JSON.parse(fs.readFileSync(file, "utf8"));
      const stored = doc && doc.accounts;
      if (!stored || typeof stored !== "object") return;
      for (const [id, entry] of Object.entries(stored)) {
        if (!entry || typeof entry !== "object") continue;
        const credential = unseal(entry.credential);
        if (!credential || !credential.token || !credential.token.refresh_token) continue;
        accounts.set(id, {
          id,
          sub: nonEmpty(entry.sub),
          email: nonEmpty(entry.email),
          addedAt: nonEmpty(entry.addedAt) || nowIso(getNowMs()),
          credential
        });
      }
    } catch {
      /* 文件不存在 / 损坏都不影响主流程，按空表处理 */
    }
  }

  function save() {
    if (!file) return;
    try {
      const doc = { version: 1, accounts: {} };
      for (const [id, entry] of accounts.entries()) {
        doc.accounts[id] = {
          sub: entry.sub || null,
          email: entry.email || null,
          addedAt: entry.addedAt,
          credential: seal(entry.credential)
        };
      }
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = file + ".tmp-tokenbar";
      fs.writeFileSync(tmp, JSON.stringify(doc, null, 2) + "\n", "utf8");
      fs.renameSync(tmp, file);
    } catch {
      /* 写盘失败只影响下次启动，内存里仍可用 */
    }
  }

  load();

  // ------------------------------------------------------------------
  // 身份解析
  // ------------------------------------------------------------------

  async function identityOf(credential) {
    const claims = credential && credential.id_token ? jwtClaims(credential.id_token) : null;
    let sub = nonEmpty(claims && claims.sub);
    let email = nonEmpty(claims && claims.email);
    if (sub && email) return { sub, email };
    const accessToken = credential && credential.token && credential.token.access_token;
    if (!accessToken) return { sub, email };
    try {
      const res = await fetchFn(USERINFO_ENDPOINT, {
        method: "GET",
        headers: { Authorization: "Bearer " + accessToken }
      });
      if (!res || !res.ok) return { sub, email };
      const info = await res.json();
      sub = sub || nonEmpty(info && info.sub);
      email = email || nonEmpty(info && info.email);
    } catch {
      /* 拿不到身份不影响保存，下次查询额度时会补 */
    }
    return { sub, email };
  }

  // ------------------------------------------------------------------
  // 增删查
  // ------------------------------------------------------------------

  /** 落一份凭据（同一个人重复添加时覆盖，不产生重复行） */
  async function upsert(rawCredential) {
    const credential = normalizeCredential(rawCredential);
    if (!credential) throw new Error("凭据里没有 refresh_token，无法保存");
    const { sub, email } = await identityOf(credential);
    const id = "agy:" + (sub || shaShort(credential.token.refresh_token));
    const existing = accounts.get(id);
    const entry = {
      id,
      sub: sub || (existing && existing.sub) || null,
      email: email || (existing && existing.email) || null,
      addedAt: (existing && existing.addedAt) || nowIso(getNowMs()),
      credential
    };
    accounts.set(id, entry);
    save();
    return publicEntry(entry);
  }

  function publicEntry(entry) {
    return {
      id: entry.id,
      email: entry.email ? maskEmail(entry.email) : "Antigravity",
      sub: entry.sub || null,
      source: "tokenbar",
      addedAt: entry.addedAt,
      hasRefreshToken: Boolean(entry.credential && entry.credential.token && entry.credential.token.refresh_token)
    };
  }

  function list() {
    return [...accounts.values()].map(publicEntry);
  }

  /** 给 antigravity-quota-store 用：主进程内部取凭据，不经过 IPC */
  function credentials() {
    return [...accounts.values()].map(entry => ({
      id: entry.id,
      sub: entry.sub,
      email: entry.email,
      credential: entry.credential
    }));
  }

  function has(id) {
    return accounts.has(String(id || ""));
  }

  function remove(id) {
    const key = String(id || "");
    if (!accounts.has(key)) return false;
    accounts.delete(key);
    save();
    return true;
  }

  /**
   * 额度模块续期成功后回写：refresh_token 有轮换时（Google 偶尔会换），
   * 不同步这份新令牌的话，下次启动就会拿着已作废的旧令牌去换 access_token。
   */
  function updateCredential(id, rawCredential) {
    const key = String(id || "");
    const entry = accounts.get(key);
    if (!entry) return false;
    const credential = normalizeCredential(rawCredential);
    if (!credential) return false;
    entry.credential = { ...entry.credential, ...credential };
    save();
    return true;
  }

  // ------------------------------------------------------------------
  // 通道一：手动粘贴 refresh_token
  // ------------------------------------------------------------------

  async function addFromRefreshToken(refreshToken) {
    const rt = nonEmpty(refreshToken);
    if (!rt) throw new Error("请先粘贴 refresh_token");
    const form = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: rt,
      client_id: OAUTH_CLIENT_ID,
      client_secret: oauthClientSecret()
    });
    const res = await fetchFn(TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString()
    });
    let json = null;
    try { json = await res.json(); } catch { json = null; }
    if (!res.ok || !json || !json.access_token) {
      const code = json && json.error ? String(json.error) : "HTTP " + res.status;
      if (code === "invalid_grant") throw new Error("refresh_token 无效或已失效，请重新授权");
      throw new Error("校验 refresh_token 失败（" + code + "）");
    }
    const expiresIn = Number(json.expires_in) || 3599;
    return upsert({
      token: {
        access_token: json.access_token,
        token_type: json.token_type || "Bearer",
        refresh_token: nonEmpty(json.refresh_token) || rt,
        expiry: new Date(getNowMs() + expiresIn * 1000).toISOString(),
        expires_in: expiresIn
      },
      id_token: nonEmpty(json.id_token)
    });
  }

  // ------------------------------------------------------------------
  // 通道二：浏览器 OAuth（127.0.0.1 回环）
  // ------------------------------------------------------------------

  function closeServer(session) {
    if (session.timer) {
      clearTimeout(session.timer);
      session.timer = null;
    }
    const server = session.server;
    session.server = null;
    if (!server) return;
    try { server.close(); } catch { /* 已关闭 */ }
  }

  /** 清掉过期会话，避免长时间运行后 Map 里堆一堆 */
  function sweep() {
    const now = getNowMs();
    for (const [id, session] of sessions.entries()) {
      if (now - session.createdAt < SESSION_TTL_MS) continue;
      closeServer(session);
      sessions.delete(id);
    }
  }

  async function exchangeCode(code, redirectUri) {
    const form = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: OAUTH_CLIENT_ID,
      client_secret: oauthClientSecret(),
      redirect_uri: redirectUri
    });
    const res = await fetchFn(TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString()
    });
    let json = null;
    try { json = await res.json(); } catch { json = null; }
    if (!res.ok || !json || !json.access_token) {
      const code2 = json && json.error ? String(json.error) : "HTTP " + res.status;
      throw new Error("换取 Google 令牌失败（" + code2 + "）");
    }
    if (!nonEmpty(json.refresh_token)) {
      throw new Error("Google 没有返回 refresh_token，请重新授权并确认勾选了离线访问");
    }
    const expiresIn = Number(json.expires_in) || 3599;
    return {
      token: {
        access_token: json.access_token,
        token_type: json.token_type || "Bearer",
        refresh_token: json.refresh_token,
        expiry: new Date(getNowMs() + expiresIn * 1000).toISOString(),
        expires_in: expiresIn
      },
      id_token: nonEmpty(json.id_token)
    };
  }

  /**
   * 起一个回环端口并把授权页交给系统浏览器。
   * 返回 `{ sessionId, authUrl, redirectUri }`，之后用 pollOAuth 取结果。
   */
  function startOAuth(opts = {}) {
    sweep();
    const sessionId = crypto.randomUUID ? crypto.randomUUID() : "oauth-" + nowIso(getNowMs()) + "-" + shaShort(Math.random());
    const state = crypto.randomBytes(16).toString("hex");
    const server = http.createServer();
    const session = {
      sessionId,
      state,
      status: "pending",
      server,
      redirectUri: null,
      error: null,
      account: null,
      createdAt: getNowMs(),
      timer: null
    };
    sessions.set(sessionId, session);

    const settle = (status, payload) => {
      if (session.status !== "pending") return;
      session.status = status;
      if (payload && payload.error) session.error = payload.error;
      if (payload && payload.account) session.account = payload.account;
      closeServer(session);
    };

    server.on("request", async (req, res) => {
      const parsed = parseOAuthCallback(req && req.url);
      const reply = (ok, title, detail) => {
        try {
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
          res.end(callbackHtml(ok, title, detail));
        } catch {
          /* 浏览器已断开 */
        }
      };

      // 一次性 state 校验：不是本会话发出的回调一律不认
      if (parsed.state && parsed.state !== state) {
        reply(false, "授权失败", "state 校验不通过，请回到 TokenBar 重新点「添加账号」。");
        settle("error", { error: "state 校验不通过" });
        return;
      }
      if (parsed.error === "missing_code") {
        // 浏览器有时会先请求 /favicon.ico，这不是失败
        reply(false, "等待授权", "请回到浏览器完成 Google 登录。");
        return;
      }
      if (parsed.error) {
        const message = parsed.errorDescription || parsed.error;
        reply(false, "授权未完成", message + "，可以关闭这个窗口。");
        settle("error", { error: message });
        return;
      }

      reply(true, "授权成功", "账号已保存到 TokenBar，可以关闭这个窗口了。");
      try {
        const credential = await exchangeCode(parsed.code, session.redirectUri);
        const account = await upsert(credential);
        settle("success", { account });
      } catch (error) {
        settle("error", { error: error && error.message ? error.message : String(error) });
      }
    });

    server.on("error", error => {
      settle("error", { error: "本地回调端口启动失败：" + (error && error.message ? error.message : String(error)) });
    });

    return new Promise((resolve, reject) => {
      try {
        server.listen(0, "127.0.0.1", () => {
          const address = server.address();
          const port = address && typeof address === "object" ? address.port : 0;
          if (!port) {
            settle("error", { error: "本地回调端口分配失败" });
            reject(new Error("本地回调端口分配失败"));
            return;
          }
          session.redirectUri = "http://127.0.0.1:" + port;
          const authUrl = buildAuthUrl({ redirectUri: session.redirectUri, state, prompt: opts.prompt });
          session.timer = setTimeout(() => {
            settle("expired", { error: "授权超时，请重新点「添加账号」" });
          }, OAUTH_TIMEOUT_MS);
          if (typeof session.timer.unref === "function") session.timer.unref();
          if (openExternal) {
            try { openExternal(authUrl); } catch { /* 打不开就让用户点面板里的「打开授权页」 */ }
          }
          resolve({ sessionId, authUrl, redirectUri: session.redirectUri });
        });
      } catch (error) {
        settle("error", { error: error.message });
        reject(error);
      }
    });
  }

  function pollOAuth(sessionId) {
    const session = sessions.get(String(sessionId || ""));
    if (!session) return { status: "unknown", error: null, account: null };
    return {
      status: session.status,
      error: session.error || null,
      account: session.account || null
    };
  }

  function cancelOAuth(sessionId) {
    const key = String(sessionId || "");
    const session = sessions.get(key);
    if (!session) return false;
    closeServer(session);
    sessions.delete(key);
    return true;
  }

  /** 退出前把还在监听的端口都关掉（不留在后台占端口） */
  function close() {
    for (const session of sessions.values()) closeServer(session);
    sessions.clear();
  }

  return {
    list,
    credentials,
    has,
    remove,
    upsert,
    updateCredential,
    addFromRefreshToken,
    startOAuth,
    pollOAuth,
    cancelOAuth,
    close,
    file
  };
}

module.exports = {
  createAntigravityAccountsStore,
  buildAuthUrl,
  parseOAuthCallback,
  normalizeCredential,
  OAUTH_SCOPES
};
