# Prediction Market 生产化重构计划

Status: ready-for-agent
日期: 2026-11-30

## 目标

把当前“P0 概率轴 + outcomes 侧栏 + 半成品 overlay”重构到 `docs/prediction-market/index.html` 原型的数据与渲染形态：

- 同市场/同事件的全部 outcome **完整历史概率曲线**同时出现；
- 当前 outcome 仍是主图，其他 outcome 由 native indicator 多序列叠加；
- 图内 custom outcome legend 逐项显示概率/颜色/当前项；
- 叠加默认开、面板可关；
- 多 outcome 事件可切换；
- 数据只由 host/controller 预取一次，native indicator 不再自己请求 provider；
- 不新增 HTTP 路由，只扩展现有 `/symbols` wire 字段与复用 `MarketApi`。

## 当前事实

- 概率轴、outcomes 侧栏、事件 `eventId` 聚合、CLOB 2.2s 限流已落地。
- `prediction-overlay.ts` 已改成“store + native 只 emit”的形状，但 controller 还没有 `setPredictionOverlayData()`，所以当前工作区 overlay 是空的。
- 原型的关键顺序是：

```text
chart ready / renderChart
  → ensureOverlayData(): 预取全部 outcome history
  → state.overlaySeries
  → syncOverlay(): addNativeIndicator
  → native.draw(): 仅 ctx.bars() 对齐 + emit
```

- 当前生产在 native `start()` 里自己 `market.bars()`，会被 chart.ready / 限流队列卡住；必须把数据责任移回 controller。

## 设计

### 数据边界

```text
ChartPage
  /sources ──► registerHostVenue
  createVelaController
    └─ HostProvider(venue)
         ├─ /router/catalog   (目录/事件/概率字段)
         ├─ /router/history   (当前 outcome 主图)
         └─ /data/:venue/bars (面板/overlay sibling 历史)

VelaController
  ├─ contributionMarket.symbols(venue)     // 一次 event 分组
  ├─ contributionMarket.bars(sibling)      // 并发预取，provider 限流
  ├─ PredictionOverlayStore                // symbol|timeframe → series
  ├─ PredictionLegendView                  // chart cell 左上角 chips
  └─ chart.addNativeIndicator(overlay)     // 只读 store
```

### 模块职责

- `prediction-overlay.ts`
  - `PredictionOverlaySeries` / store；
  - `set/get/clear`；
  - native contribution 只做时间对齐与 emit；
  - `overlayEnabled` 状态 + 订阅（供 panel/controller）。
- `prediction-legend.ts`（新）
  - 纯 DOM view：问题/事件标题、每 outcome 色点 + 概率、当前项高亮；
  - 挂到 `.vela-cell`，`pointer-events:none`；
  - `data-testid="prediction-legend"` / `prediction-legend-item`。
- `prediction-panel.ts`
  - 保留 outcomes 列表；
  - 增加 overlay toggle（接线到 store）；
  - P1 再加 hero/picker/updated/source。
- `vela-controller.ts`
  - `syncPredictionOverlay`：预取 → store → add；
  - `syncPredictionLegend`：用同一份 group/bars 渲染；
  - 切标的/切 cell/关闭叠加时取消并清理。
- `prediction-view.ts`
  - 事件分组、ticker 解析、最后概率保持纯函数。

## Task 1：overlay store 接线（最高优先）

**文件**: `prediction-overlay.ts`, `vela-controller.ts`

1. store key 使用 `symbol + timeframe`；导出 `setPredictionOverlayData` / `clearPredictionOverlayData`。
2. controller 在 `chart.ready()` 后：
   - `contributionMarket.symbols(venue)`；
   - `predictionGroupOf` 得 event/同 question 组；
   - 排除 selected，最多 8 个 sibling；
   - `Promise.all` 预取 `limit=600` 的 bars；
   - 写入 store；
   - 再 `addNativeIndicator(PREDICTION_OVERLAY_TYPE)`。
3. 加 `seq`/`Abort` 防止切标的时旧请求覆盖；切非 prediction/关闭叠加时 `remove()` + `clear`。
4. native `start()/onBars()` 只读 store；无数据 emit 空 series。
5. 单测：
   - 3 个 outcome：selected 被排除，其余 3 条 series；
   - 切 selected：store 更新后旧 series 消失；
   - 空 store emit 空。

**验收**: e2e 里能看到至少 2 条完整 sibling 曲线；native 不直接请求 provider。

## Task 2：图内 outcome legend

**文件**: `prediction-legend.ts`（新）, `vela-controller.ts`, `styles.ts` 或 panel style

1. 找到当前 active cell 的 `.vela-cell`，挂绝对定位 legend。
2. 内容：
   - 第一行：venue + ticker（如 `POLYMARKET · 561974.1`）；
   - 每个 outcome：色点 + label + `63%`；
   - 当前项 `aria-current="true"`、淡底/加粗。
3. 数据来自 controller 的 group + store；当前概率优先取 sibling/selected 最后一根 bar。
4. 切标的、切 cell、resize 时重渲染；销毁时移除。
5. 单测：DOM 文本、颜色、选中项、`pointer-events`；e2e 断言 legend 和 outcome 数。

**验收**: 截图左侧 legend 能看到每个 outcome 的概率，主图颜色与 legend 对应。

## Task 3：overlay toggle

**文件**: `prediction-overlay.ts`, `prediction-panel.ts`, `vela-controller.ts`

1. store 导出 `enabled` 与 `subscribe`，默认 `true`。
2. panel 顶部加 `叠加全部 outcome` checkbox，切换调用 store。
3. controller 订阅：关闭时 remove native + clear store；打开时重新预取/add。
4. 不写 localStorage（原型也是会话内）；P2 如需持久化走 chart document。
5. 单测/ e2e：默认显示叠加；关闭后 canvas 只有主图、legend 仍在；再开恢复。

## Task 4：面板补齐 hero / picker / updated

**文件**: `prediction-panel.ts`

1. hero：大号概率、概率条、24h Δpp、`as of`/`updated`、source。
2. market picker：搜索、事件列表、选择后切 symbol；优先复用现有 symbol search，索引不可用再走 panel 自建 picker。
3. outcomes 列表保留，和 legend 共享颜色映射。
4. 状态：loading / empty / failed / stale / no trades。
5. 单测：hero 文本、picker 过滤/键盘、切换回调。

## Task 5：结算、倒计时、stale

**文件**: `host-provider.ts`, `shared/chart-contributions/types.ts`, `vela-controller.ts`

1. provider detail 的 `endDate`/resolution 映射到 `SymbolInfo`/contribution facts（不新增 HTTP 路由）。
2. 结算竖线/标签用 Vela marks；已结算显示 `Resolved`，无结算数据显示 `resolution date unknown`。
3. 顶部/legend 显示 `resolves in 12d`；是否 stale 由 bars asOf 判定。
4. 测试：有/无 resolution、已结算、stale、no trades。

## Task 6：概率读数一致性（P2）

- 当前 Vela 的 last price/crosshair/status line 仍是 0.63；轴和面板是 63%。
- 不采用 chart 级 `formatters.price`（会污染指标 pane）。
- 方案 A（推荐）：Vela 核心加 `SymbolInfo.probability` + pane-aware formatter；方案 B：host 只隐藏 last price，用 legend/status 替代。
- 在 Vela 能力到位前，文档明确这是已知差异。

## Task 7：E2E 与文档

1. `e2e/charts/13-prediction.spec.ts` 增加：
   - 3 个 outcome 的 legend/数条曲线；
   - toggle 关闭/打开；
   - 多 outcome 事件切换；
   - 截图 `01`–`06`，必须 `read_image` 打开。
2. 写 `docs/prediction-market/data.html`：
   - 前端 → `/sources` → controller → HostProvider → `/router|catalog|history` → provider manifest → Gamma/CLOB；
   - 字段扩展：`price/eventId/eventTitle/outcomeIndex`；
   - 明确 **没有新增 HTTP 路由**；
   - 订阅/轮询、缓存、CLOB 30/min 限流、失败语义。
3. 更新 `CHANGELOG.md` / e2e README。

## 验收

- [ ] overlay 至少 2 条完整历史曲线（非平线）；
- [ ] legend 每项概率/颜色/当前项；
- [ ] toggle 默认开、可关；
- [ ] 多 outcome 事件可切换；
- [ ] 无新增 HTTP 路由；
- [ ] 相关 vitest/typecheck/build/e2e 通过；
- [ ] 截图亲自打开检查；
- [ ] 只提交本功能文件。

## 风险

- CLOB 30/min：预取 7 个 sibling 约 15s；必须复用 provider limiter，避免图表/面板/overlay 各自突发。
- `chart.ready()` 可能被 backfill 拖慢：overlay 首帧会晚，但不应阻塞主图；可先挂 legend，再补曲线。
- Vela native indicator 的 series 对齐要求：所有 points 必须按当前 chart bars 的 time；store 只保存原始 bars，native 统一 align。
- 事件 `/events` limit > 50 强制 gzip：固定 50；坏 market 跳过，不能让整份目录 500。
