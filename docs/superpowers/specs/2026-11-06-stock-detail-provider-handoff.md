# 标的详情：provider 扩展交接单

> 日期：2026-11-06 · 读者：接手某个市场的子 agent
> 主设计：[2026-11-06-stock-detail-panel-design.md](./2026-11-06-stock-detail-panel-design.md)
> 你可以只读这一份就开始干活；需要完整理由时再翻主设计。

## 0 · 你要做的事

在**一个 provider 包**里实现 `DetailProvider`，让「标的详情」面板的
`资讯 / 简况 / 盘口` 在某个市场从 `not-covered` 变成有数据。

**不改核心、不改面板、不改路由、不改 `src/shared/detail.ts` 的类型。**
如果你觉得必须改契约，先停下来写清「缺哪个字段、为什么现有字段表达不了」，
不要直接改。

## 1 · 契约（已经存在）

```ts
export interface DetailProvider {
  readonly id: string;                 // '<plugin>:<local>'，例 'longbridge:stock'
  readonly label: LocalizedText;       // { zh, en }
  readonly priority?: number;          // 小的先；缺省 100
  accepts(query: { venue: string; ticker: string }): boolean;
  news?(query: DetailQuery, ports: DetailPorts): Promise<DetailResult<NewsFeed>>;
  profile?(query: DetailQuery, ports: DetailPorts): Promise<DetailResult<ProfileDocument>>;
  depth?(query: DetailQuery, ports: DetailPorts): Promise<DetailResult<DepthSnapshot>>;
}
```

- `query.venue` 是图表标的冒号前的小写段（`tencent` / `binance` / `longbridge`）；
  `query.ticker` 是冒号后的原文（`600519` / `BTCUSDT` / `700.HK`）。
- `ports.fetchJson(url, init)` 是**唯一**出站面（代理/并发闸/退避/计量都在里面）。
  不许 `fetch`、不许 import SDK 的网络层。
- 返回结果对象，不抛错表达「没有这个标的」：
  - `{ ok: true, data, asOf, stale? }`
  - `{ ok: false, code, message, retryable? }`
  - `code`：`not-covered | rate-limited | upstream-error | bad-args | unavailable`
- `asOf` 是数据点时间（行情时间/新闻时间），不是取数时间；核心会给 `fetchedAt`。
- `DepthSnapshot.timezone` 是行情时钟的 IANA 时区（`Asia/Shanghai` /
  `America/New_York`）；面板按它显示时间。
- 涨跌色**不要**在 provider 里给；面板从 Vela 当前 `upColor/downColor` 读。

## 2 · 注册（三种写法之一，别自创）

在 `src/shared/register.ts` 里加一个和 `investSources` 同形的动态注入：

```ts
ctx.inject(['investDetails'], (injected) => {
  const registry = injected.get('investDetails');
  if (!isRegistry(registry)) return;         // 形状不符只告警
  return registry.register(provider);        // 包在 ctx.effect 里
});
```

三条纪律：

1. 每个服务单独 `ctx.inject`；
2. 服务缺席/形状不符只 `console.warn`，不要抛；
3. 注册必须在 `ctx.effect` 里，卸载时撤销。

## 3 · 市场矩阵与候选源

> 候选端点只是**线索**；写代码前先用 curl/测试确认真实形状。
> 本文不把未核实的端点当事实。

| 市场 | 包 | 建议 section | 候选源 / 备注 |
|---|---|---|---|
| 沪深 A 股 | `dsh-invest-provider-tencent-finance` | `depth` | ✅ 已做：腾讯五档 |
| 沪深 A 股 | `dsh-invest-provider-eastmoney` | `news` / `profile` | ✅ 已做：东财新闻 + F10 |
| 场内 ETF | `dsh-invest-provider-eastmoney` / `sse` / `szse` | `depth` / `profile` | ETF 的「简况」是基金资料（跟踪指数、费率、规模、折溢价），不是公司 F10；用 fund profile，别套 `CompanySurvey` |
| 港股 / 美股 | `dsh-invest-provider-longbridge` | `depth` / `news` / `profile` | 现有 executor 已用 `/quote/quotes`；OpenAPI 的 depth/news/profile 端点先核实；美股 profile 也可走 FMP |
| 美股 | `dsh-invest-provider-fmp` | `profile` / `news` | FMP profile/news 需 API Key；值走宿主凭据缝，不写进代码/配置 |
| 加密 | `dsh-invest-provider-binance` | `depth` | REST `depth` 或 WS `depth20`；币种「简况」是资料，不要伪造公司信息 |
| 加密长尾 | `dsh-invest-provider-ccxt` | `depth` | `fetchOrderBook` / `fetchTicker`；按交易所限速 |
| 指数 / 期货 / 期权 | 对应 provider | `depth` / `profile` | profile 是合约规格/指数资料，不是 F10 |

**没有新闻源的市场不要硬造 `news`**：面板会显示空态，这是正确答案。

## 4 · 一个 provider 的最小骨架

```ts
import type {
  DetailPorts, DetailProvider, DetailQuery, DetailResult, DepthSnapshot,
} from 'dsh-invest';

export function myDetailProvider(): DetailProvider {
  return {
    id: 'myplugin:stock',
    label: { zh: '我的行情', en: 'My feed' },
    priority: 100,
    accepts: ({ venue, ticker }) =>
      venue === 'myplugin' && /^[A-Z0-9.]{1,32}$/.test(ticker),
    async depth(query: DetailQuery, ports: DetailPorts): Promise<DetailResult<DepthSnapshot>> {
      try {
        const { status, body } = await ports.fetchJson(urlOf(query.ticker));
        if (status === 404) {
          return { ok: false, code: 'not-covered', message: '这个源没有这只标的。' };
        }
        if (status === 429) {
          return { ok: false, code: 'rate-limited', message: '上游限速，请稍后重试。', retryable: true };
        }
        if (status < 200 || status >= 300) {
          return { ok: false, code: 'upstream-error', message: `上游 HTTP ${status}。`, retryable: true };
        }
        const data = parse(body);              // 你的字段映射
        if (data == null) {
          return { ok: false, code: 'upstream-error', message: '上游响应不认识。', retryable: true };
        }
        return { ok: true, data, asOf: data.asOf };
      } catch (error) {
        return {
          ok: false,
          code: 'upstream-error',
          message: error instanceof Error ? error.message : String(error),
          retryable: true,
        };
      }
    },
  };
}
```

## 5 · 测试与验收

- `tests/detail.spec.ts`：用固定 JSON 夹具钉住映射；**不碰网络**。
- 覆盖三条路径：成功、`not-covered`、上游失败。
- `accepts()` 至少一正一反。
- 不新增依赖；不 import 核心的值（只 `import type`）。
- 命令：
  ```bash
  pnpm --filter <package> run typecheck
  pnpm --filter <package> exec vitest run tests/detail.spec.ts
  pnpm --filter <package> run check:all
  ```
- 交付时在包 README / CHANGELOG 写清：本包提供哪些 section、哪些标的段、
  哪些**不**提供。

## 6 · 不要做的事

- 不要在核心里加 `if (venue === ...)`。
- 不要把上游原始 JSON 直接塞进 `ProfileDocument`。
- 不要为没有深度的标的编五档；返回 `not-covered` 或空数组 + `note`。
- 不要让一个 section 的失败拖垮另外两个。
- 不要把凭据写进代码/配置；走宿主凭据缝。
- 不要改 `src/shared/detail.ts` 的类型来绕过映射；先提出契约问题。

## 7 · E2E（每个市场一条点击故事）

provider 的字段映射由 `tests/detail.spec.ts` 钉住；但「面板真的在真实 DSH 里显示
这个市场的数据」要在 e2e 里点出来。最小要求：

- 在 `e2e/stock_detail/` 里加一条 story（或在该 provider 自己的 e2e 目录里加），
  用 `page.route` 注入该市场的固定响应，断言对应 tab 从 `not-covered` 变成 ready；
- 至少一张关键帧：面板在右侧、tab 在标题位置、内容是该市场的数据；
- 不绑具体价格/标题；用 `data-testid`（见主设计 §12.3）与 `data-venue`/`data-ticker`；
- 真实公网烟测另开一条，`DSH_E2E_REAL_*=1` 才跑，网络/风控失败 skip 并写原因。

如果该市场没有某个 section（例如加密没有公司 F10），**不要**为了 e2e 编一个；
让 tab 显示空态，并把它写进该 provider 的 README「不提供」清单。
