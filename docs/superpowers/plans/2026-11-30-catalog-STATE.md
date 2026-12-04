# Catalog 实施状态

**最后更新：** 2026-11-30（catalog P0 收口：overlay、湖 status、snapshot、workspace）

## 当前

- 当前 Task：无（catalog P0 修复完成；全量 check:all 待 push 前跑）
- 下一步：catalog 无剩余；可补真实页面 e2e（自选搜索 / 图表选标的 / 湖下载）
- 已知偏差：图表/票据/自选已去轮询；home 搜索仍只读一次；`daily` cadence 按 +24h 近似；L0/ETag/GC keep/override 仍是 P1（`/catalog/refresh` 已改收结构化 targets）
- 最近验收：`pnpm --filter dsh-invest run check:all` 通过（499 files / 6181 tests）；`CATALOG_PERF=1` 100k 性能门通过；离线冷启动 / SIGKILL 崩溃恢复通过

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
- [x] P0 修复：overlay、湖驱动 status、snapshot generation、workspace 透传
- [ ] 全仓 `check:all`（push 前）

## 执行日志

| 日期 | Task | commit | 结果 |
|---|---|---|---|
| 2026-11-30 | 计划 | — | 待执行 |

## 恢复步骤

1. `git log --oneline -5`、`git status --short`
2. 读 `2026-11-30-catalog-00-index.md` 的「契约速查」
3. `grep -n "\- \[ \]" docs/superpowers/plans/2026-11-30-catalog-*.md | head`
4. 从第一个未勾选 Task 继续；只跑该 Task 的命令
