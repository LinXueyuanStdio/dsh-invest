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
- [官方指标库](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/assets/indicators)随插件发布。首次使用从包内加载 143 个 Pine 指标，离线可用。
- 在指标库管理中点击「检查更新」时才请求 [GitHub 索引](https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/assets/indicators/index.json)。确认更新后校验源码并写入本地库。网络失败时可以继续使用已安装的指标。
- 官方指标库和第三方 HTTPS 来源的索引与 Pine 下载使用当前工作区在插件详情页配置的 HTTP 代理。修改后下一次请求生效。Git 仓库克隆沿用 Git 自身的网络配置。
- 维护指标时修改仓库根目录的 `assets/indicators/`，更新索引的 `revision`。源码变更还需提升对应条目的 `version` 并更新 SHA-256。构建会校验文件哈希，将指标和第三方声明复制到 `lib/indicators/`。
