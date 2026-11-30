# 定时任务：core 的调度服务，插件的存储与页面

> 日期：2026-11-30 · 状态：待评审
> 读者：改 core 调度、改 `dsh-invest-schedule`、写 provider 周期任务的人。
> 证据版本：`references/deepseek-harness` 0.2.3-alpha.3；运行期目标 0.2.2-rc.3。

## 0 · 结论

1. **`ctx.investSchedule` 由 core 提供，常驻**。它是宿主侧的调度服务：一张注册表、一个调度 runtime、一个供开发者的注册接口。
2. 注册分两种：
   - **`declare(spec)`**：只读投影。owner 自己驱动 timer，服务只暴露状态、下次、上次、子项。core 的现有三条内置全部走这一种。
   - **`define(spec)`**：服务驱动。服务负责 timer、单实例、超时、补跑；provider 的简单周期任务与插件的持久化任务走这一种。
3. **`dsh-invest-schedule` 只做存储与页面**：tasks / runs 两张表、任务 CRUD、处理器注册、HTTP、`me.schedule.*` 动作、页面。它把每条任务用 `define` 注册进 core。
4. **「应用内置」分节保留**。页面从 `ctx.investSchedule.list()` 取 `origin !== 'task'` 的视图，按原来的样式渲染；三条内置的作用域、节奏、状态都不变。
5. **任务默认全局**，`workspace` 可选。
6. **开发者接口与 agent 动作分开**：`ctx.investSchedule` 是宿主 API；agent 只看到 `me.schedule.*` 任务 CRUD。

## 1 · 需求

- 内置分节保留：三条内置（catalog / lake / executor）在页面可见，状态、下次、上次结果、子项都在。
- 内置任务全局，不绑 workspace；`workspace` 在任务记录里可选。
- 现有三条是需求清单：全局、每会话、每工作区子项，60s / 收盘后 / 6h / 1h / 1d。
- 定时由 `ctx.investSchedule` 统一安排；`declare` 的 owner 保留自己的 timer，`define` 的由服务驱动。
- provider 开发者用 `ctx.investSchedule` 定制自己的周期任务，接口与核心自己用的一致。
- agent 建的任务记录调用方 session id，并把它传给 handler；页面/CLI 建的任务可以没有，显示「未绑定会话」。
- `core:lake:sync` 改为事件驱动 + 5 分钟安全兜底；新 Intent、重试、启动立即踢。
- 整体按 DSH 的分层重做，不再用现在的 service 大文件 + 插件声明注册表。
- 复用宿主 timer（`ctx.timeout`），不新增依赖。

## 2 · 设计约束

这些约束决定了下面的结构：

- **内置分节保留**：三条内置（catalog / lake / executor）在页面可见，状态、下次、上次结果、子项都在。
- **内置的 timer 留在各自模块**：catalog 的 demand / TTL / 租约 / 每 slot 熔断，湖的 perTick / 令牌桶 / 扫描游标 / blockedWindows，executor 每会话的 clock（合并、补跑、bar/manual）。core 的调度服务只读它们的投影，不接管这些 timer。
- **通用调度器在 core 且常驻**：内置投影与 provider 的注册面不依赖可选插件；`dsh-invest-schedule` 只做存储与页面。页面装有时读 core 的视图；插件缺席时没有页面，但 core 的循环与 provider 的注册照常。
- **两种注册**：`declare` 只读投影，owner 自己驱动；`define` 由服务驱动（timer、单实例、超时、补跑）。
- **两个服务**：`ctx.investSchedule`（core：调度与注册）与 `ctx.investScheduleTasks`（插件：任务 CRUD、handler、runs）。存储与调度的生命周期不同；合并会让 core 的服务依赖 storageDomain，内置投影在存储未就绪时不可用。
- **开发者接口与 agent 动作分开**：`ctx.investSchedule` 是宿主 API，不注册成动作；agent 只用 `me.schedule.*` 操作持久任务。
- **任务默认全局**，`workspace` 可选；agent 建的任务记录 `ActionRunContext.sessionId` 并传给 handler，页面/CLI 建的任务可以没有，显示「未绑定会话」。
- **湖事件驱动 + 5 分钟兜底**：新 Intent、重试、启动立即踢；5 分钟只负责时间流逝。
- **完整迁移，不带兼容层**：旧的声明注册表与插件的任务 timer 一起删除。

## 3 · 分层

```
core: packages/dsh-invest/src/host/schedule/
  types.ts        # 两种 spec、视图、结果、作用域
  time-source.ts  # 分段 setTimeout + 合并 + minScanGapMs
  runtime.ts      # 只驱动 define：到期扫描、单实例、并发、超时、补跑
  registry.ts     # declare/define 两张表 + 视图投影 + 订阅
  service.ts      # createInvestSchedule：注册、暂停/恢复/立即执行、dispose
  index.ts

core 的五个循环：
  catalog / lake / executor 各自保留 timer，
  在装配时调 ctx.investSchedule.declare(...)。

plugin: packages/dsh-invest-schedule/
  host/domain.ts   # tasks / runs（workspace 可选）
  host/service.ts  # 任务 CRUD、处理器注册、runs、把任务 define 进 core
  host/routes.ts   # /tasks、/tasks/:id、/events、/declared、/declared/:id
  host/actions.ts  # me.schedule.*（只对持久任务）
  client/          # 页面：任务列表 + 应用内置分节
  index.ts         # apply：注入 storageDomain / webServer / investActions / investSchedule
```

`ctx.investSchedule` 是 core 的服务；`ctx.investScheduleTasks` 是插件的任务服务（CRUD + handler 注册 + runs）。两个名字分开，避免把「调度」与「任务存储」混成一个面。

## 4 · 开发者接口

```ts
export interface InvestScheduleService {
  /** 只读投影：owner 驱动，服务只展示。 */
  declare(spec: ScheduleProjection): () => void;
  /** 服务驱动：服务负责何时跑、跑一次、超时、补跑。 */
  define(spec: DrivenSchedule): () => void;

  list(): readonly ScheduleView[];
  view(id: string): ScheduleView | undefined;
  /** 详情：视图 + children。列表不展开 children，避免每次轮询扫几千个 slot。 */
  detail(id: string): ScheduleDetail | undefined;
  subscribe(listener: () => void): () => void;

  pause(id: string): Promise<void>;
  resume(id: string): Promise<void>;
  runNow(id: string): Promise<ScheduleOutcome>;
  /** 外部状态变了，重排 timer；不触发执行。 */
  touch(): void;
}
```

共享形状：

```ts
export type ScheduleStatus = 'active' | 'paused' | 'ended' | 'disabled' | 'error';
export type ScheduleScope =
  | { readonly kind: 'global' }
  | { readonly kind: 'workspace'; readonly root: string }
  | { readonly kind: 'session'; readonly sessionId: string };

export interface ScheduleRunView {
  readonly at: string;            // ISO
  readonly ok: boolean;
  readonly durationMs?: number;
  readonly error?: string;
}

export interface ScheduleChild {
  readonly id: string;
  readonly title: LocalizedText;
  readonly cadence?: LocalizedText;
  readonly status: ScheduleStatus;
  readonly nextAt?: string;
  readonly lastRun?: ScheduleRunView;
  readonly detail?: LocalizedText;
}

export interface ScheduleDetail {
  readonly view: ScheduleView;
  readonly children: readonly ScheduleChild[];
}
```

### 4.1 投影（`declare`）

```ts
export interface ScheduleProjection {
  readonly id: string;
  readonly owner: string;
  readonly origin?: 'built-in' | 'plugin';   // 缺省 plugin
  readonly title: LocalizedText;
  readonly cadence: LocalizedText;
  readonly scope?: ScheduleScope;            // 缺省 global
  status(): ScheduleStatus;
  nextAt(): string | undefined;              // ISO
  lastRun?(): ScheduleRunView | undefined;
  children?(): readonly ScheduleChild[];
  pause?(): Promise<void>;
  resume?(): Promise<void>;
  runNow?(): Promise<ScheduleOutcome>;
}
```

`declare` 不创建 timer、不写磁盘。core 的现有三条内置用它；provider 自己有时钟/推送/租约的循环也用它。撤销函数幂等。

### 4.2 驱动（`define`）

```ts
export interface DrivenSchedule {
  readonly id: string;
  readonly owner: string;
  readonly origin?: 'task' | 'plugin';       // 缺省 plugin
  readonly title: LocalizedText;
  readonly cadence: LocalizedText;
  readonly scope?: ScheduleScope;
  readonly timeoutMs?: number;               // 0 = 不设看门狗；缺省 60s
  dueAt(now: number): number | undefined;    // epoch ms
  run(input: ScheduleRunInput): Promise<ScheduleOutcome>;
  onSettled?(input: ScheduleSettledInput): void | Promise<void>;
  status?(): ScheduleStatus;
  lastRun?(): ScheduleRunView | undefined;
  children?(): readonly ScheduleChild[];
  pause?(): Promise<void>;
  resume?(): Promise<void>;
}

export interface ScheduleRunInput {
  readonly at: number;
  readonly scheduledAt: number;              // 这一拍原本该发生的时刻
  readonly cause: 'due' | 'catchup' | 'manual' | 'wake';
  readonly signal: AbortSignal;
}

export interface ScheduleOutcome {
  readonly ok: boolean;
  readonly code?: string;
  readonly error?: string;
}

export interface ScheduleSettledInput {
  readonly at: number;
  readonly scheduledAt: number;
  readonly cause: ScheduleRunInput['cause'];
  readonly outcome: ScheduleOutcome;
}
```

`onSettled` 是 owner 持久化自己的结果的地方；core 不写任务表。缺省走 `dueAt` 的下一次计算。`run` 的返回值只用于视图与日志。

超时的语义：core 用 `timeoutMs` 抢跑，到点 `signal.abort()`，把 `{ ok: false, code: 'timeout' }` 作为 outcome 交给 `onSettled`，**由 owner 决定它算不算失败**。忽略 abort 的处理器会继续跑，core 不再 await 它；单实例锁随 outcome 释放，所以处理器必须尽快响应 `signal`。现有任务的失败阶梯（`failures` / `backoff` / 5 次停用）原样保留在插件的 `onSettled` 里。

补跑的语义：`define` 注册时如果 `dueAt(now) <= now`，这条定义的第一次 run 的 `cause` 是 `catchup`；否则是 `due`。core 不看「进程启动时刻」，因为任务是在 storage 打开之后异步注册的。

`define` 的撤销会停掉该 schedule 的 timer；正在跑的 run 会 abort。

### 4.3 provider 怎么选

- 已经有自己的循环（行情推送、交易所心跳、租约）：`declare`，保持自己的 timer。
- 只有「每 N 分钟跑一次」：`define`，把时间交给服务。
- agent 要建的任务：走插件的 `me.schedule.*`，不直接调 `ctx.investSchedule`。

## 5 · core 的三条内置

三条全部 `declare`，timer 与状态方法保持现状：

| id | owner | scope | 投影内容 |
|---|---|---|---|
| `core:catalog:refresh` | dsh-invest | global | `status/nextAt/lastRun/children(slot)` |
| `core:lake:sync` | dsh-invest | global | `status/nextAt/lastRun`；5 分钟安全兜底，新 Intent / 重试 / 启动立即踢 |
| `core:executor-schedules` | dsh-invest | global | `children(会话)` |

页面按原样显示这三条；它们的暂停/执行按钮只在 owner 实现 `pause/resume/runNow` 时出现。catalog 的 demand 刷新、湖的只读切换等继续由 owner 调 `ctx.investSchedule.touch()` 让视图重排。

`core:lake:sync` 的 tick 从 60 秒改成 **5 分钟安全兜底**：新建 Intent、重试、启动时立即踢一拍（现有 `kickScheduler` 路径）；5 分钟只负责时间流逝造成的缺口（新 bar 收盘、重试窗口到期、开收盘、follow 终点前移）。tick 仍是本地对账，没有缺口时不发上游请求。页面上的节奏文案改成「新 Intent / 重试立即触发，5 分钟兜底」/ "Kicked by new intents and retries; 5-minute fallback"。kick 也走 `runTick`（而不是直接 `scheduler.tick`），这样投影里的 `lastTickAt` / 上次结果反映最近一次实际执行，不会只剩定时器那一拍。

## 6 · 插件：任务存储与页面

- `tasks` / `runs` 两张表；`workspace` 可选；记录形状与现有 schema 兼容。
- 任务记录增加 `sessionId?: string`：agent 动作从 `ActionRunContext.sessionId` 写入；页面创建或 CLI 调用可以没有。处理器输入带上它，插件不做回投递，投递由 handler 自己决定。列表与详情显示绑定的会话，没有时显示「未绑定会话」。
- `service.ts`：
  - 打开 domain，恢复任务。
  - 对每条 active 任务调 `ctx.investSchedule.define({ id: 'task:<id>', origin: 'task', dueAt, run, onSettled, ... })`。
  - `dueAt` 读任务记录：active 时 `nextAttemptAt ?? scheduledAt`，其余 `undefined`。
  - `run` 调处理器；输入带 `scheduledAt`、`cause`、`signal`。
  - `onSettled` 写 run、推进 `scheduledAt` 或写退避/停用；失败写 `lastResult`。`code: 'timeout'` 走现有失败阶梯；`code: 'handler-missing'` 立即停用，不退避。
  - `pause/resume/runNow` 走 core 的 `pause/resume/runNow`；`define` 的 `pause/resume` 负责写任务记录。
  - 任务增删改时 `define` / 撤销 / `touch()`。
- `registerHandler(id, fn, { title })`：功能包注册任务处理器；创建任务时校验 handler 已注册。`ScheduleHandlerInput` 增加 `sessionId?: string`，与任务记录一致。
- 插件自注册四个兼容处理器（`executor.tick` / `market.alert` / `review.judge` / `event.remind`），执行体仍是 emit 现有事件。它们没有监听者，标注废弃；功能包注册真实处理器后覆盖同名。
- 插件保留一个**低频 storage 维护 timer**（默认 5 分钟）做工作区 sweep；它不是任务调度 timer，任务时间完全交给 core。
- `list()` 仍读 domain；页面任务列表不依赖 core 的视图。
- 页面内置分节读 `ctx.investSchedule.list()`，过滤 `origin !== 'task'`；详情走 `ctx.investSchedule.detail(id)`，`/declared` 与 `/declared/:id` 保留。
- 待机 / 60s 刷新等页面行为不变。

## 7 · 视图与来源

```ts
export type ScheduleOrigin = 'built-in' | 'plugin' | 'task';

export interface ScheduleView {
  readonly id: string;
  readonly owner: string;
  readonly origin: ScheduleOrigin;
  readonly title: LocalizedText;
  readonly cadence: LocalizedText;
  readonly scope: ScheduleScope;
  readonly status: ScheduleStatus;
  readonly nextAt?: string;
  readonly lastRun?: ScheduleRunView;
  readonly childrenCount?: number;
  readonly canPause: boolean;
  readonly canRunNow: boolean;
}
```

`list()` 只返回摘要（`childrenCount`），`detail(id)` 才展开 `children`；子项形状沿用现有 `DeclaredScheduleChild`（`title / cadence / status / nextAt / lastRun / detail`）。`hidden` 不需要；executor 用聚合投影 + children，不做隐藏驱动器。

任务与内置同表但不同源：任务由插件定义并持有记录，内置由 owner 声明。

## 8 · TimeSource 与 Runtime

- `TimeSource`：一个分段 `setTimeout`、合并、`dispose`、`minScanGapMs`（1s，防止坏 `dueAt` 空转）。端口可注入 `{ now, timers }`，处理器超时共用同一个 `ScheduleTimers`，现有 `FakeClock` 测试可以继续用。
- `Runtime`：只遍历 `define` 表；`dueAt <= now` 的任务按 `(due, id)` 排序，按 `maxConcurrent`（8）分块、逐块 await；单任务单实例；超时用 `signal.abort()` 并把 timeout 作为 outcome 交给 `onSettled`，core 不替 owner 判失败。
- `catchup`：按定义注册时的 `dueAt(now) <= now` 决定，第一次 run 的 `cause` 是 `catchup`；插件按 `scheduledAt` 算 occurrence。
- `runNow`：`cause: 'manual'`，不推进计划时点。
- `dispose`：清 timer、abort 在跑的 run；等已 settle 的 outcome 与 `onSettled`，不等待忽略 `signal` 的处理器。
- `declare` 的投影不进入到期表，不参与并发与超时。

## 9 · 配置

core 的 runtime 常量先固定：`maxConcurrent 8`、`defaultTimeoutMs 60_000`、`maxArmMs 30_000`、`minScanGapMs 1_000`。`define` 可以覆盖 `timeoutMs`。

插件保留自己的配置：`runHistoryLimit 50`、`maxFailures 5`、`backoffBaseMs 30_000`、`backoffMaxMs 6h`、`sweepIntervalMs 300_000`。前四个只在 `onSettled` 里用，core 不感知；`sweepIntervalMs` 是 storage maintenance timer 的间隔。

不引入 schemastery；`apply(ctx, config?)` 读可选对象，`resolveScheduleConfig` 折默认值。等宿主插件表单需要时再加 schema。

## 10 · 工作区可选

- `taskSchema.workspace` optional；`create` 给了才校验绝对路径。
- `UpdateSchedulePatch.workspace?: string | null`；`null` 清成全局；PATCH 必须区分「没出现」与「null」。
- `isWorkspaceAvailable` / `sweepWorkspaces` / `markWorkspaceMissing` 只在有值时生效。
- 编辑器：工作区是可清空的路径输入，预填任务值，留空即全局；创建时默认空，另有「使用当前工作区」按钮。
- 已停成 `workspace-missing` 的任务换到可用工作区后不自动恢复，由用户 resume。
- 主动 sweep 由插件的低频 storage timer 负责（默认 5 分钟）；每次 run 前仍做一次可用性检查。

## 11 · 动作与开发者 API 的边界

- `ctx.investSchedule`：宿主侧，provider 与 core 用；**不注册成 invest_action**，agent 看不到。
- `ctx.investScheduleTasks`：插件侧，任务 CRUD、handler 注册、runs。
- agent 动作统一为 `me.schedule.*`：`list / create / update / pause / resume / run / lastResult`。它们只操作持久任务，不暴露 `declare` / `define`。
- 页面「我的 → 自动化任务」条目与 HTTP 路由不变。

`me.schedule.create` 的 `workspace` 改为可选；handler 必须是已注册 id；`sessionId` 从动作上下文 `ActionRunContext.sessionId` 读取并写入任务，缺省允许无绑定的全局任务（CLI / 非会话调用）。`me.schedule.list` / `lastResult` 返回 `sessionId`。

## 12 · 迁移顺序

| 阶段 | 内容 | 验收 |
|---|---|---|
| P0 | core 的 `time-source` / `runtime` / `registry` / `service` + 单测 | `declare` 与 `define` 的视图、暂停、执行、dispose 全绿 |
| P1 | 三条内置从插件声明改为 `ctx.investSchedule.declare`；删插件的声明注册表 | 页面「应用内置」分节仍在，状态与现在一致 |
| P2 | 插件任务引擎改为 `define` 桥：保留 domain/CRUD/handlers/runs，删任务定时器，保留 5 分钟 storage sweep | 现有任务行为不变；pause/resume/run、workspace sweep 仍可用 |
| P3 | `workspace` 可选 + 编辑/清空 + 全局任务 | 全局任务能建、能跑、能改回全局 |
| P4 | 动作改名 `me.schedule.*`；`me.schedule.create` 的 workspace/handler 校验；四个兼容 handler 自注册 | 动作可建任务；未注册 handler 被拒；四个兼容 id 仍可用 |
| P5 | 文档、provider 指南、页面空态 | 新 provider 按指南能注册 `declare` 与 `define` |

P0/P1/P2 每一步都保持页面可用；P2 之后插件不再有任务定时器，只保留低频 storage sweep。

## 13 · 测试

- core：`time-source.spec.ts`、`runtime.spec.ts`、`registry.spec.ts`、`service.spec.ts`；覆盖 `detail()`、按 define 的 catchup、超时 outcome、单实例与 `maxConcurrent` 分块。
- core 三条：声明视图仍返回原来的 nextAt/lastRun/children；`detail()` 展开 91 个 slot；lake 的 nextAt 是 5 分钟兜底，启动时立即 tick。
- 插件：`service.spec.ts`（CRUD、handler、define 桥、onSettled 落盘、timeout 走失败阶梯、handler-missing 终态、5 分钟 sweep、sessionId 落盘与传入 handler）、`routes.spec.ts`（declared 仍在、workspace PATCH）、`page.spec.tsx`（内置分节仍在、全局任务行、绑定会话显示）。
- 动作：`me.schedule.*` 的 list/create/run；四个兼容 handler 可建任务。
- 只跑各自文件，不跑全量。

## 14 · 风险

- **两套状态**：core 驱动时间，插件持有记录。`onSettled` 写盘失败时任务记录停在旧值，下一拍会重跑；`minScanGapMs` 只防空转，不补写。应在 `onSettled` 失败时 warn，并保留 `pending` 标记，下一次扫描优先重试落盘。
- **任务与内置同表**：`list()` 的 `origin` 过滤必须一致；页面分节与「我的」条目只数 `task`。
- **P2 回归**：插件从「自己驱动」改成「core 驱动」，pause/resume/run 的时序会变；先用现有 service 测试钉住行为，再删旧代码。
- **超时与忽略 signal 的处理器**：core 按 outcome 释放单实例锁，不再 await 继续跑的 promise；处理器必须响应 `signal`，否则同一任务可能叠跑。这条写进 handler 契约。
- **storage sweep 的合法性**：插件保留一个 5 分钟 timer 做工作区清理；它是存储维护，不是任务调度。若坚持「插件零 timer」，就只能在任务到期时才发现工作区消失，行为会变。
- **四个兼容 handler**：它们没有监听者，任务会「成功但什么也没做」；保留是为了编辑器可用与老任务不报错，文档标注废弃。功能包注册真实 handler 后覆盖同名。
- **sessionId 的语义**：它只用于归属与 handler 输入，插件不回投递；handler 想通知会话得自己发消息。CLI / 非会话调用建的任务没有 sessionId，页面显示「未绑定会话」。
- **湖的数据新鲜度**：60s 改 5 分钟后，新 bar 收盘最多晚 5 分钟被发现；新 Intent / 重试仍即时。若不能接受，就把兜底调回 60s。
- **内置分节的暂停/执行**：只有 owner 实现方法时可用；页面按钮按 `canPause`/`canRunNow` 画。
- **动作改名**：`schedule.*` → `me.schedule.*` 是 breaking change；包未发布，仓库内没有消费者。
- **配置无表单**：先读运行时值；表单后补。

## 15 · 未决

- provider 的 `define` 是否需要 `timing` 语法（every/cron/rrule）而不是 `dueAt` 回调？现在用 `dueAt`，简单任务自己算下一次。
- 四个兼容 handler 保留到哪个版本？等 executor / market / review 注册真实处理器后删。
- `detail()` 的 children 是否需要分页或上限？catalog 现在 91 个 slot，一次返回没问题；上千个 slot 时再定。
- 湖的 5 分钟兜底要不要进一步改成「按下一根 bar 收盘排下一次」？那需要跨市场日历，收益是更快发现新 bar，代价是复杂度。
