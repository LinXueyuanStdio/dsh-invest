# Prediction market P1：真实页面验收、叠加与多 outcome 事件

## 目标

在 P0（概率轴 + outcomes 侧栏）之上把预测市场视图补完整，并用真实 DSH 页面截图/点击证明：

1. 真实页面：Polymarket 概率轴、outcomes、切换 outcome、切回 crypto 恢复。
2. 同一市场的所有 outcome 在图内叠加，当前选中仍是主图，不重复画自己。
3. Gamma `/events` 下的多候选/多 outcome 事件能按事件聚合，而不是只按单个 market 的 question 聚合。
4. 所有结论都有 e2e 截图与断言；相关单元测试、typecheck、build 通过；提交。

## 已调研到的事实

- `scripts/e2e.mjs` 已安装 `dsh-invest-provider-polymarket`，所以真实页面 e2e 不需要额外装 provider。
- 当前 Symbol Search 的 Polymarket 索引在 e2e 里不稳定（目录 `/data/polymarket/symbols` 有行，但搜索框 `No symbols match`）；这不是本功能引入的。e2e 用磁盘上的 `chart.json` 造两张真实图（Prediction / Crypto）再点 tab，避开搜索索引。
- Vela 原生指标接缝：`NativeIndicatorContribution` + `chart.addNativeIndicator(type)`；`EngineApi.market.symbols/bars` 可拿同 venue 的 sibling outcomes。
- 概率轴接缝：`chart.renderer.set('priceAxisTicks', fn | null)`；P0 已接。
- 目录 wire 目前只投影 ticker/market/description/type；`venueSymbolOf` 会丢掉 provider 返回的价格。P1 需要把 `price` 透传，供面板/叠加做冷启动兜底。

## 任务

### Task 1：真实页面 e2e（已完成）

- `e2e/charts/13-prediction.spec.ts`：种子 Prediction/Crypto 两张图 → 打开真实图表 → 断言概率面板、≥2 outcome、选中项、概率百分比 → 点 sibling 切换 → 点 Crypto tab 断言面板关闭、图表恢复价格轴。
- `data-testid`：`prediction-panel` / `prediction-question` / `prediction-outcome` / `prediction-retry`。
- 截图：`01-prediction.png`、`02-switched-outcome.png`、`03-crypto-restored.png`；必须用 `read_image` 逐张看过。
- 运行：`DSH_E2E_PATH=e2e/charts/13-prediction.spec.ts pnpm run e2e:run`。
- 注意：`scripts/e2e.mjs` 的 `build:all` 当前被 Polymarket provider 的既有 `dsh-invest/identity` runtime import 自检挡住；本功能验证用 `e2e:run`（先构建核心，provider lib 已存在）。这是另一个 WIP，不在这里修。

### Task 2：同市场 outcome 叠加

- 新文件 `src/client/chart/prediction-overlay.ts`：
  - `PREDICTION_OVERLAY_CONTRIBUTION_ID = 'dsh-invest:prediction-overlay'`
  - `PREDICTION_OVERLAY_TYPE = domIdOf(...)`
  - `NativeIndicatorContribution`：`title:'Outcome overlay'`、`paneHint:'price'`、`overlay:true`、`legend:false`、`multiInstance:false`。
  - `create()` 从 `EngineApi.symbol` 取当前 ticker，`api.market.symbols(venue)` 取同 question 组；排除 selected；最多 8 条；`api.market.bars({limit:2,timeframe:api.timeframe})` 取 sibling 最后概率；`ctx.emit({ series, paneHint:'price' })`。
  - 数据不足时 emit 空 series；不得抛异常。
- `extensions.ts` 静态注册 overlay contribution（类型全局注册一次）。
- `vela-controller.ts`：
  - `syncPredictionOverlay()`：prediction 时 `chart.addNativeIndicator(PREDICTION_OVERLAY_TYPE)`；非 prediction 时 handle.remove()。
  - 在 market:changed / load:end / destroy 中同步；避免重复实例。
- 默认打开；面板内暂不做 toggle（P2 再补）。
- **2026-11-29 实测暂停**：一次 overlay 直接拉 7 条 sibling history，Polymarket CLOB
  出现 429/502，真实图变成 Data source unavailable。先不默认挂载（controller 里
  `PREDICTION_OVERLAY_ENABLED = false`），下一版按官方 30/min 限流、串行退避与缓存
  再开；或者先用目录 `price` 画平线，不拉历史。

### Task 3：Gamma `/events` 多 outcome 事件

- 先扩展宿主目录 wire 的 `eventId`（或等价 group 字段）：
  - `SymbolRow` / `VenueSymbol` / `ContributionSymbol` / `venueSymbolOf` / `feed` `/symbols` 投影 / `host-provider.symbolOf`。
- Polymarket provider：
  - `/events` 读取活跃事件；每个 event 下取各 market 的 outcome 行；给行带 `eventId`。
  - 去重与限流：沿用 Gamma 分页/并发纪律；失败保持整次失败，不返回半份。
- `prediction-view`：优先按 `eventId` 分组；没有 eventId 时退回同一 question；selected 必须能找到。
- 面板标题显示 event title（若目录提供）否则 question。

### Task 4：e2e 与提交

- 在 `13-prediction.spec.ts` 增加：
  - 叠加曲线存在：用 Vela 原生指标/图例或 DOM 可断言入口；截图里能看到至少两条 sibling 曲线。
  - 多 outcome event：用 seed 的 eventId 行或真实 `/events` 第一行，断言 outcome 数 > 2 / 候选名可见。
- 运行相关 vitest、typecheck、build、e2e；打开本轮的 PNG 检查。
- 更新 `CHANGELOG.md`；`git add` 只加本功能文件并 commit。

## 验收

- [ ] e2e 截图/点击通过，且截图实际显示概率轴、面板、切换、恢复。
- [ ] 同市场 sibling 曲线叠加；selected 不重复；最多 8 条。
- [ ] 多 outcome event 按 event 聚合。
- [ ] 单测/类型/构建通过；提交只含本功能文件。
