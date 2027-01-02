# 合并推送：真实 DSH 里的「一条上游连接」

这条故事回答的是单元测试回答不了的问题：**在真的 DSH 页面里开图、开盯盘之后，
宿主到底挂了几条到交易所的 WebSocket？**

## 用户故事

| 故事 | 用户行为轨迹 | 关键断言 / 证据 |
|---|---|---|
| **一只工作区一条上游连接** | 起一个只统计 CONNECT 的本地代理并写进工作区 `settings.json` → 进交易 → 建策略（白名单 `BTC/USDT, ETH/USDT`）→ 用界面创建 `paper:binance:spot` 会话（自带 10000 起始资金）并启动 → 等盯盘订阅 → 回图表 | `data-stream.binance.vision:443` 的 CONNECT 隧道在采样窗口内峰值为 1：等它出现 → 采样 15 秒峰值 ≤ 1 → 图表起来后仍是 1 |

## 为什么用代理数，而不是 `lsof`

合并推送的收益是**宿主侧的连接数**，浏览器里看不见。第一版用 `lsof -p <宿主 pid>`
数，但在这台机器上 Playwright worker 里的 `lsof` 看不到 e2e 宿主进程的 socket
（同一条命令在 shell 里能看见，能看到系统其它 daemon）。代理是这里唯一稳定的观测点，
而且它测的正是用户真实走的路径：宿主按设置走 `CONNECT` 隧道 → 交易所。

代理只做三件事：读 `CONNECT host:port`、回 `200`、双向 `pipe`。**`CONNECT` 头可能和
TLS ClientHello 粘在同一个包里**，所以必须按 `\r\n\r\n` 切开、把剩下的字节原样转给
上游 —— 多转一个字节就是 `tls_get_more_records: packet length too long`。

## 为什么要从界面创建执行会话

策略可以预置，执行会话走界面。直接用 HTTP 创建缺少 `sessionId` 时，盯盘可能按默认工作区解析代理，导致本地代理统计不到连接。

- 先用 `realpathSync.native` 规范化工作区路径。Windows 短路径和 macOS 的 `/var` 符号链接可能让设置写到另一个存储。
- 先用 `page.request.get` 换取认证 cookie，暂不加载页面，防止 Hub 提前建连。停止隔离工作区残留的运行中会话，等 31 秒越过连接宽限期，避免沿用旧代理。
- 保存原设置，结束时恢复代理并关闭本地代理服务。这条故事会修改工作区状态，只对隔离宿主运行。

## 本地运行

前置：`dsh` 在 PATH、本机有 Chrome、能访问 Binance 公共端点。

```bash
DSH_E2E_PATH=e2e/packages/core/stream pnpm run e2e:run   # 已构建时重跑
DSH_E2E_PATH=e2e/packages/core/stream/01-single-upstream.spec.ts pnpm e2e   # 只跑这条
```

`scripts/e2e/run.mjs` 建临时 `DSH_HOME` + 临时工作区、注册各包、起 `dsh web --no-open`，
再把带 token 的 URL 与工作区路径交给 Playwright。
