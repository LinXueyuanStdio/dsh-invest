# 预测市场概率视图（P0）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 `docs/prediction-market/index.html` 验证过的 P0 预测市场视图落到真实 dsh-invest 图表页：活跃 Polymarket 图使用概率轴，并在右侧提供一个按同市场分组的 outcomes 面板；不改 Vela 上游。

**Architecture:** 概率轴通过 Vela renderer 的 `priceAxisTicks` 运行时钩子逐 cell 安装，非 prediction 标的恢复内置刻度。outcomes 面板用现有 `MarketApi.symbols()` + `MarketApi.bars()` 聚合同一 question 的 outcome 行，按活跃标的动态注册/注销，避免把预测面板常驻到所有图。

**Tech Stack:** TypeScript、VelaWorkspace 0.10.19、dsh-invest chart contributions、vitest/jsdom。

**Spec:** `docs/prediction-market/index.html`

## Global Constraints

- 不在核心写 Polymarket 协议知识；provider 仍是唯一知道 Gamma/CLOB 字段的地方。
- 不改 npm 包名 `dsh-invest`，不在核心包内上提构建工具链。
- 响应式/样式遵循现有 chart contributions；面板文案走 `t()` / `msg()`，不写实现说明。
- 测试只跑本计划涉及的文件；不要跑全量 `check:all`。
- 注释保持精简：只写代码与文档都表达不了的取舍。
- 每个 task 完成后提交自己的文件，别动其他 agent 的 WIP。

## Review Focus

- 活跃 cell 从 prediction 切到 crypto 时，概率刻度必须消失，指标 pane 不能用概率刻度。
- 活跃 cell 在 yes/no、不同 market 之间切换时，outcomes 面板不能残留上一组 outcome。
- 概率轴在自动缩放/缩放到 0.6–0.7 时仍只显示 0–100 区间内的百分比刻度，50% 只在可见范围内出现。
- 目录失败或某个 outcome 的 bars 失败时，面板显示可重试状态，不能一直转圈。
- 同 question 的其他 outcome 不应按字符串前缀误合并到另一个市场。

---

### Task 1: 概率轴 tick 助手与 per-cell 安装

**Files:**
- Create: `packages/dsh-invest/src/client/chart/prediction.ts`
- Create: `packages/dsh-invest/tests/client/chart/prediction.spec.ts`
- Modify: `packages/dsh-invest/src/client/chart/vela-controller.ts`

**Interfaces:**
- Consumes: `hostVenueIsPrediction(venueId)` from `./host-provider.ts`；Vela `renderer.set('priceAxisTicks', fn | null)`。
- Produces:
  ```ts
  export interface PredictionAxisTick { price: number; label: string; major?: boolean }
  export interface PredictionAxisContext {
    readonly pane: { readonly kind: 'price' | 'study' };
    readonly min: number;
    readonly max: number;
    readonly mode: 'price' | 'percent' | 'indexed';
  }
  export function predictionAxisTicks(ctx: PredictionAxisContext): PredictionAxisTick[] | null;
  export function venueOfChartSymbol(symbol: string): string;
  ```

- [ ] **Step 1: 写失败测试**

```ts
import { describe, expect, it } from 'vitest';
import { predictionAxisTicks, venueOfChartSymbol } from '../../../src/client/chart/prediction.ts';

const ctx = (min: number, max: number, kind: 'price' | 'study' = 'price') => ({
  pane: { kind }, min, max, mode: 'price' as const,
});

describe('predictionAxisTicks', () => {
  it('非价格 pane 不接管', () => {
    expect(predictionAxisTicks(ctx(0, 1, 'study'))).toBeNull();
  });
  it('全 0–1 区间给百分比刻度并标出 50%', () => {
    const ticks = predictionAxisTicks(ctx(0.1, 0.9));
    expect(ticks?.map((t) => t.label)).toEqual(['25%', '50%', '75%']);
    expect(ticks?.find((t) => t.label === '50%')?.major).toBe(true);
  });
  it('缩放到 0.6–0.7 时不显示 50%', () => {
    const ticks = predictionAxisTicks(ctx(0.6, 0.7)) ?? [];
    expect(ticks.map((t) => t.label)).not.toContain('50%');
    expect(ticks.every((t) => t.price >= 0.6 && t.price <= 0.7)).toBe(true);
  });
});

describe('venueOfChartSymbol', () => {
  it('取第一个冒号前的小写 provider', () => {
    expect(venueOfChartSymbol('POLYMARKET:561974.1')).toBe('polymarket');
    expect(venueOfChartSymbol('BINANCE:BTCUSDT')).toBe('binance');
    expect(venueOfChartSymbol('BTCUSDT')).toBe('');
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/chart/prediction.spec.ts`
Expected: FAIL，`prediction.ts` 不存在 / 导出未定义。

- [ ] **Step 3: 实现助手**

`prediction.ts` 只做纯计算：
- `venueOfChartSymbol` 取第一个冒号前、`trim().toLowerCase()`。
- `predictionAxisTicks`：`pane.kind !== 'price'` 或 `mode !== 'price'` 时返回 `null`；`min/max` clamp 到 [0,1]，`max <= min` 返回 `null`；步长按 span：`>0.5 → 0.25`，`>0.2 → 0.1`，`>0.08 → 0.05`，否则 `0.02`；只产出 `[min,max]` 内、且 `price ∈ [0,1]` 的刻度；50% 在范围内时补一条 `major: true`；label 为整数百分比。

- [ ] **Step 4: 接到活跃 cell**

在 `vela-controller.ts`：
- import `predictionAxisTicks, venueOfChartSymbol` 和 `hostVenueIsPrediction`。
- 新增：
  ```ts
  function syncPredictionAxis(): void {
    const chart = cell?.chart;
    if (chart === undefined) return;
    const isPrediction = hostVenueIsPrediction(venueOfChartSymbol(cell.symbol));
    try {
      chart.renderer.set('priceAxisTicks', isPrediction ? predictionAxisTicks : null);
    } catch { /* 旧 renderer 没有该 feature 时保持内置刻度 */ }
  }
  ```
- `cell = workspace.active ?? workspace.cell(CELL_ID)!;` 之后调用一次。
- `attachMarket()` 的 `market:changed` 回调里、`notifyMarketChange()` 之前调用。
- `cell:active` 回调里 `attachMarket()` 之后调用。

- [ ] **Step 5: 跑测试与类型检查**

Run:
```bash
pnpm --filter dsh-invest exec vitest run tests/client/chart/prediction.spec.ts
pnpm --filter dsh-invest exec tsc --noEmit -p tsconfig.json
```
Expected: 测试 PASS，类型检查通过。

- [ ] **Step 6: 提交**

```bash
git add packages/dsh-invest/src/client/chart/prediction.ts \
  packages/dsh-invest/src/client/chart/vela-controller.ts \
  packages/dsh-invest/tests/client/chart/prediction.spec.ts
git commit -m "feat(chart): install probability axis for prediction symbols"
```

---

### Task 2: 同市场 outcome 分组视图模型

**Files:**
- Create: `packages/dsh-invest/src/client/chart/prediction-view.ts`
- Create: `packages/dsh-invest/tests/client/chart/prediction-view.spec.ts`

**Interfaces:**
- Consumes: `ContributionSymbol`（`ticker` / `description` / `type`）。
- Produces:
  ```ts
  export interface PredictionOutcomeView {
    readonly ticker: string;
    readonly label: string;
    readonly selected: boolean;
  }
  export interface PredictionGroup {
    readonly question: string;
    readonly outcomes: readonly PredictionOutcomeView[];
  }
  export function predictionGroupOf(
    selectedSymbol: string,
    rows: readonly { ticker: string; description?: string; type?: string }[],
  ): PredictionGroup | undefined;
  export function lastProbabilityOf(bars: readonly { close: number }[]): number | undefined;
  export function tickerOfChartSymbol(symbol: string): string;
  ```

- [ ] **Step 1: 写失败测试**（同 question 分组、selected 优先、非 prediction 空、last close）
- [ ] **Step 2: 跑测试确认失败**
- [ ] **Step 3: 实现**：`description` 以最后一个 ` · ` 拆成 `question` / `outcome`；question 与 selected 的 question 完全相等才入组；去重 ticker；selected 置顶；`lastProbabilityOf` 取最后一根 finite close。
- [ ] **Step 4: 跑测试与 typecheck**
- [ ] **Step 5: 提交**

---

### Task 3: 静态 prediction outcomes 面板

**Files:**
- Create: `packages/dsh-invest/src/client/chart/prediction-panel.ts`
- Modify: `packages/dsh-invest/src/client/chart/extensions.ts`
- Modify: `packages/dsh-invest/src/client/chart/vela-controller.ts`

**Interfaces:**
- Consumes: `PanelApi`（`symbol`、`market.symbols`、`market.bars`、`onMarketChange`、`togglePanel`）。
- Produces: `predictionPanelContribution`（`ChartPanelContribution`）与 `PREDICTION_PANEL_ID`。

为什么是静态注册：贡献注册表是**模块级全局表**，动态注册会出现在同一页的其它 Vela workspace；
而 Vela 的 panel descriptor 没有 `when`。所以面板常驻注册，控制器只在 prediction 标的时自动打开，
切到非 prediction 时关闭；面板自身在非 prediction 标的显示空态。

- [ ] **Step 1: 写失败测试**：面板标题、同 question 分组、切换 outcome 时 `market.bars` 被调用、错误态可重试。
- [ ] **Step 2: 跑测试确认失败**
- [ ] **Step 3: 实现**：
  - `predictionPanelContribution` 注册 `dsh-invest:prediction` panel，title `Outcomes`，icon `dsh-watchlist`。
  - mount 后读取 `api.symbol` + `api.market.symbols(venue)`，用 `predictionGroupOf` 分组；对每个 outcome 调 `api.market.bars({ limit: 2 })` 取最后概率；selected 行高亮；点击行切 `setSymbol`。
  - 加载中/空/错误三态都有文本和重试。
- [ ] **Step 4: 在 `installVelaExtensions()` 静态注册**；controller 在 prediction 时 `togglePanel(PREDICTION_PANEL_ID, true)` 一次，离开时关闭。
- [ ] **Step 5: 跑面板/controller 相关测试、typecheck**
- [ ] **Step 6: 提交**

---

### Task 4: P0 验收

**Files:**
- Modify: `packages/dsh-invest/tests/client/chart/mount.spec.tsx` 或新增 `tests/client/chart/prediction-page.spec.tsx`
- Modify: `packages/dsh-invest/CHANGELOG.md`

- [ ] **Step 1: 写页面级用例**：挂载 prediction symbol → renderer 收到 `priceAxisTicks`；切到 crypto → 收到 `null`；面板只在 prediction 时出现。
- [ ] **Step 2: 跑相关用例**
- [ ] **Step 3: 真实浏览器验证**（本地 dsh 页面，Polymarket 图 + 切 crypto），确认轴/面板/切换/无 console 错误。
- [ ] **Step 4: 更新 CHANGELOG**
- [ ] **Step 5: 提交**
