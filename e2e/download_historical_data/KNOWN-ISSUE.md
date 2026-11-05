# 已知阻塞：创建后调度器不跑（2026-11-05）

S1（`02-create-static.spec.ts`）在真实 DSH + 临时湖里执行：

1. 空态 CTA → 模板预填 90 天 → 市场 `binance · usdm` → 只选 `BTCUSDT` → 提交。
2. 界面出现卡片：`BTCUSDT` / `binance · usdm` / `1d` / `Queued` / `Series 0/1` /
   `0%`。截图：`screenshots/s1-created.png`。
3. 120 秒后仍是 `Queued`；没有 `[data-task-id][data-state="done"]`。

同一时刻从页面里读 API（`probe2.spec.ts` 临时探针）得到：

```json
{"intents":[{"id":"in_…","venue":"binance","marketType":"usdm",
 "target":{"kind":"range","from":1786032000000,"to":1793861982812},
 "selector":{"kind":"list","symbols":["BTCUSDT"],"frozen":true},
 "kinds":["trade"],"tfs":["1d"],"state":"queued","degraded":0,
 "seriesTotal":1,"seriesDone":0,"coveragePct":0}]}
```

`/lake/series?intentId=…` 有一条 `binance:usdm:BTCUSDT:trade:1d`，只有 `missing`
段；`_meta/attempts.jsonl` 不存在；`binance/usdm/BTCUSDT/trade/1d/` 目录不存在。
写锁持有者是本实例（`readOnly:false`），所以不是只读拒写。

## 判据

- 创建意图本身成功（revision 1，intents.json 可读）。
- 缺的不是 provider：一次 fetch 都没发生（无 attempts、无 part/tail）。
- 不是投影：series 行存在且正确标了 missing。
- 结论：`start()` 之后的 60s tick 没有执行到 `scheduler.tick()`，或 `start()`
  仍卡在 tick 之前（reconcile/sweep/迁移/缓存），需要单独查启动路径。

## 下一步

1. 在 `start()` 的每个 await 后打时间戳（reconcileAll / migrate / sweep / timers），
   确认卡在哪一步；E2E 用 120s 预算。
2. 加一条后端集成测试：`start()` 后手动调用 `tick()` 能把一个显式符号的 range
   意图从 queued 推到有 part（不依赖 UI）。
3. 修复后把 `02-create-static.spec.ts` 的 `test.fixme` 改回 `test`，重跑并补
   `s1-done.png`。

在修复前，S1 不计入通过；S0 已通过（`s0-entry.png` / `s0-back.png`）。
