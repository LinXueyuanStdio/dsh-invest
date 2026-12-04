# US-STRATEGY-OPEN 策略 tab 秒开：列表先到，执行会话页随后

Status: ready-for-agent（P0 全部完成；P1 见下）
Owner: 待认领
创建: 2026-11-23
关联调研: [`docs/bugs/2026-11-23-strategy-tab-open-latency.md`](../../../docs/bugs/2026-11-23-strategy-tab-open-latency.md)

## 0. 一句话

用户点「策略」后，**200 ms 内**必须看到“确定的界面”（上一份列表或表格骨架），
**1 s 内**看到列表；当前会话绑定的 Executor Session 若应自动恢复，**1 s 内**看到它的
正文或骨架，**任何请求挂住都必须在 5 s 内变成可重试的说明**。
现在这条链最坏要 30 多秒，而且中间只有一行「正在读取」，用户判断不了是在加载还是坏了。

## 1. 角色与入口

| 角色 | 看到什么 | 期望 |
|---|---|---|
| 用户 | 右侧栏「投资」tab → 一级导航「策略」（`data-nav-id="strategy"`） | 点下去就“有反应” |
| 用户 | 上次停在某个策略 / 某个 Executor Session | 回来时路径恢复，但**先有内容再有恢复** |
| 界面 | `TradingWorkspacePage` → 列表 / 策略详情；`pages.open` → Executor Session 整页 | 每一层都有自己的首帧，不等下一层 |
| agent | `invest_action list_actions {auto_open_path:'strategy'}` | 面板打开不应依赖某一次慢请求 |

这个故事的边界：**打开路径**。下单、审批、账本正确性不在本故事里。

## 2. 现状（2026-11-23 基线）

| 场景 | 当前实测 | 期望 |
|---|---|---|
| 右侧栏「投资」→「策略」列表 | 65 ms | ≤ 200 ms 首帧，≤ 800 ms 完整列表 |
| 点开真实会话 `es_3da…`（8.8k 事件 / 1359 轮） | 整页 342 ms，正文 402 ms | ≤ 300 ms 整页壳，≤ 1 s 正文 |
| 恢复保存的 **JSONL** 会话视图 | **不打开**（7.5 s 内无整页、无错误，停在策略详情） | ≤ 1 s 打开整页 |
| 策略投影为空 | 最多重试 20 次 = **18.05 s** 只有一行字 | ≤ 2 s 给出“重试 / 切换工作区” |
| Executor 页 `view` 请求挂住 | 骨架**无限转**（无 timeout / 无重试） | 5 s 内可重试错误 |
| **10 s 卡在「正在读取交易状态…」**（2026-11-23 复测） | `/trading/executors` **222 个执行器 × 7104 条湖序列**的同步扫描；实测 3.65 s，同时发的 `/trading/state` 被堵 3.34 s（单独 16-29 ms），冷启动放大到 10 s+。修复后：`allSeries` 20.4 ms，整条路由 **29.9 ms** | 策略页**不读**执行器清单；清单路由 1 次索引后 ≤ 300 ms（p95） |
| 桌面端 00:48 那一次 | 页面挂载后 **63.4 s** 无任何 `client.*` 事件，随后用户刷新 | 不允许出现 |

> 运行中的桌面 build 是 `2026-11-22 15:36:06`，**不含** 20:13 的
> `perf(client): 减少行情帧、倒计时与轮询驱动的整页重渲染`。复测前先确认 build；
> 旧 build 的 1 Hz 整页重渲染是已知项，不要把它当成新回归。

## 3. 必须成立的时序（验收口径）

| 时刻 | 必须发生 | 可接受的实现 |
|---|---|---|
| 点击后 ≤ 50 ms | 导航项 `aria-current=page`，正文不再是上一个页面 | 同步 setState |
| 点击后 ≤ 200 ms | **确定的可见内容**：上一份列表、或与最终布局同形的表格骨架 | 模块/localStorage 缓存；或 skeleton |
| 点击后 ≤ 800 ms（p95） | 策略列表/详情完整 | `/trading/state` + `/executor-sessions` |
| 若需恢复会话：≤ 300 ms | Executor Session 整页壳（标题、返回键、状态位） | 用列表里的 summary / `params.name` 先画 |
| 若需恢复会话：≤ 1 s（p95） | 正文（`data-session-body`） | `view` 快照 + 第一页 |
| 任何请求失败/超时 ≤ 5 s | **可重试的失败说明**，重试入口跟着失败点走 | 不改页面其它状态、不刷新整页 |
| 任何时刻 | 不出现“一开一关”、不出现空白骨架超过 5 s | — |

**硬门槛**：不允许用“把 timeout 调大”过关；也不允许为了快而少读交易事实
（列表数字、会话状态必须仍是真实值）。

## 4. 验收场景（Given / When / Then）

### A. 冷启动首次进入（state 未到）

- Given 清空缓存 / 刚重启客户端，`state` 尚未返回
- When 点「策略」
- Then 200 ms 内看到表格骨架（表头 + 工具条 + 行占位），不是一行「正在读取」；
  800 ms 内列表出现；期间页面不抖动、不闪回上一个页面。

### B. 有上一份列表缓存

- Given 上次打开过策略页，缓存里有上一份 `state` 与 `jsonlSessions`
- When 点「策略」
- Then 首帧直接画缓存列表（带“正在刷新”的静默标记），后台刷新完成后原地替换；
  行数变化不能改变滚动位置。

### C. 自动恢复 JSONL Executor Session（当前 bug）

- Given `localStorage['dsh-invest:workspace-view:<agentSessionId>']` 是
  `{kind:'session', strategyId:'strat_…', executorSessionId:'es_…'}`，
  且 `es_…` 只存在于 JSONL 会话列表、不在 legacy `state.executorSessions`
- When 点「策略」
- Then 300 ms 内出现整页壳；1 s 内出现正文；
- 说明：当前实现只回放 localStorage 的 last path（`restoreView`），或由 agent 动作的
  `ViewRequest` 打开；**没有**“按 `link.sessionId` 自动找当前会话绑定执行会话”的规则。
  若产品要的是字面意义的“绑定的那一条”，这条规则要单独定义（多条时选哪条？running 优先？），
  不能靠回放碰运气。
  **不允许**静默退回策略详情；
  **不允许**先压栈再退栈（`[data-executor-session-page]` 不能出现又消失）。

### D. 会话视图请求延迟（故障注入）

- Given Playwright 拦截 `GET /dsh-invest/executor-sessions/:id`，延迟 30 s
- When 点「策略」并自动恢复该会话
- Then 5 s 内出现可重试错误（含“重试”按钮），骨架停止转；
  点重试且路由恢复正常后，5 s 内出现正文；页面其它区域不受影响。

### E. 策略投影为空（工作区/会话身份未就绪）

- Given `GET /trading/state` 前 5 次返回空 `strategies.items`
- When 点「策略」
- Then 2 s 内出现“还没有策略 / 正在读取工作区”的可操作说明与「重试」；
  **不允许**烧满 20 次退避（18.05 s）；
  第 6 次返回真实数据后原地出现列表。

### F. 大会话（真实数据）

- Given 一个 8.8k 事件 / 1359 轮的 Executor Session
- When 打开它的整页
- Then 首屏正文 ≤ 1 s；首屏 chat row 数是有界的一页（当前 203 行 / 2739 元素）；
  首帧后 100 ms 内可滚动、可切 tab；`longtask ≥ 100 ms` 在打开窗口内 ≤ 1 次且 ≤ 200 ms。

### G. 执行器清单不再堵策略页（10 s 卡顿的根因）

- Given 宿主注册了很多执行器（本机 222 个）且行情湖有很多序列（本机 7104 条）
- When 打开策略页
- Then `/trading/executors` **不出现在**首轮请求里；
  `/trading/state` 单独 ≤ 300 ms；
- When 打开「模拟交易」管理页
- Then `/trading/executors` 只触发一次，且服务端只读一次湖序列（≤ 300 ms p95）；
  页面不再出现「正在读取交易状态…」被这条请求堵住的情况。

### H. 执行器清单分页（cursor / hasNext / 自动加载 / 空闲预取）

- Given 宿主注册 200+ 个执行器（本机 222 个）
- When 打开「模拟交易」管理页
- Then 首屏只发一页（`limit=40`），响应带 `hasNext` / `nextCursor`；
  空闲时预取下一页；滚到底（哨兵进入视口）自动追加，不出现重复行；
  到底后「加载更多」消失；
- 页大小/过滤条件变化时从第一页重来，旧请求结果丢弃；
- 回测/实时启动弹窗里的 paper 执行器选择同样只取 20 条，聚焦/「加载更多」再追加。

**完整读取 `/trading/executors` 的地方**（本次只把「浏览全部」的管理页分页）：

| 调用点 | 用途 | 现状 |
|---|---|---|
| `components/trading-workspace-page.tsx` → `SimulatorPage` | 模拟交易管理页的完整执行器表 | **分页**（cursor + hasNext + 自动加载 + 预取） |
| `chart/order-panel.ts` | 按图表标的/账户匹配执行器 | 全量（需要完整匹配集；后续可传 `venue/marketType` 过滤） |
| `chart/executor-ticket.tsx` | 同上 | 全量（同上） |
| `components/session-launcher.tsx` | 回测/实时启动弹窗选 paper 执行器 | **分页**（`mode=paper`，20/页；聚焦预取页 + 「加载更多」） |
| `components/exchange-connections.tsx` | 交易所连接与派生账户 | 全量（连接与账户） |
| `components/strategy-manage.tsx` | 旧平铺工作区建账户 | 全量 |
| host 动作 `executor.list` | agent 发现执行器/凭据字段 | 全量（agent 需要完整清单） |

## 5. 测量方法（写 spec 时照这个来）

1. 在点击前注入（`page.evaluate`）：
   - `PerformanceObserver({entryTypes:['longtask']})`；
   - capture 阶段 click 打点 `performance.now()`；
   - `MutationObserver` 记录 `[data-executor-session-page]` / `[data-session-body]` /
     `.dsh-invest-trade-root` 首次出现的时刻；
   - `window.fetch` 包装，记录 `/dsh-invest/` 请求的 start/end/status（**不记录 body**）。
2. 点击后断言上表的时刻；同时记录 `resource` 里这些请求的 `duration`。
3. 数据用 `seedJsonlSession` + `appendJsonlSessionEvents` 造一个
   ≥ 5000 事件 / ≥ 300 轮的真实会话（或复用 `e2e/packages/executor-session/36-chat-history` 的 seed）。
4. 故障注入用 `page.route('**/dsh-invest/executor-sessions/*', …)` 延迟/abort；
   不 mock 数据，只控制时序。
5. 报告输出：`artifacts/e2e/<run>/strategy-open-timing.json`，含 build hash、
   p50/p95、每个请求的 duration、首帧截图。
6. 建议的 spec：`e2e/packages/executor-session/38-strategy-tab-fast-open.spec.ts`。
   **先加 `test.fixme` 或只记录不硬断言**，等 6 里的 P0 落地后再打开硬门；
   否则 CI 会被环境抖动打红。

## 6. 修复清单（按故事验收）

**P0（不做完，故事不算过）**

- [x] 策略页挂载时不再读 `/trading/executors`；只在模拟交易管理页打开时读一次
      （`trading-workspace-page.tsx`）。
- [x] `/trading/executors` 的湖序列只读一次并建索引，不再每个执行器各扫一遍
      （`host/trading/routes.ts`；回归见 `tests/host/trading/routes.spec.ts`）。
- [x] Executor Session 的读取加 timeout（view/history 5 s，创建/提交 30 s），
      超时后骨架 → 可重试错误（`executor-session-api.ts`）。
- [x] `restoreView` 的 session 目标用 `jsonlSessions` 解析；策略页先等 JSONL 列表，
      在它到达前不把保存的 JSONL 路径判成不存在（`trading-workspace-page.tsx`）。
- [x] 压栈 effect 不再“state 未到先压、到了又退”：JSONL 目标在列表里就保持整页；
      只有确认 legacy 与 JSONL 都没有时才退。
- [x] 首帧有兜底：表格骨架（复用 `dsh-invest-board-skeleton`），加载文案进 `aria-label`；不再是单行文字。

**P1（同一次迭代内做完）**

- [x] 空投影重试：改为 2 s 总预算；到点落成可交互空列表（不再烧 18.05 s）。
- [x] 执行器清单 cursor 分页：`limit/cursor/mode/venue/marketType/q` + `hasNext/nextCursor`；
      管理页首屏一页、哨兵自动加载、空闲预取下一页。
- [x] 回测/实时启动弹窗的 paper 执行器选择也走分页：首屏 20 条，
      聚焦 select 时并入预取页，未加载的执行器用「加载更多」追加。
- [ ] `/sources` 拆轻：首屏只要 id→label 的轻量表，向导打开时再拉全量（或按需分片）。
- [ ] 列表行 hover / 列表首屏到达后空闲时预取最近会话的 `view`。
- [ ] 会话页首帧用列表 summary 画壳（标题、状态、账户条），不等 `view`。

**P2（下一轮）**

- [ ] `/executor-sessions/:id` 只下发尾页 turns；view 里的全量 `activity` 不再复制。
- [ ] host 命中 `lastSeq` 缓存时不再 `structuredClone` 整份 view。
- [ ] 打开窗口内的轮询（5 s / 10 s / 250 ms）在首帧完成前暂停。

## 7. 不在本故事范围

- 交易正确性、下单链路、审批语义；
- 旧 v1 运行详情的视觉重做；
- 左侧栏 `main` 全局面板的整页（页面栈只属于右侧栏 tab，这是 D-18 的现有约定）。

## 8. 证据与相关

- 调研（链路、测量、H1-H5）：[`docs/bugs/2026-11-23-strategy-tab-open-latency.md`](../../../docs/bugs/2026-11-23-strategy-tab-open-latency.md)
- 页面：`packages/dsh-invest/src/client/components/trading-workspace-page.tsx`
- 执行会话页：`packages/dsh-invest/src/client/executor-session-page.tsx`
- wire：`packages/api/dsh-invest-executor-api/src/api.ts`
- 页面栈：`packages/dsh-invest/src/client/pages/page-stack-view.tsx`
- 桌面日志：`.dsh/invest/client.log`（00:48:10.836 → 00:49:14.261 的 63.4 s 空窗）
