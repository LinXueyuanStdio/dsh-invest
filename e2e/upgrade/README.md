# upgrade —— Windows 工作台版本化安装验证

| 故事 | 平台 | 断言 |
|---|---|---|
| **US-118 Windows 工作台版本安装**（`01-workbench-install.spec.ts`） | 只在 Windows | 把当前源码打成下一补丁版本的 `dsh-invest-workbench` 与 `dsh-invest`，像普通发布包一样安装到干净 profile，检查磁盘上的版本、`/dsh-invest/health` 和投资界面能加载 |

这个套件以 `DSH_E2E_INSTALL=versioned` 启动：运行器复制当前源码、改写 workspace 版本并打成 tarball，再用 `dsh plugin add` 安装；不覆盖任何已发布版本。
只跑这一条：
`gh workflow run E2E -f suites=upgrade -f platforms=windows -f grep="US-118"`。
