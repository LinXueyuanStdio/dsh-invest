# Dataset 场景选源离线验收（D5、D6）

在仓库根目录用 Node.js 25.9 复测。使用临时目录和 SQLite 文件，不访问用户凭据或上游。

```sh
node --experimental-transform-types scripts/tools/dataset-routing.mjs
node --experimental-transform-types scripts/tools/dataset-routing.mjs --details
```

第二条命令返回逐绑定 JSON。`scene` 与 `pinned` 定位清单中的场景和数据集，`eligible` 是该组参数下的候选，`afterExclude` 是排除指定源后收到的首帧来源。`supportRejected` 表示是否另测了拒绝参数。`forcedAttempts` 仅在每个场景选作自动强刷样本的那一行出现。

## 结果

[复测脚本](../scripts/tools/dataset-routing.mjs)读取 [dataset-audit.csv](dataset-audit.csv)，加载 51 个 provider 及行情、首页、日历、世界和产业链应用的实际注册项。范围为有 provider 绑定的 **271 个 dataset、236 个场景、371 条绑定**。应用自有的 4 个场景和无直接绑定的 dataset 不在本次统计中。

| 检查 | 本次观测 |
| --- | --- |
| 候选和注册顺序 | 371 个场景与源的组合逐一匹配清单。先声明场景和先注册绑定得到相同候选顺序。105 个场景声明了 `order`，其余按注册顺序。371 组参数均用 `declared` 验过实际首选。 |
| 过滤 | 236 个场景分别模拟版本不一致、空 `accept`、全源不可用，均未调用读端，前两组返回 `not-covered`，后一组返回 `unconfigured`。当前生产声明未设置 `accept`。 |
| 设置落盘和交付 | 逐绑定在不同工作区通过场景路由 PUT 指定和排除。关闭宿主对象、重开同一 SQLite 文件并重建注册表、Reader、选源与 Hub，通过 GET 核对状态。742 次订阅逐帧核对来源标记、参数和工作区。取消设置后再次重建，检查指定与排除均已清空。 |
| 排除规则 | 222 组排除后切至其他可用源。149 组过滤后只有一个可用源，排除全部时按现有规则保留该源。 |
| 凭据和覆盖范围 | 151 条带 `available` 的绑定均以工作区专属替身凭据读取。另一个无凭据工作区指定同一源，均返回 `unconfigured`、不调用读端、诊断 `next=null`，原工作区不受影响。140 条带 `supports` 的绑定均通过正向参数，另有 68 条拒绝了反例参数，均返回 `not-covered` 且未调用读端。 |
| 强刷失败 | 指定源时 371 组都只调用该源一次并保留限流错误。自动模式每个场景选可用候选最多的一组参数，139 个场景只调用一次，97 个场景改试另一个可用源并标记降级。 |

## 业务负例与证据边界

脚本在隔离选源前先把无关对象交给实际的 `adapt` 与 `validate`。首次 31 条绑定误收，本轮修复后 371 条均拒绝该样例。后续的正向选源测试另用标记载荷。

测试调用实际路由处理器、SQLite 设置存储、选择器、Reader 和订阅 Hub。测试保留绑定的 `available`、`supports`，用来源标记替代上游 `read` 的业务数据，跳过业务 `adapt` 并用标记校验替代业务 `validate`。参数取自清单和能通过场景过滤的示例。上述结果只证明选源、参数传递和首帧来源，不证明每组示例均满足上游业务协议。业务载荷、浏览器缓存、页面交互和真实网络联调需另验。

核心回归在 `packages/dsh-invest` 执行，5 个文件最初共 82 项通过，后续另补配置预检晚到回归，含 Windows 损坏的 SQLite 文件重建后再次打开、工作区诊断隔离、手动指定源不覆盖参数及订阅预检。

```sh
pnpm exec vitest run tests/host/scenes/routes.spec.ts tests/host/scenes/stats.spec.ts tests/host/scenes/runtime.spec.ts tests/host/scenes/registry.spec.ts tests/host/invest/datasets/hub-scene.spec.ts
```
