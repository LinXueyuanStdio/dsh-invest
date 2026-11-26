# 盘口 tab + header ticker 迁移 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 盘口 tab 只订 `orderbook`（激活时），header 改订 `ticker`，并删除 detail 的 depth 分支。

**Architecture:** 两条互相独立的订阅：tab 用 `useDataNeed({kind:'orderbook'})`（组件挂载即激活），header 用 `useDataNeed({kind:'ticker'})` 并把投影放进 `DetailContext.quote`。`DetailSection` 收敛为 news/announcements/profile；`DepthSnapshot` 留在 orderbook 载荷上。腾讯/东财的 ticker 通道已在工作区落地（ticker 5s、orderbook 3s、分开 connKey）。

**Tech Stack:** TypeScript、React 18、Cordis/DSH 插件、Vitest + jsdom、pnpm workspace。

**Spec:** [2026-11-26-orderbook-tab-design.md](../specs/2026-11-26-orderbook-tab-design.md)

## Global Constraints

- 不考虑兼容：depth 的客户端/宿主分支直接删除，不做旧宿主回退。
- 只跑任务列出的测试文件；不要跑全量测试。
- 只 `git add` 本任务列出的路径；工作区里 quote plane 的未提交改动不碰。
- 注释中文、精简；UI 文案不写实现说明。
- `baseVolume` 统一成「股/份 / 基础资产量」；缺字段不补 0。
- A 股 ticker/orderbook 分开连接；ticker 5s，orderbook 3s，行情不动 60s。

## Review Focus

1. header 在 ticker 未就绪/`not-covered` 时必须退回 `quoteHint`，不能空白或报错条。
2. 盘口 tab 切走/隐藏必须退订；隐藏实例不能继续轮询。
3. 永续 `binance:linear-usdt:BTCUSDT` 的 family/contract 来自 ticker 前缀，不能落 spot。
4. `core:depth` 的持久化 tab 仍命中；tab id 不变。
5. 无 mux 时盘口不能永久转圈（至少 10s 后显示可重试的失败）。

---

### Task 1: ticker need 与 header 报价投影

**Files:**
- Modify: `packages/dsh-invest/src/client/mux/needs.ts`
- Create: `packages/dsh-invest/src/client/instrument/quote.ts`
- Modify: `packages/dsh-invest/src/client/instrument/types.ts`
- Test: `packages/dsh-invest/tests/client/mux/needs.spec.ts`
- Test: `packages/dsh-invest/tests/client/instrument-quote.spec.ts`（新建）

**Interfaces:**
- Produces:
  - `Need` 增加 `{ kind:'ticker'; venue; symbol; family?; contract? }`。
  - `detailQuoteOf(ticker: StreamTicker | undefined, hint?: QuoteHint): DetailQuote | undefined`。
  - `DetailQuote { price?; changePct?; change?; prevClose?; open?; high?; low?; volume?; amount?; asOf? }`。
  - `DetailContext.quote?: DetailQuote`。

- [ ] **Step 1: 写失败测试**

`needs.spec.ts` 加：ticker need → `{kind:'ticker', key:{venue:'tencent',symbol:'600519',timeframe:'1m'}}`；帧 `{last:10,timestamp:9}` 的 `asOf` 为 9。
`instrument-quote.spec.ts` 覆盖：ticker 全字段投影；只有 hint 时 price/changePct 来自 hint；`prevClose+last` 推出 `change`；空输入 undefined。

- [ ] **Step 2: 跑测试确认失败**

```bash
pnpm --filter dsh-invest exec vitest run tests/client/mux/needs.spec.ts tests/client/instrument-quote.spec.ts
```

- [ ] **Step 3: 实现**

`wireNeedOf` 的 ticker 分支、`asOfOf` 读 `payload.timestamp`；`quote.ts` 的 `detailQuoteOf`；`types.ts` 的 `DetailQuote` 与 `DetailContext.quote?`。

- [ ] **Step 4: 跑测试确认通过**

```bash
pnpm --filter dsh-invest exec vitest run tests/client/mux/needs.spec.ts tests/client/instrument-quote.spec.ts
```

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/client/mux/needs.ts packages/dsh-invest/src/client/instrument/quote.ts packages/dsh-invest/src/client/instrument/types.ts packages/dsh-invest/tests/client/mux/needs.spec.ts packages/dsh-invest/tests/client/instrument-quote.spec.ts
git commit -m "feat(detail): add ticker need and quote projection"
```

---

### Task 2: header 订 ticker

**Files:**
- Modify: `packages/dsh-invest/src/client/instrument/instance.tsx`
- Modify: `packages/dsh-invest/src/client/instrument/builtin/layout.tsx`
- Modify: `packages/dsh-invest/src/client/instrument/market.ts`（导出 `marketOfTicker`）
- Test: `packages/dsh-invest/tests/client/instrument-builtin.spec.tsx`
- Test: `packages/dsh-invest/tests/client/instrument-instance.spec.tsx`

**Interfaces:**
- Consumes: Task 1 的 `DetailQuote` / `detailQuoteOf`；`marketOfTicker(ticker)`。
- Produces: `std::View` 把 `ctx.quote` 传给 header/facts；`StandardLayout` 的 facts 从 `ctx.quote` 读。

- [ ] **Step 1: 写失败测试**

builtin：`context({ quote: { price: 101, changePct: 2, open: 99, high: 102, low: 98, prevClose: 99, volume: 1000, amount: 2000 } })` 渲染 `StandardLayout`，断言 `instrument-detail-price` 含 `101.00` / `+2.00%`，facts 含 `99.00/102.00/98.00/99.00`。
instance：`View` 的 header quote 在 `quoteHint` + ticker 帧到达后显示 ticker 价格（用 installed NeedBus + fake transport）。

- [ ] **Step 2: 跑测试确认失败**

```bash
pnpm --filter dsh-invest exec vitest run tests/client/instrument-builtin.spec.tsx tests/client/instrument-instance.spec.tsx
```

- [ ] **Step 3: 实现**

`View` 里 `useDataNeed<StreamTicker>`（`parseDetailSymbol` + `marketOfTicker` + `target.market` 兜底），`detailQuoteOf` 后放进 ctx；`priceNode` 用 quote；layout facts 用 quote。

- [ ] **Step 4: 跑测试确认通过**

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/client/instrument/instance.tsx packages/dsh-invest/src/client/instrument/builtin/layout.tsx packages/dsh-invest/src/client/instrument/market.ts packages/dsh-invest/tests/client/instrument-builtin.spec.tsx packages/dsh-invest/tests/client/instrument-instance.spec.tsx
git commit -m "feat(detail): feed header quote from ticker"
```

---

### Task 3: 盘口 tab 换 BookBody

**Files:**
- Modify: `packages/dsh-invest/src/client/detail-section-body.tsx`
- Modify: `packages/dsh-invest/src/client/instrument/builtin/tabs.tsx`
- Test: `packages/dsh-invest/tests/client/instrument-builtin.spec.tsx`（新增 book 用例）

**Interfaces:**
- Consumes: `useDataNeed<DepthSnapshot>({kind:'orderbook', ...}, {active})`。
- Produces: `BookBody({ ctx })`；`DetailSectionBody` 只处理 news/announcements/profile。

- [ ] **Step 1: 写失败测试**

安装 fake NeedBus/transport；render `BookBody`：
- 帧 `{bids:[{price:9.99,volume:800}],asks:[{price:10.01,volume:300}],asOf:1}` → `stock-detail-bid-1`/`ask-1` 有价；`stock-detail-last` 不存在；买一/卖一/价差可见。
- unmount → transport 的 `stop` 被调用（激活时订阅）。
- 空态/错误态文案 + 重试。

- [ ] **Step 2: 跑测试确认失败**

```bash
pnpm --filter dsh-invest exec vitest run tests/client/instrument-builtin.spec.tsx
```

- [ ] **Step 3: 实现**

`detail-section-body.tsx` 删 `DepthBody`/`depthOf`，加 `BookBody`；`tabs.tsx` 的 `core:depth` 渲染 `createElement(BookBody,{ctx})`。

- [ ] **Step 4: 跑测试确认通过**

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/client/detail-section-body.tsx packages/dsh-invest/src/client/instrument/builtin/tabs.tsx packages/dsh-invest/tests/client/instrument-builtin.spec.tsx
git commit -m "feat(detail): render order book only in depth tab"
```

---

### Task 4: 删除 depth 契约与分支

**Files:**
- Modify: `packages/dsh-invest/src/shared/detail.ts`
- Modify: `packages/dsh-invest/src/client/detail-model.ts`
- Modify: `packages/dsh-invest/src/client/detail-api.ts`
- Modify: `packages/dsh-invest/src/client/instrument/controller.ts`
- Modify: `packages/dsh-invest/src/client/mux/port.ts`
- Modify: `packages/dsh-invest/src/host/detail/{routes,service,actions,selection}.ts`
- Modify: `packages/dsh-invest/src/host/mux/kinds/detail.ts`
- Test: `packages/dsh-invest/tests/client/instrument-controller.spec.ts`
- Test: `packages/dsh-invest/tests/client/mux/detail-port.spec.ts`
- Test: `packages/dsh-invest/tests/host/detail/*`（相关）

**Interfaces:**
- Produces: `DETAIL_SECTIONS = ['news','announcements','profile']`；`DetailApi` 无 `depth`；controller 不订 orderbook、不读 HTTP depth；mux detail 端口只有 dataset 映射。

- [ ] **Step 1: 写失败测试**

controller：`book`/`api.depth` 从不被调用；切到资讯再回盘口不会产生 depth 请求。
detail-port：`news` 映射到 dataset；`depth` 不再被接受（类型层删除，测试改为只覆盖三个 section）。
host：`GET /detail/.../depth` 404 未知 section；`detail.read depth` bad-args。

- [ ] **Step 2: 跑测试确认失败**

```bash
pnpm --filter dsh-invest exec vitest run tests/client/instrument-controller.spec.ts tests/client/mux/detail-port.spec.ts tests/host/detail routes.spec.ts actions.spec.ts detail.spec.ts
```

（按实际文件拆成多条命令。）

- [ ] **Step 3: 实现删除**

按 Spec §5.5 逐文件删；`sectionOfTab('core:depth')` 返回 undefined。

- [ ] **Step 4: 跑测试确认通过 + typecheck**

```bash
pnpm --filter dsh-invest exec vitest run tests/client/instrument-controller.spec.ts tests/client/mux/detail-port.spec.ts
pnpm --filter dsh-invest typecheck
```

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/shared/detail.ts packages/dsh-invest/src/client/detail-model.ts packages/dsh-invest/src/client/detail-api.ts packages/dsh-invest/src/client/instrument/controller.ts packages/dsh-invest/src/client/mux/port.ts packages/dsh-invest/src/host/detail packages/dsh-invest/src/host/mux/kinds/detail.ts packages/dsh-invest/tests/...
git commit -m "refactor(detail): remove the depth section"
```

---

### Task 5: provider 收尾、e2e 与文档

**Files:**
- Modify: `integrations/dsh-invest-provider-binance/src/host/market-stream.ts`（删掉不存在的 `x` 字段映射）
- Modify: `e2e/stock-detail/13-binance.spec.ts`
- Modify: `docs/architecture/{29-realtime-topology,30-market-channel-coverage,06-plugin-contract,23-stock-market-migration}.md`
- Modify: `packages/dsh-invest/CHANGELOG.md`
- Test: provider 的 orderbook-stream/market-stream/stream 测试；e2e story（可选）

- [ ] **Step 1: 修 provider 测试期望**

Binance `@ticker` 没有 `x`；删掉该映射与测试断言；ticker payload 只带 `o/h/l`。

- [ ] **Step 2: e2e**

`13-binance` 删 `stock-detail-last` 断言；断言 header 价格出现、盘口五档仍在。`14-ccxt` 保持档位断言。

- [ ] **Step 3: 文档**

29 §3/§6.3：detail 只剩三个 section；盘口走 orderbook，header 走 ticker。
30 表：腾讯/东财增加 ticker（轮询）；`orderbook` 仍按 venue 说明。
06：`DetailSection` 列表去掉 depth。
23 §2：盘口改走 market orderbook，header 走 ticker。
CHANGELOG：Breaking（DetailSection 少一项）、A 股 ticker、盘口 tab 只画档位、深度分支删除。

- [ ] **Step 4: 验证**

```bash
pnpm --filter dsh-invest-provider-binance exec vitest run tests/market-stream.spec.ts
pnpm --filter dsh-invest-provider-tencent-finance exec vitest run tests/orderbook-stream.spec.ts tests/index.spec.ts
pnpm --filter dsh-invest-provider-eastmoney exec vitest run tests/orderbook-stream.spec.ts tests/index.spec.ts
pnpm --filter dsh-invest typecheck
```

- [ ] **Step 5: 提交**

按路径。

## 不在本计划内

- 长桥 family 按 venue 解析（长桥 ticker/orderbook 仍 not-covered）。
- 腾讯 5/1 场内基金的 ticker。
- `quotes` / quote plane 的未提交改动。
