# 26 · Executor Chat Conversation Core（D-45）

> **裁定（2026-11-22）**：executor 对话不继续扩展 `ChatRow[]`，也不直接复用官方
> `ui-chat` 的 React/target；自建一个 **reference-shaped conversation core**：
> keyed NodeStore、conversation group definition、Chat baseline、journal window。
> 设计细节见 [spec](../superpowers/specs/2026-11-22-executor-chat-conversation-design.md)。

## D-45

**executor chat 的数据层归 executor 自己，不归官方 ui-chat 应用。**

- 官方 `ui-chat` 是 LLM Agent Session 的 target；executor 的 Turn 由 clock tick 开启，
  没有 `user/message` / `assistant/step` / `tool/call`。
- 但官方对 **Node key、GroupDefinition、page/follow cursor、RemoteJournalStream**
  的所有权划分是可复用的设计，不是可复用的 message 语义。
- 因此：wire 类型放 `dsh-invest-executor-api`；Node/Group/Journal 放
  `dsh-invest-executor-session-ui/src/conversation-core/`；ChatView 只做 renderer。

**替代方案及否掉理由：**

| 方案 | 否掉理由 |
|---|---|
| 直接依赖 `@deepseek-ai/dsh-client-ui-conversation` / `ui-chat` | 绑 0.2.2-rc.3；需要 host slots/session/composer 服务；executor 没有 LLM 消息语义，壳与 composer 反而要重写 |
| 继续在 `ChatRow[]` 上补分页/SSE | 没有稳定 Node 身份、group state、journal cursor；每加一个交互都要重新从行数组回推 |
| 新建独立 npm 包 | 当前只有一个消费者；先放 session-ui 内部纯模块，等第二个 target 再抽包 |

**不可逆边界：**

- `clock/tick` 是 Turn 外的边界 Node；Turn header 用它，Turn footer 用 `turn-process`。
- page cut 包含开启下一 Turn 的 tick；TurnNavigator 锚 tick。
- SSE 从 `view/replace`/`view/patch` 改为 `opened`/`entry`；旧协议不长期保留。
- Node key 使用业务 id + seq 混合；生命周期 Node 合并，单例 Node 用 seq。


## 术语裁定

`turn/start` / `step/start` 是 executor session loop 的 Turn/Step，不是 agent session 的
LLM Turn/Step。executor step 的展示分类是 `executor`，不是 `agent`；只有
`action/call.actor = 'agent'` 的动作才显示 Agent 身份。

## D-46

**Node 是 rendering data 的唯一来源；`buildChatRows` 只作为迁移期 shadow。**

- 现有 `conversation-rows.ts` 仍从全窗口生成 `ChatRow`，NodeStore 只负责 key/group；这会让 NodeSource 的订阅只改变 seat 的重渲染，不改变数据 ownership。
- D-46 之后：Node 携带强类型 `data` + 只读 `presentation`；NodeKind renderer registry 决定视图；`NodeSeat` 只订阅本 key。
- 迁移期用 shadow 比较旧 rows 与新 renderer；parity 通过后删除 `conversation-rows.ts`。
- 不新增 wire 字段；presentation 完全在客户端组装。

这是 client-only、可回退但成本较高的结构裁定；理由见 spec
[2026-11-23-executor-chat-node-authority-design.md](../superpowers/specs/2026-11-23-executor-chat-node-authority-design.md)。
