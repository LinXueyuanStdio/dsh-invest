# dsh-invest-market

把**行情页**挂进核心 `dsh-invest` 的导航组（一级页面）：全球资产、A 股指数、
涨跌家数、两市成交额、指数分时、个股排行、板块热点与财经资讯。

装上它，投资 tab 的导航组里多一项「行情」；卸掉它，这一项消失，其它页面不受影响。

## 为什么是一级页面，不是第二个右侧栏 tab

核心的右侧栏 `invest` tab 里已经有一套导航组（首页/图表/自选/策略），子插件只需
`ctx.invest.nav.register` 加一项 —— 形状照宿主的 `sidebar.panellist`。给行情再开
一个固定 tab 会多出一层 tab 条，而且页面之间互相切走后没有常驻入口。所以它与
自选、资产同形。

参考插件 `references/dsh-stock-market` 把行情做成独立右侧栏；这里是「投资 tab 里
的一个页面」，打开投资 tab 后点「行情」即可。要变成独立 tab 是另一个产品决定，
不是这个包能偷偷加的。

## 数据从哪来

页面**不抓取任何上游**，只订阅 `ctx.invest.data` 的 dataset 推送；每条 dataset 由
已安装的 provider 提供：

| 分区 | dataset | provider |
|---|---|---|
| 全球市场（7 个资产） | `sina:global` | `dsh-invest-provider-sina` |
| A 股指数（4 个）与交易状态 | `tencent:index-quotes` | `dsh-invest-provider-tencent-finance` |
| 涨跌家数 | `eastmoney:breadth` | `dsh-invest-provider-eastmoney` |
| 两市成交额 | `tencent:turnover` | `dsh-invest-provider-tencent-finance` |
| 指数分时 | `eastmoney:trends` | `dsh-invest-provider-eastmoney` |
| 个股排行 | `eastmoney:movers` | `dsh-invest-provider-eastmoney` |
| 板块热点 | `eastmoney:hotspots` | `dsh-invest-provider-eastmoney` |
| 要闻 / 快讯 | `eastmoney:headlines` / `flash` | `dsh-invest-provider-eastmoney` |
| 指数成分股（详情页 tab） | `eastmoney:index-constituents` | `dsh-invest-provider-eastmoney` |

没装某个 provider 时，对应分区显示可重试的失败说明（不会永远转圈）；页面其余
分区照常。重开页面时分区先画上次的缓存帧（标「上次数据」），不先闪骨架。

`tencent:turnover` 是**逐日**序列（`{ points: [{ date, amount }] }`），不是盘中
累计。脉搏区取最后两个交易日，标「最新交易日 / 上一交易日」；盘中最后一根是当日
累计到此刻的部分成交额，所以「较上一交易日」会偏低。空序列画「暂无数据」，
不画 `0.00`。

## 数据态

九个分区各自独立，且每个分区都有**可断言的完整状态面**：

| 状态 | 界面 |
|---|---|
| loading | 骨架行 + 可读的「正在加载」（屏幕阅读器可见）；只在该分区从未有过任何数据时出现 |
| live | 正常数据；交易中的分区不挂状态条，页面头部写着「交易中」 |
| cached | 「上次数据」—— 重开页面时先画上次的帧，WS 的新帧到了就覆盖 |
| stale | 「旧数据」—— 断线/上游失败时保留画面，不把已有数据换成错误卡；分区标题旁给重试 |
| empty | 「暂无数据」+ 一句解释（休市时换成「休市期间没有新数据」） |
| closed | A 股非交易时段：休市 / 午间休市 / 未开盘；数据照常显示，标题下说明这是最近一次数据。全球资产按各自报价日期单独判断（新浪时间戳可能是交易所当地时钟或北京时间，任一等于今天就不标休市） |
| unavailable | 某个标的这一帧不在载荷里（全球资产还会按当地日期判断「那个市场休市」） |
| error | 「加载失败」+ 可重试按钮；只在该分区还没有任何数据时出现 |

页面头部的一键刷新会重新订阅全部 9 条 dataset；分区自己的重试只重订阅对应的那一条。

## 缓存（重开不闪加载）

行情页每次挂载都会订阅 9 条 dataset，但**第一次渲染不等网络**：

1. **浏览器同步镜像**（`localStorage`，键 `dsh-invest-market:datasets:v1`）在模块加载时
   就同步读进内存，所以重开页面（含整页刷新）的第一帧直接是上次的数据。
2. **宿主 SQLite**（`$DSH_HOME/invest/market/datasets.sqlite`）是跨浏览器/profile 的
   持久缓存；`GET /dsh-invest-market/cache` 只在镜像缺席时补一次整表读。
3. 收到新帧后按 `dataset + 规范化参数` 合并，800ms 批量 `PUT` 回宿主；页面
   `pagehide`/`visibilitychange` 时同步刷镜像并带 `keepalive` 写回。
4. **终态也缓存**：上次是空态或失败（15s 无帧/断线）时，缓存存一个终态标记；重开
   直接画「暂无数据」或可重试的失败说明，不重新空等 12 秒。下一次成功帧会覆盖它。

缓存只回答「上次看到的那一帧是什么」，**不**替代订阅、不轮询、不参与上游调度：
读不到缓存只是分区晚一点出数；写不进去只是下一次再带上。单条 256 KiB、整表 2 MiB、
最多 32 条、最长 7 天；provider 改载荷形状时把 `shared/dataset-cache.ts` 的
`MARKET_CACHE_VERSION` +1，旧行自然失效。

没有宿主缓存路由（旧宿主）时，浏览器镜像仍然工作；没有 `localStorage` 时退回
「等推送」，页面其余行为不变。

## 点击与详情

- **指数卡** → 核心的标的详情（`template: 'index'`），带名称与报价 hint；详情页的
  「成分股」tab 由本插件经 `ctx.invest.instrumentDetail.slots` 挂进去，数据是
  `eastmoney:index-constituents` 的 dataset 推送；点一行会在同一个详情实例里切到那只股票。
- **个股榜的行** → 详情（`template: 'stock'`，`tencent:<ticker>`）。
- 沪深指数的核心 tab（资讯/简况/公告/盘口）在**这个插件提供成分股时**被 tab filter 藏掉：
  东财/巨潮的 `accepts` 会把 `sh000001` 当成个股 `000001`，不藏会画成平安银行。
- **不点的**：全球资产条（同一张卡里混着七个市场，没有统一的 venue/ticker；只有
  `sse` 与指数卡重复）、板块热点（`BKxxxx` 是板块不是标的）、资讯（外链）。

## 交互

- 一键刷新：重新订阅全部 dataset（换 nonce，不在旧句柄上反复 refresh）。
- 新闻标题有 URL 时是外链（`target="_blank"` + `rel="noreferrer noopener"`）。
- 没有行点击 / 下单 / 设置：这是只读行情页。

## 样式与可达性

- 作用域 `.dsh-invest-market-*`；主题令牌都带 fallback；涨红跌绿与自选/K 线一致。
- 响应式走容器查询：4 列排行在窄栏收成 2 列/1 列，资讯两列收成一列；不用视口
  media query。
- 触屏下按钮至少 40×40；所有按钮有 `aria-label`，状态与空态都有可断言文本。
- 时间/数字用 `Intl`，跟随宿主语言。

## 安装

```bash
pnpm add dsh-invest-market
```

然后把包内 `cordis.patch.yml` 插进 profile（`dsh.bundle.patch` 已声明）：

```yaml
- insert:
    - id: dsh-invest-market
      name: dsh-invest-market
```

同时需要至少装一个数据 provider（推荐 `sina` + `tencent-finance` + `eastmoney`）。

## 许可

MIT。Lucide 图标随客户端产物分发，许可见 `THIRD-PARTY-NOTICES.md`。


## 详情 tab

行情页的指数/个股/ETF/板块/全球资产都能打开核心详情页。`market` 独占 tab UI，
provider 只提供 dataset：

- 指数：成分（东财→中证→国证→新浪）、估值；
- 个股：所属板块、资金流、研报、资金与股东（龙虎榜/两融/股东户数/分红/大宗）；
- ETF：持仓（天天基金 F10 / FMP）、期权链（新浪近月）；
- 板块：成员；
- 全球资产：`market:quote` 模板 + 只读报价 tab。

每个 tab 共用 `src/client/detail-tabs/frame.tsx` 的四态外壳与
`use-detail-sources.ts` 的顺序回退。目录见 `docs/instrument-detail/tabs.md`。
