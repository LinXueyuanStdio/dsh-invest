# 05 · Provider 标注、性能与验收

> **For agentic workers:** 先读 00-index、01/04、设计文档 §5/§10。本计划收尾：静态源标注、overlay 验证、全 provider 盘点、性能/崩溃/离线验收、文档与 changelog。

**Goal:** 让所有 provider 的 catalog 源在统一 plane 里有确定的 cadence/overlay 行为；用可复现的测试证明性能、崩溃恢复、多进程租约与离线可用；清理文档与 changelog。

**Architecture:** 不改统一架构；只补 provider 声明与验收。静态种子用 `CatalogCaps.static` 标成 `cost:'local'`；网络源保持默认；overlay 由 slot 推导统一生成。

**Tech Stack:** vitest、`node:sqlite`、现有 provider 包。

**Spec:** [`docs/catalog/index.html`](../../catalog/index.html)

## Global Constraints

- 不新增 provider 私有缓存；不把目录写进 provider 包。
- 不新增依赖；不改 npm 包名。
- 只跑相关测试；最终一次性 `check:all`。
- 文档/CHANGELOG 用中文；不写解释性长注释。

## Review Focus

1. 静态种子源如果被标成 network，会每天白跑一次；必须逐个标 `static`。
2. 同一 venue 的多个 market 必须各自一个 slot，不能合并。
3. 100k 行性能测试不能把 CI 拖垮；用单文件、单 slot、一次 commit。
4. 崩溃测试要真的 kill 进程，而不是只断言异常。
5. 离线验收必须拔掉网络；不能只 mock fetch。

---

### Task 1: 静态种子 provider 标注

**Files（逐个改 `src/shared/manifest.ts` 的 `catalog.caps`）：**
- `integrations/dsh-invest-provider-alpaca/src/shared/manifest.ts`
- `integrations/dsh-invest-provider-cboe/src/shared/manifest.ts`
- `integrations/dsh-invest-provider-ecb/src/shared/manifest.ts`
- `integrations/dsh-invest-provider-futu/src/shared/manifest.ts`
- `integrations/dsh-invest-provider-longbridge/src/shared/manifest.ts`
- `integrations/dsh-invest-provider-polygon/src/shared/manifest.ts`
- `integrations/dsh-invest-provider-sina/src/shared/manifest.ts`
- `integrations/dsh-invest-provider-tiingo/src/shared/manifest.ts`
- `integrations/dsh-invest-provider-twelvedata/src/shared/manifest.ts`
- `integrations/dsh-invest-provider-yahoo/src/shared/manifest.ts`
- `integrations/dsh-invest-provider-eastmoney/src/shared/overseas-manifest.ts`（港美两份静态目录）

**Interfaces:**
- `CatalogCaps` 新增 `static?: boolean`（01 Task 3 已加）。
- 上述每个静态 catalog 的 `caps` 加 `static: true`（已有 `names: true` 的保留）。
- 测试：`tests/host/catalog/static-caps.spec.ts` 不在核心（provider 包各自测）；在每个包已有 manifest 测试里断言 `facets.catalog.caps.static === true`，没有就新建一个 10 行测试。

- [ ] **Step 1: 每个包加断言**（测试名 `catalog is static`）
- [ ] **Step 2: 跑单包测试确认失败**：`pnpm --filter dsh-invest-provider-<name> exec vitest run tests/manifest.spec.ts`（没有就用该包现有测试文件；命令按包名替换）
- [ ] **Step 3: 加 `static: true`**
- [ ] **Step 4: 跑单包测试确认通过**
- [ ] **Step 5: Commit**（按 provider 分组，最多 3 个包一个 commit）

```bash
git add integrations/dsh-invest-provider-alpaca integrations/dsh-invest-provider-cboe integrations/dsh-invest-provider-ecb
git commit -m "chore(catalog): mark static seed catalogs"
```

---

### Task 2: Slot 推导覆盖真实 provider

**Files:**
- Test: `packages/dsh-invest/tests/host/catalog/slots-real.spec.ts`

**Interfaces:**
- 用真实形状的 manifest 字面量（不 import provider 包）覆盖：
  - `binance`（3 个 market + lake）：3 个 slot，crypto cadence 6h，merge overlay；
  - `sse`（etf + clock）：1 个 slot，daily close `15:00`；
  - `yahoo`（static caps）：slot cadence `static`；
  - `ccxt.okx`（spot + linear-usdt + lake）：2 个 slot，各自独立。
- 断言 slot id、needs、merge.fieldOrder 的 status 指向 `lake:<venue>:<market>`。

- [ ] **Step 1-4:** 写失败测试 → 跑失败 → 修 `deriveCatalogSlots`（若测试暴露缺口）→ 跑通过。
- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/tests/host/catalog/slots-real.spec.ts packages/dsh-invest/src/host/catalog/slots.ts
git commit -m "test(catalog): cover real provider slot shapes"
```

---

### Task 3: 100k 行性能门

**Files:**
- Create: `packages/dsh-invest/tests/host/catalog/performance.spec.ts`

**Interfaces:**
- 生成 100,000 行（ticker `T000000`…，base 按 100 个一组），一次 `commit` 到临时 store。
- 断言：
  - 首次搜索 `q='T0001'` p95 < 50ms（重复 20 次，取 p95）；`limit=2000`；
  - 翻页 5 页无重复（用 `nextCursor`）；
  - `get` 单行 < 5ms；
  - store 文件大小 < 128 MiB。
- 测试超时 60s；只在 `CATALOG_PERF=1` 时跑完整 100k，默认跑 10k（保持 CI 快）：
  ```ts
  const N = process.env.CATALOG_PERF === '1' ? 100_000 : 10_000;
  ```
- 最终验收跑 `CATALOG_PERF=1 pnpm --filter dsh-invest exec vitest run tests/host/catalog/performance.spec.ts`。

- [ ] **Step 1-4:** 写测试 → 跑 10k 通过 → 跑 `CATALOG_PERF=1` 确认 100k 通过。
- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/tests/host/catalog/performance.spec.ts
git commit -m "test(catalog): performance gate for large slots"
```

---

### Task 4: 崩溃恢复与多进程租约的真实验收

**Files:**
- Create: `packages/dsh-invest/scripts/catalog-crash.mjs`
- Create: `packages/dsh-invest/tests/host/catalog/crash.spec.ts`
- Test: `packages/dsh-invest/tests/host/catalog/crash.spec.ts`

**Interfaces:**
- `catalog-crash.mjs`：子进程打开 store，commit 到一半 `process.kill(process.pid, 'SIGKILL')`（在 staging 插入后、事务提交前，通过测试专用 hook `DSH_CATALOG_CRASH_AT=stage` 触发）。
- `crash.spec.ts`：`spawn` 子进程 → 等待退出 → 新 store 打开 → active 仍是旧代；再 commit 成功。
- 多进程：两个 `createCatalogStore` 指向同一文件，`claim` 同一 slot 只有一个 true；第二个等过期后成功。

- [ ] **Step 1-4:** 写测试 → 跑失败（hook 不存在）→ 加 hook（仅在 `process.env.DSH_CATALOG_CRASH_AT` 时抛/杀）→ 跑通过。
- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/scripts/catalog-crash.mjs packages/dsh-invest/tests/host/catalog/crash.spec.ts packages/dsh-invest/src/host/catalog/store.ts
git commit -m "test(catalog): crash recovery and cross-process lease"
```

---

### Task 5: 离线冷启动验收

**Files:**
- Test: `packages/dsh-invest/tests/host/catalog/offline.spec.ts`

**Interfaces:**
- 先 commit 一份 active；关闭 store；用 `fetchJson` 抛 `Error('network disabled')` 重新打开 service。
- `search` 返回行；`report().slots[0].asOf` 不变；`ensureFresh(slot,{maxAgeMs:0})` 抛 `catalog-stale` 且带 `retryAt`（coordinator 未启动/网络失败）。
- `/data/:venue/symbols` 通过 `catalogSymbols` 返回同一份行。

- [ ] **Step 1-4:** 写测试 → 跑失败 → 修缺口（确保 search 不摸网络）→ 跑通过。
- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/tests/host/catalog/offline.spec.ts
git commit -m "test(catalog): offline cold start"
```

---

### Task 6: 文档、CHANGELOG、状态文件

**Files:**
- Modify: `docs/catalog/index.html`（把实现与设计不一致处改回设计，或把设计改成实现；至少更新「现状」表与路径）
- Modify: `packages/dsh-invest/CHANGELOG.md`（append `## Unreleased` 下的 `### Changed`）
- Create: `docs/superpowers/plans/2026-11-30-catalog-STATE.md`

**CHANGELOG 条目（中文，3-5 行）：**
- 标的目录收敛为 SQLite 热库/冷库 + generation；
- 客户端不再轮询，mux `catalog` 推送；
- 湖与 `/data/:venue/symbols` 读同一份 active generation；
- 旧 `warm`/per-workspace JSON/湖名录定时器删除。

**STATE.md 模板：**
```md
# Catalog 实施状态
- 当前 Task：<文件#Task>
- 下一步：<命令>
- 已知偏差：<无 / 具体>
- 最近验收：<命令 + 结果>
```
- 执行期间每个 Task 后更新；全部完成后写「全部 P0 完成」。

- [ ] **Step 1-4:** 写文档 → 跑 `git diff --check` → 确认链接 → commit。
- [ ] **Step 5: Commit**

```bash
git add docs/catalog/index.html docs/superpowers/plans/2026-11-30-catalog-STATE.md packages/dsh-invest/CHANGELOG.md
git commit -m "docs(catalog): record unified catalog rollout"
```

---

### Task 7: 最终验收

- [ ] 跑本计划与前置计划的全部相关测试：

```bash
pnpm --filter dsh-invest exec vitest run tests/host/catalog tests/host/mux/catalog.spec.ts tests/host/lake/catalog-symbols.spec.ts tests/host/feed/catalog-symbols.spec.ts tests/client/catalog-events.spec.ts tests/client/symbol-picker.spec.ts tests/client/chart/symbol-search
pnpm --filter dsh-invest-watchlist exec vitest run tests/client
pnpm --filter dsh-invest-home exec vitest run tests/client/discover
```

- [ ] `CATALOG_PERF=1 pnpm --filter dsh-invest exec vitest run tests/host/catalog/performance.spec.ts`
- [ ] `pnpm --filter dsh-invest run check:all`（最终一次性；失败按包定位，不重复全量）
- [ ] `grep -R "setInterval" packages/dsh-invest-watchlist/src/client/components/add-symbol-dialog.tsx packages/dsh-invest/src/client/symbol-picker.ts` 无输出
- [ ] `grep -R "createCatalogIndex\|CatalogWarmer\|symbolsDisk\|instruments-refresh" packages/dsh-invest/src packages/dsh-invest/tests` 无输出
- [ ] 在 `docs/superpowers/plans/2026-11-30-catalog-STATE.md` 写「全部 P0 完成」并 commit

## 完成标准

- 所有验收命令通过。
- `/catalog/slots` 能看到每个 catalog provider 的 slot，`source` 与 `cadence` 可解释。
- 搜索、湖、`/symbols` 三处读同一个 active generation；没有第二套目录缓存。
