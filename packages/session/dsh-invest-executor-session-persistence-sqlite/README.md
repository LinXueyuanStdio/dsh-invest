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

### 调用统计

调用统计和事件分页共享会话、调用方和时间范围。统计按调用开始时间归属，覆盖所选范围内的全部调用，不接收翻页游标。最近 5 分钟和 30 分钟同时查询紧邻的上一等长窗口，分界点归当前窗口。

- 按需建立 `action_call_summary` 汇总，按时间桶、调用方、动作、结果和毫秒耗时存频数。每档时间粒度在 `meta` 保存已汇总的调用序号。首读分批追至请求时的序号，每批最多 2,048 条，汇总与进度在同一事务提交，批次之间释放写锁并让出事件循环。后续刷新只补新增调用，迟到的调用也会归到原时间桶。汇总会占用额外磁盘空间。
- SQLite 在库内汇总动作与时间分布，按耗时频数计算精确 P95，沿用从零开始的 floor(0.95 × 调用数) 排名。窗口两端不足整桶的部分由时间索引读取明细。尚未建立汇总且匹配记录不超过一批的局部查询可以直接走时间索引。
- 浏览器只取概览、动作分组和最多 48 个时间桶。趋势切换 12、16、24、48 桶时合并相邻数据，无需重新读取历史。

### 动作事件检索

有事件筛选条件时，SQLite 把相同的调用方、动作、结果和可搜索字段合并到 `action_call_pattern`，在 `action_call_hit` 用调用序号和开始时间定位原记录。首次筛选按需补建索引，每批最多 1,024 条，批次之间让出事件循环。进度和索引在同一事务提交，后续只补新增记录。检索索引占用额外磁盘，常规调用写入和未筛选的翻页保持原路径。

关键词按字面子串匹配，支持单字，通配符没有特殊含义。库内先限定调用方、动作、关键词和时间，再按结果和独占序号游标取一页。每种结果的计数覆盖整个匹配范围，与所选结果和页码无关。四张统计卡的查询不接收事件筛选条件。
