# 首页卡片优先走场景（scene）设计

Status: proposed（2026-11-28，讨论稿；未改代码）

## 0. 问题

首页发现页的卡片全部声明具体 provider dataset，不消费 `market:*` 场景。场景层的
自动选源、熔断与回退因此只服务行情页/详情页；卡片既拿不到多源容错，也无法表达
“这次用了哪个源、有没有降级”。

同时，首页的可用性判据只查 `ctx.invest.datasets()`（provider 注册表），而场景在
`ctx.invest.scenes()`；把卡片的 dataset 换成 scene id 会在订阅前就被判成
`dataset-missing`。

## 1. 目标与非目标

目标：

1. 卡片可以声明“首选场景 + 兜底 dataset”，宿主负责解析，客户端只按解析结果订阅。
2. 场景不可用时按矩阵降级，不出现“整卡消失”或“永远转圈”。
3. 缓存、旧值阈值、诊断信息都按**实际订阅的身份**走，不按声明走。
4. 首期只迁移已有场景能对上的卡片；不为了用场景而新造卡片。

非目标：

- 不把场景当万能聚合层。场景是“同一份载荷的多源容错”，不是任意卡片数据的合并器。
- 不让客户端自己判断场景是否存在（客户端没有注册表；重复判据必然漂移）。
- 不在本期做“源名称”UI；先把 `source` / `degraded` 透传出来，展示另定。
- 不改场景选择算法本身（`scenes/` 的评分、熔断、粘滞不动）。

## 2. 现状（证据）

- 场景声明与自荐：
  - 声明：[`scenes.ts`](../../../packages/dsh-invest-market/src/shared/scenes.ts:187)
  - 注册：[`market/index.ts`](../../../packages/dsh-invest-market/src/index.ts:157)
  - 自荐：tencent/eastmoney/sina/coingecko/lixinger/tushare 的 `provideSceneBinding`。
- 核心装配：
  - `sceneRuntime`：[`index.ts`](../../../packages/dsh-invest/src/index.ts:3056)
  - 传给 dataset hub：[`index.ts`](../../../packages/dsh-invest/src/index.ts:3086)
  - 传给 mux dataset planner：[`index.ts`](../../../packages/dsh-invest/src/index.ts:5323)
- mux/hub 的 scene 分支：
  - [`dataset.ts`](../../../packages/dsh-invest/src/host/mux/kinds/dataset.ts:96)
  - [`hub.ts`](../../../packages/dsh-invest/src/host/invest/datasets/hub.ts:736)
- 现有消费者：
  - 行情页：`market:a-share-indices` / `market:breadth` / `market:index-valuation` /
    `market:crypto-top`（[`a-share-tab.tsx`](../../../packages/dsh-invest-market/src/client/tabs/a-share-tab.tsx:102)、
    [`crypto-tab.tsx`](../../../packages/dsh-invest-market/src/client/tabs/crypto-tab.tsx:131)）
  - 详情页：`market:global`（[`global-quote.tsx`](../../../packages/dsh-invest-market/src/client/detail-tabs/global-quote.tsx:77)）
- 首页缺口：
  - 可用性只看 dataset：[`catalog.ts`](../../../packages/dsh-invest-home/src/host/catalog.ts:176)
  - `datasets()` 不含场景：[`runtime.ts`](../../../packages/dsh-invest/src/host/invest/runtime.ts:862)
  - 场景投影在 `scenes()`：[`runtime.ts`](../../../packages/dsh-invest/src/host/invest/runtime.ts:884)
  - 卡片数据丢 `source/degraded`：[`use-card-data.ts`](../../../packages/dsh-invest-home/src/client/discover/use-card-data.ts:67)、
    [`cards.ts`](../../../packages/dsh-invest-home/src/shared/cards.ts:136)

结论：场景链路在核心与行情页是通的；断点在首页的可用性判据、解析位置与数据形状。

## 3. 关键设计决定

### D1：解析放宿主，客户端只消费 `resolved`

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
  readonly minIntervalMs?: number;             // 按 resolved 算，不再按声明算
}
```

`views()` 一次算出 `available` / `resolved` / `minIntervalMs`。
客户端 `useCardData` 只读 `view.resolved`，不再自己判 `scene` 是否在册。

理由：客户端没有 `ctx.invest.scenes()`，任何“客户端自己判”的实现都会在宿主升级、
场景卸载、候选归零时给出错误结果。

### D2：声明面保持 `dataset`，加可选 `scene`

```ts
interface HomeCardDatasetRef {
  readonly id: string;                         // 兜底 dataset（必填，保持现有类型）
  readonly scene?: string;                     // 首选场景
  readonly params?: Readonly<Record<string, unknown>>;
  readonly sceneParams?: Readonly<Record<string, unknown>>; // 场景参数覆盖
}
```

- `id` 保持必填：现有卡片、缓存与测试不用大改；场景卡也有兜底。
- `sceneParams` 只在场景参数与 dataset 参数不同时出现。首期建议不加，先把
  `market:global`（`{}` ↔ `sina:global` 无参数）迁过来；如果后续
  `market:index-valuation`（`{market,index}`）与 dataset 参数一致，也无需加。
- 不做“按 dataset id 自动猜场景”：同一个 source 可以供多个场景
  （`tencent:index-quotes` → `market:a-share-indices`），反查不唯一。

### D3：可用性判据并上场景

`views(board, layout, datasets, scenes)` 新增 `scenes: readonly SceneInfo[]`。

```text
sceneReady = ref.scene !== undefined
          && sceneById.has(ref.scene)
          && scene.candidates.length > 0
datasetReady = datasetIds.has(ref.id)
available = registration !== undefined && (sceneReady || datasetReady)
resolved = sceneReady ? { id: ref.scene, params: sceneParams ?? params, via: 'scene' }
         : datasetReady ? { id: ref.id, params, via: 'dataset' }
         : undefined
```

- 场景有候选但全部未配置（`available()` 返回 false）时，`views()` **仍判可用**：
  `available()` 是异步且每次现算的，宿主同步投影不能替它做决定；订阅后返回
  `unconfigured`，由卡片错误态显示。
- 场景有 0 个候选（provider 没装/版本不匹配）时降级到 dataset；两者都没有才不可用。
- `reason` 仍用 `dataset-missing`；如需诊断区分，可新增 `scene-missing`，但它不进
  用户文案（当前 `reason` 只用于诊断，UI 只读 `available`）。

### D4：`minIntervalMs` 用场景地板

`SceneInfo` 增加 `minIntervalMs`（additive）：

```ts
interface SceneInfo {
  readonly id: string;
  readonly version: number;
  readonly title: LocalizedText;
  readonly candidates: readonly string[];
  readonly minIntervalMs: number;   // 与 sceneRuntime.floorMs 同口径
}
```

核心在 `scenes()` 投影里算：

```text
base = max(1000, declaration.minIntervalMs ?? 5000)
floor = max(base, ...候选 provider 的 datasetMinIntervalMs)
```

不在首页重复这份公式。`HomeCardView.minIntervalMs` 取 resolved 的：
场景 → `scene.minIntervalMs`；dataset → `datasets` 的 `minIntervalMs`。

### D5：数据形状透传 `source` / `degraded`

`HomeCardData.ready` 增加：

```ts
readonly source?: string;    // 实际供数的 dataset id（场景层写入）
readonly degraded?: true;    // 现场回退过
```

- `Frame` 同步补两个字段；`cardDataOf` / `seedOf` 原样带。
- 卡片缓存只存 `data/asOf`，缓存帧不带 `source/degraded`（`cached: true` 已表达
  “不是本次推送”）。
- 首期不新增可见文案；`CardFrame` 落到 `data-source` / `data-degraded` 属性，
  供 e2e 与后续 UI 使用。要显示源名时再加 `DatasetInfo.title` 的映射，不在本期。

### D6：缓存键与迁移

- 缓存键用 **resolved**：`cardCacheKeyOf(resolved.id, resolved.params ?? {})`。
- 首帧前先 `peek(resolved.id)`；没有时再试 **兜底 dataset** 的键作为种子（只读，
  不写入），避免迁移期整排空卡。写入只写 resolved。
- 旧缓存行（`sina:global`）在场景启用后不会再被写；`CARD_CACHE_MAX_ENTRIES`
  与 `CARD_CACHE_MAX_AGE_MS` 会自然淘汰，不做迁移脚本。
- `HomeCardData.cached` 仍表示“来自宿主快照”。

### D7：订阅身份与去重

- `dataset-store` 按 `resolved.id + canonicalParams` 合并，多张卡指同一场景时只有
  一条宿主订阅。
- 场景与直接 dataset **不共享 topic**：如果一张卡走 `market:global`、另一张卡直连
  `sina:global`，会出现两条上游读取（reader 的缓存/单飞可能部分合并，但不保证）。
  迁移期避免同一份数据同时存在两条卡；长期由场景统一。
- `refresh` 用 resolved 身份；`retry` 不新建订阅，与现有语义一致。

### D8：失败矩阵

| scene 在册 | 候选数 | dataset 在册 | resolved | 卡片表现 |
|---|---|---|---|---|
| 是 | >0 | 任意 | scene | 正常；`unconfigured` 由订阅错误态表达 |
| 是 | 0 | 是 | dataset | 正常（降级） |
| 是 | 0 | 否 | — | 占位（`dataset-missing`） |
| 否 | — | 是 | dataset | 正常 |
| 否 | — | 否 | — | 占位 |

运行期失败不换回 dataset：

- `unconfigured`：所有候选缺凭据 → 显示错误，不绕过场景直连（直连同样缺凭据，
  且会把配置问题藏起来）。
- `not-covered` / `upstream-error`：场景 runtime 自己会尝试其他候选；全部失败后
  返回错误，卡片保留旧值并标 `stale`（现有逻辑）。
- `degraded`：场景层现场回退到备用候选；卡片照常显示，属性里 `data-degraded`。

## 4. 代码改动清单（按文件）

核心：

- `src/shared/invest/scene.ts`：`SceneInfo` 加 `minIntervalMs`。
- `src/host/invest/runtime.ts`：`scenes()` 投影补 `minIntervalMs`（复用
  `datasetMinIntervalMs` + `DEFAULT_SCENE_MIN_INTERVAL_MS`）。

首页 host：

- `src/shared/cards.ts`：
  - `HomeCardDatasetRef.scene?` / `sceneParams?`
  - `HomeCardResolved`
  - `HomeCardView.resolved?`
  - `HomeCardData.ready.source? / degraded?`
- `src/host/catalog.ts`：
  - `views()` 增加 `scenes` 参数；
  - `mergeDataset` 处理 `scene` / `sceneParams`（id 改变时丢弃 seed 的 scene，
    与 params 同规则）；
  - 计算 `resolved` 与 `minIntervalMs`。
- `src/host/registry.ts`：`HomeLayoutSnapshot` 读取路径把 `scenes` 传进 `views()`。
- `src/host/routes.ts` / `layout-dataset.ts`：如果有独立的 `views()` 调用点，同步传参。
- `src/index.ts`（home）：`datasetsOf()` 旁增 `scenesOf()`，从 `ctx.invest.scenes()` 读。

首页 client：

- `src/client/discover/use-card-data.ts`：
  - 入参从 `dataset` 改为 `resolved`（或 `view.resolved`）；
  - `Frame` 补 `source/degraded`；
  - 缓存键/peek/refresh 用 resolved；
  - 兜底 dataset 的 peek 只读。
- `src/client/discover/container.tsx`：`wantsData` 改看 `view.available &&
  view.resolved !== undefined`；把 `view.resolved` 传给 hook。
- `src/client/discover/card-frame.tsx`：`data-source` / `data-degraded` 属性。

Provider（只改有场景对应的卡）：

- tencent：`tencent:global` 卡声明
  `dataset: { id: 'sina:global', scene: 'market:global' }`。
- 其他卡片暂不动；没有对应场景的卡继续直连 dataset。

测试：

- `packages/dsh-invest-home/tests/host/catalog.spec.ts`：
  - scene 在册/候选>0 → resolved 为 scene；
  - scene 候选=0 → 回落 dataset；
  - 两者都无 → 占位；
  - `minIntervalMs` 取场景值。
- `packages/dsh-invest-home/tests/client/discover/use-card-data.spec.ts`（或现有 hook 测试）：
  - 订阅 id 是 resolved；
  - 场景缺失时回落 dataset；
  - 缓存键是 resolved；
  - `source/degraded` 透传。
- `packages/dsh-invest/tests/host/scenes/*`：补 `SceneInfo.minIntervalMs` 的断言。
- e2e（可选）：`e2e/home/*` 断言 `data-source="market:global"`。

## 5. 分阶段落地

1. **契约期（无行为变化）**：核心 `SceneInfo.minIntervalMs`；home 类型加字段；
   `views()` 接受 `scenes` 但只用于计算 `resolved`（现有卡没有 `scene`，所以
   resolved 恒为 dataset）。
2. **第一张卡**：迁移 `tencent:global` → `market:global`，兜底 `sina:global`。
   验证：正常路径、场景卸载后回落、缓存命中、`data-source`。
3. **失败路径**：用测试替身让 `market:global` 候选 `available=false`，确认卡片显示
   `unconfigured` 而不是回落直连。
4. **多候选验证**：给 `market:a-share-indices` 加一张指数卡（或只加集成测试），
   让第一候选失败、第二候选接上，断言 `source` 变化与 `degraded`。
5. **文档**：`docs/home/arch.html` 的卡片契约补 `scene` / `resolved`；
   `AGENTS.md` 的首页段补一句“卡片优先场景、宿主解析”。

## 6. 待拍板

1. 首期是否只迁 `tencent:global`？不新增指数/估值卡的话，多候选场景在首页仍然
   没有消费者，自动回退只能靠测试证明。
2. 场景 0 候选时是否回落 dataset？本文建议回落（fail open）。
3. `source` / `degraded` 是否要可见文案？本文建议首期只做 data 属性。
4. `sceneParams` 是否首期就加？本文建议先不加，等出现参数不一致的场景再引入。
5. 是否允许“scene-only”卡（没有兜底 dataset）？本文建议不允许，保持 `id` 必填。
