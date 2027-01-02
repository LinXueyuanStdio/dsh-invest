# 前端 UI · 在工作台里完成一次操作

## 注册与回收

对照[浏览器类型入口](../../../../packages/dsh-invest/src/client/service.ts)、[世界入口](../../../../apps/dsh-invest-app-world/src/client/index.tsx)和[产业链入口](../../../../apps/dsh-invest-app-industry-chain/src/client/index.tsx)。

- `apply(ctx: ClientCtx)` 内通过 `ctx.inject?.(['invest'], injected => …)` 取得 `injected.get('invest')`。检查 `features.includes('nav')` 和 `nav.register`。数据页还需检查 `datasets / scenes` 及 `data.scene` 的实际方法。`locale`、`uiWorkspace` 等分别动态注入，缺一个可选能力只影响相关操作。不要静态等待工作台服务或在模块顶层采样一次。
- 在注入回调内部检查重复注册，持有本轮 disposer，避免重复 id 抛错拖垮启动。新注册失败时回滚本轮已注册项。服务撤走、热重载和插件卸载时释放本轮注册、预热、计时器与监听，旧清理不能移除新实例。`ctx.effect` 管外层资源，注入回调可直接返回清理函数。
- [一级导航](../../../../packages/dsh-invest/src/client/invest/nav.ts)用 `invest.nav.register({ id, order, title, description, icon, component })`。用稳定小写短 id，检查与已有路径的冲突和相邻排序。标题、说明用随语言求值的函数。`icon(size, selected)` 用宿主尺寸，按选中态调整图形或线重。`nav.show(id)` 返回 false 时给可理解的反馈。不要再创建一对宿主左右栏席位。
- `apps/dsh-invest-app-*` 的一级导航默认在「策略」（30）和「我的」（90）之间。选 **50 左右尚未占用的整数**，同值会按注册先后排序。目前[世界](../../../../apps/dsh-invest-app-world/src/shared/world.ts)用 `50`，[产业链](../../../../apps/dsh-invest-app-industry-chain/src/client/index.tsx)用 `51`，新应用可用 `52`。验证默认顺序时用未保存过[导航偏好](../../../../packages/dsh-invest/src/shared/nav.ts)的环境，保留用户自定义排序。
- `component` 接收 `InvestNavPageProps`，将 `locale / seat / workspace / sessionId / navGeometry` 按需传下去。用 JSX 挂组件，避免直接调用含 hooks 的函数。默认随切页卸载。确需 `keepAlive` 时，[外壳](../../../../packages/dsh-invest/src/client/components/invest-tab.tsx)把非活动页隐藏并置 inert，**不会给普通页面传 active**。结合页面实际可见性、文档可见性和内部选项判断是否消费，可参照[首页观察器](../../../../packages/dsh-invest-home/src/client/visibility.ts)。隐藏后停动画、订阅和昂贵计算，恢复时重查同身份的快照。
- [二级页面](../../../../packages/dsh-invest/src/client/invest/pages.ts)用 `pages.register<P>({ kind, title, component })` 与 `pages.open({ kind, params })`，和后端 `reveal` 共享可序列化参数类型，校验从外部进来的参数。页面自己提供可访问的返回按钮并调用 `props.back`。转场、活动席位、Esc、边缘手势和浏览器返回交给[核心栈视图](../../../../packages/dsh-invest/src/client/pages/page-stack-view.tsx)。不要再绑全局监听或重复压浏览器历史。搜索过渡页确需替换时才用 `transient`。
- 标的跳转传 `{ venue, market, ticker }`，保留业务已有字段，`ticker` 必填。不拆拼含冒号的合约代码。发起 AI 研究要让用户显式触发，带当前 workspace、选中对象、观测时间和数据局限，保留已有草稿。`uiWorkspace.startSession` 缺席或拒绝时可提供复制提示词。命令若注册快捷键，`defaults: {}`。

## 视觉和交互

先读宿主 [UI 原语导出](../../../../references/deepseek-harness/packages/client/ui-primitives/src/client/index.ts)，按当前包锁定版本核对类型与可用导出。未检出宿主时查本包安装的 `@deepseek-ai/dsh-client-ui-primitives` 与相邻应用用法。可用时按 `dsh-client-ui-ux` 检查对齐、层级、间距和焦点。

| 场景 | 实现与验收 |
|---|---|
| 更多、右键、长按、偏好枚举 | 用 `Menu` 和宿主按钮，枚举标出 `selectedId`。验证触发锚点、边缘翻转、点击外部、键盘关闭和焦点返回 |
| 对话框、开关、少量互斥视图 | 用 `Modal`、按需 `useModalLayer`、`Switch`、`SegmentedControl`。避免自绘遮罩与全局 z-index 竞争。只有最上层响应关闭 |
| 模块操作 | 优先复用 `Button`、宿主图标与已有控件。图标按钮给可翻译的 accessible name，装饰图标 `aria-hidden`。禁用、选中、悬停、focus-visible 都要能识别 |
| 数字密集表格 | 数字列右对齐，等宽数字，单位和日期就近展示。缺值与 0 分开，涨跌同时提供符号和 `--dsh-invest-up / --dsh-invest-down`，跟随宿主涨跌配色。长表限定滚动区，虚拟化时只订可见需求 |
| Canvas / WebGL | 延迟初始化重资源，观察容器大小、限制像素比、停用时暂停帧循环，卸载释放资源。给选中对象和数值提供可读文本及键盘入口，渲染不可用时仍能完成主要查询 |

## 布局、文案和状态

- 对照[世界样式](../../../../apps/dsh-invest-app-world/src/client/styles.ts)。所有选择器、动画名、样式节点用应用前缀，重复加载不叠加。颜色优先用宿主 `--dsw-alias-*`。两侧席位共享同一页面，尊重 `--dsh-invest-nav-inset-left` 和 `--dsh-invest-nav-inset-bottom`，别写死导航宽高。
- 根容器 `container-type: inline-size`，用 `@container` 重排后代。网格留 `minmax(0, 1fr)`，滚动子项设 `min-width/min-height: 0`。窄栏保留主任务，次要筛选收入菜单或二级页，避免整页横滚、双滚动和焦点丢失。触摸、hover、减弱动效可查能力媒体查询。按[移动端规范](../../adapt-to-mobile-ui/SKILL.md)量 390×844、320×568、横屏和平板，触控目标至少 40px，输入文字至少 16px。
- `locale/zh.json` 和 `locale/en.json` 服务插件管理页。运行期文案用本包命名空间和[双语字典](../../../../apps/dsh-invest-app-world/src/client/i18n.ts)，校验 key 和占位符，用宿主语言格式化数字与日期。`props.t` 属于核心，不假设能查到应用私有 key。切语言无需重挂整页。
- 展示面可以先画框架和可用部分，编辑面读到真实配置前别把默认值画成当前值。等待、合法空、数据陈旧、未配置、错误都要有可断言文本。失败点旁给重试或配置入口，重试保留筛选和滚动位置。检查中英文、明暗主题、长名称及断线状态。
