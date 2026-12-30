  // --------------------------------------------------------------- 科研通签到
  function signMsg(text, isErr) {
    const node = $("m-msg");
    if (!node) return;
    node.textContent = text || "";
    node.hidden = !text;
    node.className = "m-msg" + (isErr ? " err" : "");
  }

  async function loadAbleSci() {
    const d = window.dashboard;
    if (!d || !d.ablesciList) return;
    try {
      const data = await d.ablesciList();
      renderAbleSci(data || { accounts: [] });
    } catch {
      $("m-badge").textContent = "读取失败";
    }
  }

  function renderAbleSci(data) {
    const accounts = Array.isArray(data.accounts) ? data.accounts : [];
    const signed = accounts.filter(a => a.signedToday).length;
    // 顶栏按钮状态
    const dot = $("sign-dot");
    if (accounts.length === 0) {
      $("sign-top-label").textContent = "科研通签到";
      dot.hidden = true;
    } else if (signed === accounts.length) {
      $("sign-top-label").textContent = "今日已签 ✓";
      dot.hidden = false;
    } else {
      $("sign-top-label").textContent = `签到 ${signed}/${accounts.length}`;
      dot.hidden = true;
    }
    // 徽标
    const badge = $("m-badge");
    if (!accounts.length) { badge.textContent = "未配置"; badge.className = "m-badge"; }
    else if (signed === accounts.length) { badge.textContent = "今日已签 ✓"; badge.className = "m-badge done"; }
    else { badge.textContent = `${signed}/${accounts.length} 已签`; badge.className = "m-badge todo"; }
    $("m-sub").textContent = accounts.length
      ? `${accounts.length} 个账号 · ${signed} 已签`
      : "本机加密保存";
    $("m-sign").textContent = accounts.length ? "立即签到" : "添加账号";
    // 账号列表
    const list = $("m-accounts");
    if (!accounts.length) {
      list.innerHTML = '<div class="m-sub" style="margin:0 0 4px">还没有账号，在下方添加。</div>';
    } else {
      list.innerHTML = accounts.map(a => {
        const meta = [];
        if (a.points !== "" && a.points != null) meta.push('积分 <b>' + escapeHtml(a.points) + '</b>');
        if (a.signDays !== "" && a.signDays != null) meta.push('连续 ' + escapeHtml(a.signDays) + ' 天');
        if (!meta.length) meta.push('积分待更新 · 点签到获取');
        return [
          '<div class="m-acct">',
          '  <span style="flex:1;min-width:0">',
          '    <span class="m-mail">' + escapeHtml(a.masked) + '</span>',
          '    <div class="m-meta">' + meta.join(' · ') + '</div>',
          '  </span>',
          '  <span class="m-state' + (a.signedToday ? ' ok' : '') + '">' + (a.signedToday ? '今日已签 ✓' : '待签到') + '</span>',
          '  <button class="m-del" data-id="' + escapeHtml(a.id) + '" title="删除账号" aria-label="删除">×</button>',
          '</div>'
        ].join("");
      }).join("");
    }
  }

  function openSignModal() { $("sign-modal").hidden = false; loadAbleSci(); }
  function closeSignModal() { $("sign-modal").hidden = true; }

  async function doSign() {
    const d = window.dashboard;
    const btn = $("m-sign");
    const state = await d.ablesciList().catch(() => ({ accounts: [] }));
    if (!state.accounts || !state.accounts.length) {
      $("m-email").focus();
      signMsg("请先在下方添加一个科研通账号", true);
      return;
    }
    btn.disabled = true;
    const original = btn.textContent;
    btn.textContent = "签到中…";
    signMsg("");
    try {
      const result = await d.ablesciSign();
      if (!result || !result.results) { signMsg(result && result.summary || "签到未返回结果", true); return; }
      const lines = result.results.map(r => {
        const extra = (r.points !== "" && r.points != null)
          ? "（积分 " + r.points + (r.signDays !== "" && r.signDays != null ? " · 连续 " + r.signDays + " 天" : "") + "）"
          : "";
        return (r.ok ? "✓ " : "✗ ") + (r.masked || "账号") + "  " + r.msg + extra;
      });
      signMsg(result.summary + "\n" + lines.join("\n"), result.results.some(r => !r.ok));
      await loadAbleSci();
    } catch (e) {
      signMsg("签到失败：" + (e && e.message ? e.message : String(e)), true);
    } finally {
      btn.disabled = false;
      btn.textContent = original;
    }
  }

  async function addAbleSciAccount() {
    const d = window.dashboard;
    const email = $("m-email").value.trim();
    const password = $("m-password").value;
    if (!email || !password) { signMsg("请填写邮箱和密码", true); return; }
    const btn = $("m-add");
    btn.disabled = true;
    try {
      const data = await d.ablesciAdd(email, password);
      $("m-email").value = "";
      $("m-password").value = "";
      renderAbleSci(data || { accounts: [] });
      signMsg("账号已添加，密码已加密保存在本机");
    } catch (e) {
      signMsg("添加失败：" + (e && e.message ? e.message : String(e)), true);
    } finally {
      btn.disabled = false;
    }
  }

  function bindSign() {
    $("btn-sign").addEventListener("click", openSignModal);
    $("m-close").addEventListener("click", closeSignModal);
    $("sign-modal").addEventListener("click", event => { if (event.target === $("sign-modal")) closeSignModal(); });
    $("m-sign").addEventListener("click", doSign);
    $("m-add").addEventListener("click", addAbleSciAccount);
    $("m-email").addEventListener("keydown", event => { if (event.key === "Enter") { event.preventDefault(); addAbleSciAccount(); } });
    $("m-password").addEventListener("keydown", event => { if (event.key === "Enter") { event.preventDefault(); addAbleSciAccount(); } });
    $("m-open-site").addEventListener("click", () => window.dashboard.ablesciOpenSite && window.dashboard.ablesciOpenSite());
    $("m-accounts").addEventListener("click", async event => {
      const del = event.target.closest(".m-del");
      if (!del) return;
      try {
        const data = await window.dashboard.ablesciRemove(del.getAttribute("data-id"));
        renderAbleSci(data || { accounts: [] });
        signMsg("账号已删除");
      } catch (e) {
        signMsg("删除失败：" + (e && e.message ? e.message : String(e)), true);
      }
    });
    document.addEventListener("keydown", event => { if (event.key === "Escape" && !$("sign-modal").hidden) closeSignModal(); });
  }

  function bindButtons() {
    $("btn-refresh").addEventListener("click", () => load({ refresh: true }));
    // 会话汇总 / 请求明细两个视图，选择会记住；切视图时收起行内展开
    $("session-tabs").addEventListener("click", event => {
      const button = event.target.closest("button[data-view]");
      if (!button) return;
      state.logView = button.dataset.view;
      localStorage.setItem("codex.logView", state.logView);
      state.openSession = null;
      renderSessions();
    });
    // 点分布行展开四档明细；两个容器共用，重渲染不会重复绑定
    const toggleBarDetail = event => {
      const row = event.target.closest(".bar-row");
      if (!row || !row.querySelector(".bar-detail")) return;
      const key = event.currentTarget === $("models") ? "models" : "projects";
      const name = row.dataset.name;
      state.openBars[key] = state.openBars[key] === name ? null : name;
      if (key === "models") renderModels();
      else renderProjects();
    };
    $("models").addEventListener("click", toggleBarDetail);
    $("projects").addEventListener("click", toggleBarDetail);

    // V3.5：多 Agent 汇总条点击跳转、趋势形态/指标切换、环形图联动、会话筛选
    const syncPressed = (container, attr, val) => {
      if (!container) return;
      for (const btn of container.querySelectorAll("button")) {
        btn.setAttribute("aria-pressed", String(btn.getAttribute(attr) === val));
      }
    };
    const chartTypeEl = $("chart-type");
    if (chartTypeEl) {
      syncPressed(chartTypeEl, "data-type", state.chartType);
      chartTypeEl.addEventListener("click", event => {
        const btn = event.target.closest("button[data-type]");
        if (!btn || btn.dataset.type === state.chartType) return;
        state.chartType = btn.dataset.type;
        localStorage.setItem("codex.chartType", state.chartType);
        syncPressed(chartTypeEl, "data-type", state.chartType);
        renderChart();
      });
    }
    const chartMetricEl = $("chart-metric");
    if (chartMetricEl) {
      syncPressed(chartMetricEl, "data-metric", state.chartMetric);
      chartMetricEl.addEventListener("click", event => {
        const btn = event.target.closest("button[data-metric]");
        if (!btn || btn.dataset.metric === state.chartMetric) return;
        state.chartMetric = btn.dataset.metric;
        localStorage.setItem("codex.chartMetric", state.chartMetric);
        syncPressed(chartMetricEl, "data-metric", state.chartMetric);
        renderChart();
      });
    }
    const agentStrip = $("agent-strip");
    if (agentStrip) {
      agentStrip.addEventListener("click", event => {
        const jump = event.target.closest("[data-jump]");
        if (!jump) return;
        const btn = $("source").querySelector('button[data-source="' + jump.dataset.jump + '"]');
        if (btn) btn.click();
      });
    }
    const bindDonut = (donutId, barKey, listId, renderer) => {
      const box = $(donutId);
      if (!box) return;
      box.addEventListener("click", event => {
        const pick = event.target.closest("[data-pick]");
        if (!pick) return;
        const name = pick.dataset.pick;
        state.openBars[barKey] = state.openBars[barKey] === name ? null : name;
        renderer();
        const row = [...$(listId).querySelectorAll(".bar-row")].find(r => r.dataset.name === name);
        if (row) row.scrollIntoView({ block: "nearest", behavior: "smooth" });
      });
      box.addEventListener("mouseover", event => {
        const node = event.target.closest("[data-idx]");
        if (!node) return;
        const idx = node.dataset.idx;
        for (const s of box.querySelectorAll(".donut-slice")) {
          s.classList.toggle("is-dim", s.dataset.idx !== idx);
        }
      });
      box.addEventListener("mouseleave", () => {
        for (const s of box.querySelectorAll(".donut-slice")) s.classList.remove("is-dim");
      });
    };
    bindDonut("model-donut", "models", "models", renderModels);
    bindDonut("project-donut", "projects", "projects", renderProjects);

    const searchInput = $("session-search");
    if (searchInput) {
      searchInput.addEventListener("input", () => {
        state.sessionQuery = searchInput.value;
        renderSessions();
      });
    }
    const modelSortEl = $("model-sort");
    if (modelSortEl) {
      modelSortEl.addEventListener("click", event => {
        const btn = event.target.closest("button[data-sort]");
        if (!btn || btn.dataset.sort === state.modelSort) return;
        state.modelSort = btn.dataset.sort;
        syncPressed(modelSortEl, "data-sort", state.modelSort);
        renderModels();
      });
    }
    const projectSortEl = $("project-sort");
    if (projectSortEl) {
      projectSortEl.addEventListener("click", event => {
        const btn = event.target.closest("button[data-sort]");
        if (!btn || btn.dataset.sort === state.projectSort) return;
        state.projectSort = btn.dataset.sort;
        syncPressed(projectSortEl, "data-sort", state.projectSort);
        renderProjects();
      });
    }
    const agentFilterEl = $("session-agent-filter");
    if (agentFilterEl) {
      agentFilterEl.addEventListener("click", event => {
        const btn = event.target.closest("button[data-agent]");
        if (!btn || btn.dataset.agent === state.sessionAgent) return;
        state.sessionAgent = btn.dataset.agent;
        syncPressed(agentFilterEl, "data-agent", state.sessionAgent);
        renderSessions();
      });
    }
    const dayPill = $("day-filter-pill");
    if (dayPill) {
      dayPill.addEventListener("click", () => {
        state.selectedDay = "";
        renderHours();
        renderSessions();
      });
    }
    $("hours").addEventListener("click", event => {
      const cell = event.target.closest(".hm-cell[data-day]");
      if (!cell) return;
      const day = cell.dataset.day;
      state.selectedDay = state.selectedDay === day ? "" : day;
      renderHours();
      renderSessions();
    });
    $("chart").addEventListener("click", () => {
      const series = rangeSeries();
      if (state.hover >= 0 && state.hover < series.length) {
        const day = series[state.hover].day;
        state.selectedDay = state.selectedDay === day ? "" : day;
        renderHours();
        renderSessions();
      }
    });
    // 点会话行展开该会话的模型明细（对齐 CC Switch 请求日志的点开形式）
    $("session-body").addEventListener("click", event => {
      const row = event.target.closest("tr.session-row");
      if (!row) return;
      const id = row.dataset.session;
      state.openSession = state.openSession === id ? null : id;
      renderSessionRows();
    });
    $("theme-switch").addEventListener("click", event => {
      const btn = event.target.closest("button[data-theme]");
      if (!btn || !btn.dataset.theme) return;
      state.theme = btn.dataset.theme;
      localStorage.setItem("codex.theme", state.theme);
      themeExplicit = true;
      applyTheme();
      renderAll();
    });
    $("btn-sessions").addEventListener("click", () => {
      if (state.source === "workbuddy" && window.dashboard.openWorkBuddy) window.dashboard.openWorkBuddy();
      else if (state.source === "antigravity" && window.dashboard.openAntigravity) window.dashboard.openAntigravity();
      else window.dashboard.openSessions();
    });
    // 版本号可点：直接在浏览器打开仓库，方便确认「这是哪一版」
    $("app-ver").addEventListener("click", () => {
      const repo = state.meta && state.meta.repo;
      if (repo && window.dashboard.openExternal) window.dashboard.openExternal(repo);
    });
  }

  let resizeTimer;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (state.detail) renderChart();
    }, 120);
  });

  // ---------------------------------------------------------------------
  // V6.2 · iPhone Duo 动态效果引擎：高速滑动/拖拽液态胶囊 + 数值滚动跳动 + 零延迟响应
  // ---------------------------------------------------------------------
  const duoControllers = [];
  const reducedMotionQuery = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  const prefersReducedMotion = () => !!(reducedMotionQuery && reducedMotionQuery.matches);

  function initDuoThumb(container, isNav) {
    if (!container || container.dataset.duoBound) return;
    container.dataset.duoBound = "1";
    container.classList.add("has-duo-thumb");
    const thumb = document.createElement("span");
    thumb.className = "duo-thumb" + (isNav ? " is-nav" : "");
    thumb.setAttribute("aria-hidden", "true");
    container.insertBefore(thumb, container.firstChild);

    let placed = false;
    let placeRaf = 0;
    let dragging = false;
    let dragMoved = false;
    let dragPointerId = null;
    let dragStartX = 0;
    let dragStartY = 0;
    let dragHoverBtn = null;
    let suppressNativeClick = false;
    let programmaticClick = false;

    const place = instant => {
      if (dragging) return;
      const active = container.querySelector('button[aria-pressed="true"]');
      if (!active || active.offsetWidth === 0 || active.offsetHeight === 0) {
        thumb.classList.remove("is-ready");
        placed = false;
        return;
      }
      const x = active.offsetLeft;
      const y = active.offsetTop;
      const w = active.offsetWidth;
      const h = active.offsetHeight;
      if (instant || !placed) {
        thumb.style.transition = "none";
        thumb.style.transform = "translate3d(" + x + "px," + y + "px,0)";
        thumb.style.width = w + "px";
        thumb.style.height = h + "px";
        thumb.classList.add("is-ready");
        placed = true;
        requestAnimationFrame(() => { thumb.style.transition = ""; });
      } else {
        thumb.style.transform = "translate3d(" + x + "px," + y + "px,0)";
        thumb.style.width = w + "px";
        thumb.style.height = h + "px";
        thumb.classList.add("is-ready");
      }
    };

    const schedulePlace = instant => {
      if (placeRaf) return;
      placeRaf = requestAnimationFrame(() => {
        placeRaf = 0;
        place(instant);
      });
    };

    // 支持直接按住液态胶囊拖拽切换选项
    const getButtons = () => [...container.querySelectorAll(":scope > button")].filter(b => b.offsetWidth > 0 && b.offsetHeight > 0);
    const findNearestButton = (cx, cy) => {
      const btns = getButtons();
      let best = null;
      let bestDist = Infinity;
      for (const b of btns) {
        const r = b.getBoundingClientRect();
        const midX = r.left + r.width / 2;
        const midY = r.top + r.height / 2;
        const d = isNav ? Math.abs(cy - midY) : Math.abs(cx - midX);
        if (d < bestDist) { bestDist = d; best = b; }
      }
      return best;
    };

    const moveThumbToPointer = (cx, cy) => {
      const cRect = container.getBoundingClientRect();
      const btns = getButtons();
      if (!btns.length) return;
      const nearest = findNearestButton(cx, cy);
      dragHoverBtn = nearest;
      const w = nearest.offsetWidth;
      const h = nearest.offsetHeight;
      if (isNav) {
        const minY = btns[0].offsetTop;
        const maxY = btns[btns.length - 1].offsetTop + btns[btns.length - 1].offsetHeight - h;
        const y = Math.max(minY, Math.min(maxY, cy - cRect.top - h / 2));
        thumb.style.transform = "translate3d(" + nearest.offsetLeft + "px," + y.toFixed(1) + "px,0)";
        thumb.style.width = w + "px";
        thumb.style.height = h + "px";
      } else {
        const minX = btns[0].offsetLeft;
        const maxX = btns[btns.length - 1].offsetLeft + btns[btns.length - 1].offsetWidth - w;
        const x = Math.max(minX, Math.min(maxX, cx - cRect.left - w / 2));
        thumb.style.transform = "translate3d(" + x.toFixed(1) + "px," + nearest.offsetTop + "px,0)";
        thumb.style.width = w + "px";
        thumb.style.height = h + "px";
      }
    };

    container.addEventListener("click", event => {
      if (suppressNativeClick && !programmaticClick) {
        event.stopPropagation();
        event.preventDefault();
        suppressNativeClick = false;
      }
    }, true);

    container.addEventListener("pointerdown", event => {
      if (event.button !== 0 || event.pointerType === "touch") return;
      if (!event.target.closest("button")) return;
      dragging = true;
      dragMoved = false;
      dragHoverBtn = null;
      dragPointerId = event.pointerId;
      dragStartX = event.clientX;
      dragStartY = event.clientY;
    });

    document.addEventListener("pointermove", event => {
      if (!dragging || event.pointerId !== dragPointerId) return;
      const dist = isNav ? Math.abs(event.clientY - dragStartY) : Math.abs(event.clientX - dragStartX);
      if (!dragMoved && dist < 5) return;
      if (!dragMoved) {
        dragMoved = true;
        thumb.classList.add("is-dragging", "is-ready");
        container.classList.add("is-dragging");
        if (typeof container.setPointerCapture === "function") {
          try { container.setPointerCapture(event.pointerId); } catch {}
        }
      }
      moveThumbToPointer(event.clientX, event.clientY);
    }, { passive: true });

    const endDrag = event => {
      if (!dragging || (event && event.pointerId !== dragPointerId)) return;
      const wasDrag = dragMoved;
      const targetBtn = dragHoverBtn;
      const pid = dragPointerId;
      dragging = false;
      dragMoved = false;
      dragPointerId = null;
      dragHoverBtn = null;
      thumb.classList.remove("is-dragging");
      container.classList.remove("is-dragging");
      if (typeof container.releasePointerCapture === "function") {
        try { if (container.hasPointerCapture(pid)) container.releasePointerCapture(pid); } catch {}
      }
      if (wasDrag) {
        // 先拦截浏览器随后派发的原生 click（避免误触发起点按钮），
        // 再用 programmaticClick 放行我们主动派发的目标按钮 click。
        suppressNativeClick = true;
        setTimeout(() => { suppressNativeClick = false; }, 120);
        if (targetBtn && targetBtn.getAttribute("aria-pressed") !== "true") {
          programmaticClick = true;
          try { targetBtn.click(); } finally { programmaticClick = false; }
        }
        schedulePlace(false);
      }
    };
    container.addEventListener("pointerup", endDrag);
    container.addEventListener("pointercancel", endDrag);
    document.addEventListener("pointerup", endDrag);
    document.addEventListener("pointercancel", endDrag);

    if (typeof MutationObserver === "function") {
      const obs = new MutationObserver(() => schedulePlace(false));
      obs.observe(container, { attributes: true, attributeFilter: ["aria-pressed"], subtree: true, childList: true });
    }
    duoControllers.push(place);
    schedulePlace(true);
  }

  // 数值滚动跳动（解析前缀、数字、单位，保持与原有格式 100% 一致）
  const statPrevValues = new Map();
  let statRollRaf = 0;

  function parseStatNum(text) {
    const raw = String(text || "").trim();
    const match = raw.match(/^([^0-9-]*)(-?[0-9][0-9,]*(?:\.[0-9]+)?)(.*)$/);
    if (!match) return null;
    const numStr = match[2].replace(/,/g, "");
    const value = Number(numStr);
    if (!Number.isFinite(value)) return null;
    const decMatch = match[2].match(/\.(\d+)/);
    return {
      raw,
      prefix: match[1],
      value,
      decimals: decMatch ? decMatch[1].length : 0,
      hasComma: match[2].includes(","),
      suffix: match[3]
    };
  }

  function formatStatNum(meta, val) {
    const fixed = val.toFixed(meta.decimals);
    if (!meta.hasComma) return meta.prefix + fixed + meta.suffix;
    const parts = fixed.split(".");
    parts[0] = Number(parts[0]).toLocaleString("en-US");
    return meta.prefix + parts.join(".") + meta.suffix;
  }

  function animateStatNumbers() {
    const row = $("stat-row");
    if (!row) return;
    const cards = [...row.querySelectorAll(".stat")];
    const items = [];
    for (const card of cards) {
      const labelEl = card.querySelector(".stat-label");
      const numEl = card.querySelector(".stat-num");
      if (!labelEl || !numEl) continue;
      const key = labelEl.textContent.trim();
      const targetText = numEl.textContent.trim();
      const parsed = parseStatNum(targetText);
      const prev = statPrevValues.get(key);
      statPrevValues.set(key, parsed ? { value: parsed.value, suffix: parsed.suffix, prefix: parsed.prefix } : null);
      if (!parsed || prefersReducedMotion()) continue;
      if (!prev || prev.suffix !== parsed.suffix || prev.prefix !== parsed.prefix || Math.abs(prev.value - parsed.value) < 1e-6) continue;
      items.push({ el: numEl, from: prev.value, to: parsed.value, meta: parsed, finalText: targetText });
    }
    if (!items.length) return;
    if (statRollRaf) cancelAnimationFrame(statRollRaf);
    const duration = 260;
    const start = performance.now();
    const tick = now => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      for (const item of items) {
        if (!item.el.isConnected) continue;
        if (t >= 1) item.el.textContent = item.finalText;
        else item.el.textContent = formatStatNum(item.meta, item.from + (item.to - item.from) * eased);
      }
      statRollRaf = t < 1 ? requestAnimationFrame(tick) : 0;
    };
    statRollRaf = requestAnimationFrame(tick);
  }

  function initDuoMotion() {
    initDuoThumb($("source"), true);
    document.querySelectorAll(".range").forEach(el => initDuoThumb(el, false));
    window.addEventListener("resize", () => {
      requestAnimationFrame(() => duoControllers.forEach(fn => fn(true)));
    });

    // 光影随动折射高光（仅在鼠标指针移动时按 rAF 更新，低开销 60fps）
    let activeCard = null;
    let sheenRaf = 0;
    let lastX = 0;
    let lastY = 0;
    const flushSheen = () => {
      sheenRaf = 0;
      if (!activeCard) return;
      const rect = activeCard.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      activeCard.style.setProperty("--mx", (lastX - rect.left).toFixed(1) + "px");
      activeCard.style.setProperty("--my", (lastY - rect.top).toFixed(1) + "px");
      activeCard.style.setProperty("--sheen-o", "0.42");
    };
    document.addEventListener("pointermove", event => {
      if (event.pointerType === "touch") return;
      const target = event.target && event.target.closest ? event.target.closest(".stat, .card, .agent-strip") : null;
      if (activeCard && activeCard !== target) {
        activeCard.style.setProperty("--sheen-o", "0");
      }
      activeCard = target;
      if (!activeCard) return;
      lastX = event.clientX;
      lastY = event.clientY;
      if (!sheenRaf) sheenRaf = requestAnimationFrame(flushSheen);
    }, { passive: true });
    document.addEventListener("pointerleave", () => {
      if (activeCard) activeCard.style.setProperty("--sheen-o", "0");
      activeCard = null;
    });

    // 顶栏随滚动渐进加厚磨砂
    const mainEl = document.querySelector("main");
    const topbarEl = document.querySelector(".topbar");
    if (mainEl && topbarEl) {
      const syncScroll = () => topbarEl.classList.toggle("is-scrolled", mainEl.scrollTop > 10);
      mainEl.addEventListener("scroll", syncScroll, { passive: true });
      syncScroll();
    }

    // 数值滚动跳动监听（仅在 KPI 行重建时运行）
    const statRowEl = $("stat-row");
    if (statRowEl && typeof MutationObserver === "function") {
      const statObs = new MutationObserver(() => animateStatNumbers());
      statObs.observe(statRowEl, { childList: true });
    }

    // 切换数据源 / 时间范围触发轻量动画（不强制同步 reflow，避免阻塞点击）
    let switchTimer;
    const triggerReflow = () => {
      if (!mainEl) return;
      mainEl.classList.remove("is-switching");
      requestAnimationFrame(() => {
        mainEl.classList.add("is-switching");
        clearTimeout(switchTimer);
        switchTimer = setTimeout(() => mainEl.classList.remove("is-switching"), 300);
      });
    };
    ["source", "range"].forEach(id => {
      const el = $(id);
      if (!el) return;
      el.addEventListener("click", event => {
        if (event.target.closest("button")) triggerReflow();
      });
    });

    // 启动屏淡出后重新校准一次所有滑块位置
    const appEl = $("app");
    if (appEl && typeof MutationObserver === "function") {
      const appObs = new MutationObserver(() => {
        if (!appEl.hidden) {
          requestAnimationFrame(() => duoControllers.forEach(fn => fn(true)));
        }
      });
      appObs.observe(appEl, { attributes: true, attributeFilter: ["hidden"] });
    }
  }

  // ---------------------------------------------------------------------
  // 启动
  // ---------------------------------------------------------------------
  // 系统主题变了就跟随；用户手动选过「月之亮面 / 月之暗面」则尊重显式偏好
  if (themeQuery) {
    const onSystemThemeChange = event => {
      if (themeExplicit) return;
      state.theme = event.matches ? "dark" : "light";
      applyTheme();
      renderAll();
    };
    if (themeQuery.addEventListener) themeQuery.addEventListener("change", onSystemThemeChange);
    else if (themeQuery.addListener) themeQuery.addListener(onSystemThemeChange);
  }
  applyTheme();
  buildRangeTabs();
  buildHourTabs();
  buildSourceTabs();
  bindButtons();
  initDuoMotion();
  bindSign();
  bindAuth();
  startQuotaBoard();
  loadAbleSci();
  bindChartHover();

  if (window.dashboard) {
    window.dashboard.onProgress(progress => {
      if (!progress || !progress.total) return;
      const percent = Math.max(6, Math.round((progress.index / progress.total) * 100));
      $("boot-fill").style.width = percent + "%";
      $("boot-text").textContent = "正在解析日志 " + progress.index + " / " + progress.total;
    });
    window.dashboard.getMeta().then(meta => {
      state.meta = meta;
      if (meta && meta.version) $("app-ver").textContent = "v" + meta.version;
    }).catch(() => {});
    window.dashboard.getStatus().then(status => {
      state.status = status;
      if (status) renderStats();
    }).catch(() => {});
    // 主进程后台取到实时额度后会推 status；订阅进来让额度卡自动变「实时」
    if (window.dashboard.onStatus) {
      window.dashboard.onStatus(status => {
        if (!status) return;
        state.status = status;
        renderStats();
        // 主进程后台刷新完额度会把新快照推过来，侧边栏账号卡片跟着重读缓存
        if (typeof loadQuotaAccounts === "function") loadQuotaAccounts();
      });
    }
    load().catch(() => {});
  } else {
    $("boot-text").textContent = "桥接未加载：请通过桌面应用启动";
  }
})();