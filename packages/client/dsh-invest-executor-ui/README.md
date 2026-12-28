<p align="center">
  <img src="./icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-executor-ui</h1>

<p align="center">
  <img alt="Private workspace package" src="https://img.shields.io/badge/workspace-private-64748b">
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://spdx.org/licenses/MIT.html"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

为交易执行界面注册下单面板、持仓卡和挂单卡。Provider 的客户端调用 [registerExecutorUi](./src/registry.ts) 注册组件，在卸载时调用返回的清理函数。

界面调用 `resolveExecutorUi(pluginId, kind)` 查找组件，优先匹配指定类型，再尝试该插件的通用实现。组件只生成操作意图，提交、风控和审批由 [执行会话界面](../dsh-invest-executor-session-ui/README.md) 处理。

会话级页签按独立的 ID 注册，入口见 [session-tabs.ts](./src/session-tabs.ts)。
