# upgrade —— Windows 工作台升级复现

| 故事 | 平台 | 断言 |
|---|---|---|
| **US-118 Windows 工作台升级**（`01-workbench-upgrade.spec.ts`） | 只在 Windows | 先装已发布的 `dsh-invest-workbench@1.0.2`，通过首页更新按钮真的升级到 1.0.3，并检查插件管理器结果与磁盘上的版本 |

这个套件以 `DSH_E2E_INSTALL=mirror` 启动：工作台从 npm 官方源安装 1.0.2 而不是仓库目录。
只跑这一条：
`gh workflow run E2E -f suites=upgrade -f platforms=windows -f grep="US-118"`。
