# 外部策略接入 Paper

在仓库根目录构建插件和 CLI。需要 Node.js、pnpm、安装好的 DSH 以及可用的工作区依赖。

```sh
pnpm --filter dsh-invest build
pnpm --filter dsh-invest-provider-binance build
pnpm --filter dsh-invest-cli build
node e2e/backtest/smoke.mjs
node e2e/backtest/tls.mjs
node e2e/backtest/jointquant.mjs
```

`smoke.mjs` 在隔离的 DSH_HOME 中加载核心和 Binance Provider。REST、WebSocket 和 CLI 共用一个 Paper 账户。用例核对接入权限、两策略绑定、交易、风控拒绝、分页补读、消息、成交订阅、撤销和密钥轮换。Agent 发件人由测试通过已认证的宿主动作指定。回复、广播和离线分支另由 `executor-participants.spec.ts` 的投递端口测试覆盖。

`tls.mjs` 需要 OpenSSL 命令行。它生成一张临时证书，以 DSH 自带的 `--tls-cert` 和 `--tls-key` 启动 HTTPS，在回环地址上复用同一套 HTTP、WS 和 CLI 验收，并验证不可信证书与主机名不匹配均被拒绝。只有测试子进程信任临时证书。

`jointquant.mjs` 默认从相邻的 JointQuantStrategyEvolution 运行 `scripts/dsh_invest_trading.py`。可以用 `JOINTQUANT_ROOT` 指向其他检出位置。需要该项目的 Python 环境和本地数据，包含 347 所需的 2026-01-01 窗口及前一个月预热数据。脚本按 15 分钟推进七轮，使用策略项目自己的历史面板计算信号。最后一次成交后丢弃客户端回执，重启宿主，再按客户单号找回成交。客户端保留未确认订单，遇到未知结果会停止，绝不自行补单。

两套测试只在 DSH 子进程内以本地公开行情样本代替交易所 HTTP 和行情流。订单、风控、撮合、持仓、手续费、流水和落盘恢复均由插件实际执行。这里验证策略执行接入，不衡量历史收益或交易所行情一致性。报告在控制台打印的 `.tmp/backtest/external-*/` 下。只分享 `protocol-report.json` 或 `paper-report.json`，不要分享包含临时凭据和宿主端点的整个目录。

## 连接已有执行会话

宿主启动前将 `DSH_INVEST_EXECUTOR_KEYS_FILE` 指向部署者控制的配置文件。没有配置时不开放策略入口。每个会话一项，工作区和密钥文件使用绝对路径，文件只允许宿主账户读取。示例中的路径和会话 ID 需要替换为本机值。

```json
[{
  "executorSessionId": "es_demo",
  "workspace": "D:/work/trading",
  "origin": "http://127.0.0.1:8080",
  "keyFile": "D:/secrets/es_demo.key"
}]
```

用安全随机数生成器生成至少 32 字节随机值并编码为十六进制，将单行密钥保存在 keyFile 里。部署进程只把该会话的密钥传给可信策略。多个持有者拥有同等账户权限，实例 ID 只用来路由与归因，不提供持有者之间的身份隔离。主机名和端口必须与 origin 一致。明文仅限回环地址。远程需要宿主直接提供 HTTPS/WSS，转发头不会被当作 TLS 证明。

策略环境设置 `DSH_INVEST_URL` 为上面的 origin，`EXECUTOR_SESSION_API_KEY` 为密钥内容，`DSH_STRATEGY_SESSION_ID` 为实例 ID。不要将密钥放进命令行、URL 或 action 参数。使用与会话一致的 expectedMode，先核对账户和可用动作。

```sh
dsh-invest call executor.link --json --args '{"executorSessionId":"es_demo","strategy":{"kind":"strategy","strategySessionId":"s1","strategyId":"example","version":"dev","expectedMode":"paper"}}'
dsh-invest call executor.snapshot --json --args '{"executorSessionId":"es_demo","detail":"full"}'
```

HTTP 请求使用 `Authorization: Bearer <EXECUTOR_SESSION_API_KEY>` 和 `X-Strategy-Session-Id: s1`。WS 在 `/dsh-invest/mux` 升级时带 Bearer，发送协议 2 的 hello 和 executor.link 请求，随后连接沿用实例身份。具体请求见 `smoke.mjs`。断线不解除绑定。重连后用相同声明注册，主动读取快照、收件箱、订单和成交。事件按 `lastSeq + 1` 继续补读。共享 WS 通知只提示新事件，定向消息和行情在 `executor.events` 中指定 `includeData: true` 获取。宿主重启后重新订阅公开行情。明确解除的实例 ID 不能重新注册。

账户能力以快照的 reads、订单表单和动作列表为准。Binance USDⓈ-M Paper 采用单向净仓和下单时选择杠杆。空仓时表单的 order-default 表示默认倍数。流水由提供该能力的执行器随状态写入，可分页读取。未提供的双向仓位、单独改杠杆、交易所外部转账等能力不能据此推断。
