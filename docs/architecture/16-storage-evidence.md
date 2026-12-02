# 16 · 存储证据与决策（已完成）

> **状态：4 份调研全部完成；裁决已写入 [15 §8](./15-cache-and-architecture.md)。** 本文先**只记证据**，不写"我们的结论"——
> 上一轮的教训是：我先编了一套"四类数据"的分类，再去找依据。这次反过来。
>
> 引用纪律见 [`AGENTS.md`](../../AGENTS.md)：每条必须 `路径:行号` + 逐字原文，且**写明版本**。

## 0 · 已完成与待完成的调研

| # | 对象 | 状态 | 一句话 |
|---|---|---|---|
| 1 | `stock-research-system` | ✅ | 假设全错：**零 SQL**，15 个 JSON/JSONL 文件 + 原子 rename |
| 2 | 插件族四家（dsh-git / better-sidebar / dsh-context / OpenTerminal） | ✅ | **四家都没有"按项目分片"的先例** |
| — | **结论已定稿** | ✅ | 见 [15](./15-cache-and-architecture.md)（1924 行；[D-15](./15-cache-and-architecture.md#d-15)/16/17 + [U-21](./15-cache-and-architecture.md#u-21)…[U-33](./15-cache-and-architecture.md#u-33)） |
| 3 | `nautilus_trader` v2.0.0rc7 | ✅ | 见 §3.5（Cache/后端、event store、Parquet catalog + 决策表） |
| 4 | `deepseek-harness` 自身 @`d743267` | ✅ | `~/.dsh` 布局、`projectKey`/`encodeSegment` **两段式路径编码**、四份独立原子写、**唯一 gitignore 先例=创建者自忽略** | `~/.dsh` 布局、`projectKey(cwd)`、往项目目录写东西的先例 |

## 1 · 四家对照表（照抄自调研，含行号）

| 项目 | 配置 | 用户数据 | 缓存 | 布局 | 凭据 | 载体 | 分片键 | 版本迁移 | 失败降级 |
|---|---|---|---|---|---|---|---|---|---|
| **dsh-git** 1.2.0 | loader 行 `Config` + domain `prefs` 6 键 | 仓库清单等 → **domain `dsh_git` 的 global** | `remoteCache`（同 global，~90 KB） | `localStorage` | **宿主凭据服务**，引用 `GITHUB_TOKEN` | ①domain global ②localStorage ③profile 配置 | **全局一份** | `version: 1` 冻结，**无迁移代码**，靠字段 optional | 打不开→纯内存 + `/health` 三态 + 客户端 toast；**写失败默认吞掉** |
| **DSH-better-sidebar** 0.25.0 | loader 行 `Config`（~30 volatile） | **无独立用户数据** | 纯内存 | `localStorage` `dsh-sidebar:v1:<sessionId>` | **不处理** | ①profile 配置 ②localStorage ③**无 `storageDomain`** | **按 session** | 键前缀 `v1` 当版本，`sanitizeState()` 逐字段可选；**偏好有一次真实迁移** | localStorage 写失败→静默；偏好写冲突→409 |
| **dsh-context** 0.70.0 | loader 行 `Config`（全 `.loose()`） | **无自己的用户数据**（从 session log 派生） | 折叠状态 → **宿主 `ctx.sessionProjectionCache`** | 偏好（profile） | 宿主 **credentials `resolve(ref)`** | ①宿主投影缓存 ②profile ③自建预览目录 ④localStorage（余额） | **按 session** | 每 unit `stateVersion`（timeline **28**/activity 4/headers 1）；**bump 当且仅当后续事件无法回填**；旧数据 = **从 durable log 冷重折**，不迁移不丢 | 缺任一事实→`null`（不画不转圈）；写失败→warn + 保持 stale |
| **OpenTerminal**（非 DSH 插件） | **环境变量** | `portfolios` + `transactions` → **SQLite** `$DATA_DIR/terminal.db`（WAL） | TTL + stale LRU → **进程内存** | `localStorage`（zustand persist） | API 密钥：生成文件 `0600` 或 env；**不上浏览器** | ①SQLite 文件 ②localStorage ③env | **全局一份** | **未找到任何版本/迁移**（全 0 命中） | 冲突→409/404；上游失败→回落 stale 再抛；密钥读失败**不缓存** |

## 2 · 十二条可迁移结论（每条有行号可追）

1. **★「按项目目录存用户数据」四家都没有先例。** dsh-git 在 `~/.dsh/storages/dsh_git.json`；better-sidebar 在 localStorage；dsh-context **没有自己的用户数据**；OpenTerminal 在服务端 `$DATA_DIR/terminal.db`。**我们若走"工作区文件"，是这四家之外的第一条路 ⇒ 命名、版本、迁移的风险全由我们承担。**
2. **既有分片惯例只有「全局一份」或「按 session」，没有「按项目」。**
3. **domain 名不允许连字符**：`dsh-invest` 必须写作 `dsh_invest`（`UNIT_NAME_RE = /^[a-z][a-z0-9_]*$/`，`storage/src/backend.ts:10`）。
4. **宿主 storage domain 明确不支持迁移** —— `version` 不匹配直接 `version-mismatch` 拒开（`storage-domain/README.md:148` 逐字 *"No data migration"*）。**要么永不 bump，要么自己写手工迁移。**
5. **「写盘成功但读回被 strip」是 zod domain 的头号事故**（dsh-git 犯过**三次**）。对策照抄：加载期「**全字段填充 + parse 往返**」自检（`dsh-git/src/index.ts:438-446`）——**我们已有等价物**（`src/host/storage/shape.ts` 的 `assertDomainSpec` + 模块加载期往返自检）。
6. **「落盘失败但界面说成功」是真的，修法不是全局抛错，而是只在「用户明确表达的写入」上核对**（`dsh-git/src/host/routes.ts:1716-1726`）。⇒ **投资数据属于"用户明确的数据"，应归"必须核对"那一类。**
7. **失败通道按"用户是否亲口要求"分三档**（两家独立印证）：**缓存**静默降级（*"缓存是加速器，不是数据源"*）／**台账**不阻断（*"台账是研究资产"*）／**配置**必须报（*"内存里生效而盘上没有，属于**假保留**"*）。
8. **密钥纪律四家共识**：值永不落插件文件、永不进配置/界面、永不回浏览器。⚠️ **并且宿主凭据域是明文 YAML + `0600`，不是钥匙串**（`dsh-git/src/host/credential-bridge.ts:9-17`：*"an OS-keychain provider is deferred"*）⇒ 我们的 T3 故事**不能把"凭据服务"当成安全边界来卖**。
9. **布局类小状态四家一致用 `localStorage`，写失败一律静默 best-effort** ⇒ 与 [`13`](./13-layout-state.md) 记录的现状一致。
10. **键必须显式带命名空间前缀**（better-sidebar 把版本编码进前缀）；**且写 localStorage 必须广播**——dsh-git 逐字：*"只写不广播 = 「看起来接上了、刷新才生效」"*。
11. **★「版本 + 旧数据怎么办」最完整的答案是 dsh-context 的，但它的前提是有一份可重放的原始日志**：*"bump 当且仅当后续事件无法回填"*；代价是 bump 会 *"orphans the key for idle sessions"*。⇒ **这与我们"交易日志 = 工作区文件 = 权威"的裁定正好配对**：有了可重放的 journal，派生数据就能用"冷重折"而不是"迁移"。
12. **一条判据可以直接照抄**（dsh-git 凭据为什么单独放）：*"任何一次整域读 / 写 / 导出 / 备份都会把同文件里的东西一起带走"* ⇒ **用"会不会被一起带走"来决定两样东西该不该放一起**。

## 3 · 已被 [15](./15-cache-and-architecture.md) 吸收（此处只留指针，**不重复**）

`stock-research-system` 的六组字段 + 两条同族、三条写盘约定、三档失败语义，
已由 [15](./15-cache-and-architecture.md) **逐条带行号、理由与代价**地写成正文：

| 内容 | 正典位置 |
|---|---|
| 六组我们漏掉的字段（`revision`/`lastChange`、`source`、`evidence`、配对原始计数 b/c、before/after 全量、rollup 双写）+ 精简时间线 + 到期回填台账 | [15 §A.13](./15-cache-and-architecture.md) |
| 三条写盘约定（tmp+rename / **不防丢更新**与三种策略 / 上限必须如实披露） | [15 §A.14](./15-cache-and-architecture.md) |
| 三档失败语义（缓存静默 / 台账不阻断 / **配置必须报**）+ "档位是调用点属性还是文件类型属性" | [15 §A.15](./15-cache-and-architecture.md) |

**本文的定位**：只做**证据索引与跨项目对照**，不写"我们的结论"；结论一律在 15。

## 3.5 · nautilus_trader v2.0.0rc7（存储全貌要点）

完整决策表见调研原文。这里只留**我们会用到的**：

| 事实 | 证据 |
|---|---|
| **Cache 装状态、文件装历史，是两条载体**（DB backing 是**恢复**机制，不是归档；启动**不**恢复有界行情历史） | `docs/concepts/cache.md:127-133`、`:138-140` |
| 写顺序固定 **内存先改 → DB 后入队 → DB 错误不回滚内存** | `docs/concepts/architecture.md:207-214` |
| **不支持的组合响亮失败**（Redis 存行情直接 `bail!`；PG 的 order book 是 `todo!()`） | `redis/cache.rs:1752-1772`、`sql/cache.rs:1107-1109` |
| Parquet 目录 **`data/{type}/{id}/{start}-{end}.parquet`**；**覆盖真源就是文件名**，所以 append-only + 区间互斥是必需 | `catalog/mod.rs:30-44,230-233`、`coverage.rs:402-406`、`write.rs:444-479` |
| **空覆盖 = 重命名邻近文件扩区间**（没有独立 coverage 文件）；`record_empty_coverage` 只在 Rust trait，Python 未暴露 | `store.rs:136-184`、`catalog/mod.rs:847-866` |
| Feather 落盘用 **`.partial` + 封口改名 + 独占锁**，读者只见完整文件 | `writer/feather.rs:316-326` |
| event store：**一 run 一个 redb 文件** + manifest（`schema_version`/`config_hash`/`seed`/`binary_hash`）+ 四态 `RunStatus` | `event_store/README.md:135-140`、`manifest.rs:43-76` |
| 保留：**整 run 文件为回收单位 + 非破坏 planner + 人工执行**；`RetentionMode` 默认 `Full` | `retention.rs:16,95-109`、`event_sourcing.md:511-513` |
| 清理默认**只动内存不动持久层**（`purge_from_database` 默认 `false`） | `execution/src/engine/config.rs:95-98` |
| 快照：**anchor 在 event store（hwm + blob_ref + content_hash），blob 归 Cache 自己**；verifier 不校验 blob（"missing or altered verifies clean"） | `event_sourcing.md:467-470`、`:545-547` |
| **★ 它没有解决"先落日志再外发"**：fail-stop 不中断本 run，且**没有组件轮询 halt 信号** | `event_sourcing.md:115-120` |
| 多租户靠 **键/主键带 owner**，旧数据无 owner 是**必须人工迁移的阻塞条件** | `cache.md:216-233`、`schema/sql/tables.sql:316` |

### 它依赖而**我们不具备**的前提（照抄会出事）

1. "Cache 只是写穿投影" —— 前提是有 **event store 兜底**；**我们没有** ⇒ 文件就是真源。
2. "DB 错误不回滚内存" —— 前提是**整 run 可重放**；我们没有 ⇒ 每次写后必须保留**可重试的失败状态**（对应 AGENTS.md 的「数据态约定」）。
3. "一 run 一文件 + 封存" —— 前提是**长驻进程 + 清晰的 run 边界 + shutdown 钩子**；我们是 Web 插件，**没有可靠的 run 结束信号**。
4. "回收由 operator/supervisor 做" —— 我们**只有插件进程**（回收必须落在插件生命周期里）。
5. "异步入队 + 有界 channel + halt" —— 前提是**自有后台 writer 线程/全局 runtime**；宿主给的是**共享 event loop**。
6. "Parquet 区间 disjoint" —— 前提是**单一写者追加**；若我们的 provider 会并发/乱序回补，必须显式选：串行化写入，或接受"扩名字"式近似。

## 4 · 已结清（2026-11-27）

四份调研（nautilus / dsh-git / better-sidebar / stock-research-system）都已收在本文件与
[15](./15-cache-and-architecture.md)；harness 的 `~/.dsh` 布局、原子写与路径围栏已由
[15](./15-cache-and-architecture.md) 与 [12](./12-user-data.md) 吸收。本文不再维护“待补”清单——
实现层面的决定以 [15 §8](./15-cache-and-architecture.md) 与代码为准。
