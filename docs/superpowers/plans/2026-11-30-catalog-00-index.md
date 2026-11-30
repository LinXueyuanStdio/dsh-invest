# 标的目录 · 统一 catalog plane 实施计划索引

> **For agentic workers:** 读这份索引 + [`docs/catalog/index.html`](../../catalog/index.html) 的设计，再读你要执行的那一份计划。按 Task 顺序做，一个 Task 一次 commit。全部 Task 都是 **P0**，没有可选项。

**Goal:** 把 HostFeed `/symbols` 缓存、SQLite 搜索索引、湖名录、provider 内部缓存这四套目录机制，收敛成一个 catalog plane：SQLite 热库/冷库、generation 轮转、租约调度、mux 事件、无客户端轮询、多源仲裁；搜索 / 湖下载 / 标的查询读同一份 active generation。

**Architecture:** 目录是**缓存平面**，不是用户数据。`slot = venue × market`；一个 slot 同一时刻一个 active generation，L1 热库保存 active + previous，L2 冷库保存更老的 retired generation。采集由单 Coordinator 驱动，源选择复用 scene 的 `select`/`score`，发布走 mux `catalog` kind；HTTP 只做一次性查询与显式刷新。

**Tech Stack:** Node 22.19 `node:sqlite`（`DatabaseSync`）、`node:crypto`、现有 scene/dataset/mux 机制、vitest。

**Spec:** [`docs/catalog/index.html`](../../catalog/index.html)

---

## 全局约束（每份计划都适用）

- 目录只存 SQLite。**不要引入 Parquet、NDJSON、JSON 快照或第二个持久化格式**。
- 客户端**不再轮询** `/catalog/status`；进度/版本走 mux `catalog` kind。
- 核心不认识交易所协议；provider 只提交 `CatalogSource`，不碰 SQLite/Parquet/TTL/generation。
- 出站只走核心 `EgressPort`；目录刷新与 K 线读共用同一份代理/超时/退避/计量/并发闸。
- 目录是缓存：可丢、可重采，任何失败都不能阻塞主路径。
- 提交前校验；空/截断目录不算成功（`allowEmpty` 必须显式声明）。
- 根路径用 `globalCacheDir()`（`$DSH_HOME/invest/cache/`），不直接拼 `homedir()`。
- 不新增 npm 依赖；`node:sqlite` / `node:crypto` 已是宿主能力。
- 注释中文、精简；不写解释性长注释；核心新代码不写 `console.*`，走 `logger`/`warn` 端口。
- 测试只 import `src/**`，不 import `lib/**`。只跑本 Task 相关测试，不跑全量。
- 一个 Task 一次 commit；只 `git add` 本 Task 的文件；别人的 WIP 原地不动。
- 所有 Task 完成后才跑 `pnpm --filter dsh-invest run check:all`（push 前）。

## 计划文件与执行顺序

| # | 计划 | 负责 | 依赖 |
|---|---|---|---|
| 01 | [contracts-sources-arbiter](./2026-11-30-catalog-01-contracts-sources-arbiter.md) | 共享契约、slot 推导、source 注册、manifest/lake 适配、scene `prior` 扩展、CatalogArbiter | — |
| 02 | [store](./2026-11-30-catalog-02-store.md) | 热库/冷库 schema、staging、commit、previous 轮转、GC、lease、search/get/iterate、report | 01 |
| 03 | [coordinator-http-mux](./2026-11-30-catalog-03-coordinator-http-mux.md) | Coordinator due 队列、ensureFresh、事件 hub、HTTP 路由、mux `catalog` kind、`src/index.ts` 装配 | 01, 02 |
| 04 | [consumers-lake-cleanup](./2026-11-30-catalog-04-consumers-lake-cleanup.md) | `/data/:venue/symbols`、湖名录、图表/票据/自选/首页、旧模块删除、迁移与验收 | 01–03 |
| 05 | [providers-acceptance](./2026-11-30-catalog-05-providers-acceptance.md) | provider caps/`provides`、overlay 默认策略、全 provider 目录盘点、性能/崩溃/离线验收、文档收尾 | 01–04 |

**同一条链上的 Task 不要跳号。** 01 的接口是 02–05 的唯一真源；改了接口先把 01 改掉，再改下游计划。

## 契约速查（01 定义，02–05 只引用）

```ts
// src/shared/invest/catalog.ts
type CatalogField = 'ticker' | 'name' | 'description' | 'base' | 'quote'
  | 'assetClass' | 'type' | 'status' | 'mintick' | 'price' | 'event';
type CatalogInstrumentStatus = 'trading' | 'halted' | 'delisted' | 'unknown';

interface CatalogRow {
  ticker: string; market: string;
  name?: string; description?: string; base?: string; quote?: string;
  assetClass: AssetClass; type?: string; status?: CatalogInstrumentStatus;
  mintick?: number; price?: number;
  eventId?: string; eventTitle?: string; outcomeIndex?: number;
}

type CatalogCadence =
  | { kind: 'static' } | { kind: 'demand' }
  | { kind: 'interval'; softTtlMs: number }
  | { kind: 'daily'; close: string; delayMs: number; timezone: string };

interface CatalogRetention { softTtlMs: number; hardTtlMs: number; keepGenerations: number; }

type CatalogMergePolicy =
  | { mode: 'single' }
  | { mode: 'overlay'; fieldOrder: Partial<Record<CatalogField, readonly string[]>>; allowAdd?: boolean };

interface CatalogSlotDecl {
  id: string; venue: string; market: string; title: LocalizedText;
  version: number; needs: readonly CatalogField[];
  cadence: CatalogCadence; retention: CatalogRetention; merge: CatalogMergePolicy;
  limits: { maxRows: number; maxBytes: number; allowEmpty?: boolean; minRows?: number };
}

interface CatalogSource {
  id: string; slot: string; provides: readonly CatalogField[];
  cost: 'local' | 'network'; priority: number;
  available?(): boolean | Promise<boolean>;
  supports?(slot: CatalogSlotDecl): boolean;
  read(ctx: CatalogReadContext): Promise<CatalogFeed>;
  classifyError?(error: unknown): CatalogErrorCode | undefined;
}

interface CatalogReadContext {
  slot: CatalogSlotDecl; port: EgressPort; signal: AbortSignal;
  now: number; workspace?: string;
}

interface CatalogFeed { asOf: number; sourceVersion?: string; rows: AsyncIterable<readonly CatalogRow[]>; }
```

Store/Coordinator/Service 的精确签名在 02/03 的 Interfaces 块；不要在这里猜。

## 执行者怎么恢复（上下文压缩后）

1. `git log --oneline -5` 与 `git status --short`：确认 HEAD 与未提交改动。
2. 读 [`docs/catalog/index.html`](../../catalog/index.html) 的 §4–§9（模型/存储/轮转/调度/多源/消费）。
3. 读本索引的「契约速查」与当前 Task 所属计划的 **Interfaces**。
4. 用 `grep -n "\- \[ \]" docs/superpowers/plans/2026-11-30-catalog-*.md` 找第一个未完成 Task。
5. 只跑该 Task 的测试命令；绿了再勾选、commit。
6. 每次 commit 后更新 `2026-11-30-catalog-STATE.md` 的「当前 Task / 下一步 / 已知偏差」。

## 验收门（全部 Task 完成后）

- 客户端没有 `/catalog/status` 的 `setInterval`；`host/catalog` 下没有 per-source 定时器。
- `catalog.sqlite` 只有一个写入口；`catalog-archive.sqlite` 只存 retired generation。
- 搜索不触发上游；离线冷启动能读已有 active generation。
- 提交中途 kill -9：重启后旧 active 可读，staging/重复冷代被清理。
- 两进程同时启动：同一 slot 只有一个租约持有者。
- 空/截断目录不覆盖 active；失败进熔断/退避。
- 湖下载在 active 超过 hard TTL 且刷新失败时拒绝启动，并给出 `retryAt`。
- 10 万行单 slot 搜索 p95 < 50ms；游标翻页无重复/跳行。
- 旧 `/catalog/search`、`/catalog/symbol`、`/catalog/status`、`/catalog/warm` 调用方不改也能工作（字段兼容）。

## Review Focus（最可能咬人的五类输入）

1. **上游返回空数组/短页**：不能当成功覆盖 active；`allowEmpty` 才允许。
2. **提交与搬代之间崩溃**：热库 active/previous 与冷库重复代必须可对账、幂等。
3. **两个宿主进程同时刷新**：租约必须先于任何上游读。
4. **provider 返回 lake 编码 ticker**（`BTC%2FUSDT`）：adapter 解码，核心不猜。
5. **搜索翻页期间发生换代**：游标带 `revision`，不能重复/跳行；旧 revision 的结果要能识别。
