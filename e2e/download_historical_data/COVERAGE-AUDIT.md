# E2E 覆盖审计（2026-11-05）

## 方法

1. 从 `src/client/components/downloads/**` 抽出全部 `data-action` / `data-testid`；
2. 逐个在 `e2e/download_historical_data/*.spec.ts` 里找引用；未引用即缺口；
3. 对照 `feature-matrix.md` 的 A–L 类，补行为断言（不只看元素在不在）。

当前：**22 个 spec、29 条 test**；下载组件里的 **所有** `data-action` 与
`data-testid` 都至少被一条 E2E 引用（`grep` 结果为空）。

## 覆盖映射

| 区域 | 主要功能 | spec |
|---|---|---|
| 入口/壳 | 策略页入口、返回、焦点、四 tab、Header 只有返回+标题 | 01、15 |
| 新建/校验 | 90d 模板、static/latest/follow、缺结束/缺周期/缺标的/rank 0、日期弹窗（月/上下月/今天/选日/未来禁用）、取消保留 | 02、05、19 |
| 标的弹窗 | 搜索、多选、已选、移除、重置、取消/确定、error/retry/empty/loading/more/all/total | 02、04、21 |
| 任务列表 | 空态、真卡、120 卡分页/更多/搜索、truncated、skipped、六状态/chip 过滤 | 02、08、11、16、20 |
| 详情 | 行、空态、双意图作用域、暂停/继续、删除、写失败 action-error | 03、13、20 |
| 覆盖 | 五态、blocked、空态、segbar、弹窗 facts、真实覆盖 | 03、09、23 |
| 市场 | 健康字段（state/backoff/error/rate/pending/lag）、空态、读失败+重试 | 03、12、22 |
| 存储 | 合计、按市场、压实、loading、读失败+重试 | 03、12、22 |
| 只读/错误 | readOnly 条与写入口禁用、整页失败+重试、面板 unavailable+retry、部分失败、慢 markets/series 超时 | 06、11、12、24 |
| 持久化/磁盘 | 刷新后重建、intents range/latest/follow、part/tail、无旁文件、删意图留数据 | 02、03、07 |
| 响应式/i18n/键盘 | 560px 不溢出、弹窗在视口、中文切换并切回、方向键/Home/End | 10、15、17 |

## 审计后补的测试

- `19-date-picker`：月历标题、星期、上下月、今天、选日、未来日 disabled。
- `20-task-states`：六状态卡、chip 计数/过滤、详情空态、双意图作用域、暂停 500。
- `21-symbol-states`：loading/error/retry/empty/more/remove/all/total。
- `22-market-storage-matrix`：backoff/lastError/rate、市场空态、存储 loading/compaction/按市场。
- `23-coverage-empty-facts`：coverage-empty、segbar、弹窗 facts。
- `24-loading-resilience`：markets 挂 7s、单 series 挂 10s 时页面仍离开 loading。

## 仍无法自动化/未覆盖

| 缺口 | 原因 | 处理 |
|---|---|---|
| 写 409（并发只读竞争） | 需要两个真实实例同时写同一湖 | 组件测试覆盖，E2E 只读用 envelope 注入 |
| 任务卡 `blocked(unsupported)` 原因 | 需要构造市场能力裁剪 | 覆盖面板 blocked 已测，卡级未测 |
| 真实 1m/5m >1500 bar 多 tick | 单条故事会超过预算 | 窗口切分由 host 单测覆盖 |
| 市场切换后 tf 保留 | 现有市场 timeframes 基本相同，UI 无可观察差异 | 组件测试覆盖 |
