<p align="center">
  <img src="./icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-executor-session-persistence-sqlite</h1>

<p align="center">
  <img alt="Private workspace package" src="https://img.shields.io/badge/workspace-private-64748b">
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://spdx.org/licenses/MIT.html"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

通过 [createSqliteExecutorSessionPersistence](./src/index.ts) 为执行会话创建 SQLite 存储。每个会话独占一个 `<root>/<编码后的会话 ID>/session.sqlite` 文件，事件和检查点按会话隔离。

SQLite 与 [JSONL 后端](../dsh-invest-executor-session-persistence-jsonl/README.md) 共用会话目录中的 `session.lock`，确保同一时间只有一个写入者。

首次访问旧版共享库时，后端会按会话拆分 `sessions.sqlite`，保留原库，并在完成后写入 `sessions.sqlite.migrated` 标记。

## 执行会话调用记录

`action_call` 与事件、检查点复用同一个会话数据库、WAL 和连接缓存。调用记录使用独立递增的 `seq`，不推进交易事件序号、会话更新时间或投影检查点。打开已有会话时自动建表，旧版本只在宿主内存中保留的调用没有可迁移的历史。

- 写入按会话合并为事务，达到 64 条或等待约 25 毫秒时提交。读该会话、刷新、关闭或淘汰连接前也会提交。异常退出可能丢失尚未提交的一批诊断记录。交易事件的落盘策略保持不变。
- 按主键或 `(kind, caller, seq)` 索引定位相邻页。每次查询最多多读一条来判断是否有下一页，不计算总行数。会话历史不自动裁剪，磁盘用量随调用次数增长。
- 调用归属在写入时确定。Agent 的反向查找使用现有会话摘要中的绑定，在绑定和生命周期变更提交后同步更新。
