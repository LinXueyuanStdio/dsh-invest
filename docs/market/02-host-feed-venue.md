# 02 · 数据层：新增一个 `Venue`（HostFeed）

> 目标：让新市场通过 **宿主唯一一条行情路径** 返回 K 线，供图表、自选、详情、
> 指标和 e2e 使用。
>
> 代码入口：`packages/dsh-invest/src/host/feed/venues.ts`；消费方：
> `host/feed/index.ts`、`host/feed/route.ts`、`host/watchlist/feed-quotes.ts`。

## 1. 先写契约，不写 fetch

```ts
// host/feed/venues.ts
export interface Venue {
  id: string;                    // venue id，路由 :venue / 自选 venue 段
  provider: string;              // Vela provider 名；通常与 id 相同，testnet 除外
  timeframes: readonly string[]; // Vela 规范：分钟数字符串 + D/W/M
  maxLimit: number;              // 单次上游根数上限（<= 路由 MAX_LIMIT）
  notCoveredStatus: readonly number[]; // 哪些 HTTP 状态代表“上游没这个标的”
  request(query: VenueQuery): { url: string; init?: VenueInit };
  parse(payload: unknown): FeedBar[];
}
```

`Venue` 只做两件纯函数：**拼请求**、**解析响应**。不要在这里做：

- 参数校验（`HostFeed` 已校验 `limit/timeframe`）
- 缓存、单飞、重试（`HostFeed` 的职责）
- 代理、超时、鉴权存储（`createFetchJsonForProxy` / 未来凭据服务）
- UI 文案、资产类别、自选分组（客户端/共享模型）

`FeedBar`：

```ts
{ time: epochMs, open, high, low, close, volume?, quoteVolume? }
```

`quoteVolume` 是计价货币成交额；有原生字段就用（如 Binance 第 8 列），没有再用
`volume × price` 近似，并且只在调用方允许“近似”时使用。

## 2. 一个最小工厂（以 Kraken 为例，伪代码）

> 示例只展示**形状**；真实端点/参数/字段必须先按上游文档核对，不能凭记忆上线。
> 完整的 Kraken 示例见 [`09-cookbook-add-kraken.md`](./09-cookbook-add-kraken.md)。

```ts
const KRAKEN_INTERVALS: Record<string, number> = {
  '1': 1, '5': 5, '15': 15, '30': 30, '60': 60, '240': 240, D: 1440,
};

export function krakenVenue(baseUrl: string): Venue {
  return {
    id: 'kraken',
    provider: 'kraken',
    timeframes: Object.keys(KRAKEN_INTERVALS),
    maxLimit: 720,
    notCoveredStatus: [404],
    request(query) {
      const params = new URLSearchParams({
        pair: query.ticker,                    // 需要一套 ticker 映射；见 03
        interval: String(KRAKEN_INTERVALS[query.timeframe] ?? 1),
        since: String(Math.floor(query.from / 1000)),
      });
      return { url: `${baseUrl}/0/public/OHLC?${params}` };
    },
    parse(payload) {
      const result = (payload as { result?: Record<string, unknown> }).result;
      if (result === undefined) throw new Error('Kraken 响应缺少 result');
      const rows = Object.entries(result)
        .find(([key, value]) => key !== 'last' && Array.isArray(value))?.[1];
      if (!Array.isArray(rows)) throw new Error('Kraken 响应缺少 K 线数组');
      return normalizeBars(rows.map((row, index) => {
        if (!Array.isArray(row)) throw new Error(`Kraken 第 ${index} 行不是数组`);
        const where = `Kraken 第 ${index} 行`;
        return {
          time: numberOf(row[0], `${where}的 time`) * 1000, // 上游若是秒，这里转 ms
          open: numberOf(row[1], `${where}的 open`),
          high: numberOf(row[2], `${where}的 high`),
          low: numberOf(row[3], `${where}的 low`),
          close: numberOf(row[4], `${where}的 close`),
          volume: numberOf(row[6], `${where}的 volume`),
          // 有 quote 成交额字段就填 quoteVolume；没有就留空，由调用方决定是否近似
        };
      }));
    },
  };
}
```

注意：

- `normalizeBars` 会按时间升序、同一时间留最后一条；上游乱序/重复必须交给它。
- 时间单位如果上游是秒，必须在 `parse` 里乘 1000；不要在 UI 里猜。
- `limit` 是请求参数，但上游可能返回少于/多于 limit；`HostFeed` 会再夹紧。
- 不要在 `parse` 里把 `undefined` 变成 0；`numberOf` 会抛，让错误变成
  `upstream-error`，而不是画一根 0 价格。
- 如果上游不返回 `quoteVolume`，不要伪造；自选的 `amount` 会按 fallback 规则处理。

## 3. 注册到设置与 venue 表

### 3.1 `shared/settings.ts`

增加 `BUILTIN_PROVIDERS` 预设：

```ts
{
  id: 'kraken',
  label: 'Kraken',
  baseUrl: 'https://api.kraken.com',
}
```

规则：

- `id` 同时是 provider id、venue 与标的里的 provider 段。
- `label` 是设置页展示名；双语目前用同一个 label，可为未来 i18n 留位。
- `baseUrl` 只放 origin（路径由 venue 拼）。必须是 http(s)。
- 顺序即设置页顺序，**不再隐含「默认源」**：端点由标的自己携带，没有全局「当前源」。

### 3.2 `host/feed/venues.ts`

```ts
const BUILTIN_FACTORIES: Record<string, (baseUrl: string) => Venue> = {
  binance: binanceVenue,
  'binance-testnet': binanceTestnetVenue,
  coinbase: coinbaseVenue,
  hyperliquid: hyperliquidVenue,
  kraken: krakenVenue,
};

export const VENUES: readonly Venue[] = [
  binanceVenue('https://data-api.binance.vision'),
  binanceTestnetVenue('https://testnet.binance.vision'),
  coinbaseVenue('https://api.exchange.coinbase.com'),
  hyperliquidVenue('https://api.hyperliquid.xyz'),
  krakenVenue('https://api.kraken.com'),
];
```

`VENUES` 表给测试/默认值用；`createVenues(settings)` 从**启用**的 `builtins` 构造。
不要把新市场硬编码到 `HostFeed` 的 switch 里。

### 3.3 `createVenues` / 设置

`createVenues` 会：

1. 遍历 `settings.builtins`，只保留 `enabled`；
2. 用 `BUILTIN_FACTORIES[id](baseUrl)` 造 Venue；
3. 追加启用的 `custom` 通用 HTTP 源。

所以新增内置源**不需要改 `createVenues`**，但要保证：
- `BUILTIN_FACTORIES[id]` 存在，否则运行时会 `!` 崩溃（测试会抓）；
- 禁用后从路由消失；
- 设置里 `baseUrl` 可覆盖，只换 origin，不换路径。

## 4. HostFeed 的不变量（不能绕过）

文件：`host/feed/index.ts`

1. **失败不进缓存**：一次 429/5xx 不能被固化。唯一的例外是 `upstream-error` 的
   5 秒负缓存（`negativeTtlMs`）：同一窗口在 5 秒内复用同一个错误、不重跑取数链，
   防的是 5 秒一轮的调用方把一次失败重放成一片请求。
2. **同 key 并发只打一次上游**：单飞。
3. **缓存键不含窗口，但值记住生效窗口**：按周期取整。
4. **错误是 `FeedError`**：`not-covered/rate-limited/upstream-error/bad-args`。

如果你发现自己想“直接 fetch 一下新市场会更快”，说明你在制造第二条行情路径。
正确做法是让 `Venue` 接入 `HostFeed`。

## 5. 路由契约

`GET /dsh-invest/data/:venue/bars`

查询参数（`host/feed/route.ts`）：

| 参数 | 必填 | 规则 |
|---|---|---|
| `ticker` | 是 | 交易所原始 ticker；大小写按上游 |
| `timeframe` | 是 | Vela 规范；必须在 `venue.timeframes` 内 |
| `from` / `to` | 否 | epoch ms；半开窗口，按周期取整 |
| `limit` | 否 | 1..5000；再按 `venue.maxLimit` 夹紧 |

响应：

```json
{ "bars": [{ "time": 0, "open": 0, "high": 0, "low": 0, "close": 0, "volume": 0 }], "asOf": 0 }
```

错误：`not-covered` → 404；`bad-args` → 400；`rate-limited` → 429；其余 502。
`cache-control: no-store`；新鲜度由 `asOf` 表达。

## 6. 自选行情复用的隐含要求

`host/watchlist/feed-quotes.ts` 用同一个 `HostFeed` 读：

- **1 分钟线**（最后一次价格/分时）
- **日线**（今日 OHLC/volume、D-1 前收、`quoteVolume`）

因此新 venue 必须至少支持：

- `timeframe === '1'`（如果市场没有 1 分钟线：`timeframes` 不要声明，或让自选
  明确显示 stale/—；不要在 `parse` 里伪造）
- `timeframe === 'D'`
- 能返回今日与 D-1 两根日线（自选会请求显式窗口 `[today-DAY, today+DAY]`，
  `limit:3`）；如果上游窗口语义不同，必须在 `request` 里正确转换。

如果新市场是股票/期货，日线还涉及交易日历/复权/结算价——先读
[`01-domain-model.md`](./01-domain-model.md) 的“市场规则”与
[`05-trading-execution.md`](./05-trading-execution.md)。

## 7. 测试（必须跟着改）

新增一个内置 venue 会让“精确列表”测试变红，这是**预期**，不要用跳过测试解决。

| 测试 | 要加什么 |
|---|---|
| `tests/host/feed/feed.spec.ts` | `venue.request` 的 URL/参数；`venue.parse` 的正常/乱序/重复/缺列/非数/秒转毫秒 |
| `tests/host/feed/generic.spec.ts` | `createVenues(DEFAULT_SETTINGS)` 的 **exact id 列表**；禁用后消失；baseUrl 覆盖 |
| `tests/host/feed/route.spec.ts` | 新 venue 的 404/400/429/502 映射（如果路由测试按表驱动，补一行） |
| `tests/host/watchlist/feed-quotes.spec.ts` | 1m/D 读取、D-1 前收、quoteVolume/amount、stale |
| `tests/shared/settings.spec.ts` | `BUILTIN_PROVIDERS` 默认数量/顺序/启用；normalize 对缺字段退回预设 |
| e2e | 真实 provider 的 bar 加载（见 07） |

测试数据可以用 fixture；**产品路径不能 mock**。真实 e2e 需要新市场可访问
（网络/地域/许可）。若 CI 无法访问，明确标记为“手动验证”，不要伪造本地行情服务。

## 8. 数据层验收清单

- [ ] `Venue` 的 6 个字段齐全；`id/provider` 关系写清
- [ ] `timeframes` 只声明真实支持的；不要“接受任何周期再 400”
- [ ] `maxLimit` 与上游限制一致；路由上限另算
- [ ] `notCoveredStatus` 准确；未知 symbol 不应被当成 5xx
- [ ] `request` 只用 `baseUrl` + 纯参数；无全局 fetch/无凭据
- [ ] `parse` 统一 epoch ms；数值用 `numberOf`；缺列抛错不补 0
- [ ] `quoteVolume` 有则传，无则留空
- [ ] `BUILTIN_PROVIDERS` / `BUILTIN_FACTORIES` / `VENUES` / `createVenues` 一致
- [ ] 测试 exact 列表已更新；没有 `skip`
- [ ] `pnpm --filter dsh-invest run check:all` 绿
