# Executor chat run-log parity

Status: in progress

## Goal

把 `docs/invest/ui-next.html` 的 compact run-log 布局落到
`packages/client/dsh-invest-executor-session-ui`，覆盖 10 个 fixture 用例，
并为每个用例产出设计稿/实现并排截图。

## Source facts

- `.chat-inner`：760px 居中，padding 14，内容区 732。
- `.turn-head`：0 基线，margin 24 0 8，padding-top 12，border-top 1。
- `.turn-trigger`：gap 6，字号 10.5；`.turn-meta` margin-top 5，gap 7，字号 10。
- `.msg-row`：26px + 1fr，gap 10，margin 14 0；头像 26；sender 从 +36 开始。
- `.sender`：只有角色名，margin-bottom 4，字号 10。
- `.bubble`：宽 696，padding 10 12，边框 1，圆角 10，字号 14。
- `.system-wrap`：全宽，margin-top 10；`.system-pill` 高 28，padding 5 8，字号 11。
- actor cards 在系统过程条之前；审批摘要留在 chat，动作在 dock。

## Tasks

- [x] 卡片撑满 696，`box-sizing: border-box`。
- [x] 消息行 26px/10px 网格，+36 基线；头像 26。
- [x] Session 卡改为消息行：头像在外，卡片从 +36 开始。
- [x] turn-head 的 margin/padding/border，trigger gap 6，meta margin-top 5。
- [x] actor cards 移出 process fold；系统过程排在 actor cards 之后。
- [x] stop/failed/reconcile 的 turn outcome；failed cause 读取 cycle/start。
- [x] 系统过程头 28px / 11px；系统行改 compact log 56/10/1fr。
- [x] 日期去掉横线，margin 4 0 4 36。
- [x] 时间移出 sender 行，放进卡片 head；sender 行回到 16px。
- [x] 卡片字号、系统过程头 28/11、meta 5px。
- [x] 失败系统行分类：错误 / 对账。
- [x] dock shell 16 圆角、42px head、42px tab 下划线、26px fold。
- [x] 10 个 fixture 用例 e2e（US-42）。
- [x] `scripts/chat-case-pairs.mjs` 生成 10 组并排截图。
- [x] main fixture 补 t1/t2 两轮，贴近设计稿的三轮。
- [x] agent fixture 补 Agent 处理中、尝试次数、查看会话。
- [ ] agent 的 SLA/5s 回报/手动接管仍缺数据面。
- [x] failed 系统过程分类文案：错误 1 次、对账 1 次。
- [ ] 真实 DSH 的 approval → dock e2e。
- [ ] 10 个用例的真实 DSH e2e。

## Verification

- package: `tsc` 双配置通过；`vitest run` 244 passed。
- e2e: US-42 10-case passed；US-41 曾在 DSH 启动/下单 ticket 处失败，
  失败点在 UI 之外，下一轮重跑。
