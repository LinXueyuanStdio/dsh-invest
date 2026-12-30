# 界面里怎么拿数据

界面侧**没有**一个万能的行情服务。数据入口只有五个，每个的边界都很硬。选错的典型
症状是「面板里有值但永远是旧的」「切回页面要等十几秒」「源换了界面不跟」。

## 1 · 五个入口

| 入口 | 在哪拿 | 能给 | 不能给 |
|---|---|---|---|
| `DetailContext.market` | 详情页插槽的 `ctx.market` | `bars` / `symbols` / `symbolInfo` / `capabilities` / `subscribe` / `book?` | 批量报价；详情端的 `symbols`/`symbolInfo` 是空实现 |
| `ChartApi.market` | 图表 16 接缝的回调参数 | 同上，**没有 `book`** | 盘口 |
| `invest.quotes` | `ctx.inject(['invest'])` 后闭包 | 一批标的的现价（`subscribeRows`） | 历史 K 线 |
| `invest.data` | 同上 | dataset 与 scene 的**推送** | 一次性读、分页读 |
| 自己的 host 路由 | host 半注册前缀 + 客户端同源 `fetch` | 你自己取的任何数据 | 共享 token / 通用取数层 |

**不存在 `ctx.market`**：dsh-invest 没有这个 cordis 服务。`market` 在这里是路由前缀、
页面名与 WS 名，不是注入面。

## 2 · `MarketApi`

```ts
bars({ venue, ticker, timeframe, limit?, from?, to?, session? }): Promise<Bar[]>
symbols(venue): Promise<SymbolRow[]>
symbolInfo(venue, ticker): Promise<SymbolInfo | undefined>
capabilities(venue, ticker?): Promise<{ enumerate; stream; symbolInfo }>
subscribe({ venue, ticker, timeframe, session? }, onBar): () => void
book?(query, onBook, onError?): (() => void) | undefined
```

两个实现**不一样**，别假设等价：

| | 图表端 | 详情端 |
|---|---|---|
| `bars` | 宿主 `HostProvider` | 详情页的 K 线加载器 |
| `symbols` / `symbolInfo` / `capabilities` | 正常 | `[]` / `undefined` / 固定 `{enumerate:false,stream:true,symbolInfo:false}` |
| `book` | **没有** | 有，但只在 mux 端口存在时可用 |

详情端拿到的 `ctx.market` **永远存在**（没有注入时是空实现 `EMPTY_MARKET`），所以
「方法在」不等于「能用」：要盘口就先判 `book` 是否存在。

## 3 · `invest.data`（dataset / scene 推送）

业务页面按[全链路规范](../02-provide-data/dataset-chain.md)接入，完成[强制验收](../10-checklists/06-dataset-and-config.md)，重点核对 D5–D9。

```ts
const off = data.scene.subscribe(sceneId, params, onData, onError, onStatus);
data.scene.refresh(sceneId, params);
const last = data.scene.peek(sceneId, params);
```

- **只有推送，没有 `read`。** 这是刻意的：一旦暴露一次性读取，卡片就会在「等推送」与
  「自己拉一次」之间分叉，前端轮询会以第二种形态长回来，随之而来的是第二套缓存与重试。
- `params` 缺省 / `null` / `{}` 是**同一份身份**；键序不同也算同一份。
- `onStatus` 注册时立即回调一次；退订幂等。
- 帧字段：`data` / `asOf` / `stale?`（失败回退或持久化快照回放）/
  `source?` / `degraded?`（后两者只有 scene 路径有）。
- `data.subscribe`、`data.refresh` 和 `data.peek` 仅用于首页控制数据
  `dsh-invest-home:layout`、`dsh-invest-home:rankings`。业务读取走 [场景](../02-provide-data/scenes.md)。
- 账本缺席（宿主重载）时：`onStatus('down')` + 一条**可重试**的 `onError`，退订是空函数 ——
  不要把这当成「源坏了」。

## 4 · `invest.quotes`

```ts
const stop = invest.quotes?.subscribeRows(
  { rows: [{ venue: 'tencent', ticker: '600519' }], fields: ['volume'], refreshSec: 5 },
  { onQuotes, onError, onStatus },
);
```

- 可见行、字段或作用域变更时先调用 `stop?.()`，再按新需求订阅。不可见或卸载时退订。
- 没有报价服务或返回 `undefined` 时，可通过宿主鉴权的 `POST /dsh-invest/watchlist/quotes`
  防抖轮询。请求体用 `{ targets: rows, fields }`，目标数组不能为空，响应为 `{ quotes }`。
- 全量帧由 `onQuotes` 接收。开启 `delta: true` 时还要处理 `onQuotesDelta` 的增量。
- 资产页**不消费**这一面，它读自己的组合接口并保留轮询。

## 5 · 自己的 host 路由

没有统一的 base path / token / fetch 封装。约定是（Viben 是完整先例）：

1. 前缀常量放 `shared`，客户端与 host 共用：`/dsh-invest-<plugin>`。
2. host 半动态注入 `webServer`，缺席只 warn；前缀路由**必须答满**，不认领的路径回 404，
   否则连接挂住。
3. 本机门自己判（只允许 loopback），不要返回凭据。
4. 客户端用**同源相对路径**、`credentials: 'same-origin'`、`AbortSignal.timeout`，结果用
   判别联合 `{ ok: true, … } | { ok: false, code, status }`（不要抛）。

`x-dsh-invest-token` 只用于核心的 CLI `/actions` 面，**不是**插件路由的通用约定。

## 6 · 页面级五态与重试

页面级订阅折出来的状态（market 的 `useDataset` 是完整先例）：

```ts
type DatasetState<T> =
  | { status: 'loading'; retry }
  | { status: 'ready'; value: T; asOf: number; stale: boolean; cached: boolean; retry }
  | { status: 'empty'; retry }
  | { status: 'unconfigured'; retry }        // 凭据没配：不是永久终态
  | { status: 'error'; code; message; retry };
```

七条纪律（首页卡片与行情页共用同一套）：

1. **只订阅一次**：退订句柄在卸载时调用；`retry` 换一个 nonce **重新订阅**，不要在旧句柄上
   反复 `refresh`（down 之后刷新不一定能复活）。
2. **先读同一场景的快照**：`data.scene.peek` 先查内存，再查 IndexedDB 镜像。立即订阅，
   未命中时在 `data.ready?.()` 完成后重查。只给未收到新帧、身份没变且仍挂载的组件补首帧。
   页面可标 `cached`，持久化回放带 `stale`。第一帧也可能来自宿主 SQLite，按帧判断新鲜度。
3. **没有帧要说出来**：10–12s 没收到第一帧就转 `error` 并给 `retry`；**订阅不拆**，
   下一帧到达时自己恢复。
4. **旧数据不抹掉**：已经有数据时断线/失败只把画面标旧（`stale`），不要换成错误卡。
   **不许把旧的说成新的**：要么显示「更新于 …」，要么标灰。
5. **不可见就退订**：`active` / `visible` 为假时立刻释放；可见时按「节奏 + 作用域 + ids」重订。
6. **业务数据只走 `data.scene`**。不发 HTTP 拉快照，不直读 dataset 缓存，不在前端选源或自行轮询。
7. **`unconfigured` 要能自己恢复**：隔一会儿重订阅（market 是 5s），用户补完 Key 后无需刷新。

## 7 · 三条禁令

1. **不要自己 `fetch('/dsh-invest/data/:venue/bars')`**：那是核心浏览器半的门面，带会话头
   与内部校验，没有给插件的稳定契约。要 bars 就在详情/图表接缝里用 `MarketApi`，
   或在 host 半自己取数。
2. **不要为「一次读取」再造一层**：`invest.data` 刻意没有 `read`。
3. **不要自己缓存行情**：`stale` / `asOf` / `cached` 的语义比缓存本身重要；自己缓存 bar
   会丢窗口与新鲜度（`<skill_dir>/references/02-provide-data/bars.md` §9）。

## 8 · 验证

- 单测里注入**替身 data / quotes**，断言：首帧到达前是 `loading`、超时后是 `error` 且有
  `retry`、断线时旧值仍在且标 `stale`、`active=false` 后订阅被释放。
- 真实页面：断言**真实数字**（不是骨架）、断开上游后旧值仍在且标注更新于何时
  （步骤见 `<skill_dir>/references/08-testing.md` §4）。
