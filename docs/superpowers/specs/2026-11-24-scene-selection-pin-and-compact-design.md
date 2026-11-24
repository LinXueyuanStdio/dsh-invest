# 场景选择：手动指定数据源与紧凑折叠

Status: ready-for-agent（approved 2026-11-24）
Decision: **D-21**（已写进[算法文档](../../algorithm/index.html) §12，取代其 D-12 的「不做 pin」）
实现：2026-11-24 已落地——host/wire、client、单测与真实页面截图；算法文档 §7/§8.1/§10/§13/§14 同步。
依据：调度语义见 [docs/algorithm/index.html](../../algorithm/index.html) §6–§8。本文是**验收的规范文本**，
与算法文档冲突时以本文为准；算法文档在实现同一提交里同步。

## 1 问题（用户侧）

插件页「场景选择」段今天是一张平铺表：每个场景一个头行、每个候选一行。场景数随安装增长
（`market:*` 5 个、`detail:*` 3 个、`bars:history:<market>` 一个市场一条），展开后滚不到底；
用户既看不出「同一个场景为什么换源」，也没有任何办法表达「我就要用这个源」。
算法文档 D-12 当年只放了 exclude，理由是 pin 的失败语义没有不撒谎的答案。

用户裁定「用户有选择的权利」，接受「钉死的源坏了就是坏了」。本规格把它做成一条**有明确失败
语义**的能力，并把这段改成一眼能读完的调度表。

## 2 决定

| 号 | 决定 | 理由 / 代价 |
|---|---|---|
| P-1 | 做 pin，**硬语义**：pin 的源是该场景唯一候选，不自动换源 | 取代 D-12。代价：被钉的源坏时页面直接报错，这就是信号 |
| P-2 | pin 生效时**硬熔断仍生效**（连败 2 次 → 冷却 60s；冷却期内不试上游、直接返回错误）；**软降级不生效** | 冷却防向上游连打；软降级唯一的作用是让选择器换人，pin 时无人可换 |
| P-3 | **pin 赢排除**：pin 的源即使被排除也照用；pin 生效时该场景全部「参与选择」开关置灰并注明「手动指定中，排除项不生效」 | 两份状态都留着，只在界面上说清谁说了算；不静默毁掉用户配好的排除项 |
| P-4 | pin 按工作区存 `selection.sqlite` 的新表 `pins(workspace, scene, source)`；DDL 走 `IF NOT EXISTS`，**不升 `SCHEMA_VERSION`** | 与 `overrides` 同库同作用域、一处读写；升版本会把所有用户的账本改名 `.bad` 清空 |
| P-5 | 场景头的菜单 =「自动选择」+ 该场景每个候选；**未配置**的禁用并标「未配置」，**已排除**的禁用并标「已排除」；`declared` 部署整菜单禁用并说明 | 不让用户点一个必然失败的按钮；与既有「declared 下排除开关禁用」同一条判据 |
| P-6 | 场景按标题折叠，**默认全收起**；收起态露 标题 + `id · vN` + 「下次：source · 理由」+ 源计数 + 告警点（冷却/未配置/已排除） | 收起态就是默认视图，「哪个场景有问题」必须不点开也能看出 |
| P-7 | 候选行压成**单行**（源名 · 次数/成功率/p50 · 权重 · 开关），行高收到约 6px；**仅在该场景候选 ≥2 时**强调最大权重 | 单候选恒为 100%，强调它是噪音；表现读数不能藏进 hover |
| P-8 | 段头加一段说明。措辞按算法真实口径：成功率（含载荷校验）/ 响应速度 / 数据新鲜度 | 写「数据质量」等于替 `validate` 多承诺一层语义正确性 |
| P-9 | 折叠状态只在组件内记忆，不落盘 | 默认已收起；持久化要版本化与坏值降级，收益只是一次点击 |
| P-10 | 验收 = 改动范围单测 + 真实 DSH 页面截图自查；**不新建 e2e 套件** | 纯 client 渲染改动；入口在设置里的插件详情页，为折叠交互加套件与 CI 矩阵不划算 |

## 3 实现落点

host 与 wire：

- `packages/dsh-invest/src/shared/invest/scene.ts`：`SceneReport.pinned?: string | null`。
- `packages/dsh-invest/src/host/invest/scenes/stats.ts`：`pins` 表 + `pinnedOf(workspace, scene)` /
  `setPinned(workspace, scene, source | null)`，缓存键与 `excludeCache` 同形。
- `packages/dsh-invest/src/host/invest/scenes/select.ts`：`SelectContext.pinned?`；pin 分支排在
  「excluded 过滤」「only-candidate」「forwardOnly」**之前**；理由新增 `pinned` / `pinned-blocked`。
- `packages/dsh-invest/src/host/invest/scenes/arbiter.ts`：`ChooseOptions` 读 pin、`report()` 带
  `pinned`；pin 的源被判定 blocked 时按 P-2 只看硬熔断。
- `packages/dsh-invest/src/host/invest/scenes/runtime.ts`：`read()` 在 pin 分支上**不回退**；
  `pinned-blocked` 时直接返回错误（`upstream-error`，消息点名 source 与剩余冷却秒数）。
- `packages/dsh-invest/src/host/invest/scenes/routes.ts`：`PUT /scenes/:scene/pin`，body
  `{ source: string | null }`，与 exclude 同门、同 body 上限。
- `packages/dsh-invest/src/index.ts`：`sceneRoutes` 接上 `pinnedOf` / `setPinned`。

client：

- `packages/dsh-invest/src/client/scenes-api.ts`：`setPinned(scene, source | null)`。
- `packages/dsh-invest/src/client/components/scene-selection.tsx`：说明段、按场景折叠、单行候选、
  权重强调、场景头菜单（宿主 `Menu`，`selectedId` + `items[].disabled`；插件页在滚动容器里，
  必须 `portal`，做法见 `components/settings-card.tsx`）。
- `packages/dsh-invest/src/client/styles.ts`：折叠态与紧凑行，一律 `.dsh-invest-*` 前缀；窄栏走容器查询。
- `packages/dsh-invest/src/client/i18nZh.ts` / `i18nEn.ts`：说明段、折叠、菜单、pin 状态文案。

测试：`packages/dsh-invest/tests/host/scenes/*`（select / stats / routes）与
`packages/dsh-invest/tests/client/scene-selection.spec.tsx`。

文档：算法文档 §7（增 pin）、§8.1（报告字段）、§10（测试矩阵）、§13（把 pin 移出被否清单并写改判理由）、
§12（新增 D-21）、§14（Q12 结论）——**与实现同一提交**，不让文档先于代码描述已上线行为。

## 4 边界规则（实现时必须照做）

- **悬空 pin**：源被卸载、或场景升版后源不再是候选 → 不清除 pin；报告照给 `pinned`、`next` 回自动，
  页面提示「手动指定的源已不可用」。
- **pin 的源 `available() === false`**：不自动切走，读回 `unconfigured`（没有 Key 就是没有 Key）。
- **冷却期**：直接报错，**不给 last-good**——不试上游就拿不到 `stale`，这是 P-2 的直接后果。
- **拒写**：`source` 不是该场景当前候选、或形状不合法 → 400；`null` = 清除。
- **样本照记**：pin 只改「选谁」，不改记账与熔断。
- **三个平面一致**：`detail:*` / `bars:*` 的候选重排同样排他；pin 时不再补其余候选，
  冷却中排序为空（读回失败），不悄悄换源。
- **`declared` 部署**：pin 不生效，菜单禁用；exclude 的既有行为不变。
- **`/health` 不加字段**：pin 不是健康指标。

## 5 不做什么

- 有序优先列表（多源 pin）、按参数/端点下钻（D-4 的粒度是 `(scene, version, source)`）。
- 样本时间线与趋势（账本没有 HTTP 出口）。
- 调试台（`/health`、`/telemetry`、dataset 直读）：上一轮已否；**不建 `dsh-invest-debug` 包**。
- 段级「全部展开/收起」总控：默认已全收起，先不做。
- 把 `overrides` 迁到工作区文件：`overrides` 进全局库早于 2026-10 的用户数据规则，这次不为半个
  功能重做存储层，pin 跟它走。**这是已知债**，要迁就两个一起迁。

## 6 难回退的点

- pin 落进 `selection.sqlite` 且按工作区键：用户会依赖它，回退要清表并解释。
- `SceneReport.pinned` 进 wire：旧客户端忽略新字段是安全的，但客户端一旦依赖它，回退要同步两侧。
- 取代 D-12：后续工作引用的是 `D-21`，算法文档 §7/§13 的旧结论不能再被当成现行判据。

## 7 验收

- select：pinned 命中；pinned 不在候选；pinned 硬熔断期间 `pinned-blocked`；软降级不改变判定；
  pin 与 exclude 同时存在时 pin 赢。
- stats：pins 往返、清除、重启后仍在、旧库（`user_version=1`）打开后自动多出 `pins` 表且样本不丢。
- routes：写/清 pin 幂等、非法 source 400、loopback 门。
- client：三态；默认全收起；点开展开；菜单项禁用（未配置/已排除）与 declared 禁用；pin 生效时
  排除开关禁用；≥2 候选才强调最大权重；排除写失败不把整段判成读失败（既有行为）。
- 真实页面：装 workbench 的 DSH，设置 → 插件 → 投资工作台，截图自查（`artifacts/`，不入库）。
- 只跑本改动相关的测试（AGENTS：不跑全量）。

## 8 Next steps

1. host 与 wire（stats → select → arbiter → runtime → routes → 接线），先绿 host 测试。
2. client（菜单、折叠、紧凑行、说明段、样式、字典），绿 client 测试。
3. 同一提交同步算法文档 §7/§8.1/§10/§12/§13/§14（D-21）。
4. 真实页面截图自查；`git add -f` 本文与算法文档（`.gitignore` 忽略未跟踪的 `docs/`）。
