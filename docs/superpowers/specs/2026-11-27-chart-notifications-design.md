# 图表页通知：拆掉顶部状态条，失败走 toast，阻塞态走画布内空状态

Status: implemented（2026-11-27）
日期：2026-11-27
范围：`packages/dsh-invest` 客户端（图表页 + 标的详情浮层的通知口）、依赖声明、两条 e2e 断言。

> 通知底座已于 2026-12-02 换成插件自有的、宿主 Toast 观感的 toaster，见
> [通知面去掉 Vela](2026-12-02-host-toast-notifications-design.md)。

## 1. 结论

1. 删除图表页顶部的 `.dsh-invest-chart-status` 横条（JSX、CSS、用例）。
2. 一次性失败 → **通知**（Vela 套件的 toaster，`@luxalgo/vela-ui/toast`）；插件级一个
   宿主，挂在 `shell.overlay`，视口右下、可堆叠、可关闭，失败 6 秒。
3. 阻塞态（加载中 / 数据源不可用 / 标的无法解析 / 图表初始化失败）→ **画布内的
   空状态卡片**：说明 + 动作（设置 / 刷新 / 换源）。它不是通知：要读、要点，且图
   本来就是空的。
4. 降级状态（实时断线/恢复、画线暂不保存、市场变更未保存、文档来源）→ 边沿触发的
   **通知**，不再常驻。**这是明确接受的代价**（见 §3 反目标与 §7）。
5. 标的详情浮层的 `onToast` 接到同一个通知面（现在只写日志，用户看不到）。

## 2. 问题与意图

顶部那条 bar（`components/chart-page.tsx:1413-1479`）把三类内容挤在同一行：

| 类 | 来源 | 特征 |
|---|---|---|
| 一次性失败 | `notice`（`chart-page.tsx:724, 818, 842, 903, 921, 943, 964, 1139, 1192, 1254, 1266`） | 事件，读完即可丢掉 |
| 阻塞态 | `status.kind` = `loading`/`unavailable`/`unresolved`，外加 `detail`、引导、动作、换源 | 常驻，要能点 |
| 降级状态 | `liveDown`、`drawingsDisabled`、`marketFailed`、`documentNote` | 状态变化，读一次就够 |

意图：把纵向空间还给图；失败信息用通知表达；阻塞态用一张像样的空状态卡片表达。
用户的原话是「那个通知条太丑了」。

为什么不能整体换 toast：阻塞态需要常驻与按钮，「数据源不可用」不能 3 秒后消失；
Vela 的胶囊版（`ws.toast` / `ctx.toast`）只能一行、只有 info/success/error、3 秒、
无按钮（`references/Vela/src/widget/toast.ts:38-56`）。

为什么不用常驻 toast 表达阻塞态：角落的常驻卡片容易被漏看，且与 Vela 自己的告警
toast 抢同一个 stack，而图表空着的那块地方正好放解释。

## 3. 目标 / 非目标 / 反目标

目标：

1. 图表页不再有顶部横条，图表区域拿回那一行高度。
2. 失败在发生时各出现一条通知，带原文（含原因），可关闭；同类失败原地更新，不堆叠。
3. `loading`（只在控制器挂上之前）、`unavailable`、`unresolved`、初始化失败四种状态
   各有卡片文案与动作，且都有可断言的文本。
4. 实时断开与恢复、文档来源、画线降级、市场变更失败各出现一次通知。
5. 标的详情页的 `ctx.toast` 能在界面上看到。
6. 通知的区域名与关闭按钮跟随插件语言（zh/en）。

非目标：

- 不改 Vela 仓库，也不改图表内 `ctx.toast` 的胶囊行为（回放提示继续用它）。
- 不动下单面板的行内提示（`.dsh-invest-trade-notice`）。
- 不做通知历史 / 未读计数。

反目标：

- 阻塞态被做成会自动消失的 toast。
- 页面上出现第二套通知面（一个 toaster，不是每页一个）。
- 通知盖住图表顶栏按钮，或让图表布局抖动。

## 4. 现状证据

- 状态条渲染：`components/chart-page.tsx:1413-1479`；样式 `src/client/styles.ts:1301`、
  `:1835-1885`；用例 `tests/client/chart/page.spec.tsx:274, 591-624, 1543-1550`、
  `tests/client/scenarios/first-paint.spec.tsx:208, 210, 238-299`。
- 初始化失败把原因放进 `detail`：`chart-page.tsx:1170-1174`，文案
  `chart.notice.initFailed`（`i18nZh.ts:202`），只有 `note` 会渲染它。
- `load:start` 在**每次换标的**都触发（`chart/vela-controller.ts:700-705`），
  并带 5s 兜底；切 cell 再手动发一次 `loading`（`:1108`）。
- 降级启动不起画线同步器，用户画的线会被丢弃（`chart-page.tsx:1184-1186`）。
- 详情页 toast 口：`client/index.ts:301` `onToast: (message) => log.warn(...)`；
  上溯 `instrument/controller.ts:326`、`instrument/instance.tsx:178`。
- Vela 套件 toaster：`references/Vela/packages/vela-ui/src/components/toast.ts`
  （`createToaster` `:963`、`toast` `:200`、props `:218`、per-toast 选项 `:53`、
  `toasterId` 过滤 `:603`、`theme` 注入 `:657`）。
- Vela 自己的加载指示是三个**无文字**的点（`renderers/native/NativeRenderer.ts:776-801`），
  且在 `mount` 之后才有；先读文档/设置的窗口里画布是全空的。
- 主题导出：`@luxalgo/vela` 的 `DARK_THEME` / `LIGHT_THEME`，现用法
  `chart/vela-controller.ts:652-655`。

## 5. 方案

### 5.1 通知面（新模块 + 一个席位）

新文件 `src/client/notifications.ts`：

```ts
showToast({ kind: 'info' | 'success' | 'error', title, description?, duration?, id?, action? }): void
```

- 底层 `createToaster` + `toast`（`@luxalgo/vela-ui/toast`）。
- 宿主：`shell.overlay` 新增第三席（id `dsh-invest.toasts`），与窗口层、详情层并列；
  席位组件只建容器并 `createToaster({ host, ... })`。放席位而不是图表页根节点，
  是因为失败发生在切页之后也要看得见（`dsh-client-ui-ux` 对通知宿主的要求）。
- 参数：`position: 'bottom-right'`、`closeButton: true`、`visibleToasts: 3`、
  `offset: { bottom: 72, right: 16 }`（右下角是宿主底栏/交易面板操作行，抬开）、`id: 'dsh-invest'`，每次发通知都带 `toasterId: 'dsh-invest'`
  （带 id 的 toaster 只收同名 `toasterId`，见 `toast.ts:603`），避免掉进 Vela 图内
  的告警 toaster。
- **配色**：开 `richColors`，success/error 直接取用户选的涨跌配色
  （`upDownColorsOf()`，即 `--vela-profit`/`--vela-danger`）。两套方案里
  「跌色」都表示坏消息：`cn` 下 error 是绿、`intl` 下是红，这是用户自己的
  配色语言，不另造一套语义色。跟随 `subscribeColorScheme` 换方案时重上色。
- 主题：`DARK_THEME`/`LIGHT_THEME` + 同一对涨跌色经 `createToaster({ theme })`
  注入（`toast.ts:657` 会在没有 `.vela-ui` 祖先时 `ensureUIHost`），跟随
  `body[data-ds-dark-theme]` 与配色方案重建。
- 文案：传结构适配器 `{ t(msg) }`，把 `ui.toast.region` / `ui.toast.close` 映射到
  新字典 key（`vela.toast.region` / `vela.toast.close`），其余 id 回退
  `msg.defaultMessage`。
- 指针：`shell.overlay` 整层 `pointer-events: none`，通知容器要 `pointer-events: auto`，
  否则关闭按钮点不到；容器只占右下角一列。
- 去重：`showToast` 接受可选 `id`（按失败种类给稳定 id，如 `chart.save`），
  重复失败原地更新而不是叠卡片。调用方不传 `id` 时每次新卡。
- 生命周期：席位卸载时 `toaster.destroy()` 并 `toast.dismiss()`。

### 5.2 图表页

**删**：`notice` 状态与全部 `setNotice`、状态条 JSX、`hasStatus`/`note`/`guide`
派生、以及 `.dsh-invest-chart-status` 一族 CSS。失败点改成等价的 `showToast`。

**空状态卡片**（画布之后、根容器内）：

```tsx
{card ? <div className="dsh-invest-chart-empty"><div className="dsh-invest-chart-empty-card">…</div></div> : null}
```

- 外层 `position: absolute; inset: 0; display: grid; place-items: center;
  pointer-events: none;`，卡片 `pointer-events: auto` —— Vela 的顶栏仍可点。
- 四种变体：

  | 状态 | 标题 | 正文 | 动作 |
  |---|---|---|---|
  | `loading`（控制器未挂上） | `chart.status.loading` | —（转圈） | — |
  | `unavailable` + `cause: 'init'` | `chart.status.initFailed`（新 key） | `chart.notice.initFailed {reason}` | 刷新 |
  | `unavailable` | `chart.status.unavailable` | `chart.guide.unavailable` | 设置 / 刷新 / 换源 |
  | `unresolved` | `chart.status.unresolved` | `chart.guide.unresolved` | 设置 / 刷新 / 换源 |

- `ChartStatus` 的 `unavailable` 增加可选 `cause?: 'init' | 'data'`：初始化失败处
  （`chart-page.tsx:1173`）传 `'init'`，`load:end` 空数据处传 `'data'`。
- `loading` 变体只覆盖「控制器还没挂上」的窗口（首屏读文档/设置那段，画布全空）。
  挂上之后换标的的 `load:start` 不出卡片：旧数据还在，Vela 自己有三个点的加载指示；
  出卡片反而会闪。卡片不参与布局，出现/消失不推动画布。
- 宽度 `min(320px, 100% - 32px)`，DSH 令牌；容器查询 ≤360px 时收紧内边距。

**降级状态 → 边沿触发的通知**（记住上一次的值，只在变化时发）：

- `liveDown` 持续 3 秒 → `chart.status.liveDown`（error，6s）；恢复且之前报过 → 新 key
  `chart.status.liveBack`（success，4s）。不立即报：mux 连上是异步的，首帧必然是断开，
  立刻报会在每次打开图表时闪一条假告警。
- `drawingsDisabled`（文档降级）→ `chart.notice.drawingsDisabled`（error，8s），每次进入
  降级一次；它已经说明「文档未读到、画线暂不保存」，此时不再额外发一条文档来源。
- `documentState` 的 `backup` / `default` → 对应文案（info，6s），每份文档一次。
- `marketFailed` → `chart.notice.marketFailed`（error，6s），条件出现时一次。

### 5.3 标的详情页

`client/index.ts:301` 的 `onToast` 改为 `showToast({ kind: kind === 'error' ? 'error' : 'info', title: message })`。
详情页里 `ctx.toast` 的调用点不动。

### 5.4 依赖

`packages/dsh-invest/package.json` 增 `"@luxalgo/vela-ui": "^0.4.2"`。该版本已作为
`@luxalgo/vela@0.10.8` 的运行期依赖存在于 lockfile；这次只改 importers，不新增解析
版本，绕开 CI 的 `minimumReleaseAge`。

## 6. 被否方案

| 方案 | 为什么不用 |
|---|---|
| A. 只把一次性失败换 toast，bar 保留 | 用户明确要拆掉；横条仍占一行 |
| C. 阻塞态也做常驻 toast | 角落常驻卡片易漏看，且与告警 toast 抢 stack |
| D. 用宿主 DSH 的 `Toast` 原语（顶中横幅） | 与本仓 UI 规范一致、也活得久，但一次一条、无堆叠/描述/关闭。**备选**：若更看重与宿主一致，改用它 |
| E. 复用 Vela 图内的告警 toaster | 与告警混在一起，且图表 tab 一关就没了 |
| F. 角落常驻 chip 承载降级状态 | 用户选择不要常驻（见 §7 代价） |

## 7. 风险与已知代价

- **画线降级不再常驻**：文档读失败时同步器不起，用户画的线会被丢弃；以前状态行
  一直说明，现在只在进入降级时弹一次 8 秒通知。已与用户确认接受。
- 连带两条既有验收要改：
  - `e2e/mux/03-degrade.spec.ts:74` 等 `.dsh-invest-chart-state[data-state="live-down"]`
    20 秒 —— 改成在断开发生时等通知文案出现（通知 6 秒后消失，不能先等 30 秒再断言）；
  - `e2e/providers/helpers.ts:210-215` 用 `.dsh-invest-chart-state` 等「不再加载中」——
    改成等卡片消失或图表元素出现。
  - `docs/superpowers/specs/2026-11-24-frontend-subscription-plane-design.md:322` 的
    §21.5 视觉验收项同步改写。
- 主题漂移：toaster 不在 Vela 的主题根里，必须显式上主题与涨跌色；浅/深、
  `cn`/`intl` 各验一次。
- 与宿主通知位置冲突：DSH 自己的通知在顶部居中，我们放右下；确认不盖输入框与右下控件。
- 单测里 kit toaster 会注入样式、起计时器：断言 `toast.getToasts()` 或 DOM 文案，
  `afterEach` 里 `toast.dismiss()`。
- 首屏断言：`first-paint.spec.tsx` 现在钉的是 `.dsh-invest-chart-status` 与
  `chart.status.loading`，要改成卡片（控制器挂上之前一直显示）。

## 8. 验收

- 视觉：浅/深、`cn`/`intl` 两套涨跌色、窄侧栏（≈360px）与宽屏各看一次；卡片不盖
  顶栏按钮，通知不溢出、不遮挡输入框；首屏有加载卡，换标的不出加载卡。
- 行为：失败各出通知、同类失败原地更新；四种阻塞态卡片文案与动作正确，换源生效；
  断线/恢复各一条；详情页 toast 可见；切走 tab 后通知仍在。
- 测试：更新 `tests/client/chart/page.spec.tsx`、`first-paint.spec.tsx`；新增
  `notifications` 单测；跑
  `pnpm --filter dsh-invest exec vitest run tests/client/chart tests/client/scenarios`、
  `pnpm run build`、`pnpm run verify`。
- 真实页面：按 `writing-e2e-ui-checks` 跑一条 Playwright 故事并自己看截图；
  `e2e/mux/03-degrade.spec.ts` 按 §7 改写后跑一次。

## 9. 留给构建者

- 通知宿主的类名与 z-index 具体值（`.dsh-invest-toast-host`，需高于详情浮层的 30）。
- `notifications.ts` 的模块形状（单例 toaster 还是每席位一个），满足 §5.1 行为即可。
- 边沿触发用 `useRef`、`useEffect` 还是小 hook。
- 卡片的具体排版（图标、间距），只要四种变体、动作集合与可断言文本符合上表。
