# docs —— 文档配图

每个 `NN-<slug>.spec.ts` 对应下表的一篇文档。`01-quickstart` 对应 `index.mdx`，部分页面无需配图。真实 DSH 截图写入两处。

- 本次运行：`artifacts/e2e/results-<RUN_ID>/docs-.../NN-<slug>.png`
- 文档资产：`apps/docs/content/_screenshots/NN-<slug>.png`

正文用 `./_screenshots/NN-<slug>.png` 引用，Blume 构建时会压成 WebP。编号和页面一一对应，不要重排。

取景：在**全屏**投资面板里拍（右栏默认只占半窗，另一半是空的聊天区），并按界面裁切到
`.dsh-invest-app` / 设置对话框 / 详情面板。图表、自选、策略、首页与一级导航另有
`--medium.png`（1024px）与 `--narrow.png`（390px）两档，正文用 `<Columns cols={2}>` 并排展示。

文档套件的隔离 profile 默认只装 `dsh-invest-workbench`（用户真实装法），插件页拍的是
workbench 的详情页与组件列表，不是核心包 `dsh-invest` 的详情页。

`01` 和 `15` 都会打开首页、全屏、刷新再打开，分别拍宽、中、窄三档。上游异常时检查实际画面，避免把空卡、加载中或错误页写成文档示例。
在仓库根目录运行 `node apps/docs/scripts/check-screenshots.mjs` 核对 spec、页面和图片，另需打开本次 PNG 检查内容。

| spec | 页面 | 截什么 |
| --- | --- | --- |
| `01-quickstart` | `index.mdx` | 投资首页 |
| `02-data-sources` | `data-sources.mdx` | 提供商配置与掩码字段 |
| `03-charts` | `charts.mdx` | 图表页 |
| `04-watchlist` | `watchlist.mdx` | 自选表与详情 |
| `05-trading` | `trading.mdx` | 策略页 |
| `06-faq` | `faq.mdx` | 插件页 |
| `07-extend` | `extend.mdx` | 插件页组件 |
| `08-provider-manifest` | `provider-manifest.mdx` | 提供商配置字段 |
| `09-provider-catalog-history` | `provider-catalog-history.mdx` | 标的搜索 |
| `10-provider-snapshot-detail` | `provider-snapshot-detail.mdx` | 标的详情 |
| `11-provider-streams` | `provider-streams.mdx` | 自选实时状态 |
| `12-provider-execution` | `provider-execution.mdx` | 设置 → 交易账户 |
| `13-provider-lake` | `provider-lake.mdx` | Paper trading 数据台账 |
| `14-chart-provider` | `chart-provider.mdx` | 图表顶栏 |
| `15-page-tabs` | `page-tabs.mdx` | 投资导航 |
| `16-testing` | `testing.mdx` | 插件与组件状态 |
| `17-publishing` | `publishing.mdx` | 版本与发布通道 |
| `18-venues` | `venues.mdx` | 提供商列表 |
| `19-provider-manifest-fields` | `provider-manifest-fields.mdx` | provider 字段 |
| `20-actions` | `actions.mdx` | 策略页动作入口 |
| `21-http-routes` | `http-routes.mdx` | 插件页版本与入口 |
| `22-config` | `config.mdx` | 设置 → 通用 |
| `23-workspace` | `workspace.mdx` | 投资首页：一级导航与发现页 |
| `24-automation` | `automation.mdx` | 我的：事件提醒、价格预警与自动化任务入口 |
| `25-starters` | `starters.mdx` | 注册三个模板包，核验离线行情与数据集，拍摄市场情绪应用 |

## 跑

```bash
DSH_E2E_PATH=e2e/docs pnpm run e2e          # 先构建，再跑
DSH_E2E_PATH=e2e/docs pnpm run e2e:run      # 已构建过，只重拍
DSH_E2E_PATH=e2e/docs/01-quickstart.spec.ts pnpm run e2e:run # 仅重拍快速开始
```

需要 `dsh` 在 PATH、本机 Chrome、公网行情。套件和其它 e2e 一样串行；它会把图写回工作区，这是**文档资产**，不是普通失败证据，所以允许提交。

### 单独重拍开发模板

按[创建插件教程](../../apps/docs/content/starters.mdx)生成并构建 `sentiment`、`demo` 和 `macro`。
单独指定下面的 spec 时，运行器会检查三个私有包的名称和构建产物，和工作台一起装入临时 profile。
模板在另一个检出目录时，将 `DSH_E2E_STARTERS_ROOT` 设为该目录的绝对路径。常规整组运行跳过本故事。

```bash
DSH_E2E_PATH=e2e/docs/25-starters.spec.ts DSH_E2E_DISABLE_DOTENV=1 pnpm run e2e:run
```

示例标的和月度数据集使用本地数据。市场情绪图需要能访问 Alternative.me 的公开接口。
