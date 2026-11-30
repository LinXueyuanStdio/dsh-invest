# dsh-invest-schedule

DSH 插件：invest 的**自动化任务**。到点运行一个具名处理器（executor tick、行情预警、
复盘判定、事件提醒），不新建对话。

## 分层

- **core 的 `ctx.investSchedule`**：调度服务。`declare` 是只读投影（owner 自己驱动 timer），
  `define` 由服务驱动（timer、单实例、超时、补跑）。三条内置（catalog / lake / executor）
  走 `declare`。
- **本包**：tasks / runs 两张表、任务 CRUD、处理器注册、HTTP、`me.schedule.*` 动作、
  页面。每条任务用 `ctx.investSchedule.define` 注册进 core，时间完全交给 core。
- **本包提供的 `ctx.investScheduleTasks`**：功能包注册任务处理器、读任务与运行记录。
  它不提供 `declare` / `define`，也不做对话投递；投递归宿主 `ctx.schedule`。

插件保留一个 5 分钟的 **storage sweep**，只做工作区清理，不参与任务调度。

## 任务

- 任务默认全局；`workspace` 可选。给了才校验绝对路径，工作区消失时标 `disabled` 并保留记录。
- agent 建的任务记录 `ActionRunContext.sessionId`，并传入处理器；页面 / CLI 建的任务可以
  没有，界面显示「未绑定会话」。
- 时间由 core 驱动：单实例、60 秒看门狗、错过窗口只补最近一次。处理器必须幂等，并在
  `signal` abort 时尽快退出。
- 失败按 30s × 2^(n-1) 退避，上限 6 小时；连续 5 次后 `disabled`。
- 编辑用 `expectedUpdatedAt` 做 CAS，不一致返回 `schedule_conflict`。
- 时间规则输入六种：`cron`、`rrule`、`once`、`every`、`daily`、`weekly`。写入前折成
  等价的 cron / rrule，`rule` 保留用户原始输入。

## 给 provider：declare 还是 define

已经有自己的循环（行情推送、交易所心跳、租约、合并补跑）：用 `declare`，timer 留在自己
手里，只把状态投影出来。

```ts
import type { InvestScheduleService } from 'dsh-invest'

interface Ctx { readonly investSchedule: InvestScheduleService }

export const inject = ['investSchedule']

export function apply(ctx: Ctx): void {
  ctx.investSchedule.declare({
    id: 'acme:nightly-sync',
    owner: 'dsh-invest-provider-acme',
    title: { zh: '夜间同步', en: 'Nightly sync' },
    cadence: { zh: '每天 02:00', en: 'Daily at 02:00' },
    status: () => 'active',
    nextAt: () => nextRunAt,
    lastRun: () => lastResult,
  })
}
```

只有「每隔 N 分钟跑一次」、没有自己的循环：用 `define`，时间、单实例、超时、补跑交给服务。

```ts
import type { InvestScheduleService } from 'dsh-invest'

interface Ctx { readonly investSchedule: InvestScheduleService }

export const inject = ['investSchedule']

export function apply(ctx: Ctx): void {
  ctx.investSchedule.define({
    id: 'acme:daily-check',
    owner: 'dsh-invest-provider-acme',
    title: { zh: '每日检查', en: 'Daily check' },
    cadence: { zh: '每天 09:00', en: 'Daily at 09:00' },
    dueAt: (now) => nextRunAt(now),
    async run({ scheduledAt, cause, signal }) {
      await runCheck(scheduledAt, signal)
      return { ok: true }
    },
    async onSettled({ outcome }) {
      await persistResult(outcome)
    },
  })
}
```

`define` 的撤销会停掉 timer 并 abort 在跑的 run。`declare` / `define` 都不写本包 domain，
也不注册成 agent 动作。服务由 core 常驻；功能包仍建议用
`ctx.inject(['investSchedule'], ...)` 以免装在旧宿主上时 pending。

## 注册处理器

功能包通过 `ctx.investScheduleTasks` 注册处理器；任务记录里只存 id。

```ts
import type { InvestScheduleTasksSeam } from 'dsh-invest-schedule'

interface Ctx { readonly investScheduleTasks: InvestScheduleTasksSeam }

export const inject = ['investScheduleTasks']

export function apply(ctx: Ctx): void {
  ctx.investScheduleTasks.registerHandler('executor.tick', async ({
    task, occurrenceAt, sessionId, signal,
  }) => {
    // task.workspace 可能为空：全局任务没有工作区。
    // sessionId 只在 agent 建的任务上存在；插件不回投递。
    await runTickFor(task.workspace, sessionId, occurrenceAt, signal)
  }, { title: 'Executor tick' })
}
```

创建任务前服务会校验 handler 已注册。四个兼容 id（`executor.tick`、`market.alert`、
`review.judge`、`event.remind`）由本包自注册，执行体发出
`invest-schedule/tick` / `alert` / `review` / `remind`；它们没有监听者，文档标注废弃，
功能包注册真实处理器后覆盖同名。

## 存储

`defineDomain({ name: 'dsh_invest_schedule', version: 1, layout: 'per-record' })`，两张表：

| 表 | 内容 |
|---|---|
| `tasks` | 任务记录（timing、rule、scheduledAt、status、failures、lastResult、workspace?、sessionId?） |
| `runs` | 每次执行的记录（trigger、occurrenceAt、耗时、错误） |

`ctx.storageDomain.open(spec)` 挂在 `ctx.effect` 里，卸载时 `close()`。读是同步内存读，
写按 domain 的唯一写链排队；界面只在 `domain/changed`（经 SSE）后重读。

## 界面

「我的 → 自动化任务」是一张**发车板**：左列是下次触发的钟点与相对日，任务按它排序
（自定义任务一组，只读的「应用内置」一组）；全页只有一个「下一个」用品牌蓝标出。
空态是三条与真实行同构的推荐任务。

点一行压栈进**任务详情页**：下次触发、相对日与每秒倒计时、规则原文、执行/暂停/删除、
**执行历史**，最后是处理器、工作区（全局任务显示「全局」）、绑定会话（没有时显示
「未绑定会话」）与时间信息。内置任务的详情同页只读，展开声明方给的子项。

新建与编辑各走**编辑器页**：时间规则先选「每天 / 每周 / 间隔 / 一次性」，cron 与 RRULE
仍可填原文；工作区可留空（全局），也可用「使用当前工作区」回填，编辑时可清空改回全局。
保存后回栈。三个页面都是页面栈里的整页，窄屏与全屏同一套版式。

## 动作

`me.schedule.list`、`me.schedule.create`、`me.schedule.update`、`me.schedule.pause`、
`me.schedule.resume`、`me.schedule.run`、`me.schedule.lastResult` 注册进核心的
`investActions`。`create` 的 `workspace` 可选，`sessionId` 取自动作上下文；
`update` 的 `workspace: null` 清成全局。动作只操作持久任务，不暴露 `declare` / `define`。

## 路由

`/dsh-invest-schedule/*`（loopback）：`GET/POST /tasks`、`GET/PATCH/DELETE /tasks/:id`、
`POST /tasks/:id/{run,pause,resume}`、`GET /events`（SSE）、`GET /status`。

## 已知限制

- 任务与运行记录分两条写；崩在中间会重跑同一个发生时点。处理器必须幂等。
- 宿主页开关目前不会在宿主页产生行：`ui-schedule` 的 `main/schedules` 是整页注册，
  没有行级 slot 或外部投影服务。
- 运行记录每个任务保留最近 50 条。
