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

  /** 数据源「今日」各模型 token 用量，按用量降序取前 N 个 */
  function todayModelUsage(source, limit) {
    const detail = state.data && state.data[source];
    if (!detail || !detail.modelDays) return [];
    const bucket = detail.modelDays[localDayKey(new Date())];
    if (!bucket) return [];
    return Object.entries(bucket)
      .map(([model, value]) => ({ model, tokens: Number(value && value.totalTokens) || 0 }))
      .filter(item => item.tokens > 0)
      .sort((a, b) => b.tokens - a.tokens)
      .slice(0, Number(limit) || 3);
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
      escapeHtml((account && account.email) || "未命名账号") + '</span>' + tag + '</div>';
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
    // 没有缓存额度时整张卡片都可点，比只点小按钮好按
    const fetchAttr = rows.length ? "" : ' data-qb-fetch="' + escapeHtml((account && account.id) || "") + '"';
    return '<div class="qb-acct' + (isActive ? ' is-active' : '') +
      '" data-qb-acct="' + escapeHtml((account && account.id) || "") + '"' + fetchAttr + '>' + head + body + '</div>';
  }

  function renderQuotaBoard() {
    const body = $("qb-body");
    if (!body) return;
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
      const models = todayModelUsage(agent.key, 3);
      const modelLine = models.length
        ? '<span class="qb-models-tag">今日</span>' + models.map(item =>
          '<span class="qb-model" title="' + escapeHtml(item.model) + '">' +
          '<b>' + escapeHtml(item.model) + '</b>' + fmtTokens(item.tokens) + '</span>').join("")
        : '<span class="qb-models-tag">今日暂无用量</span>';
      const rows = accounts.length
        ? accounts.map(account => quotaAccountHtml(agent.key, account, group.activeId)).join("")
        : '<div class="qb-empty">未检测到账号</div>';
      return '<div class="qb-group" data-agent="' + agent.key + '">' +
        '<button type="button" class="qb-group-head" data-qb-toggle="' + agent.key + '" aria-expanded="' + String(!collapsed) + '">' +
        '<i class="qb-dot" style="background:' + agent.color + '"></i>' +
        '<span class="qb-gname">' + agent.label + '</span>' +
        '<span class="qb-gtotal">' + total + '</span>' +
        '<span class="qb-chev">' + (collapsed ? "▸" : "▾") + '</span>' +
        '</button>' +
        '<div class="qb-group-body"' + (collapsed ? ' hidden' : '') + '>' + rows +
        '<div class="qb-models">' + modelLine + '</div></div>' +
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

  /** 顶部刷新：先重读账号清单，再串行把所有账号的实时额度都拉一遍 */
  async function refreshQuotaBoard() {
    const button = $("qb-refresh");
    if (button) button.dataset.busy = "1";
    try {
      await loadQuotaAccounts();
      for (const agent of QUOTA_AGENTS) {
        const group = quotaBoard[agent.key];
        for (const account of group.accounts) {
          if (account.isHidden) continue;
          await fetchQuotaFor(agent.key, account.id);
        }
      }
    } finally {
      if (button) button.dataset.busy = "0";
    }
  }

  /**
   * 首屏补齐：没有缓存额度的账号静默查一次，让「不同账号」一进来就有数字。
   * 串行 + 限量，避免一次开机把接口打爆；失败只标在单个账号上。
   */
  async function warmQuotaBoard(limit) {
    let budget = Number(limit) > 0 ? Number(limit) : 6;
    for (const agent of QUOTA_AGENTS) {
      const group = quotaBoard[agent.key];
      for (const account of group.accounts) {
        if (budget <= 0) return;
        if (account.isHidden || account.quota || account.error) continue;
        budget -= 1;
        await fetchQuotaFor(agent.key, account.id);
      }
    }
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
      const hit = event.target.closest("[data-qb-fetch]");
      if (!hit) return;
      const group = hit.closest("[data-agent]");
      const agent = group ? group.getAttribute("data-agent") : "";
      if (agent) fetchQuotaFor(agent, hit.getAttribute("data-qb-fetch"));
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
