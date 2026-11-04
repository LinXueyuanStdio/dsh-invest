# 行情湖下载管理（前端）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 DSH 右侧栏「投资策略」tab 右上角加「下载历史数据」入口，切到下载管理页；支持静态下载、下载到最新、订阅；任务按标的一张卡，覆盖/市场/存储只读可查。

**Architecture:** 不新增 shell 路由（投资策略是固定页面，不走路径路由）；在 `TradingWorkspacePage` 内用一个本地视图开关渲染 `DownloadsPage`，返回时恢复策略页状态。API 形状由 `downloads-api.ts` 重述（与 `trading-api.ts` 同模式）；任务卡片是纯函数 `projectTasks` 的投影，不在组件里拼状态。

**Tech Stack:** React + TSX / vitest + jsdom / 现有 `mount` 测试工具 / 容器查询样式。

**Spec:** `docs/superpowers/specs/2026-11-01-lake-download-api-design.md`（v4.1）

## Global Constraints

- 直接在 `main` 工作；不开 worktree/分支；只提交本任务文件。
- TDD：先写失败测试，再实现；一个任务一个 commit。
- 只跑本任务测试：`pnpm --filter dsh-invest exec vitest run <file>`；不跑全量套件。
- 样式选择器一律 `.dsh-invest-*` 前缀；响应式只用容器查询，不用视口 media query。
- 文案进 `i18nZh.ts` / `i18nEn.ts` 两份；英文 `satisfies Record<DictKey,string>`。
- 不改 host 的 `/lake/*` 契约；前端只消费 v4.1 的响应。
- 不引入新依赖。

## Review Focus

- **只读实例**：顶部黄条 + 所有写按钮禁用；不能把 409 静默成“操作成功”。
- **blocked 状态**：`indexing` / `venue-unavailable` 必须显示原因，不能显示成“排队中”。
- **大列表**：一个 Intent 533 个标的时，任务列表按 symbol 分页/虚拟化，不能一次渲染 533 张卡。
- **失败可重试**：单标的失败只影响卡片，重试入口跟着失败卡片走。
- **空/未建**：没有 Intent 时给「下载最近 90 天」模板，不画空白。

---

### Task 1: 浏览器侧 API 客户端

**Files:**
- Create: `packages/dsh-invest/src/client/downloads-api.ts`
- Test: `packages/dsh-invest/tests/client/downloads-api.spec.ts`

**Interfaces:**
- Produces: `interface DownloadsApi`
- Produces: `interface CreateDownloadInput { action:'static'|'latest'|'follow'; venue; marketType; selector; kinds; tfs; from; to? }`
- `IntentView`/`TaskView` carry `venue`/`marketType` (the API's Intent must).
- Produces: `interface SuppressionView { scope: { kind:'intent'|'symbol'|'series'; intentId?; venue?; marketType?; symbol?; seriesId? }; pausedAt: number }`
- Produces: `createDownloadsApi(fetch: FetchLike): DownloadsApi`
- 方法：`listIntents(): Promise<{ readOnly: boolean; intents: IntentView[] }>`、`listSuppressions(): Promise<SuppressionView[]>`、`createStatic(input)`、`createLatest(input)`、`subscribe(input)`、`pauseIntent(id)`、`resumeIntent(id)`、`retryIntent(id)`、`deleteIntent(id)`、`extendIntent(id, patch)`、`listSeries(query): Promise<{ series: SeriesView[]; nextCursor: string | null }>`、`listMarkets()`、`listSymbols(query)`、`getCoverage(seriesId)`、`getStorage()`、`getChecks(query)`、`upsertCheck(row)`、`getCalendar(query)`、`putCalendar(rows)`

- [ ] **Step 1: 写失败测试**

```ts
it('POST /downloads/static 带 session header，202 返回 intentId', async () => {
  const fetch = vi.fn(async () => response(202, { intent: { id: 'in_1', state: 'queued' } }));
  const api = createDownloadsApi(fetch);
  const result = await api.createStatic({ selector: { kind: 'all' }, kinds: ['trade'], tfs: ['5m'], from: T0, to: T0 + TF });
  expect(result.intentId).toBe('in_1');
  expect(fetch.mock.calls[0]![0]).toContain('/dsh-invest/lake/downloads/static');
  expect(fetch.mock.calls[0]![1]!.headers['x-dsh-invest-session']).toBeDefined();
});
it('409 read-only 折成可读错误', async () => {
  const api = createDownloadsApi(async () => response(409, { code: 'lake-read-only', message: '只读实例' }));
  await expect(api.createLatest({ /* ... */ })).rejects.toThrow('只读实例');
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/downloads-api.spec.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

照 `trading-api.ts`：`withSessionHeader`、先证响应形状、非 2xx 读 `{code,message}` 抛 `new Error(message)`；三个创建方法只是路径不同（`/downloads/static`、`/downloads/latest`、`/subscriptions`），body 由 `CreateDownloadInput` 生成。

- [ ] **Step 4: 跑测试确认通过**

Run: 同上。Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/client/downloads-api.ts packages/dsh-invest/tests/client/downloads-api.spec.ts
git commit -m "feat(downloads): 浏览器侧 API 客户端"
```

---

### Task 2: 纯投影与格式化

**Files:**
- Create: `packages/dsh-invest/src/client/downloads-workspace.ts`
- Test: `packages/dsh-invest/tests/client/downloads-workspace.spec.ts`

**Interfaces:**
- Produces: `interface TaskView { taskId; venue; marketType; symbol; state; intentIds; kinds; tfs; from; to; seriesTotal; seriesDone; coveragePct }`
- Produces: `projectTasks(intents: readonly IntentView[], series: readonly SeriesView[], suppressions: readonly SuppressionView[]): TaskView[]`
- Produces: `formatBytes(bytes: number): string`、`formatDuration(ms: number): string`

- [ ] **Step 1: 写失败测试**

```ts
it('同一标的多个 Intent 合成一行，intentIds 按 createdAt 排序', () => { /* ... */ });
it('once 全部 done 且无 follow → done；有 follow → live', () => { /* ... */ });
it('intent state blocked(indexing) 透传到 task', () => { /* ... */ });
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/downloads-workspace.spec.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

`projectTasks` 只读 IntentView + SeriesView + SuppressionView；按 `(venue,marketType,symbol)` 分组，状态优先级与 host 的 `projectIntent` 一致（不要另造规则）；`coveragePct` 用序列平均，`seriesTotal/Done` 求和。

- [ ] **Step 4: 跑测试确认通过**

Run: 同上。Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/client/downloads-workspace.ts packages/dsh-invest/tests/client/downloads-workspace.spec.ts
git commit -m "feat(downloads): 任务投影与格式化"
```

---

### Task 3: 入口、页面壳与返回

**Files:**
- Create: `packages/dsh-invest/src/client/components/downloads/downloads-page.tsx`
- Modify: `packages/dsh-invest/src/client/components/trading-header.tsx`
- Modify: `packages/dsh-invest/src/client/components/trading-workspace-page.tsx`
- Test: `packages/dsh-invest/tests/client/downloads-page.spec.tsx`

**Interfaces:**
- `DownloadsPageProps { t: Translate; api?: DownloadsApi; onBack(): void }`
- `TradingHeaderProps.onAction`: 增加 `'downloads'`
- `TradingWorkspacePageProps`: 增加 `downloadsApi?: DownloadsApi`（测试注入）

- [ ] **Step 1: 写失败测试**

```tsx
it('策略页点「下载历史数据」切到下载页，返回回到策略页', async () => {
  const view = mount(<TradingWorkspacePage t={t} api={fakeTradingApi} downloadsApi={fakeDownloadsApi} />);
  await view.click('button[data-action="downloads"]');
  expect(view.text()).toContain('历史数据');
  await view.click('button[data-action="back"]');
  expect(view.text()).toContain('策略');
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/downloads-page.spec.tsx`
Expected: FAIL

- [ ] **Step 3: 实现**

`TradingWorkspacePage` 加 `downloadsOpen` 本地状态；为真时**在同一个 tab 正文里**渲染 `DownloadsPage`（不注册 shell 路由），`onBack` 置 false。`TradingHeader` 在右侧动作区加带 `data-action="downloads"` 的按钮（所有视图可见），`onAction('downloads')` 由页面处理。`DownloadsPage` 画标题、返回、只读黄条、四个 tab 的壳。

- [ ] **Step 4: 跑测试确认通过**

Run: 同上。Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/client/components/downloads/downloads-page.tsx packages/dsh-invest/src/client/components/trading-header.tsx packages/dsh-invest/src/client/components/trading-workspace-page.tsx packages/dsh-invest/tests/client/downloads-page.spec.tsx
git commit -m "feat(downloads): 入口与页面壳"
```

---

### Task 4: 任务列表（按标的卡片）

**Files:**
- Create: `packages/dsh-invest/src/client/components/downloads/task-list.tsx`
- Modify: `downloads-page.tsx`
- Test: `tests/client/downloads-page.spec.tsx`

**Interfaces:**
- `TaskListProps { t; tasks: readonly TaskView[]; onPause(intentId); onResume; onRetry; onDetail(taskId); onNew() }`
- 每张卡有 `data-task-id={taskId}`、`data-state={state}`、暂停/继续/重试/详情按钮。

- [ ] **Step 1: 写失败测试**

```tsx
it('533 标的分页只渲染第一页，显示剩余数量', async () => { /* fake api 返回 533 tasks, limit 50 */ });
it('failed 卡片有重试，blocked 卡片显示原因', () => { /* ... */ });
it('空列表给「下载最近 90 天」模板', () => { /* ... */ });
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/downloads-page.spec.tsx`
Expected: FAIL

- [ ] **Step 3: 实现**

`DownloadsPage` 从 `api.listIntents()` 取 Intent，按 active intent 拉 `listSeries({intentId, limit})` 分页合并，交给 `projectTasks`；`TaskList` 渲染卡片（symbol、tfs、state chip、百分比、序列完成数、操作），按 state 排序；搜索框过滤 symbol；分页每页 50、显示「还有 N 个」并可继续拉。

- [ ] **Step 4: 跑测试确认通过**

Run: 同上。Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/client/components/downloads/task-list.tsx packages/dsh-invest/src/client/components/downloads/downloads-page.tsx packages/dsh-invest/tests/client/downloads-page.spec.tsx
git commit -m "feat(downloads): 按标的任务列表"
```

---

### Task 5: 新建下载（单页）与日期弹窗

**Files:**
- Create: `packages/dsh-invest/src/client/components/downloads/new-download-dialog.tsx`
- Create: `packages/dsh-invest/src/client/components/downloads/date-picker-dialog.tsx`
- Modify: `downloads-page.tsx`
- Test: `tests/client/downloads-page.spec.tsx`

**Interfaces:**
- `NewDownloadDialogProps { t; markets: readonly MarketView[]; onCancel(); onSubmit(input: CreateDownloadInput) }`
- `DatePickerDialogProps { t; value?: number; onCancel(); onPick(ts: number) }`

- [ ] **Step 1: 写失败测试**

```tsx
it('static 必须选结束日期，latest/subscribe 隐藏结束日期', async () => { /* ... */ });
it('自定义开始时间打开日期弹窗，精确到日', async () => { /* ... */ });
it('提交调用 api.createStatic/createLatest/subscribe 对应方法', async () => { /* ... */ });
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/downloads-page.spec.tsx`
Expected: FAIL

- [ ] **Step 3: 实现**

单页表单：市场 `<select>`、周期多选（全选/清空）、起点 preset + 自定义日期、标的选择器入口、动作三选一（静态/到最新/订阅）。静态显示结束日期；latest/follow 不显示。提交前校验并通过对应 API 方法发送。日期弹窗是月历，未来日期禁用。

- [ ] **Step 4: 跑测试确认通过**

Run: 同上。Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/client/components/downloads/new-download-dialog.tsx packages/dsh-invest/src/client/components/downloads/date-picker-dialog.tsx packages/dsh-invest/tests/client/downloads-page.spec.tsx
git commit -m "feat(downloads): 单页新建与日期弹窗"
```

---

### Task 6: 标的选择弹窗

**Files:**
- Create: `packages/dsh-invest/src/client/components/downloads/symbol-picker-dialog.tsx`
- Modify: `new-download-dialog.tsx`
- Test: `tests/client/downloads-page.spec.tsx`

**Interfaces:**
- `SymbolPickerDialogProps { t; api: DownloadsApi; venue; marketType; selected: readonly string[]; onCancel(); onApply(symbols: string[]) }`
- 搜索、全部/主流/分类 tab（市场驱动）、列表多选、右侧已选、底部重置/取消/确定。

- [ ] **Step 1: 写失败测试**

```tsx
it('搜索过滤、多选、确定回填 selected', async () => { /* ... */ });
it('取消不改变已选', async () => { /* ... */ });
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/downloads-page.spec.tsx`
Expected: FAIL

- [ ] **Step 3: 实现**

调用 `api.listSymbols({venue,marketType,q,order:'symbol',limit,cursor})` 分页；分类 tab 由 `MarketView.kinds` 或 symbol 前缀决定（v1 用「全部/已选」两个 tab，避免伪造分类）；`确定` 回填；空结果有文案。

- [ ] **Step 4: 跑测试确认通过**

Run: 同上。Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/client/components/downloads/symbol-picker-dialog.tsx packages/dsh-invest/src/client/components/downloads/new-download-dialog.tsx packages/dsh-invest/tests/client/downloads-page.spec.tsx
git commit -m "feat(downloads): 标的搜索多选弹窗"
```

---

### Task 7: 覆盖 / 市场健康 / 存储

**Files:**
- Create: `packages/dsh-invest/src/client/components/downloads/coverage-panel.tsx`
- Create: `packages/dsh-invest/src/client/components/downloads/market-health-panel.tsx`
- Create: `packages/dsh-invest/src/client/components/downloads/storage-panel.tsx`
- Modify: `downloads-page.tsx`
- Test: `tests/client/downloads-page.spec.tsx`

**Interfaces:**
- `CoveragePanel { t; api; intents }`：按市场分组，点行开 `CoverageModal`（居中弹窗，不再是右侧抽屉）
- `MarketHealthPanel { t; markets }`：每市场 state / backoff / rate
- `StoragePanel { t; storage }`：parts/tail/cache/meta、按市场、待压实

- [ ] **Step 1: 写失败测试**

```tsx
it('覆盖行点击开居中弹窗，含 segments/part/tail', async () => { /* ... */ });
it('只读实例显示黄条并禁用写按钮', async () => { /* ... */ });
it('storage 显示 part/tail/cache 与待压实', async () => { /* ... */ });
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/downloads-page.spec.tsx`
Expected: FAIL

- [ ] **Step 3: 实现**

覆盖：`api.listSeries({intentId})` 的数据按市场分组，`segbar` 画 covered/missing/verified-empty/closed/unknown；点击开 modal（`role="dialog"`）。市场：`api.listMarkets()` 的 `health` 与 `rate`；存储：`api.getStorage()`。只读时加 `dsh-invest-downloads-readonly` 黄条并禁用提交/暂停/删除。

- [ ] **Step 4: 跑测试确认通过**

Run: 同上。Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/client/components/downloads/{coverage-panel,market-health-panel,storage-panel}.tsx packages/dsh-invest/src/client/components/downloads/downloads-page.tsx packages/dsh-invest/tests/client/downloads-page.spec.tsx
git commit -m "feat(downloads): 覆盖/市场健康/存储"
```

---

### Task 8: 任务详情、状态文案与样式收尾

**Files:**
- Create: `packages/dsh-invest/src/client/components/downloads/task-detail.tsx`
- Modify: `downloads-page.tsx`、`packages/dsh-invest/src/client/i18nZh.ts`、`i18nEn.ts`、`styles.ts`
- Test: `tests/client/downloads-page.spec.tsx`、`tests/client/i18n.spec.ts`

**Interfaces:**
- `TaskDetail { task; onClose(); onPause; onResume; onRetry; onDelete }`：右侧抽屉或居中弹窗（与覆盖一致）
- i18n 新增键：`downloads.title`、`downloads.entry`、`downloads.tabs.*`、`downloads.new.*`、`downloads.state.*`、`downloads.readonly`、`downloads.error.*`

- [ ] **Step 1: 写失败测试**

```tsx
it('详情列 series 的 segments 与 wantedBy', async () => { /* ... */ });
it('中文/英文都有 downloads.* 文案，无 missing key', () => { /* ... */ });
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/downloads-page.spec.tsx tests/client/i18n.spec.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

详情：每序列一行（tf、segments、part/tail、last_ts、wantedBy），操作暂停/重试/删除。i18n 两份字典补齐；样式用 `.dsh-invest-downloads-*` 与容器查询；窄面板单列、宽面板两列。

- [ ] **Step 4: 跑测试确认通过**

Run: 同上 + `pnpm --filter dsh-invest exec tsc -p tsconfig.json --noEmit`。Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/client/components/downloads packages/dsh-invest/src/client/{i18nZh,i18nEn,styles}.ts packages/dsh-invest/tests/client
git commit -m "feat(downloads): 详情、状态文案与样式"
```

---

## Self-Review

- Spec coverage：入口/页面壳→3；任务按标的→2/4；三种创建→5；标的弹窗→6；覆盖/市场/存储→7；详情与只读/blocked→8；API 契约→1。
- Type consistency：`IntentView`/`SeriesView`/`MarketView` 在 Task 1 定义，2/4/7/8 复用；`CreateDownloadInput` 在 5 定义，1 的 API 输入同形。
- Review Focus：只读→7；blocked→4/8；大列表→4；失败重试→4/8；空态→4。
