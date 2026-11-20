# 07 · dataset（榜单 / 资金流 / 任意 JSON）

dataset 是**与 venue 平级**的第二条注册面：一份命名、参数化的 JSON 数据。
它没有 venue / symbol / timeframe 轴，所以**不要**拿 venue 硬套。

先例：`ths`（热榜/北向/涨停揭秘）、`sina`（全球行情快照）、`eastmoney`（发现页三张榜）。

## 1 · 一份 dataset

```ts
import type { DatasetProvider } from 'dsh-invest';

export const hotList: DatasetProvider = {
  id: 'acme:hot-list',                 // <plugin>:<local>，两段都小写
  plugin: 'dsh-invest-provider-acme',  // 可选：插件页状态表按它归属
  title: { zh: '热度榜', en: 'Hot list' },
  description: { zh: '按成交额排序', en: 'Ranked by turnover' },
  params: { /* ActionArgsSchema，给 agent 与文档用；核心不解释 */ },
  async read(ctx) {
    const { status, body } = await ctx.port.fetchJson('https://api.example.com/hot');
    if (status === 429) throw new Error('rate-limited');
    if (status !== 200) throw new Error(`HTTP ${status}`);
    return { rows: body };              // 任何 JSON 可序列化的载荷
  },
  classifyError(error) { return /rate-limited/.test(String(error)) ? 'rate-limited' : 'upstream-error'; },
};
```

核心在返回后盖 `asOf`，**你不用自己塞**（`packages/dsh-invest/src/shared/invest/dataset.ts:89`）。

**参数名用用户/agent 会写的词，不要用上游字段名**：标的叫 `ticker`（先例
`integrations/dsh-invest-provider-lixinger/src/host/company-dividend.ts:38`、
`dsh-invest-provider-fmp/src/host/datasets.ts:130`、`dsh-invest-provider-eastmoney/src/host/datasets.ts:1956`），
日期叫 `date` / `startDate`，行数叫 `limit`。上游的 `ts_code` 这类可以当**别名**收，
但主名必须是前者 —— 参数名是调用方（agent、CLI、卡片）唯一看得见的接口。

## 2 · 注册与身份

```ts
ctx.effect(() => ctx.invest.provideDatasets([hotList]), 'acme:datasets');
```

- `id` 匹配 `/^[a-z0-9][a-z0-9._-]*:[a-z0-9][a-z0-9._-]*$/`（`shared/invest/dataset.ts:34`）。
  参数是身份的一部分：`(id, canonicalParams, workspace)`。
- 同 id 再注册抛错；disposer 只撤自己的（`host/invest/datasets/registry.ts:126-140`）。
- **与 venue 分开注册**：用一个独立的 `ctx.effect`，这样一块坏了另一块还在
  （`integrations/dsh-invest-provider-eastmoney/src/index.ts:186-191` 的做法）。
- **带上 `plugin` 归属**：`/provider-status` 用它把 dataset 归到包，没有 venue 的
  源（sina / ths / viben）才能在状态表里出现。可以在工厂里写，也可以在注册边界统一
  `map((provider) => ({ ...provider, plugin: PLUGIN_NAME }))`（这四家就是这么做的）。

## 3 · 五条硬规则

| 规则 | 数值 / 行为 | 出处 |
|---|---|---|
| 轮询地板 | `max(5000, minIntervalMs ?? 5000)` ms | `packages/dsh-invest/src/shared/invest/dataset.ts:17,101-103` |
| 控制数据 | `control: true` → 地板 0、不读缓存（布局这类） | `packages/dsh-invest/src/shared/invest/dataset.ts:99` |
| 参数上限 | 规范化后 2 KB；**超限是拒绝，不是截断** | `packages/dsh-invest/src/shared/invest/dataset.ts:20` |
| 载荷上限 | 512 KB（可用 `maxBytes` 调）；超限失败，不静默丢字段 | `packages/dsh-invest/src/shared/invest/dataset.ts:23` |
| 读缓存 | `max(5000, cacheTtlMs ?? 5000)` | `packages/dsh-invest/src/shared/invest/dataset.ts:102-103` |

另外两条来自真实实现：

- **被限流时给 `rate-limited`，不是 `upstream-error`** —— 界面据此显示「稍后重试」而不是
  「源坏了」（`integrations/dsh-invest-provider-eastmoney/src/host/datasets.ts:8-15`）。
- **一份 dataset = 一次完整载荷**。不要设计成「分页」：参数变了就是另一份身份，
  会各拉一次上游。

## 4 · 订阅（上游自己推的时候）

```ts
subscribe(ctx, emit) {
  const timer = setInterval(() => void tick(emit), ctx.minIntervalMs); // 已取过地板
  const stop = () => clearInterval(timer);
  ctx.signal.addEventListener('abort', stop);
  return { stop };
}
```

- `ctx.minIntervalMs` **已经取过地板**，别再自己取一次（那等于把核心的地板策略抄了第二份）。
- `ctx.signal` 在退订/卸载时 abort；你的上游请求要响应它。
- 不实现 `subscribe` 也能用：宿主按地板轮询，页面看到的仍是同一条 WS。
- 没有 `read` 的 dataset 不存在 —— `read` 必选。

## 5 · 浏览器侧

页面**不读** dataset，只**订阅**（`packages/dsh-invest/src/client/data-api.ts:31-54`）：

```ts
if (!invest.features.includes('datasets')) return;      // 旧宿主少一个功能，不是崩
const off = invest.data?.subscribe('acme:hot-list', { market: 'cn' }, onData, onError, onStatus);
```

- `subscribe` / `refresh` / `peek` / `status`；退订幂等。
- `peek` 只在 `lastTtlMs` 内有效 —— 页面切回来时先用它画，再等新帧。
- 帧上 **`stale?: true`** 表示「上游没刷新成功，这是旧数据」。
  **不许把旧的说成新的**：卡片要么显示「更新于 …」，要么把它标灰。
- host 与 client 的 feature 表里都有一个叫 `datasets` 的字符串，**语义不同**
  （host = 注册表，client = 只推送的订阅面）。别用一个 `includes` 同时判两件事。

## 6 · HTTP 面

`GET /dsh-invest/datasets` 列目录；`GET /dsh-invest/datasets/:id?params=…` 读一份
（`packages/dsh-invest/src/index.ts:2110,2287-2288`）。都是 loopback 只读路由，
给 CLI 与自检用；页面走 WS。`/health` 里的 `datasets` 是它们的目录投影。

## 7 · 什么时候**不该**用 dataset

- 有 symbol 与 K 线 → 那是 venue（[`03`](./03-venue.md)）。
- 要出现在图表标的选择器里 → `catalog`。
- 「一只标的的详情」 → `detail`（[`05`](./05-detail-snapshot-stream.md)）。
- 「自选某几行的报价」 → `snapshot` 或 `investWatchlists.registerQuoteSource`，
  不要为每只标的开一份 dataset。
