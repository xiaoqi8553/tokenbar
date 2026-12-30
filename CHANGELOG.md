# Changelog

All notable changes to this project will be documented in this file. Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), adheres to [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html).

2.x 及更早版本的完整记录见 [CHANGELOG-2x.md](./CHANGELOG-2x.md)。

## [6.3.0] - 2026-12-30

### Fixed

- **修复滑块拖拽到目标项后「不能停止 / 弹回原位」**：`endDrag()` 此前在调用 `targetBtn.click()` 前注册了捕获阶段拦截器，导致主动派发的点击被自己吞掉；现改用 `suppressNativeClick` + `programmaticClick` 双标志区分原生误触与目标切换，并加上 `setPointerCapture`，松手即精准停靠并切换视图。
- **收敛鼠标跟随光圈**：高光半径从 `280px` 大光斑收束为细腻的 `112px` 玻璃微光（去掉蓝色光晕与过强透明度），视觉更克制耐看。

### Removed

- **深度瘦身（结构减负）**：
  - 彻底移除已废弃的迷你托盘小窗链路：`desktop/popover.html`、`desktop/preload.cjs`、`desktop/core/ipc/popover.cjs`、`scripts/dev-popover-mock-preload.cjs`、`scripts/dev-popover-shot.cjs`、`docs/shots/popover.png` 及 `main.cjs / windows.cjs / tray.cjs / stores.cjs / diagnostics.cjs / constants.cjs / builder.config.cjs` 中的全部 popover 残留代码（保留完整看板共用的 `ablesci:*` 签到 IPC，并收归 `desktop/core/ipc/dashboard.cjs`）。
  - 删除 `render.js` 中 0 引用的 `distDetail()` 与 `layout.css` 中 `.range.source` / `.sign-top` / `.price-link` / `.is-moving` 死样式，并合并多处重复定义的 CSS 选择器。

## [6.2.1] - 2026-12-30

### Fixed

- **修复「活跃时段」与「会话记录」卡片被纵向压扁看不见的问题**：V6.1 为高光随动给 `.card` 添加 `overflow: hidden` 后，在 `main` 纵向 flex 容器里默认允许压缩（`flex-shrink: 1`），导致底部两张卡片高度坍缩。现为 `main > *` 与 `.card` / `.stat` / `.agent-strip` 显式设置 `flex-shrink: 0`，恢复完整显示与正常滚动。

## [6.2.0] - 2026-12-30

### Added

- **滑块拖拽切换**：左侧导航栏与所有 `.range` 分段控件支持直接按住毛玻璃胶囊拖拽滑向目标选项，松手即弹簧吸附并切换视图（带 `is-dragging` 高亮与防误触点击保护）。
- **数值滚动跳动（`animateStatNumbers`）**：切换数据源、时间范围或刷新时，顶部 KPI 卡片数值（含 `$`、千分位、`K/M/B`、`%` 等格式）按 `easeOutCubic` 流畅滚动过渡（尊重 `prefers-reduced-motion`）。

### Fixed

- **大幅降低点击延迟与掉帧（GPU 合成性能优化）**：
  - 移除持续在 14 层毛玻璃下方重绘的 `body::before` `filter: blur(24px)` 动画；
  - 保留外框悬浮壳体（`.sidebar` / `.topbar` / `.statusbar` / `.sign-modal`）的 `backdrop-filter: blur(18px)` 玻璃模糊，移除内层卡片重复叠加的 live `backdrop-filter`，消除 Windows Chromium 下点击卡顿；
  - 移除 `triggerReflow()` 的同步强制重排（`void mainEl.offsetWidth`）并合并 `initDuoThumb` 重复测量，滑块响应提速至 `0.26s` 干脆弹簧。

## [6.1.0] - 2026-12-30

### Added

- **iPhone Duo 动态液态玻璃与物理弹簧交互**：
  - **滑动液态胶囊指示器（`duo-thumb`）**：左侧导航栏（总览 / Codex / Antigravity / WorkBuddy）及全部胶囊分段控件（时间范围、图表形态/指标、排序、时段、筛选、主题）均改为物理弹簧滑动的毛玻璃滑块，支持窗口缩放与首次展开自动校准。
  - **光影随动高光折射（Liquid Glass Specular Sheen）**：鼠标移过卡片时，按 `requestAnimationFrame` 实时追踪光斑高光位置，呈现更接近 iOS 27 / iPhone Duo 的玻璃折射质感。
  - **环境光流动与滚动渐进加厚**：背景环境光柔和呼吸流动；滚动主画布时顶栏自动加厚磨砂并加深阴影（`.topbar.is-scrolled`）。
  - **弹簧流变与触感按压**：切换数据源或时间范围触发交错弹簧入场；分布行展开明细平滑下滑；按钮与胶囊增加按压回弹缩放；进度条/圆环改用弹簧阻尼过渡，并尊重系统 `prefers-reduced-motion` 设置。

## [6.0.0] - 2026-12-30

### Changed

- **全面升级为 iPhone Duo / iOS 27「Liquid Glass 液态玻璃」视觉风格（默认浅色）**：
  - **悬浮竖排玻璃侧栏（Vertical Glass Dock）**：左侧导航重构为独立悬浮的圆角毛玻璃停靠栏，与主画布保留呼吸间距；选中项使用带高光描边的发光胶囊高亮，保留原有 Agent 品牌色与多账号额度面板。
  - **冰雾浅色 / 黑曜深色双套液态玻璃材质**：背景引入柔和冷调环境光渐变，卡片统一使用 `backdrop-filter` 毛玻璃、`1px` 细腻内高光描边、连续曲率大圆角（Squircle）与柔和景深阴影。
  - **胶囊分段控件与双栏对称画布**：顶栏、底栏与趋势/分布/会话卡片均改为悬浮玻璃容器；时间范围与视图切换统一为圆角胶囊滑块，保持固定宽度与位置不跳动。
  - **默认浅色主题**：首次启动 V6.0 自动切到浅色「冰雾液态玻璃」主题，仍支持在侧栏底部随时切换「月之亮面 / 月之暗面」并持久记住偏好。

## [5.2.6] - 2026-12-23

### Fixed

- WorkBuddy 今日积分按本地日期累计，积分卡保留最多一位小数（感谢 [@xiaoliu66](https://github.com/xiaoliu66) 的 [PR #2](https://github.com/xiaoqi8553/tokenbar/pull/2)）。
- WorkBuddy 对跨文件部分重叠的 step 逐条去重，同时修正积分、Token、模型/项目和速度统计；缓存会在前序日志变化时重新核对。
- 模型、项目及总览的等价费用保留缓存写入成本，避免模型总计低于已完整归属的项目费用。
- 补齐 Gemini Helium 的 Google Gemini API Standard 单价，每百万 token 输入 $1.50、缓存命中 $0.075、输出 $7.50。
- 更新模型/项目分布的桌面冒烟测试及回归测试，与 v5.2.5 的双向占比界面一致，修复过期断言导致的 Windows CI 失败。

## [5.2.5] - 2026-12-21

### Changed

- **「模型分布」展开改为展示各项目用量占比**：与「项目分布」对称——移除晦涩的「新增输入 / 缓存命中 / 输出」一行，改为简洁汇总（请求 / 花费 / 速度）加上该模型在各项目中的占比条、Token 数与花费。

## [5.2.4] - 2026-12-17

### Fixed

- **修复切换 Antigravity 账号后顶部额度卡仍显示已用完旧账号的问题**：
  - 当系统钥匙串未命中凭据时，`antigravity-quota-store` 原先未读取 Antigravity 本地的 `app_storage.json`（`agy.onboarding.lastLoginUsername`），导致 `activeId` 总是退回账号列表第一个（已用完的旧账号）。现已支持自动匹配当前登录邮箱，若仍无显式激活标记则优先展示仍有剩余额度的账号。
  - 侧边栏所有账号卡片均支持点击刷新并同步到顶部额度卡。

## [5.2.3] - 2026-12-15

### Fixed

- **补齐剩余 5 个未识别模型定价**：
  - `gpt-6.2-sol`（`$2.00` 输入 / `$0.10` 缓存命中 / `$10.00` 输出 / `$2.50` 缓存写入）
  - `gpt-6.2-astra`（`$8.00` 输入 / `$0.40` 缓存命中 / `$40.00` 输出 / `$10.00` 缓存写入）
  - `claude-opus-5-5`（含 `-medium` 等档位后缀，`$4.00` 输入 / `$0.20` 缓存命中 / `$20.00` 输出 / `$5.00` 缓存写入）
  - `gpt-reserve` 与 `codex-auto-review`（按 `$2.00 / $0.10 / $10.00` Sol 档位估算）

## [5.2.2] - 2026-12-15

### Fixed

- **补充 `gpt-6.3-astra` / `gpt-6.3-astra-fast` 官方定价**：此前内置价格表只有 `gpt-6-astra`，导致 `gpt-6.3-astra` 未命中而退回 `未知模型` 兜底价（人民币 4 / 0.4 / 12 元每百万 tokens，折合仅 ~$0.55 / $0.055 / $1.67 美元）；现已补充 OpenAI 官方刊例价（`$8.00` 输入 / `$0.40` 缓存命中 / `$40.00` 输出，Fast 档 `$16 / $0.80 / $80`）。

## [5.2.1] - 2026-12-11

### Fixed

- **大幅提升刷新速度（毫秒级增量刷新）**：
  - 修复 `dashboard:refresh`、`dashboard:workbuddy-refresh` 与 `dashboard:antigravity-refresh` 每次点击刷新都传 `full: true` / `force: true` 导致从磁盘全量重扫数百个未变更日志与 SQLite 库的问题，改为按 `size / mtimeMs` 增量跳过未变化文件；同时将实时额度网络请求改为后台非阻塞推送，不再卡住刷新按钮。
  - 将侧边栏额度面板 `refreshQuotaBoard()` / `warmQuotaBoard()` 的账号查询由逐个串行改为 4 并发池请求，避免多账号刷新耗时叠加。

### Changed

- **侧边栏额度面板去掉「今日模型用量」行**：每个 Agent 分组底部原来还会列 `今日 · 模型 token`，与右侧顶部总量卡、用量趋势重复，且挤占账号卡高度；现只保留额度窗口与添加账号按钮。

## [5.2.0] - 2026-12-06

**V5.2 额度面板「添加账号」**：Codex 与 Gemini 都能在侧边栏里自己加号，不用再去改 CC Switch 或翻钥匙串。

### Added

- **分组底部「＋ 添加账号」**：每个 Agent 分组下面一个按钮，点了面板原地切成添加流程，加完自动回到账号列表。
- **GPT / Codex 添加**：复用已有的 OAuth 设备码授权——点开就有一次性配对码，自动打开官方验证页，浏览器里确认后新账号落到 `~/.codex/XQ_acc/<邮箱>/auth.json`，不动当前正在用的登录。
- **Gemini / Antigravity 添加（浏览器 OAuth）**：主进程在 `127.0.0.1` 上起一个临时回环端口，把 Google 登录页交给系统浏览器；`prompt=consent select_account` 保证每次都能挑另一个号。回调拿到 code 后换 refresh_token，5 分钟没完成自动关端口。
- **手动粘贴 refresh_token 兜底**：拿不到浏览器回调（公司代理、无 GUI）时可用，先真刷一次令牌验有效性再落盘。
- **自管账号表**：`userData/data/antigravity-accounts.json`，refresh_token / id_token 经 `safeStorage`（不可用时降级本机派生 AES-256-GCM）加密后存储，文件里没有明文令牌；`list()` 只回脱敏邮箱。
- **移除按钮**：只有自己加的号在卡片右侧给「×」（hover 出现），移除不影响 Antigravity 里的登录；钥匙串 / CC Switch 来的只读账号不给按钮。
- **refresh_token 轮换回写**：Google 在续期时换新 refresh_token 时，额度模块把新令牌回写自管账号表，避免下次启动拿着作废的旧令牌。

### Changed

- **`antigravity-quota-store.discover()` 增加第三个账号来源**：自管账号排在最前（`source: "tokenbar"`），与钥匙串、`~/.cc-switch/agy_accounts.json` 按 refresh_token / sub 去重；被钥匙串认出的自管账号仍保留 `tokenbar` 标记。

### Fixed

- **添加面板在矮窗口里被裁掉**：面板改为整块接管额度区（而不是挤在账号列表下面），600px 窗高下也能完整显示配对码与按钮。

## [5.1.0] - 2026-12-05

**V5.1 侧边栏账号额度面板**：把原来两条「总量微缩条」换成可展开的账号面板，一眼看清每个账号每个额度窗口还剩多少、多久重置。

### Added

- **侧边栏账号额度面板**：按 `Agent → 账号 → 额度窗口` 三层展开。Codex 显示 5 小时与每周两档；Antigravity 按官方档位逐条列出（Gemini 5 小时 / 每周、Argon 每周、Claude/GPT 5 小时 / 每周），每行带剩余比例、进度条与重置倒计时（`3h 52m` / `5d 12h` / `已重置`）。
- **今日模型用量**：每个 Agent 分组底部列出今日 token 用量最高的 3 个模型，账号与模型放在同一屏，不用再切到分布卡。
- **倒计时自动走字**：15 秒刷新一次文本，只改数字不重建 DOM，面板不闪；过期的窗口自动置灰标「已重置」。
- **多账号同屏 + 按需查询**：本机检测到的 Codex / Antigravity 账号全部列出，已隐藏账号不参与展示；没有缓存额度的账号给「点击查询实时额度」，查到就替换成实时档位，失败只标在该账号上。
- **分组折叠**：每个 Agent 分组可单独收起，折叠状态记在本地；面板顶部一键刷新两组当前账号。

### Changed

- **额度展示口径改为「剩余」**：与看板额度卡的「剩余 XX% · 节奏状态」一致，配色按剩余量分档（≤10% 红、≤30% 橙、其余绿），比原来的「已用百分比 + 固定色」更容易判断紧不紧张。
- **分组顺序跟随当前标签页**：正在看 Antigravity 时 Antigravity 排在最上面，看总览或 Codex 时 Codex 在前。

### Fixed

- **账号多时底栏被挤出视野**：额度面板改为可压缩容器，账号再多也只让面板内部滚动，底部「实时额度 / 科研通签到 / 主题」始终可见。
- **黄金快照随日期变红**：`baseline-golden.test.js` 的日历桶依赖真实日期，隔天必失败；现把时钟钉在固定时刻，快照只校验数据口径，不再受「今天是几号」影响。

## [5.0.0] - 2026-12-03

**V5.0 交互式分析与口径统一大版本**：修复工具栏跳动、总览额度口径不统一与时段标题图标丢失问题，并全面增强多维交互筛选与图表细节。

### Fixed

- **固定趋势图工具栏位置**：`.card-head` 左侧标题区设置 `flex: 1; min-width: 0`，右侧工具组固定 `margin-left: auto; flex: none`，切换「用量 / 花费」时按钮不再左右跳动。
- **统一总览 Codex 与 AGY 额度卡片口径**：两张额度卡采用一致的窗口徽标（`5h · 实时`）、底部格式（`剩余 XX% · 节奏状态`）与双行提示（次级窗口 + 重置时刻）。
- **修复「活跃时段」标题图标丢失**：将动态文本拆入 `#hour-title-text`，切换时段/热力图不再覆盖 `<svg>` 时钟图标。

### Added

- **趋势图均值参考线 + 点击日期联动筛选**：在「用量趋势」新增区间日均虚线；点击趋势图或热力图任意日期格子，即可联动筛选该日会话（支持顶部胶囊一键清除）。
- **分布卡多维排序**：「模型分布」与「项目分布」新增 `用量 / 花费 / 速度` 排序切换。
- **总览会话 Agent 筛选与来源标记**：「会话记录」新增 `全部 / Codex / AGY / WB` 筛选胶囊，并在每行标注对应平台色点。

## [4.0.3] - 2026-11-30

### Fixed

- **修复切换到「热力图」后界面重叠卡顿且无法切回「用量 / 速度」的问题**：`.hours` 原先固定 `height: 96px; align-items: flex-end`，导致约 `145px` 高的 20 周热力图向上溢出并遮挡 `.card-head` 与 `#hour-tabs` 按钮；现通过 `.hours.is-heatmap { display: block; height: auto; }` 自适应高度，并将热力图网格改为铺满卡片宽度的响应式列宽，同时移除 140 个单元格的过渡动画以消除卡顿。

## [4.0.2] - 2026-11-30

### Fixed

- **修复「总览」里 Codex 额度窗口用量统计成全平台总和的问题**：`windowTokens()` 原先读取当前选项卡的 `state.detail.dailyHours`，在「总览」视图下会把 Antigravity 与 WorkBuddy 的用量一并计入 Codex 5 小时窗口；现改为显式读取 `state.data.codex.dailyHours`。

## [4.0.1] - 2026-11-28

### Fixed

- **修复「总览」区间花费偏低的问题**：`buildOverviewDetail()` 合并多数据源单价表时，原先 `Object.assign(pricing, detail.pricing)` 会用后加载数据源的 `pricing.models` 整包覆盖先加载的数据源，导致 Codex 等模型退回兜底单价；现已改为深度合并 `pricing.models`，使「总览」区间花费、模型花费与各平台合计完全一致。

## [4.0.0] - 2026-11-28

**V4.0 架构级重塑：左侧边栏工作台 + 托盘直达完整看板 + 高对比度三色视觉体系**。

### Changed

- **全新左侧边栏工作台（Sidebar + Bento Workspace）**：告别传统单栏堆叠布局，引入固定左侧边栏（品牌区、带实时用量的垂直数据源导航、常驻额度微缩条、账号/签到/主题工具栏）与右侧自适应 Bento 画布，信息层次更清晰。
- **取消简略小窗拦截，点击托盘直达完整看板**：启动应用或点击系统托盘图标直接打开/切换完整看板大窗（`toggleWindow`），不再先弹出简略小窗再二次点击跳转。
- **高对比度 Agent 配色**：为三大平台重构高区分度专属色——Codex 靛紫（`#6366f1`）、Antigravity 琥珀金（`#f59e0b`）、WorkBuddy 翡翠绿（`#10b981`），多平台占比条一目了然。

## [3.5.0] - 2026-11-28

**V3.5 界面与交互全面升级**：围绕「图形化视觉密度 + 深度交互体验」重构看板视觉层，大幅提升图表丰富度、数据可读性与多维联动能力。

### Added

- **多 Agent 占比可视化条（总览专属）**：在「总览」顶部新增 Codex / Antigravity / WorkBuddy 三色比例构成条与品牌卡片，点击任一 Agent 卡片或色块即可直接跳转到对应数据源选项卡。
- **指标卡迷你趋势图（Sparklines）**：为「累计用量」「等价花费」「输出速度」等指标卡嵌入最近 14 天 SVG 面积折线图，配合额度卡环形仪表，实现全卡片图形化。
- **趋势图双模式切换**：新增「曲线 / 柱状（按新增输入 / 缓存 / 输出三色堆叠）」与「用量 / 花费（USD）」实时切换。
- **交互式环形分布图（Donut Chart）**：「模型分布」与「项目分布」顶部新增多色 SVG 环形图与图例，悬停高亮对应扇区，点击扇区或图例自动定位并展开下方明细行。
- **20 周贡献热力图**：在「活跃时段」新增「热力图」视图，按周 × 星期网格展示近 140 天活跃强度，悬停可查看每日 Token、花费与请求数。
- **会话实时搜索**：在「会话记录」右上角新增搜索框，支持按项目名、路径或模型名实时过滤会话。

### Changed

- **Bento 质感与氛围光效**：升级顶栏毛玻璃效果、环境径向光晕与卡片悬停微动效，整体视觉层次更通透立体。

## [3.3.0] - 2026-11-28

新增 **「总览」全平台聚合视图**、**项目内模型分布占比明细**，统一顶栏品牌区宽度与数据源对称布局，并升级 **Codex / Antigravity / WorkBuddy** 官方品牌矢量图标。

### Added

- **「总览」聚合选项卡**：顶栏新增「总览」作为默认入口（顺序：`总览`、`Codex`、`Antigravity`、`WorkBuddy`），合并展示三大平台的今日/累计用量、等价花费、输出速度、日趋势、模型/项目分布、活跃时段与会话明细，并同屏呈现 Codex 与 Antigravity 实时额度。
- **项目内模型占比明细**：在三大数据源聚合层新增 `projectModelDays` 维度；点击「项目分布」任一项目展开后，除四档 token 汇总外，还会展示该项目在当前时间区间内各模型的使用占比条、Token 数与花费。

### Fixed & Changed

- **顶栏对称与稳定性修复**：固定左侧品牌区宽度（`224px`）与统一三段式副标题格式（用量 · 花费 · 天数），彻底消除切换数据源时顶栏选项卡左右跳动的问题；四个数据源按钮采用等宽对称排版。
- **官方品牌图标升级**：将 Codex 替换为 OpenAI 六瓣结矢量图标，Antigravity 替换为官方 A 形拱门图标，WorkBuddy 替换为品牌圆角方标 W 图标，总览使用四宫格仪表图标。

## [3.2.1] - 2026-11-26

全面重塑桌面看板与托盘弹窗视觉及交互精简：去除冗长解释性文案，增加环形仪表、分段构成条与图标体系。

### Changed

- **视觉与图形化升级**：
  - **看板指标卡**：额度卡（Codex 5h / 7 天与 Antigravity Gemini / Claude）新增 SVG 环形进度仪表；今日用量 / 累计用量增加「新增输入 / 缓存 / 输出」三色分段构成条与昨日对比涨跌胶囊；所有卡片标题与顶栏数据源按钮、模块标题统一配备 SVG 图标。
  - **分布条**：模型与项目分布由单色条升级为三段比例构成条，直观展示输入、缓存命中与输出构成。
  - **托盘弹窗**：Codex 额度改版为双列并排环形仪表卡片，精简文案与倒计时格式（`4h 23m` / `剩余% · 正常`）。
  - **文案去冗余**：清理卡片、弹窗、空态、提示语与模态框中的解释性长句，突出关键数值与图标状态。

## [3.2.0] - 2026-11-26

新增 **Antigravity 官方实时额度查询与展示**（对齐 CC Switch `agy_account` 口径），支持 Gemini 与 Claude / GPT 双额度池、5 小时 / 每周 / Argon 窗口与套餐档位显示，单元测试扩展到 **120** 个。

### Added

- **Antigravity 凭据读取与额度查询**：新增 `desktop/data/antigravity-quota-store.cjs`，只读读取系统钥匙串 `gemini:antigravity`（Windows 凭据管理器 / macOS Keychain）及 `~/.cc-switch/agy_accounts.json`，按 CC Switch 协议请求 `https://daily-cloudcode-pa.googleapis.com/v1internal`（`:loadCodeAssist` + `:retrieveUserQuotaSummary`），支持提取套餐（`AI Pro`、`AI Ultra 5x/20x`、`Free`、`Paid`）以及 `gemini-5h`、`gemini-weekly`、`gemini-argon-wtu-weekly`、`3p-5h`、`3p-weekly` 五个官方额度桶。
- **令牌无损续期缓存**：`access_token` 临近过期或返回 401 时使用 Antigravity OAuth 客户端静默续期，续期副本仅缓存在 `%APPDATA%/TokenBar/data/antigravity-quota-cache.json`，绝不回写系统钥匙串或 CC Switch 原文件。
- **桌面全链路额度展示**：
  - **看板 Antigravity 标签**：新增 `Gemini 额度` 与 `Claude / GPT 额度` 两张实时进度卡，展示最紧张窗口占比、剩余百分比、重置时刻、消费节奏与另一窗口余量。
  - **托盘弹窗与右键菜单**：弹窗显示 `Antigravity 额度` 双进度条与套餐徽标，托盘右键菜单同步显示 Gemini / Claude 剩余百分比。
  - **实时额度管理弹窗**：新增 `antigravity-auth:*` IPC 通道，在「实时额度」面板展示 Antigravity 账号脱敏邮箱、套餐与各窗口详情并支持点击手动刷新。

### Fixed

- 修正看板顶栏「实时额度」「科研通签到」按钮在三数据源并排时的换行问题（补充 `white-space: nowrap`）。

## [3.1.0] - 2026-11-26

新增 **Antigravity** 数据源完整支持（对齐 CC Switch 计算口径），零新增生产依赖，单元测试扩展到 **115** 个。

### Added

- **Antigravity 多根目录日志扫描**：新增 `desktop/data/antigravity-store.cjs`，自动扫描 `~/.gemini/antigravity-cli`、`~/.gemini/antigravity`、`~/.gemini/antigravity-acp`、`~/.cc-switch/agy/*/antigravity-cli` 与 `~/.t3/{userdata,dev}/providers/antigravity/*/antigravity-acp`（支持 `ANTIGRAVITY_HOME` / `AGY_HOME` 覆盖），按会话 ID 与文件大小/修改时间跨目录去重并支持增量缓存。
- **零依赖 SQLite + Protobuf 伴生解码**：新增 `desktop/data/antigravity-native.cjs`，通过 Node / Electron 内置 `node:sqlite` 以只读方式读取 `conversations/<id>.db` 与 `conversation_summaries.db`，并内置轻量 Protobuf Wire 解析器提取真实模型 / `-tiered` 档位（field `19` / `21`）、`first_token` 首字延迟（TTFT）与 `streaming` 耗时，准确识别 Orchestrator 与 Worker 子代理调用。
- **CC Switch 同口径定价与模型归一化**：在 `desktop/data/pricing.cjs` 补充 Google Gemini 4 / 3.x / 2.x 与 Anthropic Claude USD 单价及 `cacheWrite` 分档计费，支持 `models/` / 厂商前缀、`claude-*` 命名规整、`-thinking` / 档位后缀裁剪、`-tiered` 精确回退与 `-flash-lite` 防误匹配。
- **三数据源桌面看板与弹窗联动**：主进程（`ctx.agyStore`、30 秒定时刷新）、托盘弹窗（`#d-agy` 行与合算美元花费 `#d-cost`）、看板顶栏三数据源切换（`Codex | WorkBuddy | Antigravity`）、首字延迟（TTFT 中位数）指标展示与 `dashboard:antigravity-*` IPC 通道全面接入。
- **自动化测试与冒烟验证**：新增 7 项 `tests/antigravity-store.test.js` 单元测试，并在 `scripts/desktop-smoke.js` 加入三源切换与 Antigravity 用量渲染端到端验证。

### Changed

- **Antigravity 原生 Token 口径转换**：兼容 Antigravity 原生 `transcript_full.jsonl`（`input_tokens` 为不含缓存的新增输入、`output_tokens` 已含 thinking、`PLANNER_RESPONSE` + `DONE` 过滤、`step_index` 覆写取末条与 `agy:<session>:<step>` 去重），入库映射为 `inputTokens = rawInput + cacheRead`，使看板各卡片与费用估算严格对齐 CC Switch 且不重复扣减。
- **文档与构建产物更新**：同步更新 `README.md`、`package.json` 描述、`scripts/verify-artifact.cjs` 白名单、`scripts/artifact-manifest.json` 与 `docs/shots/` 截图。

## [3.0.0] - 2026-11-24

品质升级波次：数据层、UI 构建、授权流程、去重口径、可观测性与发布工程一起收口。测试 **108** 个，生产依赖 **0** 个。

### Added

- **README 图文重塑，去掉 AI 腔。** 用户原话：「GitHub 页面现在丑、文字一看就是 AI 写的。」按成熟开源项目的句式骨架重写，主文中文、金额一律 `$`；补上明暗双图与截图目录说明，新增 `scripts/capture-shots.js`（`npm run docs:shots`）生成 `docs/shots/` 下五张图。
- **UI 构建注入**：看板 / 弹窗的静态资源改为构建期注入，版本与资源引用不再靠手改 HTML 保持一致。
- **OAuth 状态机**：设备码授权从散落的状态判断收敛成显式状态机（申请 → 待确认 → 成功 / 取消 / 过期），流程可追踪、可取消。
- **可观测性**：主进程关键路径补上结构化日志与状态快照，额度刷新、去重重建、签到结果都能从日志里还原。
- **CI / Release**：main 分支 CI 与 Release 工作流接入，徽章进 README；构建产物清单校验纳入发布流程。

### Changed

- **数据层分层**：扫描、请求指纹去重、速度、成本各自成层，Codex 与 WorkBuddy 两条数据链路结构同构，缓存版本各自失效重建。
- **去重指纹**：请求指纹五元组 `(input, cached_input, output, total, reasoning_output)` 贯穿历史索引与磁盘日志，累计口径固定为「磁盘 ∪ 索引，去重后相加」。
- **30 秒刷新**：实时额度与两源用量共用一个刷新节拍；主题定名为「月之亮面 / 月之暗面」两个具名标签，取代旧的三态循环。

### Fixed

- **跨源重复计数收口**：fork / resume 重放前缀在统一指纹下只记一次；历史索引与磁盘日志互补相加，弹窗与看板累计一致。
- **金额展示统一**：界面不再出现 `¥`，人民币刊例价只在展示边界按 `usdCny` 折算成 `$`，Codex 与 WorkBuddy 可同栏相加。
- **刷新边界**：WorkBuddy 增量重扫纳入 30 秒节拍，两源摘要不再停在启动那一刻的快照。

### Security

- **token 不出主进程**：授权 token 只留在 Electron 主进程内存，不进渲染进程、日志与命令行参数；界面只出现脱敏邮箱。
- **隐藏不等于删除**：用户问「这些玩意怎么清除啊」——隐藏账号只写 TokenBar 自己的配置，`~/.codex` 授权文件一个字节不碰；科研通密码仍走 `safeStorage`（Windows DPAPI）→ AES-256-GCM 降级，密文只存本机 `userData`。
- **凭证零入库**：全量扫描历史与工作区，API Key / token / 真实邮箱均未进入仓库；测试一律使用 `alice@example.com` 等假邮箱。

[3.2.1]: https://github.com/xiaoqi8553/tokenbar/compare/v3.2.0...v3.2.1
[3.2.0]: https://github.com/xiaoqi8553/tokenbar/compare/v3.1.0...v3.2.0
[3.1.0]: https://github.com/xiaoqi8553/tokenbar/compare/v3.0.0...v3.1.0
[3.0.0]: https://github.com/xiaoqi8553/tokenbar/compare/v2.6.1...v3.0.0
[Unreleased]: https://github.com/xiaoqi8553/tokenbar/compare/v3.2.1...HEAD
