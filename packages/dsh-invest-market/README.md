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

没装某个 provider 时，对应分区显示可重试的失败说明（不会永远转圈）；页面其余
分区照常。

`tencent:turnover` 是**逐日**序列（`{ points: [{ date, amount }] }`），不是盘中
累计。脉搏区取最后两个交易日，标「最新交易日 / 上一交易日」；盘中最后一根是当日
累计到此刻的部分成交额，所以「较上一交易日」会偏低。空序列画「暂无数据」，
不画 `0.00`。

## 数据态

九个分区各自独立：

| 状态 | 界面 |
|---|---|
| loading | 骨架行 + 可读的「正在加载」（屏幕阅读器可见） |
| ready | 数据；`stale` 时头部标「数据可能已过期」 |
| empty | 「暂无数据」（上游确实没有，不是故障） |
| error | 「加载失败」+ 可重试按钮；不把已有数据抹掉 |

页面头部的一键刷新会重新订阅全部 9 条 dataset；分区自己的重试只重订阅对应的那一条。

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
