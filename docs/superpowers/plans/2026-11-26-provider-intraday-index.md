# 分钟级行情 provider 引入 · 总索引

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 按顺序把 8 个分钟级行情 provider / 补口落到 `integrations/`，每个都以 `pnpm --filter <pkg> run check:all` 收口。

**Architecture:** 每个 provider 一个包（东财与 Tushare 是扩口，不新建包），统一形状是
`VenueManifest` 的 `history` 切面；Futu 额外需要核心的 `SocketPort`。所有 plan 共享同一份
契约（一页规则、时间戳、错误分类、caps 不撒谎）。

**Tech Stack:** TypeScript / esbuild / vitest / Cordis 插件面、`dsh-invest` 的 manifest 契约。

**Spec:** [2026-11-26-intraday-provider-coverage-design.md](../specs/2026-11-26-intraday-provider-coverage-design.md)

## Global Constraints

- 包内**不许**有运行期 `dependencies`；`dsh-invest` 只做 `peerDependencies`（`workspace:^`）。
- 出站只走 `EgressPort`；Futu 例外，走本索引第 8 个 plan 新增的 `SocketPort`。
- 值导入只允许 `dsh-invest/identity` 与 `dsh-invest/testing`，其余 `import type`。
- `caps` 是注册期数据：不读设置、不联网探测；兑现不了的周期不写。
- 一页规则：升序 → 去重（留最后）→ 裁 `[from,to]` → 多于 `limit` 留尾部。
- 日线 `eventTime` 是交易日 `00:00 UTC`；分钟是交易所本地开盘 → epoch ms（带 DST）。
- 测试只跑本包：`pnpm --filter <pkg> exec vitest run tests/<file>.spec.ts`；不跑全量。
- 直接在本仓库 `main` 提交；只 `git add` 自己改的文件，别动别人的 WIP。
- 界面/README 文案不写实现解释，只写能力、门槛与限制。

## 执行顺序

| # | Plan | 类型 | 零 key | 依赖 |
|---|---|---|---|---|
| 1 | [provider-yahoo](2026-11-26-provider-yahoo.md) | 新包 | ✅ | — |
| 2 | [eastmoney-intraday](2026-11-26-eastmoney-intraday.md) | 扩口 | ✅ | — |
| 3 | [tushare-minutes](2026-11-26-tushare-minutes.md) | 扩口 | ❌ 分钟权限 | — |
| 4 | [provider-polygon](2026-11-26-provider-polygon.md) | 新包 | ❌ key | 限流闸（本 plan 内建） |
| 5 | [provider-twelvedata](2026-11-26-provider-twelvedata.md) | 新包 | ❌ key | 限流闸（本 plan 内建） |
| 6 | [provider-alpaca](2026-11-26-provider-alpaca.md) | 新包 | ❌ key | — |
| 7 | [provider-tiingo](2026-11-26-provider-tiingo.md) | 新包 | ❌ key | 限流闸（本 plan 内建） |
| 8 | [provider-futu](2026-11-26-provider-futu.md) | 新包 + 核心 `SocketPort` | ❌ 本地网关 | §8 Task 1 的决策 |

顺序的理由：先把零 key 铺满（1–2），再补 A 股长历史（3），然后按额度从宽到窄接 keyed（4–7），
最后做唯一会动核心契约的 Futu（8）。前 7 个互不依赖，可以按可用时间换序；**8 不能提前**。

## 每个 plan 的收口判据（Definition of Done）

- [ ] `pnpm --filter <pkg> run check:all` 绿（build / typecheck / node --check / verify:pack / test）。
- [ ] `tests/conformance.spec.ts` 用 `describeVenue` 过一遍（新包必做）。
- [ ] 根 `package.json` 的 `build:all` 与 `check:all` **两条**都加了包名。
- [ ] workbench 的 `dependencies` 与 `cordis.patch.yml` **两边**都有这一行。
- [ ] `packages/dsh-invest` 的 `PROVIDER_CATALOG` 有这一行（workbench `verify.mjs` 会查）。
- [ ] `scripts/e2e.mjs` 的 provider 常量加了目录；需要 key 的故事标 manual。
- [ ] README 写清：市场、周期、单页上限、历史深度、所需权限/凭据名。
- [ ] 真实 e2e：零 key 的故事自动跑；需要 key/网关的标 `manual`。

## 进度

- [x] 1 Yahoo
- [x] 2 东财补口（主体由并发 agent 的 41fa93ba 落地，指数/板块 1m 由 e2196ce5 补上）
- [x] 3 Tushare 分钟
- [x] 4 Polygon
- [x] 5 Twelve Data
- [x] 6 Alpaca
- [x] 7 Tiingo
- [ ] 8 Futu

## Review Focus（跨 plan）

- **窗口外的 bar**：上游会返回整段历史（东财 kline、Polygon、Yahoo 日线），不裁窗口会在
  图上留下洞。
- **日线零点**：Yahoo/Twelve Data 的日线落在交易所开盘时刻，直接当 `eventTime` 会让
  「上一个交易日」判断错一天。
- **空页被当成失败**：上市前 / 长假 / 超出保留期必须 `{ bars: [] }`。
- **限流被折成 5xx**：免费档 429 必须 `rate-limited`，否则卡片 5s 一次重试直到封 IP。
- **caps 多写一档**：用户点了就报错的档位比没有这一档更糟。
