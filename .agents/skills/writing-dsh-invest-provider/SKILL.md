---
name: writing-dsh-invest-provider
description: 创建、扩展、评审或排查 dsh-invest 行情源和数据集插件时使用。涵盖 create:provider、create:dataset、VenueManifest、交易切面、凭据、选源、D1–D9 验收、首页卡片和标的详情扩展。独立工作台应用用 writing-dsh-invest-app。
---

# 写一个 dsh-invest 插件

文中 `<skill_dir>` 指本技能所在目录（安装后通常是 `.agents/skills/writing-dsh-invest-provider/`）。

选择与需求匹配的公开契约。单独开发工作台页面且复用已有数据时，转到[应用技能](../writing-dsh-invest-app/SKILL.md)。改已有包时先追对应入口，跳过创建步骤。

## 创建行情源或数据集

从仓库根按[模板指南](../../../templates/README.md)选择一行。两种命令共用 `integrations/dsh-invest-provider-<slug>/` 命名空间，使用未占用的 slug。

| 目标 | 创建命令 | 验证初始输出 |
|---|---|---|
| 搜索标的、读取报价和 K 线 | `pnpm create:provider demo` | 在 `src/shared/manifest.ts` 找到示例来源。搜索 `DEMO:SAMPLE`，核对报价与多根日 K 线 |
| 发布指标、公告、统计序列 | `pnpm create:dataset macro` | 在 `src/host/dataset.ts` 找到 `macro:sample`。传 `{ "limit": 3 }`，核对月份、单位和三行数据，同时测试越界参数 |

以行情源为例，在仓库根运行以下命令。数据集示例将包名换成 `dsh-invest-provider-macro`。

```sh
pnpm install
pnpm --filter dsh-invest-provider-demo run check:all
dsh plugin --profile web add ./integrations/dsh-invest-provider-demo
```

选用已启用工作台的开发 profile，重启 DSH 并刷新。生成包默认私有，两种示例都使用离线数据。接入真实服务前核对[数据来源准入](references/01-decide.md)，替换示例数据、标识和测试期望，区分离线验证与真实供数证据。需要新增首页卡片、详情页或选源时按需读[宿主片段](references/examples/host/README.md)与[浏览器片段](references/examples/client/README.md)。

## 每个 provider 的交付检查

新建包同时规划[测试](references/08-testing.md)、[图标与 README](references/04-package.md#交付材料)。
修改已有包时，补受影响的行为测试，核对文档与图标是否仍准确。按[打包清单](references/10-checklists/08-packaging-and-verification.md)
记录测试命令和结果、图标预览、README 示例验证和实际包内容。未覆盖项写明原因。

## 涉及 dataset 或 scene 时必做

新增、修改、评审或排查 dataset、场景绑定及其业务页面时，先读
[全链路接入规范](references/02-provide-data/dataset-chain.md)，再按
[强制验收清单](references/10-checklists/06-dataset-and-config.md) §1–2 逐项记录证据。
从页面或模板进入也适用。开工前列出上游配额、dataset、scene、消费页面和各自负责人。
交付前核对主动限流、宿主 SQLite、选源、前端 IndexedDB 和页面恢复。核心接管的能力要验证，
不重复实现。未验证项写明阻塞原因，不得标为通过。

审查存量接口、排障或复测时读[验收实战](references/02-provide-data/dataset-acceptance.md)。
先用离线夹具定位故障层，按任务范围补联网和页面证据。批量验收按共享额度分组，分开统计实际出站、
复用、部分结果和冷却未发。修复后用原失败样本复测，同步受影响的验收记录。

## 两个大场景

| 场景 | 一句话 | 从这里进 |
|---|---|---|
| **提供数据** | 把上游的 K 线 / 报价 / 资讯 / 榜单 / 账户翻译成核心认识的切面、dataset 或场景自荐 | `<skill_dir>/references/02-provide-data/README.md` |
| **提供界面** | 往首页 tab / 卡片、详情页 tab、一级页面、页面栈、自选列、图表、执行会话里加东西 | `<skill_dir>/references/03-provide-ui/README.md` |

两者可以同时做（东财 = venue + dataset + 首页卡片 + 详情 tab），但**每个面各走各的注册表**。

`<skill_dir>/references/` 的编号就是阅读顺序：`00` 契约地图 → `01` 选面 → `02` 提供数据 / `03` 提供界面
→ `04`–`09` 支撑主题 → `10` 检查清单。

公开文档站按主题拆得更细：<https://docs.dsh-invest.com/>。本技能讲**怎么做与哪里会错**，
文档站讲字段、路由与页面清单；冲突时以已安装版本的类型声明与文档站为准。

## 先读（两页，十分钟）

1. `<skill_dir>/references/00-map.md` —— 有哪些面、每个面的公开契约是哪个
   入口、「代码就是这样但没人写下来」的非对称。
2. `<skill_dir>/references/01-decide.md` —— 需求该落到哪个面、
   **不该用哪个面**（大多数返工是选错）。

独立包使用与已安装核心匹配的 semver 范围，见[仓内与独立开发的区别](references/04-package.md)。

## 路由表

| 我要做的事 | 读 |
|---|---|
| 包骨架、tsconfig、构建自检、装进 DSH | `<skill_dir>/references/04-package.md` |
| **数据整体架构**：注册、路由、缓存、谁消费 | `<skill_dir>/references/02-provide-data/architecture.md` |
| manifest：字段、8 个切面、caps、校验全集 | `<skill_dir>/references/02-provide-data/venue-manifest.md` |
| K 线：分页、时间戳、空页、catalog、lake | `<skill_dir>/references/02-provide-data/bars.md` |
| 详情、批量报价、快照、推送（含盘口与私有流） | `<skill_dir>/references/02-provide-data/detail-quote-stream.md` |
| 榜单/资金流/任意 JSON；给首页卡片供数 | [全链路接入规范](references/02-provide-data/dataset-chain.md) → [dataset 契约](references/02-provide-data/datasets.md) |
| 应用声明的语义槽位（行情页卡片） | `<skill_dir>/references/02-provide-data/scenes.md` |
| 执行面：账户、下单、adapter、模拟/实盘 | `<skill_dir>/references/02-provide-data/execution.md` |
| 让用户填 API Key；自己读写凭据 | `<skill_dir>/references/05-config-credentials.md` |
| 给 agent / CLI 一个动作 | `<skill_dir>/references/06-actions.md` |
| **界面插入点位总表**、选点判据、取数入口 | `<skill_dir>/references/03-provide-ui/README.md` |
| 首页 tab / 卡片 / 热榜 / 整页替换 | `<skill_dir>/references/03-provide-ui/home.md` |
| 标的详情页 8 个插槽与模板 | `<skill_dir>/references/03-provide-ui/instrument-detail.md` |
| 一级页面、页面栈、打开详情 | `<skill_dir>/references/03-provide-ui/pages.md` |
| 工作台、自选、图表 16 接缝、执行会话页签、插件页 | `<skill_dir>/references/03-provide-ui/other-surfaces.md` |
| 界面里怎么取数（bars / quotes / dataset / 自己的路由） | `<skill_dir>/references/03-provide-ui/data-in-ui.md` |
| 指标引擎、回测引擎、风控规则 | `<skill_dir>/references/07-engines.md` |
| 测试、一致性套件、真实页面验收 | `<skill_dir>/references/08-testing.md` |
| 「装了没反应 / 只有一根 K 线 / 搜不到 / 盘口空 / 卡片不出现」 | `<skill_dir>/references/09-triage.md` |
| 提交前逐条过 | `<skill_dir>/references/10-checklists/README.md` |

## 十三条硬约束

1. **注册面就三张表**：`provideVenue(s)`（venue 的切面是同一份 manifest）、
   `provideDataset(s)`（命名 JSON）、`provideScene` / `provideSceneBinding`（应用声明槽位、
   provider 自荐）。首页卡片走**首页自己的** `investHomeCards`，不要混进来。
2. **公开契约判据**：只有 `dsh-invest` 包的 `exports` 子路径与它们的类型声明算契约。
   不在这里的符号**不许出现在你的代码里**；需要它时只能结构重述，并在文档里写明
   「没有公开导出」。
3. **值导入的边界**：host 半只有 `dsh-invest/identity` 与 `dsh-invest/testing` 可以值导入，
   其余一律 `import type`；`dsh-invest/client` 是浏览器半的**运行期外部模块**（`PageHeader`
   这类组件可值导入，但构建里必须标 external，不能把核心打两份）。
4. **manifest 是契约，caps 是数据**：周期字段同时接受契约 N+单位（`1h` / `1y`）与 Vela 写法（`60` / `Y`），注册时统一成 N+单位；没有固定允许清单，provider 在 caps 里声明自己能供哪些、`pageSize` 是上游
   真实上限、`adjust` / `sections` / `channels` / `markets` / `methods` 不撒谎。
   caps 是**注册期**数据，不能读设置；`quote.caps.batch` 是上游单次真实上限。
5. **数据面五条**：每页是紧邻 `to` 的那一页（取尾不取头）；**空页是合法页，不是错误**；
   日线时间戳是 `00:00 UTC`；出站只走 `EgressPort`；**批量报价未覆盖的目标放 `missing`**。
6. **推送只描述「怎么连」**：`stream.connect(init)` 返回驱动，重连/宽限/fanout 都在 Hub；
   一条帧必须带回核心分配的 `spec.key`；能不能退订看 `caps.unwatch`。浏览器只有一条
   `/dsh-invest/mux`，**不是你的**。
7. **执行面**：`adapter` 必填（凭据、探针、账户卡都从它来；paper-only 切面豁免）；
   先落地意图再发单；未知状态要能对账；测试里永远不下真单。
8. **浏览器半的注入纪律**：静态 `inject` 只有 `['slots']`；其它服务动态 `ctx.inject` +
   形状再证；每个注册都在 `ctx.effect` 里；`entrySeated` **只用于宿主 slots**，
   详情插槽 / 图表 / 执行页签各自靠「同 id 抛错」。
9. **secret 只有一条路**：`credentialStore` / `credentials`。值不进 manifest、日志、错误消息、
   界面，也不进 `providerConfigs()` 的投影。读取顺序是工作区 `.env` > 启动环境 > 全局凭据域，
   写入永远落全局凭据域。`q.credentials` 默认不填（`@deprecated`），别依赖。
10. **能力探测用 `features.includes(...)`**，不比较版本号。表里没有的面（`quotes`、
    `provideScene`、`providerConfigPanels`…）用 `typeof` 探测。没有这个能力就少一个功能，
    不是整页起不来。
11. **数据 ≠ 界面**：注册了数据不等于界面上出现。首页卡片要**两半**（host 元数据 + client
    组件）。前端业务数据统一订阅 scene，单源、动态首页卡片和宿主聚合的详情也要有匹配版本的绑定。
    各自的断点见 `<skill_dir>/references/02-provide-data/README.md` §3。
12. **按改动面验证**。venue 跑 `describeVenue`，dataset 和 scene 走 D1–D9，页面功能装入 profile，
    且验收必须断言真实数据（`bars.length > 1`、盘口有档、`quote.rows.length > 0`、卡片里有数）。
    只断言 200 会放过「1 根 K 线」「空盘口」「自选一行价格都没有」。
13. **新增 provider 要由数据所有者直接发布**。官网文件、接口、表单后端和发布页内的结构化数据均可。
    第三方转载抓取和逆向签名接口不接。付费或受限数据先确认授权，详见 [准入判据](references/01-decide.md)。

## 两条经验

**空数组有两种含义**：代码不存在，或这段区间没有交易日。把后者当错误，会毁掉图表的回溯
分页（2026-11-14 腾讯 688836 日线只剩 1 根的真实事故）。只有当你能**可靠**区分时才报错
（404、元数据空、返回体缺字段）；否则空页就是空页。

同一原则在报价与盘口上换个形状：**「没有数据」和「不支持」要分开说**。`orderbook` 没档、
`quote` 没这只标的，都该是 `not-covered` / `missing`，不是 `upstream-error` —— 前者让界面
回退，后者让界面一直重试。

## 完成前

```bash
# 1) 改动 venue 时验证一致性。dataset / scene 按强制清单跑对应的定向用例
pnpm exec vitest run tests/index.spec.ts tests/conformance.spec.ts

# 2) 在目标包内按改动执行。仓库内小改只跑相关用例
pnpm run build
pnpm run typecheck

# 3) 装进 profile，重启 DSH（host 半改动必须重启；只刷新页面不生效）
dsh plugin --profile web add .
```

有页面的改动在第 3 步之后打开真实页面，断言真实数据并截图。纯接口验证实际调用方与返回契约。截图的读法见
[验证说明](references/08-testing.md)。本仓库发版按 `release` 技能操作。独立包先按[打包清单](references/10-checklists/08-packaging-and-verification.md)检查实际分发内容。
