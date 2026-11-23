# Executor Chat Node Authority / Renderer 设计

- **Status:** Proposed（由 2026-11-23 代码复核决定）
- **Related:** [executor-chat-conversation-design.md](./2026-11-22-executor-chat-conversation-design.md)、D-45
- **Scope:** 只补“已有 conversation core 到 UI”的最后一段，不重做 Journal/Baseline。

## 1. 复核结论

当前代码已经有：

- `JournalWindow` + `JournalSupervisor` + opened/entry
- `conversation-controller`（NodeStore + GroupSnapshot）
- Chat baseline、projection-only Node、runtime parity
- ChatView 的 NodeSeat 与 keyed source
- Tick header / Turn footer

但还缺：

1. **`conversation-rows.ts` 仍一次性跑 `buildChatRows` 全窗口**，再按 seq 反查 Node。NodeStore 是 key 的真相，不是 rendering data 的真相。
2. `NodeStore` 只有 `get/source/values`，没有 reference 的 `turnDataSource`、`bottomSource`、`processSource`。
3. `GroupDefinition` 是无状态重建，不是 reference 的 `ProcessState.accept/rebuild`；每次 replace 都重新分类。
4. 没有按 NodeKind 注册 renderer 的注册表；`NodeSeat` 拿到的仍是外层预计算 `ChatRow`。
5. Turn header/footer、process 行仍由 ChatRow 适配器画；Node 数据本身不携带 presentation。

所以“NodeStore 在架构里存在”，但 **renderer 仍由 row materializer 主导**。

## 2. 决定

### D-46：Node 是 rendering data 的唯一来源

- `ExecutorChatNode` 增加 `data`（按 kind 的强类型）和 `presentation`（只读、纯展示字段）。
- `ChatView` 不再调用 `buildChatRows` 生成整窗 rows；改为：
  - 遍历 `conversation.entries` 的 Turn/Group 顺序；
  - 每个 Node 通过 `NodeSeat` 订阅 `source(key)`；
  - NodeSeat 用 `node.data/presentation` 选择 renderer。
- `conversation-rows.ts` 删除；在删除前可作为 shadow parity 的旧路径。

### D-47：NodeKind renderer registry

新增 `conversation-core/renderers.ts`：

- `registerExecutorNodeRenderer(kind, renderer)`
- 核心注册 `clock-tick/turn-process/step/action/order/fill/approval/account/reconcile/system/error`
- 回退 renderer 只画 `unknown surface`，不伪造内容
- renderer 只拿 `node/view/t/mode`，不写数据

这对应 ui-chat 的 `register-node-renderers.ts`，但不引入官方 slot。

### D-48：NodeStore 补 reference 读数

- `turnDataSource(turn, kind)`
- `bottomSource(key)`（latest loaded exchange；executor 先返回 false）
- `processSource(key)`（turn-process presentation）
- 它们都是 identity-stable source；GroupDefinition 与 Turn header 不再通过父组件重算整窗。

### D-49：GroupDefinition 变成有状态状态机

- 保留当前 `buildExecutorGroups` 作为纯重建 fallback。
- 新增 `createExecutorGroupState()`：
  - `accept(nodes, turns)`
  - 只处理 changed/added/removed Node
  - 复用 `extendedGroup` 的连续成员规则
  - 输出 upsert/remove 的 `ExecutorGroupSnapshot`
- ChatView 用 group state 的输出；分页 prepend 不重建全部 group。

### D-50：Row materializer 只用于开发期 parity

- `conversation-rows.ts` 在 shadow 期间保留，用于比较：
  - 旧 rows 与 Node renderer 的可见顺序/数量
  - group membership
- parity 全部通过后删除，不进入发布路径。
- shadow 不比较 React DOM；视觉仍由 e2e 截图验收。

## 3. 数据契约（不新增 wire）

Node 的 `data`/`presentation` 在客户端组装，不改变 host wire：

```ts
type ExecutorNodeData =
  | { kind: 'clock-tick'; tickSeq: number | null; cause?: string; barCount?: number }
  | { kind: 'turn-process'; turn: number; status: TurnStatus; reason?: string; startSeq: number; endSeq?: number }
  | { kind: 'action'; actionId: string; name: string; actor: string; admission: string; target: ... }
  | { kind: 'order'; clientOrderId: string; status: string; ... }
  | ...
```

`presentation` 只存已解析的 t/语言无关字段（如 `turnNumber`、`time`、`category`），不存 JSX/HTML。

## 4. 迁移

1. 增加 `data/presentation` 到 Node builder；先保持 `conversation-rows` 不变。
2. 增加 renderer registry 和 NodeSeat 的 `render(node)` 分支；与旧 rows shadow。
3. 增加 NodeStore sources；GroupState 接入。
4. 切换 ChatView 到 Node renderer；保留旧 rows 只在 shadow flag。
5. 删除 `conversation-rows`；更新 e2e。

## 5. 验收

- `NodeStore.turnDataSource/processSource/bottomSource` identity-stable，只有相关 key 变更。
- 删除 `conversation-rows.ts` 后，所有现有 ChatView 内容测试仍通过。
- 10k events / 200 turns：Node build + group accept + first render < 现有 baseline 的 1.5×。
- e2e：Turn header/footer、group、approval、history、loadThrough、tab restore。
- shadow：旧 rows 与新 renderer 的可见顺序/数量/组归属一致；差异记录为 ticket 而非静默忽略。

## 6. 明确不做

- 不新增 host wire 字段；不把 presentation 放服务器。
- 不复用官方 `ui-conversation` 的 slot 系统。
- 不重写 trade tabs 的 view SSE。
- 不把 Node renderer 做成第三方插件注册面；先内建。
