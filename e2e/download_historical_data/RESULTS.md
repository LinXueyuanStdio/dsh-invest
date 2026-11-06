# 历史数据下载 E2E 结果（2026-11-05）

## 运行

```bash
pnpm run build:all
DSH_E2E_PATH=e2e/download_historical_data node scripts/e2e.mjs
```

结果：**31 passed / 23 files**。
真实 DSH + 临时 `DSH_HOME`/工作区 + Chrome；真实下载用
`binance / usdm / BTCUSDT`，模板默认 90d/1d 与 7d/1h 两条主链都跑通。

## 故事与截图

| 故事 | 结果 | 证据 |
|---|---|---|
| S0 入口/返回/四 tab | ✅ | `s0-entry.png` `s0-back.png` `s0-reenter.png` |
| S1/S2 空态、模板、90d/1d 下载 done、校验/日期 | ✅ | `s1-empty.png` `s1-prefilled.png` `s1-created.png` `s1-done.png` `s2-validation.png` `s2-date.png` `s2-rank.png` |
| S3 latest/follow | ✅ | `s3-latest.png` `s3-follow.png` `s3-reload.png` |
| S4 标的弹窗 | ✅ | `s4-symbol.png` `s4-selected.png` |
| S5 任务列表分页/搜索/truncated/六状态 | ✅ | `s5-list.png` `s5-pages.png` `s5-search.png` `s5-states.png` `s9-truncated.png` |
| S6 详情/空态/作用域/暂停/继续/删除 | ✅ | `s6-detail.png` `s6-detail-empty.png` `s6-scope.png` `s6-pause.png` `s6-resume.png` `s6-delete.png` |
| S7 覆盖五态/blocked/空态/facts/跳任务 | ✅ | `s7-coverage.png` `s7-coverage-dialog.png` `s7-coverage-states.png` `s7-coverage-states-dialog.png` `s7-coverage-empty.png` `s7-coverage-facts.png` `s7-coverage-to-task.png` `s7-task-to-coverage.png` |
| S8 市场/存储 + 错误重试 | ✅ | `s8-market.png` `s8-storage.png` `s9-market-error.png` `s9-storage-error.png` |
| S9 只读/整页/部分失败/skipped | ✅ | `s9-readonly.png` `s9-error.png` `s9-partial.png` `s9-partial-retry.png` `s9-truncated.png` |
| S10 刷新/560px/中文/键盘 | ✅ | `s10-reload.png` `s10-narrow.png` `s10-narrow-dialog.png` `s10-zh.png` `s10-keyboard.png` |

磁盘证据（S1/S6）：`intents.json` 的 `target.kind` 为 `range`/`latest`/`follow`；
序列目录有 `tail.jsonl` 或 `part-*.parquet`；没有 `*.meta.json`；删除意图后数据文件仍在。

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

## 仍缺（见 README「已知缺口」）

- 写 409（并发只读竞争）未做 E2E；只读用 envelope 注入。
- 任务卡 `blocked(unsupported)` 原因未单独 E2E。
- 真实 1m/5m 长窗口（>1500 bar）未跑完整多 tick。
