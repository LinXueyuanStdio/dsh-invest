# dsh-invest Executor 分包实施计划索引

**Spec:** [`docs/invest/index.html`](../../invest/index.html)（§03/§06/§07/§08/§11/§13）

本索引只做三件事：给出包的实施顺序、每份 plan 的边界、以及哪些包不在本次创建范围。

**Inbox 所有权（2026-11-21 纠正）**：Compose 与每个 Executor 各自持有并 claim 自己的 inbox；`Executor.submit` 只入队，`executor.pumpOne(authorize)` 在 Compose clock turn 内一 item 一 step 执行；`compose.submit` 只路由；risk/approval 由 Compose 通过 `authorize` 注入（deny/ask 在 Compose 侧）；`compose.inbox()` 只是各 owner inbox 的只读聚合（Bridge/UI 只看这一份）；executor inbox 重启按 target 从 projection 的 pending action/call 重建，不落 sidecar。

## 实施顺序

| # | Plan | 包 | 依赖 | Spec |
|---|---|---|---|---|
| 00 | [workspace](2026-11-21-invest-executor-00-workspace.md) | 无（workspace + 骨架；**14 个新包**的 workspace 成员） | — | §13.4 第 0 步 |
| 01 | [session-format](2026-11-21-invest-executor-01-session-format.md) | `dsh-invest-executor-session-format` | — | §08 |
| 02 | [session-persistence](2026-11-21-invest-executor-02-session-persistence.md) | `dsh-invest-executor-session-persistence` | format | §08.4/§09 |
| 03 | [session-persistence-jsonl](2026-11-21-invest-executor-03-session-persistence-jsonl.md) | `dsh-invest-executor-session-persistence-jsonl` | persistence | §08.4/§09 |
| 04 | [session](2026-11-21-invest-executor-04-session.md) | `dsh-invest-executor-session` | format, persistence | §03/§08/§09 |
| 05 | [session-projection](2026-11-21-invest-executor-05-session-projection.md) | `dsh-invest-executor-session-projection` | format | §08.3/§11 |
| 06 | [session-title](2026-11-21-invest-executor-06-session-title.md) | `dsh-invest-executor-session-title` | format | §08/§09 |
| 07 | [core-executor](2026-11-21-invest-executor-07-core-executor.md) | `dsh-invest-executor` | session-format/session-projection | §03.5/§07/§11 |
| 08 | [clock](2026-11-21-invest-executor-08-core-clock.md) | `dsh-invest-executor-clock` | session-format、`@deepseek-ai/dsh-util-time` | §06/§11/§13 |
| 08 | [core-executor-loop](2026-11-21-invest-executor-08-core-executor-loop.md)（Compose turn 内 `executor.pumpOne(authorize)` 驱动 executor inbox，一 item 一 step；risk/approval 经 authorize 注入；`compose.inbox()` 只读聚合） | `dsh-invest-executor-loop` | core-executor、**core-clock**（同号 08，紧随 clock） | §06 |
| 09 | [api-bridge](2026-11-21-invest-executor-09-api-bridge.md)（`compose.inbox()` 只读聚合各 owner inbox；不直连 executor） | `dsh-invest-executor-bridge` | core-executor | §03.5.4/§07 |
| 10 | [api](2026-11-21-invest-executor-10-api.md) | `dsh-invest-executor-api` | bridge, session | §05.7/§07/§08 |
| 11 | [client-ticket](2026-11-21-invest-executor-11-client-ticket.md) | `dsh-invest-executor-ticket` | api | §05.5/§11 |
| 12 | [client-action-ui](2026-11-21-invest-executor-12-client-action-ui.md) | `dsh-invest-executor-action-ui` | api | §05.3/§05.7 |
| 13 | [client-session-ui](2026-11-21-invest-executor-13-client-session-ui.md) | `dsh-invest-executor-session-ui` | api, ticket, action-ui | §05 |
| 14 | [wiring](2026-11-21-invest-executor-14-wiring.md)（装配 per-owner inbox / `executor.pumpOne(authorize)` / clock turn） | 无（`packages/dsh-invest` + providers） | 全部（含 core-clock） | §13.0/§13.4 |

## 不在本次创建的包

- `packages/dsh-invest` **保留原位置**，不移动到 `packages/core/`；只做装配修改。
- `packages/dsh-invest-{asset,home,market,pine,watchlist}` 保持原目录。
- `integrations/dsh-invest-provider-*` 继续存在；Binance/Longbridge 在现有 provider 内适配 execution 切面，不新建 executor-only 集成包。
- `provider-huatai` 是条件包：当前仓库没有 A 股 broker provider；先不写计划，等 broker/凭据/撮合口径确认后在 provider 内实现 A 股 executor。现有 Binance/Longbridge provider 足以先落 3 个 executor。
- 不建 `dsh-invest-executor-tool`/`-actions`/`-inbox`/`-provider`/`-paper`/`-compose`/`-subagent`。

## 执行约定

- 每份 plan 都是独立的 TDD 序列；Task 结束后提交一次。
- 先 00，再 01–06（session 层），再 07（core-executor）→ **08 clock → 08 loop** → 09–10（Bridge/API），再 11–13（client），最后 14（wiring）。两个 08 是两份 plan，**先 clock 后 loop**：loop 的每个 turn 由 clock tick 产生，bar 只通过 BarInbox 请求 immediate tick；文件名沿用 `08-core-clock` / `08-core-executor-loop`。
- clock 的 plan（`08-core-clock`）已写；必须先落 clock 再落 loop，不要把 loop 的调度实现成 bar close 驱动。
- 所有包先 `private: true`，只作为 `packages/dsh-invest` 的 `devDependencies` 通过 `workspace:*` 内联；workbench 保持零 executor 行；发布决策不在本轮。
- 所有包用 `pnpm --filter <package-name> exec vitest run ...`；不要从根目录直接 `npx vitest`。
- 每份 package plan 的第一个 Task 必须把 Interfaces 里用到的 workspace 包写进自己的 `package.json`；00 的 skeleton 故意不预装跨包依赖。
