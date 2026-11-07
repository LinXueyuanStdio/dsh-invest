# 历史数据下载 E2E 结果（2026-11-06）

## 运行

```bash
pnpm --filter dsh-invest run build   # 或 pnpm run build:all
DSH_E2E_PATH=e2e/download-historical-data node scripts/e2e.mjs
```

规模：**31 tests / 23 files**。
真实 DSH + 临时 `DSH_HOME`/工作区 + Chrome；真实下载用
`binance / usdm / BTCUSDT`，模板默认 90d/1d 与 7d/1h 两条主链都跑通。

### 2026-11-06（终态结算 / 分组 / 两段删除这一轮）

| 运行 | 结果 | 说明 |
|---|---|---|
| 全量第一轮 `DSH_E2E_PATH=e2e/download-historical-data` | **28 passed / 3 failed**（12.5m） | 3 条失败：03 是本轮**新写断言**数错了 `[data-task-id]`（详情弹窗也带这个属性）；20-task-states#1 与 22-market-storage-matrix#1 **未归因**，只观察到卡在 `openDownloads` 的入口点击上（`element was detached from the DOM` 重试到 90s 超时）。 |
| 03 单跑（修断言后） | **1 passed**（1.2m） | 两段删除、结算定位点、删除后结算消失的断言全绿。 |
| 03+20+22 聚焦 | **4 passed / 1 failed**（4.0m） | 20#1、20#2、22#1、22#2 全绿；03 挂在**既有的**「120s 内等到 `data-state="done"`」上（真实下载/回补这一轮慢），单跑即绿。 |
| 全量第二轮 | 1–16 全绿后由 agent 主动中止 | 03 在本轮 1.1m 内跑完（含结算断言）；中止只为省时间，不是失败。 |
| **最终全量** `DSH_E2E_PATH=e2e/download-historical-data` | **31 passed / 31**（9.5m） | 含 03 / 20 / 22；20#1、22#1 不再复现。之后针对残缺结算、按 Intent 结算、页面边界空段、legacy 耗时等再跑聚焦，未改 E2E 主链。 |
| **批量化 / 删除 in-flight 后全量** | **31 passed / 31**（9.5m） | 03 含两段删除 + 删除中 + 结算清理。 |
| **venue 聚合 / 隐藏完成 / 分页续拉后全量** | **31 passed / 31**（9.5m） | 16 改为「加载更多」续拉断言。 |
| **覆盖只看缺陷 / 中文标签 / intents 读缓存后全量** | **32 passed / 32**（9.8m） | 23 新增全绿隐藏与编码标的用例。 |
| **市场任务卡 / 标的抽屉 / host 速率后全量** | **32 passed / 32**（9.6m） | 当前代码最终证据；02/03/07/11/20/24 改为市场卡 + 抽屉/完成详情路径。 |

结论：**31/31 全绿**。20#1 / 22#1 的 `openDownloads` 入口点击已改为每次重新解析
locator、失败只重试这一下（不刷新页面），并给 22 的两条故事加 `test.slow()`；最终
全量未再出现 detached。真实 Binance 下载仍可能慢：03 的 done 等待上限已从 120s
提高到 180s。

## 故事与截图

| 故事 | 结果 | 证据 |
|---|---|---|
| S0 入口/返回/四 tab | ✅ | `s0-entry.png` `s0-back.png` `s0-reenter.png` |
| S1/S2 空态、模板、90d/1d 下载 done、校验/日期 | ✅ | `s1-empty.png` `s1-prefilled.png` `s1-created.png` `s1-done.png` `s2-validation.png` `s2-date.png` `s2-rank.png` |
| S3 latest/follow | ✅ | `s3-latest.png` `s3-follow.png` `s3-reload.png` |
| S4 标的弹窗 | ✅ | `s4-symbol.png` `s4-selected.png` |
| S5 任务列表分页/搜索/truncated/六状态 | ✅ | `s5-list.png` `s5-pages.png` `s5-search.png` `s5-states.png` `s9-truncated.png` |
| S6 详情/空态/作用域/暂停/继续/两段删除 | ✅ | `s6-detail.png` `s6-detail-empty.png` `s6-scope.png` `s6-pause.png` `s6-resume.png` `s6-delete-armed.png`（上膛态）`s6-delete.png`（删完） |
| S7 覆盖五态/blocked/空态/facts/跳任务 | ✅ | `s7-coverage.png` `s7-coverage-dialog.png` `s7-coverage-states.png` `s7-coverage-states-dialog.png` `s7-coverage-empty.png` `s7-coverage-facts.png` `s7-coverage-to-task.png` `s7-task-to-coverage.png` |
| S8 市场/存储 + 错误重试 | ✅ | `s8-market.png` `s8-storage.png` `s9-market-error.png` `s9-storage-error.png` |
| S9 只读/整页/部分失败/skipped | ✅ | `s9-readonly.png` `s9-error.png` `s9-partial.png` `s9-partial-retry.png` `s9-truncated.png` |
| S10 刷新/560px/中文/键盘 | ✅ | `s10-reload.png` `s10-narrow.png` `s10-narrow-dialog.png` `s10-zh.png` `s10-keyboard.png` |

磁盘证据（S1/S6）：`intents.json` 的 `target.kind` 为 `range`/`latest`/`follow`；
序列目录有 `tail.jsonl` 或 `part-*.parquet`；没有 `*.meta.json`；删除意图后数据文件仍在。
结算证据（S6，03-inspect）：真实 range 追平后 `_meta/settlements.json` 出现该意图的
`finishedAt`，刷新后完成时刻与卡片耗时都不变；两段删除的第二下之后该条目一起消失。

### 本轮新增 / 变化

| 项 | 内容 | 证据 |
|---|---|---|
| 卡片分组 | `downloads-task-live` / `downloads-task-settled` 两段，标题带整段数量 | `s5-states.png`、`s6-delete-armed.png` |
| 运行/终止信息 | 卡片耗时（已结算卡由 `finishedAt` 定格）、`series done/total`、`detail` | `s6-delete-armed.png`（`Elapsed 29s` / `Series 1/1`）、20-task-states |
| 两段删除 | 第一下只上膛（`data-armed="true"`、文案变 `Confirm delete`），第二下才 DELETE | `s6-delete-armed.png` + 03-inspect 断言 |
| wire 字段 | 注入式 IntentView 必须带 `startedAt`；缺了客户端形状校验会抛错，`listIntents` 整体被拒绝，页面显示 `downloads-task-error` + 重试 | 08/09/11/13/16/23/24/25 的 fixture 已补齐 |
| 截图 | 只新增 `s6-delete-armed.png`；其它已提交关键帧在 Task 4 就刷新过，本轮重跑的像素差全部来自耗时/实时行情文本，**没有重提交** | `git status` 里只剩这一张新图 |

### 本轮 E2E 抓到的（非产品 bug）

1. **`startedAt` 变成必填后，route 注入的卡会让整页任务列表报错**：`downloads-api.ts`
   的 `intentViewOf` 抛 `shapeError`，`listIntents()` 整体被拒绝，页面渲染
   `downloads-task-error` + 重试按钮 —— 不是静默丢卡、也不是空表。这类问题组件测试
   看不见（它们直接构造 wire 对象），只有全量 E2E 会踩出来 —— 所以改 wire 必须全量跑。
2. **详情弹窗也带 `data-task-id`**：两段删除的「卡片还在」断言必须限定在
   `downloads-task-list` 里数，否则会把弹窗自己算进去（本轮第一版就栽在这）。

## 本轮 E2E 发现并修掉的真问题

1. **调度器启动被名录刷新阻塞**：100+ ccxt 驱动的 `listInstruments()` 串行 await
   在定时器之前，卡片一直 queued。改为后台刷新 + 并发上限。
2. **页面不轮询**：任务卡只在挂载/写操作后读一次。加 5s 可见时轮询。
3. **结束日期用 23:59:59.999**：最后一根 1h bar 收盘在 00:00，永远未收线（99%）。
   改为下一天 00:00 作为开区间上界。
4. **90d/1d 本地午夜 vs UTC 日线网格**：起点按 1d 向上取整到 UTC 00:00，终点裁到
   最后一根已收盘日线；host 投影/客户端进度分母都按对齐窗口计算。模板默认 90d/1d
   现在完成。
5. **tab 没有方向键**：补 roving tabindex + Arrow/Home/End。
6. **卡在「正在读取下载任务…」**：5s 轮询会在慢读（市场 5s / 单序列 8s 超时）落地前
   取消上一轮，状态永远 loading。加 in-flight guard，轮询等上一轮结束；host `/markets`
   不再逐市场串行 live listInstruments，市场/单序列都有超时降级。
7. **存储占用 signal timed out**：`/lake/storage` 原来逐序列 readdir/stat/解析 tail；
   改为只读 SQLite 索引（series_part/tail/state），真实大湖上从分钟级降到一次查询。
8. **新建下载按钮**不再用深色 primary，和 Back/其它页头按钮同高同风格。
9. **结算按 Intent 判定**：同一序列上别的 Intent 的 fatal attempt 不再让已完成
   Intent 永远没有 `finishedAt`；结算文件损坏时仍冻结 latest completion，只是不写结算。
10. **完成态不拿旧错误当原因**：已结算但没 detail 时不再回退到结算前的 attempt
    message；没有 `finishedAt` 的 legacy done 卡耗时显示 `—`。
11. **分页边界不画空段**：本页没有某段卡片时整段不渲染，翻页后才出现。
12. **CLI summary 带生命周期字段**：`download.status/list` 返回
    `startedAt/finishedAt/detail/lastAttempt`，不只旧列。
13. **结算批量写**：一个 tick 的多条首次结算合并成一次读、一次写（`settleMany`），
    不再逐条读改写整份 JSON。
14. **删除请求有 in-flight**：第二下删除后按钮禁用并显示「删除中」，失败时详情不收起；
    成功才收起。

## 仍缺（见 README「已知缺口」）

- 写 409（并发只读竞争）未做 E2E；只读用 envelope 注入。
- 任务卡 `blocked(unsupported)` 原因未单独 E2E。
- 真实 1m/5m 长窗口（>1500 bar）未跑完整多 tick。
- `openDownloads` 的入口点击曾偶发被打断；已加 locator 重解析重试与 22 的
  `test.slow()`，最终 31/31 全量通过，但该 flake 的根因仍未完全归因。
- 真实 Binance 下载可能超过 120s 才 `done`；03 的等待已放宽到 180s。
