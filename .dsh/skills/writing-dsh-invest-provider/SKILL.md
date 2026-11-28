---
name: writing-dsh-invest-provider
description: 'Use when adding, changing, or reviewing a dsh-invest plugin in this repo — a venue/data source (K-line history, catalog, lake, quote facet, stream channels), a detail-only feed (news/announcements/profile), a dataset or scene binding (rankings, fund flow, market-page cards), an execution/broker adapter, a provider config or credential surface, an agent action, a client-half page/panel/chart contribution/instrument-detail tab, or an indicator/backtest engine — and when diagnosing one that is installed but shows nothing. Triggers: 数据源插件, provider, venue, VenueManifest, history facet, catalog facet, quote facet, 批量报价, orderbook, 盘口, detail 切面, depth, stream 切面, dataset, provideDatasets, scene, 场景, provideSceneBinding, providerConfig, 凭据, 执行器, adapter, K线, K-line, 图表只有一根 K 线, 回溯分页, empty page 502, 拉不到历史, 图表没数据, 搜不到标的, 自选没有价格, 详情页 tab, 图表贡献, 自选列, 一级页面, 执行会话页签, executor tab, 指标引擎, new exchange, 接入行情.'
---

# 写一个 dsh-invest 插件

核心是**微内核**：只认识契约与空表。你写的包把外部世界翻译成它认识的形状 ——
**venue manifest**（行情/详情/推送/批量报价/执行/湖）、**dataset**（命名 JSON 数据）、
**场景自荐**（向应用插件声明的槽位供数）、**配置与凭据**、**动作**；
浏览器半边则往**工作台 / 图表 / 自选 / 导航 / 标的详情页**里加东西。

这个技能是**路由 + 契约地图 + 分诊 + 检查清单**，不是 API 参考。
签名一律以 `packages/dsh-invest/src/index.ts` 的导出为准（见
[`00-map.md`](./references/00-map.md) §9）。

## 先读（两页，十分钟）

1. [`references/00-map.md`](./references/00-map.md) —— 有哪些面、每个面的契约在哪一行、
   十处「代码就是这样但没人写下来」的非对称。
2. [`references/01-decide.md`](./references/01-decide.md) —— 你的需求该落到哪个面，
   以及**不该用哪个面**（大多数返工是选错了面）。

**从零建包**：直接抄 [`templates/provider/`](./templates/provider/)（一个能通过
`check:all` 的最小包），改 5 处占位符即可跑起来 —— 见
[`templates/README.md`](./templates/README.md)。

## 路由表

| 我要做的事 | 读 |
|---|---|
| 包骨架、tsconfig、构建自检、三处注册（root / workbench / CI） | [`02-package.md`](./references/02-package.md) |
| 写 manifest：字段、8 个切面、caps、校验规则全集 | [`03-venue.md`](./references/03-venue.md) |
| 行情数据路径：分页、时间戳、空页、错误映射、catalog、湖 | [`04-bars.md`](./references/04-bars.md) |
| 详情（资讯/公告/简况）、**批量报价**、24h 快照、推送流（含盘口与私有流） | [`05-detail-quote-stream.md`](./references/05-detail-quote-stream.md) |
| 执行面：账户、下单、adapter、模拟/实盘 | [`06-execution.md`](./references/06-execution.md) |
| 榜单/资金流/任意 JSON 数据面；给行情页卡片供数（场景自荐） | [`07-dataset.md`](./references/07-dataset.md) |
| 让用户填 API Key 或配置；自己读写凭据 | [`08-config-credentials.md`](./references/08-config-credentials.md) |
| 给 agent / CLI 一个动作 | [`09-actions.md`](./references/09-actions.md) |
| 在界面里加东西：窗口/面板/图表接缝/自选列/一级页面/详情页 tab | [`10-client.md`](./references/10-client.md) |
| 在投资面板里打开一整页（带返回键、Esc 可退） | [`10-client.md`](./references/10-client.md) §10 页面栈 |
| 给执行会话加一个 tab（正文读会话快照，出现在 More 菜单） | [`10-client.md`](./references/10-client.md) §11 执行会话页签 |
| 在宿主插件页里出一行 / 一段（provider 详情页、bundle 配置区） | [`10-client.md`](./references/10-client.md) §12 + `client/provider-catalog.ts` |
| 指标引擎、回测引擎、风控规则 | [`11-engines.md`](./references/11-engines.md) |
| 测试、一致性套件、e2e、发布顺序 | [`12-testing.md`](./references/12-testing.md) |
| 「装了没反应 / 只有一根 K 线 / 搜不到 / 盘口空 / 自选没价」 | [`13-triage.md`](./references/13-triage.md) |
| 提交前逐条过 | [`checklists/README.md`](./references/checklists/README.md) |

## 十三条硬约束

1. **注册只有三张表**：`ctx.invest.provideVenue(s)`（venue 的切面是同一份 manifest）、
   `ctx.invest.provideDataset(s)`（命名 JSON 数据）、`ctx.invest.provideScene` /
   `provideSceneBinding`（应用声明槽位、provider 自荐供数）。没有第四张表，也别自己造一张。
2. **公开契约判据**：只有 `src/index.ts` 的导出与 `package.json` 的 `exports` 子路径算契约。
   不在那里的符号**不许出现在你的代码里** —— 历史上 `provideDetail`、
   `registerQuoteSource`、`detail.depth` 都这么被写进过文档，而它们都已不存在。
   少数核心类型确实没导出（`VenueDriver` / `BacktestEngine` / `EpochMs`），
   那时只能结构重述，并且文档里必须写明「没有公开导出」，见
   [`references/00-map.md`](./references/00-map.md) §9。
3. **值导入只有两个合法入口**：`dsh-invest/identity`（`marketKey` 等纯函数）与
   `dsh-invest/testing`（一致性套件）。其余一律 `import type`，否则产物里会有第二份核心。
4. **manifest 是契约，caps 是数据**：周期用契约写法、`pageSize` 是上游真实上限、
   `adjust`/`sections`/`channels`/`markets`/`methods` 不撒谎。caps 是**注册期**数据，
   不能看设置或探测结果；`quote.caps.batch` 是上游单次真实上限。
5. **数据面五条**：每页是紧邻 `to` 的那一页（取尾不取头）；**空页是合法页，不是 502**；
   日线时间戳是 `00:00 UTC`（所有市场）；出站只走 `EgressPort`；
   **批量报价未覆盖的 id 放 `missing`，不要为它抛整批错误**。
6. **推送只描述「怎么连」**：`stream.connect(init)` 返回驱动，重连/宽限/引用计数/扇出都在 Hub；
   一条帧必须带回核心分配的 `spec.key`；能不能退订看 `caps.unwatch` —— `false` 时 Hub
   不会调 `driver.unsubscribe`（两处都要说真话）。
   浏览器只有一条 `/dsh-invest/mux`，**不是你的**。
7. **执行面**：`adapter` 是必填（凭据、探针、账户卡都从它来；paper-only 切面豁免）；
   先落地意图再发单；未知状态要能对账；测试里永远不下真单。
8. **浏览器半**：静态 `inject` 只有 `['slots']`；其它服务动态 `ctx.inject` + 形状再证；
   每个注册都在 `ctx.effect` 里；二次挂载用 `entrySeated` 去重（失败开放）。
9. **secret 只有一条路**：`credentialStore` / `credentials`。值不进 manifest、不进日志、
   不进错误消息、不进界面、不进 `providerConfigs()` 的投影。读取顺序是
   **工作区 `.env` > 启动环境 > 全局凭据域**，写入永远落全局凭据域。
10. **能力探测用 `features.includes(...)`**，不比较版本号。表里没有的面（`quote`、
    `quotes`、`provideScene`…）用 `typeof` 探测。没有这个能力就少一个功能，
    不是整页起不来、更不是抛错。
11. **验证到「看得见图」**：`describeVenue` 一致性套件 → 包内 `check:all` → 真实 e2e，
    且 e2e 必须断言数据真的到了：`bars.length > 1`、`orderbook` 有档、`quote.rows.length > 0`。
    只断言 200 会放过「1 根 K 线」「空盘口」「自选一行价格都没有」。
12. **场景不是第二套 dataset**：dataset 是「一次命名读取」，scene 是「一个应用槽位 + 多个候选」。
    供卡片用 `provideSceneBinding`，不要给每张卡片造一个 dataset id。
13. **新增包只接官方公开接口**：发布方自己的、公开可访问的接口 —— 有文档的 API，或官网数据栏目
    直链、无鉴权、按日/按期发布的**静态数据文件**。不做网页抓取（解析 HTML 页面），
    也不用从网页/App 反向出来的无文档接口。判据只作用于**新增**包，老包原地不动；
    官方但不免费的（中债 datagate、上证所信息、深证信、交易所会员接口）算合规，先确认授权再开工。
    逐源复核见 `docs/superpowers/specs/2026-11-28-cn-macro-futures-misc-source-survey.md` §12。

## 一条经验

**空数组有两种含义**：代码不存在，或代码存在但这段区间没有交易日。把后者当错误，会毁掉
图表的回溯分页（2026-11-14 腾讯 688836 日线只剩 1 根的真实事故）。只有当你能**可靠**
区分时才报错（404、元数据空、`qt` 空）；否则空页就是空页。

同一原则在报价与盘口上换个形状：**「没有数据」和「不支持」要分开说**。`orderbook` 没档、
`quote` 没这只标的，都该是 `not-covered` / `missing`，不是 `upstream-error` ——
前者让界面回退，后者让界面一直重试。

## 完成前

```bash
# 1) 一致性套件先过（不用接宿主）
pnpm --filter dsh-invest-provider-<slug> exec vitest run tests/conformance.spec.ts

# 2) 包内整链：build → typecheck → node --check → verify:pack → test
pnpm --filter dsh-invest-provider-<slug> run check:all

# 3) 真实页面（host 半改动必须重启 DSH；只刷新页面不生效）
DSH_E2E_PATH=e2e/providers/<story> pnpm run e2e
```

发版顺序：`pnpm run release:order`（谁必须先上 registry）。详见
[`12-testing.md`](./references/12-testing.md)。
