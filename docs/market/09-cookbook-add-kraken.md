# 09 · Cookbook：新增 Kraken 现货（路线 A 完整示例）

> 这是一个**可照着做**的示例，不是已实现的承诺。Kraken 的端点/字段/错误语义在
> 上线前必须对照其官方 API 文档核对；本文标了“需核实”的地方不要跳过。
>
> 示例目标：只接行情/图表/自选，不做交易。

## 1. 设计决定（先写下来）

| 项 | 取值 | 说明 |
|---|---|---|
| venue id | `kraken` | 小写，可做 URL/venue 段 |
| provider | `kraken` | Vela provider 名；图表 `KRAKEN.HOST:TICKER` |
| baseUrl | `https://api.kraken.com` | 只放 origin |
| asset class | `crypto` | 当前 provider 只有 crypto |
| market type | `spot` | 非 perp |
| quote currency | `USD`/`USDT`（按 pair） | 展示的 `$` 只在 USD 计价时成立 |
| timeframes | `1/5/15/30/60/240/D/W` | 必须与 Kraken 的 interval 对齐；需核实 |
| maxLimit | 720（示例） | 需核实单次 OHLC 上限 |
| notCoveredStatus | `[404]`（示例） | 另见 §5 的 200+error 问题 |
| 凭据 | none | 公开 OHLC |
| freshness | realtime/delayed | 需按官方说明标注；不要写 realtime 除非确认 |

## 2. ticker 映射（最容易错）

Kraken 的代码与 Binance/Coinbase 不同：

- 常见 `BTC` → `XBT`；
- 交易对写法可能是 `XBTUSD` / `XBTUSDT`（需核实）；
- 返回的 result key 可能是 `XXBTZUSD`（内部资产名），不是请求的 pair。

建议：

1. 在 `client/components/chart-page.tsx` 的 `tickerForProvider` 里做**展示层映射**：
   `BTC` → `XBT`，`ETH` → `ETH`，再拼 quote。
2. 在 `Venue.request` 里只接受**已经映射后的 ticker**；不要在 provider 里再猜一次。
3. 在 `Venue.parse` 里取 result 的第一个非 `last` 数组，不依赖 key 名
   （因为 `XXBTZUSD` 与请求的 `XBTUSD` 可能不同）。

```ts
const KRAKEN_BASE: Record<string, string> = { BTC: 'XBT', DOGE: 'XDG' };

export function krakenPair(base: string, quote: string): string {
  return `${KRAKEN_BASE[base.toUpperCase()] ?? base.toUpperCase()}${quote.toUpperCase()}`;
}
```

## 3. Venue 骨架

```ts
import { normalizeBars, numberOf, type Venue } from './venues.ts';

const KRAKEN_INTERVALS: Record<string, number> = {
  '1': 1, '5': 5, '15': 15, '30': 30, '60': 60, '240': 240, D: 1440, W: 10080,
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
        pair: query.ticker,
        interval: String(KRAKEN_INTERVALS[query.timeframe] ?? 1),
        since: String(Math.floor(query.from / 1000)),
      });
      return { url: `${baseUrl}/0/public/OHLC?${params.toString()}` };
    },
    parse(payload) {
      const body = payload as {
        error?: unknown;
        result?: Record<string, unknown>;
      };
      if (Array.isArray(body.error) && body.error.length > 0) {
        // 见 §5：当前 HostFeed 会把这里的 throw 折成 upstream-error。
        throw new Error(`Kraken: ${body.error.map(String).join('; ')}`);
      }
      const result = body.result;
      if (result === undefined) throw new Error('Kraken 响应缺少 result');
      const rows = Object.entries(result)
        .find(([key, value]) => key !== 'last' && Array.isArray(value))?.[1];
      if (!Array.isArray(rows)) throw new Error('Kraken 响应缺少 K 线数组');
      return normalizeBars(rows.map((row, index) => {
        if (!Array.isArray(row)) throw new Error(`Kraken 第 ${index} 行不是数组`);
        const where = `Kraken 第 ${index} 行`;
        return {
          time: numberOf(row[0], `${where}的 time`) * 1000, // 秒 → 毫秒
          open: numberOf(row[1], `${where}的 open`),
          high: numberOf(row[2], `${where}的 high`),
          low: numberOf(row[3], `${where}的 low`),
          close: numberOf(row[4], `${where}的 close`),
          volume: numberOf(row[6], `${where}的 volume`),
          // 第 5 列是 vwap；如果它是计价货币成交额，确认后再填 quoteVolume
        };
      }));
    },
  };
}
```

**注意**：Kraken 的 OHLC 响应是 `result.<pair>` 数组；`last` 是游标，不是 bar。
不要把 `last` 当 bar 解析。

## 4. 注册

### 4.1 `shared/settings.ts`

```ts
{
  id: 'kraken',
  label: 'Kraken',
  baseUrl: 'https://api.kraken.com',
}
```

### 4.2 `host/feed/venues.ts`

- `BUILTIN_FACTORIES` 加 `kraken: krakenVenue`
- `VENUES` 加 `krakenVenue('https://api.kraken.com')`
- 确保 `createVenues(DEFAULT_SETTINGS)` 的 exact 列表测试更新。

### 4.3 图表

`vela-controller.ts`：

- `HostVenue` 加 `'kraken'`
- `hostProviders` 加 `kraken: hostProviderFor('kraken')`
- `createVelaProviders` 加 `'kraken.host': () => hostProviders.kraken`

`chart-page.tsx`：

- `tickerForProvider` 加 `kraken` 分支（用 §2 的映射）。
- 不要改默认文档。

### 4.4 自选

- `parseInstrument('kraken:XBTUSD', ...)` 应得到 `{ venue:'kraken', ticker:'XBTUSD' }`。
- `feed-quotes` 的 1m/D 读取要能工作；若 Kraken 没有 1m，重新评估 `timeframes` 与
  stale 展示，不要伪造分时。
- `grouping.ts`：
  - 如果归类 crypto，加 `kraken` 到 `CRYPTO_VENUES`；
  - `marketOf` 仍是 spot；
  - `add-symbol-dialog` 的目录/venue 映射要加 Kraken；如果不做目录，至少支持
    手动输入 `kraken:XBTUSD`。
- 筛选菜单的交易所列表从 document 动态生成，新 venue 自动出现；资产类别需要正确。

## 5. 已知契约缺口（必须做决定）

### 5.1 Kraken 可能用 HTTP 200 + `error: []` 表示“没有这个 pair”

当前 `HostFeed` 只按 HTTP 状态判断 `not-covered`；`parse` 抛错会被折成
`upstream-error`（502）。因此：

- 方案 A（不推荐）：接受“未知 pair 显示 502”，文档标注限制；
- 方案 B（推荐）：给 `Venue` 增加 `classify(payload): 'not-covered' | undefined`
  或允许 `parse` 抛 `FeedError('not-covered')` 且 HostFeed 原样保留 code；
  这是核心改动，需要测试；不要在 provider 里自己返回 404。
- 不要在 `parse` 里返回空数组伪装“无数据”。

### 5.2 交易时段/时区

Kraken crypto 是 7×24，通常不需要 session；如果未来接股票/期货，先读
[`01-domain-model.md`](./01-domain-model.md) §3，不要把这个示例直接套过去。

### 5.3 计价币种

`$` 只对 USD/USDT 计价成立；如果 Kraken pair 是 EUR，表格的 `$` 会错。
要么限制只接 USD 对，要么给 quote 加币种字段并改格式化（跨文档改动）。

## 6. 测试清单（示例）

```text
tests/host/feed/feed.spec.ts
  kraken.request: pair/interval/since 编码
  kraken.parse: 正常、last 忽略、秒→ms、乱序、重复、缺列、error[]
tests/host/feed/generic.spec.ts
  createVenues(DEFAULT_SETTINGS) exact list 含 kraken
  baseUrl 覆盖
tests/shared/settings.spec.ts
  默认包含 kraken、启用、顺序
tests/client/chart/mount.spec.tsx
  createVelaProviders 含 kraken.host
  tickerForProvider('BTC','kraken',...) === 'XBTUSD'
tests/host/watchlist/feed-quotes.spec.ts
  kraken:XBTUSD 1m/D/prevClose/stale
e2e/watchlist/10-kraken.spec.ts
  加入 kraken:XBTUSD → 有价 → 点行切图
```

## 7. 验收

```bash
pnpm --filter dsh-invest run check:all
pnpm --filter dsh-invest-watchlist run check:all
DSH_E2E_PATH=e2e/watchlist/10-kraken.spec.ts pnpm run e2e:run
```

截图：设置里的 Kraken 行、自选表、Kraken 图表、失败态。真实 provider 不可达时
报告“手动验证”，不要 mock。
