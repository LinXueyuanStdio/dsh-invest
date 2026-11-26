# 06 · 子插件契约

> 这份文档是**写给要写 dsh-invest 插件的人**的：一个插件由哪些文件组成、
> 用哪些方法注册、拿到什么 props、以及六条不许越过的红线。
> API 的**定义**在 [03 §3.3](./03-core-plugin.md)，这里讲**怎么用**。

## 0 · 一个插件的最小形状

```
dsh-invest-canvas/
├─ package.json
├─ cordis.patch.yml
├─ src/index.ts             host 半（常常只有几行：注册自己的路由或不注册）
└─ src/client/index.ts      client 半：inject → register
```

```jsonc
// package.json —— 四行决定它能不能被装上
{
  "name": "dsh-invest-canvas",
  "exports": {
    ".": "./lib/index.js",
    "./client": "./lib/client.js",
    "./client/service": { "types": "./lib/client.d.ts" }   // 只暴露类型，不暴露实现
  },
  "dsh": {
    "bundle": { "patch": "./cordis.patch.yml" },
    "client": {
      "platform": "web",
      "inject": ["dsh-invest"]        // 包级到达顺序：核心的 client 必须先到
    }
  },
  "peerDependencies": { "dsh-invest": "^1" },
  "peerDependenciesMeta": { "dsh-invest": { "optional": true } }
}
```

```ts
// src/client/index.ts
import { createElement } from 'react';
import type {} from 'dsh-invest/client/service';   // 触发 ctx.invest 类型合并

export const name = 'dsh-invest-canvas';

export function apply(ctx: ClientCtx): void {
  ctx.inject(['invest'], (injected) => {
    const invest = investFaceOf(injected.get('invest'));   // 形状再证，见 §4
    if (invest === undefined) return;                      // 核心缺席 = 什么都不做
    if (!invest.features.includes('dataView')) return;     // 核心太老 = 少一个功能

    ctx.effect(() => invest.registerWidget(KLineWidget), 'canvas: kline');
    ctx.effect(() => invest.registerWindowType(ChartWindow), 'canvas: chart window');
  });
}
```

**三条不能省**：动态 `ctx.inject`（不是静态）、`features` 探测、`ctx.effect` 包注册。

## 1 · 注册面，怎么选

| 你要做的 | 用哪个 | 核心帮你做什么 |
|---|---|---|
| 一块自己管数据的 UI（画板、笔记、iframe、实时推流图） | `registerWidget` | 只给容器、生命周期、可见性、尺寸 |
| 一块"给我这些数据我就画"的 UI（K 线、盘口、筛选器、持仓表） | `registerDataView` | **取数、缓存、单飞、扇出、as-of 裁剪、错误态与重试** |
| 一种可以打开很多次的窗口（图表窗口、复盘窗口） | `registerWindowType` | 窗口创建/销毁/聚焦/停靠/几何持久化 |
| 投资 tab 里的一个一级页面（自选页、策略页……） | `ctx.invest.nav.register` | 导航组（左/底）、切页、会话与工作区透传 |

**默认应该用 `registerDataView`。** 只有当你确实要自己控制数据获取
（推送、外部 iframe、本地计算密集）时才退到 `registerWidget`。

理由不是"少写代码"，是**一致性**：每个插件各自实现 loading/error/aggressive-retry
的结局一定是有人漏了某个分支，而漏掉的那一个会变成"永恒转圈"
——这正是 [`AGENTS.md`](../../AGENTS.md) 数据态约定要消灭的东西。
把它做成契约的一部分，就没有"漏掉"这个选项。

## 2 · 描述符

### 2.1 公共字段

```ts
interface DescriptorBase {
  /** 必须带命名空间前缀：`<插件短名>:<局部 id>`，例 `canvas:kline`。 */
  id: string;
  /** 语言跟随：写成 thunk，核心在渲染期解析。 */
  title: string | (() => string);
  description?: string | (() => string);
  icon?: ReactNode | ((size: number) => ReactNode);
  /** 缺省 'session'：跟随当前会话；'global' 表示跨会话常驻（盯盘）。 */
  scope?: 'session' | 'global';
  /** 单调能力清单里，本描述符要求的能力；不满足则不注册。 */
  requires?: readonly string[];
  settings?: SettingsDeclaration;      // 声明式设置（默认值 + 落盘由核心代管）
}
```

### 2.2 `WindowTypeDescriptor`

```ts
interface WindowTypeDescriptor extends DescriptorBase {
  /** true = 同类窗口只存在一个（`openWindow` 变成聚焦）。默认 false。 */
  singleton?: boolean;
  /** 默认几何。坐标是**浮层坐标系**（相对宿主 frame，不是视口）。 */
  geometry?: { x?: number; y?: number; w: number; h: number };
  /** 首选落点：'float' 浮动 | 'dock-left' | 'dock-right' | 'dock-bottom' | 'canvas'。 */
  home?: 'float' | 'dock-left' | 'dock-right' | 'dock-bottom' | 'canvas';
  caps?: { minW?: number; minH?: number; resizable?: boolean; closable?: boolean; pinnable?: boolean };
  onOpen?(win: InvestWindow, scope: InvestScope): void;
  onActivate?(win: InvestWindow, scope: InvestScope): void;
  onClose?(win: InvestWindow, scope: InvestScope): void;
  component(props: WindowComponentProps): ReactNode;
}
```

### 2.3 组件拿到的 props

```ts
interface WindowComponentProps {
  ctx: ClientCtx;
  invest: InvestWorkbenchService;      // 服务面，不用再 get()
  win: InvestWindow;                   // { id, type, title, geometry, meta, pinned }
  scope: InvestScope;                  // { sessionId } 或 { global: true }
  /** 性能门：false = 窗口不可见（最小化/被完全遮挡/非活动标签）。
   *  组件**必须**在此刻暂停轮询与动画。 */
  visible: boolean;
  setTitle(title: string): void;       // 语义化小 API，不要暴露 updateWindow
}
```

> `visible` 是照抄 better-sidebar 的既有约定。它不是优化建议而是**契约**：
> 一个 12 窗口的工作台里，只要有两个插件忽略了它，整机就会一直满载。

## 3 · 数据声明（`registerDataView`）

```ts
interface DataViewDescriptor<T> extends DescriptorBase {
  /** 声明"我要什么"，而不是"怎么拿"。纯函数，不许有副作用。 */
  request(state: ViewState): DataRequest;
  /** as-of 语义：'latest' 用于盯盘，固定时间戳用于复盘/回测。 */
  asOf?(state: ViewState): number | 'latest';
  component(props: DataViewProps<T>): ReactNode;
}

interface DataViewProps<T> {
  status: 'loading' | 'ready' | 'unavailable';   // 三态与宿主 configForms 快照同形
  data?: T;
  error?: { code: string; message: string; retryable: boolean };
  retry(): void;                                  // 失败自带重试入口
  stale?: { asOf: number; fetchedAt: number };    // 陈旧要说得出来
  refresh(): void;
}
```

- **`status` 三种取值与宿主 `configForms` 快照同形**（`loading | ready | unavailable`），
  不是巧合：整个生态的"数据态"用同一套词，界面组件才能被复用。
- **失败了必须给 `retry()`**，而且重试按钮要跟着失败点走（[AGENTS.md](../../AGENTS.md)）。
- `request` 是纯函数 → 核心可以据此**去重**（两个窗口要同一份数据只打一次上游）与**缓存**。

## 4 · 版本协商与降级

```ts
const invest = investFaceOf(injected.get('invest'));
if (invest === undefined) return;                 // 核心没装 / 形状不符
if (!invest.features.includes('windowGeometry')) return;  // 核心太老
```

- **能力探测，不要比较版本号**。版本号只用于日志。
- 每个描述符还可以声明 `requires: ['dataView']`，由核心在注册时兜底拒绝——
  两层防护，因为"我探测了但忘了"是最常见的疏漏。
- 降级的正确方向永远是**少一个功能**，而不是"整个界面不出现"，
  更不是抛异常（抛出去会打到宿主的错误边界，可能连累整列）。

## 5 · 六条红线

1. **不许 value-import 核心。** 只允许 `import type`。value-import 会把核心
   的代码打进你的产物，于是**两个副本各自持有状态**（两份 store、两次 UI 注册）。
   构建期有纯净门拦它（[02 §6](./02-repo.md) 的第五条自检）。
2. **不许绕过服务面直接取数**（直接 `fetch` / 读文件 / 起子进程）。
   不是为了管制，是因为绕过之后：缓存失效、as-of 失效、限速失效、
   审计失效、凭据边界失效——五个正确性问题一次全中。
3. **用户数据必须落核心的 domain。** 自选、持仓、成交、策略配置是**跨插件共享**的；
   你写进自己的存储，别的插件看不见，用户会得到两个互不同步的自选列表。
   你自己插件的**私有**配置可以自己存。
4. **id 必须带命名空间前缀**，否则两个插件撞 id 时核心只能拒绝后来者。
5. **注册必须包在 `ctx.effect` 里**，否则 HMR 之后第二次激活会抛 `already registered`。
6. **`visible === false` 时必须停**：暂停轮询、暂停动画、暂停定时器。

## 6 · 一个完整的最小插件（K 线窗口）

```ts
// dsh-invest-canvas/src/client/index.ts
const KLine: DataViewDescriptor<Bar[]> = {
  id: 'canvas:kline',
  title: () => t('canvas.kline'),
  requires: ['dataView', 'series'],
  scope: 'session',
  request: (state) => ({
    kind: 'series',
    instrument: state.params.instrumentId as InstrumentId,
    resolution: (state.params.resolution as Resolution) ?? '1d',
    fields: ['open', 'high', 'low', 'close', 'volume'],
    range: state.params.range ?? { last: 250 },
  }),
  component: ({ status, data, error, retry, stale, invest, win }) => {
    if (status === 'loading') return h(Spinner, { label: t('canvas.loading') });
    if (status === 'unavailable') {
      return h(FailureCard, { code: error?.code, message: error?.message, onRetry: retry });
    }
    return h(ChartCanvas, { bars: data, stale, onCrosshair: (at) => invest.emit('canvas:crosshair', { win: win.id, at }) });
  },
};

export function apply(ctx: ClientCtx): void {
  ctx.inject(['invest'], (injected) => {
    const invest = investFaceOf(injected.get('invest'));
    if (invest === undefined) return;
    if (!invest.features.includes('dataView')) return;
    ctx.effect(() => invest.registerDataView(KLine), 'canvas:kline');
  });
}
```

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
      caps: { sections: ['news', 'profile'] },
      priority: 100,                   // 同一 section 多个 provider 时小的先；不合并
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
  readonly caps: { readonly sections: readonly DetailSection[] }; // news | announcements | profile
  readonly priority?: number;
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
  勾选显隐、拖拽排序；整份偏好存在浏览器 `localStorage`（键 `dsh-invest:nav:v1`，
  与图表布局同层，见 [13 §1.1](./13-layout-state.md)）。`order` 只决定「用户没改过时」
  的顺序；新页面默认显示并追加在已保存项之后。

布局：面板宽（>720px）时导航固定在左上角、竖排、图标在上文字在下；窄面板或矮面板
（手机横屏）翻成底部横排、每项均分宽度。判据跟随**面板自身尺寸**（`ResizeObserver`
写 `data-layout`），不是视口宽度 —— 右侧栏的宽度跟折叠/拖拽/全屏走，视口不动。
这里没有用容器查询，因为 `container-type` 会成为页面内联 `position: fixed` 弹层的
包含块（自选的三个弹层就是这种形态）。

## 6.8 · 凭据与提供商配置（provider 自己读写）

核心**不再有** `.dsh/invest/credentials.json`。凭据与配置都走 provider 自己的实现，
宿主只提供三样东西：

升级兼容：旧版工作区的 `credentials.json` 只在新凭据域**没有**这条连接记录时被读一次
（`ExchangeService` 的 `legacyCredentials` 接缝），把字段一次性写进 provider 的存储；
它不是新的读路径 —— 值不进 HTTP、日志或界面，新存储已有值时也不会读旧文件。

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
const named = typeof ctx.logger === 'function' ? ctx.logger('dsh-invest-canvas') : undefined;
const warn = (message: string) => named ? named.warn(message) : console.warn(`[dsh-invest-canvas] ${message}`);
```

事件名用 `<subsystem>.<verb>`，属性只放**低基数标量**（`ok` / `code` / `ms` /
`venue` / `bytes`）：不要放标的代码、账户 id、金额、凭据。落盘、脱敏、保留与
OTLP 开关见 [`20-observability.md`](./20-observability.md)。

## 7 · 待你裁决

1. <a id="u-12"></a>**子插件是否必须走核心取数**（红线 2）。**已裁决（2026-11-05）：是，走宿主契约（方案 A）。**
   允许自己 fetch 的代价（缓存/限速/审计失效）仍然成立，所以**不恢复浏览器直连**：
   `ctx.invest.charts.register` 的 `create` 保持无消费者（它只剩周期表与 id 发现）。
   图表需要的时区/时段/日历/能力/图标改由宿主 `Venue` 契约与 `/data/:venue/calendar` 提供，
   见 [17 §4.1](./17-data-source-plugins.md#41-时钟开市日历能力与图标2026-11-05)。
   代价：每个源要自己声明时钟；没声明的保持 24x7。
2. <a id="u-17"></a>**窗口类型的落点是否可被用户改**（`home` 是建议还是强制）。
   我建议是**建议**：用户可以把它拖到任意停靠位，插件只给默认。
3. **跨插件通信**（示例里的 `invest.emit`）。要不要开放一个事件总线？
   我倾向**开放但受限**：只允许 `<插件短名>:<事件名>` 命名，且必须是广播（无返回值），
   避免插件之间形成隐藏的强耦合。若你希望插件完全隔离，这一条可以砍掉。
