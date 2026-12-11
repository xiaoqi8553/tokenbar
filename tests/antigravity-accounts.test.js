"use strict";

/**
 * V5.2「添加账号」的纯 Node 测试：不启动 Electron，也不碰真实钥匙串。
 *
 * 覆盖三块：
 *   1. antigravity-accounts-store 的纯函数（授权 URL / 回调解析 / 凭据归一化）；
 *   2. 自管账号表本身（加密落盘、去重、移除、refresh_token 轮换回写）；
 *   3. 浏览器 OAuth 的 127.0.0.1 回环闭环（真起 http server，只打本机）；
 *   4. antigravity-quota-store 把自管账号并进 discover() 并与只读来源去重。
 */

const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const {
  createAntigravityAccountsStore,
  buildAuthUrl,
  parseOAuthCallback,
  normalizeCredential,
  OAUTH_SCOPES
} = require("../desktop/data/antigravity-accounts-store.cjs");
const { createAntigravityQuotaStore } = require("../desktop/data/antigravity-quota-store.cjs");

function tmpFile(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tb-agy-acct-"));
  return path.join(dir, name);
}

/** 测试用加密器：换成 base64 前缀，方便断言「文件里没有明文令牌」 */
const fakeCipher = {
  backend: "test-base64",
  encrypt(text) { return "enc:" + Buffer.from(String(text), "utf8").toString("base64"); },
  decrypt(stored) { return Buffer.from(String(stored).slice(4), "base64").toString("utf8"); }
};

function makeJwt(payload) {
  const seg = obj => Buffer.from(JSON.stringify(obj), "utf8").toString("base64url");
  return seg({ alg: "none", typ: "JWT" }) + "." + seg(payload) + ".sig";
}

const FUTURE_ISO = new Date(Date.now() + 3600_000).toISOString();

function credentialFor(refreshToken, email, sub) {
  return {
    token: {
      access_token: "at-" + sub,
      token_type: "Bearer",
      refresh_token: refreshToken,
      expiry: FUTURE_ISO
    },
    id_token: makeJwt({ sub, email })
  };
}

/** 令牌端点 / userinfo 的假传输层 */
function fakeTransport(options = {}) {
  const calls = [];
  const fetchFn = async (url, opts = {}) => {
    calls.push({ url, opts });
    if (url.includes("oauth2.googleapis.com/token")) {
      const body = String(opts.body || "");
      if (body.includes("grant_type=refresh_token") && options.rejectRefresh) {
        return { ok: false, status: 400, json: async () => ({ error: "invalid_grant" }), text: async () => "" };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          access_token: "at-new",
          token_type: "Bearer",
          refresh_token: options.rotateTo || "rt-from-google",
          expires_in: 3599,
          id_token: makeJwt({ sub: options.sub || "sub-new", email: options.email || "second@gmail.com" })
        }),
        text: async () => ""
      };
    }
    if (url.includes("openidconnect.googleapis.com")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ sub: options.sub || "sub-new", email: options.email || "second@gmail.com" }),
        text: async () => ""
      };
    }
    throw new Error("unexpected url " + url);
  };
  return { fetchFn, calls };
}

test("buildAuthUrl：offline + 强制选号 + 最小 scope + 一次性 state", () => {
  const url = new URL(buildAuthUrl({ redirectUri: "http://127.0.0.1:1234", state: "abc123" }));
  assert.equal(url.origin + url.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.equal(url.searchParams.get("access_type"), "offline");
  assert.equal(url.searchParams.get("redirect_uri"), "http://127.0.0.1:1234");
  assert.equal(url.searchParams.get("state"), "abc123");
  // 加第二个号时必须能选账号，否则会静默复用上一次授权
  assert.match(url.searchParams.get("prompt"), /select_account/);
  assert.match(url.searchParams.get("prompt"), /consent/);
  const scopes = url.searchParams.get("scope").split(" ");
  assert.deepEqual(scopes, [...OAUTH_SCOPES]);
  assert.ok(scopes.includes("https://www.googleapis.com/auth/cloud-platform"));
});

test("parseOAuthCallback：成功给 code，失败给 error，不吞 state", () => {
  assert.deepEqual(parseOAuthCallback("/?code=c1&state=s1"), { code: "c1", state: "s1" });
  assert.equal(parseOAuthCallback("/?error=access_denied&error_description=denied%20by%20user").error, "access_denied");
  assert.equal(parseOAuthCallback("/?error=access_denied").errorDescription, null);
  assert.equal(parseOAuthCallback("/?state=s1").error, "missing_code");
  assert.equal(parseOAuthCallback("/favicon.ico").error, "missing_code");
});

test("normalizeCredential：两种形状归一，缺 refresh_token 直接拒", () => {
  const fromResponse = normalizeCredential({
    access_token: "a", refresh_token: "r", expires_in: 3599, id_token: "id"
  });
  assert.equal(fromResponse.token.refresh_token, "r");
  assert.equal(fromResponse.id_token, "id");
  assert.ok(fromResponse.token.expiry, "有 expires_in 时应补出 expiry");

  const fromCredential = normalizeCredential(credentialFor("r2", "a@b.com", "s1"));
  assert.equal(fromCredential.token.refresh_token, "r2");
  assert.equal(fromCredential.token.expiry, FUTURE_ISO);

  assert.equal(normalizeCredential({ access_token: "a" }), null);
  assert.equal(normalizeCredential(null), null);
});

test("自管账号表：加密落盘、同号不重复、可移除", async () => {
  const file = tmpFile("antigravity-accounts.json");
  const { fetchFn } = fakeTransport({ sub: "sub-1", email: "one@gmail.com" });
  const store = createAntigravityAccountsStore({ file, cipher: fakeCipher, fetch: fetchFn });

  const added = await store.addFromRefreshToken("rt-1");
  assert.equal(added.id, "agy:sub-1");
  assert.match(added.email, /\*\*\*/); // 对外只给脱敏邮箱

  const raw = fs.readFileSync(file, "utf8");
  assert.equal(raw.includes("rt-from-google"), false, "文件里不能出现明文 refresh_token");
  assert.ok(raw.includes("enc:"), "凭据应经过加密器");

  // 同一个人再加一次：覆盖而不是新增
  await store.addFromRefreshToken("rt-1");
  assert.equal(store.list().length, 1);

  // 主进程内部取凭据时才是明文；Google 在续期时轮换了 refresh_token，存的应是新的那个
  const [credential] = store.credentials();
  assert.equal(credential.credential.token.refresh_token, "rt-from-google");

  // 重新加载（模拟重启）后仍能读回
  const reopened = createAntigravityAccountsStore({ file, cipher: fakeCipher, fetch: fetchFn });
  assert.equal(reopened.list().length, 1);
  assert.equal(reopened.credentials()[0].credential.token.access_token, "at-new");

  assert.equal(reopened.remove("agy:sub-1"), true);
  assert.equal(reopened.list().length, 0);
  assert.equal(reopened.remove("agy:sub-1"), false);
});

test("自管账号表：refresh_token 被轮换时回写新令牌", () => {
  const file = tmpFile("antigravity-accounts.json");
  const store = createAntigravityAccountsStore({ file, cipher: fakeCipher });
  store.upsert(credentialFor("rt-old", "one@gmail.com", "sub-1"));
  return Promise.resolve().then(async () => {
    // upsert 是 async 的，等一拍再断言
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(store.credentials().length, 1);
    assert.equal(store.updateCredential("agy:sub-1", {
      token: { access_token: "at-rotated", refresh_token: "rt-new", expiry: FUTURE_ISO },
      id_token: makeJwt({ sub: "sub-1", email: "one@gmail.com" })
    }), true);
    const [entry] = store.credentials();
    assert.equal(entry.credential.token.refresh_token, "rt-new");
    // 未知账号回写返回 false，不凭空造账号
    assert.equal(store.updateCredential("agy:missing", { token: { refresh_token: "x" } }), false);
  });
});

test("addFromRefreshToken：invalid_grant 给出可读错误", async () => {
  const file = tmpFile("antigravity-accounts.json");
  const { fetchFn } = fakeTransport({ rejectRefresh: true });
  const store = createAntigravityAccountsStore({ file, cipher: fakeCipher, fetch: fetchFn });
  await assert.rejects(() => store.addFromRefreshToken("rt-bad"), /无效或已失效/);
  await assert.rejects(() => store.addFromRefreshToken("  "), /请先粘贴/);
  assert.equal(store.list().length, 0);
});

/** 打一次本机回环地址（模拟浏览器回调） */
function hitCallback(url) {
  return new Promise((resolve, reject) => {
    http.get(url, res => {
      res.resume();
      res.on("end", () => resolve(res.statusCode));
    }).on("error", reject);
  });
}

test("浏览器 OAuth 闭环：127.0.0.1 回调 → 换令牌 → 落盘", async () => {
  const file = tmpFile("antigravity-accounts.json");
  const { fetchFn } = fakeTransport({ sub: "sub-2", email: "another@gmail.com" });
  let openedUrl = "";
  const store = createAntigravityAccountsStore({
    file,
    cipher: fakeCipher,
    fetch: fetchFn,
    openExternal: url => { openedUrl = url; }
  });

  const session = await store.startOAuth();
  assert.match(session.redirectUri, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal(openedUrl, session.authUrl, "应把授权页交给系统浏览器");
  assert.equal(store.pollOAuth(session.sessionId).status, "pending");

  const state = new URL(session.authUrl).searchParams.get("state");
  // state 不对：直接判失败，防止别的页面伪造回调
  const badStatus = await hitCallback(session.redirectUri + "/?code=x&state=wrong");
  assert.equal(badStatus, 200);
  assert.equal(store.pollOAuth(session.sessionId).status, "error");

  // 重新来一次，这次用正确的 state
  const second = await store.startOAuth();
  const state2 = new URL(second.authUrl).searchParams.get("state");
  assert.notEqual(state2, state);
  await hitCallback(second.redirectUri + "/?code=good&state=" + encodeURIComponent(state2));

  let status = store.pollOAuth(second.sessionId).status;
  for (let i = 0; i < 40 && status === "pending"; i += 1) {
    await new Promise(resolve => setTimeout(resolve, 25));
    status = store.pollOAuth(second.sessionId).status;
  }
  assert.equal(status, "success");
  const account = store.pollOAuth(second.sessionId).account;
  assert.equal(account.id, "agy:sub-2");
  assert.equal(store.credentials()[0].credential.token.refresh_token, "rt-from-google");
  store.close();
});

test("浏览器 OAuth：用户拒绝授权时给出 error 终态", async () => {
  const file = tmpFile("antigravity-accounts.json");
  const { fetchFn } = fakeTransport();
  const store = createAntigravityAccountsStore({ file, cipher: fakeCipher, fetch: fetchFn });
  const session = await store.startOAuth();
  const state = new URL(session.authUrl).searchParams.get("state");
  await hitCallback(session.redirectUri + "/?error=access_denied&error_description=denied&state=" + state);
  const result = store.pollOAuth(session.sessionId);
  assert.equal(result.status, "error");
  assert.match(String(result.error), /denied/);
  assert.equal(store.list().length, 0);
  assert.equal(store.cancelOAuth(session.sessionId), true);
  assert.equal(store.cancelOAuth("nope"), false);
});

test("quota-store discover：自管账号作为 tokenbar 来源并入，且与只读来源去重", () => {
  const ccFile = tmpFile("agy_accounts.json");
  fs.writeFileSync(ccFile, JSON.stringify({
    accounts: {
      "sub-1": { email: "one@gmail.com", credential: credentialFor("rt-1", "one@gmail.com", "sub-1") },
      "sub-2": { email: "two@gmail.com", credential: credentialFor("rt-2", "two@gmail.com", "sub-2") }
    }
  }, null, 2), "utf8");

  const store = createAntigravityQuotaStore({
    cacheFile: null,
    ccSwitchAccountsFile: ccFile,
    appStorageFile: null,
    extraAccounts: () => [{
      id: "agy:sub-1",
      sub: "sub-1",
      email: "one@gmail.com",
      credential: credentialFor("rt-1", "one@gmail.com", "sub-1")
    }],
    // 钥匙串里的「当前登录」正好是自管账号里的第一个
    readLiveCredential: () => credentialFor("rt-1", "one@gmail.com", "sub-1")
  });

  const accounts = store.discover(true);
  const ids = accounts.map(item => item.id).sort();
  // rt-1 同时出现在自管表与 CC Switch / 钥匙串，只能出现一次
  assert.deepEqual(ids, ["agy:sub-1", "cc:sub-2"]);

  const mine = accounts.find(item => item.id === "agy:sub-1");
  assert.equal(mine.source, "tokenbar", "被钥匙串认出的自管账号仍保留 tokenbar 来源（面板要显示移除按钮）");
  assert.equal(mine.isActive, true);

  const fromCc = accounts.find(item => item.id === "cc:sub-2");
  assert.equal(fromCc.source, "cc-switch");
  assert.equal(fromCc.isActive, false);

  // list() 对外只给脱敏邮箱
  const listed = store.list();
  assert.ok(listed.accounts.every(item => !String(item.email || "").includes("@") || /\*\*\*/.test(item.email)));
});
