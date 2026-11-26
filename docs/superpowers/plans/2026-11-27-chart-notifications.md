# 图表页通知 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 拆掉图表页顶部的状态横条：一次性失败改走 Vela 套件通知，阻塞态改走画布内空状态卡片，并把详情浮层的 toast 接上同一个通知面。

**Architecture:** 通知面是一个挂在 `shell.overlay` 上的独立席位（`@luxalgo/vela-ui/toast` 的 toaster），模块级 `showToast()` 写页面级队列，因此图表 tab 卸载后通知仍在。图表页只保留两块界面：画布与一张绝对定位的空状态卡片；降级状态用边沿触发的通知表达。

**Tech Stack:** TypeScript + React 18、`@luxalgo/vela`（0.10.8）与新增直接依赖 `@luxalgo/vela-ui@^0.4.2`、vitest + jsdom、Playwright。

**Spec:** `docs/superpowers/specs/2026-11-27-chart-notifications-design.md`

## Global Constraints

- 每个顶层 CSS 选择器必须以 `.dsh-invest-*` 开头；主题令牌必须带 fallback；响应式走容器查询。
- 新文案同时进 `src/client/i18nZh.ts` 与 `i18nEn.ts`（`DictKey` 由 zh 推导，en 少一条就是编译错误）。
- 核心新代码不写 `console.*`（`tests/build/logging.spec.ts` 守着）。
- 测试只跑改动相关的那部分：`pnpm --filter dsh-invest exec vitest run <file>`。
- 不改 Vela 仓库；不改图表内 `ctx.toast` 胶囊的行为。
- 通知配色跟随插件全局涨跌配色（`upDownColorsOf()`），不另造语义色。
- 失败通知 6 秒、降级通知 8 秒、普通提示 4 秒；同类失败按稳定 `id` 原地更新。

## Review Focus

1. 文档/设置 HTTP 尚未返回（控制器不存在）时的首屏：现在没有任何文本 —— 必须由 loading 卡片立即给文案，而不是等 400ms 或等 Vela 挂载。
2. 画线自动保存每次编辑都提交：连续失败不能堆出多张「画线未能保存」，必须原地更新。
3. 深色/浅色 × `cn`/`intl` 四种组合：toast 的 error 色必须来自当前涨跌配色（cn 下绿、intl 下红），不能停在创建时的配色。
4. 窄侧栏（≈320–360px）：卡片与通知都不能溢出、不能盖住顶栏按钮。
5. 图表 tab 卸载后（切到别的页面）再发生失败：通知仍应出现（toaster 在 `shell.overlay`，不随页卸载）。

---

### Task 1: 通知模块与宿主席位

**Files:**
- Create: `packages/dsh-invest/src/client/notifications.ts`
- Create: `packages/dsh-invest/src/client/components/toast-host.tsx`
- Modify: `packages/dsh-invest/src/client/index.ts`（在 `DETAIL_OVERLAY_ID` 那一席之后，约 `:726`）
- Modify: `packages/dsh-invest/src/client/i18nZh.ts` / `i18nEn.ts`（`vela.toast.region` / `vela.toast.close`）
- Modify: `packages/dsh-invest/src/client/styles.ts`（`.dsh-invest-toast-host`）
- Modify: `packages/dsh-invest/package.json`（`"@luxalgo/vela-ui": "^0.4.2"`）
- Test: `packages/dsh-invest/tests/client/notifications.spec.ts`

**Interfaces:**
- Produces（后续任务直接用）:
  - `showToast(request: ToastRequest): void`
  - `showDetailToast(message: string, kind?: 'info' | 'success' | 'error'): void`
  - `mountInvestToaster(host: HTMLElement, options: ToasterHostOptions): () => void`
  - `InvestToastHost(props: { t: Translate; subscribeLocale?: (listener: () => void) => () => void }): ReactElement`
  - `ToastKind = 'info' | 'success' | 'warning' | 'error'`，`INVEST_TOASTER_ID = 'dsh-invest'`
- Consumes: `Translate`（`src/client/i18n.ts`）、`readDocumentTheme`（`src/client/chart/theme.ts`）、`upDownColorsOf`/`subscribeColorScheme`（`src/client/color-scheme.ts`）、`DARK_THEME`/`LIGHT_THEME`（`@luxalgo/vela`）、`applyTheme`（`@luxalgo/vela/ui`）。

```ts
export interface ToastRequest {
  readonly title: string;
  readonly kind?: ToastKind;          // 缺省 'info'
  readonly description?: string;
  readonly duration?: number;         // 缺省 4000
  readonly id?: string;               // 同类失败原地更新
}
export interface ToasterHostOptions {
  readonly translate: Translate;
  readonly subscribeLocale?: (listener: () => void) => () => void;
}
```

- [ ] **Step 1: 加依赖**

在 `packages/dsh-invest/package.json` 的 `dependencies` 里加 `"@luxalgo/vela-ui": "^0.4.2"`，然后跑 `pnpm install`。期望 `pnpm-lock.yaml` 只在 importers 段出现 `@luxalgo/vela-ui`，`packages/dsh-invest` 之外的版本号一个都不变（`git diff pnpm-lock.yaml` 自己看）。

- [ ] **Step 2: 写失败的测试**

```ts
// packages/dsh-invest/tests/client/notifications.spec.ts
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { InvestToastHost } from '../../src/client/components/toast-host.tsx';
import { showToast, showDetailToast } from '../../src/client/notifications.ts';
import { flush, mount, type Mounted } from './helpers/kit.ts';

const t = (key: string): string => key;
let view: Mounted | undefined;
const render = (): Mounted => { view = mount(createElement(InvestToastHost, { t })); return view; };
const items = (): Element[] => [...document.querySelectorAll('[data-slot="toast-item"]')];

afterEach(() => { view?.unmount(); view = undefined; document.body.innerHTML = ''; });

describe('通知面', () => {
  it('展示标题与描述', async () => {
    render();
    showToast({ title: '画线未能保存', description: '磁盘满', duration: Infinity });
    await flush(async () => {});
    expect(items()).toHaveLength(1);
    expect(items()[0]!.querySelector('[data-slot="toast-title"]')?.textContent).toBe('画线未能保存');
    expect(items()[0]!.querySelector('[data-slot="toast-description"]')?.textContent).toBe('磁盘满');
  });

  it('同一 id 原地更新,不叠第二张', async () => {
    render();
    showToast({ title: '第一次', id: 'chart.save', duration: Infinity });
    await flush(async () => {});
    showToast({ title: '第二次', id: 'chart.save', duration: Infinity });
    await flush(async () => {});
    expect(items()).toHaveLength(1);
    expect(items()[0]!.querySelector('[data-slot="toast-title"]')?.textContent).toBe('第二次');
  });

  it('kind 落到 data-type 上', async () => {
    render();
    showDetailToast('取数失败', 'error');
    await flush(async () => {});
    expect(items()[0]!.getAttribute('data-type')).toBe('error');
    // richColors 开着:error 的底色/描边才取当前涨跌配色的「跌色」。
    expect(items()[0]!.hasAttribute('data-rich-colors')).toBe(true);
  });
});
```

- [ ] **Step 3: 跑它,确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/notifications.spec.ts`
Expected: FAIL —— 模块不存在。

- [ ] **Step 4: 实现 `notifications.ts`**

- `showToast`: `toast[request.kind ?? 'info'](title, { description, duration: request.duration ?? 4000, id, toasterId: INVEST_TOASTER_ID, closeButton: true })`。
- `showDetailToast(message, kind = 'info')`: `showToast({ kind, title: message, duration: kind === 'error' ? 6000 : 4000, id: 'detail' })`。
- `mountInvestToaster(host, { translate, subscribeLocale })`:
  - `const theme = () => ({ ...(readDocumentTheme() === 'dark' ? DARK_THEME : LIGHT_THEME), upColor: upDownColorsOf().up, downColor: upDownColorsOf().down })`。
  - `createToaster({ host, id: INVEST_TOASTER_ID, position: 'bottom-right', contained: false, closeButton: true, visibleToasts: 3, offset: 16, richColors: true, theme: theme(), i18n })`；`i18n` 是结构适配器：`{ t: (message) => typeof message === 'string' ? message : id 映射表[message.id] ? translate(id 映射表[message.id]!) : message.defaultMessage }`，映射表只有 `ui.toast.region → vela.toast.region`、`ui.toast.close → vela.toast.close`。
  - 订阅 `subscribeColorScheme` 与 `body[data-ds-dark-theme]`/`html[data-theme]` 的 MutationObserver，变化时 `applyTheme(handle.el, theme())`；`subscribeLocale` 回调里 `handle.relabel()`。
  - 返回清理函数：退订、断 observer、`toast.getToasts().filter(x => x.toasterId === INVEST_TOASTER_ID).forEach(x => toast.dismiss(x.id))`、`handle.destroy()`。

- [ ] **Step 5: 实现宿主组件与席位**

`toast-host.tsx`：`InvestToastHost({ t })` 渲染 `<div className="dsh-invest-toast-host" ref={ref} />`，`useEffect` 里 `mountInvestToaster(ref.current, { translate: tRef.current, subscribeLocale })`，依赖数组为空（`t` 每次渲染都是新函数，用 ref 取最新）。

`index.ts`：常量 `TOAST_HOST_ID = 'dsh-invest.toasts'`，在详情浮层那席之后加：

```ts
ctx.effect(() => slots.inject('shell.overlay', () => {
  if (entrySeated(ctx, 'shell.overlay', TOAST_HOST_ID)) return undefined;
  return slots.register(
    { name: 'shell.overlay', id: TOAST_HOST_ID, locale: NAMESPACE },
    () => createElement(InvestToastHost, {
      t: (key, params) => translateWith(localeSource, NAMESPACE, key, params),
    }),
  );
}), 'dsh-invest: toast host');
```

`subscribeLocale: (listener) => localeSource.subscribe(listener)` 一并传进去。

在 `tests/client/apply.spec.tsx` 加一条席位断言（Review Focus 5 的接线证据：通知宿主活在
`shell.overlay`，不随图表 tab 卸载）：

```ts
test('通知宿主占一个 shell.overlay 席位', () => {
  const ctx = new TestCtx();
  apply(ctx);
  expect(ctx.slots.countOf('shell.overlay')).toBe(3); // 窗口层 + 详情浮层 + 通知宿主
});
```

- [ ] **Step 6: 样式**

```css
.dsh-invest-toast-host {
  position: static;
  inset: auto;
  pointer-events: none;
}
.dsh-invest-toast-host [data-slot='toast-list'] {
  pointer-events: auto;
}
```

`shell.overlay` 整层 `pointer-events: none`，不放开列表就点不到关闭按钮。

- [ ] **Step 7: 跑测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/notifications.spec.ts tests/client/apply.spec.tsx`
Expected: PASS（通知面 3 条 + 席位断言 1 条）。

- [ ] **Step 8: 提交**

```bash
git add packages/dsh-invest/src/client/notifications.ts \
  packages/dsh-invest/src/client/components/toast-host.tsx \
  packages/dsh-invest/src/client/index.ts \
  packages/dsh-invest/src/client/i18nZh.ts packages/dsh-invest/src/client/i18nEn.ts \
  packages/dsh-invest/src/client/styles.ts \
  packages/dsh-invest/package.json pnpm-lock.yaml \
  packages/dsh-invest/tests/client/notifications.spec.ts \
  packages/dsh-invest/tests/client/apply.spec.tsx
git commit -m "feat(chart): 插件级通知面(Vela 套件 toaster + shell.overlay 席位)"
```

---

### Task 2: 空状态卡片，删掉状态横条

**Files:**
- Create: `packages/dsh-invest/src/client/components/chart-empty-state.tsx`
- Modify: `packages/dsh-invest/src/client/components/chart-page.tsx:1306-1479`（派生 + JSX）
- Modify: `packages/dsh-invest/src/client/chart/controller.ts:40-44`（`cause`）
- Modify: `packages/dsh-invest/src/client/chart/vela-controller.ts:714`（`cause: 'data'`）
- Modify: `packages/dsh-invest/src/client/styles.ts`（删 `.dsh-invest-chart-status` 一族，加卡片）
- Test: `packages/dsh-invest/tests/client/chart/page.spec.tsx`、`tests/client/scenarios/first-paint.spec.tsx`

**Interfaces:**
- Produces（Task 3/4 不再改它）:

```tsx
export interface ChartEmptyStateProps {
  readonly kind: 'loading' | 'unavailable' | 'unresolved';
  readonly title: string;
  readonly body?: string;
  readonly actions: readonly { readonly label: string; readonly onClick: () => void }[];
  readonly alternatives?: readonly { readonly key: string; readonly label: string; readonly title: string; readonly onClick: () => void }[];
  readonly alternativeLabel?: string;
}
export function ChartEmptyState(props: ChartEmptyStateProps): ReactElement;
```

- Consumes: `chart.status.*` / `chart.guide.*` / `chart.action.*` / `chart.alt.*` / `chart.notice.initFailed` 现有字典项，以及新 key `chart.status.initFailed`。
- `ChartStatus`：`{ kind: 'unavailable'; message: string; cause?: 'init' | 'data' }`。

- [ ] **Step 1: 写失败的测试**

在 `page.spec.tsx` 里改写首帧用例与状态用例（`mountChart` 先不换，Task 3 再统一）：

```ts
it('读文档还没回来时,画布在、卡片说加载中、没有横条', () => {
  // fetch 永远不结算
  mountShell(new TestCtx(), { WebSocketImpl: SilentSocket as never, fetchImpl: () => new Promise<FetchResponseLike>(() => {}) });
  const view = mount(createElement(ChartPage, { slug: 'btc-1h', t }));
  expect(view.query('.dsh-invest-chart-root')).not.toBeNull();
  expect(view.query('.dsh-invest-chart-status')).toBeNull();
  expect(view.query('.dsh-invest-chart-empty-card')).not.toBeNull();
  expect(view.text()).toContain(DICT_ZH['chart.status.loading']);
  view.unmount();
});

it('数据源不可用:卡片给标题、引导与两个动作', async () => {
  mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT)]);
  const view = mount(createElement(ChartPage, { slug: 'btc-1h', t }));
  await settle();
  await flush(() => { controller().emitStatus({ kind: 'unavailable', message: '数据源不可用' }); });
  expect(view.text()).toContain(DICT_ZH['chart.status.unavailable']);
  expect(view.text()).toContain(DICT_ZH['chart.guide.unavailable']);
  expect(view.queryAll('.dsh-invest-chart-empty-action').map((b) => b.textContent))
    .toEqual([DICT_ZH['chart.action.settings'], DICT_ZH['chart.action.refresh']]);
  view.unmount();
});

it('初始化失败用「无法启动」的标题与原因,只给刷新', async () => {
  fake.failMount = true;                       // fake-vela 的 mount 替身抛 'Canvas 挂不上'
  mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT)]);
  const view = mount(createElement(ChartPage, { slug: 'btc-1h', t }));
  await settle();
  expect(view.text()).toContain(DICT_ZH['chart.status.initFailed']);
  expect(view.text()).toContain(interpolate(DICT_ZH['chart.notice.initFailed'], { reason: 'Canvas 挂不上' }));
  expect(view.queryAll('.dsh-invest-chart-empty-action').map((b) => b.textContent))
    .toEqual([DICT_ZH['chart.action.refresh']]);
  view.unmount();
});

it('ready 之后卡片消失', async () => {
  mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT)]);
  const view = mount(createElement(ChartPage, { slug: 'btc-1h', t }));
  await settle();
  await flush(() => { controller().emitStatus({ kind: 'ready', bars: 10 }); });
  expect(view.query('.dsh-invest-chart-empty-card')).toBeNull();
  view.unmount();
});
```

若 `fake-vela.ts` 没有「mount 抛错」的开关，就加一个 `failMount` 标志：`mount()` 抛 `new Error('WebGL 不可用')`，并导出重置。

- [ ] **Step 2: 跑它,确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/chart/page.spec.tsx -t "卡片"`
Expected: FAIL —— 没有 `.dsh-invest-chart-empty-card`。

- [ ] **Step 3: 实现卡片组件**

`chart-empty-state.tsx`：外层 `.dsh-invest-chart-empty`（`position: absolute; inset: 0; display: grid; place-items: center; pointer-events: none;`）+ `.dsh-invest-chart-empty-card`（`pointer-events: auto; width: min(320px, 100% - 32px)`），内部按 props 渲染标题、正文、动作按钮（`.dsh-invest-chart-empty-action`）与换源行。加载态在标题前放一个 `data-state="loading"` 的转圈（纯 CSS 动画，尊重 `prefers-reduced-motion`）。

- [ ] **Step 4: 接进页面**

- `status` 类型加 `cause`，`chart-page.tsx` 挂载失败分支传 `cause: 'init'`，`vela-controller.ts` 的 `load:end` 空数据传 `cause: 'data'`。
- 新状态 `const [painted, setPainted] = useState(false)`，`created.mount(canvas)` 成功后 `setPainted(true)`。
- 删除 `hasStatus`/`note`/`guide`/`stateText` 派生与整段状态条 JSX（`:1413-1479`），替换为：

```tsx
const blocking = status.kind === 'unavailable' || status.kind === 'unresolved' || (status.kind === 'loading' && !painted);
```

再按四种变体填 `ChartEmptyState` 的 props（表见 spec §5.2）。`loading` 只覆盖「控制器还没挂上」的窗口；挂上之后的换标的不出卡片。

- [ ] **Step 5: 改样式**

删 `.dsh-invest-chart-status`、`.dsh-invest-chart-state`、`.dsh-invest-chart-guide`、`.dsh-invest-chart-guide-actions`、`.dsh-invest-chart-guide-action`（含 `:hover`/`:focus-visible` 与容器查询里的覆盖），加卡片一族；`≤360px` 的容器查询收紧内边距。

- [ ] **Step 6: 跑两个测试文件**

`first-paint.spec.tsx` 里还有两处要一起改：`:407`（工厂抛错）与 `:421`（mount 抛错）现在都断言
`chart.status.unavailable` 与 `.dsh-invest-chart-guide-actions`，改成 `chart.status.initFailed`
与 `.dsh-invest-chart-empty-actions`；`:299` 的 `chart.notice.saveFailed` 仍走 Task 3 的通知，
这轮先保持「文本仍在同一个容器里」（它挂的是 ChartPage，Task 3 会换成 `mountChart`）。

Run: `pnpm --filter dsh-invest exec vitest run tests/client/chart/page.spec.tsx tests/client/scenarios/first-paint.spec.tsx`
Expected: PASS（未改动的用例仍然通过；只允许 `.dsh-invest-chart-status` / 初始化失败那两处断言被本任务改掉）。

- [ ] **Step 7: 提交**

```bash
git add packages/dsh-invest/src/client/components/chart-empty-state.tsx \
  packages/dsh-invest/src/client/components/chart-page.tsx \
  packages/dsh-invest/src/client/chart/controller.ts \
  packages/dsh-invest/src/client/chart/vela-controller.ts \
  packages/dsh-invest/src/client/styles.ts \
  packages/dsh-invest/src/client/i18nZh.ts packages/dsh-invest/src/client/i18nEn.ts \
  packages/dsh-invest/tests/client/chart/page.spec.tsx \
  packages/dsh-invest/tests/client/scenarios/first-paint.spec.tsx
git commit -m "feat(chart): 状态横条换成画布内空状态卡片"
```

---

### Task 3: 一次性失败改走通知

**Files:**
- Modify: `packages/dsh-invest/src/client/components/chart-page.tsx`（`notice` 状态与 11 处 `setNotice`）
- Test: `packages/dsh-invest/tests/client/chart/page.spec.tsx`

**Interfaces:**
- Consumes: Task 1 的 `showToast`。
- 稳定 id 约定：`chart.save` / `chart.restore` / `chart.studies` / `chart.view` / `chart.config` / `chart.type`，时长一律 6000，`kind: 'error'`。

- [ ] **Step 1: 写失败的测试**

```ts
it('保存失败弹通知,连续两次只留一张', async () => {
  mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT)], undefined, (init) => {
    if ((init?.method ?? 'GET') === 'PUT') throw new Error('磁盘满');
    return okSettings();
  });
  const view = mountChart();           // Fragment: <InvestToastHost t={t}/> + <ChartPage/>
  await settle();
  currentVelaExtensionsBridge()!.saveReplayInterval(500);
  await settle();
  expect(document.body.textContent).toContain(interpolate(DICT_ZH['chart.notice.saveFailed'], { message: '磁盘满' }));
  currentVelaExtensionsBridge()!.saveReplayInterval(2000);
  await settle();
  expect(document.querySelectorAll('[data-slot="toast-item"]')).toHaveLength(1);
  view.unmount();
});
```

- [ ] **Step 2: 跑它,确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/chart/page.spec.tsx -t "保存失败弹通知"`
Expected: FAIL —— 文本还在旧 bar 里（`view.text()` 有、`document.body` 里没有 toast）。

- [ ] **Step 3: 替换调用点**

删 `const [notice, setNotice] = useState(...)` 与 `next.kind === 'ready'` 里的 `setNotice(undefined)`；11 处 `setNotice(t('chart.notice.X', {...}))` 改成 `showToast({ kind: 'error', title: t('chart.notice.X', {...}), id: 'chart.<X>', duration: 6000 })`。

- [ ] **Step 4: 统一测试的挂载方式**

`page.spec.tsx` 加 `mountChart()`：

```ts
const mountChart = (): Mounted => mount(createElement(Fragment, null,
  createElement(InvestToastHost, { t }),
  createElement(ChartPage, { slug: 'btc-1h', t }),
));
```

把断言 `view.text()).toContain(DICT_ZH['chart.notice.*'])` 的用例改成用 `mountChart()` 挂载（通知与页面同容器，`view.text()` 仍然包含文案），其余保持不动。

- [ ] **Step 5: 跑测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/chart/page.spec.tsx`
Expected: PASS。

- [ ] **Step 6: 提交**

```bash
git add packages/dsh-invest/src/client/components/chart-page.tsx packages/dsh-invest/tests/client/chart/page.spec.tsx
git commit -m "feat(chart): 一次性失败改走通知,同类失败原地更新"
```

---

### Task 4: 降级状态的边沿通知

**Files:**
- Create: `packages/dsh-invest/src/client/components/use-change-toast.ts`
- Modify: `packages/dsh-invest/src/client/components/chart-page.tsx`（`liveDown` / `documentState` / `drawingsDisabled` / `marketFailed`）
- Modify: `packages/dsh-invest/src/client/i18nZh.ts` / `i18nEn.ts`（`chart.status.liveBack`）
- Test: `packages/dsh-invest/tests/client/use-change-toast.spec.tsx`、`tests/client/chart/page.spec.tsx`

**Interfaces:**

```ts
export interface ChangeToast {
  readonly title: string;
  readonly kind?: ToastKind;
  readonly duration?: number;
  readonly id?: string;
}
export function useChangeToast<T>(
  value: T,
  build: (previous: T | undefined, next: T) => ChangeToast | undefined,
): void;
```
- 首次渲染 `previous` 为 `undefined`；`build` 返回 `undefined` 就不发。比较用 `Object.is`。

- [ ] **Step 1: 写失败的测试**

```tsx
// tests/client/use-change-toast.spec.tsx
function Probe({ down }: { down: boolean }) {
  useChangeToast(down, (previous, next) => next === previous ? undefined : {
    title: next ? '实时不可用' : '已恢复实时',
    kind: next ? 'error' : 'success',
    duration: Infinity,
    id: 'chart.live',
  });
  return null;
}

it('只在状态变化时发,重复同值不发', async () => {
  const view = mount(createElement(Fragment, null,
    createElement(InvestToastHost, { t }),
    createElement(Probe, { down: false }),
  ));
  expect(document.querySelectorAll('[data-slot="toast-item"]')).toHaveLength(0);
  view.rerender(createElement(Fragment, null,
    createElement(InvestToastHost, { t }),
    createElement(Probe, { down: true }),
  ));
  await flush(async () => {});
  expect(document.querySelectorAll('[data-slot="toast-item"]')).toHaveLength(1);
  expect(document.body.textContent).toContain('实时不可用');
  view.rerender(createElement(Fragment, null,
    createElement(InvestToastHost, { t }),
    createElement(Probe, { down: true }),
  ));
  await flush(async () => {});
  expect(document.querySelectorAll('[data-slot="toast-item"]')).toHaveLength(1);
  view.unmount();
});
```

- [ ] **Step 2: 跑它,确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/use-change-toast.spec.tsx`
Expected: FAIL —— 模块不存在。

- [ ] **Step 3: 实现 hook 并接进页面**

`useChangeToast` 用 `useRef` 存上一次值与是否已挂载；值变化时 `build(previous, next)` 后 `showToast(...)`。

页面四处：

| 值 | 通知 | id / 时长 |
|---|---|---|
| `liveDown` | `chart.status.liveDown`（error）/ `chart.status.liveBack`（success） | `chart.live` / 6s |
| `documentState` 的 `backup`/`default` | 对应文案（info）；`degraded` 不重复发 | `chart.document` / 6s |
| `drawingsDisabled`（降级） | `chart.notice.drawingsDisabled`（error） | `chart.drawings` / 8s |
| `marketFailed` | `chart.notice.marketFailed`（error） | `chart.market` / 6s |

- [ ] **Step 4: 加页面级用例**

在 `page.spec.tsx` 追加一条：用 `mountTestShell` 让文档读取失败（走降级启动），断言
`document.body.textContent` 含 `chart.notice.drawingsDisabled`，且 `[data-slot="toast-item"]`
恰好一张（降级时不再另发文档来源）。

- [ ] **Step 5: 跑测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/use-change-toast.spec.tsx tests/client/chart/page.spec.tsx`
Expected: PASS。

- [ ] **Step 6: 提交**

```bash
git add packages/dsh-invest/src/client/components/use-change-toast.ts \
  packages/dsh-invest/src/client/components/chart-page.tsx \
  packages/dsh-invest/src/client/i18nZh.ts packages/dsh-invest/src/client/i18nEn.ts \
  packages/dsh-invest/tests/client/use-change-toast.spec.tsx \
  packages/dsh-invest/tests/client/chart/page.spec.tsx
git commit -m "feat(chart): 降级状态改成边沿触发的通知"
```

---

### Task 5: 详情浮层的 toast 接上同一通知面

**Files:**
- Modify: `packages/dsh-invest/src/client/index.ts:301`
- Test: `packages/dsh-invest/tests/client/notifications.spec.ts`

**Interfaces:**
- Consumes: Task 1 的 `showDetailToast(message, kind?)`。

- [ ] **Step 1: 写失败的测试**

```ts
it('详情页的 toast 落到同一通知面', async () => {
  render();
  showDetailToast('取数失败', 'error');
  await flush(async () => {});
  expect(items()[0]!.getAttribute('data-type')).toBe('error');
});
```

- [ ] **Step 2: 跑它,确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/notifications.spec.ts -t "详情页"`
Expected: FAIL —— 函数不存在。

- [ ] **Step 3: 接上**

`index.ts:301` 的 `onToast: (message) => { log.warn(message); }` 改成：

```ts
onToast: (message, kind) => { showDetailToast(message, kind); },
```

- [ ] **Step 4: 跑测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/notifications.spec.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/client/index.ts packages/dsh-invest/tests/client/notifications.spec.ts
git commit -m "feat(detail): 详情浮层的 toast 接到插件通知面"
```

---

### Task 6: e2e、验收文档与全链校验

**Files:**
- Modify: `e2e/mux/03-degrade.spec.ts:70-77`
- Modify: `e2e/providers/helpers.ts:208-216`
- Modify: `docs/superpowers/specs/2026-11-24-frontend-subscription-plane-design.md:322`

- [ ] **Step 1: 改 mux 降级故事**

把 20 秒的 `.dsh-invest-chart-state[data-state="live-down"]` 断言换成通知断言，并**移到 30 秒观察窗之前**（通知 6 秒就消失，不能等 30 秒再断言）：

```ts
await expect(page.getByText(/实时不可用|Live unavailable/)).toBeVisible({ timeout: 25_000 });
```

- [ ] **Step 2: 改 provider 截图的等待条件**

`helpers.ts` 里等「不再加载中」的那段改成等卡片消失：

```ts
await expect(page.locator('.dsh-invest-chart-empty')).toHaveCount(0, { timeout: 45_000 });
```

- [ ] **Step 3: 改验收文档**

`2026-11-24-frontend-subscription-plane-design.md:322` 的 §21.5 视觉验收项，从「界面上要说出实时不可用」改成「断开与恢复各弹一次通知」，注明不再常驻。

- [ ] **Step 4: 构建与产物校验**

Run: `pnpm --filter dsh-invest run build && pnpm --filter dsh-invest run verify`
Expected: 都通过（构建期的类名覆盖、令牌核对、banner id 都不报错）。

- [ ] **Step 5: 跑真实页面**

Run: `pnpm e2e:run --grep "US-MUX-3"`（先 `pnpm dev:web` 起宿主；脚本参数若不通就按 `e2e/README.md` 的方式跑单文件）。
Expected: 通过；打开产出的截图自己看：卡片不盖顶栏、通知在右下、深色下颜色正确。

再手工看两张：`cn` 与 `intl` 各一次（设置 → 涨跌配色），确认 error 通知分别是绿/红。

- [ ] **Step 6: 提交**

```bash
git add e2e/mux/03-degrade.spec.ts e2e/providers/helpers.ts docs/superpowers/specs/2026-11-24-frontend-subscription-plane-design.md
git commit -m "test(e2e): 降级状态改断言通知;文档同步"
```

---

## 自检记录

- **Spec 覆盖**：§5.1 → Task 1；§5.2 → Task 2/3/4；§5.3 → Task 5；§5.4 → Task 1 Step 1；§7 的两条 e2e 与文档 → Task 6；§8 → Task 6。
- **类型一致**：`showToast`/`showDetailToast`/`InvestToastHost`/`ChangeToast`/`ChartEmptyStateProps` 在后续任务里只消费不重定义。
- **Review Focus 的测试归属**：1 → Task 2 首帧用例；2 → Task 3 连发用例；5 → Task 1 卸载/席位（页面级不测，靠 e2e）；3、4 是视觉项，由 Task 6 Step 5 的截图与两套配色手验兜底。
