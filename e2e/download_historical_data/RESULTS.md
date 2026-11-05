# 历史数据下载 E2E 结果（2026-11-05）

## 运行

```bash
pnpm run build:all
DSH_E2E_PATH=e2e/download_historical_data node scripts/e2e.mjs
```

结果：**11 passed / 10 files**（`06-readonly-error.spec.ts` 有 readOnly、error 两条）。

真实 DSH + 临时 `DSH_HOME`/工作区 + Chrome；真实下载用
`binance / usdm / BTCUSDT / 1h / 近 7 天`，只断言状态/结构，不绑定价格。

## 故事与截图

| 故事 | 结果 | 证据 |
|---|---|---|
| S0 入口/返回/四 tab | ✅ | `s0-entry.png` `s0-back.png` `s0-reenter.png` |
| S1/S2 空态、模板、静态下载 done、校验/日期 | ✅ | `s1-empty.png` `s1-prefilled.png` `s1-created.png` `s1-done.png` `s2-validation.png` `s2-date.png` `s2-rank.png` |
| S3 latest/follow | ✅ | `s3-latest.png` `s3-follow.png` `s3-reload.png` |
| S4 标的弹窗 | ✅ | `s4-symbol.png` `s4-selected.png` |
| S5 任务列表分页/搜索 | ✅ | `s5-list.png` `s5-pages.png` `s5-search.png` |
| S6 详情/删除 | ✅ | `s6-detail.png` `s6-delete.png` |
| S7 覆盖五态/弹窗 | ✅ | `s7-coverage.png` `s7-coverage-dialog.png` `s7-coverage-states.png` `s7-coverage-states-dialog.png` |
| S8 市场/存储 | ✅ | `s8-market.png` `s8-storage.png` |
| S9 只读/整页失败 | ✅ | `s9-readonly.png` `s9-error.png` |
| S10 刷新/560px | ✅ | `s10-reload.png` `s10-narrow.png` `s10-narrow-dialog.png` |

磁盘证据（S1/S6）：`intents.json` 的 `target.kind` 为 `range`/`latest`/`follow`；
序列目录有 `tail.jsonl` 或 `part-*.parquet`；没有 `*.meta.json`；删除意图后数据文件仍在。

## 本轮 E2E 发现并修掉的真问题

1. **调度器启动被名录刷新阻塞**：100+ ccxt 驱动的 `listInstruments()` 串行 await 在
   定时器之前，卡片一直 queued。已改为后台刷新 + 并发上限。
2. **页面不轮询**：任务卡只在挂载/写操作后读一次，调度器完成后界面仍是 queued。
   已加 5s 可见时轮询。
3. **模板结束日期截到 now**：`endOfDay` 用 23:59:59.999，最后一根 1h bar 收盘
   落在 00:00，永远算未收线（99%）。已改为下一天 00:00 作为开区间上界。
4. **模板取「今天」而不是完整日**：改为昨天结束，最近 90 天是完整日历日。

## 仍缺（已写进 README/feature-matrix）

- E2E 未切中文；i18n 由组件测试覆盖。
- 暂停/继续只做组件测试；E2E 详情只覆盖删除。
- 裁剪/部分读失败/分页耗尽只做了只读与整页失败注入，未做 truncated/skipped 分支。
- 静态 90d/1d 的本地午夜起点与 UTC 日线网格差 8h，可能永远 99%；E2E 用 7d/1h 绕过。
