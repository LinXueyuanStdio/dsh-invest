# 全球行情供数记录

下表均为全球页 v1 轮询场景。卡片保留带缓存或过期标记的上一次快照，缺项显示空值。上游独立额度未公布时沿用各包出站限制及宿主按主机的并发与退避，不单独重试。

| 责任包与数据 | 场景与参数 | 消费位置和刷新 |
| --- | --- | --- |
| Yahoo，沿用 spark 报价与历史的共享出站 | market:world-extra、market:world-fx、market:world-contracts，均无参数 | 指数、热力图、外汇、人民币、股指期货、商品，每组一次批量请求，60 秒 |
| 新浪，复用现有批量报价 | market:world-fx 首选 sina:world-fx，market:world-extra 备选 sina:world-extra，market:world-contracts 备选 sina:futures | 外汇与人民币共用一组报价，补充指数和期货可分别回退 |
| Federal Reserve，fed:h15 默认期限，同份 CSV | market:us-curve、market:cross-asset:us10y，均无参数 | 曲线、全球国债、跨资产，小时刷新日值 |
| ECB，ecb:yield-curve 默认 AAA 10Y；ChinaMoney，chinamoney:ccpr | market:euro-yield、market:cny-fixing，无参数 | 全球国债和人民币，日值，分别 1 小时和 6 小时 |
| 中债、新浪、CoinGecko、Binance、日历应用 | market:yield-curves (curve=all)、market:futures、market:crypto-global、market:crypto-top (sort=volume,limit=50)、calendar:macro (limit=200) | 沿用原卡消费参数与频率，复用宿主缓存和订阅 |
| 行情应用，已注册的股票市场交易时段 | market:world-hours，无参数 | 时钟，本地元数据，无网络额度，客户端按分钟推进 |

## 验证范围

- D1–D2 沿用现有 provider 和出站策略。没有引入新凭据或新的服务商，未独立确认上游额度和再分发许可。
- D3–D5 新浪、Yahoo、Fed 的解析和绑定有定向测试，行情端覆盖交易时段、场景校验和注销。实机通过宿主订阅获取快照，未另测 SQLite 冷启动。
- D6–D7 关闭所有共用卡片后停止对应订阅。已测布局开关、缓存状态和重试，未单独验证持久化到 IndexedDB 或逐源禁用。
- D8–D9 浏览器用例覆盖八张卡片、窄屏溢出和三区布局。实测 Yahoo 返回 403 时新浪可补部分指数和期货。CoinGecko 统计超时不影响 Binance 成交额榜中的币价，界面按来源区分 USD 和 USDT。缺报不以零值填充。
