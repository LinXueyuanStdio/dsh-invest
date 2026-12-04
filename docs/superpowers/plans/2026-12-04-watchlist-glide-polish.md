# 自选表 Glide 迁移收尾 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 补齐 Glide 迁移（commit 3bc92cdb） 之后剩下的五个功能缺口（spark、长按菜单、列宽持久化、读屏摘要、表头排序箭头），并让 canvas 配色跟随 DSH 明暗主题与蜡烛配色。

**Architecture:** 单元格画法已在 `grid-render.ts`（纯函数 + 三个 canvas renderer）；`grid-table.tsx` 只做接线。主题颜色仍从容器上的 `--wl-*` 解析成 `palette`，但重读改由 core 新导出的 `observeDocumentTheme` 驱动——canvas 读不到 `var()`，这是唯一能让深/浅色切换真正落到画面上的路径。列宽落 `table-prefs` 的 localStorage。

**Tech Stack:** React 18、`@glideapps/glide-data-grid@6.0.3`、vitest + jsdom（mock `DataEditor`，不依赖 canvas）。

**Spec:** 本文件即 spec（需求来自用户 2026-12-04 的「都要做」+ 五项清单，主题一项单列）。

## Global Constraints

- 只用 `@glideapps/glide-data-grid@6.0.3`；不引入第二个表格库，不恢复 Highcharts Grid。
- canvas 不能读 CSS 变量：所有颜色必须先经 `paletteFrom()` 解析成实际色值；任何绘制函数的入参里不出现 `var(`。
- 测试 mock `@glideapps/glide-data-grid`，只验证 props/回调和 `grid-render` 的纯函数输出；不在 jsdom 里断言 canvas 像素。
- 只跑本包测试：`pnpm --filter dsh-invest-watchlist exec vitest run`。
- 不给本包新增默认快捷键。
- core 只做「导出已有能力」，不改变 `apply` 的生命周期与注入面。

## Review Focus

1. **深/浅色切换后 canvas 仍是旧色**——宿主写 `body[data-ds-dark-theme]`，容器上的 `--wl-*` 跟着变，但 `palette` 是挂载时读的一次性快照。期望：切换后一帧内表格颜色全部更新。
2. **蜡烛配色开关后涨跌色不变**——`is-candle-colors` 改的是 `--wl-up/down`，同样需要重读 palette 并强制重绘。
3. **spark 列空白**——可能不是渲染问题而是数据为空（host 的 `bar-quotes` 只在有分钟线时给 `spark`）。期望：空数据时画 `—`，有数据时画折线。
4. **长按在触屏上开菜单、鼠标长按不误开**——600ms / 8px 阈值要同时约束两种指针；按下后滚动（`pointercancel`）必须取消。
5. **列宽拖拽与窄面板压缩打架**——`fitColumnsToWidth` 会丢掉放不下的列，用户拖过的宽度不能被它覆盖；刷新后宽度要回来。

---

### Task 1: 主题跟随（palette 重读 + canvas 重绘）

**Files:**
- Modify: `packages/dsh-invest/src/client/chart/theme.ts`（新增 `observeDocumentTheme`）
- Modify: `packages/dsh-invest/src/client/index.ts:1220`（导出主题读写）
- Modify: `packages/dsh-invest-watchlist/src/client/components/grid-table.tsx`
- Test: `packages/dsh-invest/tests/client/theme.spec.ts`
- Test: `packages/dsh-invest-watchlist/tests/client/grid-table.spec.tsx`

**Interfaces:**
- Consumes: `paletteFrom(el: HTMLElement | null): WatchlistPalette`（已存在）
- Produces: `readDocumentTheme(): 'dark' | 'light'`（已存在，改导出）；`observeDocumentTheme(onChange: (theme: 'dark' | 'light') => void): () => void`（新增，立即回调一次并返回 dispose）。watchlist 经 `dsh-invest/client` 取这两个。

- [ ] **Step 1: 写失败的 core 测试**——`tests/client/theme.spec.ts`：`observeDocumentTheme` 在 `document.body.setAttribute('data-ds-dark-theme','')` 后收到 `'dark'`，移除后收到 `'light'`，`dispose()` 之后不再收到。
- [ ] **Step 2: 跑测试确认失败**——`pnpm --filter dsh-invest exec vitest run tests/client/theme.spec.ts`，Expected: FAIL（`observeDocumentTheme is not a function`）。
- [ ] **Step 3: 实现 `observeDocumentTheme`**——`MutationObserver` 盯 `document.body` / `document.documentElement`，`attributeFilter: ['data-ds-dark-theme','data-theme','class']`；再挂 `matchMedia('(prefers-color-scheme: dark)')` 的 `change`；两者都只调 `readDocumentTheme()` 并把结果交给回调；返回同时断开两者的函数。
- [ ] **Step 4: 跑测试确认通过**——同上命令，Expected: PASS。
- [ ] **Step 5: 从 core 导出**——`src/client/index.ts` 加 `export { observeDocumentTheme, readDocumentTheme } from './chart/theme.ts';`，并确认 `pnpm --filter dsh-invest exec vitest run tests/client/` 不因导出面变化而红。
- [ ] **Step 6: 写失败的 watchlist 测试**——`grid-table.spec.tsx`：mock 掉 `dsh-invest/client` 的 `observeDocumentTheme`，让它保存回调；渲染后把 `document.body` 背景改成深色再触发回调，断言重渲染后 `fake.props.theme` 的 `textDark` 变了。
- [ ] **Step 7: 跑测试确认失败**——`pnpm --filter dsh-invest-watchlist exec vitest run tests/client/grid-table.spec.tsx`，Expected: FAIL。
- [ ] **Step 8: 接线**——`grid-table.tsx` 用 `useEffect(() => observeDocumentTheme(() => setPalette(paletteFrom(containerRef.current))), [])`；删掉只依赖 `props.presentation?.candleColors` 的那个 effect（主题与蜡烛配色现在走同一条重读路径）；palette 变化后复用现有的可见视口枚举调 `updateCells`。
- [ ] **Step 9: 跑测试确认通过**——同上命令，Expected: PASS。
- [ ] **Step 10: 桌面端验证**——构建后切一次 DSH 明暗主题，截图确认表头/文字/涨跌色全部跟随（不是只变表头）。
- [ ] **Step 11: Commit**

```bash
git add packages/dsh-invest/src/client/chart/theme.ts packages/dsh-invest/src/client/index.ts \
  packages/dsh-invest/tests/client/theme.spec.ts \
  packages/dsh-invest-watchlist/src/client/components/grid-table.tsx \
  packages/dsh-invest-watchlist/tests/client/grid-table.spec.tsx
git commit -m "fix(watchlist): canvas 配色跟随 DSH 明暗主题"
```

### Task 2: spark 列（先查数据，再修渲染）

**Files:**
- Modify: `packages/dsh-invest-watchlist/src/client/grid-render.ts`
- 条件修改：`packages/dsh-invest/src/host/quotes/bar-quotes.ts:298`
- Test: `packages/dsh-invest-watchlist/tests/client/grid-render.spec.ts`（新建）

**Interfaces:**
- Consumes: `cellOf(column, value, row, section, palette, formatter)`（已存在）
- Produces: spark 空数据时返回 `GridCellKind.Text` + `displayData: '—'`，有数据时仍是 `Custom` 且 `data.kind === 'spark'`。

- [ ] **Step 1: 查数据**——在自选页注入一次性诊断：读 `payload.data['dsh-invest-watchlist:spark']` 的非空数量（或临时给 `cellOf` 的 spark 空分支打一条 `reportToHost('diag.spark', {n})`），打开自选后看 `<workspace>/.dsh/invest/client.log`。Expected: 能回答「有数据/没数据」。
- [ ] **Step 2: 写失败的测试**——`grid-render.spec.ts`：`cellOf(sparkColumn, '', 0, false, palette, undefined)` 的 `kind` 是 `'text'` 且 `displayData` 是 `'—'`；`cellOf(sparkColumn, '1,2,3', 0, false, palette, undefined)` 的 `kind` 是 `'custom'` 且 `data.values` 长度为 3。
- [ ] **Step 3: 跑测试确认失败**——`pnpm --filter dsh-invest-watchlist exec vitest run tests/client/grid-render.spec.ts`，Expected: FAIL。
- [ ] **Step 4: 修渲染兜底**——spark 分支里 `values.length < 2` 时返回 text `'—'`，否则维持 custom。
- [ ] **Step 5: 跑测试确认通过**——同上，Expected: PASS。
- [ ] **Step 6: 若 Step 1 结论是「host 没给数据」**——在 `bar-quotes.ts` 补 spark 来源（仅当 provider 的分钟线可取）；同时把结论写进本文件的 Review Focus 下方。
- [ ] **Step 7: 桌面端验证**——有分钟线时看到折线，没有时看到 `—`。
- [ ] **Step 8: Commit**

### Task 3: 长按菜单（触屏 + 鼠标）

**Files:**
- Modify: `packages/dsh-invest-watchlist/src/client/components/grid-table.tsx`
- Test: `packages/dsh-invest-watchlist/tests/client/grid-table.spec.tsx`

**Interfaces:**
- 复用 `LONG_PRESS_MS = 600`、`LONG_PRESS_SLOP_PX = 8`（旧实现的值，迁到本文件）。
- 单元格反查用 `DataEditorRef.getBounds(cell)`：对当前可见 `range` 的每个 cell 取 `bounds`，找包含 `(clientX - rect.left, clientY - rect.top)` 的那个。

- [ ] **Step 1: 写失败的测试**——用 `vi.useFakeTimers()`：触发容器 `pointerdown`（`pointerType:'touch'`，坐标落在第一行），推进 600ms，断言 `onContextMenu` 收到该行 item；再测 `pointermove` 超过 8px 后推进 600ms **不**触发。
- [ ] **Step 2: 跑测试确认失败**——同上测试文件，Expected: FAIL。
- [ ] **Step 3: 实现**——容器上 `pointerdown` 记录起点与 `pointerType`，`setTimeout(600)`；`pointermove` 超 slop、`pointerup`、`pointercancel` 都清理；命中时用 `getBounds` 反查 cell → `props.rows[cell[1]]` → `onContextMenu(item, clientX, clientY)`。
- [ ] **Step 4: 跑测试确认通过**——Expected: PASS。
- [ ] **Step 5: 桌面端验证**——触屏/触控板长按开行菜单；鼠标快速点击不开。
- [ ] **Step 6: Commit**

### Task 4: 列宽持久化

**Files:**
- Modify: `packages/dsh-invest-watchlist/src/client/table-prefs.ts`
- Modify: `packages/dsh-invest-watchlist/src/client/components/grid-table.tsx`
- Test: `packages/dsh-invest-watchlist/tests/client/table-prefs.spec.ts`

**Interfaces:**
- `TablePrefs` 新增 `columnWidths: Record<string, number>`，默认 `{}`。
- `normalizeTablePrefs` 只保留键为列 id、值在 `16..2000` 的有限数字。
- `grid-table` 初始宽度：`props.presentation` 无关，优先级 `prefs.columnWidths[id] ?? column.width ?? 最小宽度`。

- [ ] **Step 1: 写失败的测试**——`normalizeTablePrefs({ columnWidths: { a: 120, b: -1, c: 'x', d: 99999 } })` 得到 `{ a: 120 }`；旧数据（无该字段）得到 `{}`。
- [ ] **Step 2: 跑测试确认失败**——Expected: FAIL。
- [ ] **Step 3: 实现字段与校验**。
- [ ] **Step 4: 跑测试确认通过**。
- [ ] **Step 5: 写失败的测试**——`grid-table`：`onColumnResize` 触发后，`writeTablePrefs` 被调用且带新宽度（mock `table-prefs`）。
- [ ] **Step 6: 实现接线**——初始宽度从 `readTablePrefs()` 取；`onColumnResize` 更新 state 并 300ms 防抖写回。
- [ ] **Step 7: 跑测试确认通过**。
- [ ] **Step 8: 桌面端验证**——拖宽名称列后刷新，宽度保持。
- [ ] **Step 9: Commit**

### Task 5: 读屏摘要

**Files:**
- Modify: `packages/dsh-invest-watchlist/src/client/components/grid-table.tsx`
- Modify: `packages/dsh-invest-watchlist/src/client/styles.ts`（加视觉隐藏类）
- Test: `packages/dsh-invest-watchlist/tests/client/grid-table.spec.tsx`

**Interfaces:**
- 容器内加 `<div className="dsh-invest-watchlist-grid-caption" aria-live="polite">{t('surface.count', { n })}`；`n` 是数据行数（不含分组标题）。

- [ ] **Step 1: 写失败的测试**——渲染 3 行数据 + 1 行分组，断言容器文本包含 `surface.count:3`。
- [ ] **Step 2: 跑测试确认失败**。
- [ ] **Step 3: 实现**——`dataRowCount` 复用；CSS 用 `position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)`。
- [ ] **Step 4: 跑测试确认通过**。
- [ ] **Step 5: Commit**

### Task 6: 表头排序箭头（drawHeader）

**Files:**
- Modify: `packages/dsh-invest-watchlist/src/client/grid-render.ts`（新增 `watchlistHeader`）
- Modify: `packages/dsh-invest-watchlist/src/client/components/grid-table.tsx`
- Test: `packages/dsh-invest-watchlist/tests/client/grid-table.spec.tsx`

**Interfaces:**
- `grid-table` 不再把 ` ▲/▼` 拼进 `GridColumn.title`。
- `drawHeader(args, column)`：先调 glide 导出的 `drawTextCell` 画标题，再按 `activeSort` 画箭头；`activeSort` 经一个模块级 `WeakMap<GridColumn, 'asc'|'desc'>` 捕获（Glide 的 drawHeader 只给 column，不给外部状态）。

- [ ] **Step 1: 写失败的测试**——`columns.title` 不含 `▲`/`▼`；`fake.props.drawHeader` 是函数。
- [ ] **Step 2: 跑测试确认失败**。
- [ ] **Step 3: 实现 `drawHeader`**——`drawTextCell(args, column.title)`；箭头用 `args.ctx.fillText`，颜色取 `args.theme.textMedium`。
- [ ] **Step 4: 跑测试确认通过**。
- [ ] **Step 5: 桌面端验证**——点表头排序后箭头出现在标题右侧且不压字。
- [ ] **Step 6: Commit**

### Task 7: 收尾

- [ ] **Step 1: 本包全量测试**——`pnpm --filter dsh-invest-watchlist exec vitest run`，Expected: 全绿。
- [ ] **Step 2: 构建**——`pnpm --filter dsh-invest-watchlist run build`，Expected: 产物自检通过。
- [ ] **Step 3: 桌面端复测**——打开自选，测 20 秒长任务 ≤ 150ms；切明暗主题、开关蜡烛配色、拖列宽、长按、排序各一次并截图。
- [ ] **Step 4: 提交验证记录**——把截图路径写进本文件末尾的「验证」小节。
