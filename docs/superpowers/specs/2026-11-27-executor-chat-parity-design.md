# Executor 对话页对齐 ui-chat：可查找性、行内操作、过程可读性

Status: ready-for-agent
日期：2026-11-27
范围：`packages/client/dsh-invest-executor-session-ui`（对话页展示层）；`packages/client/dsh-invest-executor-ui`（行内动作契约，设计定稿、实现等第一个消费者）；`packages/dsh-invest` 客户端的偏好落盘（显示偏好，照 `nav-storage.ts`）。不动 wire、不动宿主 `config.ts`、不引新依赖。
参照：`references/deepseek-harness` @ `0.2.3-alpha.2`（`packages/client/ui-chat`）。

## 1. 结论

数据层已经对齐 ui-chat 的骨架（keyed Node、turn group、journal window、分页五态、TurnNavigator、阅读位置恢复、逐节点订阅）。剩下的是四类 UI 能力，按性价比排：

1. **可查找性**：已收起的 Turn 内容不在 DOM 里，浏览器 Ctrl+F / 屏读 / 原生全选拿不到。
2. **行内操作**：没有任何一条可以复制；也没有给第三方挂行内动作的座位。
3. **过程可读性**：没有"正在做什么"、没有本轮计时、空 tick 也有一个点了没反应的折叠控件。
4. **细节**：裸 `HH:MM:SS` 时间、多行正文被压平、未知事件丢 payload、chat 区没有一处 `aria-live`。

ui-chat 的 markdown / reasoning / tool call / token 用量 / 重试 / 分支 / 自然语言 composer **不是缺口**：executor 日志里没有对应事实（`packages/core/dsh-invest-executor-loop/src/loop.ts:11`「step/* 不再落日志」；`docs/invest/index.html:303` 明确「不是聊天…没有自然语言 composer」）。这一整排本轮不做，见 §5。

## 2. 现状：已经对齐的部分

| 能力 | ui-chat | 我们 |
|---|---|---|
| 稳定 Node 身份 / 逐节点订阅 | `conversation.chat.node` + `ChatNodeSeat` | `conversation-core/` + `NodeSeat` |
| turn 级分组与整轮折叠 | `ChatGroupSeat` / `TurnProcessNodeView` | `chat-fold.ts` / `ChatView.renderGroup` |
| 分页五态 + 按住松开 | `ChatView.tsx:258-278` | `ChatView.tsx:117-149` |
| 回到底部 / 未读 | to-bottom（`ChatView.tsx:306-317`） | `ChatView.tsx:713-733` |
| Turn 导航（含跳未加载轮） | `TurnNavigator.tsx` | `turn-navigator.ts` + `ChatView.tsx:661-711` |
| 阅读位置恢复 | `use-chat-reading.ts` | `chat-history-scroll.ts` + `chat-scroll-memory.ts` |
| 折叠动画 / reduced motion | `flow-motion.ts` | `styles.ts:846-866` |

这些不改；下面的改动都建立在它们之上。

## 3. 真缺口的证据

| # | 缺口 | 我们 | ui-chat 的做法 |
|---|---|---|---|
| G1 | 已收起 Turn 的内容不渲染 | `ChatView.tsx:496-503` 直接 `continue` | `hidden="until-found"` + `beforematch`（`flow-motion.ts:189`、`:537`、`searchable-hidden.ts:32`、`:41`） |
| G2 | 无行级操作 | 只有整会话摘要复制（`SessionHeader.tsx:63`） | `MessageIconActions.tsx:45-89`（复制 + 时钟 + 分支） |
| G3 | 组头只有分类计数，没有"正在做什么" | `ChatView.tsx:427-429` | `ChatGroupSeat.tsx:100-128`（活动 icon + shimmer 标题 + 运行细节） |
| G4 | Turn 控件只有状态 + 时间 | `executor-node-renderers.tsx:45-48` | `TurnProcessNodeView.tsx:22-58`（已完成 / 用时 / 播报） |
| G5 | 没有进行中的 running 行 | — | `RunningStatus.tsx:30-48` |
| G6 | 空 tick 也画可点控件 | `ChatView.tsx:507-521` | `TurnProcessNodeView.tsx:19` `canCollapse` |
| G7 | 未知事件丢 `data` | `chat-row-model.ts:519-521` 只留一句标题 | `MessageItem.tsx:425-436` `UnknownNodeView` + `JsonBlock` |
| G8 | 时间无日期 | `chat-row-view.tsx:86`、`:133`；`ChatView.tsx:400` | `message-chrome.ts:87-100`（同日 / 今年 / 跨年） |
| G9 | 多行正文压平 | `.chat-body` 无 `white-space`（`styles.ts:634`） | 走 `MarkdownText` |
| G10 | chat 区无播报 | 仅 `TrajectoryView.tsx:198`、`RecordsView.tsx:375` | `TurnProcessNodeView.tsx:36`、`RunningStatus.tsx:39`、`MessageItem.tsx:112/138/154` |
| G11 | 显示偏好只在内存 | `state.ts:3`、`:112`；`executor-session-page.tsx:126` | `chat-settings.ts:36-95` + `presentation-policy.ts:25-54` |
| G12 | 行内扩展只有整 kind 覆盖 | `node-renderers.ts:26-34` | 每行都有子槽（`register-node-renderers.ts:43-103`、`ChatView.tsx:118-123`） |

不做的两条：turn 导航的 prompt/response 预览（`turn-rail-items.ts:13-30`）需要 wire 加"这一轮干了什么"的摘要，`ExecutorTurnView` 只有 status/reason（`view.ts:317-331`）；每轮 token 用量（`TurnUsagePanel`）日志里没有 usage。见 §5。

## 4. 决策

### D-1 · 已收起的 Turn 留在 DOM，用 `hidden="until-found"`

已收起的轮次不再跳过渲染，而是给该轮的每一行加 `hidden="until-found"`：

- 折叠动画照旧（`closingTurns` 210ms，`ChatView.tsx:368-389`）；动画结束后行仍在，只是带上 `hidden`。行不参与布局，所以不需要 `max-height: 0` 的收尾。
- `beforematch` 挂在 chat 容器的捕获阶段（一个监听器，不是每行一个）。处理函数从命中的行读出该行的 turn/group（行上已有 `data-chat-anchor-key`，再补 `data-chat-row-turn` / `data-chat-row-group`），**只打开这两个**：`toggle-turn` + `toggle-group`。
- 揭示后我们自己做 `scrollIntoView({ block: 'center' })` 与 `focus()`（行常驻 `tabIndex={-1}`）：`hidden=until-found` 不会替我们展开被 `0fr` 裁掉的组体，浏览器也无从知道最终位置；不聚焦则屏读用户落在一个看不见的位置。
- 用户手动点开一个已完成的轮次时，分组仍是「历史组的默认收起」（两级展开不变）；`beforematch` 才同时打开命中行所在分组。
- 内容仍受 journal window 约束：只有已加载窗口里的轮次会留在 DOM，上限没有变大。

不采用「另存一份纯文本给搜索」：两份文本会漂移，而且 `beforematch` 揭开时仍然要展开轮次，省不掉展开逻辑。也不采用「整轮一个 wrapper」：`beforematch` 的目标会变成 wrapper，拿不到具体是哪一行，只能整轮展开，滚动位置和焦点都得猜。

### D-2 · 行内操作：内建复制先落，注册表等第一个消费者

内建复制做成行 aside 里的一个图标按钮，由纯函数 `chatRowText(row, t)` 产出要复制的文本：

```
{title}
{event · status · formatChatClock(time)}
{body}
{label}: {value}
...
```

- 只复制用户语义（标题/正文/字段/时间/状态），不复制 `row.id`/`seq`。
- 按钮始终在 DOM 里、可 Tab 到；视觉上只在行 hover / `:focus-within` 时出现。复制成功不弹 toast，失败静默（`navigator.clipboard` 不可用时按钮保留，点击无副作用）。
- 不做「选区浮层」：没有 composer，浮层里只剩复制，而浏览器原生复制已经覆盖。

第三方行内动作的契约**在本 spec 定稿**，但实现等第一个真实 provider 消费者（仓库规矩：没有当前消费者的抽象不落）。契约放 `dsh-invest-executor-ui`：

```ts
export interface ExecutorChatRowFacts {
  readonly kind: string
  readonly title: string
  readonly body?: string
  readonly time: number
  readonly fields?: readonly { readonly label: string; readonly value: string }[]
}
export interface ExecutorChatRowActionContext {
  readonly row: ExecutorChatRowFacts
  readonly view: ExecutorSessionView
  readonly t: Translate
}
export interface ExecutorChatRowActionContribution {
  readonly id: string // `<plugin>:<local>`，与 session tab 同规则
  readonly appliesTo?: (context: ExecutorChatRowActionContext) => boolean
  readonly component: (context: ExecutorChatRowActionContext) => ReactNode
}
export function registerExecutorChatRowAction(contribution: ExecutorChatRowActionContribution): () => void
```

`ExecutorChatRowFacts` 是结构类型，`ChatRow` 天然满足，所以契约包不依赖 session-ui；注册表形态照抄 `session-tabs.ts:72-96`（命名空间校验、重复 id 抛错、dispose 幂等、快照 + 订阅）。座位是行 aside 里的一个 DOM 位置：本轮的 T4 只在那里放内建复制，注册表落地时第三方动作排在它后面。

### D-3 · 过程可读性：实时标签 + 本轮计时 + running 行

- 组头（轮次进行中）：由 `liveProcessOf(nodes, t)` 给一句「正在请求 Binance」/「正在提交 {人类可读动作名}」/「正在等待行情」/「按时钟推进」（动作名走 `actionLabel`，不显示 `order.place` 这类 wire 名，`docs/invest/index.html:901`）。数据只取 `ExecutorChatNode.data`（action 的 name/actor、order 的 instrument/side、system 的 eventType、clock-tick 的 cause），不读 wire 外的东西。已收起的组仍显示分类计数。
- Turn 控件：open →「第 N 轮 · 进行中」；closed →「第 N 轮 · 已完成 · 用时 Xs」。时长从该 `turn-process` Node 的首末事件时间算（`node.events`），用已导出的 `formatSpan`（`trajectory-model.ts:225`），不再写第三个格式化函数。
- running 行：open turn 的末尾一行 `data-chat-running`，文案「正在执行第 N 轮 · 用时 Xs」，1s 定时器只挂在这一行；`view.status !== 'running'` 时该行不渲染（不冻结、不留位）。
- 空 process（`fold.groups.length === 0`）：画不可点的 label，不画 `aria-expanded` 按钮。

### D-4 · 消息时钟按日期分档

新增 `formatChatClock(time, t, now)`：同一本地日历日 → `HH:mm:ss`（executor 日志是秒级，同秒多事件常见，保留秒）；同年 → `M月D日 HH:mm`；跨年 → `Y年M月D日 HH:mm`。i18n 用三条模板（`executor.chat.clock.today/thisYear/otherYear`），不拼字符串。替换 `chat-row-view.tsx:70/86/133` 与 `ChatView.tsx:400` 的 `toLocaleTimeString`；`executor-node-renderers.tsx:14/34` 的轮次时间也走它。

### D-5 · 多行正文保形

`.chat-body`、`.chat-notice-detail`、`.chat-meta` 加 `white-space: pre-wrap`（保留 `overflow-wrap: anywhere`）。不做 markdown：日志里没有富文本，把纯文本按 markdown 渲染只会把 `*`、`_` 吃出意外格式。

### D-6 · 未知事件摊开 payload

`chat-row-model.ts` 的默认分支保留 `event.data`，行里给一个 `<details>`：标签「未知事件 · {type}」，内容是一段 `<pre>` 的 JSON，超过 2000 字符截断并追加「已截断，共 N 字符」。不引 `JsonBlock`：session-ui 对 primitives 的边界只有 `Menu`，为一个折叠块加依赖不划算。未知 **kind** 的 `data-chat-unknown-surface`（`ChatView.tsx:584-592`）保持不动。

### D-7 · 显示偏好：落盘在核心半，加"收起时机"

session-ui 的包边界是「不落任何存储」，所以偏好分两层，照导航偏好（`packages/dsh-invest/src/client/nav-storage.ts`）的现成做法：

```ts
interface ChatDisplayPrefs {
  mode: ChatMode            // detailed | balanced | compact，默认 balanced
  collapseTiming: 'completion' | 'next-input'  // 默认 completion
}
```

- 纯模型 + 归一化：`packages/dsh-invest/src/shared/chat-prefs.ts`（永不抛；坏值/旧版本降级成默认）。
- 落盘：`packages/dsh-invest/src/client/chat-prefs.ts`，键 `dsh-invest:chat-prefs:v1`，三处访问（getItem / setItem / JSON.parse）各自 try/catch，读不到就默认、写不进就不假装成功。
- session-ui 只收 props：`SessionUiState` 增加 `collapseTiming` 字段（跨组件 UI 状态仍只住 `state.ts` 的 reducer），`ChatView` 新增 `collapseTiming` prop；本包不读也不写存储。
- 核心页开机时用 prefs 初始化 `createSessionUiState`（`executor-session-page.tsx:194`），`set-chat-mode` / `set-collapse-timing` 之后写回。
- 不动宿主 `config.ts`：那是部署级 volatile 配置，不该为纯展示偏好加字段。
- `next-input`：轮次关掉时只标「待收」，下一次有新轮次打开时才真正收起（现在是一落 `turn/end` 就收，`ChatView.tsx:368-389`）。

### D-8 · 播报只报"整轮结束"和错误

chat 区加一个 `visuallyHidden` 的 `role="status" aria-live="polite"` 播报器，只在两件事上说话：Turn 关闭（「第 N 轮已完成」）和新增 `priority=high` 且 `tone=bad` 的行（「执行出错」）。不逐条事件播报：这是 journal，不是聊天。

## 5. 明确不做

- markdown / 代码围栏 / 图片 / 链接（日志没有富内容）。
- reasoning / system prompt / context injection / compaction / retry / maxTokens / branch。
- token 用量、TPS、TTFT、缓存命中（journal 没有 usage）。
- 自然语言 composer、本地回显、steering、选区→引用（`docs/invest/index.html:303`、`:948`）。
- step 行（`loop.ts:11` 有意不落日志）。
- turn 导航的 prompt/response 预览、每轮 usage pill（需要改 wire，单独判）。

## 6. 验收

单测（session-ui，import `src/**`）：

- G1：已收起轮的每一行在 DOM 里且带 `hidden="until-found"`；对某一行派发 `beforematch` 后，该轮与**该行所在分组**打开、该行获得焦点；手动点开轮次时组体仍收起；窗口外的轮次不渲染。
- G2：`chatRowText` 的字段顺序与省略规则（无 body / 无 fields / 无 status 各一条）；复制按钮 aria-label 走字典。
- G3/G4/G5/G6：`liveProcessOf` 的四类标签；closed 轮的「已完成 · 用时」；`view.status !== 'running'` 时没有 running 行；空 process 的控件不是按钮、没有 `aria-expanded`。
- G7：未知事件的 `<details>` 带 JSON；超长截断。
- G8：三个时间档（同日 / 同年跨日 / 跨年）；`now` 注入，不读墙钟。
- G9：样式表里有 `white-space: pre-wrap`（`styles.spec` 一类的静态断言）。
- G11：prefs 读到 / 缺失 / 抛错三种；`next-input` 下轮次关闭时不立即收、下一轮打开时收。
- G10：播报文本出现在 live region 里；普通行不播报。

e2e（`e2e/trading/`）：收起轮次后 DOM 里仍有该轮行、`hidden` 属性存在；展开后可见；复制按钮产出预期文本（mock clipboard）；running 行在轮次进行中出现、结束后消失。截图作为视觉证据。

性能：50 轮 / 1500 事件的窗口渲染用例，断言 hidden wrapper 数 = 窗口行数、无重复挂载、窗口外轮次不渲染。

## 6.1 实现进度（2026-11-27）

T1–T7 已落地：session-ui `vitest run` 50 文件 / 218 用例、两个 tsconfig 的 `tsc --noEmit`、核心 `build`（类名覆盖检查）与 `verify` 全绿；核心的 `tests/shared/chat-prefs.spec.ts`、`tests/client/chat-prefs.spec.ts`、两条 i18n 门禁全绿。

真页面 e2e 已恢复：夹具迁到 `session.jsonl` + v2 信封（`{v:2,seq,at,type,data}`），`33/36/37/39` 四条故事按新事件类型重写并通过。历史/折叠故事用 `seedJsonlSession({ synthetic: true })` 直接写一份 `created` 日志——活跃会话的 writer 握着自己的 seq，外部 append 会和它的 tick/stop 撞号。§6 的 e2e 清单（收起后仍在 DOM、beforematch 揭示、复制、running 行）以 36/37 的截图为准。

## 7. 实施顺序

1. D-1（可查找性，纯 ChatView + 测试）。
2. D-5 / D-4（样式与时钟，两个小改可以同 PR）。
3. D-3（实时标签 / 计时 / running / 空 tick）。
4. D-2（内建复制；注册表等消费者）。
5. D-6（未知 payload）。
6. D-7（偏好持久化 + 收起时机）。
7. D-8（播报）。

## 8. 拆件

| ticket | 内容 | 状态 |
|---|---|---|
| `01-collapsed-turn-findability` | D-1 可查找性 | ready-for-agent |
| `02-message-clock-and-multiline` | D-4 时钟分档 + D-5 多行保形 | ready-for-agent |
| `03-live-process-and-turn-clock` | D-3 实时标签 / 用时 / running / 空 tick | ready-for-agent |
| `04-row-copy` | D-2 内建复制 | ready-for-agent |
| `05-unknown-event-payload` | D-6 未知事件 payload | ready-for-agent |
| `06-chat-display-preferences` | D-7 偏好落盘 + 收起时机 | ready-for-agent |
| `07-chat-announcer` | D-8 polite 播报 | ready-for-agent |
| `08-row-action-registry-deferred` | D-2 注册表（等第一个消费者） | needs-triage |

路径：`.scratch/executor-chat-parity/issues/`。

## 9. 难以回退的决定

1. **D-1**：已收起轮次的 Node 常驻 DOM，长会话的 DOM 规模从"可见行"变成"窗口内全部行"。这是 ui-chat 的做法，也是 Ctrl+F 能工作的唯一办法；如果以后窗口放大到 10k 事件，得先解决窗口大小，而不是回退到不渲染。
2. **D-2**：注册表一旦发布就是第三方依赖面，`id` 命名空间与 context 字段很难改；所以先只落内建复制，契约等真实消费者。
3. **D-7**：localStorage 键一旦写进用户机器，就像 `dsh-invest:nav:v1` 一样带迁移成本；字段只增不改名。它必须留在核心半（session-ui 不落存储），别为了方便搬回展示包。
