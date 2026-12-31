# 从核心包开始逐步安装

```bash
pnpm --filter dsh-invest run build
pnpm --filter dsh-invest-provider-tencent-finance --filter dsh-invest-provider-tushare run build
DSH_E2E_PATH=e2e/install/core pnpm run e2e:run
```

运行器自动使用 `DSH_E2E_INSTALL=core`。01、02 用例用 `pnpm pack` 打包当前代码，
通过 `dsh plugin --profile web add` 逐个安装到临时 profile。每次加包后重新启动
DSH。前两个用例不装 workbench，不复用行情缓存，不加载仓库的 `.env`。
用例关闭了 Playwright 整条重试。`03` 在用例内重试打开投资入口时，先用 `passModalGates` 处理宿主遮罩，再用 `ensureRailNav` 确认左栏导航可用。

## 01 只安装核心包

可单独运行 `DSH_E2E_PATH=e2e/install/core/01-core.spec.ts pnpm run e2e:run`，
只需预先构建核心。验收从第一次打开「投资」开始，不预先跳过引导。

- 安装目录里只有一个投资插件。核心健康检查通过，数据源清单为空。
- 启动与图库接口都返回空图库，没有活动图或默认文档。首次打开和保存策略后，工作区均没有图库目录。
- 「图表」和快捷切换浮层提示安装数据源。保留「策略」入口。
- 通过向导跳过数据源，创建策略文档，新策略出现在列表里。
- 390px 窄屏下可从安装指引打开宿主插件页，看到「添加插件」。

## 02 依次追加腾讯财经和 TuShare

两个独立的 DSH_HOME 分别模拟无市场偏好和港股优先用户。只在第二组的纯核心阶段通过
`PUT /profile` 保存常用市场 `["hk", "cn"]`。两组都关闭自动弹出的投资引导，保留空答卷。

| 步骤 | 无市场偏好 | 港股优先于 A 股 |
| --- | --- | --- |
| 只装核心 | 安装提示，图库为空 | 安装提示，图库为空 |
| 追加腾讯财经 | 自动创建腾讯 `600519`，1 小时 | 自动创建腾讯 `hk00700`，日线 |
| 追加 TuShare，未配置凭据 | 保留原图 | 保留原图 |
| 空白工作区，TuShare 未配置凭据 | 新建腾讯 `600519`，1 小时 | 新建腾讯 `hk00700`，日线 |
| 另一个空白工作区，TuShare 已配置测试凭据 | 新建腾讯 `600519`，1 小时 | 新建腾讯 `hk00700`，日线 |

每步检查安装清单、启动响应、工作区文件和可见界面。最后两步保留同一份用户画像和已装插件，
切换到没有图库的工作区，以便单独验证两家插件共存时的首图。TuShare 用本地测试服务和
测试令牌模拟已配置状态。截图等待图表正常加载腾讯公网行情，无需个人凭据。

截图在 `artifacts/e2e/results-*/install-*/`。纯核心桌面和窄屏对应 `core.png`、
`core-narrow.png`，两组分步截图分别以 `none-` 和 `hk-` 开头，按表中顺序编号。

## 03 在世界之后安装产业链

独立 web profile 依次安装 npm 发布的 workbench 1.0.10、世界 0.1.5、产业链 0.1.1。
检查两款应用的实际安装版本，再启动宿主，打开产业链并确认世界导航仍在。
此用例需要访问 npm，走宿主 CLI，不覆盖插件市场的在线安装流程。
[Windows 安装工作流](../../../.github/workflows/install-apps.yml) 也会单独运行 `03-industry-chain.spec.ts`。

GitHub Actions → E2E 手动运行时填 `suites=install-core`、`platforms=windows`、
`grep=dsh-invest-app-industry-chain`。

仅验证发布包时可直接手动运行 `Windows published apps install`，无需构建仓库插件。
