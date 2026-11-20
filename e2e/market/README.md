# e2e/market —— 行情页

| 故事 | 用户轨迹 | 关键断言 | 截图 |
|---|---|---|---|
| US-17a | 打开投资 tab → 点导航「行情」 | 页头 + 全球/指数/脉搏/排行/资讯五个分区；至少一条真实行情（腾讯或新浪）；九个分区都离开 loading；滚到底再看资讯 | `market-overview.png`、`market-lower.png` |
| US-17b | 720px 窄栏重复上述轨迹 | 分区仍可见；刷新按钮可见且在视口内 | `market-narrow.png` |
| US-17c | 打开行情 → 切到首页再回来 → 整页刷新再打开 | 指数分区第一次渲染就有数据、不出现骨架；宿主 SQLite（`/dsh-invest-market/cache`）与 localStorage 镜像都真的有这次的数据；重开后仍在 | `market-reopen.png`、`market-reload.png` |
| US-17d | 打开行情 → 点一张指数卡 → 点「成分股」tab | 指数详情打开；成分股 tab 可见；tab 体不是空白；指数 K 线 `data-status=ready`（eastmoney.index 的 push2his，不是腾讯 WAF 错误态） | `market-index-detail.png` |
| US-17e | 打开行情 → 点一个非 SSE 的全球资产 | 打开 `market:quote` 模板；`market:global-quote` tab 有报价或可断言的空/错误态；没有 K 线 | `market-global-detail.png` |
| US-17f | 打开行情 → 点一条板块热点 | 打开 `market:board` 模板；K 线 `data-status=ready`；价格不是 `—`；成员 tab 有状态 | `market-board-detail.png` |
| US-17g | 打开行情 → 点指数卡 → 点「相关 ETF」tab（需要 `LIXINGER_TOKEN`） | 真实 Lixinger tracking-fund 返回 ETF 列表；无 token 时故事跳过 | `market-related-etfs.png` |

数据来自真实 provider（腾讯指数、新浪全球、东财横截面）。东财的 `push2` 在部分
网络下会失败，所以本套件**不要求九个分区全绿**：它断言页面与至少一条行情；
失败的分区会显示可重试说明，这是页面的正常降级。

主题：颜色全部走宿主令牌，浅/深色由主题切换保证；本套件不切主题（宿主的主题
入口在 CI 的某些版本里不渲染，见 `watchlist/helpers.ts` 的说明）。
