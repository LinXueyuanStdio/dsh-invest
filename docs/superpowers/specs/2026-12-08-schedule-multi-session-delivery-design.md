# 自动化任务的多会话直接投递设计

Status: implemented (2026-12-08)
Date: 2026-12-08
Owners: dsh-invest schedule
Related: [schedule 设计](../../schedule/index.html)、[价格预警设计](./2026-12-06-price-alert-design.md)、`packages/dsh-invest-schedule/src/host/session-delivery.ts`

## 1. 为什么做

事件提醒和价格预警原来的 `delivery: 'host'` 会在命中后用
`ctx.schedule.create` 建一条 `max(now, 命中) + 5s` 的宿主一次性任务，再等宿主运行时
把消息塞进会话。这条链路把「发一条消息」包装成「建一个定时任务」，多等 5 秒，还会在
宿主的任务列表里留下一条只投递一次的任务。

用户要的是：知道会话 id 就直接投进会话；一个提醒可以同时投给多个 agent 会话，
也可以谁都不投（只留给自己在页面看）。

## 2. 需求

1. 事件提醒与价格预警的投递目标是一份**可空的 agent 会话 id 列表**。
2. 空列表只记录命中，不建会话、不调用任何投递。
3. 非空时命中直接写进每个目标会话，每个目标一条投递结果。
4. 离线与已归档会话：不激活、不唤醒，只在绑定界面标注状态。
5. 子 agent 会话可以绑定；命中时只在它的 agent 存活时投递，死掉就跳过，不建会话、不唤醒。
6. 删除 `ctx.schedule.create` 这条一次性宿主任务链路。

## 3. 数据模型

事件提醒的 `payload.spec` 与价格预警的记录都使用：

```ts
agentSessionIds?: string[]   // 0..16，去重
```

命中记录不再有单值 `delivery`，改为一组：

```ts
deliveries: Array<{
  agentSessionId: string
  status: 'delivered' | 'skipped' | 'failed'
  messageId?: string          // delivered
  reason?: string             // archived / offline / flush / 错误摘要
}>
```

旧记录里的 `delivery: 'inbox' | 'host'` 与 `sessionId` 保留为**只读解码字段**：domain
要求当前 schema 能读所有已存行；新写入不再产生它们。运行时把
`delivery: 'host' + sessionId` 归一成 `[sessionId]`，`inbox` 归一成空列表。

任务的 `sessionId` 只表示创建它的会话，不再承担投递目标。

## 4. 直接投递

`host/session-delivery.ts` 提供唯一投递口：

```ts
deliverToAgentSessions(
  { targets, message(agentSessionId, messageId) },
  { agents, sessions, archived, newId? },
): Promise<DeliveryTargetResult[]>
```

每个目标按顺序处理：

1. 在 `workspaceRegistry.archivedSessionIds` 里：`skipped / archived`。
2. `ctx.agents.get(id)` 没有活 agent：`skipped / offline`。
3. `agent.followup(message)` 抛错：`failed`。
4. `ctx.sessions.flush(agent.session)` 明确返回 false 或抛错：`failed`。
5. 其余：`delivered`，带 `messageId`。

投递口不 import 会话激活面，不调用 `sessionController`，因此离线会话不会被拉起。

## 5. 绑定界面

`/dsh-invest-schedule/agent-sessions` 返回：

```ts
{ id, live, status?: 'idle' | 'running', archived, subagent }
```

来源是 `sessionPersistence.list()`、`ctx.agents.list()` 与工作区归档表；只读。
客户端用 `ctx.sessions.list` 的标题合并显示。事件编辑器与价格预警编辑器用同一份
`SessionTargets` 多选：已选目标显示为 chips，打开选择器列出全部会话，按状态标注
离线 / 已归档 / 子 agent。任务详情与价格预警详情只读展示同一组 chips。

界面文案只保留字段标签、状态与操作。

## 6. 动作与接口

- `me.schedule.event-alert.create`：`payload.spec.agentSessionIds` 省略时用调用方会话
  作默认，显式 `[]` 只记录。
- `me.schedule.event-alert.update`：省略时保留当前目标，显式 `[]` 清空。
- `me.schedule.price-alert.create`：省略时用调用方会话作默认，显式 `[]` 只记录。
- `me.schedule.price-alert.update`：省略时保留当前目标，`[]` / `null` 清空。
- `ctx.investEventWatch.subscribe(spec, { agentSessionIds?, workspace? })`：spec 已给
  目标时以 spec 为准。

## 7. 已知边界

- 绑定界面的在线/归档状态是拉取时的快照；发送时另做一次存活检查。窗口重新聚焦或在
  选择器里再次打开会重拉。
- 归档识别依赖 `workspaceRegistry.archivedSessionIds`；没有该服务的部署里归档会话按
  离线处理。
- 旧 `delivery: 'host'` 且没有 `sessionId` 的订阅，迁移后成为只记录。
- 投递失败不重试；一次命中只投一次。

## 8. 验证

- 包内：目标归一化与旧数据回退、多目标投递、离线/归档跳过、子 agent 离线跳过、
  `followup`/`flush` 失败、目标多选与清空、`/agent-sessions` 清单、每个目标的命中徽章。
- e2e：事件提醒建订阅 → 立即执行 → 命中直接投递；事件表单字段回填；价格预警命中、
  toast 与暂停。
