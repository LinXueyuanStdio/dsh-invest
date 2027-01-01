# 外部策略接入 Paper

## 金融上下文验收

构建 dsh-invest、Binance 和腾讯财经 provider 后运行 `node e2e/backtest/financial-context.mjs`。
隔离宿主用脚本驱动真实 Agent 与 invest_action，并用公开样本替换网络数据。
用例覆盖市场目录、股票永续发现、批量报价、杠杆与费率、数据集、研究订阅、模拟账户资产和策略归因，不发订单。

## 直接启动 JointQuant 实时 Paper

在目标执行会话的「策略」页创建一把 API Key。安装好 JointQuant 的 Python 依赖后，可以从任意目录启动。示例使用 Windows PowerShell。

```powershell
python "D:\Document\Github\LinXueyuanStdio\JointQuantStrategyEvolution\scripts\dsh_invest_trading.py" "D:\Document\Github\LinXueyuanStdio\JointQuantStrategyEvolution\version\347_deep_ext_gate\strategy.py"
```

在隐藏输入提示中粘贴密钥。自动化可提供 `EXECUTOR_SESSION_API_KEY`。也可在策略路径后直接传入密钥或使用 `--api-key`，但命令行可能保留在历史和进程列表里。新签发的密钥包含宿主地址和会话 ID，服务端校验整把密钥。旧密钥需要指定 `--url` 和 `--executor-session`，也可重新签发。宿主地址变化后，用 `--url` 或 `DSH_INVEST_URL` 指明可信的新地址。

脚本自动选择唯一的 Binance USDⓈ-M Paper 账户。多个符合条件的账户需要 `--account`。实例 ID 由会话、策略路径和源码版本生成，重连可用 `--instance` 指定已有实例。检查点默认保存在 `~/.dsh/invest/strategy-clients/`。脚本通过执行器获取实时行情，按策略声明预热，启动时不会为已经收线的历史信号补单。使用 `--check` 只验证连接、数据和策略计算。提供成对的 `--start` 与 `--end` 才会读取本地回放数据。

## 复跑第一步验收

在仓库根目录运行。需要 Node.js、pnpm、已安装的 DSH 和工作区依赖、OpenSSL 命令行、JointQuant 项目的 Python 环境及其本机数据。NautilusTrader 使用独立解释器，避免改变策略项目原来的依赖。下面是 Windows PowerShell 的示例。本机验收使用 Python 3.13 和 NautilusTrader 2.0.0rc12。

```powershell
pnpm --filter dsh-invest build
pnpm --filter dsh-invest-provider-binance build
pnpm --filter dsh-invest-cli build

uv venv --python 3.13 .tmp/backtest/nautilus-env
uv pip install --python .tmp/backtest/nautilus-env/Scripts/python.exe nautilus-trader==2.0.0rc12
node e2e/backtest/acceptance.mjs
```

已有环境可直接指定 `NAUTILUS_PYTHON` 和 `JOINTQUANT_PYTHON`。后者默认用 `python`。JointQuant 默认取相邻的 `../JointQuantStrategyEvolution`，可用 `JOINTQUANT_ROOT` 覆盖。需要该仓库中的 `scripts/dsh_invest_trading.py`、`version/347_deep_ext_gate` 和 2026-01-01 之前一个月到当日 10:00 的策略面板。任一依赖缺失会导致对应验收失败。

各场景可用 `node e2e/backtest/<文件名>` 单独运行。它们启动独立 DSH 宿主并安装构建产物。公开行情 HTTP 与 WS 在宿主测试进程内使用固定样本。真实插件执行风控、撮合、账务、消息和重启恢复。所有交易只进 Paper。

这些脚本独立于 Playwright 套件，不用 `DSH_E2E_PATH` 选择。固定行情用于复现策略执行，不证明公网行情可达。

| 入口 | 如何验收 | 可复核产物 |
| --- | --- | --- |
| `smoke.mjs` | 无 Agent 直连、越权拒绝、行情、交易、撤销、轮换。另一个会话内让读端离线、写端成交，重启宿主后逐页核对事件、回执、成交、持仓和对账，再检查 IOC 减仓 | `protocol-report.json` |
| `collaboration.mjs` | 真实 DSH 会话和 `invest_action`，仅模型推理使用本地脚本。两名 Agent 与独立的 WS、REST、CLI 进程共用账户。核对发件人、收件人、队列、撤单竞态、解除绑定和另一个低余额账户的拒单 | `collaboration-report.json` |
| `tls.mjs` | 生成临时证书，以 DSH 自带 HTTPS/WSS 重跑以上两组。验证不受信、地址不符和非本机允许地址的明文拒绝。跨地址用回环网段第二源地址 127.0.0.2，无需对公网监听 | 每组独立报告 |
| `nautilus.mjs` | 启动独立 Python 进程运行 NautilusTrader 的 `LiveNode` 和 `ExecutionClient`。框架风控使用自行提供的报价。单标的示例验证限价挂单、撤单、市价买入、手续费及三类状态报告。外部卖一价 1.26，Paper 成交价 1.25 | `nautilus-report.json` |
| `jointquant-direct.mjs` | 在隔离宿主里仅传入策略文件和 API Key，等待下一根分钟线，验证自动接入、拉取行情、决策、提交和确认成交 | 进程输出和会话快照 |
| `jointquant.mjs` | 使用 347 自有行情与策略代码，每 15 分钟推进一轮。第一单已入队时在客户端读取响应正文前中断。等 Paper 订单终结后重启并补查。最后一轮再丢弃本地确认，验证只恢复未决项。按页复核资金流水与现金变化 | `paper-report.json` |
| `jointquant-ui.mjs` | 独立运行，使用本机 Chrome 和支持直接执行 TypeScript 的 Node.js。从脚本化 Agent 建立的会话进入「策略」页，核对 347 的实例、版本、每笔动作 ID 和受理结果，再切换到「成交历史」逐笔核对成交 ID | `strategy.png`、`strategy-narrow.png`、`automation-draft.png`、`strategy-detail.png`、`strategy-document.png`、`strategy-reports.png`、`strategy-multi.png`、`full.png`、`fills.png` |

控制台打印各报告所在的 `.tmp/backtest/external-*/` 路径。报告保存经过筛选的业务字段，不含认证头。测试检查宿主日志、对话和命令输出，结束时清理会话密钥文件。工作目录仍有宿主端点和会话记录，请只分享经过检查的报告。回环地址测试不覆盖物理网络、防火墙、反向代理或公网证书部署。

## 连接已有执行会话

用户从执行会话的「策略 → API Key」创建具名密钥，复制创建结果并交给可信进程。每个会话可签发多把。每把密钥可以供多个实例使用，持有者共享账户权限。需要单独撤销的接入方请分别签发。列表仅返回 apiKeyId、名称、尾号和创建时间。密钥摘要和元数据保存在所属执行会话的 `session.sqlite`，与订单、事件和调用记录共用同一数据库。升级时按工作区和会话迁入旧摘要，原密钥继续有效。宿主只在内存里维护路由索引，鉴权时仍查会话库。

已绑定的 Agent 可通过 `invest_action` 管理密钥。

```json
{"name":"executor.api_key.create","args":{"executorSessionId":"es_demo","name":"research"}}
{"name":"executor.api_key.list","args":{"executorSessionId":"es_demo"}}
{"name":"executor.api_key.delete","args":{"executorSessionId":"es_demo","apiKeyId":"<apiKeyId>"}}
```

创建成功时，`invest_action` 直接在结果的 `apiKey` 字段返回一次完整密钥。工具结果可能保留在 Agent 会话历史里，请妥善保存密钥，避免在回复和日志中复述。丢失后请重新签发。外部策略不得通过 Bearer 调用管理接口。删除后原密钥不能再发请求，使用它的 WS 连接会断开。现有持仓、委托和策略绑定不变。轮换时先创建新密钥，再切换客户端，最后删除旧密钥。

REST 和 WS 客户端可自行选取凭据存储方式。宿主仅接受与自身相符的 Host 和端口。明文仅限回环地址，远端需要直接使用 HTTPS/WSS，转发头不能作为 TLS 证明。下方的 CLI 示例通过进程环境传入已签发的密钥 `EXECUTOR_SESSION_API_KEY`、宿主地址 `DSH_INVEST_URL` 与实例 ID `DSH_STRATEGY_SESSION_ID`。不要将密钥放进命令行、URL 或 action 参数。使用与会话一致的 expectedMode，先核对账户和可用动作。

```sh
dsh-invest call executor.link --json --args '{"executorSessionId":"es_demo","strategy":{"kind":"strategy","strategySessionId":"s1","strategyId":"example","version":"dev","expectedMode":"paper"}}'
dsh-invest call executor.read_snapshot --json --args '{"executorSessionId":"es_demo","detail":"full"}'
```

HTTP 请求使用 `Authorization: Bearer <EXECUTOR_SESSION_API_KEY>` 和 `X-Strategy-Session-Id: s1`。WS 在 `/dsh-invest/mux` 升级时带 Bearer，发送协议 2 的 hello 和 executor.link 请求，随后连接沿用实例身份。具体请求见 `smoke.mjs`。断线不解除绑定。重连后用相同声明注册，主动读取快照、收件箱、订单和成交。事件按 `lastSeq + 1` 继续补读。共享 WS 通知只提示新事件，定向消息和行情在 `executor.list_events` 中指定 `includeData: true` 获取。宿主重启后重新订阅公开行情。明确解除的实例 ID 不能重新注册。

账户能力以快照的 reads、订单表单和动作列表为准。Binance USDⓈ-M Paper 采用单向净仓和下单时选择杠杆。空仓时表单的 order-default 表示默认倍数。流水由提供该能力的执行器随状态写入，可分页读取。未提供的双向仓位、单独改杠杆、交易所外部转账等能力不能据此推断。

## 从执行会话读取行情

完成绑定后，WS、CLI 和 Agent 的 `invest_action` 用 `executor.read_market`。查现价和规格传 `executorSessionId` 和 `instrument`。查执行器行情时传 `executorSessionId`、快照里的 `accountId` 和 `kind`，按需附上标的、周期与时间范围。账户决定 Provider 和交易环境，客户端不能指定上游地址或凭据。

```sh
dsh-invest call executor.read_market --json --args '{"executorSessionId":"es_demo","accountId":"paper-a","kind":"bars","instrument":{"venue":"binance","market":"linear-usdt","ticker":"BTC/USDT:USDT"},"timeframe":"15m","limit":100}'
```

REST 用 `GET /dsh-invest/executor-sessions/{executorSessionId}/market`，将示例中的其他字段交给 URL 参数编码器，`instrument` 先序列化为 JSON。WS 的 `call` 帧和 Agent 直接传上面的参数对象。未实现该接口的执行器返回 `unsupported`。

| kind | 结果 |
| --- | --- |
| `time` | 交易所的 `time`，Unix 毫秒 |
| `instruments` | 合约列表、交易状态、计价资产与数量和价格约束 |
| `marks` | 各标的的标记价和观测时间 |
| `fundingIntervals` | 交易所公布的资金费结算间隔，单位为毫秒 |
| `funding` | 指定 `instrument` 已结算的资金费率及时间 |
| `bars` | 指定 `instrument` 和 `timeframe` 的 OHLCV、计价成交额、成交笔数和主动买入量额 |

各响应携带 `kind`，列表在 `items`。后两项可传含端点的 `from`、`to`（Unix 毫秒）和 `limit`（默认 500，最多 1000）。前向翻页从上页最后一条的 `time + 1` 开始。最新一根 K 线可能尚未收盘，策略按自己的时钟决定可用字段。推送继续使用 `executor.subscribe` 和 `executor.list_events`。

行情走已有 Provider 服务。K 线走 HostFeed 和 venue 的 history。时间、产品规则、标记价与资金费率走共享 DatasetReader，由市场声明的 `publicDataset` 提供。Testnet 按 `testnetVenue` 选测试网，缺失时拒绝读取。执行器插件无需另写行情客户端。

Agent 用 `executor.subscribe` 订阅会话行情，例如 `{"executorSessionId":"es_demo","kind":"bars","instrument":{"venue":"binance","market":"linear-usdt","ticker":"BTC/USDT:USDT"},"timeframe":"15m"}`。退订时向 `executor.unsubscribe` 传入 `executorSessionId` 和 `subscriptionId`。

持执行会话密钥的外部策略通过 REST `POST /subscribe` 订阅实时行情，例如 `{"kind":"bars","key":{"venue":"binance","family":"perp","contract":{"margin":"linear","settle":"USDT"},"symbol":"BTCUSDT","timeframe":"15m","closedOnly":true}}`。策略提交时携带唯一的 `actionId`，按返回的 `subscriptionId` 在 `executor.list_events` 中筛选 `plugin:strategy-market`，结束后调用 `POST /unsubscribe`。先用 `executor.list_inbox` 按 `actionId` 查到最终的 `accepted`，入队时的 ID 仅用于关联。只在当前订阅下游过滤未收线帧，其他消费者仍可接收盘中更新。上游确认收线时为 `meta.closed`，轮询源跨入下一根后投递上一根最后快照时为 `meta.inferredClose`。订阅随宿主停止，重启后需重新订阅。

JointQuant 的 `scripts/dsh_invest_trading.py` 从配置和市场状态选出全部可交易标的，用 `POST /subscribe` 持续订阅。按工作区和行情身份复用 MuxBroker、InvestHub 和 Provider 连接。完整轮次只读订阅事件和账户快照。`executor.read_market` 仅用于启动预热和修补缺失数据。

```json
{"kind":"bars","key":{"venue":"binance","family":"perp","contract":{"margin":"linear","settle":"USDT"},"symbols":["BTCUSDT","ETHUSDT"],"timeframe":"15m","boundariesOnly":true}}
```

- 每组使用一个 `subscriptionId`，最多 512 个不同标的。批量使用 `symbols`，开启 `boundariesOnly` 或 `closedOnly` 二选一。按组退订，不影响其他订阅者。
- 批量结果在 `plugin:strategy-market` 的 `data.frames`，每帧携带 `symbol`，单个标的仍用 `data.payload`。按 `seq` 读取连续区间，每页跨度至多 200，避免尾页截断。按标的和开盘时间去重，保留 `meta.first` 的开盘价和 `meta.closed` 的完整终帧。
- 已结算资金费率用 `{"kind":"dataset","key":{"dataset":"binance:usdm-settlements"}}`，由 DatasetHub 共享读取。该接入点只接受 Provider 明确开放的无参公开数据集。
- 默认等待所有标的的真实开盘价。像 347 一样在 `generate_signals` 显式声明可选关键字参数 `resolve_open` 的策略，收到全部终帧后即可计算。当前行没有成交的标的开盘价为 NaN。要用时调用 `resolve_open(symbol)`，由客户端等待订阅首帧，超过执行窗口则放弃本轮。信号确认后，下单也必须有真实开盘价。
- Paper 验收检查本轮收线数、开盘数、补缺标的数及决策延迟。正式脚本沿用已有持仓与委托对账，未完成的 K 线仅暴露开盘价。

REST 路径仍用资源名，如 `GET /actions`、`GET /market`、`GET /events`，对应的动作名为 `executor.list_actions`、`executor.read_market`、`executor.list_events`。

## 运行、断线和协同

1. 用户或 Agent 创建执行会话。用户或已绑定的 Agent 为接入方签发 API Key。外部进程不需要邀请，直接用自己的实例 ID 注册。一个执行会话可以关联多个 Agent 和多个策略。切换 Agent 前先定向解除原关联。相同策略跨会话运行时应另开实例。
2. 先读取 `executor.read_snapshot` 的完整结果。按账户检查环境、`reads`、`positionsComplete`、`observedAt`、可用动作及完整目标。精简快照截断的持仓不能用来推断空仓。当前宿主的工作区与全局执行栈共享关联检查，独立宿主之间没有分布式锁。
3. 在提交前保存动作 ID 和客户单号。收到 `queued` 后用 `executor.list_inbox` 指定 `actionId`，可跨状态精确查回执。成交依据是 `executor.list_orders` 和 `executor.list_fills`。任何参与者都可能改变余额或撤销挂单。失败后重新获取账户事实，再由策略决定是否发新动作。
4. 为每个实例保存独立的事件进度。请求 `fromSeq=lastSeq+1`、`toSeq=min(lastSeq+limit,asOfSeq)`，区间两端都包含在内。返回的是范围内的尾页，补读时每段不能超过 limit。逐段确认序号连续，再持久化进度。成交按 fillId 去重，流水按 ledgerEntryId 去重。委托查询遇到订单簿变化时重新开始分页。
5. Agent 和策略通过 `executor.submit` 提交 `message.send`，目标为 `{ "kind": "compose" }`。单 Agent 可默认投递，多 Agent 必须指定收件人或显式广播。用 `replyTo` 指向收到的动作 ID。发件人已解绑时回复会被拒绝。消息送达与模型执行结果分开核验。

## 第三方策略主动上报

策略实例完成 `executor.link` 后，可以通过 `ExecutorSessionApi.report(executorSessionId, participant, report)` 提交运行信息。外部进程沿用交易请求的会话密钥与实例身份。多个进程共享会话密钥时互相信任，实例 ID 用于归因。不要在上报内容里放密钥、个人信息或私有指令。会话内有读取权限的参与者可以看到这些内容。

```http
POST /dsh-invest/executor-sessions/es_demo/report
Authorization: Bearer <EXECUTOR_SESSION_API_KEY>
X-Strategy-Session-Id: s1
Content-Type: application/json

{
  "report": {
    "kind": "decision",
    "summary": "价差未达到开仓阈值，保留当前持仓",
    "cycleId": "window-52",
    "observedAt": 1767225600000,
    "metrics": [{"name":"价差","value":1.7,"unit":"bp"}]
  }
}
```

同一连接的 WebSocket 调用与 CLI 示例可独立使用。WebSocket 必须先在当前连接注册实例。

```json
{"ch":"call","id":"report-7","name":"executor.report","args":{"executorSessionId":"es_demo","report":{"kind":"status","summary":"订阅就绪"}}}
```

```sh
dsh-invest call executor.report --json --args '{"executorSessionId":"es_demo","report":{"kind":"log","level":"warning","summary":"缺少一个数据分区"}}'
```

- 必填 `kind` 与单行 `summary`（最多 400 字符）。类型为 `status`、`decision`、`signal`、`metric` 或 `log`。可选 `level` 为 `info`、`warning` 或 `error`。
- 策略自行定义可选的 `cycleId`（最多 96 字符）和策略时间 `observedAt`（Unix 毫秒）。`metrics` 可带 1 至 8 项，名称最多 48 字符，值为有限数字，可选单位最多 16 字符。`metric` 类型必须带指标。字段按白名单校验，身份只取自连接或请求头。
- 成功返回 `{ "ok": true, "executorSessionId": "es_demo", "strategySessionId": "s1" }`。每次调用在会话串行写入队列里核验当前绑定，追加一条 `plugin:strategy-report` 事件。报告不会下单、修改账户、发消息或触发审批。响应丢失时先查事件再决定是否重发，重复上报会保留多条记录。
- 完整快照或 `executor.read_snapshot` 的 `include: ["strategyReports"]` 取得每个绑定实例最近 24 条，按会话序号 `seq` 从新到旧展示。没有报告时可省略该字段。断线保留绑定，解除绑定后历史仍可通过 `executor.list_events` 按事件类型和序号读取。接收时间 `receivedAt` 由执行会话记录。上报只代表进程自述，不能证明持续在线或实际成交。
- 策略页按执行会话创建时指定的工作区 `strategyId` 展示当前 `strategy.md`。外部实例声明的 `strategyId` 和 `version` 单独展示，无权指定本机文件。自动交易计划由宿主单独管理。

`jointquant-ui.mjs` 创建一份测试用会话说明。其外部客户端从原始 Python 脚本的 JSON 行读取真实轮次，用上面的 REST 接口上报。第二个独立进程在页面打开期间通过 WebSocket 接入并上报状态，验证无需刷新即可切换、区分动作和解除绑定。用例不会修改相邻仓库的策略实现。

## JointQuant 调用核对

以下只描述此处选用的 Binance USDⓈ-M Paper。其他执行器按完整目标的实际能力判断。示例的 347 交易分支只生成市价意图，IOC 和按单撤销在独立协议场景验收。缺失能力、字段和断连的验证见 `jointquant_contracts.py`，它逐项改变真实快照或表单，也注入成交缺项与重复记录。

| 原客户端 | 对应读取或写入 | 验收边界 |
| --- | --- | --- |
| get_account | executor.read_snapshot | 检查 USDT、观测时间、权益、现金、可用余额、初始与维持保证金 |
| get_position_risk | snapshot.positions、executor.read_order_form | 单向仓使用有符号数量，空仓的 order-default 是下单默认值，持仓时读 position |
| get_position_mode | effectivePositionMode | 只接受确认的单向模式，拒绝双向仓。Paper 不宣告切换仓位或保证金模式的动作 |
| fetch_exchange_info / get_exchange_info | 策略自己的标的池、executor.read_order_form | 校验所用单型、数量单位、步长、最小量和最小名义金额。保留策略的行情来源 |
| get_leverage_bracket | 表单的 leverage 范围 | 没有分档限仓表，不支持依赖档位的算法。最大倍数不能替代名义金额分档 |
| change_leverage | order.place 的 leverage | 支持按单选择。不提供单独调杠杆动作。确认的固定值不匹配时停止 |
| post_order | executor.submit → order.place | 市价、单向 reduceOnly 和 IOC 限价退出。未成交 IOC 不遗留挂单 |
| query_order | executor.list_orders | 有客户单号时可找回终结单，确认原量、累计量、均价和回执 |
| get_open_orders | executor.list_orders，openOnly=true | Paper 的账户范围覆盖此执行账户，包含其他参与者的挂单 |
| cancel_all_open_orders | order.cancel，逐单复查 | 无批量原子保证，启动时不擅自清空共享账户 |
| get_account_trades | executor.list_fills | 逐笔核对客户单号、成交 ID、数量、价格、费用和币种 |
| get_income_history | executor.list_ledger_entries | 按时间分页，核对佣金与已实现盈亏。资金费由 Provider 定向测试覆盖。未实现外部转账 |

## 其他环境与 Managed 接线评审

Testnet 和 Live 使用构造的账户与执行清单验证模式、读取范围和关联拒绝。风险门在连接可写且启用人工审批时对策略限价单要求审批，Live 市价单按既有规则直接拒绝。对应测试是读取包的 `api.spec.ts`、宿主的 `executor-session-service.spec.ts` 与 `executor-session-risk.spec.ts`。不接交易所私有接口，也不把会话范围的历史宣称为交易所账户全量记录。

Cordis 托管插件只需维护策略描述、版本、入口、运行参数和凭据引用。插件启动一个独立 Node.js 子进程，按白名单传入执行会话地址、会话 ID、实例 ID 和该会话密钥。禁止把宿主令牌、模型凭据、交易所密钥或整个父进程环境转交给策略。密钥不进入参数、插件描述和日志。子进程与外部进程遵循相同的关联、能力发现、排队、审批、消息和补读规则。

插件卸载时停止本插件启动的子进程并清理监听。进程退出保留绑定，使用同一版本和实例 ID 恢复。换版本时使用新实例，明确退役时才解除旧实例。多个策略共享密钥，密钥轮换由部署方协调，单个插件不应自行轮换。第一步到此完成接口评审，未引入托管调度器或策略研究动作。
