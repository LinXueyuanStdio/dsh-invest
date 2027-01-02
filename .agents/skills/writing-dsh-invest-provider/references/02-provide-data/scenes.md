# 场景（scene）：应用声明槽位，插件自荐

涉及接入时先读[全链路规范](dataset-chain.md)，按[强制验收 D1–D9](../10-checklists/06-dataset-and-config.md)交付。

场景决定一项业务数据由谁提供。

- **dataset** 是「一次命名、带参数的读取」。你拥有它的语义。
- **scene** 是「一个应用定义的语义槽位 + 载荷版本 + 校验函数」。语义属于**应用**，
  你只是候选人；换源、熔断、降级、打分由核心记账。

所以：**给行情页的固定卡片供数用 scene；动态首页卡片还要注册卡片元数据并配置 scene。**
首页卡片那一套在 `<skill_dir>/references/03-provide-ui/home.md` §3。

## 1 · 两张表，两个方向

```ts
// 应用插件（消费方）声明：这个槽位叫什么、载荷是什么形状、允许多少预算
interface SceneDeclaration {
  readonly id: string;                 // `market:global`，也允许多段如 `home:ranking:hot`
  readonly version: number;            // 载荷版本；形状变了就 +1
  readonly title: LocalizedText;
  readonly validate: (data: unknown) => true | string;   // 纯、快、不碰 IO
  readonly accept?: readonly string[]; // 白名单，只能收紧
  readonly push?: boolean;             // 原生推送，accept 必须恰好一个来源
  readonly order?: readonly string[];  // 先验顺序
  readonly budgetMs?: number;          // 缺省 2000
  readonly minIntervalMs?: number;     // 缺省 5000
}

// 你（provider）自荐：我能以这个版本供它
interface SceneBinding {
  readonly scene: string;
  readonly sceneVersion: number;       // 必须等于场景的 version
  readonly source: string;             // 你的 dataset id
  readonly plugin?: string;            // 诊断用包名
  readonly adapt?: (data: unknown) => unknown; // 轮询场景的纯载荷映射
  readonly available?: (ctx?: { readonly workspace?: string }) => boolean | Promise<boolean>;
  readonly supports?: (q: { params: unknown; workspace?: string }) =>
    boolean | Promise<boolean>;        // 这组参数归不归我
}
```

注册：

```ts
ctx.effect(() => ctx.invest.provideSceneBinding({
  scene: 'market:global',
  sceneVersion: 1,                     // 本实现支持的场景版本
  source: 'acme:global',
  plugin: 'dsh-invest-provider-acme',
  available: ctx => tokenConfigured(ctx?.workspace),
}), 'acme:scene');
```

规则：

- 同 id 场景重复声明 → 抛；`(scene, version, source)` 重复自荐 → 抛。
- 候选 = 自荐 ∩ 场景的 `accept` 白名单；**`accept` 只能收紧**，写进名单但没有自荐的
  source 不会凭空出现。
- `sceneVersion` 与场景 `version` 不等 → **静默退出候选**。只声明已验证支持的版本。
- `available({ workspace })` / `supports({ params, workspace })` 返回 false 的候选**不进选择、不记样本**。
- 候选 `source` 必须是已注册的 dataset id；只自荐、不注册 dataset 会在读时
  `not-covered`。

## 2 · 已有的场景

行情页这批由**应用插件** `dsh-invest-market` 声明；首页榜单的 `home:ranking:*` 由
`dsh-invest-home` 按榜单目录批量声明。provider 只自荐：

| scene id | 载荷（`validate` 要求） | 自荐方（`source`） | 先验顺序 / 条件 |
|---|---|---|---|
| `market:global` | `{ quotes: [{ id, price, change, changePct }] }` | `sina:global` | `order: ['sina:global']` |
| `market:a-share-indices` | `{ marketStatus, quotes: [{ id, ticker, price, changePct }] }` | `tencent:index-quotes`、`eastmoney:index-quotes` | 腾讯在前 |
| `market:index-valuation` | `{ market, index, peTtm?, … }`（可选字段有值必须是有限数） | `lixinger:index-fundamental`、`tushare:index-valuation` | 两家都带 `available`；tushare 另有 `supports()` 只认 A 股 6 位指数 |
| `market:breadth` | `{ rising, falling, flat }` | `eastmoney:breadth` | 无 `order`，单候选 |
| `market:crypto-top` | `{ rows: [{ id, symbol, rank, price, changePct24h }] }` | `coingecko:top-coins` | 无 `order` |

表中仅举例，版本、候选和约束以目标应用的场景声明为准。`validate` 返回字符串（或抛错）= `malformed`，算一次失败；「这组参数不归我」
要用中性码，不要用 `upstream-error` 烧熔断（见 §4）。

`title` 写成界面路径：`行情 > 全球 > 全球指数九格`、`主页 > 榜单 > A股 > 涨幅`。场景选择
列表只显示这一行，只写槽位名看不出它属于哪一页、哪一类。

## 3 · 怎么自荐

绑定可以先于应用声明注册。使用你实现并验证过的 `sceneVersion`，如 §1 的版本 1。
不要在 `apply` 时查一次 `scenes()` 就因未命中而放弃，也不要照抄当前运行版本来宣称兼容。
加载完成后用 `scenes()` 或诊断清单确认候选。见[绑定模板](../../templates/provider/src/host/scene-binding.ts)。

- 轮询时 `available` 查凭据配置，`supports` 检查参数覆盖，均不请求上游。返回 false 的候选不进打分。
- 形状不同时在绑定上实现 `adapt`，原始 dataset 仍可共享。映射可能执行多次，保持纯函数。
  应用 `validate` 检查映射后的载荷。每个候选用自己的 dataset id 自荐。
- 推送场景声明 `push: true` 和唯一的 `accept` 来源，对应 dataset 实现 `subscribe`。
  绑定不使用 `available`、`supports`、`adapt`，逐帧直接通过场景校验。下节仲裁只适用于轮询场景。

## 4 · 选择、打分与失败

核心侧的结论（不用背算法，但要知道后果）：

| 机制 | 后果 |
|---|---|
| `sceneSelection: 'auto'`（默认） | 按 `reliability × speed × freshness` 选；冷启动先探测，30 分钟后重探 |
| 现任粘滞 60s + δ=0.05 | 不会因为一次抖动就换源 |
| 失败一次软降级 30s；连续 2 次硬熔断 60s 起、翻倍到 10 分钟 | 源坏了会被暂时跳过，不必自己实现 |
| 上游限流 | provider 按配额域主动限流和冷却，返回 `rate-limited`。Reader 不保证保留自定义 `retryAfterMs` |
| 一次读最多两个候选，剩余预算不足 300ms 就停 | 回退不是无限的 |
| 手动 pin 的源不换 | 部署方/用户可以钉死源 |
| `sceneSelection: 'declared'`（`cordis.yml`） | 按先验顺序取首个可用候选，不探测、不记账、不回退 |

- 指定的候选未配置时返回 `unconfigured`。自动模式排除后仍有候选才应用排除列表，全部被排除时忽略排除。
- 首次读取成功即返回，包括带 `stale` 的 last-good。`degraded` 只表明本次回退换源成功。
- 下表是仲裁器收到的样本码。dataset 的 `bad-args` 会被 Reader 转成 `bad-request`，
  不要依赖它产生中性样本。用 `supports` 提前过滤不覆盖的参数。

失败码：

| 你给什么 | 语义 | 进打分吗 |
|---|---|---|
| `not-covered` / `bad-args` / `unavailable` | 中性：这组参数不归我 / 参数不对 / 我没配好 | 记一次尝试，不进打分、不熔断 |
| `upstream-error` / `rate-limited` | 真失败 | 进打分，可能熔断 |
| `validate` 返回字符串 / 抛错 | `malformed`：载荷不符合应用契约 | 算失败 |

全部候选缺配置时返回 `unconfigured`。有已配置候选但没有一个覆盖当前参数时返回 `not-covered`。指定源时单独判断该源。页面分别提示配置与覆盖范围，并保留恢复路径。

## 5 · 界面怎么消费

浏览器侧有两个**显式**入口，不按 id 形状猜：

```ts
data.subscribe('dsh-invest-home:layout', { board: 'discover' }, onData); // 控制数据
data.scene.subscribe(sceneId, {}, onData, onError, onStatus);      // 只收 scene id
```

两者都落到 mux 的 `dataset` kind；场景那条的 wire key 带 `scene: true`。
`DatasetHub.subscribe` 的 `via` 是显式参数，没有「先按场景解析、没有同名场景再回落
dataset」这条规则。因此：

- **应用客户端不得直订同义多源槽位的候选 dataset id**，也不得自己排来源顺序/写回退；
  单源业务也走场景。`data.subscribe` 只接受 `dsh-invest-home:layout` 和 `dsh-invest-home:rankings`。
- 帧上的 `source`（实际供数的 dataset id）与 `degraded`（现场发生了回退）只有场景路径
  才有；
- **`GET /dsh-invest/datasets/:id` 读不到 scene id**（那只是 dataset 诊断口）；
- `/datasets` 目录里没有场景；发现场景只能 `GET /dsh-invest/scenes`。

## 6 · 业务消费与自检

固定卡片、动态首页卡片和自有 tab 都按语义复用或声明场景。前端订阅身份不包含 `source`，
缓存和重试也走 `data.scene`。首页动态卡片额外注册元数据与组件。

- [ ] `sceneVersion` 对应已实现的契约，先注册声明或先注册绑定都能成为候选。
- [ ] `source` 指向的 dataset 确实在同一个 `apply` 里注册了。
- [ ] `available({ workspace })` 只查本地配置，与 dataset 读取使用同一工作区。旧核心无参调用时，不能因全局未配就排除仅工作区有密钥的候选。
- [ ] 载荷符合应用 `validate` 的全部必填字段；可选字段有值时是有限数。
- [ ] 轮询候选用 `supports` / `available` 区分覆盖与配置。
- [ ] `GET /dsh-invest/scenes` 里能看到你的 dataset，`next` 或候选清单里有它。
- [ ] 真实页面上确实是这张卡在变，而不是同页的另一个 dataset（看帧上的 `source`）。
