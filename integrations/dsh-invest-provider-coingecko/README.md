<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-coingecko/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-coingecko</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-coingecko"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-coingecko?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-coingecko/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

[CoinGecko](https://www.coingecko.com/) 汇集加密资产的价格、市值、成交量和项目资料。本包在标的详情中展示币种简况，并向行情页提供市值榜和市场总览。

## 安装与配置

```bash
pnpm add dsh-invest-provider-coingecko
```

**密钥可选。** 插件支持匿名请求，能否成功取决于上游的匿名访问限制。如需 Demo 密钥，先[选择 Demo 方案](https://www.coingecko.com/en/api/pricing)，再到[开发者控制台](https://www.coingecko.com/en/developers/dashboard)创建密钥，配置为 `COINGECKO_API_KEY`。本包使用 [Demo API](https://docs.coingecko.com/demo/reference/authentication) 的域名和请求头，请勿填入 Pro 密钥。

## 币种资料与榜单

装上它,加密标的（`BINANCE:BTCUSDT` / `BINANCE:BTC/USDT` / `OKX:ETHUSDT` …）的
**简况** tab 会多出:

```text
币种概况    名称 / 代码 / 市值排名 / 创世日期 / 分类
币种简介    CoinGecko 的 description.en(纯文本,去 HTML)
市场行情    最新价 USD / 24h涨跌 / 市值 / 24h成交额 / 流通量 / 总量
相关链接    官网 / 区块链浏览器(只保留 http(s))
```

行情页「加密货币」分类还会多一张 **市值榜 dataset `coingecko:top-coins`**
(按市值降序的前 N 个币)。

provider 的 id 是 **`coingecko:detail`**(核心按 `<manifest.id>:detail` 投影),
`priority` 40,只实现 `profile`。

本包只在宿主端提供数据，页面由消费这些数据的插件显示。

## 不提供什么(先说清楚)

| tab | 本包 | 原因 |
|---|---|---|
| `profile` | ✅ | 币种概况 / 简介 / 行情 / 链接 |
| `news` | ❌ | CoinGecko 的 News 端点是 **PRO**;公开 API 不返回新闻。本包不抓页面、不伪造、不拿公告冒充新闻 |
| `depth` | ❌ | 盘口是交易所的事,币种资料里没有五档。加密盘口由 Binance / CCXT provider 提供 |

这些 tab 对加密标的显示空态是**正确结果**,不是故障。

## 市值榜 dataset

`coingecko:top-coins` 是**数据集**(不是 venue),没有标的与周期轴:

| 项 | 值 |
|---|---|
| 参数 | `{ limit }`,1–50 的整数,缺省 12 |
| 载荷 | `{ rows: TopCoinRow[] }`:id / symbol / name / rank / price / changePct24h,可选 marketCap / volume24h |
| 轮询间隔 / 读缓存 | 30s / 30s |
| 载荷上限 | 512 KiB |
| 上游 | `GET /api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=<limit>&page=1&price_change_percentage=24h` |

行级容错:缺 `id` / `symbol` / `name`,或价格 / 24h 涨跌幅不是有限数的行会被丢弃;
`market_cap_rank` 缺失时用**本次响应里的序号**。响应不是数组是 `upstream-error`,
空数组是合法空态。Key 仍然可选,有则进 `x-cg-demo-api-key` 请求头,URL 里没有。

## 接受的标的

`accepts` 只认**加密交易对**,并在请求前把交易对归一成币种代码:

| 输入 | 归一化 | 说明 |
|---|---|---|
| `BTCUSDT` | `BTC` | 去掉报价后缀 |
| `BTC/USDT` | `BTC` | 斜杠取前段 |
| `BINANCE:BTCUSDT` | `BTC` | 去掉 venue 前缀 |
| `1000SHIBUSDT` | `SHIB` | 去掉 `1000` 合约乘数 |
| `1MBABYDOGEUSDT` | `BABYDOGE` | 去掉 `1M` 合约乘数 |
| `BTCFDUSD` / `ETHBTC` / `BTCEUR` | `BTC` / `ETH` / `BTC` | 报价后缀按长度优先 |
| `AAPL` / `700.HK` / `600519` | — | **拒绝**:没有交易对标记 / 是股票、港股、A 股代码 |

已知加密 venue(`binance` / `binancefutures` / `binance-testnet` / `coinbase` /
`hyperliquid` / `okx` / `bybit` / `kraken`)上的交易对直接认;CCXT 长尾 venue 只在
ticker **显式写成交易对**(`BTC/USDT`、`BINANCE:BTCUSDT`、`1000SHIB`)时认,所以
不会把股票代码当成币。连字符(`BRK-B`)不算显式交易对标记 —— 它同样是股票代码的
分隔符;已知加密 venue 上的 `BTC-USDT` 仍然认。

## Demo 密钥读取顺序

| 方式 | 怎么配 | 适合 |
|---|---|---|
| 明文 `apiKey` | 插件配置里的 `apiKey`(`role('secret')`,设置页是密码框) | 没有凭据服务的部署、临时调试 |
| 凭据引用 `apiKeyEnv` | 默认 `COINGECKO_API_KEY`。市值榜和市场总览把请求工作区传给 `ctx.invest.credentials.resolve`，依次查工作区 `.env`、启动环境和全局凭据域 | 正常用法 |
| 启动环境回退 | 宿主解析不可用时读取进程里的同名环境变量 | CI / e2e / 容器 |

```yaml
# profile 的 cordis.patch.yml:改引用名(不写值)
- id: dsh-invest-provider-coingecko
  config:
    apiKeyEnv: MY_COINGECKO_KEY
```

四条纪律:

- **Key 只在请求头**:作为 `x-cg-demo-api-key` 发送;URL 会进代理日志、错误消息与
  「最近请求」这类诊断,所以 Key 不进 URL。
- **每次操作解析一次**:改引用名/换 Key 不需要重启插件;值只活在这一次调用里,
  不落字段、不打日志。
- **provider 不读 `process.env`**:`coingeckoDetailProvider()` 的 `auth` 是必填的
  构造参数，单元测试也必须显式注入。凭据解析由入口 `apply()` 组装。
- **没配 Key 不是错误**:直接走公共端点;解析器不会抛「缺少 Key」。

市值榜和市场总览带 Key 请求时，HTTP 401 / 403 归为 `unconfigured`，请检查 Key 和访问权限。
匿名请求遇到相同状态码归为 `upstream-error`。两种情况都不会自动重发，429 统一归为 `rate-limited`。

## 不缓存

provider **不跨请求缓存**:两次读取就是两次上游(面板切 tab 的重复读取由宿主的
详情服务按 TTL 合并)。`asOf` / `updatedAt` 始终是**本次取数时刻**,不会把旧数据
假装成新的。

## 失败分类(面板里看到什么)

| 上游 | 结果 |
|---|---|
| 搜索 200 + `coins: []` | `not-covered` |
| 搜索/资料 404 | `not-covered` |
| 资料 200 但空对象/缺身份字段 | `not-covered`(不编空资料) |
| 401 / 403(Key 无效) | `unavailable`,`retryable` |
| 429 | `rate-limited`,`retryable` |
| 5xx / 网络异常 | `upstream-error`,`retryable` |
| ticker 不是加密对 | `bad-args`,**不打上游** |

`not-covered` 的 `retryable` 缺省为 false;其余可重试。任何一条失败都是结果对象,
不会从 provider 里抛出去。

## 契约

```ts
interface DetailProvider {
  id: 'coingecko:detail';
  label: { zh: 'CoinGecko', en: 'CoinGecko' };
  priority: 40;
  accepts({ venue, ticker }): boolean;
  profile(query, ports): Promise<DetailResult<ProfileDocument>>;
  // 没有 news、没有 depth
}

interface DatasetProvider {
  id: 'coingecko:top-coins';
  minIntervalMs: 30_000;
  cacheTtlMs: 30_000;
  maxBytes: 512 * 1024;
  read(ctx): Promise<{ rows: readonly TopCoinRow[] }>;
}
```

出站只走 `ports.fetchJson`(代理/并发闸/退避/计量都在宿主里),不 import 核心的
运行期代码,也不新增任何网络依赖。

## 开发

```bash
pnpm --filter dsh-invest-provider-coingecko run build
pnpm --filter dsh-invest-provider-coingecko run typecheck
pnpm --filter dsh-invest-provider-coingecko run test
pnpm --filter dsh-invest-provider-coingecko run check:all
```

测试全部用固定 JSON 夹具,不碰网络。

## 已知缺口

- 长尾 CCXT venue 如果只给 `BTCUSDT`(没有斜杠/连字符)而不在已知加密 venue 列表里,
  本包不会认它 —— 运行时发现的交易所 id 无法在编译期穷举。显式交易对写法不受影响。
- CoinGecko 的 `description.en` 是英文;本包不翻译、不拼接其它语言。
- 加密市场 7×24,资料里的行情是「当前快照」,没有交易所级别的数据点时间,所以
  `asOf` 用取数时刻。
