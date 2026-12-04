# 实盘执行会话首次打开延迟（2026-12-02）

> **Status: 已修复（2026-12-02，`34627da5`）**。读路径与 attach 解耦，验证见 §3；
> 客户端 30 秒读超时保留为兜底。

> 现象：资产页点右上角「实盘 · 运行中」，执行会话整页打开后停在
> 「正在加载执行会话…」骨架，实测约 27 秒。
> 本文记录链路、实测耗时与修复；不重复执行会话的领域模型。

## 0. 结论

首次打开慢在 **GET `/dsh-invest/executor-sessions/live` 里同步等了一次 attach**：

```
点击 → POST /trading/live-session      12 ms（只建栈/写 link，不等恢复）
     → GET  /executor-sessions/live
       → sessions.get → host.open
       → service.open                  读日志、拿写锁
       → runtime.opened
         → buildExecutors              连交易所、读账户
         → writeRecovery               写 session/recovered
         → beforeArm → reconcileSession 逐账户对账（网络）
         → recoverSession              再折一遍日志、恢复订阅/挂单
       → replayOf + pageOf → view
     → 骨架消失
```

`host.open` 的恢复语义是对的，问题在于**读页面把 attach 当成了读的门**。
`restoreOnBoot` 默认 `false`，启动预热只建栈、不 attach，所以宿主机重启后的
第一枪必然走完整恢复。

## 1. 实测（本机 live 日志，2026-12-02）

| 时刻 | 事件 | 耗时 |
|---|---|---|
| 22:14:49 | `link/agent-opened`（POST /live-session） | — |
| 22:14:49 | `session/recovered`（GET 触发 open） | — |
| 22:14:49.592 | `reconcile/started`（spot） | — |
| 22:15:15.058 | `reconcile/failed`（spot，`venue-error`） | **25.5 s** |
| 22:15:15.062 | `reconcile/started`（perp） | — |
| 22:15:16.349 | `reconcile/finished`（perp） | **+1.3 s** |

`beforeArm` 结束之前 GET 不可能返回，骨架至少停留约 **27 秒**。这一轮 spot
对账是网络失败（Binance 接口超时/重试），把恢复成本放大到了 25 秒；
正常网络下同一路径仍有 2–4 秒的固定成本。

恢复完成后（warm）同一接口：

```
GET /dsh-invest/executor-sessions/live   16 ms / 57 KB
POST /dsh-invest/trading/live-session    12 ms
```

所以慢的不是投影、不是 JSON、也不是 SQLite，而是恢复阶段的外部 IO。

## 2. 修复

读路径与恢复解耦：

1. **`createReadOnlySessionSource`**（`packages/dsh-invest/src/host/trading/executor-session-source.ts`）：
   快照/历史只 `host.inspect` + 读 persistence；running 会话交给
   `host.resume` 在后台 attach，不阻塞本次读。
2. **`host.resume`**（`executor-session-host.ts`）：同一会话只启动一次；
   失败只写 warn，下一次读可以重试。
3. **`lastSeq` 允许异步**（`dsh-invest-executor-api` 的 `source.ts`）：
   读侧没有句柄，末尾 seq 每次现读 `persistence.stat`；live 流仍能增量重放。
4. **bridge 延迟解析**：后台装配完成前 API 已经存在，`actions()/submit()/inbox()`
   每次按当前 compose 取；否则恢复完成后下单会一直报 `missing-target`。

客户端 30 秒读超时保留为兜底；它把「报错」改成了「长时间骨架」，没有解决根因。

## 3. 验证

- `packages/api/dsh-invest-executor-api/tests/api.spec.ts`：异步 `lastSeq` 下
  snapshot 能读到追加事件。
- `packages/dsh-invest/tests/host/trading/executor-session-source.spec.ts`：
  读侧只 inspect + resume，终态不 resume。
- `packages/dsh-invest/tests/host/trading/executor-session-host.spec.ts`：
  `resume` 立即返回、同一会话只装配一次。
- 真机复测需要重启宿主（host 半不进页面刷新）：冷启动后第一次点「实盘」应在
  几十毫秒内出正文，恢复过程通过 live 流继续推进。
