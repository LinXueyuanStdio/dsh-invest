# CHANGELOG

本项目的版本记录。格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，
版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [Unreleased]

补齐对照同类插件（`dsh-context`）识别出的基础设施缺口：国际化、设置面板、
响应式布局、二次挂载守卫、错误边界、真渲染测试、开发闭环与兼容性决定文档。
**不新增任何投资能力**，界面仍然不发请求。

### Added

- **国际化**：
  - `src/shared/locale.ts` —— 语言 id、双语文本类型与解析，默认语言为英文；
  - `src/shared/stages.ts` 的阶段文案改为**双语**（两种语言都必填，是编译期不变量），
    因为这份模型同时是 HTTP 契约；
  - `src/client/i18nZh.ts` / `i18nEn.ts` —— 界面字典，英文那份以
    `satisfies Record<DictKey, string>` 声明，少翻一条或多留一条废弃 key 都是编译错误；
  - `src/client/viewkit.ts` + `src/client/locale-source.ts` —— 语言面走延迟注入，
    晚到也能让**已经渲染**的面板重渲染；没有语言插件时回退到本地字典（界面出英文），
    而不是显示原始 key；
  - `locale/{zh,en}.json` —— 插件展示元数据（插件管理页读它）；
  - `package.json` 补 `icon` 字段（`icon.svg` 之前随包发布但没被声明，所以插件页没有图标）。
- **设置面板**（`设置 → 插件 → dsh-invest`）：
  - `src/config.ts` —— schemastery `Config`，同时驱动 cordis 的校验与 Plugins 页的表单；
    每个字段 `.volatile()`（在线改不重挂 entry）+ `.loose()`（过期值降级为默认）；
  - `src/shared/prefs.ts` —— 偏好字段名 / 取值集合 / 默认值的运行时单一真源；
  - `src/client/settings.ts` —— 可观察 store，写入走「本地回显 → 受围栏的写 → 被拒则回滚」；
  - 三个偏好：显示产出物、显示常见错误、行密度；
  - 命名空间未被服务时不出现这张卡片（`configForms.whileServed`）。
- **响应式布局**：样式表改为**容器查询**（面板宽度跟随侧栏折叠与拖拽，视口宽度不变），
  窄面板下折行而不是压碎。
- **二次挂载守卫**（`entrySeated`）：client-plugin runner 会为每次注册强制分配新的
  shadowing priority，导致席位注册表自带的同 id 去重在跨挂载时永不生效，每个席位会被
  画两遍。守卫读原始账本，在 `apply` 开头与注入回调**内部**各判一次（后者挡竞态窗口）。
- **错误边界**（`InvestErrorBoundary`）：宿主自己的边界只留空占位，这个边界给出说明与
  可用的重试；正文席位已经接上它。
- **数据态约定**（`AGENTS.md`）与它的第一条活路径：
  - **展示面**（面板）**fail open 到默认值**并把完整界面画出来 —— 为了一个尚未到达的
    偏好把整页压成空白，会让打开过程看起来像坏了；
  - **编辑面**（设置卡片）在 Host 分段到达前**不画值行**，只说「正在读取」——
    把默认值画成"当前设置"是在告诉用户一个尚未读到的答案；
  - 两条都有对应用例钉住（`tests/client/invest-page.spec.tsx`、`tests/client/apply.spec.tsx`）；
  - 行情/持仓的 loading / 空 / 陈旧三态**仍是契约而非代码**，理由见 COMPATIBILITY.md。
- **测试**（vitest，`host` 走 node / `client` 走 jsdom + 真 React 渲染器，共 180+ 用例）：
  - `tests/client/helpers/harness.ts` —— 忠实实现 cordis 语义的替身（挂起注入在服务到达时
    重放、服务替换时重挂依赖它的回调、effect 按 LIFO 清理），以及带原始账本的席位替身；
  - 覆盖服务缺失 / 晚到 / 替换、命名空间未被服务、二次挂载与竞态、错误边界与重试、
    双语切换、偏好开关与回滚；
  - 覆盖率棘轮：语句与行 100%，分支与函数 95%。
- **开发闭环**：`npm run dev:watch`（esbuild 监听，并说明「该重启 dsh」还是「刷新页面」）、
  `dev:web`（重启 dsh web）、`dev:register`（注册到 profile）。
- **文档**：`AGENTS.md`（改动者约定与三层验证链的分工）、`COMPATIBILITY.md`
  （兼容性决定、locale 协议、已接受的限制与覆盖缺口）。

### Changed

- **`npm run verify` 不再假装渲染 React 树**：替身环境只提供 `createElement`/`Component`
  （新增 `Component` 是必需的 —— 产物里的错误边界在模块求值时就 `extends` 它），
  渲染断言全部移到 vitest 那一层。原先「手写调用函数组件」的做法在结构上抓不到钩子、
  reconciliation 与 DOM 相关的问题，属于假绿灯。
- `npm run typecheck` 同时检查 `src` 与 `tests`（新增 `tsconfig.tests.json`）。
- `npm run check:all` 与 CI 增加行为测试 + 覆盖率棘轮。
- `src/shared/stages.ts` 的 `title` / `question` / `artifacts` / `pitfalls` 从字符串改为
  双语对象；`GET /dsh-invest/stages` 的响应因此与语言无关（新增 `locales` 与
  `defaultLocale` 字段）。`GET /dsh-invest/health` 新增 `locales` 与 `prefs`
  （回报**生效**的偏好，便于诊断「设置到底有没有生效」）。
- 样式表的真规矩被澄清：不是「套在 `.dsh-invest-root` 之下」，而是**每个顶层选择器都是
  `.dsh-invest-*` 类**（扁平命名空间，效果等价且可断言）。
- `@types/react` / `@types/react-dom` 对齐到 18（与 peer 范围一致，之前是 19）。

### Notes

- **本包仍然不依赖任何 `@deepseek-ai/dsh-*` 包**，因此 harness 的插件兼容预检对它
  **没有意见**，也仍然能在任何 dsh 版本上加载。唯一的 `@deepseek-ai/*` 依赖是
  `schemastery`（设置 schema 必需），而它不在预检审查的那两族 peer 里。
  这是一个**知情的取舍**，理由与「要加门禁时该怎么做」写在
  [COMPATIBILITY.md](./COMPATIBILITY.md)。
- 刻意**不做**：跳转设置的 DOM 驱动、更新提示、兼容矩阵测试、类型产物、投影单元。
  逐条理由见 COMPATIBILITY.md 的「已接受的限制」。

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
