# 策略 tab 打开延迟调研（2026-11-23）

> **Status: 已修复（2026-12-05 核对）**。30 多秒的等待已消掉：执行器清单不再堵
> 策略页、JSONL 恢复不再退回详情、空投影 2 s 收口、会话读有失败出口。剩余优化
> （`/sources` 拆轻、预取、精简 wire）见
> [`28-strategy-tab-fast-open.story.md`](../../e2e/packages/executor-session/28-strategy-tab-fast-open.story.md) §6。

> 现象：点击「策略」后，到出现可见内容、再到自动恢复当前会话绑定的 Executor Session 页，
> 实测等了 30 多秒。正常预期是秒开。
>
> 本文只做链路测量与归因；用户体验的验收口径写在
> [`e2e/packages/executor-session/28-strategy-tab-fast-open.story.md`](../../e2e/packages/executor-session/28-strategy-tab-fast-open.story.md)。

## 0.0 追加结论（2026-11-23 10:00，已定位到 10 秒）

用户补充「还是会卡在『正在读取交易状态…』大概 10 秒」。这句话直接指向
`trading.loading`（`i18nZh.ts:625`）＝ 策略页的 `state === undefined`，也就是
`readState()` 那一枪没有回来。根因**不是** `/trading/state` 慢，而是同轮发出的
`/trading/executors` 把宿主事件循环占住了：

- 本机桌面端注册了 **222 个 executor**；
- `/trading/executors` 原来在**每个 executor 的 map 里**各调一次
  `options.lake.cache.allSeries()`（`routes.ts:503` 旧实现）；
- 行情湖 `series_state` 有 **7104 行**（`~/.dsh/invest/lake/_cache/lake.sqlite`），
  于是这条路由是 222 次 SQLite 全表扫描 + 222 × 7104 次 `parseSeriesId`；
- 实测（桌面宿主、warm）：`/trading/executors` **3.65 s**；同时发
  `/trading/state`，它要等 **3.34 s**（单独发是 16-29 ms）。冷启动/更多序列时
  就是 **10 s 级**。
- 桌面宿主日志的证据：`/trading/executors` 快、`/trading/state` 被堵在同一个
  同步事件循环后面。

这是**同步 CPU 把 Node 单线程占住**，所以客户端 10 s timeout 到点后页面仍停在
`正在读取交易状态…`（`trading-api.ts:596-602` 是 10 s，正好对上）。

修复（已落地，见 §4 P0 / 代码）：

1. **策略页不再在挂载时读 `/trading/executors`**：它只在「模拟交易」管理页
   （`simulatorOpen`）打开时读一次，读过就复用。策略页的首轮请求从 6 条降到 5 条，
   去掉最贵的 2-10 s 那条。
2. **`/trading/executors` 只读一次湖序列表**：先 `allSeries()` 一次、按
   `venue + marketType` 建索引，再按执行器查表；O(executors × series) 变
   O(series + executors)。222 个执行器从 222 次全表扫描降到 1 次。
3. 回归测试：`tests/host/trading/routes.spec.ts` 钉住「不管几个执行器，
   `allSeries` 只调一次」；`tests/client/trading-workspace-page.spec.tsx` 钉住
   「策略页挂载不读执行器清单」。

修复后同口径基准（真实 lake 副本、7140 条 series、222 个 executor）：
`allSeries()` **20.4 ms**，整条 `/trading/executors` **29.9 ms**（旧实现 3.65 s，
约 120×）。策略页挂载时不再发这条请求。

---

## 0. 结论（先看这一段）

1. **不是某一个函数慢 30 秒。** 这条链上有 6 个串行的「等数据」闸门，每个都只画一行
   `正在读取` 或一个骨架，没有“先给已缓存的内容”的兜底。任何一段变慢，用户看到的就是
   长时间空白。
2. **当前工作树（build 2026-11-23 01:01）冷启动实测并不慢**：策略列表 65 ms，
   点开会话页 342 ms、正文 402 ms（真实 8.8k 事件 / 1359 轮的会话数据）。
   所以 30 秒不是这条链的固有成本，而是某个闸门被拖住了。
3. **运行中的桌面端用的是旧产物**：`/health` 报 `build: 2026-11-22 15:36:06`，
   而 20:13 的 `perf(client): 减少行情帧、倒计时与轮询驱动的整页重渲染` **没有进这个 build**。
   用户在 00:48 遇到的 30 秒，很可能有一部分已经被 20:13 的提交改掉了。
   **第一步应该是用新 build 复测**，而不是直接归因。
4. 但即使在新 build 上，仍有四个**确定**的体验缺陷会把“慢”放大成“像坏了”：
   - 恢复 JSONL 会话时，保存的 `session` 视图**打不开整页**（静默退回策略详情）；
   - 自动压栈 effect 在 `state` 未到时先压、`state` 到了发现是 JSONL 会话又把它退掉；
   - 策略投影为空时，最多重试 20 次、合计 **18.05 s**，期间只有一行加载文案；
   - Executor Session 页的首个 `view` 请求**没有 timeout、没有重试**，
     骨架可以无限转；而策略页的 `trading` 请求有 10 s timeout，两层兜底口径不一致。
5. 另外两个“每次都多付”的成本：`/sources` 每次进策略页都拉 **530 KB**（首屏只需要 id→label），
   `/executor-sessions/:id` 每次开页都传 **216 KB / 1359 轮**（而首屏只画一页）。

### 0.1 10 秒那一段的时序（实测）

```
t+0      浏览器同一轮发出的 6 条请求：
         /executor-sessions, /trading/state, /trading/approvals,
         /settings, /sources, /trading/executors
t+0..3.4s  /trading/executors 在宿主同步循环里跑完 222 × 7104 次解析
          /trading/state 被堵在事件循环后面（实测 3.34 s）
t+3.4s    state 回来，页面从「正在读取交易状态…」变成列表
```

冷启动时 SQLite 页缓存与 1.3 GB 湖目录更慢，3.4 s 会放大到 10 s+；客户端的
`AbortSignal.timeout(10_000)` 到点后仍可能因为请求在宿主排队而没有结果，
表现就是用户说的「卡在 10 秒」。

### 0.2 同一轮继续落的 P0（2026-11-23 09:58）

- **恢复 JSONL 会话**：`pageSession` 现在认 `jsonlSessions`（以及列表尚未读完的一帧），
  保存的 `{kind:'session'}` 不会因为 legacy `state.executorSessions` 里没有就被退掉；
  `openJsonlExecutorSession` 也会把这条路径写回 `view`，下次回来才真的能恢复。
- **空投影重试**：加 2 s 总预算（`emptyRetryStarted`），到点落成可交互空列表，
  不再白烧 20 次 / 18.05 s。
- **详情页竞态**：`detailStrategy` 守卫——`state` 未到或策略已删时退回列表，
  不再用 `strategy!` 硬渲染（之前会抛 `Cannot read properties of undefined (reading 'id')`）。
- **Executor 读取时限**：`executor-session-api` 的 JSON 读取 view/history **5 s**，
  创建/提交 **30 s**；超时走页面已有的可重试错误，骨架不会无限转。
- 新用例：JSONL 恢复、2 s 预算、策略页不读执行器清单、首帧骨架；
  `tsc -p tsconfig.json` 通过。
- **首帧骨架**：`state` 未到时画列表骨架（复用 `dsh-invest-board-skeleton`），
  加载文案放在 `aria-label`，不再是单行 `正在读取交易状态…`。

### 0.3 执行器清单分页（2026-11-23 10:10）

`/trading/executors` 现在支持游标分页与过滤：

```
GET /trading/executors?limit=40&cursor=<last-id>&mode=paper&venue=binance&marketType=spot&q=...
→ { executors: ExecutorInfo[], hasNext: boolean, nextCursor?: string }
```

- **兼容**：不带 `limit` 时仍返回全量，`hasNext:false`；旧客户端不受影响。
- 游标是上一页最后一条执行器的 **id**（不透明）；id 不在当前过滤结果里时从头开始，
  客户端按 id 去重。`limit` 上限 200。
- 服务端先过滤、再切片、**只对当页**建一次湖序列索引；空页不读湖。
- 客户端 `useExecutorPager`（`src/client/executor-pager.ts`）：
  - 首屏只取一页；
  - 拿到 `hasNext` 后 `requestIdleCallback` **空闲预取下一页**；
  - 哨兵（`SimulatorPage` 底部 `simulator-more`）进入视口时 `loadMore`，
    有预取页直接合并、不再发请求；
  - 过滤/页大小变化时 generation 自增，旧响应丢弃；按 id 合并，不重复。
- 按页加载的地方：
  - **模拟交易管理页**（浏览全部，哨兵自动加载）；
  - **回测/实时启动弹窗**的 paper 执行器选择（`mode=paper`，20/页；聚焦 select 并入
    预取页，未加载的用「加载更多」追加；live/testnet 账户的执行器信息按 id 精确查
    一页，旧 host 才退回全量）。
- 仍读全量：图表下单面板/票据、账户设置、旧工作区、agent `executor.list` ——
  它们是**匹配/选择**，需要完整集合，分页反而要多打几枪。路由已支持
  `venue/marketType` 过滤，后续可以按图表标的市场收窄。

**为什么之前会卡**：`/trading/executors` 的完整读取在策略页挂载时发生，222 个执行器
× 7104 条湖序列同一轮同步扫描；现在策略页不读它，读它的管理页也只读一页的索引。

## 1. 点击之后到底发生了什么

入口：右侧栏「投资」tab 内的一级导航「策略」（`data-nav-id="strategy"`）。
点击 → `InvestTab` 的 `onSelect` 发 `ui.nav.switch` → `shell.navigate(id)` →
`ShellBody` 把正文换成 `TradingWorkspacePage`（`src/client/index.ts:482-501` 注册）。

### 1.1 渲染链路（按发生顺序）

| # | 步骤 | 代码 | 首帧可见内容 |
|---|---|---|---|
| R1 | 导航高亮、正文切到工作区 | `shell.navigate` / `ShellBody`（`components/invest-tab.tsx:295-330`） | Header + 导航 |
| R2 | `view` 从 localStorage 恢复 | `trading-workspace-page.tsx:205`（`restoreView(sessionId)`） | 取决于保存的是 list / strategy / session |
| R3 | 首次 render | `trading-workspace-page.tsx:962-1007` | `state === undefined` 时只有一行 `t('trading.loading')`（973 行），没有骨架、没有列表 |
| R4 | mount effect 并发读：state + approvals / JSONL 会话列表 / 设置 / `/sources` / 执行器 | 366-478、206-223、594-627、268-281 | 都还没回来 |
| R5 | `state` 到了 | 433-465 | 列表或策略详情 |
| R6 | 汇总指标（N+1 被收敛成一次） | 443-464（`readExecutorSessionSummaries`） | 列表里的 Duration/PnL |
| R7 | 自动压栈 effect | 725-769 | 若 `view.kind==='session'`，执行 `pages.open` |
| R8 | `PageStackView` 挂载整页 | `pages/page-stack-view.tsx:46-...` | 整页壳（若有） |
| R9 | Executor Session 页首次 render | `executor-session-page.tsx:343-345` | 骨架 `ExecutorSessionLoading` |
| R10 | `view` 快照 | `executor-session-page.tsx:139-155`（`readExecutorSessionView`，**无 timeout**） | 骨架继续 |
| R11 | journal 窗口 + 会话模型 | 157-185、121-131 | 骨架继续 |
| R12 | ChatView | `ChatView.tsx:855-...` | 正文（`data-session-body`） |
| R13 | 账户汇总 / 权益 / catalog / symbols | 240-332 | 卡片逐步填充 |

**关键**：R3 的“可见内容”只有一行字；R9-R11 的骨架没有失败出口。
用户说的“出现可见内容”如果是 R3/R9，那么 30 秒的等待就发生在这两处之一。

### 1.2 数据链路（一次进入策略页会发的请求）

| 请求 | 触发 | 桌面端实测（curl，带 session/token） | 备注 |
|---|---|---|---|
| `GET /dsh-invest/trading/state` | R4 `load()` | **7 ms** / 7.2 KB | 有 10 s timeout（`trading-api.ts:596-602`） |
| `GET /dsh-invest/trading/approvals` | R4 | 快 | 徽标 |
| `GET /dsh-invest/executor-sessions` | R4 独立 effect | **90 ms** / 0.7 KB | 首次会解析各会话文件（有 stat 缓存） |
| `GET /dsh-invest/settings` | R4 | 3 ms | 向导数据源 |
| `GET /dsh-invest/sources` | R4 | 5 ms / **530 KB** | 向导的数据源清单 + 列表的来源 label（608-627）；首屏不必等它 |
| `GET /dsh-invest/trading/executors` | R4 | 快 | 模拟交易管理页 |
| `GET /dsh-invest/executor-sessions/:id` | R10 | **48 ms / 216 KB** | 326 activity + **1359 turns**；无 timeout |
| `GET .../history?...` | R11 | 5 ms / 31 KB | 尾页 |
| `GET .../equity?limit=500` | R13 | 35 ms | GET 会追加采样点 |
| `GET .../accounts/:id/summary` | R13 | 快 | |
| `GET /catalog/search` / `/data/:venue/symbols` | R13 | 快/404 | 失败可降级 |

桌面端这些路由**都不慢**。所以 30 秒不是后端算出来的；要么是客户端到宿主的那一段
（Electron 自定义协议 / 连接排队 / 旧产物），要么是某个闸门在“等一个永远不会来的结果”。

## 2. 30 秒可能的来源（按证据强度排序）

> **2026-11-23 10:00 追加**：这次的「10 秒卡在正在读取交易状态…」已定位为
> `/trading/executors` 的同步全表扫描（222 个执行器 × 7104 条湖序列），见 §0.0。
> 下面的 H1（view 请求挂住）仍是风险，但不是这一次 10 秒的原因；H2 的空投影重试
> 仍是独立的 18 s 风险。

### H1（最强）Executor Session 页的 `view` 请求挂住，骨架没有失败出口

- `executor-session-api.ts:8-18` 的 `call()` 直接 `fetch`，**没有 `signal`、没有 timeout**；
  页面在 `view` 回来之前只渲染 `ExecutorSessionLoading`（`executor-session-page.tsx:343-345`），
  该骨架**没有重试按钮、没有超时文案**。
- 对比：策略页的 `trading` 客户端有 10 s timeout 和错误横幅（`trading-api.ts:596-602`），
  两个页面同一屏内出现两种兜底口径。
- 如果 Electron 自定义协议或连接池让这 216 KB 的响应晚到 30 秒，用户看到的就是
  “点了策略 → 页面壳/骨架出现 → 30 秒后正文才出来”。这与描述最贴合。
- **判据**：在页面上打点 `view.request.start` / `view.response`；若 start 到 response 之间
  有 30 s，且浏览器 Network 面板里该请求 `Stalled/Queueing`，就是它。

### H2（强）策略页的 `state` 闸门 + 空投影重试

- `load()` 先 `readState()`；`state` 未到时页面只画一行字（973 行）。
- 如果 state 返回的策略为空，进入重试：`emptyRetries < 20`，延迟
  `min(150 * 2^(n-1), 1000)`，合计 **18.05 s**（408-429 行）。
- 这段重试是**无条件**的：分不清“这个工作区真的没有策略”和“宿主还没投影出来”。
  用户工作区有 4 个策略，但如果第一次请求丢了 workspace 头 / 落到了默认工作区，
  就会白烧 18 秒，再叠上 R7-R12。
- **判据**：`load()` 里打点每次 `readState` 的 `strategies.items.length` 与重试序号；
  若有 >5 次空结果，就是它。

### H3（确定，但方向相反）保存的 JSONL 会话视图打不开

- `restoreView` 恢复出 `{kind:'session'}` 后，`pageSession` 依赖
  `findExecutorSession(state, id)`（692-703 行）。JSONL 会话**不在 `state.executorSessions`**
  里，只存在于 `listExecutorSessions()` 的 `jsonlSessions` 并合并进列表展示
  （651-672 行）。于是 state 一到，`sessionFound === undefined`，整页被退掉，
  `displayView` 退回策略详情——**用户以为“没反应”或“自动打开失败”**。
- 实测（真实数据副本、当前 build）：把 `dsh-invest:workspace-view:<session>` 设为
  `es_3da0222be147` 的 session 视图，点策略后 1.5/3/4.5/6/7.5 s 都是
  `[data-executor-session-page]` 不存在、无错误、页面停在策略详情。
- 还有一个更糟的竞态：state 未到时先压栈（state===undefined 分支），state 到了再
  `closeOpened()`（738-747 行），一开一关；若 `state` 与 `baseView` 的更新落在
  错帧，`displayView` 会变成 `{kind:'strategy'}` 而 `strategy` 还是 undefined，
  走到 `strategy!.id`（993 行）→ 面板错误边界。我们在第一轮复现里抓到过
  `TypeError: Cannot read properties of undefined (reading 'id')`。
- **判据**：`window.localStorage['dsh-invest:workspace-view:<s>']` 是 session 视图时，
  点策略后看是否出现整页；目前是 **不会**。
- 补充：现在“自动打开”只有两个来源：`restoreView`（本 agent session 上次路径，localStorage）
  和宿主的 `ViewRequest`（agent 动作成功后 `notifyView`）。**没有**一条按
  `executorSession.link.sessionId === 当前 agent session` 自动解析并打开的逻辑。
  如果产品说的“当前 session 绑定的执行会话页”是字面意思，那它还没实现；
  用户看到的“自动打开”其实是上次路径的回放 —— 这也解释了为什么它时有时无。

### H4（很可能，但属于“旧产物”）桌面端 build 落后于 perf 提交

- 运行中的 `/health`：`build: 2026-11-22 15:36:06`。
- 20:13 的 `7e0876ba` 明确修了旧 `ExecutorSessionWorkspace` 的
  “待审批 1 Hz 整页重渲染 / 三本 journal 每次重算”，以及策略列表的 memo 与轮询去重。
  这个提交**不在** 15:36 的产物里。
- 若用户的现象发生在旧 build，30 秒里很可能包含旧页面的持续重渲染与轮询叠加。
  当前 build 的等价路径实测 0.34 s，说明至少有一大部分已被修掉。
- **判据**：`/health.build` 与 `git log -- packages/dsh-invest/src/client` 对齐；
  用新 build + 同一份真实数据复测。

### H5（待验证）Electron 自定义协议 / 连接排队

- 桌面端页面从 `dsh-app://app` 发出相对请求，经 Electron 协议层转到本机 host；
  这条路径不在 curl 的测量范围内。
- 若协议层串行化、或长时间 SSE 占用连接，`/trading/state` / `/executor-sessions/:id`
  可能在浏览器一侧排队，而 host 日志里完全正常。
- **判据**：DevTools Network 的 `Queueing` / `Stalled` 时间；同一时刻 `fetch` 一个
  `no-store` 小请求对比。

## 3. 已经能确定的体验缺陷（与 30 秒归因无关，也该修）

| id | 缺陷 | 证据 | 影响 |
|---|---|---|---|
| D1 | 恢复 JSONL 会话视图不打开整页 | `trading-workspace-page.tsx:692-703, 725-769`；实测 7.5 s 内 `page:false` | 用户以为自动打开坏了；只能再点行 |
| D2 | 压栈后因 state 找不到而退栈（一开一关） | 738-747、764-768 | 闪一下 / 空白 |
| D3 | `state` 空投影重试 18.05 s | 408-429 | 最长 18 s 只有一行字 |
| D4 | Executor 页 `view` 无 timeout/重试 | `executor-session-api.ts:8-18`、`executor-session-page.tsx:343-345` | 骨架无限转 |
| D5 | 首帧没有内容兜底 | 973 行只有 `trading.loading` | 慢=空白，用户判断不了“在加载还是坏了” |
| D6 | `/sources` 530 KB 每次进页都拉 | 608-627 | 带宽/解析/内存，与首屏无关 |
| D7 | 会话 view 216 KB、1359 轮整包下发 | `api.ts:226-252`（`structuredClone` 整份 view 再覆盖 activity） | 首屏只画一页却传全量 |
| D8 | 没有缓存/预取 | 每次 mount 重新发 R4/R10 | 回访也要重付一遍 |
| D9 | 三个定时器（5 s 列表 / 10 s state / 250 ms 身份）在页面打开期间都在跑 | 206-223、533-547、573-579 | 旧 build 上与 1 Hz 重渲染叠加 |

## 4. 建议的修复顺序（对应故事里的 P0/P1）

1. **P0 先给“等”一个出口**：`executor-session-api` 的全部 `fetch` 加 10-15 s timeout；
   `ExecutorSessionLoading` 超时后变成可重试错误（沿用 `trading` 客户端的口径）。
2. **P0 修恢复**：`restoreView` 的 session 目标用 `jsonlSessions` / summaries 解析；
   能直接 `openJsonlExecutorSession` 就不要先设 `session` 视图再等 state。
3. **P0 不要一开一关**：`pages.open` 只在“目标可确认”时执行；或在 JSONL 列表到达前
   保持整页（骨架），到了再决定。
4. **P1 首帧兜底**：用上一次的 state 缓存（localStorage / 模块缓存）先画列表，
   再在后台刷新；没有缓存时画表格骨架，而不是一行字。
5. **P1 空投影重试收敛**：只在“会话/工作区身份还在变”时重试，上限 2-3 s；
   之后给“重试/切换工作区”的显式出口。
6. **P1 `/sources` 拆轻**：首屏只要 id→label 的轻量表，向导打开时再拉全量；或按需分片。
7. **P2 精简 wire**：`/executor-sessions/:id` 只带尾页 turns；`activity` 不再在
   view 里复制一份全量；host 侧缓存按 `lastSeq` 命中时避免 `structuredClone` 整份视图。
8. **P2 预取**：策略列表首屏到达后，空闲时预取最近会话的 view；hover 行时再预取。

## 5. 测量与证据（可复现）

### 5.1 真实桌面 host 的路由耗时

```bash
B=http://127.0.0.1:60175/dsh-invest
S=<agent-session-id>
T=$(python3 -c "import json;print(json.load(open('$HOME/.dsh/invest/hosts/27958.json'))['token'])")
curl -s -o /dev/null -w '%{time_total} %{size_download}\n' \
  -H "x-dsh-invest-token: $T" -H "x-dsh-invest-session: $S" \
  "$B/executor-sessions/<executor-session-id>"
```

实测：state 7 ms / 7.2 KB；sessions 90 ms；view 48 ms / **216 KB / 326 activity / 1359 turns**；
history 5 ms；equity 35 ms；`/sources` 5 ms / **530 KB**。

### 5.2 客户端冷启动（隔离 DSH + 真实会话副本）

用 `pnpm` 构建当前 `lib`，把一个隔离的 `web` profile 指向真实会话副本
（删除复制出来的 `session.lock`），Playwright 从右侧栏「投资」→「策略」点击：

- 列表可见：**65 ms**（click 后 wall）；
- 点开 `es_3da`：整页 **342 ms**、`data-session-body` **402 ms**；
- DOM：**2739** 个元素、203 条 chat row；
- `longtask`（≥100 ms）：**0**。

这组数字说明“当前代码 + 真实数据”本身可以亚秒；30 秒不是这条链的固有成本。

### 5.3 桌面客户端日志里的那一次

`.dsh/invest/client.log`：

| 时间 | 事件 |
|---|---|
| 00:48:10.829 | `ui.nav.switch {to:'strategy'}` |
| 00:48:10.836 | `trading.subscribed`（`TradingWorkspacePage` 已挂载） |
| 00:48:10.836 → 00:49:14.261 | **63.4 s 没有任何 `client.*` 事件** |
| 00:49:14.105/.261 | 页面重新加载（`ws.close`/`ws.open` + 每次加载都有的 `remote.pluginManager` 报错） |

同一时段 host 的 `feed.request` 仍每 ~3 s 一条（腾讯 K 线），说明**宿主和渲染器都不是
整体冻住**：更像是页面在等一个 Promise，或主线程只被间歇性占用。
这排除了“整个进程卡死”，把矛头指向 H1/H2/H5。

## 6. 还没确认的

- 那 63 秒里，具体是 `readState` 还是 `readExecutorSessionView` 在等：需要前端打点
  （请求 start/end + `state` 长度 + 压栈/退栈），下一次复现就能一锤定音。
- Electron 协议层是否排队：需要 DevTools Network 的 `Stalled/Queueing`。
- 旧 build（15:36）与新 build（20:13 之后）的差异有多大：先复测再决定修复优先级。

## 7. 相关代码与文档

- 页面：`packages/dsh-invest/src/client/components/trading-workspace-page.tsx`
- 执行会话页：`packages/dsh-invest/src/client/executor-session-page.tsx`
- wire：`packages/api/dsh-invest-executor-api/src/api.ts`（view / snapshot / clone）
- 历史窗口：`packages/api/dsh-invest-executor-api/src/history.ts`（50 events / 2 turns / max 500）
- 页面栈：`packages/dsh-invest/src/client/pages/page-stack-view.tsx`
- 旧工作区：`packages/dsh-invest/src/client/components/session-workspace.tsx`（20:13 的 perf 提交）
- 数据态约定：`AGENTS.md`“数据态约定”一节（每次读取都必须落到数据或可重试失败）
