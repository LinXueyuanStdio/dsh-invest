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
├─ ctx.inject(['locale'])              → 字典 + 服务面
├─ ctx.inject(['configForms'])         → 偏好卡片
├─ ctx.inject(['betterSidebar'])       → 壳 A（有则用）
│     └─ 缺席时：ctx.inject(['sidebarRightTabs']) → 壳 B（既有路径）
└─ ctx.provide('invest', workbenchService)   → 窗口管理器 + widget 注册表
```

**两个壳互斥**（Q1 裁定 = B 方案）：betterSidebar 在就注册进它，
不在就退回现有 `sidebarRightTabs` + 席位路径。同一个页面组件，
两个持久化适配器（`tab.meta` / `configForms` 偏好）。

**不硬依赖 betterSidebar**：它是第三方插件、历史上真删过 API，而静态 `inject` 只有
「必需」语义 —— 服务不来插件就永不激活。**也不做「双份总览」**：betterSidebar 注册本身
会生成官方胶囊，同一页面会出现两次。

### 3.2 窗口管理器占宿主的哪些槽位

这是整个 client 半最关键的映射关系，先给结论：

| 面 | 宿主槽位 | 依据 |
|---|---|---|
| **浮层窗口**（可拖动/缩放/置顶） | `shell.overlay` | 宿主唯一的窗口级浮层：`position: absolute; inset: 0; z-index: 20; pointer-events: none`，子元素 `pointer-events: auto`。它是 `{kind:'list', scope:'root'}`，**不占任何列**，且已在所有列之上 |
| **整页画布**（无限画布 / 大图） | `main`（keyed） | 与 dsh-context 的整页同一条路；需要配一个 `sidebar.panellist` 入口（否则无开启入口） |
| **常规工作台面板** | 壳 A 的 tab / 壳 B 的右侧栏 tab | 见 §3.1 |
| **状态条 / 全局按钮** | `shell.leading`（桌面左上）、`sidebar.footer.action`（左栏底部） | 只在确实需要常驻时用 |

⚠️ **`container-type` 会吃掉 `position: fixed`**：中列与侧栏里有容器查询的祖先，
在其中渲染浮窗会被"包含块"改写坐标系。所以浮窗一律挂在 `shell.overlay`
（或 portal 到 `document.body`），**不要**在面板内直接 `position: fixed`。
这条在现有 [`src/client/styles.ts`](../../packages/dsh-invest/src/client/styles.ts) 的注释里已经踩过一次。

### 3.3 对子插件开放的 client 服务面（`ctx.invest`，client）

```ts
interface InvestWorkbenchService {
  readonly version: string;
  readonly features: readonly string[];

  /** 注册一种窗口。返回 disposer；调用方必须包在 ctx.effect 里。 */
  registerWindowType(descriptor: WindowTypeDescriptor): () => void;
  /** 注册一种 widget（窗口/画布里的内容块）。 */
  registerWidget(descriptor: WidgetDescriptor): () => void;
  /** 注册一种数据视图（带数据请求声明的 widget，核心负责取数与缓存）。 */
  registerDataView(descriptor: DataViewDescriptor): () => void;

  /** 打开/关闭/聚焦一个窗口实例；scope 决定它属于哪个会话或全局。 */
  openWindow(seed: WindowSeed, scope?: InvestScope): void;
  closeWindow(windowId: string, scope?: InvestScope): void;
  focusWindow(windowId: string, scope?: InvestScope): void;
  /** 只改实例状态（标题、位置、尺寸、meta）。 */
  updateWindow(windowId: string, patch: WindowPatch, scope?: InvestScope): void;

  getSnapshot(): WorkbenchSnapshot;
  subscribeState(listener: () => void): () => void;
}
```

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

## 6 · 待你裁决

1. **客户端布局状态的落盘位置**。两个选项：
   (a) 走 host 的 storage domain（与自选/持仓同一处，跨浏览器一致，但要一个往返）；
   (b) 走浏览器 localStorage（零延迟，但换浏览器/清缓存就丢，且与"单用户本地优先"矛盾）。
   我推荐 **(a) + 内存缓存**：写路径防抖，读路径启动时拉一次。
2. **HTTP 面是否对非插件消费者承诺**。我倾向**承诺**（它是 agent 调用投资能力的唯一
   干净入口），代价是它进入"公共 API"范畴，需要 OpenAPI 式的 schema 文档与弃用策略。
3. **浮窗是否需要"跨会话"**。better-sidebar 的 tab 是**按会话**隔离的。
   我的设计里窗口默认跟随会话，但允许标记为"全局"（例如盯盘自选）。
   如果你认为窗口本就该全局，作用域模型可以简化一层。
