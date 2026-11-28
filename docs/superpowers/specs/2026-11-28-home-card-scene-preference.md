# 首页卡片优先走场景（scene）

Status: implemented（2026-11-28，一次实现完，无分期）

## 0. 问题

首页发现页的卡片此前全部声明具体 provider dataset，不消费 `market:*` 场景：

- 卡片拿不到场景层的多源选源、熔断与回退；
- 首页的可用性判据只查 `ctx.invest.datasets()`，而场景在 `ctx.invest.scenes()`，
  把卡片换成 scene id 会在订阅前就被判成 `dataset-missing`；
- 卡片数据层丢掉了场景写入的 `source` / `degraded`，界面无法诊断实际供数的源。

场景链路本身在核心与行情页是通的：

- 场景声明：[`scenes.ts`](../../../packages/dsh-invest-market/src/shared/scenes.ts)
- 注册：[`market/index.ts`](../../../packages/dsh-invest-market/src/index.ts)
- 核心装配：[`index.ts`](../../../packages/dsh-invest/src/index.ts)
- mux/hub：`host/mux/kinds/dataset.ts`、`host/invest/datasets/hub.ts`
- 现有消费者：行情页的 A 股指数 / 涨跌家数 / 指数估值 / 加密市值榜，详情页的全球资产。

断点只在首页：可用性判据、解析位置、数据形状。

## 1. 目标

1. 卡片可以声明“首选场景 + 兜底 dataset”；宿主解析出唯一订阅身份，客户端只按解析结果订阅。
2. 场景不可用时按失败矩阵降级，不出现整卡消失或永恒转圈。
3. 缓存、旧值阈值、刷新/重试都按**实际订阅身份**走，不按声明走。
4. 场景的 `source` / `degraded` 一路透传到卡片数据，至少可用于 e2e 与诊断。

非目标：

- 不把场景当万能聚合层：场景是同一份载荷的多源容错，不是任意卡片数据的合并器。
- 不让客户端判断场景是否存在：客户端没有场景注册表，重复判据必然漂移。
- 不新增“源名称”可见文案；本次只落 `data-source` / `data-degraded` 属性。
- 不改场景选择算法（评分、熔断、粘滞、预算不动）。
- 不为“用上场景”而新增产品卡片；多候选路径由核心场景用例覆盖。

## 2. 设计

### D1 宿主解析，客户端消费 `resolved`

`HomeCardView` 增加：

```ts
interface HomeCardResolved {
  readonly id: string;                         // scene id 或 dataset id
  readonly params?: Readonly<Record<string, unknown>>;
  readonly via: 'scene' | 'dataset';
}

interface HomeCardView {
  // …现有字段
  readonly resolved?: HomeCardResolved;        // 不可用时缺席
  readonly minIntervalMs?: number;             // 按 resolved 算
}
```

`views()` 一次算出 `available` / `resolved` / `minIntervalMs`。客户端 `useCardData`
只读 `view.resolved`；旧宿主没有该字段时按声明的 `dataset` 兜底。

### D2 声明面：`id` 必填，`scene` / `sceneParams` 可选

```ts
interface HomeCardDatasetRef {
  readonly id: string;                         // 兜底 dataset
  readonly scene?: string;                     // 首选场景
  readonly params?: Readonly<Record<string, unknown>>;
  readonly sceneParams?: Readonly<Record<string, unknown>>;
}
```

- `id` 必填：场景卸载后卡片仍可直连兜底源，避免整卡消失。
- `sceneParams` 覆盖 `params`，只在场景与 dataset 参数不同时使用。
- 不做“按 dataset id 反查场景”：同一个 source 可供多个场景，反查不唯一。

### D3 可用性判据并上场景

`views(board, layout, datasets, scenes)`：

```text
sceneReady    = ref.scene 在册 且 该场景 candidates.length > 0
datasetReady  = ref.id 在 dataset 注册表
available     = registration 存在 且 (无 dataset 声明 或 sceneReady 或 datasetReady)
resolved      = sceneReady    ? { id: scene, params: sceneParams ?? params, via: 'scene' }
              : datasetReady  ? { id, params, via: 'dataset' }
              : undefined
```

- `available()`（凭据是否配好）是异步的，同步投影不替它做决定；场景有候选但全部
  未配置时仍算可用，订阅后返回 `unconfigured`，由卡片错误态显示。
- 场景 0 候选时回落 dataset；两者都没有才占位。
- `reason` 仍用 `dataset-missing`（诊断用；UI 只读 `available`）。

### D4 `minIntervalMs` 用场景地板

`SceneInfo` 增加 `minIntervalMs`：

```ts
interface SceneInfo {
  readonly id: string;
  readonly version: number;
  readonly title: LocalizedText;
  readonly candidates: readonly string[];
  readonly minIntervalMs: number;
}
```

公式只有一份：`host/invest/scenes/floor.ts` 的 `sceneFloorMs()`，
`sceneRuntime.floorMs()` 与 `runtime.scenes()` 共用。

- 场景 → `scene.minIntervalMs`
- dataset → `DatasetInfo.minIntervalMs`

### D5 数据形状透传 `source` / `degraded`

`HomeCardData.ready` 增加 `source?` / `degraded?`；`Frame`、`cardDataOf`、`seedOf`
同步。卡片缓存只存 `data/asOf`，缓存帧不带这两个字段（`cached: true` 已表达
“不是本次推送”）。`CardFrame` 落 `data-source` / `data-degraded` / `data-via`。

### D6 缓存键与迁移

- 写：只写 resolved（`resolved.id + resolved.params`）。
- 读：先读 resolved 的键；没有时再读兜底 dataset 的键作为种子（只读、不写回）。
- 旧缓存行（如 `sina:global`）不再被写，靠 `CARD_CACHE_MAX_ENTRIES` /
  `CARD_CACHE_MAX_AGE_MS` 自然淘汰，不做迁移脚本。

### D7 订阅身份与去重

- `dataset-store` 按 `resolved.id + canonicalParams` 合并；多张卡指同一场景只开一条订阅。
- `refresh` / `retry` 用 resolved 身份。
- 场景与直连 dataset 不共享 topic；同一份数据不要同时存在两条卡，避免双读。

### D8 失败矩阵

| scene 在册 | 候选数 | dataset 在册 | resolved | 卡片表现 |
|---|---|---|---|---|
| 是 | >0 | 任意 | scene | 正常；`unconfigured` 走错误态 |
| 是 | 0 | 是 | dataset | 降级 |
| 是 | 0 | 否 | — | 占位 |
| 否 | — | 是 | dataset | 正常 |
| 否 | — | 否 | — | 占位 |

运行期失败不换回 dataset：

- `unconfigured`：所有候选缺凭据 → 显示错误，不绕过场景直连。
- `not-covered` / `upstream-error`：场景 runtime 自己试完其他候选；全部失败后
  卡片保留旧值并标 `stale`。
- `degraded`：场景层现场回退到备用候选，卡片照常显示并带 `data-degraded`。

## 3. 实现范围

核心：

- `src/shared/invest/scene.ts`：`SceneInfo.minIntervalMs`。
- `src/host/invest/scenes/floor.ts`：`sceneFloorMs()`，两处共用。
- `src/host/invest/scenes/runtime.ts`：`floorMs()` 改用共用公式。
- `src/host/invest/runtime.ts`：`scenes()` 投影带 `minIntervalMs`。

首页 host：

- `src/shared/cards.ts`：`scene` / `sceneParams` / `HomeCardResolved` /
  `HomeCardView.resolved` / `HomeCardData.source|degraded`。
- `src/host/catalog.ts`：`views()` 接收 `scenes`；`mergeDataset` 合并
  `scene` / `sceneParams`（换 id 时丢弃 seed 的 scene，与 params 同规则）；
  计算 `resolved` 与 `minIntervalMs`。
- `src/host/registry.ts`：`createHomeCardsService` 接收 `scenes()` 并传给 `views()`。
- `src/index.ts`：`scenesOf()` 从 `ctx.invest.scenes()` 现取，传给卡片服务。

首页 client：

- `src/client/discover/use-card-data.ts`：优先 `resolved`，回退 `dataset`；
  `Frame` 带 `source/degraded`；缓存/peek/refresh 用 resolved；兜底 dataset 的
  缓存只读。
- `src/client/discover/container.tsx`：按 `resolved` 决定是否订阅；旧宿主无
  `resolved` 时按 `dataset` 兜底；同时把声明与解析结果传给 hook。
- `src/client/discover/card-frame.tsx`：`data-source` / `data-degraded` / `data-via`。

Provider：

- `dsh-invest-provider-tencent-finance`：`tencent:global` 卡声明
  `dataset: { id: 'sina:global', scene: 'market:global' }`。

测试：

- `packages/dsh-invest/tests/host/scenes/provide.spec.ts`：投影带
  `minIntervalMs`。
- `packages/dsh-invest-home/tests/host/catalog.spec.ts`：场景优先、0 候选回落、
  两者都无占位、`sceneParams`、同 id 继承 / 换 id 丢弃 seed scene。
- `packages/dsh-invest-home/tests/client/discover/use-card-data.spec.tsx`：
  订阅 resolved、`source/degraded` 透传、兜底缓存种子、retry 用 resolved。
- `dsh-invest-provider-tencent-finance/tests/{index,datasets}.spec.ts`：卡片
  元数据带 scene。

文档：

- `docs/home/arch.html` 的卡片契约补 `scene` / `resolved`。
- `AGENTS.md` 首页段补“卡片优先场景、宿主解析”。

## 4. 关键决定

- 场景 0 候选时**回落 dataset**（fail open）。
- 运行期 `unconfigured` **不**回落 dataset。
- `source` / `degraded` 本次只做 data 属性，不做可见文案。
- `sceneParams` 纳入本次实现（不是“以后再说”）。
- `id` 必填，不允许 scene-only 卡。
- 多候选场景不在首页新增产品卡；回退行为由核心场景 runtime 的既有用例覆盖，
  首页只迁 `tencent:global` 这一张有明确场景对应的卡。
