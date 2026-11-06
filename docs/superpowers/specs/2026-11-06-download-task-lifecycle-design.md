# 下载任务生命周期与观察面（参考 dsh-jobs）

日期：2026-11-06
参考：`references/deepseek-harness` @ `fcc0ad4621`（`dsh-v0.2.2-rc.1-811-gfcc0ad46217`）

## 目标

借 dsh-jobs 的**生命周期、一次性结算、进度/终止原因、人类可读耗时**，
补上下载任务目前缺的「完成时间、终止原因、运行中进度、已完成/进行中分组」。

不复制 dsh-jobs 的进程内 JobRegistry：湖的权威仍是 Intent / part / tail /
attempts 文件；新增的只有一份**派生终态事实**，不是第二套执行状态。

## 范围

本设计只覆盖 P0/P1/P3：

1. 一次性任务（range/latest）的终态结算；
2. `IntentView` / `TaskView` 的 `startedAt`、`finishedAt`、`detail`、`lastAttempt`；
3. UI 的进行中/已完成分组、耗时、终止原因；
4. 删除二次确认。

不包含（另立计划）：

- 事件流替换 5s 轮询（transport 子系统）；
- attempts 保留上限/`lossy` 读；
- 按 owner/任务数的准入队列。

## 决策

### 终态只记 `done`

dsh-jobs 有 `completed/killed/failed`；下载的 `blocked/failed` 是可重试的，
不是终态。因此 settlement 只记 `done`：

```ts
interface Settlement {
  readonly status: 'done'
  readonly finishedAt: number
  readonly detail?: string
}
```

`follow` 永不结算；`paused` 不清 settlement；`delete` 删除 settlement；
`extend` 的旧 Intent 保留它已经发生的 settlement（如果已完成）。

### 什么时候结算

- `latest`：已有 completion 时，`finishedAt = completion.at`；
- `range`：整圈没有 work（多窗口 Intent 要等扫描游标走完一圈、整圈都没有活，可能跨多拍；
  不是字面意义上的一拍）、未被 pruned、所有目标序列在
  `[targetStart, targetEnd]` 上 `completeCoverage` 为真，**且**冻结的
  `target.to` 不落在未收盘的 bar 里（`target.to < lastClosedBar + TF_MS`）时，
  `finishedAt = now`；
- 首次写入胜出，后续 tick 不再改。

`range` 不靠 UI 的 coveragePct 判断；必须走与调度器相同的 coverage 事实，
避免「索引短暂读不到 → done 退回 running」。开区间守卫让「下载到今天」多等最后一根
bar 收盘：24×7 市场上是一个周期，日历市场上这根 bar 对应一整个交易日，所以最多会晚
一个 session 结算；换取 `done` 后不会再出现请求范围内的新 bar。

### 投影字段

`IntentView` / `TaskView` 增加：

```ts
readonly startedAt: number
readonly finishedAt?: number
readonly detail?: string
readonly lastAttempt?: {
  readonly at: number
  readonly outcome: 'bars' | 'empty' | 'error'
  readonly code?: string
  readonly message?: string
}
```

- `startedAt = intent.createdAt`；
- `finishedAt` 只来自 settlement；
- `detail` 优先 settlement.detail；未结算时才回退最近 attempt 的 message。
  已结算但没写 detail 时不拿结算前的旧错误当完成原因；
- `lastAttempt` 是该 Intent 最近一条 attempt（不是 retry 事件）；
- `TaskView.finishedAt` 只在**所有成员 Intent 都 done 且有 finishedAt** 时取最大值；
- `TaskView.startedAt` 取所有成员的最小 createdAt；
- `lastAttempt` 取成员里 `at` 最大的那条。

### UI

- 任务列表分「进行中」和「已完成」两段；`done` 才进已完成段；
- 某一段在本页没有卡片时不渲染该段（标题数量仍按整段算），避免分页边界出现空标题；
- 进行中卡片显示耗时、`seriesDone/seriesTotal`、最近 attempt 的一句话；
- 已完成卡片显示完成时间与总耗时，不再显示 Pause；没有 `finishedAt` 的历史 done 卡
  耗时显示 `—`，不拿当前时间冒充总耗时；
- 删除按钮两段式：第一次进入 `armed`，3 秒内第二次才发请求；请求期间按钮禁用并
  显示「删除中」，失败时详情不收起，错误条留在页面上；
- 使用官方 `Button/Tag/Pill`，不新增自定义控件。

### 读侧与只读

- settlement 只在 writer 实例的 scheduler tick / delete 中写；
- 结算按 Intent 收窄 attempts：同一序列上别的 Intent 的 fatal/empty 不把本 Intent
  的 `done` 卡卡在「没有 finishedAt」；
- 只读实例（另一个 writer 持锁）不写 settlement，投影仍可读已有 settlement；
- settlement 文件损坏时**存储层**照实抛，不回落成空、不覆盖坏文件；调度器仍会冻结
  latest completion（completion 是独立事实），只是不写 settlement；
- 读它的四个消费者（调度器、任务列表、删除、读面回填）各自兜底：告警后按「没有
  结算」继续，因为结算只是派生的展示事实 —— 坏文件不能挡住下载、任务列表或删除。

## 测试判据

- 首次 settlement 后第二次 tick 不改变 finishedAt/detail；
- 被 pruned 的 range 不结算；
- 0 个可用序列/空窗口不结算 done；
- 删除 Intent 同时删除 settlement；
- 只读实例 tick 不写；
- TaskView 混合 done/running 的组不出现 finishedAt；
- UI 分组、耗时、detail、两段删除各有断言。

## 后续计划

事件流（`/lake/events`）、attempts retention、准入队列分别单独计划；它们不改变
本设计的文件格式，settlement 是它们未来投影的稳定终态输入。
