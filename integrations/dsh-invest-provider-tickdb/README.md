<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-tickdb/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-tickdb</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-tickdb"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-tickdb?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-tickdb/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

[TickDB](https://tickdb.ai/zh-cn/) 提供股票、外汇和期货等市场的行情接口。配置 API Key 后，可在图表和自选中查看 A 股行情。

## 安装与配置

```bash
pnpm add dsh-invest-provider-tickdb
```

[登录 TickDB](https://tickdb.ai/login)，在控制台获取有 A 股权限的 API Key。在「提供商配置 → TickDB」粘贴密钥并保存，或设置 `TICKDB_API_KEY`。

## 行情范围

- 标的目录：需要 API Key。
- K 线：A 股股票；周期见 manifest。
- 实时报价：`quote` 切面。
- 推送：A 股 Tick WebSocket。

## 密钥读取顺序

1. `cordis.yml` 中显式设置的 `config.apiKey`（明文，优先级最高）；
2. `config.apiKeyEnv` 指向的凭据域引用（默认 `TICKDB_API_KEY`）；
3. 启动环境里的同名变量。

工作区 `.env` 也参与凭据解析。若已配置明文 `apiKey`，请先移除该值，再通过设置页保存密钥。

## 数据来源

TickDB 的 HTTP 和 WebSocket 接口。本包与供应方没有隶属或合作关系。
