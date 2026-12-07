# 06 · 子插件契约

> 这份文档是**写给要写 dsh-invest 插件的人**的：一个插件由哪些文件组成、
> 用哪些方法注册、拿到什么 props、以及六条不许越过的红线。
> API 的**定义**在 [03 §3.3](./03-core-plugin.md)，这里讲**怎么用**。

## 0 · 一个插件的最小形状

只有两种真实形状（都能在仓库里找到实例），按你要做的事选。

### 0.1 只供数据的 provider —— `integrations/dsh-invest-provider-sse`

```
dsh-invest-provider-sse/
├─ package.json              # dsh.bundle.patch + peerDependencies: dsh-invest
├─ cordis.patch.yml          # insert 的 id/name 都是完整包名
├─ src/index.ts              # host 半：ctx.effect(() => ctx.invest.provideVenues([...]))
├─ src/shared/manifest.ts    # VenueManifest（catalog / history …）
└─ locale/ icon.svg
```

它**没有浏览器半**：目录与 K 线都经宿主的 `/dsh-invest/data/sse/*` 取。
`package.json` 里决定"能不能装上"的几行就是（实际内容，节选）：

```jsonc
{
  "exports": { ".": "./lib/index.js" },
  "dsh": { "bundle": { "patch": "./cordis.patch.yml" } },
  "peerDependencies": { "dsh-invest": "workspace:^" }
}
```

host 半的整份入口（`src/index.ts` 节选）：

```ts
export const name = 'dsh-invest-provider-sse';
export const inject = ['invest'];   // provider 的全部用途就是注册，静态注入是对的

export function apply(ctx: InvestHostCtx): void {
  ctx.effect(() => ctx.invest.provideVenues(
    sseManifests().map((manifest) => ({ ...manifest, plugin: name })),
  ), 'sse:venues');
}
```

### 0.2 带浏览器半的应用插件 —— `packages/dsh-invest-watchlist`

```
dsh-invest-watchlist/
├─ package.json           # exports "." 与 "./client"；dsh.client.platform/inject
├─ cordis.patch.yml
├─ src/index.ts           # host 半：宿主动作、动态注入宿主服务
└─ src/client/index.tsx   # client 半：ctx.inject(['invest'], …) → nav / window 注册
```

```jsonc
// package.json（实际内容，节选）
{
  "exports": { ".": "./lib/index.js", "./client": "./lib/client.js" },
  "dsh": {
    "bundle": { "patch": "./cordis.patch.yml" },
    "client": { "platform": "web", "inject": ["dsh-invest"] }
  },
  "peerDependencies": { "dsh-invest": "workspace:^", "react": "^18.3.1" },
  "peerDependenciesMeta": { "react": { "optional": true } }
}
```

```ts
// src/client/index.tsx（节选）
export const name = 'dsh-invest-watchlist';
export const inject = ['slots'];    // 静态只留"任何部署都有"的外壳核心服务

export function apply(ctx: ClientCtx): void {
  ctx.inject(['invest'], (injected) => {              // 动态：核心可能不在
    const invest = investOf(injected.get('invest'));  // 形状再证，见 §4
    if (invest === undefined) return;                 // 核心缺席 = 什么都不做
    const disposers: Array<() => void> = [];
    if (invest.features.includes('nav')) {            // 能力探测，不比较版本号
      disposers.push(invest.nav.register({ id: 'watchlist', order: 20, /* … */ }));
    }
    return () => { for (const dispose of disposers.reverse()) dispose(); };
  });
}
```

**三条不能省**：`features` 探测、注册挂在 disposer 上（`ctx.effect` 的返回值，或
`ctx.inject` 回调的返回值）、**按需动态 `ctx.inject`**。静态 `inject` 只留给"任何部署都有"
的外壳核心服务（本仓库只有 `slots`）与 provider 的 `invest`（注册是它唯一用途，
核心不在时 pending 是正确状态而不是要降级的错误）。

## 1 · 注册面，怎么选

能力清单是 `INVEST_FEATURES`（`packages/dsh-invest/src/client/invest/service.ts`）：
**只增不减**，按 `features.includes(...)` 探测，不比较版本号。可用的面按用途分：

| 你要做的 | 用哪个（能力名） | 核心帮你做什么 |
|---|---|---|
| 投资 tab 里的一个一级页面（自选页、行情页……） | `ctx.invest.nav`（`nav`） | 导航组（左/底）、切页、会话/工作区透传；`id` 就是路径（§6.7） |
| 整页覆盖工作台的第三层（详情、执行会话、引导） | `ctx.invest.pages`（`pages`） | 页面栈：压栈/弹栈、标题、返回 |
| 标的详情里的页签/区块 | `ctx.invest.instrumentDetail`（`instrumentDetail` / `…Factory` / `…Template` / `…Slots` / `…Global`） | 模板、插槽、全局实例、持久化、行情端口 |
| 一块自己管数据的 UI（画板、iframe、实时推流图） | `registerWidget`（`widget`） | 只给容器、生命周期、可见性、尺寸 |
| 一种可以打开很多次的窗口（自选表、复盘窗口） | `registerWindowType`（`windowType`） | 窗口创建/销毁/聚焦/层叠/几何（§2.2） |
| 一块"给我这些数据我就画"的 UI | `registerDataView`（`dataView`） | 取数、缓存、单飞、错误态与重试（§3） |
| 图表侧的一种贡献（面板/动作/指标/画法……） | `ctx.invest.chart.*`（14 个能力名） | 把描述符编译成 Vela 的接缝（§6.5） |
| 浏览器直连的图表 provider / 周期表 | `ctx.invest.charts`（`chartProvider`） | 只登记，不代替宿主取数（见 §7 U-12） |
| 消费宿主推送的数据（卡片/榜单/热力图） | `ctx.invest.data`（`datasets`） | mux 上的 dataset 订阅：身份合并、轮询/推送、版本投影 |
| 读/写 spark、指数 trends 这类线序列历史 | `ctx.invest.history`（`history`） | 唯一 IndexedDB 历史库：覆盖写最近一窗；K 线仍由 provider 读穿透 |
| 往自选表里加列/动作/详情页 | `ctx.invest.watchlist`（`watchlist`） | 数据与文件由核心持有，插件只扩展示 |
| 插件更新检查 / 安装 | `ctx.invest.update`（`update`） | 24h 缓存、只读 peer 的权限门 |
| 请求重新打开首次引导 | `ctx.invest.onboarding`（`onboarding`） | 全局引导状态与画像 |
| provider 配置的自定义面板 | `ctx.invest.providerConfigPanels` | 与通用表单同一份「secret 只有掩码」视图（§6.8） |

**怎么选（2026-11-27 的实际用法）**：展示面优先 `nav` 页面 + `data` 订阅（行情页、首页、
资产页都是这个形状）；需要标题栏、可多开、能层叠的独立面板用 `registerWindowType`；
图表里的东西走 §6.5 的接缝。**`registerDataView` 能力与契约都在，但今天没有插件用它**
（核实时 grep：只有核心自己的测试）—— 它的三态/重试契约仍是想"自带取数的 UI"最省事的一层，
不要因为暂时没人用就各自再写一套取数。

**默认原则**：能把取数交给核心就交。每个插件各自实现 loading/error/aggressive-retry
的结局一定是有人漏了某个分支，而漏掉的那一个会变成"永恒转圈"
——这正是 [`AGENTS.md`](../../AGENTS.md) 数据态约定要消灭的东西。

## 2 · 描述符

### 2.1 公共字段

```ts
interface DescriptorBase {
  /** 必须带命名空间前缀：`<插件短名>:<局部 id>`，例 `watchlist:table`。 */
  readonly id: string;
  /** 语言跟随：写成 thunk，核心在渲染期解析。 */
  readonly title: string | (() => string);
  readonly description?: string | (() => string);
  readonly icon?: ReactNode | ((size: number) => ReactNode);
  /** 缺省 'session'：跟随当前会话；'global' 表示跨会话常驻（盯盘）。 */
  readonly scope?: InvestScopeKind;
  /** 单调能力清单里，本描述符要求的能力；不满足则注册被拒（§4 的第二道防护）。 */
  readonly requires?: readonly string[];
}
```

（**没有** `settings` 字段：设置走宿主 `configForms` 的命名空间与插件自己的 store，
见 §6.9 与 `dsh-invest-watchlist` 的 `settings.ts`。）

### 2.2 `WindowTypeDescriptor`

```ts
interface WindowTypeDescriptor extends DescriptorBase {
  /** true = 同类窗口只存在一个（`openWindow` 变成聚焦）。缺省 false。 */
  readonly singleton?: boolean;
  /** 默认几何（部分字段，缺的走核心默认值）。坐标是**帧坐标**，不是视口。 */
  readonly geometry?: Partial<WindowGeometry>;
  /** 首选落点。⚠️ 当前只记在窗口快照上，**没有钉靠实现**（见 §7 U-17）。 */
  readonly home?: 'float' | 'dock-left' | 'dock-right' | 'dock-bottom' | 'canvas';
  readonly caps?: { minW?: number; minH?: number; resizable?: boolean; closable?: boolean; pinnable?: boolean };
  /**
   * 是否显示标的徽标与联动开关。缺省 `true`；日历、任务栏这类设成 `false`，
   * 否则每一格都会挂一个毫无意义的 600519。
   */
  readonly instrumentAware?: boolean;
  component(props: WindowComponentProps): ReactNode;
}
```

（**没有** `onOpen` / `onActivate` / `onClose`：窗口生命周期只由快照驱动，
组件用 `useSyncExternalStore` 读 `getSnapshot(scope)`。）

### 2.3 组件拿到的 props

```ts
interface WindowComponentProps {
  readonly ctx: ClientCtx;
  readonly invest: InvestWorkbenchServiceLike;   // 服务面，不用再 get()
  readonly win: InvestWindow;   // { id, typeId, title, geometry, state, home, z, link, instrumentId, meta, visible }
  readonly scope: InvestScope;                   // { kind: 'session' | 'global', … }
  setTitle(title: string): void;                 // 语义化小 API，不要暴露 updateWindow
}
```

> **性能门在 `win.visible` 上，不是一个顶层 prop**：`false` = 窗口已最小化。
> 组件**必须**在此刻暂停轮询与动画。它不是优化建议而是**契约**：
> 一个 12 窗口的工作台里，只要有两个插件忽略了它，整机就会一直满载。
> 核心刻意**不建模遮挡**（那需要完整布局几何与层序求交，是窗口管理器的实现细节）。

## 3 · 数据声明（`registerDataView`）

```ts
interface DataViewDescriptor<T> extends DescriptorBase {
  /** 声明"我要什么"，而不是"怎么拿"。纯函数，不许有副作用。 */
  request(state: DataViewState): DataRequest;
  /** as-of 语义：缺省 'latest'（盯盘）；复盘/回测给固定时间戳。 */
  asOf?(state: DataViewState): AsOf;
  component(props: DataViewProps<T>): ReactNode;
}

interface DataViewProps<T> {
  status: 'loading' | 'ready' | 'unavailable';   // 三态与宿主 configForms 快照同形
  data?: DataResult<T>;                           // 信封：{ ok, data, asOf, stale? } / { ok:false, code, message }
  error?: DataError;
  retry(): void;                                  // 失败自带重试入口
  stale?: { asOf: AsOf; fetchedAt: number };      // 陈旧要说得出来
  refresh(): void;
}
```

- **`status` 三种取值与宿主 `configForms` 快照同形**（`loading | ready | unavailable`），
  不是巧合：整个生态的"数据态"用同一套词，界面组件才能被复用。
- **失败了必须给 `retry()`**，而且重试按钮要跟着失败点走（[AGENTS.md](../../AGENTS.md)）。
- `request` 是纯函数 → 核心可以据此**去重**（两个窗口要同一份数据只打一次上游）与**缓存**。
- ⚠️ **现状（2026-11-27）**：这条面**没有插件消费者**（grep 只有核心测试）。
  它是"自带取数的 UI"的现成契约，不是当前展示面的主流路径（主流是 §1 的
  `nav` + `data` 订阅）。用它之前先确认你要的数据确实能表达成
  `DataRequest`（今天只有 `series` 与 `panel` 两种 kind）。

## 4 · 版本协商与降级

```ts
// 形状再证：每个插件自己写一份（`dsh-invest-watchlist/src/client/services.ts` 的 `investOf`），
// 只读它真正用到的那几个成员，不把核心的整张服务面拉进来。
const invest = investOf(injected.get('invest'));
if (invest === undefined) return;                          // 核心没装 / 形状不符
if (!invest.features.includes('windowGeometry')) return;   // 核心太老
```

- **能力探测，不要比较版本号**。`version` 只用于日志（`INVEST_SERVICE_VERSION`）。
- 每个描述符还可以声明 `requires: ['dataView']`，由核心在注册时兜底拒绝——
  两层防护，因为"我探测了但忘了"是最常见的疏漏。
- 降级的正确方向永远是**少一个功能**，而不是"整个界面不出现"，
  更不是抛异常（抛出去会打到宿主的错误边界，可能连累整列）。

## 5 · 六条红线

1. **host 半不许 value-import 核心；浏览器半只允许 `dsh-invest/client` 的公共件。**
   host 半 value-import 会把核心打进你的产物，于是**两个副本各自持有状态**
   （两份 store、两次注册表）。浏览器半的 `dsh-invest/client` 在构建里是 external，
   由模块加载器按包 id 共享，所以可以 value-import 它公开的 UI 件 ——
   今天只有 `motion` 与 `PageHeader`（`packages/dsh-invest-home` 的
   `discover/card-frame.tsx` / `pages/card-page.tsx` 是实际消费者）。
   除此之外一律 `import type`，内部 store / service 仍不许拿。
   值例外只有 `dsh-invest/identity`（`marketKey` 等纯函数，入口无运行时依赖），
   但两半的构建口径不同：**host 半保持 external**（Node 按 `exports` 解析子路径）；
   **浏览器半必须把它打包进产物** —— 客户端模块表只登记每个包的 `./client` 一个 id，
   `dsh-invest/identity` 没有行可查，留成运行期 require 会让整份插件不激活。
   浏览器构建的 external 因此只写 `'dsh-invest/client'`，不要写 `'dsh-invest'`
   （esbuild 的包名 external 连子路径一起外部化）。
2. **不许绕过服务面直接取数**（直接 `fetch` / 读文件 / 起子进程）。
   不是为了管制，是因为绕过之后：缓存失效、as-of 失效、限速失效、
   审计失效、凭据边界失效——五个正确性问题一次全中。
3. **用户数据走核心的文件存储与服务面，不许自己另起一套路径。**
   自选由核心持有（`<workspace>/.dsh/invest/watchlist.json` 与全局同名文件，
   原子写 + revision CAS + 坏文件不覆盖），插件只通过 `ctx.invest.watchlist` 加列/动作/详情页；
   设置、图表、账户、策略、执行会话也都在核心定义的目录与 `FileStore` 纪律下
   （[05 §8](./05-data.md#d-13)、[12](./12-user-data.md)）。
   你写到自己发明的文件里，别的插件看不见，用户会得到两个互不同步的自选列表。
   **唯一例外**是 provider 的配置与凭据：那本来就该由 provider 自己实现，
   但必须经 `ctx.invest.provideProviderConfig` / `ctx.invest.credentialStore` 注册（§6.8）——
   核心负责投影、掩码与"保存在哪一层"的口径。
4. **id 必须带命名空间前缀**，否则两个插件撞 id 时核心只能拒绝后来者。
5. **注册必须挂在 disposer 上**（`ctx.effect` 的返回值，或 `ctx.inject` 回调的返回值），
   否则 HMR 之后第二次激活会抛 `already registered`。
6. **窗口不可见时必须停**（`win.visible === false`，即已最小化）：
   暂停轮询、暂停动画、暂停定时器。

## 6 · 一个完整的真实插件（自选：一级页面 + 窗口）

`packages/dsh-invest-watchlist` 的浏览器半就是这份形状：一个 nav 页面 + 一个
可多帧打开的窗口，注册全部挂在 `ctx.inject` 回调返回的 disposer 上。

```tsx
// dsh-invest-watchlist/src/client/index.tsx（删节）
const WATCHLIST_NAV_ID = 'watchlist';
const WATCHLIST_WINDOW_ID = 'watchlist:table';

function WatchlistPage(props: InvestNavPageProps): ReactElement {
  // 会话/工作区由核心的页面壳传下来；页面自己不再读 useSession。
  const scope: InvestScope = props.sessionId === undefined
    ? { kind: 'global', workspaceId: null, sessionId: null }
    : { kind: 'workspace', workspaceId: null, sessionId: props.sessionId };
  return <WatchlistSurface scope={scope} workspace={props.workspace} visible />;
}

export const name = 'dsh-invest-watchlist';
export const inject = ['slots'];

export function apply(ctx: ClientCtx): void {
  ctx.inject(['invest'], (injected) => {
    const invest = investOf(injected.get('invest'));   // 形状再证
    if (invest === undefined) return;
    const disposers: Array<() => void> = [];

    if (invest.features.includes('windowType')) {
      disposers.push(invest.registerWindowType({
        id: WATCHLIST_WINDOW_ID,
        title: () => t('window.title'),
        singleton: true,
        instrumentAware: false,          // 自选表没有"当前标的"
        geometry: { w: 900, h: 560 },
        component: (props: WindowComponentProps) => <WatchlistSurface
          scope={props.scope}
          visible={props.win.visible}    // 性能门：最小化时停轮询
        />,
      }));
    }

    if (invest.features.includes('nav')) {
      disposers.push(invest.nav.register({
        id: WATCHLIST_NAV_ID,            // 同时是页面路径
        order: 20,
        title: () => t('nav.title'),
        description: () => t('nav.description'),
        icon: (size, selected) => watchlistIcon(size, selected),
        component: WatchlistPage,
      }));
    }

    return () => { for (const dispose of disposers.reverse()) dispose(); };
  });
}
```

三件事值得注意：

- **没有 `invest.emit`**。`ctx.invest` 上没有事件总线（§7 第 3 条）；跨插件协作今天只有
  服务面：`ctx.invest.data` 订阅 dataset、`ctx.invest.watchlist` 扩展自选、`ctx.invest.report`
  报诊断事件。
- **页面与窗口共享同一个数据源**（`/dsh-invest/watchlist` → 核心的 watchlist 服务），
  插件不各存一份。
- **能力探测在注册前**，注册本身不 gate 整个 `apply`：老核心只少一个窗口/一个页面。

## 6.5 · 图表侧扩展面（`ctx.invest.chart`）

Vela 的扩展接缝由核心编译，插件只交描述符，**不需要** value-import Vela 的注册面。例外是 Pine 引擎：它为 `stableSeriesId` 引入了 `@luxalgo/vela/plugin`，但不调用 `register*`（AGENTS.md 记了这条边界）。

14 种注册方法（能力名散见 `INVEST_FEATURES`：`chartPanel` / `chartAction` / `chartType` / `nativeIndicator` / `layout` / `keybinding` 等，部分沿用 `symbolRanking` / `rendererLayer` 旧名）。`api.marks` 是实例能力（换标的/周期时清空），不是第 15 个注册方法：

| 方法 | 交什么 | 生效时机 |
|---|---|---|
| `panel` | `mount(container, PanelApi)` | 立即（下一次 `refreshActions`） |
| `action` | 顶栏 / 右键菜单项 | 立即 |
| `icon` | 原始 `<svg>` | 立即（撤销不移除，Vela 不导出 unregister） |
| `rank` | `(symbol) => number \| undefined` | 打开选择器时；核心合成唯一 hook |
| `state` | `global` / `cell` 两段 `serialize`/`restore` | 下一次写盘 / 载入 |
| `chartType` | 价格样式（`barTransform`、`settings`、`dataEngine`） | 下一次打开样式选择器 |
| `nativeIndicator` | 原生指标（`inputsSchema`、`create`） | 下一次打开指标选择器 |
| `layer` | 渲染层（**没有 api**，纯绘制） | 下一张图 |
| `layout` | 布局定义 | 立即 |
| `legendAction` / `legendCallout` | 图例按钮 / 气泡 | 立即 |
| `defaultEngine` | 一种语言的默认脚本引擎 | 下一次建图 |
| `attachment` | 挂进工作区的附件 | 立即 |
| `keybinding` | 键盘绑定 | 立即 |

`api.marks` 不在这张表里：它挂在每次挂载拿到的 `ChartApi` 上，由核心在标的/周期变化时清空并通知。

规则：

- **id 必须 `<plugin>:<local>`**；核心派生 DOM id（`:` → `--`）与图标 id（`dsh-invest-<domId>`）。
  核心自己的贡献保留 `dsh-invest-*`，不走这条面。
- **回调入参都是核心的 `ChartApi` / `PanelApi` / `EngineApi`**，没有 `chart`、没有
  `DataControl`。行情只经 `api.market`（宿主路由），不给裸 `fetch`。
- **失败只让一条缺席**：`when` 抛错按 `false`；`run`/`mount`/`serialize`/`create` 抛错只
  `warn`（能上屏时再给 `toast`）。
- **晚注册**：注册表变化后核心调 `workspace.refreshActions()`，动作/面板/附件/图例立即
  生效；渲染层只对之后挂载的 renderer 生效。
- `api.marks` 是实例能力：换标的/周期时核心**清空**并通知（`api.onMarketChange`），
  插件自己决定新标的上铺什么；标记不持久化。
- `panel` 另有 `fill` 字段：面板自己管滚动，核心松开 Vela 面板 body 的
  padding/overflow，销毁时还原。panel id 由贡献 id 派生（`:` → `--`）。
- 核心自己也在用这条面：「自选」侧栏面板由 `chartContributionRegistry.panel(...)`
  登记（id `dsh-invest:watchlist` → panel id `dsh-invest--watchlist`），内容仍由
  watchlist 子插件的 `invest.watchlist.panelView()` 提供。

**刻意不开放**：自定义渲染器、自定义 data feed、自定义主题对象、顶栏 slot 接管
（理由见 [设计文档](../superpowers/specs/2026-11-06-vela-extension-seams-design.md) §4.1）；
绘图类型与渲染默认值上游不支持 / 波及面过大（同文 §4.2）。

## 6.6 · 标的详情数据面（manifest 的 `detail` 切面）

Vela 的「标的详情」面板（`资讯 / 简况 / 公告`）由核心自带，数据由 provider 通过
**manifest 的 `detail` 切面**提供。盘口不在这里：它走 market 的 `orderbook`，header
的报价走 `ticker`。详情和 catalog/history/snapshot 一样，随 venue
一次注册。纯资讯源用 **detail-only manifest**（`markets: []`），因为 detail caps
没有市场轴。

```ts
import type { VenueManifest } from 'dsh-invest';

const myVenue: VenueManifest = {
  id: 'my-plugin',
  display: { zh: '我的行情', en: 'My feed' },
  markets: [],                         // detail-only；有行情时照常声明 markets
  facets: {
    detail: {
      // planes 是场景平面（`stock:cn` / `crypto:spot`），不是 manifest 的市场轴：
      // 同一份资讯可以服务多个市场，所以它在 provider 上声明。
      caps: { sections: ['news', 'profile'], planes: ['stock:cn'] },
      priority: 100,                   // 同一 section 多个 provider 时小的先；不合并
      // 一个源覆盖多个平面时按标的解析；缺省 = caps.planes 的唯一值。
      planeOf: ({ symbol }) => symbol.startsWith('6') ? 'stock:cn' : 'etf:cn',
      accepts: ({ venue, symbol }) => venue === 'my-plugin' && symbol !== '',   // 字段是 symbol
      async profile(query, ports) {
        const { status, body } = await ports.fetchJson('https://…');
        if (status === 404) return { ok: false, code: 'not-covered', message: '没有这只标的。' };
        if (status !== 200) {
          return { ok: false, code: 'upstream-error', message: `HTTP ${status}`, retryable: true };
        }
        return { ok: true, data: /* ProfileDocument */ { title: '', sections: [] }, asOf: ports.now() };
      },
    },
  },
};

export function apply(ctx) {
  // 注册句柄交给 provider 自己的 effect；卸载时整条 venue（含 detail）一起撤销。
  ctx.effect(() => ctx.invest.provideVenues([myVenue]), 'my-plugin:venue');
}
```

切面形状（`packages/dsh-invest/src/shared/invest/manifest.ts` 的 `DetailFacet`）：

```ts
export interface DetailFacet {
  // sections: news | announcements | profile
  // planes: 场景平面；缺省 = 不分面（旧 provider 落在 detail:<section>）
  readonly caps: { readonly sections: readonly DetailSection[]; readonly planes?: readonly string[] };
  readonly priority?: number;
  planeOf?(ref: DetailTarget): string | undefined; // 缺省 = caps.planes 的唯一值
  accepts(ref: DetailTarget): boolean; // DetailTarget = { venue, symbol }；纯函数
  news?(q: DetailQuery, ports: DetailPorts): Promise<DetailResult<NewsFeed>>;
  announcements?(q: DetailQuery, ports: DetailPorts): Promise<DetailResult<NewsFeed>>;
  profile?(q: DetailQuery, ports: DetailPorts): Promise<DetailResult<ProfileDocument>>;
  live?(section: DetailSection, q: DetailQuery, ports: DetailLivePorts,
        onResult: (result: DetailResult<unknown>) => void): Promise<DetailLive | undefined>;
}
```

三类 section 的形状（`NewsFeed` / `NewsFeed` / `ProfileDocument`）、`DetailResult`
与 HTTP 信封见 `packages/dsh-invest/src/shared/detail.ts`。四条规则：

1. **出站只走 `ports.fetchJson`**：代理、并发闸、退避、计量都在宿主。
2. **`accepts` 是纯函数**：入参是 `DetailTarget{ venue, symbol }`（不是 `ticker`）；核心会 try/catch，抛错按 false。
3. **没有数据就 `not-covered`**：不要用 K 线编五档，也不要把「没有公司简况」做成 error。
4. **一个 section 的失败不拖垮另外两个**：provider 内部按 section 隔离；可选段失败
   用 `ProfileDocument.warnings`，整体仍 `ok:true`。

同一个 section 多个 provider 时，核心按 `priority` 升序回退；**不合并**。需要聚合的
源在 provider 内部自己聚合。缓存 TTL：`news 60s / announcements 5min / profile 10min`；失败不缓存。

**场景按 section × 平面拆开**，读路径也是同一把尺子：

- 候选身份是 `<venue>:<section>`（`eastmoney.sh.stock:news` / `coindesk:news`）；
  一个 manifest 的 news / announcements / profile 投影成三个独立候选。
- 场景 id 是 `detail:<section>:<plane>`（`detail:news:stock:cn` /
  `detail:news:crypto:spot`）；没有声明平面的旧 provider 才落到 `detail:<section>`。
- 平面由读路径的候选自报（`planeOf` 优先，其次唯一 `caps.planes`）；同一
  `(scene, source)` 的样本与熔断因此不会跨市场混算。
面板与 agent 读的是同一条流水线：`detail.read`（`news` / `announcements` / `profile`）与
`detail.providers` 已进动作面，所以 provider 不需要为「给 agent 用」再开一条接口。
非 A 股 provider 的扩展交接单见
[2026-11-06-stock-detail-provider-handoff.md](../superpowers/specs/2026-11-06-stock-detail-provider-handoff.md)。

## 6.7 · 一级页面（`ctx.invest.nav`）

有些插件要的不是「一块面板」，而是**投资 tab 里的一个一级页面**：它自己画标题栏、
自己管滚动，用户从导航组里点进去。给它一个独立右侧栏 tab 是错的 —— 那会多出一层
tab 条，而且页面之间互相切走之后没有常驻入口。所以要的是一个和宿主同形的**列表席位**。

形状照宿主的 `sidebar.panellist`
（`references/deepseek-harness` `dsh-v0.2.2-rc.3-608-g39163dd30f`，
`packages/client/ui-sidebar/src/client/contract/slots.ts:45`）：一个 list，条目带
`{ id, label, order }`，点击时 `selectPanel(id)` 把 `main` 这个 keyed 席位切成对应
页面（同文件 `SidebarRoot.tsx` 的 `PanelRow`）。插件只加一项，不拥有导航条。

```ts
import type { InvestNavPageProps } from 'dsh-invest/client/service'

// apply 里，等服务面到达之后：
const off = ctx.invest.nav.register({
  id: 'watchlist',                 // 同时是 ui.ensure 的 path,必须稳定可读
  order: 20,                       // 默认顺序;用户可以在自定义弹窗里改
  title: () => t('nav.title'),     // thunk 才会跟随语言
  description: () => t('nav.description'), // 自定义弹窗卡片上的一句话
  icon: (size) => createElement(ListChecks, { size }),
  component: ({ t, locale, sessionId, workspace }: InvestNavPageProps) => el,
})
```

约定：

- **`id` 就是路径。** `shell.navigate(id)`、`ui.ensure({ path: id })`、`path` 恢复
  用的是同一个字符串；不要再维护第二套「tab kind → path」映射。
- **页面只有一个宿主 tab。** 图表/自选/策略都住在「投资」tab 里；插件页面也一样。
  `nav.show(id)` 是给命令/快捷键这类非 React 入口用的（它会切页并把 tab 摆到前台）。
- **能力探测用 `features.includes('nav')`。** 老核心没有这条面时，插件应当只少一个
  页面，不要因此让整个插件失败。
- **页面的会话/工作区由宿主传入。** `InvestNavPageProps` 里的 `sessionId`/`workspace`
  已经在 tab 根解析过；页面不要再自己读 `useSession`，那条路在非 tab 挂载点上没有。
- **顺序与显隐是用户偏好，插件只给默认值。** 长按导航按钮打开自定义弹窗，用户可
  勾选显隐、拖拽排序；整份偏好存在浏览器 `localStorage`（键 `dsh-invest:nav:v1`）。
  `order` 只决定「用户没改过时」的顺序；新页面默认显示并追加在已保存项之后。
  ⚠️ 窗口/页面布局本身**还没有**落盘（[13](./13-layout-state.md) 记录现状），
  导航偏好是今天唯一被持久化的那份 UI 编排状态。

布局：面板宽（>720px）时导航在左上、竖排、图标在上文字在下；窄面板或矮面板
（手机横屏）翻成底部横排、每项均分宽度。判据跟随**面板自身尺寸**（`ResizeObserver`
写 `data-layout`），不是视口宽度 —— 右侧栏的宽度跟折叠/拖拽/全屏走，视口不动。
这里没有用容器查询，因为 `container-type` 会成为页面内联 `position: fixed` 弹层的
包含块（自选的三个弹层就是这种形态）。

导航条是**浮层**（`position: absolute`），压在页面内容之上，不占页面的布局空间：
页面照旧铺满整个面板，要不要让位由页面自己声明。同一份几何有两个消费面：

- CSS：`InvestApp` 在根上写继承的自定义属性 —— `--dsh-invest-nav-width/height` 与
  `--dsh-invest-nav-inset-{top,right,bottom,left}`。竖栏只有 `inset-left` 非零，底部
  横栏只有 `inset-bottom` 非零，页面同时写 `padding-left:
  var(--dsh-invest-nav-inset-left, 0px)` 与 `padding-bottom:
  var(--dsh-invest-nav-inset-bottom, 0px)` 就能覆盖两档（另一档读到 0）。
- JS：`InvestNavPageProps.navGeometry` 给出 `{ dock, thickness, inset, rect }`，
  给画布这类需要按导航矩形排版/落点的页面。缺省（无导航条）时它缺席。

宽档在**能悬停的精细指针**上默认收起：指针进入左缘 28px 热区时在 240ms 内滑入，
离开导航/悬停浮层 320ms 后滑出；左缘留一条 3px 的提示线。**刚打开、以及从底部
横栏换到左侧竖栏时，导航先完整亮 3 秒再收**，免得收起态的提示线太安静、没人知道
那里有导航。悬停浮层开着、键盘焦点在导航里时保持展开；焦点进入导航本身也会把它
拉出来，Tab 走出去才收。**因此这一档的 `inset.left` 是 0**，页面不必再为竖栏留
左边距。触摸/无悬停环境保持常驻，页面仍按竖栏宽度让位；`prefers-reduced-motion`
下不做滑动。

整页（页面栈）打开时导航条让位：整页层 `z-index: 20` 盖住它，`InvestApp` 同时把
导航条标成 `covered`（`inert` + 不画），键盘也摸不到它。

**偏好对话框。** 页面不自己装设置面：`ctx.invest.preferences.open(tab, seat)` 发出打开请求
（能力 `preferences`），核心在 tab 根统一画一份 `PreferencesDialog`。`tab` 是
`general / replay / proxy / providers / trading / about`；`seat`（`tab` / `main`）决定
画在哪一席，页面传自己的 `props.seat`——左右两个席位同时挂着时各认各的请求。
典型用例是资产页的「连接交易账户」停在 `trading`。老核心没有这一面，插件的入口按
`features.includes('preferences')` 隐藏。

## 6.8 · 凭据与提供商配置（provider 自己读写）

核心**不再有** `.dsh/invest/credentials.json`。凭据与配置都走 provider 自己的实现，
宿主只提供三样东西：

旧版工作区的 `credentials.json` **不再读取**；升级后连接仍保留，但要在设置里重新填一次
Key（值不进 HTTP、日志或界面）。

| 面 | 形状 | 谁实现 |
|---|---|---|
| 凭据存储 | `ctx.invest.credentialStore({ scope, fields, idOf })` → `ProviderCredentials` | 默认实现（官方凭据域 + env 兜底）由宿主注入；provider 也可以完全自己实现 |
| 凭据缝 | `ctx.invest.credentials`（`resolve` / `describe` / `set` / `unset` / 记录读写） | 宿主把 `ctx.credentials` 收窄；缺席时只读启动环境、写操作明确失败 |
| 配置 | `ctx.invest.provideProviderConfig({ id, label, fields, read, write })` | provider；宿主投影成 `/dsh-invest/provider-config` 与 `provider.list/configure` 动作 |
| 配置 UI | `ctx.invest.providerConfigPanels.register({ id, component })`（浏览器半） | provider；注册了就优先于核心的通用表单，拿到的是同一份「secret 只有掩码」视图 |

设置里的「提供商配置」页与原来的交易所页合并成一个 tab：选择器（可搜索，CCXT 几百个
交易所也只在这里出现）+ provider 协议表单 + **只画已配置项的折叠列表**（分页）。
未配置的 provider 不生成卡片；`ProviderConfigView.configured` 决定它进不进列表。

凭据读取多一层工作区 `.env`（`CredentialSeam` 前的 `WorkspaceCredentials`）：
**工作区 `.env` > 启动环境 > 全局凭据域**。保存**永远**写全局凭据域，不产生工作区
凭据文件。这一层的根由**调用方**给（动作的 session cwd / HTTP 的会话头经
`resolveWorkspace` 解析）：`CredentialSeam.resolve(ref, workspaceRoot?)` 与
`ProviderConfigBackend.read(workspaceRoot?)` / `write(values, workspaceRoot?)` 都带这个
参数；省略才退回进程默认根（桌面端的进程 cwd 是 profile 目录，不是用户工作区）。
插件详情页与图表设置共用 `ProviderConfigEditor`，保存返回的新视图会立刻
替换掩码与「已配置」高亮，不要求整页刷新。

执行器与交易所适配器各自声明 `credentials?: ProviderCredentials`：

```ts
const executor: TradingExecutor = {
  id: 'live:gate:spot',
  credentialFields: [{ key: 'apiKey', label: 'API Key', required: true, env: 'GATE_API_KEY' }],
  credentials: scope.credentialStore({
    scope: 'dsh-invest-provider-ccxt',
    fields: [{ key: 'apiKey', label: 'API Key', env: 'GATE_API_KEY' }, …],
    idOf: (target) => target.connectionId ?? target.id,
  }),
  async place(intent, account) { /* 自己 read，核心不再传密钥 */ },
};
```

规则：

- **值只在调用点解析**（每次操作现读），不缓存、不日志、不进账户文件；
- **secret 永不回显**：配置视图只给 `configured / source / masked`；
- **env 只是默认值**：记录优先，其次官方凭据域的引用，最后启动环境 / `.env`；
- **没有 provider 凭据面时核心不落盘**：手工账户的执行器如果真需要 Key，会在
  `probe`/`place` 时明确报缺凭据，而不是保存时静默吞掉。

## 6.9 · 日志与遥测（子插件怎么接）

两件事分开用：

| 要做什么 | 用什么 | 为什么 |
|---|---|---|
| 打日志 | 环境里的 `ctx.logger('dsh-invest-<pkg>')` | 那是宿主 cordis 的内建服务；核心的 exporter 只收 `dsh-invest*` 前缀，所以你的名字也会进同一份文件 |
| 记结构化事件 | `ctx.inject(['investTelemetry'], …)` 后调 `event(name, fields)` | 核心在 `apply` 里提供这个冻结窄面；服务缺席只少一条能力 |

**不要 value-import 核心的 logger 实现**（那会把核心打进子插件产物，见 §0 的纪律）。
拿不到 `ctx.logger` 时留一个 console 后备即可：

```ts
const named = typeof ctx.logger === 'function' ? ctx.logger('dsh-invest-watchlist') : undefined;
const warn = (message: string) => named ? named.warn(message) : console.warn(`[dsh-invest-watchlist] ${message}`);
```

事件名用 `<subsystem>.<verb>`，属性只放**低基数标量**（`ok` / `code` / `ms` /
`venue` / `bytes`）：不要放标的代码、账户 id、金额、凭据。落盘、脱敏、保留与
OTLP 开关见 [`20-observability.md`](./20-observability.md)。

## 7 · 裁决与现状

1. <a id="u-12"></a>**子插件是否必须走核心取数**（红线 2）。**已裁决（2026-11-05）：是，走宿主契约（方案 A）。**
   允许自己 fetch 的代价（缓存/限速/审计失效）仍然成立。⚠️ **但代码里留了一条出口**：
   `ctx.invest.charts.register` 的 `create` 仍是**可选**字段，且一旦给了就**优先于**宿主适配器
   （`client/chart/vela-controller.ts` 的 `providerFactoryOf`、`client/detail-bars.ts` 的
   `detailProviderOf`）。核实时点**没有任何现存 provider 注册 `create`**（ccxt / longbridge
   只登记 `timeframes`），所以默认路径确实是宿主取数 —— 但"不恢复浏览器直连"是**结论与默认值**，
   不是代码里的硬门。要真正封死，得把 `create` 从注册面删掉或加构建期禁令。
   图表需要的时区/时段/日历/能力/图标由宿主 `Venue` 契约与 `/data/:venue/calendar` 提供，
   见 [17 §4.1](./17-data-source-plugins.md#41-时钟开市日历能力与图标2026-11-05)。
   代价：每个源要自己声明时钟；没声明的保持 24x7。
2. <a id="u-17"></a>**窗口类型的落点是否可被用户改**（`home` 是建议还是强制）。
   **按"建议"实现了**：`home` 只写进窗口快照，核心没有钉靠/拖动落点实现，
   窗口一律由浮层承载（`client/invest/window-layer.tsx`）。所以今天它连"强制"都算不上，
   只是一个待用的字段。
3. **跨插件通信**：**未裁决，也未实现**。`ctx.invest` 上没有 `emit`，没有事件总线。
   今天可用的协作面只有服务面：`ctx.invest.data`（dataset 订阅）、`ctx.invest.watchlist`
   （自选扩展）、`ctx.invest.report`（诊断事件）、以及宿主自己的 `ctx` 服务。
   要做插件间广播，先在这条上落一个裁决与命名/回执规则，再动代码。
