# dsh-invest-provider-tencent

把**腾讯 A 股 / 指数公开 K 线**注册进核心 `dsh-invest` 的 `investSources` 服务。

装上它，核心就多一个 venue `tencent`：

```text
图表:  TENCENT.HOST:600519       (或 TENCENT.HOST:sh600519)
自选:  tencent:600519
```

卸掉它，图表里就没有 `TENCENT.HOST`，自选里 `tencent:600519` 只会得到一条明确的
失败说明 —— 不会留下一个永远空白的价。

## 安装

```bash
pnpm add dsh-invest-provider-tencent
```

然后把下面的 patch 插进 profile（包内 `cordis.patch.yml` 就是它，`dsh.bundle.patch`
已声明）：

```yaml
- insert:
    - id: dsh-invest-provider-tencent
      name: dsh-invest-provider-tencent
```

本包只有 **host** 半：不带浏览器界面，不注册 tab，也不需要 React。

## 契约

```ts
interface Venue {
  id: 'tencent';
  provider: 'tencent';
  timeframes: ['1', '5', '15', '30', '60', 'D', 'W', 'M'];
  maxLimit: 320;
  accepts(ticker): boolean;
  request(query): { url: string };
  parse(payload): FeedBar[];
}
```

插件通过核心的 `investSources` 注册表登记它：

```ts
ctx.inject(['investSources'], (injected) => {
  const registry = injected.get('investSources');
  ctx.effect(() => registry.register(source), 'tencent:host');
});
```

`dsh-invest` 只在 `peerDependencies`——**绝不**进 `dependencies`，否则 profile 里会装出
第二份核心（两份注册表、两套状态）。

## 标的写法

| 输入 | 归一化 | 说明 |
|---|---|---|
| `sh600519` / `SH600519` | `sh600519` | 显式前缀优先 |
| `600519` | `sh600519` | `6` / `9` 开头 → 上交所 |
| `000001` | `sz000001` | `0` / `3` 开头 → 深交所（**平安银行**） |
| `430047` | `bj430047` | `4` / `8` 开头 → 北交所 |
| `sh000001` | `sh000001` | 显式前缀 → **上证指数**（与 `000001` 不同） |
| `BTCUSDT` | 拒绝 | 不是 6 位 A 股代码，路由回 `not-covered` |

`000001` 永远不会被猜成上证指数：指数的代码必须写全 `sh000001`。

## 数据事实（2026-10-20 实测）

- **日 / 周 / 月**：`https://ifzq.gtimg.cn/appstock/app/fqkline/get`，前复权（`qfq`）。
  行序是 `[date, open, close, high, low, volume]`——**不是 OHLC 顺序**。
- **分钟**：`https://ifzq.gtimg.cn/appstock/app/kline/mkline`，支持 `m1/m5/m15/m30/m60`。
  只返回**最近 N 根**，没有 `from/to`：分钟图不承诺历史窗口。
- **没有 4 小时**：腾讯只有上面八档，所以图表周期选择器里没有 `4 小时`。
- **日线时间戳是 UTC 日界**：`2026-10-20` 的日线记作 `2026-10-20T00:00:00Z`。
  这是为了让自选的「今天有没有日线」判断在 A 股非 24/7 的交易日历下仍然成立；
  图上的日期不变。
- **成交量单位是手**（上游原样），没有乘 100 换成股；日/周/月额外带
  `quoteVolume = volume × 100 × close`，让自选的「成交额」不差 100 倍（近似值，
  不是逐笔均价）。
- 上游数字全是**字符串**；解析接受非空数字字符串，空串 / `"-"` / 缺列抛错。

## 已知限制

- 这是**借用的公开端点**：没有 SLA，不保证实时，也不保证腾讯不改形状。上游 429
  由核心折成 `rate-limited`。
- 不做逐笔、盘口、分时均价、财务、板块、资金流。
- 不做 A 股交易日历 / 集合竞价 / 半日市模型；非交易日显示最后一根日线，自选标 stale。
- 不做交易通道。腾讯没有 A 股交易 API。
- 不做自选目录搜索；A 股标的靠手动输入或 TradingView 导入（`SSE:600519`）加入。

## 开发

```bash
pnpm --filter dsh-invest-provider-tencent test        # vitest，import src/**
pnpm --filter dsh-invest-provider-tencent build       # lib/index.js
pnpm --filter dsh-invest-provider-tencent check:all   # build → typecheck → verify:pack → coverage
```

真实端点核对（一次性，不进测试套件）：

```bash
curl -sS 'https://ifzq.gtimg.cn/appstock/app/fqkline/get?param=sh600519,day,,,5,qfq'
curl -sS 'https://ifzq.gtimg.cn/appstock/app/kline/mkline?param=sh600519,m5,,5'
```
