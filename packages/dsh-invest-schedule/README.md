# dsh-invest-schedule

DSH 插件：invest 的**自动化任务**。到点运行一个具名处理器（executor tick、行情预警、
复盘判定、事件提醒），不新建对话。

## 边界

- **本包投递处理器**。任务记录存 `handler` 与 `payload`；处理器由功能包通过
  `ctx.investSchedule.registerHandler(id, fn)` 注册。
- **宿主 `ctx.schedule` 投递对话**。要“到点发一句话给用户”时创建宿主任务；本包不维护
  Session 收件箱，也不把任务伪装成宿主任务。
- 存储是全局的：任务不属于某个工作区，但记录里存 `workspace` 供处理器取上下文。
  工作区消失时任务标为 `disabled`，不删除。

## 语义

- 时间规则输入共六种：`cron`、`rrule`、`once`、`every`、`daily`、`weekly`。
  存储与引擎仍只认 `cron` / `rrule`：`daily` / `weekly` 折成等价 cron，`once` 折成
  `FREQ=DAILY;COUNT=1`，`every` 折成 `FREQ=MINUTELY;INTERVAL=…`。两者都保留权威
  表达式与已提交的 `scheduledAt`；等价编辑不移动发生时点。
- 重启或错过窗口只补跑最近一次；处理器必须幂等。
- 同一任务同时只跑一个实例；单次执行 60 秒上限。
- 失败按 30s × 2^(n-1) 退避，上限 6 小时；连续 5 次后 `disabled` 并在界面显示。
- 编辑用 `expectedUpdatedAt` 做 CAS，不一致返回 `schedule_conflict`。

## 存储

`defineDomain({ name: 'dsh_invest_schedule', version: 1, layout: 'per-record' })`，两张表：

| 表 | 内容 |
|---|---|
| `tasks` | 任务记录（timing、rule、scheduledAt、status、failures、lastResult、workspace） |
| `runs` | 每次执行的记录（trigger、occurrenceAt、耗时、错误） |

`rule` 是用户输入的原始形态（可选）；老记录没有它，按规范化后的 `timing` 编辑。
`ctx.storageDomain.open(spec)` 挂在 `ctx.effect` 里，卸载时 `close()`。读是同步内存读，
写按 domain 的唯一写链排队；界面只在 `domain/changed`（经 SSE）后重读。

## 界面

「我的 → 自动化任务」是一张**发车板**：左列是下次触发的钟点与相对日，任务按它排序
（自定义任务一组，只读的「应用内置」一组）；全页只有一个「下一个」用品牌蓝标出。
空态是三条与真实行同构的推荐任务。

点一行压栈进**任务详情页**：先给下次触发的钟点、相对日与每秒跳动的倒计时（最后一小时转
强调色，到点转「已到点」），再是规则原文与执行/暂停/删除，然后是
**执行历史**（最近若干次的状态带 + 按时间倒序的逐次记录：触发方式、耗时、结果、错误），
最后是处理器/工作区/时间信息。内置任务的详情同页只读，展开声明方给的子项。

新建与编辑各走**编辑器页**：时间规则先选「每天 / 每周 / 间隔 / 一次性」，cron 与 RRULE
仍可填原文；保存后回栈。三个页面都是页面栈里的整页，窄屏与全屏同一套版式。

设置里的「在宿主的自动化任务页显示」是**实验**：开关只保存本机显示偏好。

## 动作

`schedule.list`、`schedule.create`、`schedule.pause`、`schedule.resume`、`schedule.run`、
`schedule.lastResult` 注册进核心的 `investActions`。

## 路由

`/dsh-invest-schedule/*`（loopback）：`GET/POST /tasks`、`GET/PATCH/DELETE /tasks/:id`、
`POST /tasks/:id/{run,pause,resume}`、`GET /events`（SSE）、`GET /status`。

## 服务面

`ctx.investSchedule` 与任务/声明共享同一份状态：

| 方法 | 用途 |
|---|---|
| `registerHandler(id, handler, { title })` | 注册处理器；`title` 是界面展示名 |
| `create` / `update` / `pause` / `resume` / `remove` / `runNow` | 任务读写 |
| `list` / `view` / `runs` | 只读投影 |
| `handlers` / `declarations` | 可选处理器与内置声明 |
| `subscribe(listener)` | 任务或声明变化；同一拍合并成一次通知 |

宿主侧消费者声明 `export const inject = ['investSchedule']`，即可在
`apply(ctx: InvestScheduleHostCtx)` 里直接 `ctx.investSchedule`。

## 声明内置任务

已经拥有自己 timer 的模块（catalog 刷新、行情湖、执行会话时钟）不必把任务搬进本包，
只要把状态声明出来，页面会在「应用内置」分节里只读展示：

```ts
import type { InvestScheduleHostCtx } from 'dsh-invest-schedule'

export const inject = ['investSchedule']

export function apply(ctx: InvestScheduleHostCtx): void {
  ctx.investSchedule.declare({
    id: 'acme:nightly-sync',
    owner: 'dsh-invest-provider-acme',
    title: { zh: '夜间同步', en: 'Nightly sync' },
    cadence: { zh: '每天 02:00', en: 'Daily at 02:00' },
    status: () => 'active',
    nextAt: () => nextRunAt,
  })
}
```

服务是**可选**的插件（用户可能没装），那时不要把它写进 `inject`，改用
`ctx.inject(['investSchedule'], (injected) => { ... })`，缺席时什么也不做。

声明不创建 timer、不写本包 domain、不参与失败退避；调度与失败处理仍归声明方。
没装本插件时 `ctx.inject` 不触发，声明方的定时器照常运行。

## 注册处理器

```ts
ctx.investSchedule.registerHandler('executor.tick', async ({ task, occurrenceAt, signal }) => {
  // 处理器必须幂等：崩溃恢复时同一个 occurrenceAt 可能再来一次。
  // signal 在 60s 超时或服务卸载时 abort。
  await runTickFor(task.workspace, occurrenceAt, signal)
})
```

`task.workspace` 就是记录里保存的工作区路径；处理器按它取上下文。

## 处理器的四个内置名

`executor.tick`、`market.alert`、`review.judge`、`event.remind`。没有注册实现时，它们分别
发出 `invest-schedule/tick`、`invest-schedule/alert`、`invest-schedule/review`、
`invest-schedule/remind`。功能包可以注册同名处理器覆盖事件桥。

## 已知限制

- 任务与运行记录分两条写；崩在中间会重跑同一个发生时点。处理器必须幂等。
- 宿主页开关目前不会在宿主页产生行：`ui-schedule` 的 `main/schedules` 是整页注册，
  没有行级 slot 或外部投影服务。
- 运行记录每个任务保留最近 50 条。
