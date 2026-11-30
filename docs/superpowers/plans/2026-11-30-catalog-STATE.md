# Catalog 实施状态

**最后更新：** 2026-11-30（catalog 全部 P0 完成；全仓 check 受并行改动影响）

## 当前

- 当前 Task：无（catalog 已验收）
- 下一步：catalog 无剩余；`check:all` 的 17 个失败来自并行改动（provider 从 26 增到 44、dataset/scene 注册数、watchlist 能力表、chart/provider-board），需由对应改动修
- 已知偏差：图表/票据/自选已去轮询；home 搜索仍只读一次；`check:all` 的 17 个失败均不在 catalog 文件上
- 最近验收：catalog 专题 53 passed；`CATALOG_PERF=1` 100k 性能门通过；离线冷启动 / SIGKILL 崩溃恢复通过；`build`/`typecheck`/`check`/`verify`/`verify:plugin` 通过；`check:all` 只在 test 阶段有 17 个非 catalog 失败

## 已完成

- [x] 设计文档 `docs/catalog/index.html`（SQLite 热库/冷库，无 Parquet）
- [x] 00–05 计划文件
- [x] 01 契约/slot/source/arbiter
- [x] 02 SQLite 热库/冷库/generation/GC
- [x] 03 Coordinator/Service/HTTP/mux/装配
- [x] 04 feed/lake 读快照、客户端去轮询、旧模块删除
- [x] 05 静态种子 caps
- [x] 100k 性能门
- [x] 离线冷启动
- [x] SIGKILL 崩溃恢复（staging 后 kill，旧 active 完整）
- [x] catalog 全部 P0（见上）

## 执行日志

| 日期 | Task | commit | 结果 |
|---|---|---|---|
| 2026-11-30 | 计划 | — | 待执行 |

## 恢复步骤

1. `git log --oneline -5`、`git status --short`
2. 读 `2026-11-30-catalog-00-index.md` 的「契约速查」
3. `grep -n "\- \[ \]" docs/superpowers/plans/2026-11-30-catalog-*.md | head`
4. 从第一个未勾选 Task 继续；只跑该 Task 的命令
