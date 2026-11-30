# 定时任务的第二层：内置周期任务如何进入 dsh-invest-schedule

> 日期：2026-11-30 · 状态：待评审
> 读者：改 schedule 包、core 定时器、或要让自己的周期任务可见的人。
> 证据版本：仓库当前 main；DSH 参照 `references/deepseek-harness` 0.2.2-rc.3。

## 0 · 结论

1. **有引擎。** `dsh-invest-schedule` 不是只有一张页面：`ScheduleService` 有单 timer 驱动、
   补跑、单实例、超时、失败退避、停用、CAS、运行记录。它投递的是**具名处理器**，
   与宿主 `ctx.schedule`（投递对话）是两条链。
2. **但页面只认自己的 domain。** 列表读 `dsh_invest_schedule` 的 `tasks` 表；写入方只有
   「我的 → 自动化任务」的 `POST /tasks`。没有 `schedule.create` 动作，也没有任何包调用
   `ctx.investSchedule` 的 `create` / `registerHandler`。
3. **catalog、executor session、行情湖、盯盘、账户采样各自持有自己的 timer 与节奏定义。**
   它们不在 `dsh_invest_schedule` 里，也没有任何声明面，所以不可能出现在列表里。
4. 缺的不是一个过滤器，是**一层"声明"**：让已经拥有 timer 的模块把自己的周期任务
   登记成只读条目，同时保留各模块自己的调度语义。
5. 推荐分两层：
   - **L1 引擎**（现有）—— 到点跑一个处理器，任务由用户或插件创建，持久化在本包 domain。
   - **L2 声明注册表**（新增）—— 模块声明"我有一个周期任务，它现在什么状态、下次何时、
     上次结果"，由本包只读展示；调度仍归模块自己。
6. **注册表放 `dsh-invest-schedule` 自己，不放 core。** 它是本包的能力面
   （`ctx.investSchedule.declare`），与 DSH 的插件服务同一条路：能力由插件
   `provide`，消费者 `ctx.inject`。core 只在 catalog 装配处**可选地**注入这个服务；
   没装 schedule 时注入不触发，目录刷新照常。

## 1 · 引擎现状

`packages/dsh-invest-schedule/src/host/service.ts`：

| 能力 | 实现 | 位置 |
|---|---|---|
| 单 timer，指向最近的 `nextAttemptAt ?? scheduledAt` | `nextDueAt` + `requestDrive` | `:550-560`、`:528-548` |
| 到期任务并发执行，同任务单实例 | `drive` + `running` 集合 | `:566-599`、`:637` |
| 重启只补最近一次 | `start` 标 `catchup`，`execute` 用 `resolveOccurrence` | `:504-512`、`:643-653` |
| 处理器超时 60s，abort signal | `invoke` | `:45`、`:691-724` |
| 失败退避 30s×2^(n-1)，上限 6h，5 次停用 | `backoffMs` + `commitOutcome` | `:185-188`、`:765-776` |
| 编辑 CAS（`expectedUpdatedAt`） | `update` 在写链变换里比较 | `:388-414` |
| 运行记录，每任务保留 50 条 | `runsOf` + `pruneRuns` | `:279-289`、`:801-815` |
| 工作区消失 → `disabled`，不删除 | `sweepWorkspaces` / `markWorkspaceMissing` | `:601-622`、`:783-799` |

**时间规则只有两种**：五字段 cron + 显式 IANA 时区；或两行 `DTSTART`/`RRULE`
（`src/shared/schedule.ts:22-38`）。没有 `every`、没有 daily/weekly 预设、没有"全局任务"
概念——`create` 要求绝对路径 `workspace`（`service.ts:299-302`）。

**服务面**：`ctx.investSchedule` 由 `src/index.ts:237-265` provide，形状是
`ready / registerHandler / handlers / list / view / create / update / runNow`。四类宿主
依赖全部动态注入，缺谁只少一个能力（`:275-350`）。

**内置处理器只是事件桥**：`executor.tick` / `market.alert` / `review.judge` /
`event.remind` 分别 emit `invest-schedule/tick|alert|review|remind`
（`service.ts:191-196`、`:727-733`）。全仓库没有监听这四个事件的代码。

## 2 · 为什么现在列表里只有手动建的任务

链路只有一条：

```
页面 ScheduleStore -> GET /dsh-invest-schedule/tasks
  -> ScheduleService.list() -> tasks.entries()（本包 domain）
```

证据：

- 列表：`src/host/routes.ts:324-334`；`service.ts:258-271`。
- 唯一写入方：`POST /tasks`（`routes.ts:337-352`），由页面「新建」调用
  （`src/client/components/schedule-page.tsx:288-305`）。
- `schedule.*` 动作只有 list / pause / resume / run / lastResult，**没有 create**
  （`src/host/actions.ts:116-173`）。
- `investSchedule` 在全仓库的消费者数为 **0**：只有本包自己的 `src/index.ts` 与测试
  提到它；`registerHandler` 也只出现在本包测试里。
- `handlersList()` 返回"内置 4 个 + 已注册的"，实际只显示 4 个内置名
  （`service.ts:250-256`）。

任务模型还缺三样东西，使别的模块即使想登记也表达不了：

1. **来源/归属**：记录里没有 `origin` / `owner`，界面无法区分"用户建的"与"应用内置的"。
2. **全局范围**：`workspace` 必填且必须是绝对路径（`service.ts:299-302`）；目录、湖这类
   全局事实没有工作区。
3. **外部计算的下次时点**：`nextAt` 由引擎从 `timing` 推；没有"节奏由我自己算"的入口。

## 3 · 定时任务清点

| # | 任务 | 节奏与状态来源 | 证据 | 接入状态（2026-11-30） |
|---|---|---|---|---|
| 1 | **catalog 自动更新** | 每个 slot：`daily`（收盘后 delay，带交易所时区）/ `interval`（softTtl：加密 6h、预测 1h、其余 1d）/ `demand` / `static`；`nextRefreshAt` 持久化在 `catalog.sqlite` | 节奏类型 `shared/invest/catalog.ts:67-76`；推导 `host/catalog/slots.ts:135-152`；单 timer `host/catalog/coordinator.ts:99-110`、`:218-228`；持久状态 `host/catalog/store.ts:542-556`，字段 `catalog.ts:148` | **已声明** `core:catalog:refresh`；子项来自已注册 slot（`CatalogService.slotDecls()`），持久状态只补 next/上次/行数 |
| 2 | **Executor Session 调度** | 每个执行会话的 `policies.scheduler.value`：`every` / `cron` / `rrule` / `daily` / `weekly`；由 per-session clock 驱动 | 解析 `host/trading/executor-session-header.ts:149-172`；clock 变体 `packages/core/dsh-invest-executor-clock/src/schedule.ts:34-75`；attach `host/trading/executor-session-runtime.ts:274-313` | **已声明** `core:executor-schedules`；`Clock` 补 `lastAt`，host 暴露 `schedulerStatuses()` |
| 3 | **行情湖同步/压实/预算/清理** | 四个 `setInterval`：tick 60s、sweep 5min、budget 1h、attempts prune 6h | `host/lake/index.ts:50-52`、`:510-527` | **已声明** `core:lake:sync`（tick 下一拍 + 上一拍结果；sweep/budget/prune 仍属实现细节） |
| 4 | **盯盘循环** | 每个工作区 5s tick：行情推送→喂价→跑策略信号→叫醒 agent | `host/trading/market-watch.ts:170-172`、`:467`；启动 `src/index.ts:3683-3727` | **已声明** `core:market-watch`；每工作区一个子项，带订阅数 |
| 5 | **账户采样** | 每个工作区 60s：`refreshResult` 写 `position.csv` / `result.json` | `host/trading/runtime.ts:1603`、`:1607-1617` | **已声明** `core:account-sampler`；每工作区一个子项，带上次结果 |
| 6 | dataset 轮询 | 有订阅者才轮询，间隔取 provider 的 `minIntervalMs` 地板 | `host/invest/datasets/hub.ts:434-445` | 需求驱动，不是"定时任务" |
| 7 | 行情/详情 mux 轮询 | 每个订阅一个 `setInterval` | `host/mux/kinds/quotes.ts:249-277`、`detail.ts:113-135` | 同上 |
| 8 | mux 心跳、场景统计落盘、渠道轮询、客户端刷新 | 内部实现 | `host/mux/server.ts:858-861`、`src/index.ts:3130-3137` | 与"用户可理解的定时任务"无关 |

第 6–8 行是**实现循环**（需求驱动或传输细节），不接。第 1–5 行已全部声明；3–5 是
常驻后台循环，在列表里按"应用内置"展示，但它们的失败/退避仍由各自模块处理。

## 4 · 为什么不把 1–5 全部搬进引擎

直觉方案是"让所有周期任务都变成 `dsh_invest_schedule` 的 task"。四条反对：

1. **依赖方向反了。** `dsh-invest-schedule` 是可选插件（workbench patch 一行一个开关，
   `apps/dsh-invest-workbench/cordis.patch.yml:33-34`），而 catalog 与湖属于 core 的必需
   能力。core 若依赖 schedule，用户关掉这个插件就会连目录刷新一起停。core 的
   `package.json` 也没有这条依赖边。
2. **语义不同。** catalog 有 `demand` / 租约 / TTL / `ensureFresh` / 每 slot 熔断
   （`coordinator.ts:128-204`）；湖有令牌桶、每市场最小间隔、扫描游标
   （`lake/scheduler.ts` 头部八条取舍）；executor session 是"会话策略"而不是全局任务。
   塞进 cron/rrule + 单实例 + 60s 超时的模型会丢掉这些语义，或者要在引擎里再长出一套。
3. **模型表达不了。** 见 §2 的三项缺口；此外 `daily` 的"收盘 + delay + 时区"不是五字段
   cron 能直接表达的（catalog 自己也是按 24h + jitter 近似，`coordinator.ts:105-109`）。
4. **"任务"与"循环"是两种东西。** 5s 盯盘、60s 采样没有"下一次时点"的承诺，把它们列成
   任务只会制造假的重试/停用语义。

## 5 · L2：声明注册表

### 5.1 放哪：本包的服务面

**`dsh-invest-schedule` 自己提供 `ctx.investSchedule.declare(...)`。** 这是 DSH 的常规
插件模式，不是特例：

- 宿主的 `ScheduleService extends TypertRemoteService`，构造函数 `super(ctx, 'schedule')`
  把它注册成插件服务（`references/deepseek-harness/packages/schedule/schedule/src/index.ts:230`、`:260`）；
  消费者用 `ctx.inject` 拿。
- `ui-schedule` 就是消费者：`static inject` 里带 `remote.schedule`，再注册 UI 席位
  （`references/deepseek-harness/packages/client/ui-schedule/src/client/index.ts:80`、`:120`）。
- 服务缺席时消费者降级，是 DSH 的通行做法；能力包自己不知道谁在消费它。

放进 core 会反过来：core 要为「定时任务展示」定义一个自己并不调度的契约，而且每个
想被看到的应用插件都得把声明投进 core。注册表放本包，声明类型也从本包导出；需要的
插件加**可选** peer / dev 依赖（本仓库已有先例：`dsh-invest-provider-eastmoney` 对
`dsh-invest-home` 的 `peerDependenciesMeta.optional`，`integrations/dsh-invest-provider-eastmoney/package.json:77`、`:82`），
在 `ctx.inject(['investSchedule'], ...)` 里声明。

core 不 import 本包：catalog 的声明用一个本地结构重述（`host/catalog/schedule.ts`），
装配处只把 `investSchedule` 当作可选服务名。

### 5.2 形状

```ts
// 宿主半；LocalizedText 沿用 shared/locale 的 { zh, en }
export interface ScheduleDeclaration {
  /** 稳定 id；建议 `<owner>:<kind>[:<scope>]`。同 id 重复注册抛错。 */
  readonly id: string;
  /** 归属包名，用于分组与"由谁管理"的说明。 */
  readonly owner: string;
  readonly title: LocalizedText;
  /** 节奏的人类可读说明；机器可读的下次时点由 nextAt 给。 */
  readonly cadence: LocalizedText;
  /** active / paused / disabled；没有暂停能力就永远 active。 */
  status(): ScheduleStatus;
  /** 下次时点（ISO，毫秒 UTC）；没有下一次为 undefined。 */
  nextAt(): string | undefined;
  /** 上次结果；没有历史为 undefined。 */
  lastRun?(): ScheduleRunSummary | undefined;
  /** 一个声明聚合多个子项时（如目录的每个 slot）用它展开详情。 */
  children?(): readonly ScheduleChildDeclaration[];
  /** 可选动作；没有就不画按钮。 */
  runNow?(): Promise<ScheduleRunSummary>;
  pause?(): Promise<void>;
  resume?(): Promise<void>;
  /** 状态变化时通知页面重读；返回撤销器。 */
  subscribe?(listener: () => void): () => void;
}
```

规则：

- **只读默认。** 不做暂停/执行按钮，除非声明实现了对应方法。页面不伪造能力。
- **不持久化。** 声明描述活着的 timer，随注册撤销消失；不写 domain、不进 runs 表。
- **不自动停用。** 声明报什么状态就显示什么；失败由 owner 自己退避，引擎不介入。
- **不接收 HTTP 写入。** 声明只来自宿主进程内的注册表，不接受浏览器 POST。
- **id 全局唯一。** 同 id 重复注册抛错（与仓库 registry 的既有语义一致）；撤销器按
  身份检查，不误删后来者。

### 5.3 通知

页面的重读信号仍走 SSE。注册表在 `declare` / 撤销 / `dispose` 时通知，host 半把它转成
`event: changed`；页面另外每分钟重读一次，因为 `nextAt` / `lastRun` 由声明方现算，
不经过本包 domain 的 `domain/changed`。

### 5.4 聚合与分组

catalog 的 slot 数量是 venue×market 量级，逐条平铺会淹没用户任务。声明支持两种粒度：

- 一个**聚合声明**（`catalog.refresh`）+ `children()` 给出每个 slot 的下次/状态/上次结果。
- 页面按 `owner` 分组；聚合行显示子项数量，详情页展开子项表。

executor session 反过来：每个会话一条声明（标题用会话名），因为用户是按会话理解它的。

## 6 · L1：引擎式任务怎么被应用插件用

现有正确用法（今天就能用，只是没人用）：

```ts
// host 半
export function apply(ctx: HostCtx): void {
  ctx.inject?.(['investSchedule'], (injected) => {
    const seam = injected.get('investSchedule') as ScheduleSeam | undefined;
    if (seam === undefined) return;              // 没装 schedule：少一个能力，不 pending
    const dispose = seam.registerHandler('provider.foo.refresh', async ({ task, occurrenceAt, signal }) => {
      // 必须幂等：崩溃恢复时同一个 occurrenceAt 可能再来一次
      await refresh(task.payload, { signal });
    });
    return () => { dispose(); };
  });
}
```

任务本身可以由两种方式产生：

- 用户在「我的 → 自动化任务」里建，处理器从下拉里选（`handlersList()` 已经在返回注册项，
  `service.ts:250-256`）。
- 插件调用 `seam.create({ title, handler, workspace, timing })` 预置任务。

引擎还需要补的（P2，见 §10）：

| 缺口 | 影响 |
|---|---|
| 处理器只有 id，`label === id` | 界面下拉显示裸露 id；应允许 `registerHandler(id, fn, { title })` |
| 没有归属清理 | 插件卸载后它的任务还在，每拍失败到停用；`registerHandler` 的撤销器只删处理器 |
| 没有 `upsert` / 预置 id | 插件无法幂等地核对"我的系统任务还在不在" |
| 没有 `origin` / `owner` | 用户任务与应用任务混在一张表，无法分组 |
| 没有 `schedule.create` 动作 | agent 只能读/改，不能建 |
| `workspace` 必填 | 全局任务只能借一个工作区，工作区消失就被停用 |

## 7 · 应用插件接入指南

**先判断你要哪一种。**

| 需求 | 用哪层 | 入口 |
|---|---|---|
| "到点执行我的代码" | L1 引擎 | `ctx.inject(['investSchedule'])` + `registerHandler` + 建任务 |
| "我已经有自己的循环，只想让它出现在列表" | L2 声明 | `ctx.inject(['investSchedule'])` + `seam.declare(descriptor)` |
| "到点发一句话给用户" | 宿主 `ctx.schedule` | 不是本包；创建宿主任务 |

**不要做的三件事：**

1. 不要把已有循环再包一个引擎任务来"顺便显示"。会产生两套调度、两份日志、两次上游请求。
2. 不要把 invest 任务伪装成宿主 `ctx.schedule` 任务。宿主会按对话投递，语义与存储都错。
3. 不要在 `payload` 里放凭据或大块数据。payload 会持久化，并在详情里只读展示。

**声明示例（catalog）：**

```ts
// core 不 import 本包；这是结构重述后的调用
ctx.inject(['investSchedule'], (injected) => {
  const seam = injected.get('investSchedule')
  if (seam === undefined) return
  return seam.declare({
  id: 'core:catalog:refresh',
  owner: 'dsh-invest',
  title: { zh: '目录自动更新', en: 'Catalog refresh' },
  cadence: { zh: '每个市场按自身节奏（收盘后 / 6h / 1h / 1d）', en: 'Per market cadence' },
  status: () => catalogStatus(),
  nextAt: () => earliestNextRefresh(catalog.report()),
  lastRun: () => lastRefreshOf(catalog.report()),
  children: () => catalog.report().slots.map(slotChild),
  })
})
```

## 8 · core 内置任务接哪几个

按"用户是否会问它为什么没显示"排序：

1. **catalog 自动更新**（已完成）——聚合一条，slot 作 children；子项来自注册表，
   不读持久 slot 表。`CatalogService` 新增 `slotDecls()`，避免列表轮询扫 `report()`。
2. **Executor Session 调度**（已完成）——`Clock` 补 `lastAt`，runtime/host 补
   `schedulerStatuses()`，core 聚合一条 `core:executor-schedules`。
3. **行情湖同步**（已完成）——`LakeRuntime` 补 `schedule()`（下一拍 + 上一拍结果）。
4. **盯盘 / 账户采样**（已完成）——各自补 `status()` / `samplerStatus()`，core 聚合声明。
5. dataset / mux / 心跳（不接）——需求驱动或传输实现。

## 9 · 界面

在现有「我的 → 自动化任务」上增量，不新开页：

- 列表新增分组 **"应用内置"**：按 `owner` 分节，行显示标题、节奏文字、下次、上次结果、
  状态；聚合行显示子项数。
- 顶部筛选保持四个（已开启/已暂停/已结束/全部）；"应用内置"不受用户任务筛选影响，
  作为独立分节始终可见（没有声明时不画）。
- 详情：用户任务沿用"规则 / 运行记录"；声明条目显示"由 `<owner>` 管理"、节奏、
  下次、上次结果、子项表；只有声明实现了 `runNow` / `pause` 才画按钮。
- 我的条目状态：只统计用户任务，避免几十个目录 slot 把徽章变成噪音；声明变化只影响
  页面内分节。
- i18n：新 key 进 `src/client/i18nZh.ts` / `i18nEn.ts`；声明标题/节奏来自 owner 的双语
  文本，不经过本包字典。
- 空态：只有用户任务为空且没有声明时才显示三个推荐任务；有声明时"应用内置"分节即内容。

## 10 · 落地顺序

| 阶段 | 内容 | 验收 |
|---|---|---|
| P0 | `investSchedule.declare` + 内存注册表（撤销、同 id 抛错、通知）；GET `/tasks` 返回 `declared`、GET `/declared/:id` 展开子项；列表"应用内置"分节；catalog 聚合声明（core 可选注入） | schedule 包单测：注册/撤销、坏声明、方法抛错降级、列表与详情；catalog 声明在真实页面上显示下次时点 |
| P1 | executor session 声明（需先暴露 clock.nextAt）；湖声明 | 运行中的执行会话与真实下次时点一致；湖只读显示 |
| P2 | 引擎补归属：`origin`/`owner`、处理器标题、`upsert`、`schedule.create`、卸载清理 | 卸载插件后其任务不再反复失败；用户能在动作里建任务 |
| P3 | 声明动作（pause/resume/runNow）按 owner 意愿开放 | 只有实现了方法的声明才出现按钮 |

验证按仓库纪律：只跑本包/本模块测试；真实验收要看渲染后的页面（P0 至少一条
`tests/client/page.spec.tsx` + 一条真实 DSH 页面检查）；`check:all` 留到 push 前。

## 11 · 开放问题

- **Q1 分组粒度**：catalog 一条聚合 + children，还是每个 venue 一条？推荐前者；children
  在详情里展开。若用户更想按市场筛，再升为 venue 粒度。
- **Q2 声明能否暂停**：P0 只读。暂停 catalog 刷新是有产品意义的，但需要 catalog 支持
  "停止自动刷新、保留手动刷新"，属于 catalog 自己的决定。
- **Q3 registry 归属**：已定为 `dsh-invest-schedule` 自己的服务面（见 §5.1）。core 通过
  可选服务注入声明；不要为了"页面能看到"让 core 依赖本包。
- **Q4 引擎是否补 `every` 与全局 scope**：如果 P2 之后仍有大量"每 N 分钟跑一次"的插件
  需求，再给引擎加 `every`；现在先用 cron 近似（`*/15 * * * *`）。
- **Q5 历史保留**：声明不写 runs 表，历史由 owner 提供；跨重启的历史要不要统一存储，
  等有第二个消费者再定。
- **Q6 宿主页**：`ui-schedule` 至今没有行级 slot（设计稿 §5 的结论仍成立）；本设计只解决
  我们自己的页面，不改宿主页。

## 12 · 实现状态（2026-11-30，P0）

- `investSchedule.declare(declaration)`：本包 host 半的内存注册表，同 id 抛错、撤销按
  身份检查、注册/撤销/清空都通知；不是 core 的注册表。
- 直接使用：本包导出 `InvestScheduleSeam` 与 `InvestScheduleHostCtx`；插件写
  `export const inject = ['investSchedule']` 后即可 `ctx.investSchedule.declare(...)`。
  可选消费走 `ctx.inject(['investSchedule'], ...)`（与 DSH 的 `ctx.schedule` 同一路径）。
- `GET /dsh-invest-schedule/tasks` 多返回 `declared`（不含 children）；新增
  `GET /declared/:id` 展开子项。`declare` 的增删经同一条 SSE 通知页面。
- 页面新增「应用内置」分节与只读详情：状态、节奏、下次、上次结果、子项表；
  每分钟重读一次（`nextAt` / `lastRun` 由 owner 现算，不走本包 domain 的变更事件）。
- core 的五条声明：`core:catalog:refresh`、`core:executor-schedules`、`core:lake:sync`、
  `core:market-watch`、`core:account-sampler`。都在 `apply` 里经一次
  `ctx.inject(['investSchedule'], ...)` 注册；没装本包时注入不触发，各循环照常。
- 测试：注册表/投影/路由单测、页面渲染与详情展开、catalog 声明的状态与子项。
- 执行会话时钟、行情湖、盯盘、账户采样：`Clock.lastAt`、`ExecutorSessionHost.schedulerStatuses()`、
  `LakeRuntime.schedule()`、`MarketWatch.status()`、`TradingRuntime.samplerStatus()`，
  core 各自聚合一条声明。
- 仍待做：引擎侧的归属清理（插件卸载后遗留任务）、`schedule.create` 动作。

## 13 · 服务面与时间规则（2026-11-30 之后）

### 服务面

`ctx.investSchedule` 补齐为可独立消费的服务面：

| 方法 | 说明 |
|---|---|
| `registerHandler(id, handler, { title })` | 处理器可带展示名 |
| `create` / `update` / `pause` / `resume` / `remove` / `runNow` | 任务读写 |
| `list` / `view` / `runs` | 只读投影 |
| `handlers` / `declarations` | 可选处理器与内置声明 |
| `subscribe(listener)` | 任务/声明变化；同一拍合并成一次通知 |

应用插件的直接用法是 `export const inject = ['investSchedule']` +
`apply(ctx: InvestScheduleHostCtx)`，与 DSH 的 `ctx.schedule` 同形。core 的 catalog 仍走
`ctx.inject(['investSchedule'], ...)`，因为 schedule 是可选插件。

### 时间规则

输入接受六种：`cron` / `rrule` / `once` / `every` / `daily` / `weekly`。存储与引擎仍只有
`cron` / `rrule`：

| 输入 | 规范化 |
|---|---|
| `daily { time, timeZone }` | `${m} ${h} * * *` + 时区 |
| `weekly { time, weekdays, timeZone }` | `${m} ${h} * * ${days}` + 时区 |
| `once { at }` | `DTSTART:<at>\nRRULE:FREQ=DAILY;COUNT=1` |
| `every { everyMs, anchor }` | `DTSTART:<anchor>\nRRULE:FREQ=MINUTELY;INTERVAL=<minutes>` |

`everyMs` 取整分钟（1 分钟..24 小时）。这样老记录、老客户端与引擎都不需要第三种时间类型；
`normalizeTiming` 在写入前校验并规范化，`firstFutureOccurrence` / `nextAfter` 仍只处理
cron/rrule。动作新增 `schedule.create`，agent 可以直接建六种规则。

**UI**：`schedule-page.tsx` 的表单已接六种输入（每天 / 每周 / 间隔 / 一次性 / Cron / RRULE），
`Draft.kind` 扩成六种。任务记录新增可选 `rule` 保存用户原始输入，编辑时回到原形态；
老记录没有 `rule`，按规范化后的 cron/rrule 编辑。详情优先显示 `rule` 的可读文案。
