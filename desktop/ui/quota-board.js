  // --------------------------------------------------------------- 账号额度面板（V5.1）
  // 侧边栏从「两条总量微缩条」升级为「Agent → 账号 → 额度窗口」三层结构：
  // 每个窗口都带重置倒计时与剩余比例，账号下方再挂今日各模型 token 用量。
  // 数据全部来自主进程已有的 codex-auth / antigravity-auth 白名单方法，不新增 IPC。

  const QUOTA_AGENTS = [
    { key: "codex", label: "Codex", color: "#6366f1" },
    { key: "antigravity", label: "Antigravity", color: "#f59e0b" }
  ];

  const quotaBoard = {
    codex: { accounts: [], activeId: null },
    antigravity: { accounts: [], activeId: null },
    /** 折叠状态：{ codex: true } 表示该组收起 */
    collapsed: {},
    /** 正在查询额度的账号 id，用于把按钮切成「查询中…」 */
    busy: "",
    loaded: false,
    error: null,
    timer: null
  };
  try {
    const savedCollapsed = JSON.parse(localStorage.getItem("codex.quotaCollapsed") || "{}");
    if (savedCollapsed && typeof savedCollapsed === "object") quotaBoard.collapsed = savedCollapsed;
  } catch {
    quotaBoard.collapsed = {};
  }

  /**
   * 「＋ 添加账号」面板的临时状态（V5.2）。
   * agent 非空即表示该组的添加面板是展开的；step 驱动面板文案与按钮：
   *   starting（正在申请）→ waiting（等浏览器授权）→ done / error
   */
  const quotaAdd = {
    agent: "",
    step: "",
    sessionId: "",
    code: "",
    url: "",
    status: "",
    token: "",
    manual: false,
    timer: null
  };
  let quotaAddPolling = false;

  /** 额度窗口的剩余百分比（0~100）；字段缺失时按「已用」反推 */
  function quotaRemaining(tier) {
    if (!tier) return null;
    const raw = tier.remainingPercent != null
      ? Number(tier.remainingPercent)
      : 100 - Number(tier.usedPercent);
    if (!Number.isFinite(raw)) return null;
    return Math.max(0, Math.min(100, raw));
  }

  /** 剩余额度配色：≤10% 红、≤30% 橙、其余绿 */
  function quotaTone(remaining) {
    if (remaining == null || !Number.isFinite(Number(remaining))) return "muted";
    const value = Number(remaining);
    if (value <= 10) return "bad";
    if (value <= 30) return "warn";
    return "ok";
  }

  /** 倒计时文案：5d 12h / 3h 52m / 42m / 已重置；没有重置时刻返回空串 */
  function fmtEta(resetsAt, nowMs) {
    const target = Number(resetsAt);
    if (!Number.isFinite(target) || target <= 0) return "";
    const now = Number.isFinite(nowMs) ? Number(nowMs) : Date.now();
    const diff = target * 1000 - now;
    if (diff <= 0) return "已重置";
    const totalMinutes = Math.floor(diff / 60000);
    if (totalMinutes < 1) return "不足 1m";
    const days = Math.floor(totalMinutes / 1440);
    const hours = Math.floor((totalMinutes % 1440) / 60);
    const minutes = totalMinutes % 60;
    if (days > 0) return days + "d" + (hours ? " " + hours + "h" : "");
    if (hours > 0) return hours + "h" + (minutes ? " " + minutes + "m" : "");
    return minutes + "m";
  }

  /** 侧边栏太窄，把官方长标签压成短标签 */
  function shortQuotaLabel(label) {
    const text = String(label == null ? "" : label);
    if (!text) return "额度";
    return text
      .replace(/Claude\/GPT\s*/g, "Claude ")
      .replace(/5\s*小时/g, "5h")
      .replace(/每周/g, "周")
      .replace(/\s+/g, " ")
      .trim();
  }

  /**
   * 单个账号 → 额度行数组（纯函数，便于测试）。
   * Codex 固定「5 小时 / 每周」两档；Antigravity 按 tiers 逐档展开（Gemini 5h、周、Argon、Claude 5h、周）。
   */
  function quotaRowsFor(agent, account) {
    const quota = account && account.quota;
    if (!quota) return [];
    const rows = [];
    const push = (label, tier) => {
      const remaining = quotaRemaining(tier);
      if (remaining == null) return;
      const reset = tier && Number(tier.resetsAt) > 0 ? Number(tier.resetsAt) : null;
      rows.push({
        label: shortQuotaLabel(label),
        remaining,
        resetsAt: reset,
        tone: quotaTone(remaining)
      });
    };
    if (agent === "codex") {
      push("5 小时", quota.session);
      push("每周", quota.weekly);
      return rows;
    }
    const tiers = Array.isArray(quota.tiers) ? quota.tiers.slice() : [];
    tiers.sort((a, b) => (Number(a && a.order) || 0) - (Number(b && b.order) || 0));
    for (const tier of tiers) push(tier && (tier.label || tier.window) || "额度", tier);
    return rows;
  }

  function normalizeAccountList(data) {
    if (!data || typeof data !== "object") return { accounts: [], activeId: null };
    return {
      accounts: Array.isArray(data.accounts) ? data.accounts : [],
      activeId: data.activeId || null
    };
  }

  function etaHtml(resetsAt) {
    const text = fmtEta(resetsAt);
    if (!text) return "";
    return '<svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">' +
      '<circle cx="8" cy="8" r="5.6"/><path d="M8 4.9V8l2 1.3"/></svg>' +
      '<i class="qb-eta-t">' + text + '</i>';
  }

  /** 一个账号卡片：脱敏邮箱 + 状态徽标 + 各额度窗口（无缓存额度时给查询按钮） */
  function quotaAccountHtml(agent, account, activeId) {
    const isActive = account && account.id === activeId;
    const busy = account && quotaBoard.busy && quotaBoard.busy === account.id;
    const rows = quotaRowsFor(agent, account);
    const tag = busy
      ? '<span class="qb-tag is-busy">查询中…</span>'
      : account && account.error
        ? '<span class="qb-tag is-err" title="' + escapeHtml(account.error) + '">失败</span>'
        : isActive
          ? '<span class="qb-tag is-active">当前</span>'
          : '<span class="qb-tag">' + escapeHtml((account && account.planType) || "账号") + '</span>';
    const head = '<div class="qb-acct-head">' +
      '<span class="qb-mail" title="' + escapeHtml((account && account.email) || "") + '">' +
      escapeHtml((account && account.email) || "未命名账号") + '</span>' + tag +
      // 只有用户自己加进来的号能移除；钥匙串 / CC Switch 的账号只读，不给按钮免得误会
      (account && account.source === "tokenbar"
        ? '<button type="button" class="qb-del" data-qb-del="' + escapeHtml(account.id) +
          '" title="从 TokenBar 移除（不影响 Antigravity 里的登录）">×</button>'
        : "") +
      '</div>';
    const body = rows.length
      ? rows.map(row => {
        const eta = fmtEta(row.resetsAt);
        const tip = row.label + " · 剩 " + Math.round(row.remaining) + "%" +
          (eta && eta !== "已重置" ? " · " + eta + " 后重置" : "");
        return '<div class="qb-row" data-reset-at="' + (row.resetsAt || "") + '" title="' + escapeHtml(tip) + '">' +
          '<span class="qb-win">' + escapeHtml(row.label) + '</span>' +
          '<span class="qb-eta">' + etaHtml(row.resetsAt) + '</span>' +
          '<b class="qb-pct is-' + row.tone + '">剩 ' + Math.round(row.remaining) + '%</b>' +
          '<span class="qb-bar"><i class="is-' + row.tone + '" style="width:' + row.remaining.toFixed(1) + '%"></i></span>' +
          '</div>';
      }).join("")
      : '<button type="button" class="qb-query" data-qb-fetch="' + escapeHtml((account && account.id) || "") + '">点击查询实时额度</button>';
    const fetchAttr = ' data-qb-fetch="' + escapeHtml((account && account.id) || "") + '"';
    return '<div class="qb-acct' + (isActive ? ' is-active' : '') +
      '" data-qb-acct="' + escapeHtml((account && account.id) || "") + '"' + fetchAttr + '>' + head + body + '</div>';
  }

  // --------------------------------------------------------------- 添加账号（V5.2）
  // 两条链路：
  //   Codex  → 复用已有 OAuth 设备码授权（配对码 + 官方验证页）
  //   Gemini → 主进程起 127.0.0.1 回环端口，把 Google 登录页交给系统浏览器；
  //            另给「手动粘贴 refresh_token」兜底。

  function clearQuotaAddTimer() {
    if (quotaAdd.timer) { clearInterval(quotaAdd.timer); quotaAdd.timer = null; }
  }

  /** 收起添加面板；cancelRemote 时通知主进程释放配对码 / 关掉回环端口 */
  function closeQuotaAdd(cancelRemote) {
    clearQuotaAddTimer();
    const api = window.dashboard;
    const sessionId = quotaAdd.sessionId;
    const agent = quotaAdd.agent;
    quotaAdd.agent = "";
    quotaAdd.step = "";
    quotaAdd.sessionId = "";
    quotaAdd.code = "";
    quotaAdd.url = "";
    quotaAdd.status = "";
    quotaAdd.token = "";
    quotaAdd.manual = false;
    if (cancelRemote && sessionId && api) {
      const fn = agent === "codex" ? api.codexAuthDeviceCancel : api.antigravityAuthAddCancel;
      if (typeof fn === "function") {
        try { Promise.resolve(fn(sessionId)).catch(() => {}); } catch { /* 忽略 */ }
      }
    }
    renderQuotaBoard();
  }

  function quotaAddPanelHtml(agent) {
    const isCodex = agent === "codex";
    const tone = quotaAdd.step === "error" ? "err" : quotaAdd.step === "done" ? "ok" : "busy";
    const parts = [
      '<div class="qb-addhead"><b>' + (isCodex ? "添加 GPT / Codex 账号" : "添加 Gemini 账号") + '</b>' +
      '<button type="button" class="qb-mini" data-qb-addcancel="1">关闭</button></div>',
      '<div class="qb-addstatus is-' + tone + '">' + escapeHtml(quotaAdd.status || "准备中…") + '</div>'
    ];
    if (isCodex && quotaAdd.code) {
      // 配对码单独占一行：和按钮挤在一起时 8 位码会被折成两行，抄写容易出错
      parts.push('<div class="qb-code"><b>' + escapeHtml(quotaAdd.code) + '</b></div>');
      parts.push('<div class="qb-addrow">' +
        '<button type="button" class="qb-mini" data-qb-addcopy="1">复制配对码</button>' +
        '<button type="button" class="qb-mini" data-qb-addopen="1">打开授权页</button></div>');
    }
    if (!isCodex && quotaAdd.step !== "done") {
      parts.push('<div class="qb-addrow">' +
        '<button type="button" class="qb-mini" data-qb-addopen="1">重开授权页</button>' +
        '<button type="button" class="qb-mini" data-qb-manual="1">' +
        (quotaAdd.manual ? "收起输入" : "手动输入") + '</button></div>');
      if (quotaAdd.manual) {
        parts.push('<div class="qb-addrow qb-addmanual">' +
          '<input class="qb-token" type="password" spellcheck="false" autocomplete="off" placeholder="粘贴 refresh_token" value="' +
          escapeHtml(quotaAdd.token) + '">' +
          '<button type="button" class="qb-mini" data-qb-addtoken="1">保存</button></div>');
      }
    }
    if (quotaAdd.step === "error") {
      parts.push('<div class="qb-addrow"><button type="button" class="qb-mini" data-qb-addretry="' + agent + '">重试</button></div>');
    }
    return '<div class="qb-addpanel" data-add-agent="' + agent + '">' + parts.join("") + '</div>';
  }

  function openQuotaAddUrl() {
    const api = window.dashboard;
    if (!api || !quotaAdd.url) return;
    if (typeof api.openExternal === "function") {
      try { Promise.resolve(api.openExternal(quotaAdd.url)).catch(() => {}); } catch { /* 忽略 */ }
    }
  }

  async function copyQuotaCode() {
    if (!quotaAdd.code) return;
    try {
      await navigator.clipboard.writeText(quotaAdd.code);
      quotaAdd.status = "配对码已复制";
    } catch {
      quotaAdd.status = "复制失败，请手动选中配对码";
    }
    renderQuotaBoard();
  }

  async function startQuotaAdd(agent) {
    const api = window.dashboard;
    if (!api) return;
    closeQuotaAdd(true);
    quotaAdd.agent = agent;
    quotaAdd.step = "starting";
    quotaAdd.status = agent === "codex" ? "正在申请一次性配对码…" : "正在启动 Google 登录…";
    renderQuotaBoard();
    try {
      if (agent === "codex") {
        if (typeof api.codexAuthDeviceStart !== "function") throw new Error("当前版本不支持设备码授权");
        const session = await api.codexAuthDeviceStart();
        if (quotaAdd.agent !== "codex") return; // 申请期间用户已关掉面板
        quotaAdd.sessionId = session.sessionId;
        quotaAdd.code = session.userCode || "";
        quotaAdd.url = session.verifyUrl || "";
        quotaAdd.step = "waiting";
        quotaAdd.status = "在浏览器里输入配对码完成授权（每 " + (session.intervalSec || 5) + " 秒自动检查）…";
        renderQuotaBoard();
        const intervalMs = Math.max(3, Number(session.intervalSec) || 5) * 1000;
        clearQuotaAddTimer();
        quotaAdd.timer = setInterval(() => pollQuotaAdd(), intervalMs);
        openQuotaAddUrl();
      } else {
        if (typeof api.antigravityAuthAddStart !== "function") throw new Error("当前版本不支持添加 Gemini 账号");
        const session = await api.antigravityAuthAddStart();
        if (quotaAdd.agent !== "antigravity") return;
        quotaAdd.sessionId = session.sessionId;
        quotaAdd.url = session.authUrl || "";
        quotaAdd.step = "waiting";
        // 主进程已经代开了浏览器，这里只更新文案
        quotaAdd.status = "已在浏览器打开 Google 登录页，选要添加的号并允许访问…";
        renderQuotaBoard();
        clearQuotaAddTimer();
        quotaAdd.timer = setInterval(() => pollQuotaAdd(), 2000);
      }
    } catch (error) {
      quotaAdd.step = "error";
      quotaAdd.status = "添加失败：" + (error && error.message ? error.message : String(error));
      renderQuotaBoard();
    }
  }

  async function pollQuotaAdd() {
    const api = window.dashboard;
    const agent = quotaAdd.agent;
    const sessionId = quotaAdd.sessionId;
    if (!api || !sessionId || quotaAddPolling) return;
    const fn = agent === "codex" ? api.codexAuthDevicePoll : api.antigravityAuthAddPoll;
    if (typeof fn !== "function") return;
    quotaAddPolling = true;
    try {
      const result = await fn(sessionId);
      // 面板已关 / 已换会话：丢弃迟到结果
      if (quotaAdd.sessionId !== sessionId || quotaAdd.agent !== agent) return;
      const status = result && result.status;
      if (status === "pending") {
        quotaAdd.status = "尚未完成授权，等待中…";
        renderQuotaBoard();
        return;
      }
      if (status === "denied" || status === "expired" || status === "error") {
        clearQuotaAddTimer();
        quotaAdd.step = "error";
        quotaAdd.status = status === "denied"
          ? "授权被拒绝，可重试"
          : status === "expired"
            ? "授权已超时，请重试"
            : "授权失败：" + ((result && (result.error || result.errorDescription)) || "未知原因");
        renderQuotaBoard();
        return;
      }
      if (status === "success") {
        clearQuotaAddTimer();
        const email = (result.account && result.account.email) || result.email || "新账号";
        quotaAdd.step = "done";
        quotaAdd.status = "已添加 " + email;
        quotaAdd.sessionId = "";
        renderQuotaBoard();
        await loadQuotaAccounts();
        warmQuotaBoard(3);
        // 成功后停一会儿再收起，让用户看到结果
        setTimeout(() => { if (quotaAdd.step === "done") closeQuotaAdd(false); }, 2400);
      }
    } catch (error) {
      if (quotaAdd.sessionId === sessionId) {
        quotaAdd.status = "检查失败：" + (error && error.message ? error.message : String(error));
        renderQuotaBoard();
      }
    } finally {
      quotaAddPolling = false;
    }
  }

  async function addQuotaToken() {
    const api = window.dashboard;
    if (!api || typeof api.antigravityAuthAddToken !== "function") return;
    const token = String(quotaAdd.token || "").trim();
    if (!token) {
      quotaAdd.status = "请先粘贴 refresh_token";
      renderQuotaBoard();
      return;
    }
    quotaAdd.step = "starting";
    quotaAdd.status = "正在校验 refresh_token…";
    renderQuotaBoard();
    try {
      const result = await api.antigravityAuthAddToken(token);
      clearQuotaAddTimer();
      quotaAdd.step = "done";
      quotaAdd.status = "已添加 " + ((result && result.account && result.account.email) || "新账号");
      quotaAdd.token = "";
      renderQuotaBoard();
      await loadQuotaAccounts();
      warmQuotaBoard(3);
      setTimeout(() => { if (quotaAdd.step === "done") closeQuotaAdd(false); }, 2400);
    } catch (error) {
      quotaAdd.step = "error";
      quotaAdd.status = "添加失败：" + (error && error.message ? error.message : String(error));
      renderQuotaBoard();
    }
  }

  async function removeQuotaAccount(agent, accountId) {
    const api = window.dashboard;
    if (!api || agent !== "antigravity" || typeof api.antigravityAuthRemove !== "function") return;
    try {
      await api.antigravityAuthRemove(accountId);
      const group = quotaBoard[agent];
      group.accounts = (group.accounts || []).filter(item => item.id !== accountId);
      if (group.activeId === accountId) group.activeId = null;
      renderQuotaBoard();
      loadQuotaAccounts();
    } catch (error) {
      quotaBoard.error = error && error.message ? error.message : String(error);
      renderQuotaBoard();
    }
  }

  function renderQuotaBoard() {
    const body = $("qb-body");
    if (!body) return;
    // 添加账号时整块切过去：侧边栏本来就窄，面板挤在账号列表下面容易被裁掉
    if (quotaAdd.agent) {
      body.innerHTML = quotaAddPanelHtml(quotaAdd.agent);
      return;
    }
    if (!quotaBoard.loaded && !quotaBoard.error) {
      body.innerHTML = '<div class="qb-empty">正在读取本机账号…</div>';
      return;
    }
    // 重渲染会重置滚动位置，先记下来再还原，账号多的时候不会跳回顶部
    const keepScroll = body.scrollTop;
    // 当前正在看哪个平台，就把哪个平台排在最上面，省得每次都要滚动
    const ordered = state.source === "antigravity"
      ? [QUOTA_AGENTS[1], QUOTA_AGENTS[0]]
      : QUOTA_AGENTS;
    body.innerHTML = ordered.map(agent => {
      const group = quotaBoard[agent.key] || { accounts: [], activeId: null };
      const accounts = (group.accounts || []).filter(item => !item.isHidden);
      const detail = state.data && state.data[agent.key];
      const total = detail && detail.totals ? fmtTokens(detail.totals.totalTokens) : "—";
      const collapsed = Boolean(quotaBoard.collapsed[agent.key]);
      const rows = accounts.length
        ? accounts.map(account => quotaAccountHtml(agent.key, account, group.activeId)).join("")
        : '<div class="qb-empty">未检测到账号</div>';
      const footer = '<button type="button" class="qb-add" data-qb-add="' + agent.key + '">＋ 添加账号</button>';
      return '<div class="qb-group" data-agent="' + agent.key + '">' +
        '<button type="button" class="qb-group-head" data-qb-toggle="' + agent.key + '" aria-expanded="' + String(!collapsed) + '">' +
        '<i class="qb-dot" style="background:' + agent.color + '"></i>' +
        '<span class="qb-gname">' + agent.label + '</span>' +
        '<span class="qb-gtotal">' + total + '</span>' +
        '<span class="qb-chev">' + (collapsed ? "▸" : "▾") + '</span>' +
        '</button>' +
        '<div class="qb-group-body"' + (collapsed ? ' hidden' : '') + '>' + rows +
        '<div class="qb-group-foot">' + footer + '</div></div>' +
        '</div>';
    }).join("");
    body.scrollTop = keepScroll;
    tickQuotaBoard();
  }

  /** 每 15 秒只改倒计时文本，不重建 DOM，避免侧边栏闪烁 */
  function tickQuotaBoard() {
    const nodes = document.querySelectorAll("#qb-body .qb-row[data-reset-at]");
    for (const node of nodes) {
      const target = node.getAttribute("data-reset-at");
      if (!target) continue;
      const label = node.querySelector(".qb-eta-t");
      if (!label) continue;
      const text = fmtEta(target);
      if (label.textContent !== text) label.textContent = text;
      node.classList.toggle("is-expired", text === "已重置");
    }
  }

  async function loadQuotaAccounts() {
    const api = window.dashboard;
    if (!api) return;
    try {
      const [codexData, agyData] = await Promise.all([
        typeof api.codexAuthList === "function" ? api.codexAuthList() : Promise.resolve(null),
        typeof api.antigravityAuthList === "function" ? api.antigravityAuthList() : Promise.resolve(null)
      ]);
      quotaBoard.codex = normalizeAccountList(codexData);
      quotaBoard.antigravity = normalizeAccountList(agyData);
      quotaBoard.error = null;
    } catch (error) {
      quotaBoard.error = error && error.message ? error.message : String(error);
    }
    quotaBoard.loaded = true;
    renderQuotaBoard();
  }

  /** 单个账号查官方实时额度：失败只标在这个账号上，不影响其它账号 */
  async function fetchQuotaFor(agent, accountId) {
    const api = window.dashboard;
    if (!api || !accountId) return;
    const fn = agent === "codex" ? api.codexAuthFetch : api.antigravityAuthFetch;
    if (typeof fn !== "function") return;
    quotaBoard.busy = accountId;
    renderQuotaBoard();
    try {
      const entry = await fn(accountId, {});
      const group = quotaBoard[agent];
      const index = group.accounts.findIndex(item => item.id === accountId);
      if (index >= 0 && entry) {
        group.accounts[index] = {
          ...group.accounts[index],
          quota: entry.quota || group.accounts[index].quota,
          planType: entry.planType || group.accounts[index].planType,
          error: entry.error || null
        };
      }
      if (typeof api.getStatus === "function") {
        api.getStatus().then(status => {
          if (status) { state.status = status; if (typeof renderStats === "function") renderStats(); }
        }).catch(() => {});
      }
    } catch (error) {
      const group = quotaBoard[agent];
      const index = group.accounts.findIndex(item => item.id === accountId);
      if (index >= 0) {
        group.accounts[index] = {
          ...group.accounts[index],
          error: error && error.message ? error.message : String(error)
        };
      }
    } finally {
      quotaBoard.busy = "";
      renderQuotaBoard();
    }
  }

  /** 并发池：同时最多跑 concurrency 个任务，避免串行等待太久又不会把接口打爆 */
  async function runPool(items, worker, concurrency = 4) {
    let cursor = 0;
    const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (cursor < items.length) {
        const idx = cursor++;
        await worker(items[idx]);
      }
    });
    await Promise.all(runners);
  }

  /** 顶部刷新：先重读账号清单，再并发把所有可见账号的实时额度拉一遍 */
  async function refreshQuotaBoard() {
    const button = $("qb-refresh");
    if (button) button.dataset.busy = "1";
    try {
      await loadQuotaAccounts();
      const tasks = [];
      for (const agent of QUOTA_AGENTS) {
        const group = quotaBoard[agent.key];
        for (const account of group.accounts) {
          if (!account.isHidden) tasks.push({ agent: agent.key, id: account.id });
        }
      }
      await runPool(tasks, t => fetchQuotaFor(t.agent, t.id), 4);
    } finally {
      if (button) button.dataset.busy = "0";
    }
  }

  /**
   * 首屏补齐：没有缓存额度的账号静默查一次，让「不同账号」一进来就有数字。
   * 并发限量，避免一次开机把接口打爆；失败只标在单个账号上。
   */
  async function warmQuotaBoard(limit) {
    const max = Number(limit) > 0 ? Number(limit) : 6;
    const tasks = [];
    for (const agent of QUOTA_AGENTS) {
      const group = quotaBoard[agent.key];
      for (const account of group.accounts) {
        if (tasks.length >= max) break;
        if (account.isHidden || account.quota || account.error) continue;
        tasks.push({ agent: agent.key, id: account.id });
      }
    }
    await runPool(tasks, t => fetchQuotaFor(t.agent, t.id), 4);
  }

  function bindQuotaBoard() {
    const board = $("quota-board");
    if (!board) return;
    board.addEventListener("click", event => {
      const toggle = event.target.closest("[data-qb-toggle]");
      if (toggle) {
        const key = toggle.getAttribute("data-qb-toggle");
        quotaBoard.collapsed[key] = !quotaBoard.collapsed[key];
        localStorage.setItem("codex.quotaCollapsed", JSON.stringify(quotaBoard.collapsed));
        renderQuotaBoard();
        return;
      }
      // 添加账号面板（优先级高于卡片查询：面板里的按钮都在可点卡片之外）
      const addBtn = event.target.closest("[data-qb-add]");
      if (addBtn) { startQuotaAdd(addBtn.getAttribute("data-qb-add")); return; }
      if (event.target.closest("[data-qb-addcancel]")) { closeQuotaAdd(true); return; }
      if (event.target.closest("[data-qb-addcopy]")) { copyQuotaCode(); return; }
      if (event.target.closest("[data-qb-addopen]")) { openQuotaAddUrl(); return; }
      if (event.target.closest("[data-qb-manual]")) {
        quotaAdd.manual = !quotaAdd.manual;
        renderQuotaBoard();
        return;
      }
      if (event.target.closest("[data-qb-addtoken]")) { addQuotaToken(); return; }
      const retry = event.target.closest("[data-qb-addretry]");
      if (retry) { startQuotaAdd(retry.getAttribute("data-qb-addretry")); return; }
      const del = event.target.closest("[data-qb-del]");
      if (del) {
        const groupNode = del.closest("[data-agent]");
        removeQuotaAccount(groupNode ? groupNode.getAttribute("data-agent") : "", del.getAttribute("data-qb-del"));
        return;
      }
      const hit = event.target.closest("[data-qb-fetch]");
      if (!hit) return;
      const group = hit.closest("[data-agent]");
      const agent = group ? group.getAttribute("data-agent") : "";
      if (agent) fetchQuotaFor(agent, hit.getAttribute("data-qb-fetch"));
    });
    // 手动令牌输入：重渲染会重建 DOM，先把内容记在状态里
    board.addEventListener("input", event => {
      const input = event.target.closest(".qb-token");
      if (input) quotaAdd.token = input.value;
    });
    const refresh = $("qb-refresh");
    if (refresh) refresh.addEventListener("click", () => { refreshQuotaBoard(); });
  }

  function startQuotaBoard() {
    bindQuotaBoard();
    renderQuotaBoard();
    loadQuotaAccounts().then(() => warmQuotaBoard(6)).catch(() => {});
    if (quotaBoard.timer) clearInterval(quotaBoard.timer);
    quotaBoard.timer = setInterval(tickQuotaBoard, 15_000);
  }
