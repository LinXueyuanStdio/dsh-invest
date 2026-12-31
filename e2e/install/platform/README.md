# platform —— 跨平台烟测

这个套件在三个平台的矩阵里都跑，回答「投资面板在桌面系统上都能打开、工作区
路径按当前平台处理」。

| 故事 | 平台 | 断言 |
|---|---|---|
| **US-117 跨平台投资面板与工作区**（`01-invest-panel.spec.ts`） | Linux / macOS / Windows | 工作区是当前平台的绝对路径；投资面板打开、一级导航齐全 |
| **US-116 Windows 盘符工作区的执行会话**（`02-windows-paths.win.spec.ts`） | 只在 Windows | 盘符工作区下新建 paper 执行会话，`session.sqlite` 落在该工作区 |
| **#15 Hyperliquid 模拟会话**（`03-hyperliquid-session.spec.ts`） | Linux / macOS / Windows | 通过 `executor.create` 创建 1,000 USDC、2 倍全仓、单向持仓的模拟会话，核对账户参数和工作区内的 `session.sqlite` |

完整套件的平台矩阵同样覆盖 Linux、macOS、Windows；`install-platform` 套件只放跨平台
基础设施烟测与按平台命名的 `*.win.spec.ts` / `*.mac.spec.ts` 故事。

本地已构建后运行 `DSH_E2E_PATH=e2e/install/platform pnpm run e2e:run`。运行器自动选择 `local`，只覆盖当前系统。`02` 在非 Windows 上按平台条件跳过。
