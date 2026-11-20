# 标的详情数据面与 tab 扩展 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把行情页的每一个可识别标的都接进核心详情页，并把「指数成分 / 个股资金与股东 / ETF 持仓 / 指数估值 / 期权链 / 全球资产 / 板块」做成有数据、有状态、可点击的 tab；同时补齐中证/国证/新浪/FMP/交易所等成分股来源。

**Architecture:** 沿用已经验证的「**provider 只提供 dataset，`dsh-invest-market` 独占详情 tab UI**」模式：每个 tab = 一个 client 组件 + 一条（或多条按顺序回退的）symbol-keyed dataset；详情页只通过 `instrumentDetail.slots.registerTab` 增加内容，不扩核心的四个 `DetailSection`。指数与板块各新增一个 eastmoney history venue（`push2his`，当前网络可达），因此 K 线不再依赖被 WAF 拦的腾讯；全球资产用 **quote-only 模板**（无 K 线）打开，避免为 KOSPI/日经/商品伪造行情。

**Tech Stack:** TypeScript、React 18、Vitest + jsdom、Playwright（真实 DSH e2e）、`node:sqlite`（不新增）、可选 SheetJS `xlsx`（需用户批准）。

> **执行状态（2026-11-20）**：Task 0–16、18–22 已落地；Task 23/24/25/26 已做（大列表 200 行、e2e US-17c/17d、workbench 注册、文档）。Task 17「相关 ETF」未实现：没有找到稳定、可验证的公开「指数 → 相关 ETF」端点（`fundsuggest` 按代码命中的是同名基金，不是关联产品），已在 `docs/instrument-detail/tabs.md` 的「未实现」里写明。Task 8 的 SSE/SZSE/同花顺官方成分也未接：公开端点未探通，深成/创业板由国证/新浪覆盖、上证由东财覆盖。

**Spec:** 本计划 §「背景与决策」是这一轮需求的定义；既有契约见 `docs/instrument-detail/plugin-guide.md`、`docs/architecture/06-plugin-contract.md`、`docs/architecture/11-layering.md`。

## Global Constraints

- 直接在 `main` 上改；**不开 worktree / 分支**（AGENTS）。
- 只提交自己的文件；其他 agent 的未提交 WIP 原地不动。
- 子插件对核心只 `import type`；值导入只允许 `dsh-invest/identity` 与 `dsh-invest/testing`。
- 静态 `inject` 只有 `['slots']`；其它一律 `ctx.inject([...], cb)` + 形状再证；每个注册都在 `ctx.effect` 里；二次挂载去重。
- **tab UI 只写在 `packages/dsh-invest-market`**；provider 包只增加 dataset（以及必要的 history venue）。这是本计划的核心分工，避免 8 个 tab 在 8 个包里各写一套 loading/error。
- 每个 dataset id 必须是 `<plugin>:<local>`；参数是普通 JSON 对象；同一身份的参数键序无关。
- 数据态四态：`loading | ready | empty | error`；每态有可断言文本；错误自带重试；**缓存命中不能先闪骨架**。
- 空是空，不是错误：`not-covered`/空数组与 `upstream-error` 分开；429 折成 `rate-limited`。
- 顶层样式选择器一律 `.dsh-invest-*` 开头；响应式只用容器查询；主题令牌只使用宿主声明过的名字并带 fallback。
- 不声明默认快捷键（`defaults: {}`）。
- 不记秘密：请求体、响应体、凭据、URL query 不进日志；错误消息不带 URL。
- **新增依赖必须先问用户**（`xlsx` 是唯一候选；不批准就走 CSV/HTML-only 路径，见 Task 0）。
- 新包必须同时改：根 `pnpm-workspace.yaml`（如需）、`apps/dsh-invest-workbench/cordis.patch.yml` + dependencies、`scripts/e2e.mjs`、`scripts/release` 的顺序校验、`e2e/README.md`（如新增套件）。
- host 半改动要重启 `dsh`；只刷新页面不生效。客户端半刷新页面。
- 只跑自己那部分测试：`pnpm --filter <pkg> run check:all` / `pnpm --filter <pkg> exec vitest run <files>`；不跑全仓。
- 大列表（上证综指 2233 只成分）必须有界：默认渲染前 200 行 + 继续加载，或窗口化；不允许一次塞 6000 个 DOM 节点。
- 新 tab 的缓存复用 `dsh-invest-market` 的 `MARKET_CACHE_VERSION`；任何 provider 载荷形状变化必须 +1，旧缓存自然失效。
- 任何“回退到另一个来源”都只能在**同一个指数/板块代码**上发生；绝不允许 `000001` 的指数数据回退到平安银行。

## Review Focus

1. **不支持的全球资产**（KOSPI/日经/布伦特/纽约金）打开后必须是可读的 quote-only 页，不能是空白 K 线或永恒转圈 —— Task 21 的测试钉住。
2. **`000001` 双重身份**：指数 `sh000001` 与个股 `000001` 的详情、成分、tab 数据不能互相串 —— Task 4/9/19/22 的测试钉住。
3. **板块 `BK0475` 与指数 `000300` 不能当成同一个 target**；板块详情只能读板块成员/板块 K 线 —— Task 19/20 的测试钉住。
4. **详情实例切换标的**（`ctx.openSymbol`）后，旧标的的 tab 帧不能继续显示/写入缓存；必须重新 keyed subscription —— Task 2/9/22 的测试钉住。
5. **xls/HTML 结构变化**必须失败为 `upstream-error`，不能截断成“部分成分”或把别的指数名塞进来 —— Task 5/6 的测试钉住。

---

## 背景与决策

### 现状（已完成，本计划在其上扩展）

- 行情页指数卡/个股榜行已可点进 `instrumentDetail`（`index`/`stock` 模板，带 quoteHint）。
- 指数详情已有「成分股」tab，来源是 `eastmoney:index-constituents`，实测 `slist spt=11` 可取 `000001/399001/399006/000680` 全部成分。
- 沪深指数会藏掉核心资讯/简况/盘口 tab，避免东财/巨潮把 `sh000001` 当个股 `000001`。

### 三个缺口

1. **成分股来源不足**：东财单点失败就没有名单；中证/国证官方 xls、Sina GBK HTML、FMP、交易所官方都没有接。
2. **tab 不足**：只有成分股；个股/ETF/指数/期权的资金、研报、股东、持仓、估值、期权链都没有。
3. **可点范围不足**：全球资产条、板块热点、资讯之外的卡片没有详情落点。

### 关键决策

- **D1：tab UI 集中**。所有 tab 组件放 `dsh-invest-market/src/client/detail-tabs/`，provider 只提供 dataset。理由：8 个 tab 的状态/缓存/双语/表格只写一遍；market 已经是行情数据的消费方，不引入新 UI 包。
- **D2：多来源 = 多条 dataset + 客户端顺序回退**。`useDetailSources` 只订阅当前候选；`upstream-error/not-covered/rate-limited` 时前进，`empty` 是合法终态不前进。每个来源的缓存独立；不做跨来源合并，避免“半张中证 + 半张东财”。
- **D3：官方 xls 需要二进制出站**。`EgressPort.fetchJson` 增加 `binary: true` 与可选 `bytes`；GBK 由 `TextDecoder('gbk')` 解。xls/xlsx 解析需要 `xlsx`（SheetJS）；**Task 0 必须先向用户申请依赖**。不批准时：**不引入任何解析依赖**，只做 Sina/交易所/东财等文本/JSON 可得来源，CSI/CNI 官方文件记 `not-covered`，Task 16 估值降级；`fflate` 同样算新增依赖，也要先批准。
- **D4：指数与板块各自成为 instrument**。新增 `eastmoney.index` / `eastmoney.board` 两个 history venue（`push2his`，`secid=1.<code>` / `90.<BK>`）；K 线不再依赖腾讯。指数模板复用核心 `index`；板块新增 `market:board` 模板。
- **D5：全球资产用 quote-only 模板**。`sina:global` 的七个资产没有统一 venue；不伪造 K 线。新增 `market:quote` 模板 + `market:global-quote` tab，只展示价格/涨跌/市场时间，并在已知时提供“打开指数详情”的链接。
- **D6：不扩核心 `DetailSection`**。核心只有 news/announcements/profile/depth；新 tab 都走插槽 + dataset。若 tab 超过 10 个或需要宿主级回退/合并，再单独写「generic detail feed」计划（不在本计划内）。
- **D7：资讯仍是外链**。新闻条目已有 `target=_blank`；本轮不改。

---

## 覆盖矩阵（3/4/5 → Task）

### 3 · 指数成分来源

| 来源 | Task | 结果 |
|---|---|---|
| 东方财富 `slist spt=11` | 已接；Task 4 扩到板块 | `eastmoney:index-constituents` / `eastmoney:board-members` |
| 中证 / 国证官方 | Task 5 | 新包 `dsh-invest-provider-cnindex`（含权重/估值） |
| 新浪 GBK HTML | Task 6 | `sina:index-constituents`（回退，最多 12 页） |
| FMP | Task 7 | `fmp:index-constituents` / `fmp:etf-holdings` |
| 上交所 / 深交所官方 | Task 8 | `sse:index-constituents` / `szse:index-constituents`（先探针后实现） |
| 同花顺 | Task 8 | 仅当探针确认 HTML/GBK 可解；否则记 not-covered |

### 4 · 新增 tab

| tab | Task | 数据 |
|---|---|---|
| 所属板块/概念 | 10 | `eastmoney:stock-sectors` |
| 资金流 | 11 | `eastmoney:stock-fund-flow` |
| 研报 | 12 | `eastmoney:research` |
| 资金与股东（龙虎榜/两融/股东户数/分红/大宗） | 13 | `eastmoney:stock-ownership` |
| ETF 持仓/成分 | 15 | `sse/szse/fmp:etf-holdings` |
| 指数估值/权重 | 16 | `cnindex:index-valuation` + 成分权重 |
| 相关 ETF / 同板块 | 17 | `eastmoney:related-etfs` |
| 期权链 | 18 | `sina:option-chain` |
| 成分股（已有） | 9 | 多来源回退 + 权重/搜索 |

### 5 · 可点击卡片

| 卡片 | Task | 落点 |
|---|---|---|
| 全球资产条 | 21 | `market:quote`（SSE 走真实指数，其余 quote-only） |
| 板块热点 | 20 | `eastmoney.board:<BK>` + `market:board` |
| 资讯 | — | 已是外链，不改 |

---

## File Map

**核心（只做二进制出站这一件）**

```
packages/dsh-invest/src/shared/invest/manifest.ts      EgressPort 的 binary/bytes
packages/dsh-invest/src/host/feed/index.ts              FetchImpl.arrayBuffer + createFetchJson
packages/dsh-invest/tests/host/feed/binary.spec.ts      新增
```

**market（全部 tab UI）**

```
src/client/detail-tabs/frame.tsx                 DetailTabFrame（四态 + 重试）
src/client/detail-tabs/use-detail-dataset.ts     symbol-keyed dataset hook
src/client/detail-tabs/use-detail-sources.ts     多来源顺序回退
src/client/detail-tabs/registry.ts               注册所有 tab / 模板
src/client/detail-tabs/index-constituents.tsx    成分股（多来源）
src/client/detail-tabs/stock-sectors.tsx
src/client/detail-tabs/stock-fund-flow.tsx
src/client/detail-tabs/stock-research.tsx
src/client/detail-tabs/stock-ownership.tsx
src/client/detail-tabs/etf-holdings.tsx
src/client/detail-tabs/index-valuation.tsx
src/client/detail-tabs/related-etfs.tsx
src/client/detail-tabs/option-chain.tsx
src/client/detail-tabs/global-quote.tsx
src/client/detail-tabs/templates.tsx             market:quote / market:board 模板
src/client/instrument-link.ts                    新 venue 映射
src/client/components/market-surface.tsx          行/卡片可点
src/client/index.tsx                             注册 tab/模板
src/client/i18nZh.ts / i18nEn.ts
src/client/styles.ts
tests/client/detail-tabs/*.spec.tsx
tests/client/market-surface.spec.tsx
```

**provider（只做数据）**

```
integrations/dsh-invest-provider-eastmoney/
  src/shared/datasets.ts        index-constituents / board-members / stock-sectors /
                                stock-fund-flow / research / stock-ownership / related-etfs
  src/host/datasets.ts          上述 provider
  src/host/market-venues.ts     新增 index/board history venue（push2his）
  src/shared/manifest.ts        挂 eastmoney.index / eastmoney.board
  tests/datasets.spec.ts
  tests/market-venues.spec.ts
integrations/dsh-invest-provider-sina/
  src/shared/datasets.ts        sina:index-constituents / sina:option-chain
  src/host/datasets.ts          GBK 解码 + 分页/期权解析
integrations/dsh-invest-provider-fmp/
  src/shared/datasets.ts        fmp:index-constituents / fmp:etf-holdings
  src/host/datasets.ts
integrations/dsh-invest-provider-sse/
  src/shared/datasets.ts        sse:index-constituents / sse:etf-holdings
integrations/dsh-invest-provider-szse/
  src/shared/datasets.ts        szse:index-constituents / szse:etf-holdings
integrations/dsh-invest-provider-cnindex/   ★ 新包（中证/国证）
  package.json / tsconfig / scripts / README
  src/index.ts                  只注册 dataset
  src/shared/datasets.ts        cnindex:csi-constituents / cni-constituents /
                                index-valuation
  src/host/datasets.ts          xls/xlsx 解析 + 官方端点
  tests/datasets.spec.ts
```

**docs / apps / e2e**

```
docs/instrument-detail/tabs.md                   tab 清单、dataset 契约、来源回退顺序
docs/architecture/25-detail-datasets.md          横切决定（如新建）
apps/dsh-invest-workbench/cordis.patch.yml       新包
apps/dsh-invest-workbench/package.json
scripts/e2e.mjs                                  注册新包（如果加）
e2e/market/01-market.spec.ts                     US-18..22
e2e/market/README.md
e2e/README.md                                    如新增套件
```

---

## Phase 0 · 地基（必须先做）

### Task 0: 来源探针与依赖门禁（人工确认）

**Files:**
- Create: `docs/instrument-detail/source-probes.md`

**Interfaces:**
- Produces: 一张「来源 → 端点 → 可解性 → 是否接」的表；以及 `xlsx` 依赖的批准/拒绝结论。

- [ ] **Step 1: 记录官方端点探针**

用 `curl -sL` 记录以下真实响应（只记状态、content-type、文件头 8 字节、行数，不贴大文件）：
`https://oss-ch.csindex.com.cn/.../cons/000300cons.xls`、`https://www.cnindex.com.cn/sample-detail/download-history?indexcode=399006`、`https://vip.stock.finance.sina.com.cn/corp/view/vII_NewestComponent.php?page=1&indexid=000300`、上交所/深交所指数样本、同花顺板块成分；另外记录 FMP stable 成分端点、东财 datacenter 的 reportName、Sina 期权端点。

- [ ] **Step 2: 记录结论**

在 `source-probes.md` 逐条写：`csi` = BIFF8 xls；`cni` = OOXML xlsx；`sina` = GBK HTML（40 行/页）；交易所/同花顺 = 待确认。明确每个来源需要的解码/解析能力。

- [ ] **Step 3: 依赖门禁**

向用户提问：是否批准新增 `xlsx`（SheetJS）到 `dsh-invest-provider-cnindex`。**不批准时**不引入 `fflate` 等替代依赖：Task 5 的 CSI/CNI 官方文件整体记为 `not-covered`，Task 16 估值降级；只保留 Sina/交易所/东财来源。

- [ ] **Step 4: Commit**

```bash
git add docs/instrument-detail/source-probes.md
git commit -m "docs(detail): record data-source probes for index constituents"
```

---

### Task 1: 二进制出站（`binary: true` → `bytes`）

**Files:**
- Modify: `packages/dsh-invest/src/shared/invest/manifest.ts:91-100`
- Modify: `packages/dsh-invest/src/host/feed/index.ts:177-200, 240-275`
- Test: `packages/dsh-invest/tests/host/feed/binary.spec.ts`

**Interfaces:**
- Consumes: 现有 `EgressPort.fetchJson(url, init)`。
- Produces: `EgressPort.fetchJson(url, { binary: true })` → `{ status: number; body: undefined; bytes: Uint8Array }`；非 binary 路径逐字节不变。`FetchImpl` 增加可选 `arrayBuffer?(): Promise<ArrayBuffer>`。`FetchJsonInit` 增加 `binary?: true`。

- [ ] **Step 1: 写失败测试**

`binary.spec.ts`：用 `createFetchJson(fakeFetch)`，fake 的 `arrayBuffer()` 返回 `Uint8Array([0xc9,0xcf,0xd6,0xa4])`，断言 `fetchJson(url,{binary:true})` 的 `bytes` 逐字节相等且没有 `body`；同一 fake 的非 binary 调用仍走 `text()`/JSON。

- [ ] **Step 2: 运行确认失败**

`pnpm --filter dsh-invest exec vitest run tests/host/feed/binary.spec.ts` → 期望 `bytes is not a function` 或类型错误。

- [ ] **Step 3: 实现**

`createFetchJson` 在 `init.binary === true` 时优先 `response.arrayBuffer()`（不存在则 `text()` 编码为 UTF-8），返回 `bytes` 并跳过 JSON 解析。其它分支不动。同步更新 `EgressPort` 的返回类型与 `FetchImpl`。

- [ ] **Step 4: 运行**

`pnpm --filter dsh-invest exec vitest run tests/host/feed/binary.spec.ts tests/host/feed/feed.spec.ts` → PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/shared/invest/manifest.ts packages/dsh-invest/src/host/feed/index.ts packages/dsh-invest/tests/host/feed/binary.spec.ts
git commit -m "feat(core): add binary egress for official files"
```

---

### Task 2: 详情 tab 底座（四态 / symbol key / 多来源）

**Files:**
- Create: `packages/dsh-invest-market/src/client/detail-tabs/frame.tsx`
- Create: `packages/dsh-invest-market/src/client/detail-tabs/use-detail-dataset.ts`
- Create: `packages/dsh-invest-market/src/client/detail-tabs/use-detail-sources.ts`
- Test: `packages/dsh-invest-market/tests/client/detail-tabs/frame.spec.tsx`
- Test: `packages/dsh-invest-market/tests/client/detail-tabs/sources.spec.tsx`

**Interfaces:**
- Produces: `DetailTabFrame({ state, t, onRetry, children })`，四态文案复用 `state.*`。
- Produces: `useDetailDataset<T>(data, cache, id, params)`：`params` 用 `canonicalKey`，标的变化时先同步 `cache.read` 再订阅；卸载退订。
- Produces: `useDetailSources<T>(data, cache, sources, keyOf)`：`sources: readonly { id: string; params: unknown }[]`；只订阅 `sources[cursor]`；错误码是 `not-covered`/`upstream-error`/`rate-limited` 时 `setCursor(cursor+1)`（`rate-limited` 也前进，不能在一个被封的源上重试到超时）；`empty` 是合法终态，**停止**；对外返回 `state & { sourceId?: string; retry(): void }`。

- [ ] **Step 1: 写四态测试**

`frame.spec.tsx` 断言：loading 有 `aria-busy` 与可读文本；ready 渲染 children；empty 有 `state.empty`；error 有 `state.error` + 点击调用 `onRetry`。

- [ ] **Step 2: 写 key / 回退测试**

`sources.spec.tsx`：第一个来源 error → 第二个来源的 subscribe 被调用一次；第一个来源 empty → 第二个**不**订阅；切换 `params.index` 时重新 keyed 订阅，旧数据不渲染。

- [ ] **Step 3: 实现**

`useDetailDataset` 组合现有 `useDataset` + `DatasetCache`（可参考 `use-dataset.ts`），不另造轮子；`useDetailSources` 用 `cursor` state，错误前进，`empty` 不前进，`retry` 重置 cursor 到 0 并 refresh 当前。

- [ ] **Step 4: 运行**

`pnpm --filter dsh-invest-market exec vitest run tests/client/detail-tabs/frame.spec.tsx tests/client/detail-tabs/sources.spec.tsx` → PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest-market/src/client/detail-tabs packages/dsh-invest-market/tests/client/detail-tabs
git commit -m "feat(market): add detail-tab data/state primitives"
```

---

### Task 3: tab 注册表与目录约定

**Files:**
- Create: `packages/dsh-invest-market/src/client/detail-tabs/registry.ts`
- Create: `packages/dsh-invest-market/src/client/detail-tabs/types.ts`
- Modify: `packages/dsh-invest-market/src/client/index.tsx:170-230`
- Create: `docs/instrument-detail/tabs.md`

**Interfaces:**
- Produces: `DETAIL_TABS: readonly DetailTabSpec[]`；`DetailTabSpec { id: \`market:${string}\`; titleKey: DictKey; templates: readonly string[]; assetClasses?: readonly AssetClass[]; when?(ctx): boolean; render(ctx, deps): ReactNode }`。
- Produces: `registerDetailTabs(detail, deps, localeSource): () => void`；注册失败逐条 warn，不阻断导航页。

- [ ] **Step 1: 写注册表测试**

`tests/client/detail-tabs/registry.spec.tsx`：给定 fake slots，注册 8 条 tab，断言 id 唯一、`templates` 匹配、`when` 为 false 时不注册/隐藏；一条抛错不影响其余。

- [ ] **Step 2: 实现注册表**

`registry.ts` 只做 `slots.registerTab` + 公共 `when`（assetClass/template/instrumentId 判定），不写数据逻辑；`index.tsx` 用一个 `detailDisposers` 统一撤销。

- [ ] **Step 3: 写目录文档**

`docs/instrument-detail/tabs.md` 列：tab id、模板、数据 dataset、来源回退顺序、空/错误语义、缓存 TTL。后续 Task 每加一个 tab 同步更新这张表。

- [ ] **Step 4: 运行**

`pnpm --filter dsh-invest-market exec vitest run tests/client/detail-tabs/registry.spec.tsx tests/client/apply.spec.tsx` → PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest-market/src/client/detail-tabs packages/dsh-invest-market/src/client/index.tsx docs/instrument-detail/tabs.md
git commit -m "feat(market): centralize detail-tab registration"
```

---

## Phase 1 · 指数成分多来源

### Task 4: 东财板块成员 + 成分解析复用

**Files:**
- Modify: `integrations/dsh-invest-provider-eastmoney/src/shared/datasets.ts`
- Modify: `integrations/dsh-invest-provider-eastmoney/src/host/datasets.ts`
- Modify: `integrations/dsh-invest-provider-eastmoney/tests/datasets.spec.ts`
- Modify: `integrations/dsh-invest-provider-eastmoney/tests/index.spec.ts`

**Interfaces:**
- Produces: `BOARD_MEMBERS_DATASET = 'eastmoney:board-members'`；params `{ board: string }`（`BK` 开头 6 位）；payload `{ board, rows: IndexConstituent[] }`；`minIntervalMs: 60_000`、`cacheTtlMs: 600_000`。
- Consumes: 现有 `slist` 解析器与 `secid` 规则。

- [ ] **Step 1: 写 fixture 测试**

用 `slist` 响应 `{data:{total:2,diff:{0:{f12:'601288',f13:1,f14:'农业银行'},1:{f12:'000001',f13:0,f14:'平安银行'}}}}`，断言 `secid=90.BK0475`、`spt=11`，rows 保留 market。

- [ ] **Step 2: 实现**

新增 provider（复用 index constituents 的 `rowsOf`/`tickerOf`/`textOf`）；`board` 必须 `/^BK\d{4}$/`，否则 `bad-args`；`data:null` 表示这个板块没有被东财覆盖 → `not-covered`；只有 `data.total === 0` 才是空表 `{ board, rows: [] }`。**同时修正已有的 `eastmoney:index-constituents`**：`data:null` 也从 `{rows:[]}` 改为 `not-covered`，否则多来源回退会在第一个源上被空表拦住。

- [ ] **Step 3: 运行**

`pnpm --filter dsh-invest-provider-eastmoney exec vitest run tests/datasets.spec.ts tests/index.spec.ts` → PASS。

- [ ] **Step 4: Commit**

```bash
git add integrations/dsh-invest-provider-eastmoney
git commit -m "feat(eastmoney): add board members dataset"
```

---

### Task 5: 中证/国证官方 provider（xls/xlsx）

**Files:**
- Create: `integrations/dsh-invest-provider-cnindex/`（package skeleton，按 `templates/provider` 抄）
- Create: `src/shared/datasets.ts`, `src/host/datasets.ts`, `src/host/parse.ts`, `src/index.ts`
- Create: `tests/datasets.spec.ts`
- Modify (if approved): `pnpm-workspace.yaml`?（workspace 用通配则不改）、lockfile.

**Interfaces:**
- Produces: `cnindex:csi-constituents` / `cnindex:cni-constituents`；params `{ index: string }`；payload `{ index, asOf: string, source: 'csi'|'cni', rows: ConstituentRow[] }`，`weightPercent?`。CSI 同时取 `cons` 与 `closeweight` 两份文件并按代码合并；CNI 的下载文件本身带权重。不覆盖该指数的家族返回 `not-covered`。
- Produces: `cnindex:index-valuation`；params `{ index }`；payload `{ index, asOf, peTotal?, peCalc?, dividendTotal?, dividendCalc? }`。

- [ ] **Step 1: 依赖门禁**

只有 Task 0 批准 `xlsx` 才安装；否则整个官方文件来源（CSI/CNI）不接，返回 `not-covered`，并在 README 写明没有官方权重/估值。批准时钉住确切版本、核对已知漏洞，并把许可写进包的 `THIRD-PARTY-NOTICES.md`。

- [ ] **Step 2: 写解析测试**

用真实官方文件截取的 fixture（保留来源/日期注释）断言：CSI 300 行数 > 0、代码/名称/交易所、权重合计 99–101；CNI 创业板指 100 行；坏文件抛 `upstream-error`，不返回空表。

- [ ] **Step 3: 实现**

`parse.ts` 只接受 `bytes`，按文件头分 BIFF8/OOXML；`host/datasets.ts` 用 `fetchJson(..., { binary: true })`；CSI 两次请求（`cons` + `closeweight`），按 `成分券代码` 合并权重；CNI 一次请求；缓存 6h；429/5xx 分类；文件日期写 `asOf`；未覆盖的指数抛 `not-covered`，不能返回空表。

- [ ] **Step 4: 运行**

`pnpm --filter dsh-invest-provider-cnindex run check:all` → PASS。

- [ ] **Step 5: Commit**

```bash
git add integrations/dsh-invest-provider-cnindex pnpm-lock.yaml
git commit -m "feat(cnindex): add official CSI/CNI constituents and valuation"
```

---

### Task 6: 新浪成分回退（GBK HTML）

**Files:**
- Modify: `integrations/dsh-invest-provider-sina/src/shared/datasets.ts`
- Modify: `integrations/dsh-invest-provider-sina/src/host/datasets.ts`
- Create: `integrations/dsh-invest-provider-sina/tests/index-constituents.spec.ts`

**Interfaces:**
- Produces: `sina:index-constituents`；params `{ index }`；payload `{ index, rows: ConstituentRow[] }`；`minIntervalMs: 60_000`、`cacheTtlMs: 600_000`。覆盖范围写明：最多 12 页（480 行）；上证综指需要 56 页，**不覆盖**（交给东财/交易所官方），深成/创业板可覆盖。

- [ ] **Step 1: 写 GBK fixture 测试**

用一小段真实 HTML 的字节（GBK）断言：代码/名称/纳入日期解析；`共N页` 读出；坏页抛错。

- [ ] **Step 2: 实现**

`fetchJson(...,{binary:true})` + `new TextDecoder('gbk')`；先取第 1 页读总页数；最多 12 页（480 行），并发上限 4；**超过 12 页 → `not-covered`**（不覆盖，让回退继续，绝不截断返回）；任一页网络/结构失败 → `upstream-error`；`index` 必须 6 位。

- [ ] **Step 3: 运行**

`pnpm --filter dsh-invest-provider-sina run check:all` → PASS。

- [ ] **Step 4: Commit**

```bash
git add integrations/dsh-invest-provider-sina
git commit -m "feat(sina): add GBK index constituents fallback"
```

---

### Task 7: FMP 成分与 ETF 持仓

**Files:**
- Modify: `integrations/dsh-invest-provider-fmp/src/shared/datasets.ts`
- Modify: `integrations/dsh-invest-provider-fmp/src/host/datasets.ts`
- Create: `integrations/dsh-invest-provider-fmp/tests/datasets.spec.ts`

**Interfaces:**
- Produces: `fmp:index-constituents`（`^GSPC`/`^IXIC`/`^DJI`）、`fmp:etf-holdings`（ETF ticker）；payload 同 `ConstituentRow` + `weightPercent?`；需要 Key 时 `not-covered`/`upstream-error` 分明。

- [ ] **Step 1: 端点探针**

用现有 Key（`FMP_API_KEY`）探测 `stable/sp500-constituent` / `stable/nasdaq-constituent` / `stable/dowjones-constituent` / `stable/etf-holdings?symbol=...`（FMP 2025-08-31 已停 legacy `/api/v3`，只能走 `stable/`）；把实际路径记录进 Task 0 的表。不可用的端点不接。

- [ ] **Step 2: 写 fake-fetch 测试**

断言 URL 端点、Key 缺失时的错误、行解析、空数组为空态。

- [ ] **Step 3: 实现**

复用 FMP `auth`/`symbol` 规则；不要新增凭据字段；缓存 6h。

- [ ] **Step 4: 运行 + Commit**

`pnpm --filter dsh-invest-provider-fmp run check:all`；提交 `feat(fmp): add index constituents and ETF holdings datasets`。

---

### Task 8: 交易所官方（同花顺条件）

**Files:**
- Modify: `integrations/dsh-invest-provider-sse/...`、`integrations/dsh-invest-provider-szse/...`（如探针通过）
- Optional: `integrations/dsh-invest-provider-ths/...`

**Interfaces:**
- Produces: `sse:index-constituents` / `szse:index-constituents`（params `{ index }`）；payload 同上。探针不通过则不注册，文档写明原因。

- [ ] **Step 1: 探针复核**

按 Task 0 表逐项确认端点、编码、行数；不允许凭 README 猜。

- [ ] **Step 2: 实现交易所官方（必需）**

上证综指需要上交所官方的全沪市名单（Sina 的 12 页上限覆盖不了 2233 行）；深交所覆盖深成/创业板。具体端点/编码由 Task 0/8 探针确认；探针失败则必须在 `tabs.md` 写明哪个指数没有回退。

- [ ] **Step 3: 同花顺（条件）**

只有前两家都不可用时才做；GBK/HTML 必须正确，否则不注册。

- [ ] **Step 4: 测试 + Commit**

每个包 `check:all`；分别提交，不混合。

---

### Task 9: 成分股 tab 多来源 + 权重 + 大列表

**Files:**
- Delete/refactor: `packages/dsh-invest-market/src/client/components/constituents-tab.tsx`
- Delete/replace test: `packages/dsh-invest-market/tests/client/constituents-tab.spec.tsx`
- Create: `packages/dsh-invest-market/src/client/detail-tabs/index-constituents.tsx`
- Modify: `packages/dsh-invest-market/src/client/market-data.ts`（`ConstituentRow` 统一）
- Modify: `packages/dsh-invest-market/src/client/instrument-link.ts`（解析 `eastmoney.index:`、`tencent:`、`eastmoney.board:`）
- Tests: `packages/dsh-invest-market/tests/client/detail-tabs/index-constituents.spec.tsx`

**Interfaces:**
- Consumes: Task 2 的 `useDetailSources`；来源顺序 `[eastmoney, cnindex:csi, cnindex:cni, sse, szse, sina]`（Sina 放最后，因为大指数只有 480 行上限）；`board` 用 `[eastmoney:board-members]`。`000001` 走 `sse`（全沪市），不能先落到 12 页上限的 Sina。
- Produces: 行数据 `ConstituentRow { code; name; exchange?; market?; weightPercent?; includedAt? }`；默认显示前 200 行 + “加载更多”。
- 本 Task 就扩展 `indexCodeOfInstrument` 支持 `eastmoney.index:<code>`（Phase 4 才切换点击目标，但 tab 解析必须先到位）；`tencent:` 与 `eastmoney.index:` 同一指数代码返回同一个 `000001`。

- [ ] **Step 1: 写回退测试**

东财 error → 中证成功；中证 empty → 不再请求新浪；`000001` 的中证结果不能出现在 `399001` 页面；切换标的清空旧行。

- [ ] **Step 2: 写大列表测试**

2233 行 fixture：初始 DOM 行数 ≤ 200；点“加载更多”增加 200；滚动/键盘可达。

- [ ] **Step 3: 实现**

把现有 tab 改为 `DetailTabFrame` + `useDetailSources`；权重列可选；`openSymbol` 用 `tencent:` 仅当 `exchange` 是 SH/SZ/BJ，否则不开。

- [ ] **Step 4: 运行 + Commit**

`pnpm --filter dsh-invest-market exec vitest run tests/client/detail-tabs/index-constituents.spec.tsx`；提交 `feat(market): index constituents tab with source fallback`。

---

## Phase 2 · 个股 tab

> **TDD 模板（Task 10–18 每个 tab 都按这四步执行，任务里只写差异）：**
> ① 写四态 + 空/错误/重试测试（用 fixture，不碰网络）；
> ② `pnpm --filter <pkg> exec vitest run <test>` 先看到失败；
> ③ 实现 dataset provider + `DetailTabFrame` tab，`check:all`；
> ④ 同步 `docs/instrument-detail/tabs.md`，按任务给的消息提交（只 add 本任务文件）。
> 测试至少覆盖：loading、ready、empty、error+retry、切换标的清旧数据、429 分类。

### Task 10: 所属板块/概念

**Files:** eastmoney `shared/datasets.ts`、`host/datasets.ts`、tests；market `detail-tabs/stock-sectors.tsx`、registry、i18n、tests。

**Interfaces:** `eastmoney:stock-sectors`，params `{ venue, ticker }`，payload `{ rows: [{ code, name, changePct, leader? }] }`；tab `market:sectors`，templates `['stock','etf']`。

- [ ] 探针：`slist spt=3` 用 `secid=1.600519` 实测；记录 `total/diff` 形状。`slist` 的 `data:null` 是 `not-covered`，不是空表。

- [ ] 测试：`slist spt=3` 解析、空 rows、429；tab 四态；点一行用 `openSymbol`。
- [ ] 实现 + `check:all` + 提交 `feat(detail): add sector membership tab`。

### Task 11: 资金流

**Files:** eastmoney dataset + tab + tests。

**Interfaces:** `eastmoney:stock-fund-flow`，params `{ venue, ticker, days?: number }`，payload `{ summary, points: [{ date, mainNet, ... }] }`；tab `market:fund-flow`，templates `['stock','etf']`；先做表（不引图表库）。
**端点候选（探针确认）：** `push2his.eastmoney.com/api/qt/stock/fflow/daykline/get`（`secid` 与 K 线同一套；`lmt` 控制天数）。探针失败则不注册该 dataset。

- [ ] 测试：日级序列、空、限速、无 `points` 容错；tab 渲染摘要 + 前 N 行。
- [ ] 实现 + 提交。

### Task 12: 研报

**Files:** eastmoney dataset + tab + tests。

**Interfaces:** `eastmoney:research`，params `{ venue, ticker, limit? }`，payload `{ items: [{ id, title, org, rating?, publishedAt, url? }] }`；tab `market:research`，templates `['stock']`。
**端点候选（探针确认）：** `reportapi.eastmoney.com/report/list?qType=0&code=<6位>`；PDF 只允许 http(s)。

- [ ] 测试：分页/limit、PDF 外链只 http(s)、空态；tab。
- [ ] 实现 + 提交。

### Task 13: 资金与股东（龙虎榜/两融/股东户数/分红/大宗）

**Files:** eastmoney dataset + tab + tests。

**Interfaces:** `eastmoney:stock-ownership`，params `{ venue, ticker }`，payload `{ sections: { lhb: Row[]; margin: Row[]; holders: Row[]; dividends: Row[]; blockTrades: Row[] }; warnings?: string[] }`；内部 `Promise.allSettled`，单段失败只进 warnings；tab `market:ownership`，templates `['stock']`。

- [ ] 报告名探针：先按 `a-stock-data` 的候选 `RPT_DAILYBILLBOARD_DETAILS` / `RPT_RZRQ_DETAIL` / `RPT_HOLDERNUM_DET` / `RPT_SHAREBONUS_DET` / `RPT_BLOCKTRADE_STA` 实测；实际名称写进 `source-probes.md`，不猜。

- [ ] 测试：单段失败仍渲染其它段；全空 → 空态；日期/金额格式；tab 内分区。
- [ ] 实现 + 提交。

### Task 14: 资产类别可见性

**Files:** `detail-tabs/registry.ts`、各 tab、tests。

**Interfaces:** `DetailTabSpec.assetClasses` 与 `templates` 双重判定；`ctx.target.assetClass` 缺失时用 `instrumentId` 前缀/模板兜底。

- [ ] 测试：crypto 不出现 stock tabs；index 只出现成分/估值/相关 ETF；ETF 出现持仓/期权（如果有）。
- [ ] 实现 + 提交。

---

## Phase 3 · ETF / 指数 / 期权

### Task 15: ETF 持仓/成分

**Files:** sse/szse/fmp datasets；market `etf-holdings.tsx`；`instrument-link.ts`（venue → 交易所）；tests。

**Interfaces:** `sse:etf-holdings` / `szse:etf-holdings` / `fmp:etf-holdings`，params `{ ticker }`；payload `{ asOf, rows: ConstituentRow[] }`；tab `market:etf-holdings`，templates `['etf']`，来源回退 `[sse, szse, fmp]` 按 venue。

- [ ] 测试：来源选择（`eastmoney.sh.etf`/`sse` → SSE；`eastmoney.sz.etf`/`szse` → SZSE；`fmp` → FMP）、权重、空、错误；tab。
- [ ] 实现 + 提交。

### Task 16: 指数估值/权重

**Files:** cnindex `index-valuation`（Task 5 已建）+ market `index-valuation.tsx` + tests。

**Interfaces:** `cnindex:index-valuation`；tab `market:index-valuation`，templates `['index']`；权重从 `cnindex:*` 成分行读取（有则显示，无则空列）。

- [ ] 测试：PE/股息率两种口径、无 PB 不显示、空态；tab。
- [ ] 实现 + 提交。

### Task 17: 相关 ETF / 同板块

**Files:** eastmoney `related-etfs` dataset + market `related-etfs.tsx` + tests。

**Interfaces:** `eastmoney:related-etfs`，params `{ venue, ticker }`，payload `{ rows: [{ code, name, changePct }] }`；tab `market:related-etfs`，templates `['index','stock']`；无覆盖时空态。

- [ ] 探针：`clist`/`slist` 查「一个指数关联哪些 ETF」的实际端点（可能是 `clist fs=b:<index>` 或基金列表）；探针失败不注册。

- [ ] 测试 + 实现 + 提交。

### Task 18: 期权链

**Files:** sina `option-chain` dataset + market `option-chain.tsx` + tests。

**Interfaces:** `sina:option-chain`，params `{ ticker, expiry? }`，payload `{ underlying, expiries: string[], rows: [{code,name,type:'call'|'put',strike,last,volume,openInterest?,iv?}] }`；tab `market:options`，templates `['etf']`（有期权标的才 `when`）。

- [ ] 端点探针：按 `a-stock-data` §9.1 的 `sina_option_codes` / `sina_option_tquote` 实测，记录 URL/字段；探针失败就不注册该 tab。

- [ ] 测试：合约清单/T 型行、空、错误；tab 分组。
- [ ] 实现 + 提交。

---

## Phase 4 · 可点击的全球资产与板块

### Task 19: eastmoney index/board history venue

**Files:** eastmoney `src/host/market-venues.ts`、`src/shared/manifest.ts`、tests；`instrument-link.ts`。

**Interfaces:**
- Produces: `eastmoney.index`（`assetClass: 'index'`，`markets: ['stock']`，`history` 周期 `1d/1w/1M`、`pageSize: 1000`、`adjust: ['none']`，`secid=1.<6digit>`；`push2his` `kline/get`；无 catalog）。
- Produces: `eastmoney.board`（`assetClass: 'index'` —— 板块是成分集合，不是个股；`markets: ['stock']`，`history` 同上，`secid=90.<BK>`；无 catalog）。
- 行情页指数卡改开 `eastmoney.index:<code>`；`tencent:` 仍保留给自选/搜索入口（不在本计划迁移）。
- Consumes: 现有 `EgressPort`；不新增 catalog。
- `instrument-link.ts`：指数卡改开 `eastmoney.index:<code>`；板块开 `eastmoney.board:<BK>`。

- [ ] **Step 1: 写 history 测试**

fixture `klines` 断言 OHLC/时间戳/空页；`secid` 映射正确；非法代码 `bad-args`。

- [ ] **Step 2: 实现 + 注册**

manifest 加两个 venue；`instrumentId` 映射；`template` 显式；确保 `describeVenue` 一致性。

- [ ] **Step 3: 运行 + Commit**

`pnpm --filter dsh-invest-provider-eastmoney run check:all`；提交 `feat(eastmoney): add index and board history venues`。

### Task 20: 板块模板 + 热点行点击

**Files:** market `detail-tabs/templates.tsx`、`detail-tabs/board-members.tsx`、`components/market-surface.tsx`、`client/index.tsx`、tests。

**Interfaces:**
- Produces: 模板 `market:board`，`defaults: { tabs: [] }`；渲染 header + facts + chart（`eastmoney.board` 的 history）+ 成员 tab。
- 成员 tab **复用** Task 9 的 `market:constituents`（`templates: ['index', 'market:board']`），数据源按 target 切换：指数用 `[eastmoney:index-constituents, ...]`，板块用 `[eastmoney:board-members]`；不新写第二个列表组件。
- `HotspotsGrid` 行可点：`eastmoney.board:<code>` + `template:'market:board'` + quoteHint。

- [ ] 测试：点热点行 → 打开 board target；board 模板有 chart（eastmoney.board）且无数据时是可断言的错误态、不空白；成员 tab 四态；`BK0475` 不会落到 `index` 模板。
- [ ] 实现 + 提交 `feat(market): add board detail and hotspot links`。

### Task 21: 全球资产 quote-only 模板 + 点击

**Files:** market `detail-tabs/templates.tsx`、`global-quote.tsx`、`components/market-surface.tsx`、`client/index.tsx`、tests。

**Interfaces:**
- Produces: 模板 `market:quote`，`defaults: { tabs: [] }`；tab `market:global-quote` 订阅 `sina:global`，按 `id` 选中；不渲染 chart。
- 全球资产条每项可点：`sse` → `eastmoney.index:000001`；其余 → `sina-global:<id>` + `template:'market:quote'` + name/quoteHint。

- [ ] 测试：KOSPI 打开后是 quote-only，无 `.instrument-detail-chart`、无 loading；SSE 打开真实指数；价格/涨跌/市场时间有文本。
- [ ] 实现 + 提交 `feat(market): open quote-only detail for global assets`。

### Task 22: 身份去重与交叉链接

**Files:** `instrument-link.ts`、tabs、tests。

**Interfaces:**
- `indexCodeOfInstrument` 支持 `eastmoney.index:` / `tencent:`；`boardCodeOfInstrument` 支持 `eastmoney.board:`；成分行 `openSymbol` 只对 SH/SZ/BJ 个股用 `tencent:`，对港股/美股用对应 venue 或禁用。

- [ ] 测试：`sh000001`/`000001`/`BK0475` 三者互不误判；成分行点击 target 正确；切换后 tab 数据清空。
- [ ] 实现 + 提交。

---

## Phase 5 · 硬化与发布

### Task 23: 大列表 / 可访问性 / 窄屏

**Files:** detail-tabs、styles、tests。

- [ ] 测试：成分 2233 行默认 ≤200 DOM；`aria` 标签/键盘 Enter；390px 容器下表格不溢出（容器查询）。
- [ ] 实现 + 提交 `perf(detail): bound large tab lists and narrow layouts`。

### Task 24: e2e

**Files:** `e2e/market/01-market.spec.ts`、`e2e/market/README.md`、`e2e/README.md`（如新增套件）。

- [ ] 故事：US-18 多来源成分（至少东财 + 一个回退）；US-19 个股资金/板块；US-20 ETF 持仓/期权（有数据环境）；US-21 全球 quote-only；US-22 板块详情。
- [ ] 每故事先断言文本，再 `page.screenshot({ path: testInfo.outputPath(...) })`；打开 PNG 逐项核对。
- [ ] 运行 `DSH_E2E_PATH=e2e/market pnpm run e2e` → PASS。
- [ ] 提交 `test(e2e): cover detail tabs and click-through`。

### Task 25: 文档 / 工作台 / 发布顺序

**Files:** provider READMEs、`docs/instrument-detail/tabs.md`、`apps/dsh-invest-workbench/cordis.patch.yml` + package.json、`scripts/e2e.mjs`、`e2e/README.md`、`docs/architecture/25-detail-datasets.md`（如需要）。

- [ ] 登记新包（cnindex）到 workbench 与 e2e；`pnpm run release:order` + `release:test` 通过。
- [ ] README 写清每个 tab 的 dataset、TTL、回退顺序、已知不覆盖（KOSPI/Nikkei 无 K 线）。
- [ ] 提交 `docs(detail): document tab datasets and release wiring`。

### Task 26: 观测与清理

**Files:** provider warn/telemetry、market diagnostics、删除旧 `constituents-tab.tsx` 残留。

- [ ] 检查：新 dataset 失败只 warn、不刷屏；无 `console.*`；缓存上限（单条 256 KiB / 整表 2 MiB）；旧 tab 文件/样式无死代码。
- [ ] 运行相关包 check:all；提交 `chore(detail): tidy tab datasets and diagnostics`。

---

## 执行顺序与门禁

1. **Task 0 必须先做**：`xlsx` 依赖需要用户明确批准；不批准则 Task 5/16 降级，其余照做。
2. **Task 1 → 2 → 3** 是地基，顺序不可换；Task 1 是核心改动，先单独提交、单独验证。
3. Phase 1（4-9）先于 Phase 2/3：成分 tab 的多来源 hook 是其余 tab 的模板。
4. Phase 4（19-22）依赖 Task 1 的二进制？不，19 只需要 eastmoney `push2his`，可与 Phase 1 并行；但 20/21 依赖 19 的 venue 与 3 的注册表。
5. Phase 5 最后；e2e 必须在所有 host 半改动完成后跑一次（需要重启 DSH）。

**每个 Task 的验收**：自己的测试绿 + 包内 `check:all` 绿 + 真实页面截图（涉及 UI 时）。**不跑全仓测试**。

---

## 自检

- **Spec 覆盖**：3/4/5 每一行都在「覆盖矩阵」里有 Task；未覆盖的只有「资讯外链」和「THS 条件未通过」——都在文档里写明。
- **类型一致性**：`ConstituentRow` 在 Task 5/9 定义一次，provider/tab 共用；`DetailTabSpec` 在 Task 3 定义，后续只引用；`EgressPort.bytes` 只在 Task 1 定义。
- **Review Focus 测试**：1→Task 21；2→Task 4/9/22；3→Task 19/20；4→Task 2/9/22；5→Task 5/6。
- **比例**：本计划是任务边界与接口，不是实现抄写；每个代码步骤只给签名/端点/断言。

## 完成定义

- 行情页上**指数、个股、ETF、板块、全球资产**点击都有落点；不支持的资产是 quote-only，不是空白。
- 指数成分至少有 **2 个独立来源**可用（东财 + 中证/国证/新浪之一），失败可回退；权重在有来源时显示。
- 个股/ETF/指数各至少有 3 个新 tab 可用，全部有 loading/empty/error/retry 文本。
- 指数与板块 K 线走 `push2his`，不再依赖腾讯 WAF 受限端点。
- 新包/依赖已按仓库规则登记；`release:order`/`release:test` 通过。
- e2e 覆盖 5 类落点，截图人工看过。
