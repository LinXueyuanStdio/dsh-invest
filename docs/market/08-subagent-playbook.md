# 08 · 批量子 agent 开发手册

> 目标：把“新增一个市场”拆成可以由多个子 agent 并行/串行执行的任务，且不会互相
> 覆盖、不会各自发明一套行情路径、不会用 mock 通过验收。
>
> 适用：路线 A（核心内置市场）。路线 B 的 provider 插件要等
> [`06`](./06-provider-plugin-contract.md) 的扩展点落地后再批量。

## 1. 编排原则

1. **main 分支、无 worktree**：仓库 AGENTS.md 明确禁止开 worktree/分支；多个
   agent 直接在同一工作区改，各自 commit 自己的文件。
2. **先契约，后实现**：先落 `Venue` 接口/设置/映射，再填 URL/解析；否则每个市场
   各写一套。
3. **共享文件串行**：`shared/settings.ts`、`host/feed/venues.ts`、
   `chart-page.tsx`、`add-symbol-dialog.tsx` 是热点；同一时间只允许一个 agent 改。
4. **一个市场一个任务组**：同一市场的 venue/测试/文档由同一个 agent 负责；不同
   市场可以并行，但注册表合并要串行。
5. **验收在自己任务内完成**：不允许把“测试稍后补”留给下一个 agent。
6. **失败开放**：新源不可用不能让核心/自选整页挂掉。

## 2. 任务 DAG

```text
T0 契约/方案（1 agent）
  ├─ 市场清单、资产类别、ticker 映射、时区/币种、限速/许可、凭据
  └─ 选定路线 A/B；写 docs/market/<market>.md 设计段
        │
T1 数据层（每市场 1 agent，可并行）
  ├─ Venue 工厂 + parse/request
  ├─ BUILTIN_PROVIDERS / BUILTIN_FACTORIES / VENUES
  └─ 单测：request/parse/错误/窗口
        │
T2 图表接线（串行，1 agent）
  ├─ HostVenue/hostProviders/createVelaProviders
  ├─ tickerForProvider
  └─ 设置/normalize/默认值测试
        │
T3 自选接线（可并行，每市场 1 agent）
  ├─ watchlist parse/quotes 验证
  ├─ asset class / market type / venue 元数据
  ├─ add-symbol 目录/映射
  └─ surface/grouping 测试
        │
T4 真实 e2e + 截图（串行或每市场 1 agent，共享 e2e runner 时串行）
  ├─ e2e/watchlist/<market>.spec.ts
  ├─ 真实 DSH + 真实 provider
  └─ 深/浅色、失败态截图
        │
T5 评审/合并（1 agent）
  ├─ 全量 check:all
  ├─ 文件冲突/重复逻辑审查
  └─ docs/market/10-checklist 勾选
```

依赖：

- T1 可与 T0 的方案部分重叠，但 `shared/settings.ts` 必须等 T0 决定 id/label/baseUrl。
- T2 必须等 T1 的 venue id/provider 定稿。
- T3 依赖 T2 的 ticker/provider 映射；若自选只做 `venue:TICKER`，可在 T1 后开始。
- T4 依赖 T1–T3 全部。
- T5 最后。

## 3. 文件所有权表（并行时）

| 文件/目录 | 所有者 | 规则 |
|---|---|---|
| `docs/market/<market>.md` | 该市场 agent | 不与他人共享 |
| `packages/dsh-invest/src/host/feed/venues.ts` | 数据层 agent（**串行**） | 多个市场分批合并；不要并发 push |
| `packages/dsh-invest/src/shared/settings.ts` | 契约 agent（**串行**） | 所有 builtins 都改这里 |
| `packages/dsh-invest/src/client/chart/vela-controller.ts` | T2 agent（**串行**） | hostProviders 表 |
| `packages/dsh-invest/src/client/components/chart-page.tsx` | T2 agent（**串行**） | ticker 映射/默认文档 |
| `packages/dsh-invest-watchlist/src/client/grouping.ts` | T3 agent | 资产类别/聚合规则；一次改完 |
| `.../add-symbol-dialog.tsx` | T3 agent（**串行**） | 目录/venue 映射 |
| `e2e/watchlist/*.spec.ts` | T4 agent | 每个市场一个文件；runner 共享时串行跑 |
| `tests/host/feed/*` | 数据层 agent | 新 venue 的 exact 列表要更新 |
| `tests/client/chart/*` | T2 agent | 映射/注册 |
| `tests/client/surface*` | T3 agent | 自选 |

如果必须并发改共享文件，采用**单人合并**：各 agent 只提交自己的新增片段（patch/说明），
由集成 agent 统一改文件并跑测试，避免覆盖。

## 4. 每个任务的 prompt 模板

### 4.1 T0 方案 agent

```text
你在 <repo>。只做设计，不改代码。
读 docs/market/README.md、01、02、03、04。
为市场 <name> 产出 docs/market/<name>-design.md，必须包含：
- venue/provider id（小写、URL/venue:ticker 兼容）
- 上游端点/协议/认证/限速/许可/凭据
- ticker 映射（含大小写/分隔符/特例）
- 支持的 timeframe 与 maxLimit
- 资产类别/市场类型/时区/币种
- 是否需要交易日历/复权/合约乘数（若需要，先说明模型缺口）
- request/parse 的字段映射与错误码
- 要改的文件、测试、e2e 故事
- 验收命令与风险
不要写“大概/可能”；无法核实的标注“待核实”。
```

### 4.2 T1 数据层 agent

```text
实现市场 <name> 的 HostFeed Venue。只改：
- host/feed/venues.ts
- shared/settings.ts（仅 BUILTIN_PROVIDERS 一项）
- tests/host/feed/*、tests/shared/settings.spec.ts
不要改客户端/自选。
要求：真实端点、request/parse 纯函数、numberOf、normalizeBars、quoteVolume 可选、
错误码正确、exact venue 列表测试更新。
跑 `pnpm --filter dsh-invest run check:all`，提交自己的文件。
```

### 4.3 T2 图表 agent

```text
把 `<venue>` 接到图表 `.HOST` provider。只改：
- client/chart/vela-controller.ts（HostVenue/hostProviders/createVelaProviders）
- client/components/chart-page.tsx（tickerForProvider）
- tests/client/chart/*
不要改 host/feed（已由 T1 完成）。
验证设置启用/禁用、`.HOST` 切图、ticker 映射；跑 check:all + 相关 e2e。
```

### 4.4 T3 自选 agent

```text
让 `<venue>` 在自选可见/可加入/可筛选/可分组。只改：
- watchlist grouping/surface/add-symbol（按需要）
- tests/client/surface|grid|grouping
不要新增行情 fetch；quote 走 HostFeed。
验证 venue:ticker 加入、1m/D/quoteVolume、资产类别/市场类型、批量加入。
```

### 4.5 T4 e2e agent

```text
为 `<venue>` 写真实 DSH e2e：
`e2e/watchlist/1x-<venue>.spec.ts`。
使用现有 helpers，真实 provider（不要本地 mock）。
断言：加入 → 表格有价 → 点行切图 → 截图。
跑 `DSH_E2E_PATH=e2e/watchlist/1x-<venue>.spec.ts pnpm run e2e:run`。
如果 CI 无法访问该源，明确报告，不要伪造。
```

### 4.6 T5 评审 agent

```text
审查当前新市场改动：
- 是否只有一条行情路径（HostFeed）
- 是否伪造数据/跳过测试/降低覆盖率
- .HOST/venue:ticker/ticker 映射是否一致
- 资产类别/筛选/分组是否正确
- exact 列表/设置默认值是否更新
- 真实 e2e/截图是否存在
- 文档 checklist 是否勾完
运行全量 check:all；报告文件:行号与修复建议，不直接改别人的文件。
```

## 5. 批量市场矩阵（建议顺序）

先做**同协议/同资产类别**的市场，复用 venue 工厂与测试，再扩到不同规则：

| 批次 | 市场 | 复用点 | 新问题 |
|---|---|---|---|
| B1 | 第二个 crypto spot（如 Kraken/OKX） | Binance 的 1m/D、quoteVolume | ticker 映射（XBT/`-USD`） |
| B2 | crypto perp（Hyperliquid 已有） | venue/聚合 | funding/合约乘数/交易规则 |
| B3 | 美股/ETF（如 Nasdaq 数据源） | Feed/图表 | 时区、交易日历、复权、延迟 |
| B4 | A 股/港股 | Feed/图表 | 交易日历、涨跌停、币种、数据许可 |
| B5 | 外汇/期货 | Feed/图表 | session、contract、保证金 |

**不要**在 B1 还没稳定时并行 B3/B4；共享注册表/设置/默认值会互相冲突。

## 6. 提交与合并

- 只 `git add` 自己改的文件；不要 `git add -A`。
- commit message：`feat(market): add <venue> ...` / `test(market): cover ...`。
- 如果共享文件已被别人改，先 rebase/合并（main 上），再跑 check。
- 不提交 `node_modules`、`dist`、截图大文件、临时 DSH home。
- 每个任务结束时报告：
  - commit hash
  - 改了哪些文件
  - 跑了哪些命令/结果
  - 截图路径
  - 未解决风险

## 7. 自动化验收脚本

```bash
# 每个市场任务
pnpm --filter dsh-invest run check:all
pnpm --filter dsh-invest-watchlist run check:all
DSH_E2E_PATH=e2e/watchlist/1x-<venue>.spec.ts pnpm run e2e:run

# 合并前
pnpm run check:all
DSH_E2E_PATH=e2e/watchlist pnpm run e2e:run
```

## 8. 常见失败与处理

| 症状 | 根因 | 处理 |
|---|---|---|
| 图表显示 `BINANCE` 但没数据 | 只加了 Venue，没注册 `.host` | 补 `createVelaProviders` |
| 设置里没有新源 | 只加 `BUILTIN_FACTORIES`，没加 `BUILTIN_PROVIDERS` | 补 settings |
| `venue:ticker` 加不进自选 | ticker 映射/parse 不一致 | 看 03/04 |
| e2e 绿但人工页面空白 | 用了 mock/测试夹带 | 禁用 mock，真实截图 |
| 两个 agent 互相覆盖 | 共享文件并发 | 按所有权表串行/集成 |
| 覆盖率红了 | 新分支没用例 | 补测试，不降阈值 |
