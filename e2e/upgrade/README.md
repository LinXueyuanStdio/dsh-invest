# upgrade —— Windows 工作台升级复现

| 故事 | 平台 | 断言 |
|---|---|---|
| **US-118 Windows 工作台升级**（`01-workbench-upgrade.spec.ts`） | 只在 Windows | 先装已发布的 `dsh-invest-workbench@1.0.2`，通过插件页的更新入口真的升级到 1.0.3，并检查插件管理器结果与磁盘上的版本 |

这个套件以 `DSH_E2E_INSTALL=mirror` 启动：工作台从 npm 官方源安装 1.0.2 而不是仓库目录。
运行器会用当前构建的 `packages/dsh-invest/lib/index.js` 覆盖已发布核心的 host 产物，验证 Windows 上 `ws` 的原生加速包修复后，1.0.2 到 1.0.3 的更新能成功。
只跑这一条：
`gh workflow run E2E -f suites=upgrade -f platforms=windows -f grep="US-118"`。
