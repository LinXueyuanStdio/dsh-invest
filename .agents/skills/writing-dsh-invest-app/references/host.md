# 后端 · 应用描述需求，宿主选择供数方

## 先确定要不要写后端

从页面向上追，一直追到数据定义和真实样本。可从根目录用 `rg -n 'provideScene\(|provideSceneBinding\(|provideDataset\(' apps packages integrations -g '*.ts'` 找入口，再搜具体 id 和常量定义。声明、绑定常在不同包，循环注册要追到表项。

| 需求 | 应用负责的最小改动 | 可追踪的例子 |
|---|---|---|
| 现有 scene 的参数、载荷、更新方式和含义都合适 | 直接在前端使用，确认提供声明的插件随目标部署加载 | [世界页](../../../../apps/dsh-invest-app-world/src/client/markets.ts)使用 `market:global`。新闻、公告与公司简介已有[核心场景](../../../../packages/dsh-invest/src/host/invest/page-scenes.ts) |
| 有 dataset，缺应用语义 | host 注册声明和缺少的绑定。单源也要声明 | [世界](../../../../apps/dsh-invest-app-world/src/index.ts)的 `world:snapshot` ← `worldbank:snapshot` |
| 多个 dataset 能独立回答同一问题 | 一个 scene，多条绑定，统一输入和输出 | [涨跌分布](../../../../packages/dsh-invest-market/src/shared/distribution-scene.ts)和[BaoStock 的绑定](../../../../integrations/dsh-invest-provider-baostock/src/host/scene-adapt.ts) |
| 需要同时取多份数据才能得到一个答案 | 应用提供派生 dataset，再绑定 scene。分别展示的独立模块可各订一个 scene | [产业链](../../../../apps/dsh-invest-app-industry-chain/src/index.ts)的 `chain:members` ← `industry:constituents` ← 多份指数成分 |
| 需要新的原始外部数据 | 先按 [provider 规范](../../writing-dsh-invest-provider/SKILL.md)解决准入、协议、配额和凭据，应用只依赖公共契约 | 新增第三方 API 不塞进页面、应用 host 或微内核 |

例如，单指数成分优先查行情插件的 [instrument:index-constituents](../../../../packages/dsh-invest-market/src/shared/instrument-scenes.ts)，以 `{ index: '000300' }` 核对[参数覆盖](../../../../integrations/dsh-invest-provider-cnindex/src/index.ts)和返回的 `index / rows`。`chain:members` 依赖单装产业链应用和它预定义的主题。它按主题读同一 dataset 的多个指数，不能用来证明多供应商切换。

**判断能否互换**时用同一组参数逐源对样本。核实市场与标的范围、复权口径、币种、时间粒度、交易时区、排序分页、百分比单位、空值和许可。两个都叫“涨跌幅”也可能分别是小数和百分点。能无损转换的在绑定里做，口径不同的拆成不同场景。只支持另一套入参的源不能靠 `adapt` 改请求。

## 注册和选源

契约见 [SceneDeclaration / SceneBinding](../../../../packages/dsh-invest/src/shared/invest/scene.ts)、[注册表](../../../../packages/dsh-invest/src/host/invest/scenes/registry.ts)和[运行时](../../../../packages/dsh-invest/src/host/invest/scenes/runtime.ts)。在 `src/index.ts` 的 `apply` 内动态 `ctx.inject(['invest'], ...)`，从回调参数 `get('invest')` 取 `InvestSeam`，检查要用的方法。把真正依赖其他服务的功能分开注入。每次注入独立持有撤销函数，中途失败回滚，卸载逆序清理，旧回调不能清掉新实例。

下面是“已有数据源，新增场景”的例子。假设已有 `sample:counts`，每次返回含非负整数 `count` 的对象，且供数方尚未注册这条绑定。替换示例 id 和校验后，从注入回调返回 `registerCounts(invest)`。

```ts
import type { InvestSeam } from 'dsh-invest';

function registerCounts(invest: InvestSeam) {
  const id = 'overview:counts';
  const version = 1;
  const removeScene = invest.provideScene({
    id, version, title: { zh: '概览 · 公司数', en: 'Overview · Companies' },
    validate(value) {
      const n = (value as { count?: unknown } | null)?.count;
      return (typeof n === 'number' && Number.isSafeInteger(n) && n >= 0)
        || 'Invalid company count';
    },
  });
  try {
    const unbind = invest.provideSceneBinding({
      scene: id, sceneVersion: version, source: 'sample:counts',
      plugin: 'dsh-invest-app-overview',
    });
    return () => { try { unbind(); } finally { removeScene(); } };
  } catch (error) {
    removeScene();
    throw error;
  }
}
```

- 声明归消费方。`id` 为全小写多段，如 `overview:counts`。`title` 双语并说明界面位置。`validate(unknown)` 纯且快，返回 `true` 或可定位原因的字符串。验证实际使用的字段、范围和跨字段关系，区分合法空集、缺字段和畸形数据。载荷变更同步更新 `version`、绑定版本、测试和前端旧快照处理。
- 绑定可由 provider 自荐或应用补足。`source` 填 dataset id，`plugin` 填注册方包名供诊断。声明按 id 唯一，绑定按 `(scene, sceneVersion, source)` 唯一，谁先加载都行。核实源本身已注册。`accept` 只会缩小候选集，空数组排除全部。`order` 只设先验顺序，两者都不会创建绑定。
- 快照模式下，`available()` 检查配置，`supports({params, workspace})` 判断覆盖，不请求上游。`adapt(data)` 对原始载荷做纯映射，可能被多次调用，不改缓存对象。无声明或无候选查 `not-covered`，候选全被可用性或覆盖检查挡住也可能报 `unconfigured`，不要一律提示用户填 Key。
- `auto` 综合质量、探测、熔断、用户指定/排除与驻留时间。首源失败且剩余预算足够时至多再试一个，成功带 `degraded`。有 last-good 时可能直接返回 `stale` 和原 `asOf`。指定有效来源后失败不偷换。`declared` 只尝试首个可用候选。`GET /dsh-invest/scenes` 看候选和选择理由，用实际订阅帧的 `source` 确认命中。
- 按上游发布周期、冷请求耗时和备用源成本选择 `minIntervalMs` 和 `budgetMs`。后者影响是否再试，单读超时看 `readTimeoutMs`。[轮询下限](../../../../packages/dsh-invest/src/host/invest/scenes/floor.ts)还受候选源约束。加一个很慢的候选可能拖慢整个场景。读缓存 TTL 和轮询间隔都无法替代 provider 的共享配额控制。
- 原生推送要求 `push: true`、`accept: [唯一源]`、该源实现 `subscribe`，绑定不带 `available/supports/adapt`。逐帧校验。普通快照可合并，逐条事件用 `delivery: 'journal'`，处理溢出重置和重新同步。不要依赖轮询、`refresh` 或末帧回放恢复事件历史。

## 应用自有聚合

1. 参考[目录和成分](../../../../apps/dsh-invest-app-industry-chain/src/catalog.ts)及[公告证据](../../../../apps/dsh-invest-app-industry-chain/src/evidence.ts)。按需要动态注入 `investMarket` 的目录能力、`investReads` 的[只读服务](../../../../packages/dsh-invest/src/shared/invest/reads.ts)。用 `reads.dataset(id, params, { workspace, signal })` 或 `reads.detail(section, subject, { workspace, signal })`。后者接收 `news / announcements / profile` 和结构化标的。`hasDataset / hasDetail` 只能证明已注册。检查结果的 `ok`，保留分项日期、来源、旧值和失败范围。
2. 用 `invest.provideDataset` 注册 [DatasetProvider](../../../../packages/dsh-invest/src/shared/invest/dataset.ts)。写明 id、plugin、双语 title、params、刷新下限、缓存和读超时。`params` 仅描述参数，`read` 自己检查枚举、范围、数量上限和权限，受控并发，传递取消和工作区，避免递归读回自身。返回可序列化业务载荷，核心封装帧。部分缺失显式列出，全部失败不要伪造空集、零值或新鲜时间。按契约分类错误。多版本用 `current/versions/project`，与 scene 版本分别管理。
3. [Reader](../../../../packages/dsh-invest/src/host/invest/datasets/read.ts)按工作区、dataset 和规范参数合并并发、缓存及失败回退。[Hub](../../../../packages/dsh-invest/src/host/invest/datasets/hub.ts)按工作区、via、id 和参数合并订阅。合格快照批写 `$DSH_HOME/invest/cache/datasets.sqlite`，冷启动按版本恢复并标旧，control 和 journal 不写。诊断 GET 不经过这条订阅链。不另建同义 SQLite 或按用户保存公开行情。敏感信息不得进入共享快照、错误、日志或遥测。

## AI 动作和写入

只有用户轨迹需要时才加。参考[世界动作](../../../../apps/dsh-invest-app-world/src/host/actions.ts)。独立注入 `investActions` 并注册，写清名称、side、class、幂等性、超时和参数，`run` 再验证业务值。展示动作可由 `reveal(result)` 返回与前端注册一致的 `{kind, params}`。缺动作服务时导航仍可用。数据订阅和展示动作保持只读。涉及写操作先找已有命令、授权、工作区文件和冲突处理，不把用户数据当缓存，不新接退役的 `storageDomain`。
