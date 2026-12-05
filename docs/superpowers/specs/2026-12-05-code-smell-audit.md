# 代码坏味道审计（2026-12-05）

Status: 只读调研（无代码改动）
日期: 2026-12-05
范围: `packages/**/src`、`integrations/**/src`、`apps/**/src`；测试单独一节
基线: `main` @ `a2fadc354`。扫描期间工作区有其它 agent 的未提交改动，体量数字以扫描时点为准。

## 0. 结论

1. **正确性有护栏，结构没有。** strict TS（`strict` + `noUncheckedIndexedAccess`）、24 万行
   测试、9 条 `tests/build` 静态门禁，把"行为对不对"守住了；但**全仓没有任何 lint、重复
   检测、死代码检测或依赖方向门禁**，于是复杂度与重复只能靠人眼。
2. **复杂度高度集中。** `apply` 3291 行、`WatchlistSurface` 2452、`createTradingRuntime` 1804、
   `createVelaController` 1697、`ChartPage` 1517、`handleLakeRoute` 1185。1186 个函数 ≥80 行，
   43 个文件 >1000 行，17 个 >2000 行。不是"长"本身，是**这些函数同时是唯一的装配点**：
   每加一个能力都往同一个函数里加一段，函数的边界变成了产品的边界。
3. **参照项目把答案做成了闭环，不是一条 lint。** deepseek-harness 用「带 ID 的规则目录 →
   脚本门禁 → 语法指纹 baseline（只减不增）」把每条能机器判定的规则钉住（`G.3`）。我们只有
   零散门禁，没有规则目录，也没有 baseline 机制。

## 1. 体检表

| 指标 | 数值 | 判读 |
|---|---|---|
| 核心包 `packages/dsh-invest/src` | 188,489 行 / 620 文件 | "微内核"在**协议知识**上大体成立，在**功能面**上已是单体 |
| 全仓源码（3,270 个 ts/tsx） | 约 45.5 万行（含生成的 2.8 万行） | 规模本身就是认知成本 |
| 最长函数 | `apply` 3291 行；158 个分支关键字；75 个 `catch` | 装配点即产品边界 |
| ≥80 行的函数 | 1,186 个 | 长函数是常态，不是例外 |
| >1000 / >2000 行的文件 | 43 / 17 | 单文件认知负担 |
| 重复（jscpd，60 tokens/6 lines） | 1,144 处；19,277 行（4.52%） | 中等，但集中在可收敛的地方 |
| `vitest.config.ts` | 83 份，其中 53 份逐字节相同（9 组） | 配置复制，不是有意为之 |
| `as unknown as` | 169 处 | 类型边界靠断言 |
| 顶层可变 `let` | 82 个（核心 `src`） | 页面级单例与"当前选中" |
| 裸 `throw new Error(` | 750 处（另有 87 个领域 Error 类、243 处 `readonly code`） | 分类与裸抛并行 |
| 被吞掉的 promise 失败 | 155 处 `.catch(() => {})/[]/null/undefined` | 失败不可观测 |
| 巨型 test body（≥200 行） | 80 个，最大 1250 行 | 一个用例失败要读一遍整段 |
| 死代码 | `host/providers` + `host/service` 665 行 + 自己的 spec | 文档已判退役，代码没删 |

复现方式见附录。

## 2. 坏味道清单（按修复收益排序）

> 这一节记录的是**扫描时点**的状态。S1 的四项已在 §6 落地，P0-1 与 P1-7 不再成立。

### P0-1 没有 lint / 重复 / 死代码 / 依赖方向门禁

- 全仓 `package.json` 里 **0** 个 `eslint` / `oxlint` / `biome` / `knip` / `jscpd` 依赖。
- 核心的 `check` 只做 `node --check lib/index.js && node --check lib/client.js`（语法检查）。
- `check:all` 的实际顺序是 build → typecheck → check → verify → verify:plugin → test；
  9 条 `tests/build` 门禁在最后的 `test` 里跑。它们守的是本仓特有的不变量
  （UI/样式/日志/i18n/包面/配置，见 [`08-engineering.md`](../../architecture/08-engineering.md):155-163），
  不覆盖通用代码坏味道。
- 后果：`no-floating-promises` / `no-misused-promises` 这类最值钱的 bug 类无人守；重复、
  死码、依赖方向只能靠评审记忆。参照项目恰好把这四项都做成了门禁（见 §3）。

### P0-2 上帝函数：装配点没有缝

| 函数 | 位置 | 行数 | 备注 |
|---|---|---|---|
| `apply` | `packages/dsh-invest/src/index.ts:2899` | 3291 | 158 个分支关键字、75 个 `catch` |
| `WatchlistSurface` | `packages/dsh-invest-watchlist/src/client/components/watchlist-surface.tsx:647` | 2452 | 34×useState / 23×useEffect |
| `createTradingRuntime` | `packages/dsh-invest/src/host/trading/runtime.ts:400` | 1804 | |
| `createVelaController` | `packages/dsh-invest/src/client/chart/vela-controller.ts:575` | 1697 | |
| `ChartPage` | `packages/dsh-invest/src/client/components/chart-page.tsx:531` | 1517 | 19×useState / 16×useEffect |
| `SymbolSearchPanel` | `packages/dsh-invest/src/client/components/symbol-search-panel.tsx:741` | 1452 | 24×useState / 30×useRef |
| `handleLakeRoute` | `packages/dsh-invest/src/host/lake/routes.ts:1267` | 1185 | 133 个分支关键字 |
| `TradingWorkspacePage` | `packages/dsh-invest/src/client/components/trading-workspace-page.tsx:181` | 910 | 22×useState |
| `handleTradingRoute` | `packages/dsh-invest/src/host/trading/routes.ts:133` | 852 | 17 个 `if (path === …)` |

判读：这些函数不是"可以再长一点"的问题，而是**每个新能力都必须改同一个函数**。`apply`
里已经出现"可后填的钩子"（`hubRemoval` / `datasetRemoval` / `sceneRemoval`）来解相互依赖的
构造环——这是装配点缺缝的直接症状。

### P0-3 路由分派是一串 if

`handleLakeRoute` 与 `handleTradingRoute` 都是"`if (route === '/x' && method)` → 做事 →
`sendJson` → `return true`"的线性链。每条路由重复 method 判定、错误分支与响应封装；
加一条路由要读 1000 行才能确定放在哪、会不会被前面的分支遮住。应换成路由表 + 小 guard，
至少让"方法/路径/鉴权/响应形状"只声明一次。

### P0-4 上帝组件

`watchlist-surface.tsx`（34×useState、23×useEffect、2452 行）与 `chart-page.tsx`
（19/16、1517 行）把数据获取、订阅、格式转换、布局、事件与弹窗都放在一个组件里。参照
项目对客户端组件有一整页规则（`defensive-patterns/client-components.md`），其中"状态从
注入到达""store 用法窄而显式""effect 不把渲染派生数据推给父级"都指向同一个方向：容器
与视图分开、每个订阅一个 hook。

### P1-5 核心的面：微内核名实之间

`dsh-invest-provider-*` 在核心 `src` 里出现 277 次，但几乎都在展示目录、文档链接与
skill 文案里——没有任何 value import，协议知识边界基本守住。两处例外（都是"同一事实两份表"）：

- `index.ts:651-657` 的 `EXECUTION_KIND_RULES` 手写 binance / longbridge / huatai；
- `host/trading/execution-kind.ts:27-53` 的 `kindOfMarket` 又写一份，其中
  `pluginId === 'longbridge' → 'hk'`。

新增一个交易所要改核心两处。这类"venue 语义"应来自 manifest，而不是核心的 switch。

### P1-6 重复：可收敛与不可收敛要分开

jscpd（60 tokens / 6 lines）找到 1,144 处克隆、4.52% 重复行。值得收敛的：

| 克隆 | 行数 | 判读 |
|---|---|---|
| `provider-ine/src/host/parse.ts` ↔ `provider-shfe/src/host/parse.ts` | 204 | 同一套期货接口的两个市场，应参数化 |
| `provider-sse` ↔ `provider-szse` 的 `*-paper.ts` | 135 + 64 | 沪深两所同构 |
| `eastmoney` / `sse` / `szse` / `tencent` 的 `legacy-holidays.ts` | 每对 73 | 节假日表应只有一份 |
| `binance` ↔ `ccxt` 的 `lake-types.ts` | 82 | 同一份 lake 契约 |
| `document/store.ts` ↔ `watchlist/store.ts` | 91 | 存储骨架重复 |
| `asset` ↔ `watchlist` 的 `services.ts` / `visibility.ts` | 90 / 69 | 应用包骨架重复 |
| 53 份逐字节相同的 `vitest.config.ts` | — | 应共享 preset |

不应一刀切收敛的：per-provider 的协议文本、双语字典、payload 校验的逐字段形状（jscpd
在 `session-format` 的 payload 文件里报了很多，那是"每种消息一条"的合理重复）。

### P1-7 死代码

`host/providers/**` + `host/service/market-data.ts` 共 665 行，`src/index.ts` 既不 import 也不
挂路由，只有自己的 spec 在用。`docs/architecture/05-data.md:50-53` 已经写明"不在线上数据面上"。
文档承认不等于成本消失：每个读核心的人都要先证明它死了。要么删（连同 spec），要么在文件
头写死"仅测试夹具，不得新增"。

### P1-8 依赖方向没有门禁

- `shared/invest/manifest.ts:21-22`：共享契约 `import type { ExecutorScope, TradingExecutor }
  from '../../host/trading/executors.ts'` —— **shared 反向依赖 host 实现类型**，并形成一个
  11 文件的 type-level 环（`shared/sources.ts`、`host/feed/*`、`host/trading/*`）。
- 4 个 runtime 2-cycle：`schedule/shared/{schedule,constants}`、binance `{usdm,archive}`、
  ccxt `{lake,venue}`、tencent `{ticks-dataset,datasets}`。
- 现状没有任何脚本拦这类边；`AGENTS.md` 只写了"核心不 import provider"一条。

### P1-9 模块级可变单例 82 个

其中大部分是**晚绑定服务面**（`installMuxMarketPort`、`ctx.inject` 回调里填的 `face`），
有存在理由。但 `client/session.ts` 的 `currentSessionId` / `currentWorkspace` /
`currentLocale`、`invest/current.ts` 的 `current`、`shell.ts` 的 `currentShell`，正是
deepseek-harness 明令拒绝的"全局当前选中"形状
（`docs/defensive-patterns/general.md:87`、`:104`）。风险是多实例互相覆盖、卸载不回零、
测试顺序耦合。

### P1-10 错误处理两套并行

750 处裸 `throw new Error('中文句子')`，另有一套按域长出来的 Error 类（87 个，243 处
`readonly code`）；两套并行，跨边界时调用方仍常常只能匹配 message。另有 155 处把
promise 失败吞成空值，被吞的失败在日志里也看不到。参照项目的
`verify-empty-catch` 要求空 catch **写明丢弃理由**（`scripts/verify-empty-catch.ts:16`），
并把 `no-floating-promises` 设为 error。

### P1-11 类型边界靠断言

169 处 `as unknown as`。最集中的是 `client/mux/port.ts:185-277`：12 处把 WS payload 直接
cast 成 `OHLCV` / `DepthSnapshot` / `StreamOrder`……。同一仓库的另一半（`client/services.ts`）
对晚到服务逐字段再证形状——**两套信任模型**。流边界要么校验，要么在类型上承认它是
`unknown` 并只在一处收窄。

### P2-12 测试体

80 个 test body ≥200 行，最大 1250 行（`tests/host/lake/scheduler.spec.ts:152`）。测试是
资产，但一个 1250 行的用例失败时，定位成本等于重读整段；拆成"一个行为一个用例"还能
让失败名字自带诊断信息。

### P2-13 手抄清单与陈旧注释

`client/provider-catalog.ts` 硬编码 54 条 provider 展示元数据，注释写"45 个数据源"——
数字已经漂了。新增 provider 必须改核心客户端。分类文案确实需要人工，但"有哪些包"
应能从注册面/清单推导，至少让数字与清单由同一个源生成。

### P2-14 生成物缺生成路径

`seed.generated.ts` 合计约 2.8 万行（yahoo 15,120、longbridge 9,893、tencent 2,827），
README 写"更新时重新生成"，但生成脚本不在仓库。数据本身合理，缺的是可复现的生成入口。

## 3. references/deepseek-harness 怎么处理（版本与出处）

版本：`references/deepseek-harness` 的 `package.json` 为 `0.2.3-alpha.3`，commit `841f76d3c5`。
以下引用都按"路径:行 + 逐字原文"给出，避免把它的**声称**当成**实现**。

### 3.1 规则目录：写代码前读，评审引用 ID

- `docs/core-guidelines/`：像 C++ Core Guidelines 一样给规则稳定 ID，每条必须有
  `Reason` 与 `Enforcement`。`README.md:33` 的要求是逐字的：`Before you finish a change,
  review the code it adds or modifies against every rule in these guidelines.`
- 核心机制是 **G.3**（`docs/core-guidelines/general.md:120`）：
  `## G.3: Add a gate with every new rule that a script can check`。它要求"能被脚本判定的规则
  必须加门禁"，并记录现存违规清单；`:141` 的例子：
  `verify-no-unknown-casts` rejects a direct assertion to `unknown` that
  `scripts/no-unknown-casts.baseline.json` does not record.
  `:157` 说明语法类门禁建在 `scripts/baseline-inventory.ts` 上，按"文件 + 语法指纹"记录，
  `--prune` 清掉已不匹配的条目。
- `docs/defensive-patterns/`：按工件分页的**真实 bug 类**（包面、API、客户端组件、会话、
  通用）。`README.md:9` 归纳为五条习惯，其中 `:12`：
  `- **Keep one source of truth.** One read path for a piece of data, one home for a fact, one owner for shared state.`
  `general.md:87` `## A new active/current singleton is refused`、`:104`
  `## Shared state has one owner` —— 正好对应本仓 §P1-9 的 `current*` 字段。

### 3.2 机器门禁：lint + 重复 + 架构

- **oxlint type-aware**（`.oxlintrc.json`）：
  - `:85` `"typescript/no-explicit-any": "error", // Every intentional any needs a narrow suppression with rationale.`
  - `:88-89` `// Lost promises in the agent loop are the repository's highest-value linted bug class.` /
    `"typescript/no-floating-promises": "error",`
  - `:247` `"sonarjs/no-identical-functions": "error"`（同段还有 `no-duplicated-branches`）
  - `:311` `@stylistic/max-len` 140。
- **重复**：`.jscpd.json:2-3` `"minTokens": 60` / `"minLines": 6`，`:12` `"exitCode": 1`，
  包脚本 `duplication = jscpd --config .jscpd.json packages scripts`。
- **规模**：`scripts/` 下有 91 个 `verify-*.ts`，`scripts/run-gates.ts` 注册 127 条 gate
  （`:2` `Run local and CI quality gates with bounded in-process scheduling.`），4 个
  `*.baseline.json`。
- **架构方向**：`scripts/verify-package-dependencies.ts` 校验依赖声明；
  `scripts/verify-client-domain-graph.ts:2-6` 定义目录分层：domain 只能 import `contract/`，
  **domain 之间不许互相 import**，只有 `apply.ts`/`index.ts` 这个 assembly 点可以跨域。
  这是本仓 §P1-8 完全缺失的一类门禁。

### 3.3 文档自身的坏味道

`docs/AGENTS.md:62` 有 `## The slop checklist`，`:66` 第一条是
`- Duplicated rules: search a distinctive phrase; keep one home and link the rest.`；
同清单还点名"实现状态注解""手抄目录/测试清单""推理过程""段落墙""强调膨胀"。
再叠加 doc budgets（字数上限）与 `dsh-prose-standard`。也就是说：**文档里的重复与陈腐也被
当成坏味道**，而不是只审代码。

### 3.4 提交前与 CI

`lefthook.yml:47-50`：`pre-push` 只跑 `typecheck`；pre-commit 对 staged 文件跑
`run-oxlint.ts --fix`。完整矩阵在 CI。

### 3.5 我们缺的是闭环，不是工具

| 能力 | deepseek-harness | 本仓库 |
|---|---|---|
| 设计规则目录（带 ID） | `core-guidelines/` 5 篇 | 无，规则散在 AGENTS/架构篇 |
| bug 类清单 | `defensive-patterns/` 5 篇（另加 README） | 部分在 `08-engineering` §5 |
| type-aware lint | oxlint，几十条 error | 无 |
| 重复检测 | jscpd，CI 退出码 1 | 无 |
| 死代码 | knip + 门禁 | 无 |
| 依赖方向 | 3 条 verify | 无（只有一条文字约定） |
| 存量违规处理 | 语法指纹 baseline，只减不增 | 无 |
| 文档反模式 | slop checklist + budgets | 部分（架构文档写作约定） |

## 4. 建议顺序

### S1：先有刹车（不动结构，可独立合入）

1. 引入 oxlint（复用上面的规则子集），先只开 `no-floating-promises`、
   `no-misused-promises`、`no-unused-vars`、`no-explicit-any`；用 baseline 记录存量，
   挂进 `check:all`。
2. 引入 jscpd（同参数），先按当前 4.52% 设 baseline，CI 只拦新增。
3. 删 `host/providers` + `host/service` 及其 spec（文档已判定退役），或改成显式的测试夹具。
4. 加 `tests/build/import-boundaries.spec.ts`：client 不 import host、shared 不 import host、
   子插件不相对 import 核心、包内不出现新的 runtime 环。照
   `tests/build/provider-identity-parsing.spec.ts` 的写法（已有成功先例）。

### S2：拆装配点（行为不变，先搬后改）

5. 把 `apply` 按子系统拆成 `wireObservability` / `wireLake` / `wireTrading` / `wireQuotes` /
   `wireUI` 等函数；拆完 `apply` 应该只剩"建服务、按序接线、注册清理"。
6. `handleLakeRoute` / `handleTradingRoute` 换成路由表 + `method`/`auth`/`body` guard。
7. 拆 `styles.ts`（按面板/组件分文件，最后仍拼成一个字符串注入）与 `ChartPage` /
   `WatchlistSurface`（container / view / hooks）。

### S3：同一事实只留一处

8. `EXECUTION_KIND_RULES` 与 `kindOfMarket` 合一，交易所分支交给 manifest。
9. `shared/invest/manifest.ts` 不再 import host 类型；把执行器端口类型下沉到 shared 或独立
   contract 文件，消掉 11 文件 type cycle。
10. INE/SHFE、SSE/SZSE 的复制件抽成参数化实现；节假日表只留一份；`vitest.config.ts` 共享
    preset。

### S4：让新代码守规矩

11. 每修一类就加一条门禁（G.3 的做法），并把本次"成立"的条目写成带 ID 的短规则。
12. 评审时按规则 ID 引用；没有门禁的判断类规则留在 `08-engineering` 的反模式清单里。

## 5. 已经写在文档里的债（本报告不重复计）

| 债 | 出处 | 状态 |
|---|---|---|
| 标的身份串多套解析 | [`2026-12-05-instrument-identity-parsing-survey.md`](./2026-12-05-instrument-identity-parsing-survey.md) | 大部分已修；router/directory/lake 仍待 |
| storage domain 退役未落地（D-17） | [`15-cache-and-architecture.md`](../../architecture/15-cache-and-architecture.md) | 代码未撤 |
| 性能卡点（启动 6 MB、空帧重建） | [`2026-12-05-performance-bottlenecks-survey.md`](./2026-12-05-performance-bottlenecks-survey.md) | 部分已修 |
| M0 `host/providers` / `host/service` | [`05-data.md`](../../architecture/05-data.md):50-53 | 未删 |

## 6. 实施进展（2026-12-05）

S1（先有刹车）的四项已落地：

| 切片 | 内容 | 入口 |
|---|---|---|
| S1.1 | oxlint type-aware（`no-floating-promises` / `no-misused-promises` / `no-explicit-any` / `no-unused-vars`）+ 存量 baseline | `pnpm run lint`；清单 `scripts/lint-baseline.json`（282 类 / 297 处） |
| S1.2 | jscpd（60 tokens / 6 行）+ 重复行**上限** | `pnpm run duplication`；基线 `scripts/duplication-baseline.json`（19,312 行 / 1,147 处 / 4.53%；2026-12-05 推送时点） |
| S1.3 | 删除 M0 的 `host/providers/**` 与 `host/service/market-data.ts`（665 行）及其两个 spec | `shared/market/coverage.ts` 保留：仍被 `host/storage/records.ts`、`client/invest/types.ts` 引用 |
| S1.4 | 模块边界门禁：不跨包相对 import、client 不 import host、shared 不 import host（provider manifest 例外）、包内无新增运行期环 | `tests/build/import-boundaries.spec.ts` |

两条 gate 都进了根 `check:all` 的最前面（快、失败早）。lint 的存量按"文件 + 规则 + 行文本指纹"
记录，新增失败；duplication 记的是重复行**上限**，涨了失败、降了只提示（全局数字不适合要求
每个删除重复的提交都改基线）。
注意 `ci.yml` **刻意不跑源码卫生那一族**（该 workflow 顶部有理由）；这两条在本地、
发版链（`release.yml` 调根 `check:all`）与单独的 `.github/workflows/lint.yml` 上跑，
主 CI 的判据仍是构建 / 类型 / 行为。
lint 本轮只覆盖 `src`；`tests` 的放宽规则（如测试里允许非空断言）留到下一轮。

门禁的现有开口（都是逐条列出的，不是按目录放行）：
- client → host 9 条（核心 3 条 `host/feed/egress.ts`、home 6 条 `host/registry.ts`，都是类型再导出）；
- 核心 shared → host 2 条（`shared/invest/manifest.ts` 的执行器/适配器类型，源码注释写明"等 shared 化"）；
- 运行期环 4 对（schedule / binance / ccxt / tencent 各一对）。

S2 起（拆 `apply`、路由表、上帝组件、`styles.ts`）仍未开始。

## 附录：复现命令

```bash
# 体量：按包统计
for d in packages/* integrations/* apps/*; do
  [ -d "$d/src" ] || continue
  echo "$(find "$d/src" -name '*.ts' -o -name '*.tsx' | xargs cat 2>/dev/null | wc -l) $d"
done | sort -rn

# 最长函数：用参照目录里的 TypeScript 编译器 API（无需安装）
node .tmp/fn-stats.cjs   # 见下；只统计 src，排除 *.generated.ts / lib / tests

# 重复：用参照目录里的 jscpd（本仓未安装）
references/deepseek-harness/node_modules/.bin/jscpd \
  --min-tokens 60 --min-lines 6 --format typescript,tsx --mode mild \
  --reporters console --no-colors \
  --ignore "**/tests/**,**/node_modules/**,**/*.generated.ts,**/lib/**,**/dist/**" \
  packages integrations apps

# 逐字节相同的配置
find packages integrations apps -name 'vitest.config.ts' -not -path '*/node_modules/*' \
  -print0 | xargs -0 shasum | awk '{print $1}' | sort | uniq -c | sort -rn | head

# 顶层可变 let
grep -rnE '^let ' packages/dsh-invest/src --include=*.ts --include=*.tsx
```

`fn-stats.cjs`（放在 `.tmp/`，用参照目录的 TypeScript，无需安装）：

```js
const ts = require('./references/deepseek-harness/node_modules/typescript');
const fs = require('fs'), path = require('path');
const files = [];
(function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
  const p = path.join(d, e.name);
  if (e.isDirectory()) { if (!/node_modules|lib|dist/.test(p)) walk(p); }
  else if (/\.(ts|tsx)$/.test(e.name) && !/\.generated\.ts$/.test(e.name)) files.push(p);
} })('packages');
const rows = [];
for (const f of files) {
  const sf = ts.createSourceFile(f, fs.readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true,
    f.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  (function visit(n) {
    if (ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n) || ts.isArrowFunction(n)
      || ts.isFunctionExpression(n) || ts.isConstructorDeclaration(n)) {
      const s = sf.getLineAndCharacterOfPosition(n.getStart(sf)).line;
      const e = sf.getLineAndCharacterOfPosition(n.getEnd()).line;
      if (e - s >= 80) rows.push([e - s + 1, `${f}:${s + 1}`]);
    }
    ts.forEachChild(n, visit);
  })(sf);
}
rows.sort((a, b) => b[0] - a[0]);
console.log(rows.length); rows.slice(0, 40).forEach(r => console.log(r[0], r[1]));
```

环检测：对每个相对 import 解析到 `.ts`/`.tsx`/`index`，`import type` 与 `export type` 记为
type-only 边，其余为 runtime 边，再跑 Tarjan 取强连通分量。
