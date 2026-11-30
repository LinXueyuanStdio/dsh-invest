# Catalog 实施状态

**最后更新：** 2026-11-30（核心实现已落地，验收收尾）

## 当前

- 当前 Task：05 Task 6（最终文档 + check:all）
- 下一步：性能/崩溃/离线三条验收 → 更新设计文档「实现状态」→ `check:all`
- 已知偏差：图表/票据/自选已去轮询；home 搜索仍只读一次；apply/handler 有 3 个与本改动无关的既有断言失败（dataset/scene 计数、自选 quote 文案）
- 最近验收：catalog 专题 53 passed；`CATALOG_PERF=1` 100k 性能门通过；离线冷启动 / SIGKILL 崩溃恢复通过；`typecheck`/`build` 通过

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

## 执行日志

| 日期 | Task | commit | 结果 |
|---|---|---|---|
| 2026-11-30 | 计划 | — | 待执行 |

## 恢复步骤

1. `git log --oneline -5`、`git status --short`
2. 读 `2026-11-30-catalog-00-index.md` 的「契约速查」
3. `grep -n "\- \[ \]" docs/superpowers/plans/2026-11-30-catalog-*.md | head`
4. 从第一个未勾选 Task 继续；只跑该 Task 的命令
