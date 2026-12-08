# dataset / scene 的多级缓存

**Status:** ready-for-agent
**Date:** 2026-12-08
**Decision:** dataset 与 scene 的「最近一份数据」由核心统一缓存，分两级：
宿主 SQLite（`$DSH_HOME/invest/cache/datasets.sqlite`）与浏览器 IndexedDB
（`dsh-invest:datasets`）。首页与行情页各自的快照缓存、HTTP 路由与 localStorage 镜像一并撤掉。

## 1. 问题

现状有三套语义相近的缓存：

| 位置 | 载体 | 问题 |
|---|---|---|
| 核心 `dataset-store` | localStorage 快照（120 键 / 单条 256 KiB / 总额 2 MiB / 24h） | 榜单、trends 这类大载荷装不下；同步 API 卡主线程 |
| 核心 `snapshot-store` | 宿主 SQLite（256 条 / 单条 512 KiB / 24 MiB / 7 天） | 键不含 `via`，dataset 与两段式 scene 会撞键；不记载荷版本 |
| 首页 `card-cache` | 宿主 SQLite + localStorage 镜像 + `GET/PUT /dsh-invest-home/cards/cache` | 与核心重复；写回还要客户端 PUT |
| 行情页 `market/datasets.sqlite` | 同上 + `GET/PUT /dsh-invest-market/cache` | 同上 |

于是每新增一组 dataset / scene，要么接某套私有缓存，要么没有缓存。

## 2. 目标

- 所有已注册的 dataset 与 scene 默认有「上一次成功投递的数据」可读；
  `control` 与 `journal` 不缓存。
- 后端一级在进程重启、换浏览器后仍可回放，回放数据标 `stale`。
- 前端一级在页面刷新后先有数据可画，容量足够容纳整页榜单与卡片。
- 缓存始终是加速层：读不到、写失败、库损坏都只退回「等推送」，不改任何数据面语义。

## 3. 非目标

- 不新增取数路径。缓存不轮询、不替代 WS 订阅、不提供 `read`。
- 不缓存失败态与空态标记。重开时失败卡片等宿主返回错误，不再先画上次的终态。
- 不动自选 `spark` 与已收盘行情历史：它们已经有自己的存储（历史库）。

## 4. 键与版本

- 宿主 topic 键：`workspace + via + dataset + canonicalParams`。
  `via` 取 `dataset | scene`，scene 身份不再与同名 dataset 共用一条上游。
- 浏览器缓存键：`via + dataset + params`（参数规范化与订阅身份同一份）。
  浏览器进程内按工作区分页，缓存键不带 workspace；切换工作区由宿主回放与第一份数据覆盖。
- 载荷版本：宿主快照存 `provider.current`（scene 取声明里的 `version`），
  读到版本不符的行直接丢弃。浏览器缓存存 mux `ack.version`，第一份数据到达时版本不符
  同样丢弃。这样 provider / scene 升版后旧形状不会再被当新数据回放。

## 5. 后端一级

`src/host/invest/datasets/snapshot-store.ts` 扩展：

- 表 `dataset_snapshot` 增加 `version INTEGER NOT NULL DEFAULT 0`；旧行的版本是 0，
  读到即失效，随年龄上限自然淘汰。
- `put(key, event, version)` 写版本；`get(key, version)` 版本不符返回 undefined。
- 上限保持：256 条、单条 512 KiB、总额 24 MiB、7 天。
- 仍只在 `publish` 时写、冷订阅时回放一份数据；回放数据一律 `stale: true`。

`src/host/invest/datasets/hub.ts`：

- 订阅键带上 `via`；`Source` 记住版本，供 `put` 与 `get` 使用。
- `journal` 与 `control` 不写快照。

`src/host/mux/kinds/dataset.ts`：

- 订阅身份继续由 `datasetTopicKey` 生成，现在含 `via`；dataset 与 scene 不再共享
  同一条 broker 条目。
- scene 的 plan 带 `version`，让浏览器拿到 `ack.version`。

`src/host/invest/scenes/port.ts` 增加 `version(sceneId): number`。

## 6. 前端一级

新增 `src/client/dataset-cache-persistence.ts`：

```ts
export interface DatasetCacheRecord {
  readonly key: string;
  readonly via: DatasetVia;
  readonly dataset: string;
  readonly params: unknown;
  readonly data: unknown;
  readonly asOf: number;
  readonly version?: number;
  readonly source?: string;
  readonly degraded?: true;
  readonly savedAt: number;
}

export interface DatasetCachePersistence {
  load(): Promise<readonly DatasetCacheRecord[]>;
  write(records: readonly DatasetCacheRecord[]): Promise<void>;
  remove(keys: readonly string[]): Promise<void>;
  clear(): Promise<void>;
}
```

- IndexedDB 数据库 `dsh-invest:datasets`，object store `records`，主键 `key`，
  索引 `savedAt`。
- 上限：512 条、单条 512 KiB、总额 32 MiB、7 天；超限按 `savedAt` 淘汰最旧。
- `load()` 只读进上限内的行，过期行顺带删除。
- IndexedDB 缺席、打开失败、事务失败都返回空表或静默，永不抛错。

`src/client/dataset-store.ts` 改造：

- 删除 localStorage 快照与 `DatasetSnapshotStorage`，改为注入
  `DatasetCachePersistence`（缺省 IndexedDB）。
- 构造时启动一次 `hydrate()`；`ready(): Promise<void>` 在它完成后 resolve。
- `peek` / `peekScene` 保持同步：先读会话内 `last`，再读 hydrate 进内存的镜像。
- 每条数据到达后按 250ms 合并写入 IndexedDB；写入前应用
  `setSnapshotTransform`。
- 第一份数据带 `version` 时，版本不符的内存镜像与持久记录一并丢弃。

`ctx.invest.data` 增加 `ready(): Promise<void>`；消费方要吃旧数据时先等它。
`peek` 在 `ready` 之前返回会话内的数据，不阻塞。

## 7. 首页与行情的迁移

- 删除 `packages/dsh-invest-home/src/{host/card-cache.ts,client/discover/cache.ts,shared/card-cache.ts}`，
  以及 `/cards/cache` 路由与 SQLite 初始化。
- 删除 `packages/dsh-invest-market/src/{host/dataset-cache.ts,client/dataset-cache.ts,shared/dataset-cache.ts}`，
  以及 `/cache` 路由与 SQLite 初始化。
- `use-card-data`、`rankings/feed`、`use-dataset`、行情页 tab 与详情 tab 不再接收
  `cache` 参数；种子统一走 `data.peek`，ready 后重试一次种子。
- `eastmoney:trends` 的 `stripTrends` 继续通过 `data.setSnapshotTransform` 注册，
  points 仍只留在历史库。

## 8. 失败语义

| 场景 | 行为 |
|---|---|
| 宿主机库打不开 / 坏行 / 版本不符 | 当没有缓存；写失败只 warn 一次 |
| IndexedDB 不存在 / 隐私模式 / 配额满 | 本次会话只用内存 `last`，不抛错 |
| 快照超龄、超字节、超条数 | 读不到；淘汰最旧 |
| 消费方在 `ready` 之前 `peek` | 返回会话内的数据或 undefined，不阻塞 |

## 9. 验收

- `packages/dsh-invest/tests/host/invest/datasets/snapshot-store.spec.ts`：
  版本往返、版本不符丢弃、旧表迁移、四个上限、坏库降级。
- `packages/dsh-invest/tests/host/invest/datasets/hub-snapshot.spec.ts`：
  dataset 与同名 scene 各回放自己的数据。
- `packages/dsh-invest/tests/host/mux/kinds/dataset.spec.ts`：
  身份含 `via`。
- `packages/dsh-invest/tests/client/dataset-store.spec.ts`：
  hydrate、ready、peek、transform、版本丢弃、IndexedDB 失败降级、dispose。
- `packages/dsh-invest-home/tests/client/discover/use-card-data.spec.tsx` 与
  `packages/dsh-invest-market/tests/client/use-dataset.spec.tsx`：
  ready 后用核心 `peek` 画种子，第一份数据覆盖。
- `packages/dsh-invest-home/tests/host/apply.spec.ts`、
  `packages/dsh-invest-market/tests/host/apply.spec.ts`：不再注册缓存路由。

## 10. 回滚

删掉 `dsh-invest:datasets` 数据库与宿主 `datasets.sqlite` 即回滚到无缓存；
两者都是可重取的派生数据，不需要迁移脚本。
