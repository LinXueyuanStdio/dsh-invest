# CHANGELOG

本项目的版本记录。格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，
版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [0.1.0] - 2026-10-08

首个版本，**预览版**：目标是确立 npm 包名 `dsh-invest`，并把双半插件的装载链路
打通到可验证的程度，而不是交付投资能力。

### Added

- **host 半**（`lib/index.js`）：
  - 投资全生命周期阶段模型（发现 / 研究 / 交易 / 复盘），
    单一真源在 `src/shared/stages.ts`，两半共享；
  - 只读 HTTP 路由 `GET /dsh-invest/health` 与 `GET /dsh-invest/stages`，
    只允许 loopback（非本机一律 403）。
- **浏览器半**（`lib/client.js`）：
  - 在官方右侧栏注册 `invest` tab（类型 + 正文 + 标题三个席位）；
  - 静态界面：四个阶段卡片，每个阶段给出核心问题、产出物与常见错误；
  - 作用域化样式表（每条规则都套在 `.dsh-invest-root` 之下，不污染宿主）。
- **工程**：
  - `npm run build` —— esbuild 双入口，含四条预构建自检（CSS 游离反引号、
    重复选择器、宿主不存在的主题令牌、TSX 里用了但样式表没有的类名）；
  - `npm run typecheck` —— `tsc --noEmit`。esbuild 不做类型检查，未定义的标识符与
    类型不匹配会一路进产物直到运行时才炸，这条补上那一层；
  - `npm run verify` —— 用替身宿主逐条验证两半的运行时行为（阶段 id 序列、路由
    与访问门、席位注册、正文真的渲染出四个阶段）；
  - `npm run verify:plugin` —— 包可用性（清单自洽、ModuleLoader id == 包名、
    产物外部依赖已声明、`npm pack` 内容完整且不含 sourcemap 与源码）；
  - `npm run check:all` —— 一条命令跑齐上面全部，也是 `prepublishOnly` 与
    CI / Release 用的同一条链。
- **仓库配套**：`.github/workflows/ci.yml`（构建 + 语法 + 类型 + 行为 + 包可用性）、
  `.github/workflows/release.yml`（手动触发，先校验 tag 与版本一致再带 provenance 发布）、
  issue 表单、`.gitattributes`。
- **文档**：`README.md`（中文）、`README.en.md`（英文）、`CONTRIBUTING.md`、
  `THIRD-PARTY-NOTICES.md`、本文件。

### Changed

- 阶段模型从六个收敛为四个：**决策 / 建仓 / 持有合并为「交易」**（`trade`）。
  它们是同一个动作的三个时点（下判断、把判断变成仓位、看着仓位走），拆开会让人以为
  换一个阶段就可以重新决定一次，而「计划外的追高」正是从这种错觉里来的。
  合并后的 `trade` 在一段之内必须同时交代买入理由、失效条件与跟踪清单，
  被合并两段的产出物与常见错误一条都没丢（`npm run verify` 有对应断言）。

### Notes

- 尚未接入行情、持仓与交易记录。
- 不写用户数据、不碰凭据、不执行外部命令。
- `sidebarRightTabs` 走动态 `ctx.inject` 而非静态 `inject`：服务晚到时只少一个 tab，
  不会挡住整条客户端启动链。
- 本包**不打包任何第三方代码**（react 系是 external，由宿主的平台模块表提供），
  理由见 [THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md)。
