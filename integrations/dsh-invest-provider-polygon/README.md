<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-polygon/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-polygon</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-polygon"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-polygon?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-polygon/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

[Polygon.io 已更名为 Massive](https://massive.com/blog/polygon-is-now-massive)。本包继续以 `polygon` 提供美股目录、分钟线和日线。

## 安装与配置

```bash
pnpm add dsh-invest-provider-polygon
```

登录 [Massive 官网](https://massive.com/)，在 [API Keys](https://massive.com/dashboard/keys) 复制密钥。在「投资 → 设置 → 提供商配置」中选择 Polygon 并保存密钥，或在启动宿主前设置环境变量 `POLYGON_API_KEY`。本包不读取 `MASSIVE_API_KEY`。

## 美股行情

| venue | 市场 | 标的写法 | 周期 |
|---|---|---|---|
| `polygon` | 美股 | `AAPL` / `BRK.B` | `1m / 5m / 15m / 30m / 1h / 1d` |

## 目录

全量美股目录：`/v3/reference/tickers?market=stocks&active=true` 游标翻页。
免费档 5 次/分钟装不下全量（约 12 页），令牌闸会如实报限速；付费 Key 才能读完。

## 限制

- 免费档 **Basic**：5 次/分钟、2 年历史、无实时。包内有一个令牌闸：额度用完时最多等 5 秒，
  之后抛 `rate-limited`。
- 免费档之外的历史窗口返回空页（不是错误）。
- 不复权：请求 `adjusted=false`。
- 只有美股，没有详情/盘口。
- Key 无效或无权限（401/403）会显示为 `not-covered`，文案指向 Key。
