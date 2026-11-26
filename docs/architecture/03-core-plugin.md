# 03 · 核心插件：双半装载与服务面

> 核心是一个**普通的 DSH 双半插件**，它对子插件开放两个服务面：
> host 半的 `ctx.invest`（数据）与 client 半的 `ctx.invest`（工作空间 + widget 注册表）。
> 名字相同、分处两侧——这不是巧合，见 §1。

<a id="d-04"></a><a id="d-06"></a>
## 1 · 核心是什么，以及一个必须先说清的边界

**核心是**：一个 DSH 插件 + 两个开放给别的 DSH 插件的服务面。
**核心不是**：一个运行时插件加载器。

这条边界必须写在最前面，因为它决定了「承载插件」这句话的实际含义：

> DSH 的浏览器半由 host 在**启动时**按 profile 的 `bundles` 决定加载哪些包
> （客户端模块由 `/plugins/<id>/client.js` 提供，到达顺序由 `dsh.client.inject` 声明）。
> **核心没有办法在运行时把一个新的 npm 包装进来。**

所以「建立于 dsh-invest 上的插件」= **各自独立安装的 DSH 插件**，它们在激活时
通过 `ctx.inject(['invest'], …)` 找到核心并注册自己。这与 better-sidebar 承载 28+
生态插件是同一个模型，也是唯一可行的模型。

由此得到两条设计纪律：

1. **核心不能假设子插件的存在**；任何能力都必须能在"零子插件"下工作
   （内建 widget 就是零子插件场景，见 §5）。
2. **核心的版本演进必须是"能力只增不减"**，否则静默打死一批已安装的子插件。

> 为什么两侧的服务同名：子插件作者写的是**同一个概念**——「投资工作台」。
> host 侧的 `ctx.invest.quote(...)` 与 client 侧的 `ctx.invest.openWindow(...)`
> 是同一个产品的两个面，同名让"我在哪一侧"变成上下文而非命名问题。
> ⚠️ 代价是**双侧同名服务在 cordis 里是两套东西**（host 与 client 是不同进程/不同
> 上下文），文档与日志里必须写明侧别，代码里永远不跨侧 import。

## 2 · host 半：数据服务面 + HTTP 面

### 2.1 入口骨架

```
apply(ctx)
├─ ctx.inject(['webServer'], …)        → 注册 /dsh-invest/* 只读路由（可缺席）
├─ ctx.provide('invest', seam)         → 对子插件开放的注册面
├─ ctx.provide('investMarket', …) 等   → 动作 / 自选 / 引擎 / 遥测的窄面
└─ ctx.effect(...)                     → provider 注册 / 调度器 / 清理
```

用户数据存工作区与全局文件夹下的文件（[15](./15-cache-and-architecture.md) D-17），不经宿主 domain。

四条都遵守仓库既有判据：**没有它核心还能用吗？能，就走动态注入 + 降级。**

### 2.2 数据服务面（`ctx.invest`，host）

对子插件开放的是**注册面**，不是查询 API：provider 把外部世界描述成 manifest /
dataset / 场景自荐，注册进核心；读路径由宿主的 Router 与 HTTP 面承担。对外暴露的
是冻结的窄面 `InvestSeam`（`packages/dsh-invest/src/host/invest/runtime.ts:170-177`）：

```ts
interface InvestSeam {
  provideVenue(manifest: VenueManifest): VenueHandle;       // 一个 venue 的八个切面
  provideVenues(manifests: readonly VenueManifest[]): () => void;
  venues(): readonly VenueInfo[];
  readonly features: readonly string[];                     // 单调能力清单
  credentialStore(options: CredentialStoreOptions): ProviderCredentials;
  provideProviderConfig(backend: ProviderConfigBackend): () => void;
  providerConfigs(): readonly ProviderConfigBackend[];
  readonly credentials: CredentialSeam;
  provideDataset(provider: DatasetProvider): () => void;
  provideDatasets(providers: readonly DatasetProvider[]): () => void;
  datasets(): readonly DatasetInfo[];
  provideScene(declaration: SceneDeclaration): () => void;
  provideSceneBinding(binding: SceneBinding): () => void;
  scenes(): readonly SceneInfo[];
  readonly homeDir: string;
}
```

查询接口（`instruments` / `series` / `panel` / `events`）**没有**作为插件 API 落地，
也不该落地：那会是第二套绕过缓存、选源与 as-of 语义的数据路径。读取统一走 HTTP
（§2.3）与宿主的 Router/feed；`asOf` 的语义在那些读面上，不在一个全局开关上。

（2026-11-27 校正：本节此前写的是一个从未落地的 `InvestDataService`。）


### 2.3 HTTP 面：为什么服务面之外还要有路由

因为**消费者不都是 DSH 插件**：用户自己的脚本、agent 的工具调用、
一个非 DSH 的前端、以及调试时的 curl，都需要一条路。

- **前缀**：`/dsh-invest/*`（**既有前缀，不动**——它是已发布插件的身份之一）。
- **鉴权**：沿用现有 loopback 门（读不到远端地址就拒绝），不引入 token 体系。
- **信封**：`{ ok: true, value }` / `{ ok: false, error: { code, message } }`。
- **校验**：出站值必须过 wire schema。这是
  [`docs/infrastructure-gaps-vs-dsh-context.md`](../infrastructure-gaps-vs-dsh-context.md)
  的 C2 缺口，接真实数据之前必须补上——否则"字段名写错"会一路走到用户界面上。
- **缓存**：现在一律 `no-store`；改成**按数据的时效分级**（快照 = 秒级 TTL，
  历史 bar = 长 TTL + immutable，日历 = 天级）。

> **服务面与路由面必须是同一份实现的两个入口**，不许各写一遍。
> 具体做法：路由处理函数只做"解析参数 → 调服务 → 序列化",业务全在服务里。

## 3 · client 半：窗口管理器 + 插件宿主

<a id="d-01"></a>
### 3.1 入口骨架

```
apply(ctx)
├─ 静态 inject: ['slots']              → ctx.slots 合法
├─ 二次挂载守卫（读原始账本）
├─ ctx.inject(['sidebarRightTabs'])    → 右栏 tab（晚到是常态）
├─ ctx.inject(['locale'])              → 字典 + 服务面
├─ ctx.inject(['configForms'])         → 偏好卡片
├─ slots.inject('shell.overlay') × 3   → 窗口层 / 详情浮层 / toast
├─ slots.inject('main' + 'sidebar.panellist') → 左栏全局面板（偏好 pinToSidebar）
└─ ctx.provide('invest', workbenchService)   → 窗口管理器 / 页面 / 详情 / 图表接缝
```

**壳只有一个**：`sidebarRightTabs`（右栏 tab）与 `main` + `sidebar.panellist`
（左栏全局面板）。betterSidebar 已经不在用，`src/` 里没有引用；
也不存在"两个壳互斥"的运行时分支。左右两个席位挂的是**同一个** `InvestTab`。
不存在 `tab.meta` 持久化适配器。

### 3.2 窗口管理器占宿主的哪些槽位

这是整个 client 半最关键的映射关系，先给结论：

| 面 | 宿主槽位 | 依据 |
|---|---|---|
| **浮层窗口**（可拖动/缩放/置顶） | `shell.overlay` | 宿主唯一的窗口级浮层：`position: absolute; inset: 0; z-index: 20; pointer-events: none`，子元素 `pointer-events: auto`。它是 `{kind:'list', scope:'root'}`，**不占任何列**，且已在所有列之上 |
| **整页面板 / 页面栈** | `main`（keyed）+ `sidebar.panellist` | `main` 与入口 id 必须逐字相同；今天承载左栏全局面板，页面栈在右栏 tab 内由 `ctx.invest.pages` 渲染（[24](./24-page-stack.md)） |
| **常规工作台视图** | `sidebarRightTabs` 的 `sidebar.right.pane.tab` 席位 | 见 §3.1；左栏的 `main` + `sidebar.panellist` 是同一组件的全局面板席位 |
| **状态条 / 全局按钮** | `shell.leading`（桌面左上）、`sidebar.footer.action`（左栏底部） | 只在确实需要常驻时用 |

⚠️ **`container-type` 会吃掉 `position: fixed`**：中列与侧栏里有容器查询的祖先，
在其中渲染浮窗会被"包含块"改写坐标系。所以浮窗一律挂在 `shell.overlay`
（或 portal 到 `document.body`），**不要**在面板内直接 `position: fixed`。
这条在现有 [`src/client/styles.ts`](../../packages/dsh-invest/src/client/styles.ts) 的注释里已经踩过一次。

### 3.3 对子插件开放的 client 服务面（`ctx.invest`，client）

```ts
interface InvestWorkbenchService {
  readonly version: string;                 // 只用于诊断
  readonly features: readonly string[];     // 单调能力清单，插件用它探测

  // 窗口与内容块
  registerWindowType(descriptor: WindowTypeDescriptor): () => void;
  registerWidget(descriptor: WidgetDescriptor): () => void;
  registerDataView(descriptor: DataViewDescriptor): () => void;
  openWindow(seed: WindowSeed, scope: InvestScope): string;
  closeWindow(windowId: string, scope: InvestScope): boolean;
  focusWindow(windowId: string, scope: InvestScope): boolean;
  updateWindow(windowId: string, patch: WindowPatch, scope: InvestScope): boolean;
  setActiveInstrument(instrumentId: InstrumentId | null, scope: InvestScope): void;
  getSnapshot(scope: InvestScope): WorkbenchSnapshot;
  subscribe(listener: () => void): () => void;

  // 一级页面与宿主页面栈
  readonly nav: InvestNavRegistry;          // register / show / list
  readonly pages?: InvestPagesApi;          // register / open / close / closeAll

  // 标的详情（工厂 / 模板 / 插槽 / 全局实例）
  readonly instrumentDetail?: InstrumentDetailFace;

  // 图表：浏览器直连 provider + 14 个接缝
  readonly charts: ChartProviderRegistry;   // register / get / list
  readonly chart: ChartContributionRegistry; // panel/action/icon/rank/state/...

  // 推送式 dataset（没有 read）
  readonly data?: InvestDataApi;
  readonly quotes?: InvestQuotesApi;

  // 自选 / 更新 / 首次引导 / provider 配置面板
  readonly watchlist: WatchlistRegistry;
  readonly update?: InvestUpdateFace;
  readonly onboarding: OnboardingRequest;
  readonly providerConfigPanels: ProviderConfigPanelRegistry;
}
```

完整的字段与 `INVEST_FEATURES` 的能力名以
[`src/client/invest/types.ts`](../../packages/dsh-invest/src/client/invest/types.ts)、
[`src/client/invest/service.ts`](../../packages/dsh-invest/src/client/invest/service.ts) 为准；
用法与红线见 [06](./06-plugin-contract.md)。

与 better-sidebar 的服务面**刻意保持相似的形状**（descriptor + register + disposer +
`version`/`features` 探测），因为那是生态已经验证过的形态；差的只有"窗口"这一层。

## 4 · 生命周期与版本协商

- **注册必须包在 `ctx.effect` 里**，disposer 由 cordis fiber 在卸载/HMR 时调用。
  忘了包的表现是：下一次激活抛 `already registered`——这是 better-sidebar 文档里
  反复强调的坑，我们照抄纪律。
- **能力探测而不是版本比较**：子插件写
  `invest.features.includes('dataView')`，不要写 `invest.version >= '2.1'`。
  版本号只用于日志与"太老就别装了"的粗判。
- **降级方向永远是"少一个功能"，不是"整个界面不出现"**：
  核心服务缺席 → 子插件不注册；核心太老 → 子插件不注册它不认识的部分；
  数据源缺席 → 窗口照常打开、里面是"可重试的失败说明"（[AGENTS.md](../../AGENTS.md) 的数据态约定）。

## 5 · 内建 widget 必须是契约的第一个消费者

核心自带若干 widget（自选表、K 线、交易日历、组合概览……）。
**它们必须通过与第三方完全相同的 `registerWidget` / `registerDataView` 路径注册**，
不许有"内部捷径"。

理由不是美学：一旦内建走捷径，契约就会在半年内退化成"只有外部人才用的二等接口"，
而所有真问题（生命周期、作用域、持久化、错误态）都发生在那个二等接口上。
better-sidebar 明确 dogfood 了这条（内建 6 tab / 3 viewer 与第三方走同一服务）。

## 6 · 已裁决与现状（2026-11-27）

1. **布局落盘**：已定**布局走浏览器 `localStorage`**（[04 §5](./04-window-manager.md)），
   但完整 layout store 尚未实现；今天落盘的只有一级导航偏好（`dsh-invest:nav:v1`）、
   上次路径与 dataset 快照（[13](./13-layout-state.md) 的现状校正）。
   用户数据（自选、设置、图表、账户、策略、执行会话）走工作区/全局文件，不进宿主 domain。
2. **HTTP 面**：已经是对非插件消费者承诺的入口（`/dsh-invest/*`，loopback 门，
   `{ok,value}` / `{ok,error}` 信封）；出站 wire schema 仍是缺口（§2.3）。
3. **浮窗作用域**：服务层支持 `session` / `workspace` / `global` 三种 `scopeKey`，
   但渲染面只有**全局**一层（`shell.overlay` 只挂 `globalScope()`）。
   会话/工作区作用域的浮窗尚未落地，所以"跨不跨会话"暂时不是一个要选的选项。
