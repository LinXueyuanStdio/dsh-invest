# Dataset 真实凭据验收清单

[逐接口凭据 CSV](dataset-credentials.csv) · [D1–D9 总表](dataset-audit.csv) · [来源与许可](DATASET-SOURCES.md) · [离线复测脚本](../scripts/tools/dataset-credentials.mjs)

51 个包、565 个接口中，**8 个包的 342 个接口必须有用户凭据才能验证真实成功响应**。其余 223 个可走匿名、本地或非密钥路径。判据限于当前 dataset 读取实现和总表里的测试参数，不延伸到同包的账户、交易、图表或其他功能。是否允许使用和分发数据另按上游条款核实。

## 需要真实凭据的 342 个接口

下表链接指向各组在 CSV 中的首行。筛选「凭据分类」为「必需」可得所有接口 ID。「配置项」列是默认引用名，具体部署可按插件配置调整。

| provider | 接口数 | 默认引用名 | 真实账户还需验证 |
|---|---:|---|---|
| [同花顺](dataset-credentials.csv#L399) | 116 | [`HITHINK_FINANCE_API_KEY`](dsh-invest-provider-ths/src/host/api-client.ts) | 仅 `ths:api-*`。逐项确认官方数据权限、数据期、日额度与重置时间 |
| [Finnhub](dataset-credentials.csv#L142) | 107 | [`FINNHUB_API_KEY`](dsh-invest-provider-finnhub/src/host/auth.ts) | 逐端点权限、历史深度与真实响应字段，区分当前套餐不可用和合法空值 |
| [Massive](dataset-credentials.csv#L278) | 58 | [`MASSIVE_API_KEY`](dsh-invest-provider-massive/src/host/auth.ts) | 按资产类别核对方案、延迟、查询窗口及同账户配额 |
| [TuShare](dataset-credentials.csv#L520) | 23 | [`TUSHARE_TOKEN`](dsh-invest-provider-tushare/src/host/auth.ts) | 逐接口核对积分、频次与历史深度，验证业务错误码和分页 |
| [CoinGlass](dataset-credentials.csv#L57) | 19 | [`COINGLASS_API_KEY`](dsh-invest-provider-coinglass/src/host/auth.ts) | 逐项核对指标、交易所和时间粒度。`coinglass:api` 按实际请求路径记录权限 |
| [理杏仁](dataset-credentials.csv#L263) | 15 | [`LIXINGER_TOKEN`](dsh-invest-provider-lixinger/src/host/auth.ts) | 核对个股财报口径、指数及基金历史数据权限和覆盖区间 |
| [FMP](dataset-credentials.csv#L249) | 3 | [`FMP_API_KEY`](dsh-invest-provider-fmp/src/host/auth.ts) | 分别验证 ETF 持仓、指数成分、活跃榜权限及更新时点 |
| [Infoway](dataset-credentials.csv#L261) | 1 | [`INFOWAY_API_KEY`](dsh-invest-provider-infoway/src/host/auth.ts) | 核对 `infoway:metals` 金银报价权限与延迟 |

真实验证时，在隔离工作区配置已获授权的引用，先核对套餐和剩余额度。按总表参数逐项读取，必要时选用该账户可覆盖的日期和标的。核对返回字段、时间、单位与分页。对有绑定的接口再指定来源订阅，确认实际帧的 `source` 和页面内容。只记录脱敏的权限范围、结果类别和时间，不保存凭据、请求体或账户响应原文。缺权限和无数据分开记；不用主动触发真实限流。

## 不需要用户提供密钥的 223 个接口

[匿名实测报告](DATASET-LIVE.md)与[逐接口结果](dataset-live.csv)已分开记录出站失败、主动停发及本地读取。CoinGecko 两项匿名读取超时，尚无证据表明需要强制配置密钥。

| 类别 | 接口数 | 验收边界 |
|---|---:|---|
| 可选 | 2 | [CoinGecko](dsh-invest-provider-coingecko/src/host/datasets.ts) 的 `coingecko:top-coins`、`coingecko:global-stats` 支持匿名读取。仅验证带身份的成功响应和对应额度时才需 `COINGECKO_API_KEY` |
| 非密钥条件 | 26 | [BaoStock](dsh-invest-provider-baostock/src/host/client.ts) 走匿名 TCP，仍需验证网络可达、握手、分页和退出 |
| 非密钥条件 | 1 | [SEC](dsh-invest-provider-sec/src/shared/descriptor.ts) 的 `sec:xbrl` 使用内置联系邮箱 User-Agent，需核对实际访问策略 |
| 非密钥条件 | 1 | [Yahoo](dsh-invest-provider-yahoo/src/index.ts) 的 `yahoo:finance-news` 默认关闭，需按私人非商业用途显式启用 `DSH_INVEST_YAHOO_PRIVATE_RSS=1` |
| 无需 | 192 | 其他 HTTP 读取未要求用户提供凭据，含同花顺的 `hot-list`、`hot-reason`、`limit-up`、`lockup`、`northbound`。公网限流、站点策略和数据许可独立核对 |
| 无需 | 1 | [Natural Earth](dsh-invest-provider-natural-earth/src/host/dataset.ts) 的 `natural-earth:countries` 直接读取包内数据 |

## 同花顺专项复测

116 个需要凭据的数据集在缺少密钥时均返回 `unconfigured`，出站 0 次。逐项设置替身密钥后，
模拟 HTTP 401 共收到 116 次调用，均返回 `unconfigured`。其中竞价机会、可选交易日、基金曲线、
回撤对比、诊断五项另用已配置账户验证真实页面，见[验收记录](DATASET-AUDIT.md)。

## 离线证据（新增四个接口前的基线）

在安装工作区依赖、具备包间运行时依赖后，从仓库根目录运行以下命令。默认只读校验已有 CSV，追加 `--write` 可按当前实现重新生成。每行参数取自总表的「测试参数」。

```sh
node --experimental-transform-types scripts/tools/dataset-credentials.mjs
```

实际加载各包 `apply`，逐项通过核心 DatasetReader 调用注册的 `read`。独立进程使用临时目录和隔离环境，替换凭据解析与出站端口，阻断实际网络。每个接口先测无凭据，再提供替身解析器，340 个涉及凭据的接口另测环境变量回退，共 **1,462 次读取**。

- 338 个必需接口未配置时均返回 `unconfigured`，出站调用为零。196 个可匿名 HTTP 接口均到达替身端口，模拟 401 返回 `upstream-error`。26 个匿名 TCP 接口到达替身端口，本地静态接口成功返回。
- 340 个可用凭据的接口均按预期引用和工作区调用解析器，解析结果优先于裸环境变量，解析不到时可用环境替身。模拟带凭据 HTTP 401 均返回 `unconfigured`，上游错误消息中的替身值未回显给读取方。其他接口未携带替身值。
- Yahoo RSS 开关关闭时没有注册，开启后进入清单。以上结果验证本地分支与错误分类，未验证真实凭据、套餐、联网成功率或服务端配额。
