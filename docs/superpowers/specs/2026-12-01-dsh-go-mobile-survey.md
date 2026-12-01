# 兼容 dsh-go 手机版要做什么

**Status:** 调研完成；真机验收未做
**Date:** 2026-12-01
**问题:** dsh-invest 要在 dsh-go（第三方 Android/iOS 客户端）里可用，需要哪些改动。
**调研对象:** [ccch1mneyyy/dsh-Go](https://github.com/ccch1mneyyy/dsh-Go) HEAD `04aab0a`（2026-12-01 浅克隆）。
下文 `dsh-go:` 前缀的路径相对于该仓库；其余路径相对本仓库。

---

## 结论

1. **界面层大部分已经能用。** 本仓库从 2026-11-27 起按 390×844 重排过：112 处容器查询、
   0 条视口宽度 media query、页面栈的左缘返回手势与浏览器返回、20 条 e2e 在 390/320/横屏/平板上
   量尺寸与横向溢出。但审计出 **2 个 blocker、10 个 major**（§2.2）：浮窗层在 390 下不可用、
   标的详情的横向手势把宽表锁死；其余是 <40px 的触控目标、右键菜单、个别页面的安全区。
   dsh-go 的网页版装的正是官方 DSH Web：上面这些是插件自己的手机端欠账，换任何手机浏览器
   （系统浏览器、桌面模式的 WebView）都一样，dsh-go 只是第一次把它逼到真机上。
2. **剩下的活分为三层，成本差一个量级。**
   - 网页版跑通：修三处接缝（App 注入的 44px 触控下限、App 覆盖的顶部按钮与安全区、外链的打开方式），
     加一次真机验收。量小，但每一项都是「不修就有一块区域不可用」。
   - 网页岛：基本零代码，受 App 的查找规则与超时约束（名字唯一、12 秒内出画面）。
   - 原生界面：React 客户端半侧完全不执行。要出内容得写 `dshGo` 清单 + `ctx.dshGo`，
     而那套组件画不了 K 线、没有路由栈，等于另一个界面的摘要页。
3. **引擎侧没有阻塞项。** dsh-go 自带 Node 24.22.1 与 DSH 0.2.2-rc.1；我们用 `node:sqlite`、
   没有原生扩展、没有 `child_process`，arm64 上不需要编译。唯一的硬约束是 dsh-go 给 webServer
   打的 route-guard 补丁：所有带名字的路由和 WS upgrade 先过 Connection 校验，我们的
   `/dsh-invest/*` 与 `/dsh-invest/mux` 都在里面。

---

## 1. dsh-go 的三条运行路径

| 路径 | 是什么 | 我们的客户端半侧 | 主机覆盖 |
|---|---|---|---|
| 网页版 | 官方 DSH Web 全量装进 WebView，`http://127.0.0.1:3080/?token=…` | 原样加载 | 本机、SSH；中转只能发图、插件只能开关 |
| 网页岛 | 从原生界面里把某个网页 slot 单独拉进一个 WebView | 原样加载，视口是原生给的 | 本机、SSH；中转不放行 |
| 原生界面 | Flutter 自己画，插件只发声明与 JSON 视图 | **不加载** | 本机才有插槽；SSH/中转只有工具卡 |

依据：`dsh-go:docs/architecture.md`（§0 架构图、§5.3 桥接、§4.2 远程）、
`dsh-go:docs/plugins/hosts.md:5-9`（主机 × 能力表）、
`dsh-go:docs/plugins/choose-path.md:26`（App 不执行插件代码）。

网页版的注入面：App 在页面加载后注入 `assets/web/dsh_web_phone.css` 与 `dsh_web_phone.js`
（`dsh-go:app/lib/ui/web/web_view_page.dart:945-961`），断点 `1024`（保持官方布局）/`768`
（侧栏变抽屉）（同文件 `:110-123`）。外链的顶层导航由 `NavigationDelegate` 拦下并
`launchUrl` 到系统浏览器（同文件 `:774-775`）。

---

## 2. 本仓库现状：手机形状已经做到哪

### 2.1 已有

| 能力 | 现状 | 位置 |
|---|---|---|
| 窄容器重排 | 全族 112 处 `@container`，核心 57 处，最窄档 300/340px | 各包的 `src/client/styles.ts` |
| 触屏 | 9 处 `@media (pointer: coarse)`，输入框 ≥16px、点按目标 40px | `packages/dsh-invest/src/client/styles.ts:316` 起 |
| 整页与返回 | 页面栈 + 左缘 28px 右滑跟手 + 每页一条 history | `src/client/pages/back-swipe.ts`、`back-history.ts`、`docs/architecture/24-page-stack.md` §2.7 |
| 设置类对话框 | 窄档两级页面（列表 → 内容 → 返回），焦点跟着可见侧走 | `src/client/components/preferences-dialog.tsx`、`styles.ts` 的 560px 档 |
| 图表 | Vela `layoutMode: 'auto'` 自己切 mobile chrome；画线工具栏默认收起 | `src/client/chart/vela-controller.ts:1062-1069` |
| 验收 | 20 条 e2e 在 390 下跑，断言无横向溢出、目标尺寸、底栏 | `e2e/charts/04-mobile.spec.ts`、`e2e/home/06-page-stack-gesture.spec.ts`、`e2e/stock-detail/17-narrow-sheet.spec.ts` |

### 2.2 欠账（2026-12-01 审计，2 blocker + 10 major）

| 严重度 | 问题 | 证据 |
|---|---|---|
| blocker | 浮窗层按桌面尺寸开：自选 900×560、资产 860×600，在 390 帧里只保证 48px 可见；10px 缩放手柄、纯拖拽 | `invest/geometry.ts:43`、`dsh-invest-watchlist/src/client/index.tsx:463`、`styles.ts:1672` |
| blocker | 标的详情正文 `touch-action: pan-y` 把横向手势收给「滑动切页签」，于是 8 列 `nowrap` 表（期权等）无法横滑，横滑反而切页 | `styles.ts:16319`、`instrument/builtin/layout.tsx:93`、`dsh-invest-market/src/client/styles.ts:2405` |
| major | 底部导航 8 项 × `min-width:56px` ≈ 484px，374px 的轨装不下，「我的」默认在屏外，只能横向滚 | `styles.ts:632`、`:648`、`:654` |
| major | 自选主表没有触控适配：工具栏 28px 按钮、24px 搜索、行菜单只有 `contextmenu`，没有长按 | `dsh-invest-watchlist/src/client/styles.ts:113-190`、`watchlist-surface.tsx:3023` |
| major | 执行会话页与交易票据的自家目标 <40px，且没有 coarse 档（页签 26px、More 22px、Buy/Sell 28px） | `packages/client/dsh-invest-executor-session-ui/src/styles.ts:321`、`…-ticket/src/styles.ts:155`、`…-action-ui/src/styles.ts:84` |
| major | home 卡片拖拽把手 22×22 且默认 `opacity:.45`，触屏难抓 | `dsh-invest-home/src/client/styles.ts:725-742` |
| major | 执行会话上下文（动态/动作）12px 搜索、2px 过滤页签、tooltip 只有 hover | `dsh-invest-executor-context/src/client/styles.ts:1570`、`:1765` |
| major | me 页缺 `--dsh-invest-nav-inset-bottom`，条目变多后最后一行被底部导航压住 | `dsh-invest-me/src/client/styles.ts:19-41` |
| minor（9 项） | 安全区只覆盖底部导航与部分页脚；页面栈正文、审批框、数据源管理板搜索 13px、canvas 10px 端口、watchlist 弹层的 `100vh` 无 `dvh` 兜底 | 逐条见提交时的审计记录 |

结论：**「把桌面版缩到 390」这件事不需要再做**；要补的是上面这些具体控件与一处分页手势。
`styles.spec.ts` 的样式守卫（禁视口宽度 media query、容器查询必须存在）继续有效。

---

## 3. 网页版：三处接缝 + 一次真机验收

### 3.1 App 强制 44×44 的触控下限

App 在粗指针下给 `[data-slot="main"]` 里所有 `button`/`[role=button]`/`select`/`input`
加 `min-width/min-height: 44px !important`
（`dsh-go:app/assets/web/dsh_web_phone.css`，`docs/plugins/web-panels.md:62-76`）。
我们的全局面板注册在 `main` 席位（`packages/dsh-invest/src/client/index.ts:1135`），
所以面板里所有紧凑工具条、行内小按钮都会被撑到 44px。

App 给了退出开关：任意祖先加 `data-dsh-adapt="off"` 即可保留自己的控件尺寸，
只退出触控尺寸这一层，不影响抽屉与安全区（`docs/plugins/web-panels.md:71-76`）。
本仓库已经有自管的 40px 触控档，可以在面板根节点退出，代价是没被我们覆盖到的角落失去 App 兜底。

要核对的清单：图表顶栏、表格行尾动作、自选分组条、Pine 编辑器工具栏、执行会话动作行。
行容器要允许换行，否则 44px 会把内容裁掉。

### 3.2 顶部按钮与安全区

- App 把 `#root` 钉在安全区内，只给 `[data-slot="main"] > section[class*="_page"]` 补
  App 按钮所占的顶部高度（`dsh_web_phone.css` 的 drawer 段；`docs/plugins/web-panels.md:62-76`）。
  我们的 `main` 面板根节点没有 `section._page` 那层包装，左上角会被返回/抽屉按钮压住。
  可用 App 写在 `:root` 上的 `--dsh-app-inset-*`、`--dsh-app-lead-h` 做 padding（桌面 fallback 0）。
- 自绘的 `document.body` 浮层不在 App 那条 `body > [class*="_overlay"]` 规则里：
  审批遮罩（`components/session-approval-dialog.tsx:136`）、引导条（`onboarding-host.tsx:648`、`:669`）
  这类全屏或贴边的层拿不到安全区；跟锚点定位的 popover（`provider-picker.tsx:280`、
  `chart-tip.tsx:101`）不受影响，锚点已经随 `#root` 移过。宿主的 `Modal` 走 App 的规则，不用改。

### 3.3 外链的打开方式

默认分支用 `window.open(url, '_blank')`（`packages/dsh-invest/src/client/external-link.ts:56`）。
WebView 没有实现 `onCreateWindow`，App 只对**顶层导航**做 `launchUrl`
（`dsh-go:app/lib/ui/web/web_view_page.dart:774-775`），所以这条分支在 dsh-go 里大概率什么都不发生。
修法：检测 App 注入的标记（`html[data-dsh-app-layout]` 或 `window.__dshApp`），
改用 `location.assign(url)`，让 App 的 NavigationDelegate 接住。
「应用内打开」那条路（页面栈的浏览器页）不受影响。

### 3.4 首开成本

`lib/client.js` 5.8 MB（gzip 后 1.45 MB），`lib/index.js` 2.9 MB。网页岛的内存预算按首岛
约 200 MB 计（模拟器估测，真机未验证，`docs/plugins/web-panels.md:88`）。首次打开要解析这么大一份
脚本再初始化 Vela，12 秒的岛超时是硬线。当前没有按需拆包的机制；若真机首开超时，
先拆图表库（Vela 是体积主因）再谈别的。

### 3.5 真机验收要覆盖的

- 390×844 竖屏、横屏、软键盘弹起；状态栏/手势条是否压住我们的底栏。
- 下拉刷新与左缘返回手势会不会和页面栈的右滑手势打架。
- 网页版手机布局开关关闭后（`docs/guide/zh/05-web.md:22-27`），官方布局下我们的容器查询是否仍成立。
- 长按、双击、右键菜单这些桌面交互在触屏上的替代路径。

e2e 跑在桌面 Chromium 上，以上都不能由它替代。

---

## 4. 网页岛：零代码，但要满足 App 的查找规则

我们的两处网页席位都能被 App 当成岛打开：右栏 tab（`sidebar.right.pane.tab`，按会话）出现在对话详情的
「插件」页签；全局面板（`main` + `sidebar.panellist`）出现在「全部功能 › 插件」。
有对话专属页签时以它为优先，全局面板留在「全部功能」
（`dsh-go:docs/plugins/web-panels.md:1-10`）。

- **按名字找**：App 在网页版侧栏里按 `sidebar.panellist` 的 `label` 找入口，同名不猜，
  直接换成「在网页版打开」。我们的 label 是字典里的 `tab.invest`（中文「投资」），简短且唯一。
  改名要当成接口变更处理。
- **root 作用域**：全局面板不传 `sessionId`（`docs/plugins/web-panels.md:5`）。我们用
  `getShell()?.lastScreenSession()` 兜底（`src/client/index.ts` 的 `panelSession`），在岛里同样成立。
- **超时**：对话视图 12 秒、聊天页面板 8 秒内没出画面就退化成「在网页版打开」。
- **无深链**：现有 Web 打开桥没有第三方面板的深链 id，退路是网页版首页，落不到我们的面板。
- **主机**：本机与 SSH 可以；中转不放行 `/dsh-go/*`，也没有 JS 桥。

这条路径的本质是：dsh-go 官方网页 + 一层隔离，因此我们不需要为岛写任何代码；
要保证的是「名字稳定、首屏够快、没有空页」。

---

## 5. 原生界面：白拿的与要写的

### 5.1 白拿

| 我们已有的 | 在 dsh-go 原生界面里 |
|---|---|
| 导出的 `Config`（六个 volatile 偏好 + 三个部署开关，`src/config.ts`） | 插件详情与设置里的原生表单，volatile 字段改完立即生效 |
| `invest_action` 工具 | 通用工具行（图标 + 名字 + 一行摘要） |

本插件没有注册命令、也不随包发技能，所以「白拿」只有上面两条。

依据：`dsh-go:docs/plugins/native-for-free.md:3-12`。非 volatile 字段要主机有
`/dsh-go/v1/plugin-config` 才拿得到（同文件 `:26`），本机引擎有。

### 5.2 要写才有

1. **`invest_action` 的只读结果卡**：给工具的 `presentationMeta` 加 `"dsh-go/view"`，
   视图 ≤8 KiB / 40 节点 / 6 层。适合把「加自选成功」「今日盈亏」这类结果画成指标或表格。
   工具卡不能点（第 0 期），所以不放操作。
2. **一个摘要面板**：`package.json` 的 `dshGo`（整份 ≤16 KiB、每插件 4 个面板、标题 ≤16 字），
   宿主侧用 `ctx.dshGo.panel(id, { view, data, actions })` 推数据。数据限 4 Hz / 32 KiB，
   点按走 3 秒窗口的 invoke，慢活用延后效果（只能回 insert/copy/toast/patch）。
   内容上限：表格 8 列 × 50 行、列表 50 行、`chart` 只有 bar/hbar/line/donut ≤60 点。
3. **胶囊或状态条**（可选）：`composer.actions` 2 条、`composer.strip` 1 条，文字 10/24 字。

### 5.3 做不了

- K 线、缩放平移、指标叠加：组件目录里没有蜡烛图（`dsh-go:docs/plugins/components.md:26-32`，
  `sdk/plugin-kit/schema/view.schema.json:218`）。
- 任意 HTML/SVG/canvas/webview/iframe、自定义字体、任意尺寸定位（`docs/plugins/design-rules.md:9-17`）。
- 多面板路由栈：只有 `open: "panel:<id>"` 与本地 tabs。

结论：原生侧适合做「打开手机先看一眼」的摘要（自选涨跌、持仓盈亏、今日提醒），
工作台与图表留在网页版/网页岛。

---

## 6. 引擎、安装与运维

| 项 | 事实 | 影响 |
|---|---|---|
| Node | App 运行时 24.22.1（`dsh-go:runtime/build-runtime.sh:46`） | 满足我们 `engines.node` |
| DSH | 0.2.2-rc.1，打了补丁（同文件 `:45`；`runtime/patches/series`） | 满足 peer `>=0.2.0-rc.2` |
| SQLite | 8 个文件用 `node:sqlite` 的 `DatabaseSync`（如 `src/host/feed/bars-cache.ts:16`） | Node 内置，arm64 免编译；PRoot 上 fsync 慢，落盘频率要真机量 |
| 原生扩展 | 无 | 安装时不需要构建工具链 |
| 子进程 | 无 | 不依赖 exec |
| 路由守卫 | 所有具名路由与 WS upgrade 先过 Connection 校验，缺 Connection 时 503（`dsh-go:runtime/patches/route-guard.diff`） | WebView 同源 cookie 通过；`x-dsh-invest-token` 那条 CLI 面会被挡在 handler 之前 |
| 安装体积 | workbench 依赖 54 个包（`apps/dsh-invest-workbench/package.json`） | npm 安装在手机 PRoot 里，下载量与时间都不可忽略 |
| 后台 | 宿主定时器随引擎进程；App 被系统回收后不触发 | `dsh-invest-schedule` 的定时任务不能承诺准时 |
| 凭据 | provider key 落在手机 `/root` 下的文件里 | 需要在文档里写清楚，不能默认用户知道 |

`engines.dsh` 目前没写。DSH 现在的插件兼容预检会读它
（`references/deepseek-harness/packages/boot/app-boot/src/plugin-compatibility.ts:58-60`），
没写时退回 dsh peer 范围；`COMPATIBILITY.md` 里「`engines.dsh` 没有读者」那段已经过期。
保持不写，安装时按 peer 判，dsh-go 的 0.2.2-rc.1 通过。

---

## 7. 工作清单

1. **真机跑通网页版**（前置，其他项都要在这上面验）：在手机本机引擎里
   `dsh plugin --profile web add <目录>`，打开投资 tab 与全局面板，记下截图与量到的尺寸。
2. **修 §2.2 的两个 blocker**：浮窗层在窄容器改成整页/全屏抽屉（保留桌面浮窗）；
   标的详情正文对宽表让出横向手势（`touch-action` 只留在可切页签的空白区，表格容器给 `pan-x`）。
3. **改 dsh-go 的三处接缝**：44px 与自管目标二选一（按子树退出或接受）、
   顶部按钮留白（用 `--dsh-app-*`）、外链改顶层导航。每项配一条能在桌面复现的用例
   （注入同样的 `data-dsh-app-layout` 与变量）。
4. **补 §2.2 的 major**：底部导航溢出、自选触控、执行会话与票据的 40px 目标、
   home 拖拽把手、me 的 nav inset。
5. **网页岛验收**：确认 `投资` 名字能被 App 找到、首屏在 12 秒内、没有空页；
   真机量一次首开时间。
6. **原生摘要**（可延后，独立立项）：工具卡 → 摘要面板 → 胶囊，按 `dsh-go:sdk/plugin-kit` 的
   `check` 与预览工具验。
7. **发布**：上架 dsh-go 市场要把包钉到精确版本；dshfind 索引看 npm 的 `repository` 与 topic。

---

## 8. 未证实

| 事项 | 为什么 |
|---|---|
| `window.open` 在 dsh-go WebView 里确实被丢弃 | App 没实现 `onCreateWindow` 是读代码得出的，未真机验证 |
| 44px 规则对自绘控件的实际影响 | 规则原文与我们受影响的控件清单都读了，渲染后的尺寸未量 |
| 网页岛首开时间与内存 | 200 MB / 1–3 秒是作者在模拟器上的估测，真机未验证 |
| SSH 主机能否装桥接 | `hosts.md` 说不能，`plugin-seams.md:212` 说可从 npm 装，两处矛盾 |
| iOS / 鸿蒙的原生插槽等价性 | 本仓库只有 Android 的通道说明 |
| PRoot 上 `node:sqlite` 的写入吞吐 | 未真机量 |
