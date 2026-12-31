---
name: writing-e2e-ui-checks
description: 'Use for dsh-invest Playwright stories, real DSH UI or screenshot verification, flaky E2E failures, upstream restrictions, suite moves and GitHub Actions release checks. Covers isolated runs, scene fixtures, evidence and strict skip policy. 适用于新增或修改面板、弹窗、标签页、表格、抽屉后的点击验证、真实浏览器截图与视觉回归，以及行情联调、E2E 排错和套件整理。'
---

# 在真实 DSH 中验证用户操作

先写清楚用户做了什么、页面应怎样变化、什么证据能排除误判。界面故事要有真实操作、可复查的断言和**亲自打开看过的本次截图**。只改套件路径、探针、报告或 CI 时，按改动验证收集结果、分组、规则和脚本，说明实际跑到哪一层。

## 快速定位

| 要找什么 | 从哪里查 |
|---|---|
| 套件索引、故事清单 | [e2e/README.md](../../../e2e/README.md) → `e2e/<套件>/README.md` → 相邻 spec 与 `helpers.ts` |
| 实际渲染的组件 | [核心组件](../../../packages/dsh-invest/src/client/components/)、[自选组件](../../../packages/dsh-invest-watchlist/src/client/components/)，其他包先查对应的 `src/client/` |
| 双语按钮、提示与无障碍名称 | 同包 `src/client/i18nZh.ts`、`i18nEn.ts`。执行会话还要查 `packages/client/dsh-invest-executor-*/src/i18n*.ts` |
| DSH 加载的产物 | 对应包的 `lib/`。改 `src/` 后先重建，host 半还要重启隔离宿主 |
| 进入页面、建数据与截图 | [共用动作](../../../e2e/support/)，模块与函数见第 4 节 |
| 本地启动、项目、CI | [隔离运行器](../../../scripts/e2e/run.mjs)、[Playwright 配置](../../../playwright.config.ts)、[工作流](../../../.github/workflows/e2e.yml) |
| 临时目录 | 系统临时目录下的 `dsh-invest-e2e-home-*` 与运行器分配的工作区。`DSH_E2E_KEEP=1` 时从收尾日志取实际路径 |
| 截图与失败现场 | `artifacts/e2e/results-<RUN_ID>/<测试目录>/` 下的业务截图、`test-failed-1.png`、`error-context.md` 和按配置保留的 `trace.zip` |
| 默认报告 | `artifacts/e2e/html/index.html` 和 `artifacts/e2e/summary.json`。仅启用 list reporter 的命令不生成这两份报告 |

## 1. 找到套件和运行环境

先看 [套件索引](../../../e2e/README.md)、[Playwright 配置](../../../playwright.config.ts)、[隔离运行器](../../../scripts/e2e/run.mjs) 和 [CI 的 SUITES](../../../.github/workflows/e2e.yml)。上游受限看第 3 节，跳过与发布检查见第 7 节。先看目标目录的 README 与相邻故事。

| 被测内容 | 相对 `e2e/` 的套件目录 | 运行时要核对 |
|---|---|---|
| 独立应用 | `apps/dsh-invest-app-<slug>/` | 与 `apps/` 下包名完全一致，如 [世界](../../../e2e/apps/dsh-invest-app-world/)、[产业链](../../../e2e/apps/dsh-invest-app-industry-chain/)。在运行器按路径装应用及所需 provider |
| 核心与页面插件 | `packages/<短名>/`、`packages/core/<主题>/` | 如 [自选](../../../e2e/packages/watchlist/)、[执行会话](../../../e2e/packages/executor-session/)。检查 `bundles`、插件注入和 project 分配 |
| 数据源 | `integrations/dsh-invest-provider-<slug>/` | 按 [provider 索引](../../../e2e/integrations/README.md) 选 `ui/`、`data/`、`venues/<venue-id>/`，它们归属同一 provider 套件 |
| 跨包用户路径 | `journey/workbench/`、`journey/onboarding/`、`journey/domestic/` | 工作台路径默认启用脚本化模型。首启引导和国内用户各自使用干净环境 |
| 安装与平台 | `install/core/`、`install/upgrade/`、`install/platform/`、`install/mirror/` | 按路径分别选核心 tarball、版本化工作台、本地插件、镜像已发布包。镜像版本可能落后，复用现有跨版本 helper |
| 其他跨包场景 | `docs/`、`performance/`、`rsi/` | 文档模式安装 workbench。性能和自动交易的前置条件看各自套件 |

- 沿用 `NN-kebab-slug.spec.ts`。编号在套件内唯一即可，保留历史空号和执行顺序。`test.describe('US-<N> <中文标题>')` 下的标题写出用户操作和结果。
- **每个 spec 恰好被一个 SUITES 路径覆盖**。登记套件目录，不同时登记父组和子目录。ID 去掉 `e2e/` 再把 `/` 换成 `-`。例如 `suites=apps` 选整组，`suites=apps-dsh-invest-app-world` 只选世界。CI 将套件与平台组合并行，本地传 `e2e/apps`、`e2e/journey`、`e2e/install` 时按子目录串行启动独立宿主。
- 新建或移动套件要一起查相对 import、包与 provider 装载、`DSH_E2E_PATH` 分支、`testMatch/testIgnore`、CI 的 `needs/env`、[独立安装工作流](../../../.github/workflows/install-apps.yml)、跳过规则与单测、索引和技能示例。搜旧路径、旧 ID 和相对 `e2e/` 的文件名。用 `--list` 比较迁移前后用例标题和数量，再核对矩阵的平台、分组和环境。

## 2. 设计一条能区分成功与失败的故事

选择验证方式，避免一个外部依赖挡住所有断言。

| 要证明什么 | 前置与判据 |
|---|---|
| 入口、交互、布局、语法、空态 | 拆出独立用例。用确定数据固定布局，必要时暂缓实时报价。验证设置时还要看外面的表头、排序、主题或重开后的结果 |
| 行情、目录、订阅、实时推送、模拟撮合 | 保留真实上游和宿主链路，按用例探测服务。不要替换 `/sources`、伪造盘口或复用历史回放来证明实时可用。请求成功后检查实际市场、标的、周期、数据量或推帧 |
| 加载、缓存、乱序、限流恢复 | 在导航前按需替换目标帧，主动控制到达顺序。分开报告替身验证和真实供数结果 |
| 性能预算 | 等默认布局、报价首帧、订阅或 HTTP 回退完成再记基线，区分首次加载和重复挂载。见 [会话面板](../../../e2e/performance/05-session-panel-remount-budget.spec.ts) |

### 场景与缓存

- [`routeDataset`](../../../e2e/support/dataset-fixture.ts) 接收 mux 的 dataset id 和 params。只对命中项返回业务 payload 或等待中的 Promise，其他请求**同步返回 `undefined`** 交还宿主。别把整个 lookup 写成 `async`，否则未命中也会被当成 Promise 拦截。检查哨兵预取的 `limit`、翻页、刷新和同源其他分类。
- 验证重开时用 `readSceneSnapshot(page, scene, params)` 等当前参数的记录写入 IndexedDB，核对 `source`、`asOf` 与业务字段。在同一浏览器上下文里重开。若新建 Page，要在导航前重新注册路由。先扣住新帧，检查旧内容、原时间和**目标分类**的旧值提示，再放行并确认替换及提示消失。参考 [日历](../../../e2e/packages/calendar/01-agenda.spec.ts) 和 [快讯](../../../e2e/packages/home/16-news.spec.ts)。
- 验证竞态时先注册监听再触发动作。按 method、路径、会话或 slug、venue、ticker、周期等定位本次请求。主图预热可能抢先命中详情图，必要时用不同标的。让先选的结果后到，验证最后选择仍有效。持久化要等对应写入成功或重开复读，不能只看乐观更新。
- [行情缓存](../../../scripts/e2e/market-cache.mjs) 可跨次复用。指定单套件时，下载、执行会话可共享 `lake/_state`，其余套件的 Intent 和锁留在临时 HOME。冷启动用 `DSH_E2E_NO_CACHE=1`，它不清除当前浏览器的 IndexedDB。

## 3. 真实行情失败时怎么判断

### 先判断有没有独立探针

[`availability.ts`](../../../e2e/support/availability.ts) 按现货、U 本位、币本位区分 REST、盘口、成交流和归档。只选故事依赖的服务。WebSocket 探针只验握手，数据正确性仍由故事验证。

在 `e2e/journey/workbench/` 中从 `../../support/upstream.ts` 导入 `requireServices`。把下面这行放到现货模拟撮合的 `test` 回调开头，后续仍走真实下单与成交断言。

```ts
if (!(await requireServices('spotData', 'spotStream'))) return;
```

- `requireServices` 返回 `false` 时已记录 `upstream-restriction`，立即结束该条。只写 `await requireServices(...)` 会继续往下执行。探针通过后，缺帧、产品报错、协议异常仍须失败。不要捕获页面断言再补探针。
- [`runProviderStory`](../../../e2e/support/provider-story.ts) 通过 `services` 声明依赖，统一处理探测与受限取证。多市场同时指定 `market`、`ticker` 和 `query`，核对持久化标的与请求一致。动态目录可用 `discover: 'first'`。大目录用 `catalogWaitMs` 等索引，查看对应 slot 的行数、刷新状态和 `lastError`，分清目录未就绪和产品取数失败。

### 没有探针时，按被测链路核对证据

1. **HTTP** 用 [`expectUnavailable(label, status, body)`](../../../e2e/support/upstream.ts) 校验可读错误，随后结束该条。`429 + rate-limited` 需要说明，`502 + upstream-error` 还要有 `upstreamEvidence` 能识别的证据。`restriction` 可提取分类。优先保留具体网络码或上游 HTTP 状态，别复制正则。未知 502、410 退役、响应格式变化、空成功和本地订阅超额都要排查。
2. **界面** 等目标行或错误出现。受限分支核对错误分类、可读说明、可用的重试入口，按故事实际点击重试并留图。区分 [首页榜单](../../../e2e/packages/home/04-ranking.spec.ts) 明确认出的首帧超时、[第二源](../../../e2e/packages/home/10-scene-second-sources.spec.ts) 的目标源错误和 [行情多榜单](../../../e2e/support/market.ts) 的规则。`skipUnavailableBoards` 会逐卡断言，只有首帧超时而同屏没有已证实限制仍会失败。调用后结束该分支。
3. **湖下载** 若结算超时，先读对应 Intent 的 `lastAttempt.message` 与 `detail`。临时错误可能只在诊断环里，按本次标的与任务关联检查 `/dsh-invest/telemetry`。找不到证据就重抛原错误，见 [TDX 盘后包](../../../e2e/integrations/dsh-invest-provider-tdx/09-lake-history.spec.ts)。

**Playwright 等待超时、占位符或一次空列表本身都不能证明上游受限。** 不用 `test.skip`、裸 `catch` 或无条件 `return` 消掉失败。交付时标明受限点、证据与未覆盖的成功路径，即使报告显示通过。

## 4. 写可靠的交互和断言

### 优先复用 [e2e/support](../../../e2e/support/)

只在一个套件用的动作放该套件的 `helpers.ts`。跨套件动作放对应 support 模块，业务断言留在 spec。改签名时搜全部调用方并验证相关故事，单靠包内类型检查覆盖不到。共用 mock 和脚本化模型由运行器注入，不在 spec 里另起一套。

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
| `support/touch.ts` | 触摸手势 | `touchDrag`、`selectAcross` |
| `support/vela-panels.ts` | Vela 面板 | `openVelaPanel`、`closeVelaPanel` |
| `support/dataset-fixture.ts` | 控制场景帧与读缓存 | `routeDataset`、`readSceneSnapshot` |
| `support/upstream.ts` | 服务可用性与上游证据 | `requireServices`、`missingServices`、`expectUnavailable`、`restriction`、`upstreamEvidence` |
| `support/world.ts` | 世界应用与地球交互 | `openWorld`、`waitForWorldData`、`canvasChecksum` |
| `support/session-panel.ts` | 宿主聊天与右侧栏 | `newChat`、`sendMessage`、`openSessionPanel` |
| `support/prediction.ts` | 同事件多条曲线 | `siblingCurves`、`checkSiblingOverlay` |
| `support/plugin-navigation.ts` | 核心与组合包插件入口 | `investPluginEntry` |

### 从组件找到稳定锚点

先搜现有实现和故事，例如：

```bash
rg -n 'data-testid|data-column-id|aria-label' packages/dsh-invest-watchlist/src/client/components
rg -n 'settings-tab-|settings-pane-|settings-toggle-' e2e/packages/watchlist
```

缺少稳定定位点时把 `data-testid` 加在容器和关键控件上，内部优先用角色、名称或文本。两种写法任选与组件一致的一种。

```tsx
// createElement
const element = createElement('div', { className: 'dsh-invest-my-dialog', 'data-testid': 'my-dialog' }, children);

// JSX
const jsx = <div className="dsh-invest-my-dialog" data-testid="my-dialog">{children}</div>;
```

- testid 用 kebab-case，如 `table-settings`、`my-dialog-submit`。身份放在 `data-column-id`、`data-group-id` 等业务属性中。
- 自选设置的派生 ID 分别是 `settings-tab-${id}`、`settings-toggle-${key}`、`settings-pane-${tab}`。切换后先等目标分区可见，再在分区内断言，避免同一个弹窗的其他分区也能满足条件。
- 宿主侧栏入口可查 `getByRole('button', { name: /打开右侧边栏|Open right sidebar/i })`、`[data-sidebar-right-guide]` 和 `[data-dockkit-strip]`。优先复用 [trading.ts](../../../e2e/support/trading.ts) 处理恢复和首启。
- Portal 挂到 `body` 后从 `page` 查找弹窗或抽屉。多个席位并存时先用页面容器定域，例如自选的 `surface(page)`。仅在顺序确实代表目标时用 `.last()`。

### 入口、遮罩与真实点击

- 用业务容器、可访问角色和名称、稳定 `data-testid` 或业务 ID 定位。缺少锚点时在组件中按 kebab-case 补充。不要依赖生成类名、`nth-child`、固定行号或瞬时价格。双语可用 `/投资|Invest/i`，切换语言本身用 `exact: true` 匹配目标语言。循环项可用稳定的 `data-*` 业务键。tab、左栏整页和窗口可同时存在，先选定要验的那一份。
- `openChart` 默认抑制引导。测引导本身先 `forgetOnboarding()`，用 `openChart(page, { suppressOnboarding: false })`，只调 `dismissHostGates`。普通故事重载后按需 `dismissStartupGates`。工作区恢复时指南可能只出现一帧，每次看当前可用入口。
- 可能被宿主弹窗挡住的控件用 `clickThroughGates`。自动收起的竖栏即使在 DOM 里也可能已滑到屏外。优先用 `openWatchlist`、`openWorld`、`openMe` 等入口。手写导航重试时**每轮**先确认目标页还没打开，再 `passModalGates`、`ensureRailNav`、真实点击、断言目标内容。参考 [安装产业链](../../../e2e/install/core/03-industry-chain.spec.ts)。
- 不用 `force: true`、DOM `.click()` 或删除遮罩绕开点击。宿主 Modal 按目标内容过滤 `getByRole('dialog')`；窄屏可能走页面栈。核对焦点、Esc 返回、菜单单选关闭与多选保持、缩窄后查询和选择还在。退栈等最终页面，别断言一定抓到退出动画。
- 测设置时核对操作外的实际变化。受控复选框或开关按真实角色点击后等状态。自选添加走 `addSymbol` 或主搜索框 `batch-input`。用 `try/finally` 恢复偏好和自选数据，切回语言后等目标界面确实恢复再结束。

示例放在 `e2e/packages/watchlist/`。先读 [表格设置故事](../../../e2e/packages/watchlist/10-table-settings.spec.ts) 已有的操作，再按目标改断言。

```ts
/** 用户故事：从自选进入列设置。 */
import { expect, test } from '@playwright/test';
import { shot } from '../../support/shot.ts';
import { openWatchlist } from '../../support/watchlist.ts';

test.describe('US-N 自选表格设置', () => {
  test('打开面板、切 tab、看到真实内容', async ({ page }, testInfo) => {
    const panel = await openWatchlist(page);
    await panel.getByTestId('table-settings-button').click();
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

需要空自选作为前置时可复用 [窄屏、主题和语言](../../../e2e/packages/watchlist/05-responsive-theme-language.spec.ts) 的写法。下面的 hook 放在需要清空数据的 `describe` 内。只验证列设置入口时无需重置。

```ts
import { resetWatchlist, restorePreferences } from '../../support/watchlist.ts';

test.beforeEach(async ({ page }) => {
  await openWatchlist(page);
  await resetWatchlist(page);
});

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

## 5. 只跑受影响的故事

前置为 `pnpm install` 已完成、PATH 中有 `dsh`、本机有 Chrome。默认用隔离运行器。DSH 加载 `lib/`，改源码后先重建受影响的包与依赖，host 改动要重启隔离宿主。不要用 `dev:web` 打断现有会话。用 `pnpm exec playwright`，避免 npx 临时安装其他版本。

### 环境变量速查

| 变量 | 谁设置、什么时候用 |
|---|---|
| `DSH_E2E_PATH` | 调用者指定文件或套件目录，逗号分隔。应用装载、安装模式也按这个路径选择 |
| `DSH_E2E_GREP` | 按标题过滤，和路径一起用，避免同名故事误入 |
| `DSH_E2E_PROJECTS` | 按 Playwright project 名过滤，例如 `main`、`longbridge`、`ccxt`，可用逗号分隔 |
| `DSH_E2E_URL` | 运行器传给浏览器测试的带 token 入口，使用 `appUrl()` 读取，不写死端口 |
| `DSH_E2E_HOME`、`DSH_E2E_WORKSPACE` | 运行器注入的临时宿主目录与工作区，分别用 `dshHome()`、`workspaceDir()` 读取 |
| `DSH_E2E_RUN_ID` | 运行器自动传给 Playwright 的时间戳。直接运行 Playwright 时自行设唯一值，避免反复使用 `artifacts/e2e/results/` |
| `DSH_E2E_KEEP=1` | 保留临时目录用于查文件。默认收尾清理，不要保留带真实凭据的现场 |
| `DSH_E2E_INSTALL` | `install/core` → `core`，`install/upgrade` → `versioned`，`install/platform` → `local`，`install/mirror` → `mirror`。按路径自动选择 |
| `DSH_E2E_MIRROR_VERSION`、`DSH_E2E_REGISTRY` | 指定镜像测试版本与 registry，见 [镜像安装](../../../e2e/install/mirror/README.md) |
| `DSH_E2E_SCRIPTED_MODEL=1` | 使用脚本化模型。运行执行会话、会话面板、核心 mux 或性能用例时按 CI 的 `env` 设置 |
| `DSH_E2E_REAL_MODEL=1` | 运行需要真实模型的故事，例如自选动态分组。仍需有效凭据 |
| `DSH_E2E_REUSE_CREDENTIALS=1` | 已获授权且确有需要时将本机模型凭据复制到临时 HOME，脚本化模型不需要 |
| `DSH_E2E_DISABLE_DOTENV=1` | 忽略仓库根 `.env`，不清除 shell 已传入的凭据 |
| `DSH_E2E_NO_CACHE=1`、`DSH_E2E_CACHE_DIR` | 关闭行情缓存复用或指定独立缓存目录 |

### 本地凭据与无凭据分支

按故事需要通过本机环境或未纳入版本库的根 `.env` 提供 `LIXINGER_TOKEN`、`TUSHARE_TOKEN`、`FMP_API_KEY`、`INFOWAY_API_KEY` 等。控制变量如 `DSH_E2E_PATH`、`DSH_E2E_GREP` 直接设在启动环境。测试“没有 Token 时入口隐藏”要同时关掉 `.env` 加载、排除启动环境里的同名变量。只断言入口或可用状态，避免打印密钥或把值写入截图。

### 运行示例

以下命令只跑[自选窄屏故事](../../../e2e/packages/watchlist/05-responsive-theme-language.spec.ts)。

```bash
story=e2e/packages/watchlist/05-responsive-theme-language.spec.ts
pnpm exec playwright test "$story" --list --reporter=list
DSH_E2E_PATH="$story" pnpm run e2e        # 先 build:all，仅跑目标故事
DSH_E2E_PATH="$story" pnpm run e2e:run    # 已构建，重跑该文件
DSH_E2E_PATH="$story" DSH_E2E_KEEP=1 DSH_E2E_GREP='窄屏' pnpm run e2e:run  # 已构建
```

Windows PowerShell 下可临时指定文件，结束后恢复环境。

```powershell
$previous = $env:DSH_E2E_PATH
try {
  $env:DSH_E2E_PATH = 'e2e/packages/watchlist/05-responsive-theme-language.spec.ts'
  pnpm run e2e:run
} finally {
  $env:DSH_E2E_PATH = $previous
}
```

- `--list` 只验证收集和导入。需要界面证据时实际运行目标故事。`DSH_E2E_PATH` 和 `DSH_E2E_PROJECTS` 支持逗号分隔，`DSH_E2E_GREP` 按标题过滤。默认单 worker，单条 180 秒、断言 30 秒、失败重试一次，以 project、故事与启动命令的覆盖为准。`ccxt` 会留下交易所连接、账户与策略，独立成 project 并放在最后。避免本地并发覆盖共享报告。
- 同一宿主内共用 profile 和工作区。各自建数据，用 `unique(prefix)` 区分。用 `appUrl()` 进入带 token 的地址换取会话 cookie，再走宿主 HTTP。路径用 `dshHome()`（`DSH_E2E_HOME`）和 `workspaceDir()`（`DSH_E2E_WORKSPACE`），跨平台比较真实目录时统一规范化。复用已知隔离实例时经环境变量注入 `DSH_E2E_URL` 和所需目录，手动设置唯一 `DSH_E2E_RUN_ID`。
- 普通运行加载仓库根 `.env`，非空值优先，`DSH_E2E_*` 控制项不从文件覆盖。验证无凭据场景用 `DSH_E2E_DISABLE_DOTENV=1` 并排除启动环境的对应变量。脚本化模型用 `DSH_E2E_SCRIPTED_MODEL=1`。真实模型故事按需启用 `DSH_E2E_REAL_MODEL=1`，只有明确需要且获授权时才用 `DSH_E2E_REUSE_CREDENTIALS=1` 复制本机凭据。不要把凭据、带 token 的 URL 或完整诊断响应写进报告。
- 行情专项运行二选一。`DSH_E2E_MARKET_LIVE=1` 走 [真实供数](../../../e2e/packages/market/12-live-supply.spec.ts)，`DSH_E2E_MARKET_OFFLINE=1` 或 `429` 走 [离线供数或限流重试](../../../e2e/packages/market/13-offline-supply.spec.ts)。运行器会指定文件与 `main`，不重试、不开 trace、只用 list reporter。不要拿上次的 HTML 或 summary 当本次结果。

## 6. 核对截图与失败现场

- 断言稳定后再截图。整页用 [`shot(page, testInfo, 'ascii-name')`](../../../e2e/support/shot.ts) 同时附到报告；局部用 `locator.screenshot({ path: testInfo.outputPath('panel.png') })`。手算 clip 时先滚入视口，取元素矩形和视口的交集并确认宽高大于零，见 [发现页卡片](../../../e2e/packages/home/02-discover.spec.ts)。截图不写回仓库。
- 在 `artifacts/e2e/results-<RUN_ID>/` 中按文件名、写入时间和对应测试确认批次。隔离运行器自动设时间戳。不要只找最新目录，中断或重试会留下空目录或旧图。找不到 PNG 时检查本次 HTML 附件。

```bash
find artifacts/e2e -name 'us5-narrow.png' -mmin -30 -exec ls -l {} +
```

```powershell
Get-ChildItem artifacts/e2e/results-* -Filter us5-narrow.png -File -Recurse |
  Sort-Object LastWriteTime -Descending | Select-Object LastWriteTime, FullName
```

**旧图陷阱**：`ls -td artifacts/e2e/results-* | head -1` 可能命中一次中断留下的空目录。测试子目录名由 Playwright 截断并加哈希，不要手拼。固定位置的旧图也不会随下一次失败消失。用上面的命令找到截图后对照本次开始时间、用例标题和重试序号，按绝对路径打开。输出目录已被清理时，检查本次报告内 `shot()` 附加的图片。

用图像查看工具打开本次 PNG，逐项检查。

1. 页面确实处在本次要证明的成功、空态或受限状态。
2. 没有被侧栏宽度裁掉，关键列/按钮在视口内（必要时 `toBeInViewport()`）。
3. 没有和宿主 UI 重叠、没有被遮罩盖住、没有被 `position: fixed` 错位。
4. 空态/错误态文案可读（如果这条故事覆盖它）。
5. 深浅色、窄屏按故事要求切换后仍然可读。
6. tab 与工作台窗口两份时，截的是你要证明的那一份。
7. 截图时机在断言之后（状态已稳定），滚动位置是你要展示的那一段。

失败时先看同目录 `test-failed-1.png` 和 `error-context.md` 中的 Page snapshot，再对照请求、错误分类和当前选择。需要保留临时 HOME 与工作区时用 `DSH_E2E_KEEP=1`，避免保留含凭据的现场。用 `pnpm exec playwright show-report artifacts/e2e/html` 查看报告，有 trace 时用 `pnpm exec playwright show-trace <trace.zip>`。修复后只重跑相关文件，保留首次失败与复验结果。

## 7. CI 与交付检查

[正式发布](../../../.github/workflows/release.yml) 的 latest 非演练任务要求同一提交完整通过 E2E。手动 `require_full` 也会启用严格检查。筛选套件、平台或标题的局部运行只能证明对应范围。

- **跳过**仅用于明确的前置条件。按 [policy.mjs](../../../scripts/e2e/policy.mjs) 核对相对 `e2e/` 的文件名、原因原文、平台、可选开关或凭据，部分规则还限定标题。已配置却跳过、缺少必需凭据、无原因、失败后跳过都要排查。矩阵 `needs` 缺失导致的整套缺席也会阻断完整验收。
- **重试通过**仍算 flaky。严格模式要求所有任务都有有效报告，失败、非预期跳过和重试通过均为零。普通手动运行保留 Playwright 原始退出状态，另看摘要。对照 [reporter](../../../e2e/reporters/summary-reporter.ts) 和 [summary.mjs](../../../scripts/e2e/summary.mjs) 核对 `artifacts/e2e/summary.json` 的用例明细、尝试次数和错误。
- 改探针或门禁时按改动选相关离线测试。只在本次生成了 summary 时复核单个任务，平台填实际的 `linux`、`macos` 或 `windows`，保留该次开关值。

```bash
node --test scripts/e2e/upstream.test.mjs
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
| 用 `tbody tr` 第 N 行 | 排序/虚拟化会变；用业务 ID / 内容过滤 / 稳定 testid。 |
| 干净 profile 首进投资不关 Welcome | 遮罩会吃掉导航点击；`openChart` 默认会抑制引导，故事中途 reload 后再调 `dismissStartupGates`（`e2e/support/gates.ts`）。**测引导本身**才用 `openChart(page, { suppressOnboarding: false })` + `dismissHostGates`。 |
| 截图放在断言之前 | 拍到 loading/半截状态；先断言，再截图。 |
| 新插件只写 spec | `scripts/e2e/run.mjs` 没注册它，页面里根本没有入口。 |
| 把 `requireServices` 只当成等待 | 返回 `false` 时立即结束依赖行情的用例；与行情无关的断言拆开跑。 |
| 加长所有等待或靠重跑转绿 | 锁定迟到的请求、目标行或可见状态。严格发布检查会拦截 flaky。 |
| 两次本地运行同时写产物 | 每次运行器启动都有独立的临时 HOME，默认 HTML 和 summary 路径却相同。本地串行跑。 |

## 完成前自检

按任务类型核对适用项。纯文档与套件整理只核对变更涉及的部分，不能用 `--list` 代替界面验收。

- [ ] 故事有用户轨迹，断言是**文本/角色/计数**，不是「元素存在」。
- [ ] 选择器来自 `data-testid` 或稳定 role，不是生成类名/`nth-child`。
- [ ] 界面故事已在隔离宿主跑过，或说明复用的是哪个隔离实例。
- [ ] 打开了**本次** `results-<RUN_ID>` 下的 PNG，并逐条核对了上面的 7 项。
- [ ] 发生失败时看过 `error-context.md`、失败图与可用的 trace，未把旧图当证据。
- [ ] `e2e/<dir>/README.md` 已记录故事、轨迹、关键断言和截图名。新增或迁移的目录已核对索引、CI、运行器和唯一覆盖。
- [ ] 跨套件动作放进了 `e2e/support/` 对应模块，套件 `helpers.ts` 没有复制一份。
- [ ] 截图全部走 `testInfo.outputPath()` / `shot()`，没有写进 `e2e/**/screenshots/`。
- [ ] 没有留下临时 spec、硬编码 URL、被改脏的 `settings.json`/`watchlist.json`。
- [ ] 需要 Token 的故事已说明凭据是否可用和实际覆盖范围；验证隐藏分支时用 `DSH_E2E_DISABLE_DOTENV=1`，没有把 Token 值写进截图/断言/日志。
- [ ] 纯逻辑边界由单测覆盖。临时验证用的 spec 已清理。
- [ ] 说明跑过的文件、平台、实际数据来源、是否使用替身、受限或重试，以及哪些结果仍未验证。
- [ ] 界面改动已查看本次截图，附路径或报告链接；已检查敏感内容，未提交临时 spec、截图或本机状态。
