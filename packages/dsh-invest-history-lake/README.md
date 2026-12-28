<p align="center">
  <img src="./icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-history-lake</h1>

<p align="center">
  <img alt="Private workspace package" src="https://img.shields.io/badge/workspace-private-64748b">
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://spdx.org/licenses/MIT.html"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

让已有标的目录和日线历史行情的单市场 Provider 接入行情湖。[withDailyLake](./src/index.ts) 接收 `VenueManifest` 和下载选项，返回带有 `lake` 的清单。已实现 `lake` 的 Provider 无需再次接入。

用 `weightPerMinute` 设置每分钟的请求权重上限。跨窗口下载时保持 `adjust` 一致。只有上游能区分空数据和请求失败时，才将 `emptyIsVerified` 设为 `true`。
