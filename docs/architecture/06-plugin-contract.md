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

## 1 · 三个注册面，怎么选

| 你要做的 | 用哪个 | 核心帮你做什么 |
|---|---|---|
| 一块自己管数据的 UI（画板、笔记、iframe、实时推流图） | `registerWidget` | 只给容器、生命周期、可见性、尺寸 |
| 一块"给我这些数据我就画"的 UI（K 线、盘口、筛选器、持仓表） | `registerDataView` | **取数、缓存、单飞、扇出、as-of 裁剪、错误态与重试** |
| 一种可以打开很多次的窗口（图表窗口、复盘窗口） | `registerWindowType` | 窗口创建/销毁/聚焦/停靠/几何持久化 |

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
