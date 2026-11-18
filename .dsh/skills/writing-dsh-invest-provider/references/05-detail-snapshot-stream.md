# 05 · 详情 / 快照 / 推送

三个切面共用一份 manifest，但契约完全不同。详情源常常**没有 venue**（见
[`03-venue.md`](./03-venue.md) §6）。

## 1 · detail：详情页的四个 section

契约在 `packages/dsh-invest/src/shared/invest/manifest.ts:238-255`，payload 在
`packages/dsh-invest/src/shared/detail.ts`。

```ts
detail: {
  caps: { sections: ['news', 'announcements', 'profile', 'depth'] },
  priority: 100,                                   // 小的先；缺省 100
  accepts: ({ venue, symbol }) => venue === 'acme',// 纯函数；抛错按 false
  news?(q, ports) { … },
  announcements?(q, ports) { … },
  profile?(q, ports) { … },
  depth?(q, ports) { … },
  live?(section, q, ports, onResult) { … },
}
```

| 规则 | 细节 |
|---|---|
| **`sections` 与实现方法一一对应** | 声明了没实现、实现了没声明，**双向都拒**（`shared/invest/validation.ts:190-213`） |
| `accepts` 是纯函数 | 核心 try/catch，抛错按 false；不许联网 |
| 入参是 `DetailTarget{ venue, symbol }` | 字段名是 **`symbol`**，不是 `ticker` |
| 返回 `DetailResult<T>` | `{ ok: true, data, asOf }` 或 `{ ok: false, code, message, retryable? }`。**不抛** |
| 同一 section 多个 provider | 按 `priority` 升序**回退**（首个成功胜出）；**只有 `profile` 会合并**（`host/detail/service.ts:102,287-290`） |
| 一个 section 失败不拖垮别的 | 内部按 section 隔离；可选段失败用 `ProfileDocument.warnings`，整体仍 `ok:true` |
| 缓存 TTL | `depth 2s` / `news 60s` / `profile 10min`；失败不缓存 |
| `live` 只在面板可见时开 | 返回 `DetailLive`，它只有 **`close()`**（`shared/detail.ts:102-107`）—— 没有 `stop()` |

**两个对象别混**：

- `accepts(ref)` 的入参是 `DetailTarget{ venue, symbol }`（`shared/invest/manifest.ts:233-236`）；
- 四个方法与 `live` 的第二个参数是 `DetailQuery{ venue, ticker, locale, limit?, cursor?, credentials? }`
  （`packages/dsh-invest/src/shared/detail.ts:35-52`）—— **字段名是 `ticker`**。

把 `symbol` 写到 `q` 上的结果是「拿不到参数、又不报错」。

**返回类型**（`packages/dsh-invest/src/shared/detail.ts`）：

| 方法 | 返回 |
|---|---|
| `news` / `announcements` | `DetailResult<NewsFeed>`（`NewsItem` 在 `:169-182`） |
| `profile` | `DetailResult<ProfileDocument>` |
| `depth` | `DetailResult<DepthSnapshot>`（缺档时数组短，不补 0） |
| `live` | `DetailLive`（只有 `close()`） |

**`news` 与 `announcements` 是两个 section，不是同一件事的两种叫法。**
前者是媒体报道，后者是监管/交易所公告（巨潮的 `announcements`）。同一 section 的多个 provider
是**回退链**，不是合并；想在一条流里聚合就在 provider 内部自己聚合。

**没有数据给 `not-covered`，不要用 K 线编五档。** 「这家公司没有简况」不是错误。

端口 `DetailPorts`（`shared/detail.ts:90-100`）：`fetchJson`（唯一出站面，代理/并发/退避/计量都在宿主）、
`now()`、`warn()`、`connect?`（只有 `live` 用，别自己 import `ws`）、
`credentials?`（与 `q.credentials` 同值 —— 不用再去读环境变量）。

**认领别人的 venue 是正常做法**：资讯源没有自己的行情，`accepts` 里比对的是
「哪些 venue 的标的我能给资讯」（coindesk 认领各加密所）。所以 `accepts` 里的 `venue`
通常**不等于**你的 manifest id。

A 股这条链上的 venue id 与 ticker 写法（写 `accepts` 时要用）：`tencent` / `eastmoney` /
`sse` / `szse`，ticker 是裸代码（`600519`、`510050`、`159915`），前缀由各源自己的
`symbols.matches` 解释。巨潮的公告就是这么认领的
（`integrations/dsh-invest-provider-cninfo/src/host/detail.ts:58`）。

## 2 · snapshot：24h 行情

```ts
snapshot: {
  caps: {},
  async read(port) {
    const { status, body } = await port.fetchJson('https://api.example.com/tickers24h');
    if (status !== 200) throw new Error(`HTTP ${status}`);
    return {
      asOf: Date.now(),
      tickers: [{ ticker: 'AAPL', price: 213.4, changePct: 1.5, quoteVolume: 3.2e9 }],
    };
  },
  classifyError(error) { /* 同 04 §6 */ },
}
```

- 一次请求拿**全市场**，不要按 symbol 逐个查（宿主缓存 60 s，`host/feed/index.ts:1123,1261-1305`）。
- `price` 是数字；**`changePct` 是百分数**（`1.5` = +1.5%）；`quoteVolume` 是计价货币成交额。
- `asOf` 是「拿到这份快照的时刻」。
- 失败只该让那一列/那个筛选失去数据，不该影响 K 线（`host/invest/router.ts:678-688`）。

## 3 · stream：推送代替轮询

```ts
stream: {
  caps: {
    channels: ['bars', 'trades'],
    unwatch: true,                               // 能不能真的发退订帧
    maxSymbolsPerConn: 200,
    connKey: (spec) => `acme#${spec.channel}`,  // 非空；决定哪些 spec 共用一条物理连接
  },
  async connect(init) { return driver; },
}
```

- **`connKey` 会被抽样调用**（每个 channel × market 一次），抛错或返回空串**当场拒注册**
  （`shared/invest/validation.ts:343-377`）。不能合并的源返回 `${venue}#${symbol}`。
- **`connect(init)` 只描述「怎么连」**：重连、退避、多路复用、账本都在 Hub
  （`host/invest/hub/*`）。你的驱动只负责一帧进、一帧出。
- **帧要带上核心分配的 `spec.key`**（`shared/invest/stream.ts:37-41,83-86`），
  Hub 靠它把帧路由回订阅者。
- **`unwatch` 要说真话**：`false` 时 Hub 只能靠重连退订（浪费连接，但可接受）。
- **`maxSymbolsPerConn` 要说真话**：Hub 按它拆连接；说大了会被上游踢。
- `timeframes` 只列**会推送**的周期；缺省 = 声明市场支持的全部。
- 可见性：页面隐藏 / 窗口关闭时必须停 —— 那是客户端的责任，但你的驱动要能干净 `close()`，
  `dispose` 之后不许再回调。
- **没有 stream 就自动轮询**（3 s，见 [`04`](./04-bars.md) §8），不需要假装有推送。

## 4 · 三个面的分工速查

| 问题 | 面 |
|---|---|
| 用户点开某只标的的详情面板 | `detail` |
| 自选表要一列「24h 涨跌」 | `snapshot` |
| 图表要实时跳动的最后一根 | `stream`（没有就轮询） |
| 一股「全市场热度榜」 | **dataset**，不是 snapshot（[`07`](./07-dataset.md)） |
| 一条只在某只标的上出现的资讯 | `detail`（`accepts` 到那个 venue/symbol） |

## 5 · 自检

- `describeVenue()` 会查 `sections` 与实现的一一对应、`accepts` 是函数。
- 单测里**不要打网**：给 `DetailPorts` 传一个固定响应的 `fetchJson`（配方见
  [`12-testing.md`](./12-testing.md) §3）。
- `live` 的清理：写一个断言「`close()` 后不再回调」的用例 —— 这是唯一会静默泄漏的地方。
