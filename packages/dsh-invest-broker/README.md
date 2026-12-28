<p align="center">
  <img src="./icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-broker</h1>

<p align="center">
  <img alt="Private workspace package" src="https://img.shields.io/badge/workspace-private-64748b">
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
</p>

把证券经纪商的交易接口接入投资工作台。每个 Provider 实现 [Broker 接口](./src/driver.ts)，由 [brokerPlugin](./src/index.ts) 将驱动注册到 `ctx.invest`。

驱动负责识别证券代码、处理账户和委托。需要同时提供行情时，可通过第二个参数传入 `BrokerMarket`，补充行情能力、配置、交易时段和模拟交易实现。
