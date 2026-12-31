# upgrade —— 工作台版本化安装验证

| 故事 | 平台 | 断言 |
|---|---|---|
| **US-118 工作台版本安装**（`01-workbench-install.spec.ts`） | Linux、macOS、Windows | 把当前源码打成下一补丁版本的 `dsh-invest-workbench` 与 `dsh-invest`，像普通发布包一样安装到干净 profile，检查磁盘上的版本、`/dsh-invest/health` 和投资界面能加载 |

这个套件以 `DSH_E2E_INSTALL=versioned` 启动：运行器将工作台、核心及其运行期 workspace 依赖打成同批本地 tarball，再用 `dsh plugin add` 安装；不覆盖任何已发布版本。
本地运行 `DSH_E2E_PATH=e2e/install/upgrade pnpm run e2e:run`。在 CI 只跑这一条：
`gh workflow run E2E -f suites=install-upgrade -f platforms=all -f grep="US-118"`。
