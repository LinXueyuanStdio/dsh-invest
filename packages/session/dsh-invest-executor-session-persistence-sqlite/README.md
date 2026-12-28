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
