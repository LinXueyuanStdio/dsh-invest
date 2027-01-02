---
name: writing-e2e-ui-checks
description: 'Use when you implemented or changed a UI surface in this repo (panel, dialog, tab, table, drawer) and must prove it in a real DSH page - writing a Playwright story that clicks through it, running that story against an isolated DSH, and opening the screenshots yourself. Triggers: e2e, Playwright, 截图, screenshot, 点击验证, 视觉回归, 真实浏览器, artifacts/e2e, 界面测试. Also use for diagnosing flaky runs, upstream restrictions, suite moves, cache isolation, full local runs and release checks.'
---

# 给自己实现的界面补一条真实 e2e，并亲眼看截图

## 核心原则

一条故事 = **用户轨迹 + 可断言的文本 + 你自己打开看过的截图**。

- 断言回答「行为对不对」；截图回答「画出来对不对」。两者缺一不可。
- 用当前环境的图片查看工具打开本次运行产出的 PNG，核对内容和布局。
- 跑通不等于画对：元素可见也可能是空的、被裁的、压在遮罩下面的。

在本机复现已有故事，直接看第 3 节的隔离运行、复用实例与冷启动，再按第 4 节找本次截图。排查行情失败先看第 2 节的探针与证据。只改路径、报告或工作流时按改动核对收集结果、分组和脚本，说明实际验证范围。

## 新建插件的首次验收

用[脚手架](../../../templates/README.md)创建的私有包需要显式加入隔离测试 profile。先确认工作台和本地包同时启用，重启宿主、刷新，再从用户能看到的导航进入。仅验证插件已注册会漏掉空白页。

- **应用**。以「市场情绪」为例，核对读数、分类、日期和来源。切换到 7 日再回到 30 日，检查对应参数和可见结果。验证断网或缺源时有明确提示、恢复后可重新显示数据。截图覆盖宽窄屏。
- **行情和数据集**。示例行情从搜索 `DEMO:SAMPLE` 到打开日线，断言多根有效 K 线。只提供 dataset 的插件可从宿主读参数和返回值，接入页面后再走 UI。报告区分示例数据、替身上游和真实出站，保存可复现的入口与参数。

## 0. 先认路（所有路径）

| 东西 | 路径 |
|---|---|
| Playwright 全局配置（testDir / 串行 / 超时 / 产物目录） | [`playwright.config.ts`](../../../playwright.config.ts) |
| 起隔离 DSH、注入带 token URL、调 Playwright | [`scripts/e2e/run.mjs`](../../../scripts/e2e/run.mjs) |
| **套件索引与规则（先读）** | [`e2e/README.md`](../../../e2e/README.md) |
| 交易故事 | [`e2e/packages/executor-session/`](../../../e2e/packages/executor-session/) |
| 自选故事 | [`e2e/packages/watchlist/`](../../../e2e/packages/watchlist/) |
| 跨套件共用点击动作 | [`e2e/support/`](../../../e2e/support/)（模块表见第 2 节） |
| 本套件独有的点击动作 | `e2e/<dir>/helpers.ts` |
| 本套件的故事清单（写故事时同步更新） | `e2e/<dir>/README.md` |
| 你实现的组件 | `packages/dsh-invest/src/client/components/`、`packages/dsh-invest-watchlist/src/client/components/` |
| 界面双语文案（选择器用） | 同包 `src/client/i18nZh.ts` / `i18nEn.ts` |
| DSH 真正加载的产物 | `packages/<pkg>/lib/`（**不是 `src/`**） |
| 本次运行的全部现场 | `artifacts/e2e/results-<DSH_E2E_RUN_ID>/` |
| 每个测试的目录（截图落这里） | `artifacts/e2e/results-<RUN_ID>/<测试目录>/` |
| 失败自动截图 | 上目录的 `test-failed-1.png` |
| 失败页面无障碍快照（找选择器的金矿） | 上目录的 `error-context.md` |
| 首次失败 trace（默认不录屏） | 上目录的 `trace.zip` |
| HTML 报告（给人看） | `artifacts/e2e/html/index.html` |
| 逐条执行摘要 | `artifacts/e2e/summary.json`。单独指定 `--reporter=list` 不会生成默认 HTML 和摘要 |
| 本地全量与 CI 共用的套件、前提、模型与缓存策略 | [suites.mjs](../../../scripts/e2e/suites.mjs)，本地 [all.mjs](../../../scripts/e2e/all.mjs)，CI [plan.mjs](../../../scripts/e2e/plan.mjs) |
| CI 的 e2e | [`.github/workflows/e2e.yml`](../../../.github/workflows/e2e.yml) |
| 临时 DSH_HOME / 工作区 | `mkdtemp` 在系统临时目录创建，Windows 用 `[IO.Path]::GetTempPath()` 查根目录，Linux 常见 `/tmp/dsh-invest-e2e-home-*`（macOS 在 `/var/folders/...`）；`DSH_E2E_KEEP=1` 会打印确切路径 |

环境变量（都由 `scripts/e2e/run.mjs` 注入或读取）：

| 变量 | 用途 |
|---|---|
| `DSH_E2E_URL` | 带 token 的地址；`support/env.ts` 的 `appUrl()` 读它，**永不在 spec 里写死端口** |
| `DSH_E2E_WORKSPACE` | 由 `workspaceDir()` 读取，直接核对工作区 `.dsh/invest/` 下的 `watchlist.json`、图表和执行会话。查 `accounts.json` 时先确认账户存储范围，paper 会话自带的账户随会话落盘 |
| `DSH_E2E_HOME` | 隔离宿主目录，用 `dshHome()` 读。查宿主日志、引导状态和行情湖时用 |
| `DSH_E2E_PATH` | 只跑某些文件/目录，逗号分隔 |
| `DSH_E2E_GREP` | 按 `test.describe`/标题过滤 |
| `DSH_E2E_RUN_ID` | 产物目录后缀（脚本自动设时间戳） |
| `DSH_E2E_KEEP=1` | 保留临时 HOME/工作区并打印路径 |
| `DSH_E2E_REUSE_CREDENTIALS=1` | 把本机模型凭据复制进临时 HOME（脚本化模型不复制，保留现场时文件也会留下） |
| `DSH_E2E_REAL_MODEL=1` | 解锁需要真实模型的故事（如自选的 12、13、14 三个 dynamic 文件） |
| `DSH_E2E_DISABLE_DOTENV=1` | 不读仓库根 `.env`，启动环境已有的值仍有效，测无凭据分支时也要排除对应环境变量 |
| `DSH_E2E_PROJECTS` | 按 Playwright project 过滤，逗号分隔。和 `DSH_E2E_PATH` 配合使用 |
| `DSH_E2E_INSTALL` | 按路径自动选择。`DSH_E2E_INSTALL=core` 从核心 tarball 起步，其他模式见第 2 节 |
| `DSH_E2E_MIRROR_VERSION`、`DSH_E2E_REGISTRY` | 指定镜像测试版本与 registry，见 [镜像安装](../../../e2e/install/mirror/README.md) |
| `DSH_E2E_SCRIPTED_MODEL=1` | 使用脚本化模型，无需复制本机模型凭据 |
| `DSH_E2E_NO_CACHE=1`、`DSH_E2E_CACHE_DIR` | 关闭行情缓存复用或指定独立缓存目录 |

前置：`dsh` 在 PATH、本机有 Chrome（配置用 `channel: 'chrome'`，不下载浏览器）、`pnpm install` 过。
本机同时装了全局 CLI、桌面版或源码版时，先查 `Get-Command dsh -All`（Bash 用 `type -a dsh`）和目标版本。用 [`DSH_BIN`](../../../packages/dsh-invest/scripts/dsh-bin.mjs) 指定这次使用的宿主。宿主版本不同，插件能看到的服务也会不同。

### 本地 `.env`（Token / API Key）

`scripts/e2e/run.mjs` 启动时会读**仓库根**的 `.env`（已 gitignore），把键值放进这次 DSH 与 Playwright 的环境；**工作区 `.env` 的值优先于启动环境**，空值不覆盖已有值，`DSH_E2E_*` 控制变量不会被 `.env` 覆盖。日志只打印载入了多少个变量，不打印值。

- 把 `LIXINGER_TOKEN` / `TUSHARE_TOKEN` / `FMP_API_KEY` / `INFOWAY_API_KEY` 等放进 `.env`，按目标路径运行需要凭据的故事；按对应 spec 的 `process.env` 判据区分可选故事和必须出数的分支。
- 要验证「没配 Token 时入口隐藏」，加 `DSH_E2E_DISABLE_DOTENV=1`，并确保 shell 里也没有同名变量。
- `.env` 里不要写 `DSH_E2E_PATH` / `DSH_E2E_GREP` 这类控制变量（会被忽略）；测试断言里也永远不要出现 Token 值本身。
- `install/core` 和离线行情不加载根 `.env`。运行器按估值套件的目录或文件路径清除 `TUSHARE_TOKEN` 与 `LIXINGER_TOKEN`。涉及真实凭据的其他套件另起宿主。
- 不要把 API Key、带 token 的 URL 或完整诊断响应粘到日志和报告。

## 1. 在自己的实现里埋锚点

先看你的组件里已有什么，再决定选择器。用 grep 工具搜你的组件文件里的 `data-testid`（`packages/<pkg>/src/client/components/<file>.tsx`）。**新界面优先加 `data-testid`**，它不会随文案/语言变化。

```bash
rg -n 'data-testid|data-column-id|aria-label' packages/dsh-invest-watchlist/src/client/components
rg -n 'settings-tab-|settings-pane-|settings-toggle-' e2e/packages/watchlist
```

```ts
// 本仓库组件多用 createElement；JSX 里就是 data-testid="my-dialog"
createElement('div', { className: 'dsh-invest-my-dialog', 'data-testid': 'my-dialog' }, children)
```

约定：

- kebab-case，不带插件前缀：`table-settings`、`settings-close`、`my-dialog-submit`。
- testid 打在**容器**和**关键控件**上，不要每个节点都打；内部用 `getByRole` / `getByText` 走。
- 顺序/身份这类状态放 `data-*`（如 `data-column-id`、`data-group-id`），不要靠 `nth-child`。
- 派生 id 保持可预测：`settings-tab-${id}`、`settings-toggle-${key}`、`settings-pane-${tab}`。
  设置类面板的**分区容器**就是 `settings-pane-${tab}`，可见性/文本断言放在 pane 上；
  放在整个 dialog 上会被别的分区满足。
- 双语按钮用 `getByRole('button', { name: /更多|More/ })`；切语言断言用 `{ exact: true }`。
- 宿主外壳的锚点（已稳定）：`getByLabel(/打开右侧边栏|Open right sidebar/)`、`[data-sidebar-right-guide]`、`[data-dockkit-strip]`。
- portal 到 `body` 的弹窗/抽屉从 `page` 查，不要从面板查；tab 与工作台窗口可能同时存在两份，先用 `surface(page)` 定域，只有顺序确实代表目标时才用 `.last()`。
- **禁止**：`nth-child`、`css-xxxx` 这类生成类名、宿主内部结构、精确到某一刻的价格/数字。


## 2. 写故事文件

放哪：核心交易界面 → `e2e/packages/executor-session/`；自选 → `e2e/packages/watchlist/`。

| 被测内容 | 相对 `e2e/` 的套件目录 | 运行时要核对 |
|---|---|---|
| 独立应用 | `apps/dsh-invest-app-<slug>/` | 与 `apps/` 下包名完全一致，如 [世界](../../../e2e/apps/dsh-invest-app-world/)、[产业链](../../../e2e/apps/dsh-invest-app-industry-chain/)。在运行器按路径装应用及所需 provider |
| 核心与页面插件 | `packages/<短名>/`、`packages/core/<主题>/` | 如 [自选](../../../e2e/packages/watchlist/)、[执行会话](../../../e2e/packages/executor-session/)。检查 `bundles`、插件注入和 project 分配 |
| 数据源 | `integrations/dsh-invest-provider-<slug>/` | 按 [provider 索引](../../../e2e/integrations/README.md) 选 `ui/`、`data/`、`venues/<venue-id>/`，它们归属同一 provider 套件 |
| 跨包用户路径 | `journey/workbench/`、`journey/onboarding/`、`journey/domestic/` | 工作台路径默认启用脚本化模型。首启引导和国内用户各自使用干净环境 |
| 安装与平台 | `install/core/`、`install/upgrade/`、`install/platform/`、`install/mirror/` | 按路径分别选核心 tarball、版本化工作台、本地插件、镜像已发布包。镜像版本可能落后，复用现有跨版本 helper |
| 其他跨包场景 | `docs/`、`performance/`、`rsi/` | 文档模式安装 workbench。性能和自动交易的前置条件看各自套件 |

本地给 `DSH_E2E_PATH` 传 `e2e/apps`、`e2e/journey`、`e2e/install` 这样的组时，运行器按子目录串行起独立宿主。多个路径中包含安装套件也会拆开。每个子进程都有自己的临时目录，默认 HTML 和摘要会被后一个进程覆盖。定位单个问题时直接指定子套件或文件。

### 共用动作在 `e2e/support/`

跨套件会复用的动作按模块放，不要在每个套件的 `helpers.ts` 里再复制一份：

| 模块 | 放什么 | 常用导出 |
|---|---|---|
| `support/env.ts` | 地址、隔离目录、唯一后缀 | `appUrl`、`dshHome`、`workspaceDir`、`unique` |
| `support/gates.ts` | 宿主启动门与投资首启遮蔽 | `dismissHostGates`、`passModalGates`、`clickThroughGates`、`dismissStartupGates`、`dismissOnboarding` |
| `support/onboarding.ts` | 引导状态、入口与本地兜底键 | `onboardingPage`、`forgetOnboarding`、`seedOnboardingDismissed`、`suppressOnboarding` |
| `support/trading.ts` | 投资面板/图表/交易页导航、设置里的交易账户、执行会话 | `openChart`、`openTrading`、`enterTrading`、`ensureRailNav`、`openExchangeTab`、`createStrategy`、`createExecutorSession`、`startExecutorSession`、`openSeededExecutorSession` |
| `support/chart.ts` | 图表标签条与布局菜单 | `openChartTabs`、`tabs`、`openMenu`、`openAllLayouts`、`isBarsUrl`、`openChartSlugOrUpstream`、`dismissNavPopover` |
| `support/watchlist.ts` | 自选页 | `openWatchlist`、`surface`、`resetWatchlist`、`addSymbol`、`seedWatchlist`、`openSettings`、`restorePreferences` |
| `support/market.ts` | 行情页 | `openMarket`、`openMarketTab`、`waitForRows`、`skipUnavailableBoards` |
| `support/home.ts` | 首页 | `openHome`、`openDiscover`、`openRanking`、`RANKING` |
| `support/me.ts` | 「我的」收口页 | `openMe`、`openMeEntry` |
| `support/detail.ts` | 标的详情 | `openDetail`、`seedTencentSymbol`、`envelope`、`mockDetail` |
| `support/shot.ts` | 截图并 attach 到报告 | `shot` |
| `support/provider-story.ts` | 每个 provider 一条「搜到 → 点中 → 画出 K 线」 | `runProviderStory`、`ProviderStory` |
| `support/touch.ts` | 触摸手势 | `touchDrag`、`selectAcross`、`longPress` |
| [viewport.ts](../../../e2e/support/viewport.ts) | 真实全屏入口、390×844、面板不溢出、滚动触发订阅与翻页 | `fullscreen`、`phone`、`expectFits`、`revealSubscription`、`scrollToPage` |
| [source-menu.ts](../../../e2e/support/source-menu.ts) | 点击、右键、轻触或长按，按场景核对候选与保存 | `openSourceMenu`、`chooseSource` |
| `support/vela-panels.ts` | Vela 面板 | `openVelaPanel`、`closeVelaPanel` |
| `support/dataset-fixture.ts` | 控制场景帧与读缓存 | `routeDataset`、`readSceneSnapshot`、`waitForSceneSnapshot` |
| `support/upstream.ts` | 服务可用性与上游证据 | `requireServices`、`missingServices`、`expectUnavailable`、`restriction`、`upstreamEvidence` |
| `support/world.ts` | 世界应用与地球交互 | `openWorld`、`waitForWorldData`、`canvasChecksum` |
| `support/session-panel.ts` | 宿主聊天与右侧栏 | `newChat`、`sendMessage`、`openSessionPanel` |
| `support/prediction.ts` | 同事件多条曲线 | `siblingCurves`、`checkSiblingOverlay` |
| `support/plugin-navigation.ts` | 核心与组合包插件入口 | `investPluginEntry` |

只在单个套件里用的动作留在该套件的 `helpers.ts`（如 `asset/mockPortfolios`、`download/` 的湖动作、
`journey/workbench/` 的向导动作）。加新 support 模块前先看现有模块能不能放下。

**新插件** → 新建 `e2e/packages/<pkg-short>/`（数据源则建
`e2e/integrations/dsh-invest-provider-<slug>/`），核对 [隔离运行脚本](../../../scripts/e2e/run.mjs) 的 `bundles`。
默认本地模式按套件装包，文档模式装 workbench，安装模式按上表区分。
新插件若尚未包含在目标模式里，在对应分支补上包及其依赖。

命名：目录名与文件名都用 kebab-case，`NN-<kebab-slug>.spec.ts`，先看目录里已用掉的编号；`test.describe('US-<N> <中文标题>')`，测试标题写用户做了什么。跨套件会复用的动作加进 `e2e/support/` 的对应模块；只在这个套件用的动作放 `helpers.ts`。**断言留在 spec 里**。

编号只要求**唯一**，不要求连续：历史缺号不必补。也不要为了「整齐」重排既有故事 ——
执行顺序按文件名字典序，重排会改故事之间的先后；真要重排就一次改到底，并先确认
新旧字典序完全一致（2026-11 重排 `e2e/packages/executor-session` 时就是这么保住顺序的）。
新文件先看同目录已有编号。历史上有同号不同名的文件，按完整文件名选故事，保留它们原有的相对顺序。

**每个 spec 必须恰好由一个套件路径覆盖**。CI 再按套件和所选平台生成任务（`fixtures/` 与只有
设计笔记的目录不算）。新增目录必须同时登记
[`e2e/README.md`](../../../e2e/README.md) 和 [suites.mjs](../../../scripts/e2e/suites.mjs)
的 `SUITES`（`plan` job 扫描所有 spec，逐个核对它是否落在某个已登记 `path` 下）。
只写 spec 不登记，`plan` 会直接 `exit 1`，整个 E2E workflow 在第一步就红。
- 新建或移动套件要一起查相对 import、包与 provider 装载、`DSH_E2E_PATH` 分支、`testMatch/testIgnore`、CI 的 `needs/env`、[独立安装工作流](../../../.github/workflows/install-apps.yml)、跳过规则与单测、索引和技能示例。搜旧路径、旧 ID 和相对 `e2e/` 的文件名。用 `--list` 比较迁移前后用例标题和数量，再核对矩阵的平台、分组和环境。

入口轨迹先查 support：导航用 `openChart` / `openTrading` / `ensureRailNav`（`e2e/support/trading.ts`），
标签条用 `openChartTabs`（`e2e/support/chart.ts`），自选用 `openWatchlist`（`e2e/support/watchlist.ts`）。
新面板如果挂在这些入口下，把「怎么走到入口」补进对应 support 模块，再从故事里调用；只在一个
套件里用的动作放该套件的 `helpers.ts`。改 support 里的函数签名要全仓搜调用方 —— 它们没有
TypeScript 项目覆盖，断了只会跑挂，不会在 `check` 里报错。

下面以 [自选表格设置](../../../e2e/packages/watchlist/10-table-settings.spec.ts) 为例。只在隔离工作区清空测试数据。

```ts
/** 用户故事：<一句话轨迹>。 */
import { expect, test } from '@playwright/test';
import { shot } from '../../support/shot.ts';
import { openWatchlist, resetWatchlist, surface } from '../../support/watchlist.ts';

test.describe('US-N 表格设置里的新面板', () => {
  test.beforeEach(async ({ page }) => {
    await openWatchlist(page);
    await resetWatchlist(page); // 故事共用同一工作区，先回空态
  });

  test('打开面板、切 tab、看到真实内容', async ({ page }, testInfo) => {
    const panel = surface(page);
    await panel.getByTestId('table-settings-button').last().click(); // 可能同时有 tab 与窗口两份
    const dialog = page.getByTestId('table-settings');
    await expect(dialog).toBeVisible();

    await dialog.getByTestId('settings-tab-columns').click();
    const columns = dialog.getByTestId('settings-pane-columns');
    await expect(columns).toBeVisible();
    await expect(columns).toContainText(/换手|Turnover/i);

    // 断言全部通过后再截图；名字用 ASCII，避免路径拼装问题
    await shot(page, testInfo, 'us-settings');
  });
});
```

节奏与状态：

- 只证明面板本身时用 `locator.screenshot({ path: testInfo.outputPath(...) })`；整页用 [shot](../../../e2e/support/shot.ts)，同时写入本次输出目录和 HTML 报告。
- 用 `expect(...).toBeVisible()` / `toContainText()` / `toHaveCount()` 等状态，别用固定 sleep；只有动画/菜单收起这类没有可观察态时才用短 `waitForTimeout`。
- 受控 checkbox 点完后不会立刻翻转：`click()` + 等状态，不要 `check()`。
- 默认测试超时 180s、断言超时 30s，单 worker 串行，本地和 CI 失败均重试一次。
- 每个故事自己建数据（`unique(prefix)` 后缀），不要依赖执行顺序。
- 真实行情按形状/顺序/计数断言（`/[\d,]+\.[\d]{2}/`），不绑定某一刻的价格。有独立来源时还要核对目标市场、周期与数据。
- 窄屏/深色/语言：`page.setViewportSize(...)`、点主题/语言按钮后再截；结束时用
  `restorePreferences(page)`（`e2e/support/watchlist.ts` 里有）恢复，别把状态留给下一个故事。

### 入口、遮罩与真实点击

- `openChart` 默认抑制引导。测引导本身先 `forgetOnboarding()`，用 `openChart(page, { suppressOnboarding: false })`，只调 `dismissHostGates`。普通故事重载后按需 `dismissStartupGates`。工作区恢复时指南可能只出现一帧，每次看当前可用入口。
- 可能被宿主弹窗挡住的控件用 `clickThroughGates`。自动收起的竖栏即使在 DOM 里也可能已滑到屏外。优先用 `openWatchlist`、`openWorld`、`openMe` 等入口。手写导航重试时**每轮**先确认目标页还没打开，再 `passModalGates`、`ensureRailNav`、真实点击、断言目标内容。参考 [安装产业链](../../../e2e/install/core/03-industry-chain.spec.ts)。
- 不用 `force: true`、DOM `.click()` 或删除遮罩绕开点击。宿主 Modal 按目标内容过滤 `getByRole('dialog')`；窄屏可能走页面栈。核对焦点、Esc 返回、菜单单选关闭与多选保持、缩窄后查询和选择还在。退栈等最终页面，别断言一定抓到退出动画。
- 测设置时核对操作外的实际变化。受控复选框或开关按真实角色点击后等状态。自选添加走 `addSymbol` 或主搜索框 `batch-input`。用 `try/finally` 恢复偏好和自选数据，切回语言后等目标界面确实恢复再结束。

自选空态要留意 revision。新工作区 revision 为 0 且列表已空时，重复写空文档会增加 revision，界面看起来却完全相同。下一次添加可能赶在订阅更新之前带着旧版本提交。用 [`resetWatchlist`](../../../e2e/support/watchlist.ts) 判断是否需要写入，并清空残留搜索词，否则可能看到「没有匹配」。只验设置入口时无需重置。

接上面的示例，清空数据的 hook 已有时只加 `restorePreferences` 的导入和 `afterEach`。

```ts
import { restorePreferences } from '../../support/watchlist.ts';

test.afterEach(async ({ page }) => {
  await restorePreferences(page);
});
```

只在隔离的测试工作区重置数据。修改主题或语言时也可以在单条故事的 `finally` 中恢复偏好。只恢复语言可传 `{ languageOnly: true }`。需要验证还原时，在下一条故事开始前明确断言表头或图表语言。

### 先等业务状态，再量画面

| 现象 | 应该等什么、验证什么 |
|---|---|
| 列表分批到达、搜索结果换位 | 先等骨架结束，按 ID 或刚读到的标题重定位，点击后比对详情标题。确认是否已收藏再操作，切来源前清掉旧搜索。见 [指标选择器](../../../e2e/packages/chart/20-indicator-picker.spec.ts) |
| 行情行、台账、状态条在不同帧变化 | 用 `expect.poll` 包住稳定父容器的 `evaluate`，同一帧读取相关字段。搜索结果可能为空，先从已挂载的弹窗根读取当前候选 ID，避免等待空子列表耗尽预算。先判定有价或明确无行情，加载中的 `—` 继续等。按选中行判断，不能从另一来源状态条推断。见 [产业链](../../../e2e/apps/dsh-invest-app-industry-chain/01-chain.spec.ts) |
| 图已打开但功能没就绪 | 等目标 slug、周期、画布和必要数据。模板发 prompt 前等 canvas，分时锁等真正挂载，再用真实滚轮或拖动核对事件是否泄漏。实时行情本身也会改变画面。见 [分时交互](../../../e2e/packages/chart/16-intraday-vela.spec.ts) |
| 下单或审批回报慢 | 等票据输入框和默认值到位再填。测点价先等可用档位，允许真实单边盘口。测成交要分别等受理、撮合、成交和持仓，不能停在已提交。见 [交易详情](../../../e2e/packages/executor-session/38-trade-detail.spec.ts)、[纸面交易](../../../e2e/journey/workbench/12-paper-trading.spec.ts) |
| 窄屏、滚动条、字体或动画造成尺寸波动 | 等真实字段到达，按卡片实际宽度和可见区域判断。在 `expect.poll` 或 `expect(...).toPass` 中重新取几何数据，允许合理像素误差。见 [宽屏报价](../../../e2e/packages/market/05-detail-wide.spec.ts) |
| Canvas 点行、划词、地球悬停不稳定 | 操作前重测坐标。表格按 `data-grid` 与行高点击后核对详情；划词从文字首行矩形起手；地球暂停并连续采样确认镜头静止，再移动指针核对拾取结果。见 [划词](../../../e2e/packages/watchlist/14-instrument-detail-layout.spec.ts)、[地球](../../../e2e/apps/dsh-invest-app-world/01-world-globe.spec.ts) |

**重试应有上限，且只重复安全动作。** 可重新定位、重新测量、确认目标后再选中。创建、下单、追加、切换开关等先读结果，避免重复写入。用可观察状态代替固定睡眠。耗时确实来自冷启动、解压或计算时，只给相应步骤加预算，同时让整条测试容得下这些步骤。见 [归档回放](../../../e2e/packages/chart/23-pine-backtest-cases.spec.ts)。

### 选择数据与验证方式

选择验证方式，避免一个外部依赖挡住所有断言。

| 要证明什么 | 前置与判据 |
|---|---|
| 入口、交互、布局、语法、空态 | 拆出独立用例。用确定数据固定布局，必要时暂缓实时报价。验证设置时还要看外面的表头、排序、主题或重开后的结果 |
| 行情、目录、订阅、实时推送、模拟撮合 | 保留真实上游和宿主链路，按用例探测服务。不要替换 `/sources`、伪造盘口或复用历史回放来证明实时可用。请求成功后检查实际市场、标的、周期、数据量或推帧 |
| 加载、缓存、乱序、限流恢复 | 在导航前按需替换目标帧，主动控制到达顺序。分开报告替身验证和真实供数结果 |
| 性能预算 | 等默认布局、报价首帧、订阅或 HTTP 回退完成再记基线，区分首次加载和重复挂载。见 [会话面板](../../../e2e/performance/05-session-panel-remount-budget.spec.ts) |

### 分开写 UI 和真实订阅

- 可独立完成的布局、分页、选源和交互用例标 `{ tag: '@ui' }`。真实上游单独一条 `@live`，保留原本的市场、身份、行数、重试和错误证据。两条独立开页，避免在同一个 test 里遇到上游限制就提前退出，漏掉后面的布局断言。对照 [热榜 UI](../../../e2e/packages/home/04-ranking-ui.spec.ts)、[真实热榜](../../../e2e/packages/home/04-ranking.spec.ts) 和 [真实资讯](../../../e2e/packages/home/16-news-live.spec.ts)。
- `@ui` 仍走真实宿主。替换目标订阅前先看消费方的行标识、游标、参数和时间单位。可转债按 `code` 取行，快讯按频道和 `before` 分页。截图前等下一页特有记录或完整行数。`scrollToPage(sentinel, loaded)` 接收真正的翻页哨兵和业务结果，兼容预取已完成。
- 可见后才订阅的卡片先 `revealSubscription(card, ready)`。`openSourceMenu(trigger, scene, 'right')` 返回该场景的查询体，用例再核对参数。`chooseSource(page, scene, { name, source })` 验证具体 PUT 与菜单关闭，传 `null` 恢复自动。切源后的实际推帧仍须单独核对。
- 已标注的故事可按文件或套件设置 `DSH_E2E_GREP='@ui'` 或 `'@live'`。未标注的历史用例不会被选中，完整验收不要留过滤条件。

### 场景与缓存

- [`routeDataset`](../../../e2e/support/dataset-fixture.ts) 接收 mux 的 dataset id 和 params。只对命中项返回业务 payload 或等待中的 Promise，其他请求**同步返回 `undefined`** 交还宿主。别把整个 lookup 写成 `async`，否则未命中也会被当成 Promise 拦截。检查哨兵预取的 `limit`、翻页、刷新和同源其他分类。
- 验证重开时用 `waitForSceneSnapshot(page, scene, expected, params)` 等当前参数的记录写入 IndexedDB，核对 `source` 与业务字段，直接从返回的同一帧读取 `asOf`。检查某一刻未落盘时用 `readSceneSnapshot`。在同一浏览器上下文里重开。若新建 Page，要在导航前重新注册路由。先扣住新帧，检查旧内容、原时间和**目标分类**的旧值提示，再放行并确认替换及提示消失。参考 [日历](../../../e2e/packages/calendar/01-agenda.spec.ts) 和 [快讯](../../../e2e/packages/home/16-news.spec.ts)。
- 验证竞态时先注册监听再触发动作。按 method、路径、会话或 slug、venue、ticker、周期等定位本次请求。主图预热可能抢先命中详情图，必要时用不同标的。让先选的结果后到，验证最后选择仍有效。持久化要等对应写入成功或重开复读，不能只看乐观更新。

### 真实行情失败时怎么判断

#### 先判断有没有独立探针

[`availability.ts`](../../../e2e/support/availability.ts) 按现货、U 本位、币本位区分 REST、盘口、成交流和归档。只选故事依赖的服务。WebSocket 探针只验握手，数据正确性仍由故事验证。

在 `e2e/journey/workbench/` 中从 `../../support/upstream.ts` 导入 `requireServices`。把下面这行放到现货模拟撮合的 `test` 回调开头，后续仍走真实下单与成交断言。

```ts
if (!(await requireServices('spotData', 'spotStream'))) return;
```

- `requireServices` 返回 `false` 时已记录 `upstream-restriction`，立即结束该条。只写 `await requireServices(...)` 会继续往下执行。探针通过后，缺帧、产品报错、协议异常仍须失败。不要捕获页面断言再补探针。
- [`runProviderStory`](../../../e2e/support/provider-story.ts) 通过 `services` 声明依赖，统一处理探测与受限取证。多市场同时指定 `market`、`ticker` 和 `query`，核对持久化标的与请求一致。动态目录可用 `discover: 'first'`。大目录用 `catalogWaitMs` 等索引，查看对应 slot 的行数、刷新状态和 `lastError`，分清目录未就绪和产品取数失败。

#### 没有探针时，按被测链路核对证据

1. **HTTP** 用 [`expectUnavailable(label, status, body)`](../../../e2e/support/upstream.ts) 校验可读错误，随后结束该条。`429 + rate-limited` 需要说明，`502 + upstream-error` 还要有 `upstreamEvidence` 能识别的证据。`restriction` 可提取分类。优先保留具体网络码或上游 HTTP 状态，别复制正则。未知 502、410 退役、响应格式变化、空成功和本地订阅超额都要排查。
2. **界面** 等目标行或错误出现。受限分支核对错误分类、可读说明、可用的重试入口，按故事实际点击重试并留图。区分 [首页榜单](../../../e2e/packages/home/04-ranking.spec.ts) 明确认出的首帧超时、[第二源](../../../e2e/packages/home/10-scene-second-sources.spec.ts) 的目标源错误和 [行情多榜单](../../../e2e/support/market.ts) 的规则。`skipUnavailableBoards` 会逐卡断言，只有首帧超时而同屏没有已证实限制仍会失败。调用后结束该分支。
3. **湖下载** 若结算超时，先读对应 Intent 的 `lastAttempt.message` 与 `detail`。临时错误可能只在诊断环里，按本次标的与任务关联检查 `/dsh-invest/telemetry`。找不到证据就重抛原错误，见 [TDX 盘后包](../../../e2e/integrations/dsh-invest-provider-tdx/09-lake-history.spec.ts)。

**Playwright 等待超时、占位符或一次空列表本身都不能证明上游受限。** 不用 `test.skip`、裸 `catch` 或无条件 `return` 消掉失败。交付时标明受限点、证据与未覆盖的成功路径，以本轮自定义摘要为准。

### 复盘失败时先保留能区分原因的证据

1. **先确认复现条件。** 记录提交、已构建的包、套件和项目、首次失败的文件与行号、缓存模式、尝试次数。保留首轮 trace、截图和错误上下文。版本变了、只跑单条或热缓存重跑成功，都单独记录。用相同输入复跑，再只改变一个条件做冷启动对照。
2. **点击或布局异常。** 用角色、可访问名称或稳定标识定位目标，限定当前卡片与业务对象。对比真实设备的 `pointer: coarse`、视口、计算样式、行高、滚动范围和命中元素。画布曾用 34px 计算实际 44px 的触屏行。几何不一致时修产品并补计算测试，保留真实点击断言。
3. **列表或订阅没更新。** 确认目标区域已进入视口并建立对应订阅。快讯刷新用按钮角色，分页先把加载哨兵滚入视口，再等下一页特有记录。布局、乱序和分页用可控帧，公网可用性另测。不要靠加长固定等待或反复点击取巧。
4. **台账、覆盖率或请求预算异常。** 查看本轮 Intent、attempt、分片和历史读取结果。先按真实查询条件选好标的，再造缺口，避免 `tradableOnly` 的 JOIN 改变候选集。等任务、投影和界面分别就绪，交叉核对缺口与历史。参考 [台账](../../../e2e/packages/executor-session/13-data-ledger.spec.ts) 和 [请求预算](../../../e2e/packages/download/05-upstream-budget.spec.ts)。
5. **供数或授权异常。** 沿请求检查状态码、错误信封、来源、可重试性和用户可见降级。东财曾被本地空湖掩盖上游错误，要保留真正的失败原因。[Massive](../../../e2e/integrations/dsh-invest-provider-massive/data/23-massive.spec.ts) 只接受已知端点的授权映射，其他端点继续断言。通用 404、未知 502、产品异常与空成功均不能默认归为受限。

## 3. 跑起来

### 本地全量与结果判读

小改动只验证受影响的文件或套件。用户要求全量时用 `pnpm run e2e:all`。默认先构建一次，每套新建宿主和工作区，逐套执行，失败继续。启动前清掉路径、项目、标题、安装和行情专项过滤。PowerShell 下给逗号列表加引号。

```sh
pnpm run e2e:all --list
pnpm run e2e:all --no-build --suites 'packages-calendar,packages-valuation'
```

`--list` 只核对套件与文件归属、配置前提和缓存策略。`--no-build` 仅用于已确认产物最新时。打开本次 `artifacts/e2e/full-local-*/index.html`，对应 `summary.json` 汇总各套，套件子目录内保留各自日志、报告与首次失败现场。批跑 docs 不覆盖文档站配图。不要拼接不同运行的通过数。

| 结果 | 如何认定和汇报 |
|---|---|
| Passed | 首次完整通过，未触发受限分支 |
| Restricted | 首次走到已确认的外部限制，按实际路径说明独立探针结果或已验证的降级，以及未覆盖的成功断言。`requireServices`、`expectUnavailable` 和 `skipUnavailableBoards` 自带标记。自定义分支在核验证据后写 `test.info().annotations.push({ type: 'upstream-restriction', description: reason })`，原因需非空且脱敏 |
| Flaky | 失败后重试通过。末次即使受限也归到此项，保留首次错误 |
| Skipped | 明确前提不足，核对门禁分类。失败后跳过、无理由或已配置却跳过均阻断 |
| Failed | 末次执行失败或超时。受限标记不能盖掉后续断言失败 |

五项互斥，合计等于本轮用例数。缺必需前提的整套单列 `omitted`，不虚构用例数。先查总表的运行状态与问题，再看明细。缺报告、漏文件、进程异常、非预期跳过和 flaky 都要处理。`completed` 可能包含受限与合规跳过，逐项写清数量和影响，不能用 Playwright 原生的 passed 数代替。

### 排查偶发问题与耗时

`pnpm run e2e:history` 查最近 20 次实际执行。先看同一条的首轮失败和重试通过次数，再对照 `summary.json` 的 `firstFailure`、`attemptDetails` 和首次 trace。失败后跳过也算首轮失败，纯跳过不写历史。最近耗时包含重试，基线只取此前同缓存模式首次完整通过的中位数。文件、项目或用例标题改变会开始新记录。不要拿受限路径的短耗时证明性能改善。

### 按文件调试

**默认走隔离运行**（临时 DSH_HOME + 临时工作区，不碰你的 profile）：

只跑相关文件。下面用 [自选窄屏故事](../../../e2e/packages/watchlist/05-responsive-theme-language.spec.ts) 举例，运行新故事时换成它的实际路径。

```bash
story=e2e/packages/watchlist/05-responsive-theme-language.spec.ts
pnpm exec playwright test "$story" --list --reporter=list  # 只验证收集与导入，不启动 DSH
# 首次需先构建依赖。e2e 会先 build:all，再按路径跑指定故事
DSH_E2E_PATH="$story" pnpm run e2e

# 已构建时仅重跑。改动源码后先重建受影响包，DSH 加载 lib/
DSH_E2E_PATH="$story" pnpm run e2e:run
DSH_E2E_PATH="$story" DSH_E2E_GREP='窄屏' DSH_E2E_KEEP=1 pnpm run e2e:run
```

Windows PowerShell 下把开关限制在本次调用，尤其是 `KEEP`、`GREP` 和模型开关。以下示例先记录开始时间，供第 4 节筛图使用。

```powershell
$story = 'e2e/packages/watchlist/05-responsive-theme-language.spec.ts'
$started = Get-Date
$previousPath = $env:DSH_E2E_PATH
$previousGrep = $env:DSH_E2E_GREP
try {
  $env:DSH_E2E_PATH = $story
  $env:DSH_E2E_GREP = '窄屏'
  pnpm run e2e:run
} finally {
  $env:DSH_E2E_PATH = $previousPath
  $env:DSH_E2E_GREP = $previousGrep
}
```

### 本地重复运行前先看看会留下什么

- 用 `pnpm exec playwright ...`，不要 `npx playwright`（pnpm 隔离安装，npx 可能现装另一个版本）。
- **不要并发跑两条 e2e**：DSH 单进程单工作区，`workers: 1`。 同一宿主里的故事会互相改状态。即使分两次启动隔离宿主，默认 HTML 和 summary 也会互相覆盖。
- **`ccxt` 最后跑**：它是 `playwright.config.ts` 里独立的 project（`testIgnore`/`testMatch`），
  因为故事会留下交易所连接、账户与策略；新套件默认进 `main` project，别把会改共享状态
  的故事放进 `main` 的靠前位置。
- **不要在 DSH Web 会话里随手 `pnpm dev:web`**。[重启脚本](../../../packages/dsh-invest/scripts/web.mjs) 会先停掉匹配到的 `dsh web` 进程，可能连你正在对话的页面也一起停掉。改 host 半后只重启对应隔离实例，浏览器半重建后再刷新。
- `DSH_E2E_KEEP=1` 在收尾打印 `dshHome` 与 `workspace` 路径。`finally` 里仍会停宿主和替身、释放行情缓存锁。查文件可以用 KEEP，下一次运行会另建临时目录，旧 URL 也不能继续用。查自选和图表看工作区的 `.dsh/invest/`，查 host 诊断看临时 HOME 的 `invest/logs/`。Windows 比较工作区路径时两端都用 `realpathSync.native` 规范化。
- `DSH_E2E_PROJECTS` 只过滤 Playwright 项目。`08-etf.spec.ts` 在 `stock-etf`，指定 `stock-detail` 收不到它。遇到零用例先对照 `testMatch`、`testIgnore` 和当前 shell 遗留的 `DSH_E2E_GREP`，再用相同文件、`--project`、`--grep` 和 `--list` 核对。
- 需要同一条件下复现首次失败时先保留原始证据。默认重试可能读到上一轮已经写好的文件或已经热起来的行情。重新跑目标文件，分别看第一次和重试的结果。

### 已有隔离实例时的快循环

使用已知且仍在运行的隔离实例时，经环境变量提供 `DSH_E2E_URL`，不要在命令、日志或截图中暴露 token。先用 `page.goto(appUrl())` 进入宿主换取会话 cookie，再走宿主 HTTP。按用例需要同时提供该实例的 `DSH_E2E_WORKSPACE` 和 `DSH_E2E_HOME`。`workspaceDir()` 缺值会抛错，`dshHome()` 缺值返回 `undefined`，有些文件检查会因此没有执行。

```bash
# 复用上面的 story，前提是当前 shell 已有该隔离实例的环境变量
DSH_E2E_RUN_ID="$(node -p 'Date.now()')" pnpm exec playwright test "$story" --grep '窄屏'
```

直接运行 Playwright 时不会执行 `run.mjs` 的装包、启动替身、读根 `.env` 和路径选择逻辑。传实际文件与 CLI 参数，别只设置 `DSH_E2E_PATH`。每次设唯一的 `DSH_E2E_RUN_ID`，否则产物落在固定的 `artifacts/e2e/results/`。测首装、空工作区、升级、无凭据或跨次缓存时回到隔离运行器，避免误用旧状态。

### 本地模型、行情与缓存

工作台旅程、执行会话、会话面板、核心 mux 和性能套件按清单默认开脚本化模型。真实模型故事另需模型凭据，普通运行会按前置条件跳过。

```bash
# 脚本化模型，保留真实 agent 和工具链路
DSH_E2E_SCRIPTED_MODEL=1 DSH_E2E_PATH=e2e/packages/executor-session/08-agent-led-trading.spec.ts pnpm run e2e:run

# 已有本机模型凭据并需要真实调用时，先确认没开启 KEEP 或脚本化模型
DSH_E2E_REAL_MODEL=1 DSH_E2E_REUSE_CREDENTIALS=1 DSH_E2E_PATH=e2e/packages/watchlist/12-dynamic-model-cycle.spec.ts pnpm run e2e:run

# 清除启动环境里的两个键并关闭根 .env，只在子进程生效
env -u LIXINGER_TOKEN -u TUSHARE_TOKEN DSH_E2E_DISABLE_DOTENV=1 DSH_E2E_PATH=e2e/packages/valuation pnpm run e2e:run
```

- `DSH_E2E_REUSE_CREDENTIALS=1` 会把本机 `~/.dsh/.credentials.yaml` 复制到临时 HOME。启用脚本化模型时不会复制。真实模型可能产生调用费用，别用 `KEEP` 留下带凭据的现场。
- [行情缓存](../../../scripts/e2e/market-cache.mjs) 默认在 `.tmp/e2e-cache`。另一个进程持锁时，本次自动冷启动。先看启动日志，不要手删活动锁。独立对照用 `DSH_E2E_CACHE_DIR`，要验证冷启动用 `DSH_E2E_NO_CACHE=1`。这个开关不清当前浏览器的 IndexedDB。
- 清单每套必填 `cache`。`cold` 不挂跨次行情缓存，适合首装、无凭据和资源基线。`fresh-lake` 只复用 `invest/cache`，下载与执行会话要独立建湖。`shared-data` 还可读取共享湖里已有的数据子目录。所有套件的 `lake/_state`、锁、凭据、自选、设置与工作区都独立。多路径按最严格策略处理。报告里的 `cacheMode` 是实际生效值。
- 临时 HOME 按套件创建，同套故事和重试仍可共享业务状态。用唯一业务标识限定断言，显式准备和恢复本条所需状态。验证空工作区、首次下载或冷启动要另起隔离运行，勿清理别人正在使用的缓存。
- 行情专项运行二选一。`DSH_E2E_MARKET_LIVE=1` 走 [真实供数](../../../e2e/packages/market/12-live-supply.spec.ts)，`DSH_E2E_MARKET_OFFLINE=1` 或 `429` 走 [离线供数或限流重试](../../../e2e/packages/market/13-offline-supply.spec.ts)。运行器会指定文件与 `main`，不重试、不开 trace，保留本轮 JSON 和耗时历史。不会生成 HTML。

## 4. 找到本次的图，然后亲眼看

断言稳定后再截图。整页用 [`shot(page, testInfo, 'ascii-name')`](../../../e2e/support/shot.ts) 同时附到报告；局部用 `locator.screenshot({ path: testInfo.outputPath('panel.png') })`。手算 clip 时先滚入视口，取元素矩形和视口的交集并确认宽高大于零，见 [发现页卡片](../../../e2e/packages/home/02-discover.spec.ts)。截图只留在产物目录。

```bash
# 按“这次写的截图名”跨所有运行找，只留最近 30 分钟写出的（-mmin 在 macOS/Linux 都有）
find artifacts/e2e -name 'us-settings.png' -mmin -30

# 需要看时间/大小挑一个时
find artifacts/e2e -name 'us-settings.png' -mmin -30 -exec ls -l {} +
```

```powershell
# 沿用第 3 节记录的 $started。未记录时先按实际开始时间缩小范围。
Get-ChildItem -Path 'artifacts/e2e/results-*' -Filter 'us5-narrow.png' -File -Recurse |
  Where-Object { $_.LastWriteTime -ge $started } |
  Sort-Object LastWriteTime -Descending |
  Select-Object LastWriteTime, Length, FullName
```

**不要用 `ls -td artifacts/e2e/results-* | head -1` 认本次运行**：并发/中断的运行会留下只有
`.playwright-artifacts-*` 的空目录，mtime 比你的结果还新，`head -1` 就指到它。
`scripts/e2e/run.mjs` 给子进程设置时间戳，但启动日志只给脱敏 URL 与 workspace，不单独打印 `DSH_E2E_RUN_ID`。
按**截图文件名 + 写入时间**筛选，再核对测试标题和重试目录，避免把重试通过的图当作首次失败现场。

真实目录长这样（所以必须 find，不能拼）：

```text
artifacts/e2e/results-1792497178919/watchlist-01-open-and-brow-c21cf-情-从空白到两只行情：价格、涨跌幅、走势、概览都是真的/us1-market.png
```

按绝对路径打开本次 PNG。若输出目录已被清理，在 HTML 报告中查看 `shot()` 保留的附件。
运行器会清理旧的 `results-*`，跳过最近 10 分钟内变动的目录，其余按修改时间保留最近 3 个。`KEEP` 不保护截图，HTML 也会在下次普通运行时被覆盖。需要比较多次结果时，趁本次产物还在先保存必要的脱敏证据。

看图时逐条核对：

1. 新界面真的出现了，不是空壳/加载态/错误态。
2. 没有被侧栏宽度裁掉，关键列/按钮在视口内（必要时 `toBeInViewport()`）。
3. 没有和宿主 UI 重叠、没有被遮罩盖住、没有被 `position: fixed` 错位。
4. 空态/错误态文案可读（如果这条故事覆盖它）。
5. 深浅色、窄屏按故事要求切换后仍然可读。
6. tab 与工作台窗口两份时，截的是你要证明的那一份。
7. 截图时机在断言之后（状态已稳定），滚动位置是你要展示的那一段。

交付截图时附本次文件或报告链接，注明故事与运行批次，先确认截图没有敏感内容。

失败时：

1. 看同目录的 `test-failed-1.png`。
2. 读同目录的 `error-context.md`——里面的 **Page snapshot** 是当时页面的可访问树，用来改选择器最快。
3. 改选择器/等待后重跑；给人看报告用 `pnpm exec playwright show-report artifacts/e2e/html`，trace 用 `pnpm exec playwright show-trace <.../trace.zip>`。
4. 默认 trace 只保留第一次失败，关闭了截图流，重试目录没有第二份 trace 很正常。结合首轮的 DOM 快照、请求与失败 PNG 看。当前运行若只开 list reporter，别打开旧 HTML 当作本次报告。

**旧图陷阱**：`artifacts/e2e/foo.png` 这类固定路径的图不会因为这次失败而消失。用固定路径时先比对 mtime 与本次运行时间，否则你是在给上一次的运行背书。新故事一律用 `testInfo.outputPath()`。

## 5. 固化

- 在 `e2e/<dir>/README.md` 的表格里加一行：故事、用户轨迹、关键断言 + 截图名。
  临时写来验证一次的故事删掉即可，不必进 README/CI；要留下的回归故事才做这一步。
- 新目录要进 CI：在 [suites.mjs](../../../scripts/e2e/suites.mjs) 的 `SUITES`
  里登记 `path`、`cache` 和必要的 `needs`、`env`（每个套件根一条，已覆盖的子目录无需重复登记）。套件 id 由 `path` 推导
  （去掉 `e2e/`、`/` 换成 `-`），不要再登记简称或把多个目录合成一个套件。`plan`
  job 会拿磁盘目录对账，漏登记直接 `exit 1`。手动触发时 `suites` 填 `all`、分组名
  （`packages`、`integrations` 等）或具体套件 id；整组会送进矩阵并行。
- 截图只进 `artifacts/`（已 gitignore）：不要提交大图，也不要写 `e2e/<dir>/screenshots/`
  —— 它同样在 gitignore 里，而且固定路径会在每次运行后改写工作区、让旧图看起来像这次的证据。
  `shot()` 会额外把 PNG 附到报告。把本次截图的路径贴进报告。
- 纯逻辑/边界情况仍归 `tests/` 的 vitest；e2e 只留「用户在真实页面上走一遍」的故事。

### 发布与 CI 的额外检查

[正式发布](../../../.github/workflows/release.yml) 的 latest 非演练任务要求同一提交完整通过 E2E。手动 `require_full` 也会启用严格检查。筛选套件、平台或标题的局部运行只能证明对应范围。

- **跳过**仅用于明确的前置条件。按 [policy.mjs](../../../scripts/e2e/policy.mjs) 核对相对 `e2e/` 的文件名、原因原文、平台、可选开关或凭据，部分规则还限定标题。已配置却跳过、缺少必需凭据、无原因、失败后跳过都要排查。矩阵 `needs` 缺失导致的整套缺席也会阻断完整验收。
- **重试通过**仍算 flaky。严格模式要求所有任务都有有效报告，失败、非预期跳过和重试通过均为零。普通手动运行保留 Playwright 原始退出状态，另看摘要。对照 [reporter](../../../e2e/reporters/summary-reporter.ts) 和 [summary.mjs](../../../scripts/e2e/summary.mjs) 核对 `artifacts/e2e/summary.json` 的用例明细、尝试次数和错误。
- 改探针或门禁时按改动选相关离线测试。只在本次生成了 summary 时复核单个任务，平台填实际的 `linux`、`macos` 或 `windows`，保留该次开关值。

```bash
node --test scripts/e2e/upstream.test.mjs scripts/e2e/runner.test.mjs
node --test scripts/release/e2e-policy.test.mjs
E2E_REQUIRE_FULL=true E2E_PLATFORM=linux node scripts/e2e/summary.mjs
```

## 常见错误

| 做法 | 后果 / 正确做法 |
|---|---|
| 跑完只看终端绿 | 界面可能空白/错位。必须打开本次 PNG。 |
| `page.screenshot({ path: 'foo.png' })` | 落在 cwd，且下次失败还留着旧图。用 `testInfo.outputPath()`。 |
| 往 `e2e/<dir>/screenshots/` 写图 | 每次运行都改写工作区，旧图还会被当成这次证据。用 `testInfo.outputPath()` / 套件 `shot()`。 |
| 新目录只写 spec、不登记 CI | `plan` job 扫描所有 spec，核对是否落在已登记 `path` 下，直接 `exit 1`；同时补 `e2e/README.md` 的索引。 |
| 跨套件动作又复制一份到套件 `helpers.ts` | 两套选择器会漂移。共用动作进 `e2e/support/`，套件 helpers 只留本地动作。 |
| 写死 `127.0.0.1:43120` 或 token | 每次启动都变。用 helpers 的 `appUrl()` / `DSH_E2E_URL`。 |
| 只跑 `e2e:run` 就说改好了 | DSH 加载 `lib/`；先重建改过的包，或用 `pnpm run e2e` 并指定故事路径。 |
| 改完 `src/` 没重启 host 半 | host 改动必须重启 `dsh`；浏览器半才刷新页面。 |
| 用文案精确匹配双语界面 | 语言可能被上一个故事改过；用 `/中文\|English/`，切语言处用 `exact: true`。 |
| 用 `tbody tr` 第 N 行 | 排序/虚拟化会变；用 `data-row-index` / 内容过滤 / 稳定 testid。自选 Canvas 结合 `data-grid` 定位。 |
| 干净 profile 首进投资不关 Welcome | 遮罩会吃掉导航点击；`openChart` 默认会抑制引导，故事中途 reload 后再调 `dismissStartupGates`（`e2e/support/gates.ts`）。**测引导本身**才用 `openChart(page, { suppressOnboarding: false })` + `dismissHostGates`。 |
| 截图放在断言之前 | 拍到 loading/半截状态；先断言，再截图。 |
| 新插件只写 spec | `scripts/e2e/run.mjs` 没注册它，页面里根本没有入口。 |
| 两次本地运行同时写产物 | 每次运行器启动都有独立的临时 HOME，默认 HTML 和 summary 路径却相同。本地串行跑。 |
| 把 `requireServices` 只当成等待 | 返回 `false` 时立即结束依赖行情的用例；与行情无关的断言拆开跑。 |
| 加长所有等待或靠重跑转绿 | 锁定迟到的请求、目标行或可见状态。严格发布检查会拦截 flaky。 |

## 完成前自检

按任务类型核对适用项。纯文档与套件整理只核对变更涉及的部分，不能用 `--list` 代替界面验收。

- [ ] 故事有用户轨迹，断言是**文本/角色/计数**，不是「元素存在」。
- [ ] 选择器来自 `data-testid` 或稳定 role，不是生成类名/`nth-child`。
- [ ] 用隔离运行跑过（或说明了为何用已知 URL 的快循环）。
- [ ] 打开了**本次** `results-<RUN_ID>` 下的 PNG，并逐条核对了上面的 7 项。
- [ ] 失败现场（`error-context.md`）看过；没有把旧图当证据。
- [ ] `e2e/<dir>/README.md` 故事表已更新；新目录已在 `e2e/README.md` 与共享 `SUITES` 登记。
- [ ] 跨套件动作放进了 `e2e/support/` 对应模块，套件 `helpers.ts` 没有复制一份。
- [ ] 截图全部走 `testInfo.outputPath()` / `shot()`，没有写进 `e2e/**/screenshots/`。
- [ ] 没有留下临时 spec、硬编码 URL、被改脏的 `settings.json`/`watchlist.json`。
- [ ] 需要 Token 的故事用本地 `.env` 或启动环境跑过，缺凭据时说明未验证的分支；验证隐藏分支时用 `DSH_E2E_DISABLE_DOTENV=1` 并排除同名环境变量，没有把 Token 值写进截图/断言/日志。
- [ ] 纯逻辑边界由单测覆盖。临时验证用的 spec 已清理。
- [ ] 说明跑过的文件、平台、实际数据来源、是否使用替身、受限或重试，以及哪些结果仍未验证。
- [ ] 界面改动已查看本次截图，附路径或报告链接；已检查敏感内容，未提交临时 spec、截图或本机状态。
