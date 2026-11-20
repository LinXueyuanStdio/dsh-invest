# Changelog

## 0.1.0

- 首个版本:九个 Infoway venue(`infoway.us` / `.hk` / `.cn` / `.jp` / `.in` / `.kr` /
  `.tw` / `.crypto` / `.fx`),每个都是 catalog + history + detail(盘口)。
  - `catalog`:按市场拉上游产品列表(`/common/basic/symbols?type=…`),带名字与指数标记,
    6 小时内存缓存;加密的一份列表按现货 / USDT 永续 / USDC 永续切三份。
  - `history`:`POST /{business}/v2/batch_kline`,单页 500 根;十档周期(外汇没有周/月);
    日/周/月按市场时区换算成 UTC 日界。
  - `detail`:`batch_depth`,买卖各最多五档。
- 限速:九个 venue 共用一条串行队列;基线 120 ms,429 时抬到至少 1 秒并重试 3 次。
- 配置卡片:一个 secret 字段,引用名 `INFOWAY_API_KEY`;读写走官方凭据域,空值写入表示不改。
- 错误面:HTTP 200 + `ret` 的业务失败(`508/513/514` 等)折成 `not-covered` 并带上游
  `msg`;缺 Key 时给一条可操作的说明。
