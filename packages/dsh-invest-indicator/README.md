<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/packages/dsh-invest-indicator/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-indicator</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-indicator"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-indicator?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/packages/dsh-invest-indicator/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

指标选择器与指标库插件：原生指标、官方源与第三方 Pine 指标库，需要 `dsh-invest`。

- host：`/dsh-invest-indicator/*`，SQLite 存在 `$DSH_HOME/invest/indicators.sqlite`。
- client：注册图表顶栏「指标」、`/` 与详情页图表的原生子集入口。
- 官方源优先级：本地 `docs/indicators/index.json`，回退官方仓库。
