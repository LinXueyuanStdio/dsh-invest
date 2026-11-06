# 历史数据下载：功能点验收矩阵

每一行是一个**用户可见功能点**或**必须成立的系统事实**。故事 ID 对应 `README.md` 的 S0–S10。
`data-*` 是稳定定位器；文案断言只用于用户可见结果，中英文各跑一次。

## A. 入口、页面壳与导航

| # | 功能点 | 故事 | 定位 / 断言 |
|---|---|---|---|
| A1 | 投资策略 tab 右上角有「下载历史数据」 | S0 | `button[data-action="downloads"]` 可见、可点 |
| A2 | 从列表页进入 | S0 | 点入口 → `[data-testid="downloads-page"]` 可见；标题「历史数据下载」 |
| A3 | 从策略详情页进入 | S0 | 详情页 header 仍有入口；点后同一页面 |
| A4 | 从 Run 页进入 | S0 | Run header 仍有入口；点后同一页面 |
| A5 | 返回策略页 | S0 | `button[data-action="back"]` → 策略列表/原视图恢复 |
| A6 | 返回后焦点回入口 | S0 | `document.activeElement` 是 `data-action="downloads"` 按钮 |
| A7 | 下载页内点 header 其它动作先返回策略页 | S0 | 点「新建策略/手动下单」等不产生死按钮，先回到策略页再执行 |
| A8 | 四个 tab 固定顺序 | S0/S5/S7/S8 | `role=tab` 文本：任务/覆盖/市场/存储；`aria-selected` 跟随 |
| A9 | 四个面板都存在（隐藏非当前） | S0 | `role=tabpanel` 4 个；非当前 `hidden`；`aria-controls` 全部可解析 |
| A10 | 只读条只在只读实例出现 | S0/S9 | `[data-testid="downloads-readonly"]` 仅 `readOnly:true` 时可见 |
| A11 | 页面级加载态 | S0 | 首屏 `downloads-task-loading`，不出现空态假象 |
| A12 | 页面级读失败 + 重试 | S9 | `downloads-task-error` + `button[data-action="retry-load"]`；重试后恢复 |
| A13 | 面板不可用占位 + 重试 | S9 | `downloads-panel-unavailable` + `button[data-action="retry-panels"]` |

## B. 新建下载表单（单页）

| # | 功能点 | 故事 | 定位 / 断言 |
|---|---|---|---|
| B1 | 入口按钮「新建下载」 | S1/S2 | `button[data-action="new-download"]`；非 ready/只读/市场失败时 disabled |
| B2 | 空态 CTA「下载最近 90 天」 | S1 | `downloads-task-empty` + `button[data-action="template-90d"]`；只打开表单，不直接写 |
| B3 | 市场下拉 | S2 | `select`（`downloads-new-market`）列出 `/markets`；选择后周期按市场能力过滤 |
| B4 | 市场读失败禁止新建 | S9 | `downloads.new.marketsError` 文案；入口与 CTA 都 disabled；点 CTA 不打开表单 |
| B5 | 周期多选 | S2 | 每个周期一个官方 `Pill`（`aria-pressed`）；至少一个；提交后 `intents.tfs` 与选择一致。**kind 不可选，提交市场全部 kinds（已知缺口）** |
| B6 | 周期全选/清空 | S2 | `button[data-action="tf-all"]` / `tf-none`；清空后提交触发 `downloads.new.error.tfs` |
| B7 | 换市场保留仍有效周期 | S2 | 从 `1d,1h` 换到只有 `5m,1h` 的市场后仍选 `1h`，不塌成默认 |
| B8 | 起点预设 7/30/90 天 | S2 | 三个按钮 `aria-pressed` 唯一；提交 `from` 为对应日 00:00 |
| B9 | 自定义起点打开日期弹窗 | S2 | `button[data-action="from-custom"]` → `downloads-date-dialog` |
| B10 | 自定义起点取消保留原预设 | S2 | 打开后取消 → 原预设仍 `aria-pressed`，提交用它 |
| B11 | 自定义起点选中后替换预设 | S2 | 选一天 → 自定义选中、预设取消、提交用该日 |
| B12 | 结束日期仅静态下载显示 | S2/S3 | `static` 显示「选择结束日期」；`latest/follow` 不渲染、提交不带 `to` |
| B13 | 静态结束日期必填 | S2 | 不选结束 → `downloads.new.error.to` |
| B14 | 结束早于起点被拒 | S2 | `downloads.new.error.range`；不发请求 |
| B15 | 静态 `to` 不超过现在 | S2 | 选今天可提交；提交值 ≤ 当前时刻（前端 clamp + host 二次校验） |
| B16 | 标的「全部」 | S2 | 默认选中；提交 `selector.kind='all'`；无 symbol 必填错误 |
| B17 | 标的「按成交量前 N」 | S2/S4 | 选 rank；N 必须 >0 整数；`0`/负数/小数触发 `downloads.new.error.rank` |
| B18 | 标的「指定标的」入口 | S4 | `button[data-action="pick-symbols"]`；未选时提交触发 `downloads.new.error.symbols` |
| B19 | 动作三选一 | S2/S3 | `static/latest/follow`；各自 hint 文案；互斥 |
| B20 | 提交 | S2/S3 | `downloads-new-submit` → 202 → 表单关闭、任务卡出现、页面不整页 loading |
| B21 | 取消 | S2 | `downloads-new-cancel` 关闭、不写任何事实 |
| B22 | 表单内校验错误留在表单 | S2 | `downloads-new-error` 显示；对话框不关闭 |
| B23 | 写失败落到页面错误条 | S9 | 409/500 → `downloads-action-error`；可重试，不重开表单 |
| B24 | 只读时不能打开表单 | S9 | 入口/CTA disabled；`openNew` 二次守卫；提交 disabled |

## C. 日期弹窗

| # | 功能点 | 故事 | 定位 / 断言 |
|---|---|---|---|
| C1 | 月历、星期表头 | S2 | `downloads-date-month` 显示 `YYYY 年 M 月`；`downloads-date-weekdays` 七日 |
| C2 | 上/下月 | S2 | `date-prev`/`date-next` 改变月份；未来只含未来日的月份禁用下月 |
| C3 | 未来日期禁用 | S2 | 今天之后的 `button[data-action="date-day"]` disabled |
| C4 | 今天 | S2 | `date-today` 选中当天并关闭 |
| C5 | 选日精确到日 | S2 | 选日后弹窗关闭；表单显示 `YYYY-MM-DD`；提交为当地 00:00 |
| C6 | 取消 | S2 | `date-cancel` 关闭且不改值 |
| C7 | 键盘/焦点 | S2 | Esc 关闭；焦点回到触发按钮；Tab 不逃出弹窗 |

## D. 标的选择弹窗

| # | 功能点 | 故事 | 定位 / 断言 |
|---|---|---|---|
| D1 | 打开/关闭 | S4 | `downloads-symbol-dialog` role=dialog；`symbol-cancel` 关闭 |
| D2 | 服务端搜索 | S4 | 输入 `BTC` → 请求 `q=BTC`；结果只含匹配 |
| D3 | 分页「加载更多」 | S4 | `symbol-more` 追加下一页、不覆盖已显示；游标耗尽后按钮消失 |
| D4 | 多选 | S4 | 点 `symbol-row` 切换选中；`aria-selected`/勾选状态同步 |
| D5 | 已选面板 | S4 | `symbol-tab-selected` 只显示已选；`symbol-remove` 移除单个 |
| D6 | 重置 | S4 | `symbol-reset` 清空当前弹窗内选择（确定前不影响父表单） |
| D7 | 取消不改变父表单 | S4 | 取消后父表单仍是打开前的选择 |
| D8 | 确定回填 | S4 | `symbol-apply` → 表单显示「已选 N 个」；提交 `selector.symbols` 精确 |
| D9 | 空/错误/加载态 | S4/S9 | `downloads-symbol-empty/error/loading` 各有可断言文本；错误有 `symbol-retry` |
| D10 | 搜索竞态 | S4 | 慢的旧查询返回不覆盖新查询结果 |
| D11 | 弹窗层级 | S4 | portal 到 body；Esc 只关最上层（不关下面表单） |

## E. 任务列表（按标的）

| # | 功能点 | 故事 | 定位 / 断言 |
|---|---|---|---|
| E1 | 卡片按标的一行 | S5 | `[data-task-id="task:venue:marketType:symbol"]` |
| E2 | 卡片字段 | S5 | symbol、venue/marketType、tfs、状态 chip、`series done/total`、覆盖率条/百分比 |
| E3 | 状态 chip 计数 | S5 | `chip-all` 与各状态 chip 数量正确；点击过滤 |
| E4 | 状态排序 | S5 | 失败/受阻/暂停/进行中/排队/追平/完成（注意优先） |
| E5 | 搜索 | S5 | 输入 symbol 过滤；无命中 `downloads-task-nomatch` |
| E6 | 50/页 | S5 | 首屏最多 50 卡；`还有 N 个` 显示剩余 |
| E7 | 加载更多 | S5 | `button[data-action="more"]` 追加 50，已有卡不丢 |
| E8 | 空态 | S1 | `downloads-task-empty` + CTA；只读/无市场文案区分 |
| E9 | 部分读失败 | S9 | `downloads-skipped` + `retry-skipped`；成功卡仍在；重试补齐缺卡 |
| E10 | 分页裁剪 | S9 | `downloads-truncated` 提示；不静默当完整 |
| E11 | 暂停/继续 | S6 | 卡片 `pause`/`resume`；状态立即更新；写 Suppression |
| E12 | 重试 | S6 | 失败/受阻卡 `retry`；追加 retry 事件；重新进入 running |
| E13 | 详情入口 | S6 | `detail` 打开 `downloads-task-detail` |
| E14 | 只读 | S9 | 暂停/继续/重试禁用；详情仍可看 |
| E15 | 多 Intent 同标的合并 | S5 | 一张卡含 `intentIds` 多个；窗口/进度并集；状态取最紧急 |
| E16 | 操作后只重读一次 | S5/S6 | 暂停/重试后 `listIntents` 只多一次；搜索/分页/筛选不丢 |
| E17 | 终态结算 | S5/S6 | range/latest 追平后 `_meta/settlements.json` 写一次（first-wins）；卡片耗时由 `finishedAt` 定格，刷新/重建不移动；删除意图后这条结算一起消失（03-inspect） |
| E18 | 运行/终止信息 | S5/S6 | 卡片 `downloads-card-duration` 显示耗时、`series done/total`；`downloads-card-detail` 已结算时只取 settlement detail；未结算才回退最近一次 attempt 的 message（旧错误不会被当成完成原因） |
| E19 | 进行中/已完成分组 | S5 | `downloads-task-live` / `downloads-task-settled` 两段；标题带整段数量（`进行中 N` / `已完成 N`）；某段在本页没有卡片时不渲染，翻页后才出现 |
| E20 | 两段删除 | S6 | 第一次点 `delete` 只置 `data-armed="true"`、文案变「确认删除」，不发 DELETE；第二次才删；3 秒无第二下或关闭详情即收回 |
| E21 | 结算按 Intent 判定 | S6 | 同一序列上别的 Intent 的 fatal attempt 不挡住本 Intent 的 `finishedAt`（scheduler 单测） |

## F. 任务详情

| # | 功能点 | 故事 | 定位 / 断言 |
|---|---|---|---|
| F1 | 每序列一行 | S6 | `downloads-detail-row`；kind/tf、segments、parts/tail、last、wantedBy/blockedBy |
| F2 | 覆盖条五态 | S6 | 与覆盖 tab 同一 `data-status` 词汇 |
| F3 | 空事实 | S6 | `downloads-detail-empty` |
| F4 | 暂停/继续/重试 | S6 | 对全部成员意图生效；只读禁用 |
| F5 | 删除 | S6 | 两段确认后 `delete` → 意图与其结算事实删除、卡消失、已下载数据保留 |
| F6 | 删除先关详情 | S6 | 确认后详情关闭，再发写请求 |
| F7 | 多成员作用域提示 | S6 | `downloads-detail-scope` 说明会连带同意图其它标的 |
| F8 | 关闭/Esc/焦点 | S6 | `detail-close`/Esc 关闭；焦点回卡片 |

## G. 覆盖 tab

| # | 功能点 | 故事 | 定位 / 断言 |
|---|---|---|---|
| G1 | 按市场/标的分组 | S7 | 行内出现 venue/marketType/symbol |
| G2 | legend 五态 | S7/S10 | `downloads-coverage-legend`：已下载/缺口/核对为空/休市/未知 |
| G3 | 覆盖条 | S7 | `downloads-segbar` 内每段 `downloads-seg[data-status]`；比例按时间长度 |
| G4 | 行打开居中弹窗 | S7 | `downloads-coverage-row` → `downloads-coverage-dialog` role=dialog；portal |
| G5 | 弹窗事实 | S7 | segments 日期/原因、parts/tail、wantedBy、blockedBy、lastTs |
| G6 | 空覆盖 | S7 | `downloads-coverage-empty`；不伪造一条 100% |
| G7 | blocked 标记 | S7 | `downloads-coverage-blocked` 可见；原因来自 `blockedBy` |
| G8 | 面板读失败 | S9 | `downloads-panel-unavailable` + `retry-panels`；不显示假空 |
| G9 | 未知优先 | S7 | 同一段既有 covered 又有 unknown 时显示未知（host 规则） |
| G10 | 关闭/Esc | S7 | `coverage-close`/Esc；焦点回行 |
| G11 | 市场标题跳存储 | S7/S8 | 点市场标题切 Storage 并只看该市场 |
| G12 | wantedBy 反查任务 | S7 | 弹窗里每个 Intent 是按钮；点后切 Tasks 并打开该卡详情 |

## H. 市场健康 tab

| # | 功能点 | 故事 | 定位 / 断言 |
|---|---|---|---|
| H1 | 市场行 | S8 | `downloads-market-row` 每市场一行 |
| H2 | 状态排序 | S8 | error > paused > backfilling > live > idle |
| H3 | 标的数 | S8 | `downloads.market.symbols`；索引没建时 0 + `symbolsIndexed=false`，不再逐市场上游兜底 |
| H4 | 待处理 | S8 | `downloads.market.pending`；follow 不计 pending |
| H5 | 滞后 | S8 | `downloads.market.lag` 来自最新 tf，不是最粗 tf |
| H6 | 退避 | S8/S9 | `downloads-market-backoff`；无退避不显示 |
| H7 | 最近错误 | S8/S9 | `downloads-market-error` 显示 driver message；无错误不显示 |
| H8 | 速率 | S8 | `downloads-market-rate`：bars/请求/权重；null 不显示 |
| H9 | null vs 0 | S8 | 0 显示 0，null 显示空/—，不混 |
| H10 | 空/失败 | S8/S9 | `downloads-markets-empty` vs `downloads-markets-panel-error` + `retry-markets-panel` |
| H11 | 无写按钮 | S8 | 面板内没有暂停/重试/删除；整行可点只是跳覆盖，不是写 |

## I. 存储 tab

| # | 功能点 | 故事 | 定位 / 断言 |
|---|---|---|---|
| I1 | 懒加载 | S8 | 首次进入存储才发 `getStorage()`；之前 0 次 |
| I2 | loading/error/retry | S8/S9 | `downloads-storage-loading/error` + `retry-storage` |
| I3 | 六个合计 | S8 | parts/tail/cache/meta/total/free；`data-bytes` 与 host 字段一致 |
| I4 | 剩余空间 | S8 | 有值显示；`null` 显示 `—` |
| I5 | 序列计数 | S8 | total 包含当前 Intent 想要但未索引的序列，与覆盖面板同口径；unindexed/unknown 显式写出 |
| I6 | 待压实 | S8 | 数量/体积/候选；空时 `compactionEmpty` |
| I7 | 按市场 | S8 | 每市场 bytes/parts/tail/unknownParts/unindexedSeries |
| I8 | 不重复计数 | S8 | total = parts+tail+cache+meta，六块互斥 |
| I9 | 无旁文件 | S10 | 磁盘不存在 `*.meta.json`/manifest；meta 计数来自 `_meta` |
| I10 | 市场行跳覆盖 | S8 | 点市场行切 Coverage，`downloads-coverage-filter` 显示该市场 |
| I11 | 压实候选跳覆盖 | S8 | 点候选切 Coverage，过滤到该 seriesId |
| I12 | 计数对齐 | S8/S7 | 存储 `series.total` 含未索引的当前 Intent 序列，覆盖行数同口径 |

## J. 只读、错误与边界

| # | 功能点 | 故事 | 定位 / 断言 |
|---|---|---|---|
| J1 | 只读 envelope | S9 | `readOnly:true` → 只读条；所有写按钮 disabled；仍可读覆盖/存储/详情 |
| J2 | 无市场 | S1/S9 | 空态 `noMarket`；CTA disabled；不打开表单 |
| J3 | 市场读失败 | S9 | 新建禁用 + 市场面板错误 + 两个重试 |
| J4 | 任务读失败 | S9 | 页面错误 + `retry-load` |
| J5 | 单 intent series 失败 | S9 | 跳过 + `downloads-skipped`；不整页失败 |
| J6 | 分页游标耗尽 | S5 | 空页 + `nextCursor:null`；不循环、不重复 |
| J7 | 未知/索引中 | S7/S9 | `blocked(indexing)` 原因显示；不显示 done |
| J8 | 不支持 kind/tf | S7/S9 | `unsupported` 原因；不显示 done；详情可解释 |
| J9 | 裁剪的 latest 不完成 | S9 | 卡片不出现 done；说明被裁剪 |
| J10 | 写 409 | S9 | 错误条可读；不重开表单；不乐观改状态 |

## K. i18n、可访问性、响应式、刷新

| # | 功能点 | 故事 | 定位 / 断言 |
|---|---|---|---|
| K1 | 中英文全覆盖 | S10 | 设置切中文后入口/标题/tab 全中文；无 raw key（17-i18n） |
| K2 | 占位符 | S10 | 中文界面下文案插值正常，无 `{...}` 残留 |
| K3 | 窄面板 560px | S10 | 不横向滚动；卡片/表单/弹窗不出视口；按钮不重叠 |
| K4 | 弹窗可访问性 | S10 | role=dialog、aria-modal、焦点陷阱、Esc、关闭后还焦点 |
| K5 | tab 键盘 | S10 | 方向键/Home/End 切 tab，roving tabindex，焦点跟随（15-keyboard） |
| K6 | 刷新持久 | S10 | reload 后任务/覆盖/存储仍从事实重建 |
| K7 | 不用 `/lake/tasks` | S10 | 网络记录里没有该请求；卡片完全来自 intents+series |
| K8 | 不伪造空 | S9 | 读失败不显示「没有任务/没有市场」；错误与空分开 |
| K9 | 截图 | 全部 | 每个故事至少 1 张关键帧；失败时保留 trace/截图 |

## L. 系统事实（磁盘 / API）

| # | 事实 | 故事 | 证据 |
|---|---|---|---|
| L1 | 意图持久化 | S1/S2/S3 | `_meta/intents.json` 有对应 target/selector/venue/marketType |
| L2 | 暂停是独立事实 | S6 | `_meta/suppressions.json` 有 scope；Intent 无 paused 字段 |
| L3 | 重试是追加事件 | S6 | `_meta/attempts.jsonl` 末尾有 `{"type":"retry"}` |
| L4 | 下载落 part/tail | S2 | 序列目录出现 `part-*.parquet`/`tail.jsonl`；没有 meta 旁文件 |
| L5 | 覆盖索引在 SQLite | S7 | `_cache/lake.sqlite` 有 `series_part`/`series_tail` 行；part 附近无索引文件 |
| L6 | 删除意图不删数据 | S6 | 意图消失，part/tail 仍在 |
| L7 | 订阅迁移 | S3 | `subscriptions.json.migrated`；follow Intent 出现；`backfill.queue.json` 不存在 |
| L8 | 只读不写 | S9 | 只读实例点击后 attempts/completions/intents 不变 |
| L9 | 目录布局 | S10 | `venue/marketType/symbol/kind/tf/{part,tail}`；无 manifest |
| L10 | CSV 保留坏行 | S7 | 手工加一行坏 CSV 后 UI 仍可读；写回后坏行还在 |
