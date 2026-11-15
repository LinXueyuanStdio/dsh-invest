# 历史数据下载：真实 DSH 用户故事

这个目录存的是**在真的 DSH 页面里点出来**的历史数据下载（`/lake/*` + 前端下载页）验收轨迹。
它不是组件测试的替代品：组件测试回答「这个组件画对没有」，这里回答「用户从投资策略 tab
进来，点下载、看任务、看覆盖、暂停、重试、删除，界面和文件是不是真的跟着动」。

## 为什么单独一套

- 后端是「文件是权威 + SQLite 索引 + 不可变 Intent + 派生 work」；只做 mock 测试无法证明
  「点完之后 lake 里真的多了一个 part、`intents.json` 真的多了一条、没有生成旁文件」。
- 前端是宿主里的真实 tab（固定页面、portal 弹窗、容器查询），布局/焦点/滚动/弹窗层级
  只有在真页面里才成立。
- 这套故事用 `scripts/e2e.mjs`：临时 `DSH_HOME` + 临时工作区 + 真 `dsh web` + 真 Chrome，
  结束后整目录删掉，不碰开发机 profile。

## 运行

前置：`dsh` 在 PATH、本机有 Chrome、能访问 Binance 公共行情（`data-api.binance.vision`）。
所有故事默认用 `binance / usdm / BTCUSDT` 作为真实标的；行情端点不可用时，故事 8 的
错误/只读分支仍可离线跑（用 `page.route` 注入响应）。

```bash
pnpm run build:all
DSH_E2E_PATH=e2e/download-historical-data/01-entry.spec.ts node scripts/e2e.mjs
DSH_E2E_PATH=e2e/download-historical-data/02-create-static.spec.ts node scripts/e2e.mjs
# 全部
DSH_E2E_PATH=e2e/download-historical-data node scripts/e2e.mjs
```

`scripts/e2e.mjs` 会把 `DSH_E2E_WORKSPACE` 指向临时工作区；故事用它读
`.dsh/invest/lake/` 作为**磁盘证据**。截图由 `shot()` 经 `testInfo.outputPath` 写进本次运行的
`artifacts/e2e/results-<RUN_ID>/`（已 gitignore，CI 作为 artifact 上传），**不进仓库**；
下表里的帧名就是截图名。

## 测试数据策略

| 需求 | 做法 |
|---|---|
| 真实下载 | 通过 UI 建一条 `静态区间`：`binance / usdm / BTCUSDT / 1d / 近 7 天`；轮询任务卡直到 `done`（或超时 90s，失败时截图并报错）。 |
| 可重复 | 只断言「出现/消失/顺序/计数/状态」，不绑定 BTC 价格、具体 bar 数或当前时间。 |
| 空湖 | 新 `DSH_HOME` 天然空；故事 1 先断言空态，再建下载。 |
| 只读/失败/大列表 | `page.route('**/dsh-invest/lake/**')` 注入 `readOnly:true`、`code` 错误、`nextCursor` 链或空数组；这些分支不依赖网络。 |
| 磁盘证据 | 读 `DSH_E2E_WORKSPACE/.dsh/invest/lake/_meta/intents.json`、`_meta/attempts.jsonl`、`_cache/lake.sqlite`；断言没有 `*.meta.json`/manifest。 |
| 恢复 | `page.reload()` 后当前 tab、任务卡、覆盖仍从同一份意图/覆盖重建。 |

## 用户故事总览

| ID | 故事 | 用户轨迹（点击级） | 关键断言 / 磁盘证据 | 截图 |
|---|---|---|---|---|
| S0 | 从投资策略进入下载页，再回来 | 投资 tab → 导航「策略」→ 点右上「下载历史数据」→ 点「返回」→ 再点一次 → 从策略详情/Run 页再进一次 | 页面标题「历史数据下载」；四个 tab；返回回到策略页且焦点回到入口按钮；从详情/Run 进入不被死按钮挡住；`downloads-readonly` 只在只读时出现 | `s0-entry.png`、`s0-back.png`、`s0-from-run.png` |
| S1 | 空态与「下载最近 90 天」模板 | 空湖进入任务 tab → 点空态 CTA → 表单预填 90 天/1d → 改市场 → 改 7 天/1h → 只选 BTCUSDT → 开始下载 | 空态文案与 CTA 可见；CTA 只打开表单、不直接写；表单市场、周期、起点预填正确；提交后出现 `data-task-id` 卡；`intents.json` 多一条 `target.kind='range'` | `s1-empty.png`、`s1-prefilled.png`、`s1-created.png` |
| S2 | 静态下载完整表单 | 「新建下载」→ 市场下拉选 `binance/usdm` → 周期多选（全选/清空/单勾）→ 起点 7/30/90/自定义（日期弹窗选一天、取消保留原起点）→ 结束日期（仅静态）→ 标的「全部」→ 动作「静态区间」→ 提交 | 6 个校验分支逐条触发：无周期/无起点/无结束/结束早于起点/rank≤0/指定标的为空；`static` 显示结束日期，`latest/follow` 不显示也不提交 `to`；提交 202 后卡出现、状态从 queued/running 到 done | `s2-form.png`、`s2-date.png`、`s2-validation.png`、`s2-done.png` |
| S3 | 下载到最新 / 订阅 | 同一表单切「下载到最新」提交；再切「订阅跟随」提交；周周期只选 1d 的订阅再建一条 | latest 卡最终 `done` 且没有结束日期；follow 卡 `live`（或 backfilling→live），刷新后仍是 live；`intents.json` 的 `target.kind` 分别为 `latest`/`follow`；订阅不会被误标 done | `s3-latest.png`、`s3-follow.png`、`s3-reload.png` |
| S4 | 标的选择弹窗 | 表单选「指定标的」→ 打开弹窗 → 搜索 `BTC` → 滚/加载更多 → 勾 1 个 → 切「已选」→ 取消（已选不变）→ 再打开 → 重置 → 勾 2 个 → 确定 | 弹窗是 `role=dialog`；搜索请求带 `q`；加载更多追加不覆盖；取消不改父表单；已选计数/已选列表正确；确定后表单显示「已选 N 个」；清空后提交触发「至少选一个标的」 | `s4-symbol.png`、`s4-selected.png`、`s4-cancel.png` |
| S5 | 任务列表：卡片/搜索/筛选/分页 | 造 1 条真实下载 + 用 route 注入 120 张卡 → 搜索 `BTC` → 点状态 chip（失败/受阻/进行中/完成）→ 每页 50 → 「还有 N 个」→ 加载下一页 | 卡片含 symbol、状态 chip、序列 done/total、百分比；搜索无命中显示 `downloads-task-nomatch`；chip 计数与过滤一致；首屏 50 张、更多后 100 张；空列表只有 CTA | `s5-list.png`、`s5-search.png`、`s5-pages.png` |
| S6 | 暂停/继续/重试/详情/删除 | 对 running/failed 卡点暂停 → 再继续 → 点失败卡重试 → 点详情 → 在详情里暂停/继续/重试 → 删除（二次确认） | 暂停写 Suppression、卡变 `paused`；继续移除；重试追加 retry 事件并让卡重新 running；详情显示每序列 segments/parts/tail/wantedBy/blockedBy；多成员意图显示作用域提示；删除后卡消失、`intents.json` 少一条、数据文件保留 | `s6-pause.png`、`s6-detail.png`、`s6-delete.png` |
| S7 | 覆盖 tab 与居中弹窗 | 任务 done 后切「覆盖」→ 看 legend 五态 → 点一行 → 弹窗 → 关闭 → 用 route 注入 verified-empty/closed/unknown/blocked → 再看 | 覆盖按市场/标的分组；legend 固定五态；行有 `downloads-seg` 的 `data-status`；弹窗 `role=dialog`、portal 到 body，含 segments/日期/原因/parts/tail/wantedBy/blockedBy/last；无数据时 `downloads-coverage-empty` | `s7-coverage.png`、`s7-coverage-dialog.png`、`s7-coverage-states.png` |
| S8 | 市场健康与存储 | 切「市场」→ 看状态排序/退避/错误/速率 → 切「存储」→ 等到懒加载完成 → 看 6 个合计/序列计数/待压实/按市场 | 市场行 `downloads-market-row`；error 排最前；`backoff`/`lastError`/`rate` 只在有值时显示，`0` 不当成空；存储首次进入才发 `getStorage()`；6 个合计与 host storage 字段一致；compaction 候选与 per-market 未知计数可见 | `s8-market.png`、`s8-storage.png` |
| S9 | 只读 / 读失败 / 裁剪 / 跳过 | 用 route 注入 `readOnly:true` 重载 → 入口可见但新建禁用、只读条常驻；再注入 `listIntents` 500 / 单 intent series 失败 / 第 50 页仍有 cursor | 只读条 `downloads-readonly`；所有写按钮 disabled；页面级错误有 `retry-load`；部分失败有 `downloads-skipped` + `retry-skipped`，成功卡仍可见；裁剪有 `downloads-truncated`；重试后恢复 | `s9-readonly.png`、`s9-error.png`、`s9-partial.png` |
| S10 | 刷新/窄面板 | 建下载后刷新 → 560px 侧栏宽 → 打开新建弹窗 | 刷新后任务仍在；560px 下无横向滚动、弹窗不出视口、按钮不重叠 | `s10-reload.png`、`s10-narrow.png`、`s10-narrow-dialog.png` |

## 每个功能点的验收矩阵

完整清单在 [`feature-matrix.md`](./feature-matrix.md)。原则：

1. **每个可见控件至少一个故事**：按钮、下拉、复选、日期格、搜索、分页、tab、弹窗、
   空态、错误条、重试。
2. **每个状态至少一个断言**：queued/running/paused/blocked/failed/done/live；五项覆盖
   状态；市场 idle/backfilling/live/paused/error；存储 loading/error/empty/ready。
3. **每个写操作都有磁盘/接口证据**：创建 → `intents.json`；暂停 → Suppression；
   重试 → `attempts.jsonl` retry；删除 → 意图消失、数据保留；下载 → part/tail 出现。
4. **负向路径与正向路径同等对待**：无市场、市场读失败、无周期、无起点、结束早于起点、
   rank 非法、标的为空、只读、部分读失败、分页耗尽、未知覆盖。
5. **不伪造第二真相**：前端不调用 `/lake/tasks`；所有卡片来自 `/intents` + `/series`；
   覆盖来自 `segments`；存储来自 `/storage`；只读来自 envelope。

## 断言纪律

- 用角色/`data-testid`/`data-action` 定位，不用 CSS 文本层级猜结构；中文文案只用于
  「用户看得到」的断言，英文跑同一套键。
- 不绑定价格、bar 数、具体时间；用 `data-state`、`segments[].status`、计数、相对顺序。
- 网络故事失败时保留 trace + 截图；不要用 `waitForTimeout` 替代可见性/状态断言。
- 每个故事结束清理本次下载（删除意图），避免下一条故事被前一条的 533 标的拖慢。

## 落成 Playwright 的拆分

| 文件 | 覆盖故事 | 说明 |
|---|---|---|
| `helpers.ts` | — | 进入策略页、进下载页、读临时湖、`page.route` 注入只读/错误/大列表、截图命名 |
| `01-entry.spec.ts` | S0 | 入口/返回/焦点/四 tab/策略详情与 Run 入口 |
| `02-create-static.spec.ts` | S1/S2 | 空态、模板、静态表单、日期弹窗、校验、任务卡出现到 done |
| `03-inspect.spec.ts` | S6/S7/S8/S10 | 详情/删除、覆盖弹窗、市场、存储、刷新、磁盘无旁文件 |
| `04-symbol-picker.spec.ts` | S4 | 搜索、多选、已选、重置、取消/确定 |
| `05-form-validation.spec.ts` | S2/S3 | 缺结束/缺周期/rank 非法、日期取消、latest/follow |
| `06-readonly-error.spec.ts` | S9 | readOnly 注入、任务读失败 + 重试 |
| `07-latest-follow.spec.ts` | S3 | latest 完成、follow 追平、刷新保持 |
| `08-task-pagination.spec.ts` | S5 | 注入 120 卡、50/页、更多、搜索 |
| `09-coverage-states.spec.ts` | S7 | 注入五态、data-status、居中弹窗 |
| `10-narrow.spec.ts` | S10 | 560px 不溢出、弹窗在视口内 |
| `11-partial-failure.spec.ts` | S9 | 一个 Intent 的 series 失败：skipped + retry |
| `12-market-storage-error.spec.ts` | S8/S9 | 市场/存储读失败 + 面板重试 |
| `13-pause-resume.spec.ts` | S6 | running 卡暂停/继续（注入状态） |
| `15-keyboard.spec.ts` | S10 | tab 方向键/Home/End + roving tabindex |
| `16-truncated.spec.ts` | S9 | 50 页仍有 cursor → truncated 提示 |
| `17-i18n.spec.ts` | S10 | 设置切中文，入口/标题/tab 全中文，再切回英文 |
| `19-date-picker.spec.ts` | S2 | 月历、上下月、今天、选日、未来禁用 |
| `20-task-states.spec.ts` | S5/S6 | 六状态/chip、详情空态/作用域/写失败 |
| `21-symbol-states.spec.ts` | S4 | loading/error/retry/empty/more/remove/all/total |
| `22-market-storage-matrix.spec.ts` | S8 | 健康字段、市场空态、存储 loading/压实/按市场 |
| `23-coverage-empty-facts.spec.ts` | S7 | 覆盖空态、segbar、弹窗 facts |
| `24-loading-resilience.spec.ts` | S9 | 慢 markets / 慢 series 不永久 loading |
| `25-cross-links.spec.ts` | S7/S8 | 存储市场/候选跳覆盖；覆盖 Intent/详情序列跳任务 |
实现顺序：`helpers` → 01 → 02 → 03 → 04 → 05 → 06 → 07 → 08 → 09 → 10。
每条都保存关键截图；负向分支用 `page.route` 注入，真实下载用 binance/usdm/BTCUSDT/1h/7d。


## 2026-11-07 Paper 安装化

历史数据下载页现在是**本地模拟盘安装**：一张市场卡就是一个 venue 的 paper executor 安装状态。

- 页面标题「本地模拟盘安装」，主 tab「安装」；状态是安装中/已安装/待安装/安装失败/安装受阻。
- 市场详情抽屉展示覆盖率、标的数，并可直接跳到覆盖明细或存储/文件路径。
- Paper 执行器按 venue 注册为 `paper:<venue>`；通用 `paper` 已删除，旧 paper 账户与旧 Run 在恢复时清理。
- paper 成交依赖该 venue 已下载的历史 bar：市价用最后一根 bar 收盘价，限价必须被 high/low 穿越；没有数据返回 `history-not-installed`。

## 2026-11-07 下载任务页市场卡重构

按用户审批的设计，任务页从“按标的铺卡”改成“按 venue/market 市场任务”：

- 顶部统计与 chip 的单位是**市场任务**（全部/下载中/已完成），不再是当前加载出来的标的卡；
- 主列表一张卡 = 一个 `venue/market`；分页只分市场卡，使用页码/上一页/下一页，**没有“加载更多”**；
- 主列表每页 10 个市场；超过一页时出现分页器；标的抽屉自己的 50 个/页不混入主列表；
- 已完成市场进「已完成」折叠区，主列表不显示；
- 点「展开标的」打开右侧抽屉；抽屉内搜索/每 50 个继续加载，主列表统计不受影响；
- 已完成市场行提供「详情」直接进入第一个成员，不必先展开抽屉；
- 速率改用 host 的 `attemptsPerMinute`（最近 60 秒 attempt 数），不再用 `seriesDone` 差值，因此不会再长期显示“计算中”。

E2E 的 `[data-task-id]` 现在只在标的抽屉（或详情弹窗）里，市场卡用 `[data-venue]` / `[data-state]`。

## 2026-11-06 产品修复沉淀

这一轮不是 E2E 断言本身的问题，而是从真实 5224 标的的 `tencent / stock / latest`
任务里暴露出来的产品/调度问题。每条都补了对应测试或 E2E 断言：

| 现象 | 根因 | 修复 |
|---|---|---|
| 任务列表卡死、整页 loading | 首屏按 Intent 把 5224 条 series 一次翻 27 页，8s 超时后整条 Intent 被跳过 | 首屏只拉 200 条；任务列表按 venue 聚合；本地翻完用「加载更多」按 cursor 续拉（`/lake/series?intentId&limit&cursor`） |
| 市场列表超时，不能新建下载 | `/lake/markets` 为没有 completion 的 latest 展开 5224 条序列算 health；还每次解析 38MB 名录索引 | latest 没有 completion 直接跳过覆盖扫描；市场列表实测 33ms |
| 5224 张卡全列出来 | 卡片按 `(venue,marketType,symbol)` 一张一个 | 列表按 `venue` 聚合成一张卡；默认收起，展开才画成员标的，最多 50 个；进度/系列数按全组算 |
| 已完成任务还在列表里 | `done` 卡和进行中卡画在同一列表，只是排在后面 | 主列表只画进行中；已完成放进折叠区 `downloads-task-settled`，默认不展开 |
| 每张卡都显示「下载中」，即使 100% | 卡片状态直接照抄整条 Intent 的 `state`；all 市场 Intent 永远 running | `all`/`rank` 卡片按自己的 series 覆盖判 done/running；paused/blocked/failed 仍优先 |
| 100% 还 running | `coveragePct` 四舍五入到 100；结算不是终态 | 百分比向下取整；settlement 存在时投影为 done |
| 退市/停牌票把全市场 latest 永久卡住 | latest 完成要求所有序列覆盖；`blockedWindows` 的 fatal 让少数票永远不完成 | `all`/`rank` latest 跳过已 blocked 的票（显式 `list` 仍严格）；单卡缺口全被 block 时按降级完成 |
| 停牌/未上市窗口每分钟重取 | 窗口起点没有 bar，但 provider 返回后半段 bars，attempt 记为 bars，覆盖不动 | `no-start-bar` 记 empty，连续 3 次后 blocked；腾讯日线补 UTC 整日 calendar，周末/节假日 closed |
| 5224 标的跑得极慢 | `perTick=3`，腾讯 60/min 配额只用 5% | 默认 `perTick=50`，市场权重桶仍是硬上限 |
| 重启后日志被「拿不到会话工作区」刷屏 | 每个请求都 warn | resolver 级只告警一次 |

**数据说明**：腾讯日线 `eventTime` 是 UTC 00:00；湖的日线日历必须用 UTC 整日（不是
上海盘中 09:30–15:00），否则 00:00 落在 session 外会造出假 `closed`。`000582` /
`000668` 的 10-08/10-09 是上游确实没有 bar（停牌/复牌），不是湖少下。

### 覆盖 tab 与读取性能（同日晚）

| 问题 | 修复 |
|---|---|
| 覆盖行显示 `%E5%B8%81... · trade · 1d` | 覆盖行用 `displaySymbol` 解码；数据族/周期改用 `downloads.kind.*` / `downloads.tf.*` 中文标签，不再把内部枚举直接摆给用户 |
| 打开覆盖 tab 报「读不到下载事实」 | `/lake/intents` 原来串行解析每条 Intent 的全部序列，5 条全市场任务冷索引要十几秒，超过客户端 10s；改为每条 Intent 并发投影，并加 revision 感知的 6s 视图缓存（只在真正重算时刷新时间，命中不刷新） |
| 覆盖 tab 太长、全绿淹没缺口 | 默认「只看缺陷」：`missing`/`unknown`/`blocked`/无段才显示，`covered`/`verified-empty`/`closed` 全绿折叠；工具栏给总数/缺陷数与「显示全部」 |
| 首屏只加载 200 条序列却画成全部 | 覆盖 tab 接页面 cursor，显示「加载更多序列」；任务卡的 venue 进度改用 `IntentView.seriesDone/Total` 全量值，不用首屏 200 行算百分比 |
| 任务卡没有速度 | 页面轮询按两次 `seriesDone` 差值算「序列/分」并显示最近 attempt 年龄；组状态/进度用 Intent 全量投影 |
| 任务卡没有速度 | 页面轮询按两次 `seriesDone` 差值算「序列/分」并显示最近 attempt 年龄；组状态/进度用 Intent 全量投影 |

补充：任务列表**不是**一张数据库表。权威是 `_meta/intents.json` / settlements / attempts；
SQLite 只做覆盖索引。`/lake/intents` 每次要从覆盖索引投影每条 Intent，所以优化在
“并发投影 + revision 感知缓存 + 覆盖 tab 分页”，而不是给任务表加索引。缓存的 bug 也修了：
命中时不能刷新 `at`，否则 TTL 永远不过期，页面会一直看到旧的 queued 视图。

真实桌面湖快照（5 条任务，5224 + 1372 + 1210 + 3524 + 659 标的）新 host 实测：

- 冷读 `/lake/intents`：**4.6s**（优化前 14.3s）
- 6s 内缓存命中：**0.03s**
- TTL 过期后重算：**3.3s**

优化点：`seriesForIntent` 对同一 Intent 的序列做有界并发（24）；`viewsOf` 对多条 Intent
并发；`/lake/intents` 加 revision 缓存。这样首次冷读也落在客户端 10s 超时内。

### Provider 全量 latest 冒烟（真实桌面 profile）

2026-11-06 用 `POST /dsh-invest/lake/downloads/latest` 对每个已注册 provider 的代表市场
创建 `selector:{kind:"all"}` / `trade` / `1d` / 近 30 天的任务，并观察 `/lake/intents` 与
`_meta/attempts.jsonl`：

| provider / market | 请求 | 结果 |
|---|---|---|
| tencent / stock | 已存在 5224 标的任务 | 进行中，受上游 60/min 配额限制 |
| binance / usdm | 659 标的 | 202 创建；实际跑出 attempt（`BELUSDT` 等）；公平配额前被大任务饿死，已修 `perIntentCap` |
| binance / spot | 1372 标的 | 202 创建；实际出现 attempt（symbol 里含 URL 编码，如 `ACH%2FUSDT`，待产品化解码） |
| okx / spot（ccxt） | 1210 标的 | 202 创建；实际跑出 attempt（`ACH%2FUSDC` 等） |
| bybit / perp（ccxt） | 3524 标的 | 202 创建；实际跑出 attempt（`1000TOSHI%2FUSDT` 等） |
| fmp / stock | all | 400 `bad-selector`：FMP 缺少 API Key（设置里未填，环境也没有） |
| eastmoney / sse / szse | all | 400：当前桌面 profile 没有注册这些 lake 市场（插件未装，不是 selectors 的问题） |

暴露并已修：**perTick 全局限额被一个大 Intent 独占**，导致新建的 provider 任务一直 queued。
修复：每拍按 `ceil(perTick / 有活的 Intent 数)` 给每条 Intent 配额，至少 1；单 Intent
仍是完整 `perTick`。测试 `多个 Intent 共享 perTick 时每条都有配额`。

为了在同一台旧 host 上证明每个新任务真的能跑，我临时 pause 了 tencent/binance，
让 okx、bybit 各自单独跑出一轮 attempt，再 resume；五条任务现在都 running，
`binance:usdm`、`binance:spot`、`okx:spot`、`bybit:perp`、`tencent:stock` 均有真实
bars attempt。重启加载公平配额后它们会并行推进。

**已补产品化**：ccxt 的 symbol 是 URL 编码的（`ACH%2FUSDT`），卡片/详情已用 `displaySymbol` 解码显示；FMP/未安装 provider 的错误仍需要从市场列表或新建表单提前提示，而不是到 create 才 400。

**任务卡状态口径**：`TaskView.state` 对 `all`/`rank` 按自己的覆盖判定；`IntentView.state`
仍是整条 Intent 的结论。两者不能互相冒充。

## 验证状态

共 **31 tests / 23 files**；每次运行的逐条结果、失败归因与复跑记录见
[`RESULTS.md`](./RESULTS.md)。真实下载：binance/usdm/BTCUSDT，模板默认 90d/1d 与
7d/1h 两条主链都跑通。

| 故事 | 状态 | 截图 |
|---|---|---|
| S0 | ✅ | s0-entry / s0-back / s0-reenter |
| S1/S2 | ✅（模板默认 90d/1d 完成；表单校验/日期） | s1-empty / s1-prefilled / s1-created / s1-done / s2-validation / s2-date / s2-rank |
| S3 | ✅ | s3-latest / s3-follow / s3-reload |
| S4 | ✅ | s4-symbol / s4-selected |
| S5 | ✅（120 卡、50/页、搜索、六状态/chip） | s5-list / s5-pages / s5-search / s5-states / s9-truncated |
| S6 | ✅（详情/空态/作用域/暂停/继续/删除/写失败） | s6-detail / s6-detail-empty / s6-scope / s6-pause / s6-resume / s6-delete |
| S7 | ✅（五态 + blocked + 空态 + facts + 跳任务） | s7-coverage / s7-coverage-dialog / s7-coverage-states / s7-coverage-states-dialog / s7-coverage-empty / s7-coverage-facts / s7-coverage-to-task / s7-task-to-coverage |
| S8 | ✅（市场/存储 + 跳覆盖） | s8-market / s8-storage / s8-market-health / s8-storage-matrix / s8-storage-to-coverage / s8-candidate-to-coverage / s9-market-error / s9-storage-error |
| S9 | ✅（只读/整页失败/部分失败/truncated/慢读） | s9-readonly / s9-error / s9-partial / s9-partial-retry / s9-truncated / s9-slow-markets / s9-slow-series |
| S10 | ✅（刷新/560px/中文/键盘） | s10-reload / s10-narrow / s10-narrow-dialog / s10-zh / s10-keyboard |

## 已知缺口（必须在 E2E 里显式标记，不能假装通过）

| 缺口 | 影响 | 处理 |
|---|---|---|
| 写 409（只读竞争）只在组件测试覆盖 | E2E 只读用 envelope 注入 | 需要并发实例/锁竞争场景，成本高 |
| 任务卡 `blocked(unsupported)` 原因未单独 E2E | 只覆盖覆盖面板的 blockedBy | 用 route 注入不支持 kind/tf 可补 |
| 真实 1m/5m 长窗口未跑 | 1500 bar/窗口的多 tick 进度只在单元测试 | 需要更长预算或 mock provider |

这些缺口不是「测试通过」：故事文档先把它们写出来，`09-states.spec.ts` / `10-...spec.ts`
对当前行为做断言，后续修复时再改断言。
