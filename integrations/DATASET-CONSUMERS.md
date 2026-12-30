# 无直接场景绑定的 dataset 去向

本次复核 [D5 总表](DATASET-AUDIT.md) 中的 290 个无直接绑定接口，覆盖 39 个 provider，包括默认关闭的 Yahoo RSS。[逐接口清单](dataset-consumers.csv) 使用 `dataset` 作为关联键，列出具体入口、源码位置、同名场景和离线验证参数。

**原先待确认的 284 个中，3 个供执行器按环境或策略权限选取，281 个只确认了通用按需入口。** 加上此前已定位的 6 个宿主读取，共 9 个有专用消费路径。没有发现已有固定页面声明了这 290 个 ID，却因漏绑而无法取得候选的实例。

| 去向 | 接口数 | 入口与适用范围 |
|---|---:|---|
| 自动化事件 | 2 | [事件源](../packages/dsh-invest-schedule/src/host/event/sources.ts) 通过 `investReads.dataset` 读取巨潮公告、东财业绩预告 |
| ETF 资金流 | 4 | [行情聚合](../packages/dsh-invest-market/src/host/etf-dataset.ts) 和[深市回填](../packages/dsh-invest-market/src/host/etf-shenzhen.ts) 组合东财基金份额、深市历史份额、腾讯份额和历史行情，页面读取聚合结果 |
| 执行器查询 | 2 | [执行器动作](../packages/dsh-invest/src/host/trading/executor-actions.ts) `executor.read_market` 的账户查询分支通过 [market.publicDataset](dsh-invest-provider-binance/src/shared/manifest.ts) 选取 `binance:usdm-public` 或 `binance:usdm-testnet` |
| 外部策略订阅 | 1 | [策略入口](../packages/dsh-invest/src/host/trading/executor-strategy-market.ts) 接受 `kind: "dataset"` 且 key 仅含 dataset 的公开订阅。此次仅 [binance:usdm-settlements](dsh-invest-provider-binance/src/host/usdm-market.ts) 声明了 `strategyPublic` |
| 通用按需 | 280 | 可按 ID 诊断、由宿主插件读取、由用户在画布中配置。没有找到专用的预设消费方 |
| 可选按需 | 1 | [yahoo:finance-news](dsh-invest-provider-yahoo/src/index.ts) 仅在 `DSH_INVEST_YAHOO_PRIVATE_RSS=1` 时注册。遵守[来源标注与私人阅读限制](dsh-invest-provider-yahoo/src/host/rss.ts) |

对 9 个专用路径，按已确认的用途验收宿主动作、聚合逻辑或订阅权限。D5–D8 的独立页面验收不适用。其余 281 个分布在 36 个包，按需读取与订阅已测。未找到固定页面，独立场景和固定页面项按现有用途记为不适用。通用入口的可达性不能证明产品已有对应功能，也不排除仓库外的使用者。

## 通用入口怎样使用

1. **本机诊断**。按宿主部署的访问要求，先读 `GET /dsh-invest/datasets`，在目录核对 ID、参数和配置。再读 `GET /dsh-invest/datasets/<编码后的 ID>?params=<编码后的 JSON 对象>`。[诊断路由](../packages/dsh-invest/src/host/invest/datasets/routes.ts) 只接受回环请求，调用 Reader 时不传工作区。依赖工作区凭据的接口优先用下面的宿主入口。不要把凭据放入查询参数。
2. **宿主插件**。用 [investReads.dataset](../packages/dsh-invest/src/host/invest/reads.ts) 传入 ID、参数和 `{ workspace, signal }`。按 `ok` 检查数据或错误码，留意 `asOf` 和 `stale`。例如用 `openfigi:map` 查询时，参数可填 `{"idType":"ISIN","idValue":"US0378331005","limit":5}`。
3. **画布的自定义订阅**。已安装画布时，用户可在[订阅对话框](../packages/dsh-invest-canvas/src/client/components/dialogs.tsx)填写 ID 与 JSON 参数，也可通过 [canvas.add_card 或 canvas.set_subscription](../packages/dsh-invest-canvas/src/host/actions.ts) 配置 `subscription`。[解析器](../packages/dsh-invest-canvas/src/host/resolve.ts) 优先选择有候选的 scene，否则查 dataset。可解析不保证[通用卡片](../packages/dsh-invest-canvas/src/client/cards/format.ts)能解释所有嵌套字段。新增固定业务页面仍按场景流程接入。
4. **动作与 CLI**。[常规 CLI](../apps/dsh-invest-cli/src/client.ts) 投影宿主动作，没有发现通用的 `dataset.read` 命令。画布动作保存订阅配置，实际订阅由打开的卡片发起。[执行器 CLI](../apps/dsh-invest-cli/src/executor-call.ts) 读行情及订阅需相应执行会话、权限和参数。[按账户查询](../packages/dsh-invest/src/index.ts) 需要 `accountId` 和 `query`，例如 `{"kind":"time"}`。回测账户不走该路径，`bars` 走行情路由。外部策略公开订阅的限制只适用于该权限面。

## 为何不能按名称直接补绑定

12 个接口的本地名与 14 个场景匹配关系可在 CSV 的“同名场景”列筛选。实际绑定前仍需核对市场、参数、版本和字段。下列差异说明直接绑定可能传错数据。

| 同名项 | 需核对的差异 |
|---|---|
| BaoStock 的 `balance`、`cash-flow` | [偿债能力和现金流量指标](dsh-invest-provider-baostock/src/host/datasets.ts) 与行情页的[资产负债表、现金流量表](../packages/dsh-invest-market/src/shared/research-scenes.ts) 需核对科目完整性和报告期 |
| Finnhub、FMP 的 `index-constituents` | [详情入口](../packages/dsh-invest-market/src/client/instrument-link.ts) 提取国内指数代码。[FMP](dsh-invest-provider-fmp/src/host/datasets.ts) 使用美股指数标识，Finnhub 参数名为 `ticker` |
| Finnhub、Yahoo 的 `financials`，Finnhub 的 `fund-profile`、`ipo-calendar` | 与[详情页](../packages/dsh-invest-market/src/shared/instrument-scenes.ts)、[研究页](../packages/dsh-invest-market/src/shared/research-scenes.ts)及首页分别核对标的标识、市场、报告期和发行状态 |
| Finnhub 的 `countries` | [世界应用](../apps/dsh-invest-app-world/src/index.ts) 使用 World Bank 国家与地区标识及 `countries` 数组，需先核对代码体系 |
| Massive 的 `option-chain`、`option-contracts`、`futures-contracts` | 详情期权链要求月份集合、行权价、方向和逐行代码。合约目录还需核对市场与标的筛选 |

CSV 的“复用说明”另列已核实的同源实现及使用限制。例如同花顺报价与历史行情直接调用[价格端点](dsh-invest-provider-ths/src/host/prices.ts)，腾讯逐笔流和 dataset 复用[逐笔读取器](dsh-invest-provider-tencent-finance/src/host/orderbook-stream.ts)。这些调用没有通过对应的 dataset ID。核心的[数据源说明](../packages/dsh-invest/src/client/provider-catalog.ts) 中提到的 `tencent:ticks`、`sina:adjust-factor` 也只是文案。

## 离线复核

本轮 [SQLite 与 Chrome 回放](../scripts/tools/dataset-replay.mjs)读取更新后的总表，逐项验证 290 个按需入口的快照恢复。Massive 的 7 个合约与货币示例已跟随总表更正。下列路由和画布测试来自上轮，使用的是隔离读端。

- 在真实注册表上加载 51 个提供 dataset 的包及行情、首页、日历、世界和产业链。按 `binding.source` 排除已绑定项，另查场景的 `accept`、`order`、首页卡片、跨包字面量、动态读取点、动作注册与 CLI 转发。只在隔离进程开启可选 RSS。核对两项 `publicDataset` 映射与一项 `strategyPublic` 声明。
- 按 CSV 每行的离线参数，保留声明并将 `read` 替换为返回当前 ID 和参数的函数。逐项检查目录可见、回环 GET 与宿主读取返回原值，再经画布 `normalizeSubscription` 和 `resolveSubscription`、[Mux 规划器](../packages/dsh-invest/src/host/mux/kinds/dataset.ts)、Hub、Reader 订阅并退订。三条路径各 290 项通过，分别命中无工作区、宿主工作区、画布工作区。未注册 ID 的 GET 返回 404，画布解析无结果。
- 定向 Vitest 共 31 项通过。核心的 `host/invest-reads.spec.ts`、`host/invest/datasets/routes.spec.ts`、`host/mux/kinds/dataset.spec.ts` 共 28 项，画布的 `host/routes.spec.ts` 仅选“订阅解析”1 项，币安的 `apply.spec.ts` 2 项。
- 离线参数用于验证路由传递，没有逐项验证真实上游语义、凭据、页面显示、策略执行或用户实际使用频率。没有发起下载、创建画布或写入执行会话。
