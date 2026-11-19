# 首页 tablist 的懒挂、预热与手感 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让首页的四个 tab 只在需要时 render、切回来不丢状态、相邻页能预热，并补上触控板横滑与减少动效。

**Architecture:** `role="tabpanel"` 的外壳与 `flex: 0 0 100%` 的宽度永远在（track 位移、`aria-controls`、无障碍关系不变），只有里面的 `tab.component` 按「已访问 ∪ 相邻」挂载；`InvestHomeTabProps` 加一个可选 `warm` 让相邻页在空闲时预热；拖拽时视口高度取「当前页 + 手指方向那页」的较大者。全程不新增依赖。

**Tech Stack:** TypeScript、React 18、Vitest + jsdom、Playwright（e2e）、esbuild（产物不变）。

**Spec:** `docs/superpowers/specs/2026-11-19-home-pager-lifecycle-design.md`

## Global Constraints

- 直接在 `main` 上改；不开 worktree / 分支。**只 `git add` 本任务是自己的文件路径，不用 `git add -A`**（工作树里有别人的 WIP）。
- 只跑自己那部分测试，不跑全量：`pnpm --filter <pkg> exec vitest run <file>`。
- 顶层样式选择器一律 `.dsh-invest-home-*`；响应式只用容器查询；不写视口 `width` 的 media query。
- 新代码不写 `console.*`；`styles.ts` 在模板字符串里，**不许出现游离反引号**。
- 注释中文，只写「为什么」。
- 不新增运行时依赖；不改 `order` / `priority` / `label` 的注册协议。
- `InvestHomeTabProps` 只**加**可选字段，不改已有字段的类型或语义。

## Review Focus

- 拖到还没挂载的邻居页不能是白屏 —— Task 1 的用例断言相邻页有内容节点。
- tab 列表中途变化（provider 后注册、`order` 更小插到前面）后 `aria-controls` 不能指到不存在的面板 —— Task 1 的用例逐个解析 `aria-controls`。
- 自带横向滚动的子区域（卡片行）里的触控板横滑不能被翻页器劫持 —— Task 4 的纯函数用例 + 祖先滚动容器守卫。
- `prefers-reduced-motion: reduce` 下不能还有 220ms 位移 —— Task 4 的样式断言。
- 预热不能变成首帧多发请求 —— Task 5 的用例断言「没有 `warm` 就不请求」「有 `warm` 也只走 idle 调度」。

---

## File Map

**修改（home）**

- `packages/dsh-invest-home/src/client/components/home-page.tsx` — 面板外壳常驻、内容懒挂、传 `warm`
- `packages/dsh-invest-home/src/client/tab.ts` — 契约加 `warm?`
- `packages/dsh-invest-home/src/client/components/pager.tsx` — 拖拽高度、wheel、touch-action 注释
- `packages/dsh-invest-home/src/client/styles.ts` — 视口 `touch-action`、减少动效
- `packages/dsh-invest-home/tests/client/home-page.spec.tsx`、`tests/client/pager.spec.tsx`、`tests/client/styles.spec.ts`

**修改（viben）**

- `integrations/dsh-invest-provider-viben/src/client/idle.ts`（新建）
- `.../src/client/feed-panel.tsx`、`.../src/client/hot-panel.tsx`、`.../src/client/index.tsx`（把 idle 注入 deps）
- `integrations/dsh-invest-provider-viben/tests/client/panels.spec.tsx`

**修改（e2e）**

- `e2e/home/01-home.spec.ts`

---

### Task 1: 面板外壳常驻、内容懒挂

**Files:**
- Modify: `packages/dsh-invest-home/src/client/components/home-page.tsx:126-160`、`:268-293`
- Test: `packages/dsh-invest-home/tests/client/home-page.spec.tsx`（`describe('切页')` 之后新增一组）

**Interfaces:**
- Consumes: `HomeTab`（`slots.ts`）、`useSlotEntries`、现有 `activeIndex`。
- Produces: 面板 DOM 契约不变（`role="tabpanel"`、`id`、`aria-labelledby`、`aria-hidden`、`inert`、`flex: 0 0 100%`），只是内容可能为空；无新增导出。

- [ ] **Step 1: 写失败的用例**

在 `tests/client/home-page.spec.tsx` 末尾追加：

```tsx
describe('懒挂与缓存', () => {
  it('首帧只挂当前页与两侧;访问过的页切走也不卸载', async () => {
    const host = makeSlots([
      { id: 'a', label: 'A' }, { id: 'b', label: 'B' }, { id: 'c', label: 'C' },
      { id: 'd', label: 'D' }, { id: 'e', label: 'E' },
    ]);
    const view = render({ slots: host.slots });
    await flush();
    const panels = (): Element[] => view.queryAll('[role="tabpanel"]');
    const filled = (index: number): boolean => panels()[index]?.querySelector('[data-probe="true"]') !== null;
    // 默认第一页(index 0):0 与邻居 1 挂,更远的没挂。
    expect(filled(0)).toBe(true);
    expect(filled(1)).toBe(true);
    expect(filled(2)).toBe(false);
    expect(filled(4)).toBe(false);
    // 直接跳到最后一页:4 挂上;0 是访问过的,仍在;2 从未访问也不再相邻,没挂。
    await click(view, '[role="tab"]:nth-of-type(5)');
    expect(filled(4)).toBe(true);
    expect(filled(3)).toBe(true);
    expect(filled(0)).toBe(true);
    expect(filled(2)).toBe(false);
  });

  it('中途插入更靠前的 tab 后,每个 tab 的 aria-controls 都指到存在的面板', async () => {
    const host = makeSlots([{ id: 'a', label: 'A', order: 20 }, { id: 'b', label: 'B', order: 30 }]);
    const view = render({ slots: host.slots });
    await flush();
    await host.add({ id: 'z', label: 'Z', order: 10 });
    const tabs = view.queryAll('[role="tab"]');
    const ids = new Set(view.queryAll('[role="tabpanel"]').map((panel) => panel.id));
    expect(tabs).toHaveLength(3);
    for (const tab of tabs) {
      const controls = tab.getAttribute('aria-controls');
      expect(controls).not.toBeNull();
      expect(ids.has(controls as string)).toBe(true);
    }
  });
});
```

- [ ] **Step 2: 跑用例确认失败**

Run: `pnpm --filter dsh-invest-home exec vitest run tests/client/home-page.spec.tsx -t "懒挂与缓存"`
Expected: FAIL，第一条在 `filled(2)` 上失败（今天五页全挂）。

- [ ] **Step 3: 实现懒挂**

`home-page.tsx` 里三处：加状态、加 effect、改面板子树。

```tsx
// 靠近声明 activeTab 的地方
const [visited, setVisited] = useState<ReadonlySet<string>>(() => new Set<string>());
```

```tsx
// 在 resetScroll 之前;用 layout effect:切页那一帧就把「访问过」记下,不闪
useLayoutEffect(() => {
  if (activeTab === undefined) return;
  const id = activeTab.id;
  setVisited((previous) => (previous.has(id) ? previous : new Set(previous).add(id)));
}, [activeTab]);
```

`useLayoutEffect` 要加进文件顶部从 `react` 的 import 列表。

面板渲染改成（外壳一个字都不动，只把内层条件化）：

```tsx
const isMounted = (index: number, id: string): boolean =>
  Math.abs(index - activeIndex) <= 1 || visited.has(id);
```

```tsx
tabs.map((tab, index) => createElement('div', {
  key: tab.id,
  id: panelIdOf(index),
  role: 'tabpanel',
  'aria-labelledby': idOf(index),
  className: 'dsh-invest-home-panel',
  'aria-hidden': tab.id === activeTab?.id ? undefined : true,
  tabIndex: tab.id === activeTab?.id ? 0 : -1,
  ref: (node: HTMLDivElement | null): void => {
    if (node !== null) node.inert = tab.id !== activeTab?.id;
  },
}, isMounted(index, tab.id)
  ? createElement(tab.component, {
    ...(props.locale === undefined ? {} : { locale: props.locale }),
    active: tab.id === activeTab?.id,
    ...(props.sessionId === undefined ? {} : { sessionId: props.sessionId }),
    ...(props.workspace === undefined ? {} : { workspace: props.workspace }),
    search: '',
    onSignIn: () => { setDisclosure('account'); },
  })
  : null))
```

- [ ] **Step 4: 跑用例确认通过**

Run: `pnpm --filter dsh-invest-home exec vitest run tests/client/home-page.spec.tsx`
Expected: PASS（含原有 20 余条：两三个 tab 的用例里邻居都覆盖到，`data-probe` 计数不变）。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest-home/src/client/components/home-page.tsx packages/dsh-invest-home/tests/client/home-page.spec.tsx
git commit -m "feat(home): mount only visited tabs and their neighbours"
```

---

### Task 2: 契约加 `warm`

**Files:**
- Modify: `packages/dsh-invest-home/src/client/tab.ts:15-17`、`home-page.tsx`（Task 1 的面板子树）
- Test: `packages/dsh-invest-home/tests/client/home-page.spec.tsx`

**Interfaces:**
- Produces: `InvestHomeTabProps.warm?: boolean` —— 相邻页 `true`，当前页**不带该字段**。
- Consumes: 无。

- [ ] **Step 1: 写失败的用例**

把文件顶部的 `Probe` 换成带 `warm` 的版本，并在 `describe('切页')` 里加一条：

```tsx
function Probe(props: InvestHomeTabProps) {
  return createElement('div', { 'data-probe': 'true' },
    `active=${String(props.active)};warm=${String(props.warm)};search=${props.search};locale=${props.locale ?? ''}`);
}
```

```tsx
it('相邻页拿到 warm,当前页没有', async () => {
  const host = makeSlots([
    { id: 'a', label: 'A' }, { id: 'b', label: 'B' }, { id: 'c', label: 'C' },
  ]);
  const view = render({ slots: host.slots });
  await flush();
  const panels = (): Element[] => view.queryAll('[role="tabpanel"]');
  expect(panels()[0]?.textContent).toContain('active=true');
  expect(panels()[1]?.textContent).toContain('warm=true');
  // 当前页不给 warm(它有 active),别把两档混成一个真值。
  expect(panels()[0]?.textContent).toContain('warm=undefined');
});
```

- [ ] **Step 2: 跑用例确认失败**

Run: `pnpm --filter dsh-invest-home exec vitest run tests/client/home-page.spec.tsx -t "相邻页拿到 warm"`
Expected: FAIL，`warm=undefined` 那条通过、`warm=true` 那条失败。

- [ ] **Step 3: 加字段并传值**

`tab.ts` 在 `active` 之后：

```ts
  /**
   * 相邻页的预热信号:这一页马上就到,但还不是可见的那一页。
   *
   * 只表达「可以准备了」,不是「现在就去请求」—— 取数仍由 `active` 独占,
   * 否则首帧会同时发好几页的请求。旧 tab 不读它,行为与今天完全一致。
   */
  readonly warm?: boolean;
```

`home-page.tsx` 的面板子树里，`active` 那一行之后加：

```tsx
    ...(tab.id === activeTab?.id ? {} : { warm: true }),
```

- [ ] **Step 4: 跑用例确认通过**

Run: `pnpm --filter dsh-invest-home exec vitest run tests/client/home-page.spec.tsx`
Expected: PASS。

- [ ] **Step 5: 类型检查（下游只读它，加可选字段不该破编译）**

Run: `pnpm --filter dsh-invest-home run typecheck`
Expected: 0 error。

- [ ] **Step 6: 提交**

```bash
git add packages/dsh-invest-home/src/client/tab.ts packages/dsh-invest-home/src/client/components/home-page.tsx packages/dsh-invest-home/tests/client/home-page.spec.tsx
git commit -m "feat(home): pass a warm flag to neighbouring tabs"
```

---

### Task 3: 拖拽时视口高度取两页较大者

**Files:**
- Modify: `packages/dsh-invest-home/src/client/components/pager.tsx:83-180`
- Test: `packages/dsh-invest-home/tests/client/pager.spec.tsx`

**Interfaces:**
- Produces: `export function tallerOf(a: number, b: number): number`（非有限值按 0；返回两页较大者，都量不到时 0）。
- Consumes: 无。

- [ ] **Step 1: 写失败的用例**

`pager.spec.tsx` 里加（放在 `describe('Pager')` 内）：

```tsx
it('拖向更高的邻居页时视口取两者的高度,松手回到当前页', async () => {
  const rect = (height: number): DOMRect => ({
    height, width: 400, top: 0, left: 0, right: 400, bottom: height, x: 0, y: 0,
    toJSON: () => ({}),
  } as DOMRect);
  const proto = HTMLElement.prototype as unknown as { getBoundingClientRect: () => DOMRect };
  const original = proto.getBoundingClientRect;
  proto.getBoundingClientRect = function (this: HTMLElement): DOMRect {
    const seeded = Number(this.dataset['height'] ?? '0');
    return rect(seeded);
  };
  try {
    const onShift = vi.fn();
    mounted = mount(createElement(Pager, { index: 0, count: 2, onShift },
      createElement('div', { 'data-height': '100' }, 'short'),
      createElement('div', { 'data-height': '300' }, 'tall')));
    const viewport = mounted.query('.dsh-invest-home-pager-viewport') as HTMLElement;
    await flush();
    expect(viewport.style.height).toBe('100px');
    await flush(() => { viewport.dispatchEvent(pointer('pointerdown', { clientX: 200 })); });
    await flush(() => { viewport.dispatchEvent(pointer('pointermove', { clientX: 120, clientY: 2 })); });
    expect(viewport.style.height).toBe('300px');
    await flush(() => { viewport.dispatchEvent(pointer('pointerup', { clientX: 120, clientY: 2 })); });
    expect(viewport.style.height).toBe('100px');
  } finally {
    proto.getBoundingClientRect = original;
  }
});

it('tallerOf 忽略量不到的页', () => {
  expect(tallerOf(120, 340)).toBe(340);
  expect(tallerOf(120, 0)).toBe(120);
  expect(tallerOf(Number.NaN, 80)).toBe(80);
  expect(tallerOf(0, 0)).toBe(0);
});
```

顶部 import 补 `tallerOf`。

- [ ] **Step 2: 跑用例确认失败**

Run: `pnpm --filter dsh-invest-home exec vitest run tests/client/pager.spec.tsx -t "tallerOf"`
Expected: FAIL，`tallerOf is not a function`（import 直接报错）。

- [ ] **Step 3: 实现**

`pager.tsx` 加纯函数（放在 `decideSwipe` 旁边）：

```ts
/**
 * 两页里更高的那个高度。
 * 量不到的页(0、NaN)不参与,全都量不到时返回 0(调用方据此不动高度)。
 */
export function tallerOf(a: number, b: number): number {
  const one = Number.isFinite(a) && a > 0 ? a : 0;
  const two = Number.isFinite(b) && b > 0 ? b : 0;
  return Math.max(one, two);
}
```

`Pager` 内改三处：

1. `measure` 旁边加一个按索引取高度的函数：

```tsx
const heightAt = (index: number): number => {
  const child = trackRef.current?.children[index] as HTMLElement | undefined;
  return child?.getBoundingClientRect().height ?? 0;
};
```

2. `measure` 用它；`onPointerMove` 轴锁后按方向取邻居：

```tsx
// axis 锁成 'x' 之后,只在方向翻转时重算一次高度,不逐帧读布局
const direction = dx < 0 ? 1 : -1;
if (current.heightFor !== direction) {
  current.heightFor = direction;
  const neighbor = heightAt(props.index + direction);
  const height = tallerOf(heightAt(props.index), neighbor);
  if (height > 0) viewport.style.height = `${height}px`;
}
```

`Gesture` 接口加 `heightFor: 0 | -1 | 1`，初始 `0`（避免每帧进这个分支）。

3. `reset` 里恢复当前页高度：

```tsx
const reset = (): void => {
  setDrag(0);
  if (gesture.current !== null) gesture.current = null;
  setDragging(false);
  measure();
};
```

- [ ] **Step 4: 跑用例确认通过**

Run: `pnpm --filter dsh-invest-home exec vitest run tests/client/pager.spec.tsx`
Expected: PASS（原有四条手势用例不变）。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest-home/src/client/components/pager.tsx packages/dsh-invest-home/tests/client/pager.spec.tsx
git commit -m "fix(home): give the pager the taller of the two pages while dragging"
```

---

### Task 4: 触控板横滑与减少动效

**Files:**
- Modify: `packages/dsh-invest-home/src/client/components/pager.tsx`、`packages/dsh-invest-home/src/client/styles.ts:240-270`
- Test: `packages/dsh-invest-home/tests/client/pager.spec.tsx`、`tests/client/styles.spec.ts`

**Interfaces:**
- Produces: `export function decideWheel(accX: number, deltaX: number, deltaY: number): SwipeDirection`、`export const WHEEL_SHIFT_PX = 48`、`export const WHEEL_COOLDOWN_MS = 350`。
- Consumes: `SwipeDirection`、`tallerOf`。

- [ ] **Step 1: 写失败的用例**

`pager.spec.tsx`：

```tsx
it('触控板横向累积越过阈值就翻页;纵向为主时不翻', () => {
  expect(decideWheel(0, 60, 4)).toBe(1);
  expect(decideWheel(0, -60, 4)).toBe(-1);
  expect(decideWheel(30, 30, 0)).toBe(1);
  expect(decideWheel(40, 4, 0)).toBe(0);
  expect(decideWheel(60, 10, 80)).toBe(0);
});

it('可横向滚动的祖先里的横滑不翻页', async () => {
  const onShift = vi.fn();
  mounted = mount(createElement(Pager, { index: 1, count: 3, onShift },
    createElement('div', null, createElement('div', { 'data-row': 'true' }, 'row'))));
  const viewport = mounted.query('.dsh-invest-home-pager-viewport') as HTMLElement;
  const row = mounted.query('[data-row="true"]') as HTMLElement;
  Object.defineProperty(row, 'scrollWidth', { value: 400, configurable: true });
  Object.defineProperty(row, 'clientWidth', { value: 100, configurable: true });
  await flush(() => {
    row.dispatchEvent(new WheelEvent('wheel', { deltaX: 120, deltaY: 0, bubbles: true }));
  });
  expect(onShift).not.toHaveBeenCalled();
});
```

`styles.spec.ts`：

```ts
it('减少动效时没有位移过渡;视口也声明 pan-y', () => {
  const reduced = HOME_CSS.slice(HOME_CSS.indexOf('@media (prefers-reduced-motion: reduce)'));
  expect(reduced).toContain('.dsh-invest-home-pager');
  expect(reduced).toContain('.dsh-invest-home-pager-viewport');
  expect(reduced).toContain('transition: none');
  expect(HOME_CSS).toMatch(/\.dsh-invest-home-pager-viewport\s*\{[^}]*touch-action:\s*pan-y/);
});
```

- [ ] **Step 2: 跑用例确认失败**

Run: `pnpm --filter dsh-invest-home exec vitest run tests/client/pager.spec.tsx tests/client/styles.spec.ts`
Expected: FAIL（`decideWheel` 未定义；`reduce` 段不存在）。

- [ ] **Step 3: 实现**

`pager.tsx`：

```ts
/** 触控板一次横滑要累积多少 px 才算一次翻页(太小会被惯性事件连翻)。 */
export const WHEEL_SHIFT_PX = 48;
/** 两次翻页之间的冷却:macOS 松手后的惯性事件会持续几百毫秒。 */
export const WHEEL_COOLDOWN_MS = 350;

/**
 * 触控板横滑往哪边翻。
 * 纵向分量更大时一律放过 —— 用户在手势里表达的是滚动,不是翻页。
 */
export function decideWheel(accX: number, deltaX: number, deltaY: number): SwipeDirection {
  if (Math.abs(deltaX) <= Math.abs(deltaY)) return 0;
  if (Math.abs(accX) < WHEEL_SHIFT_PX) return 0;
  return accX < 0 ? 1 : -1;
}
```

`Pager` 里：`useRef` 两个（`wheelAcc`, `lastWheelAt`），视口加 `onWheel`：

```tsx
const onWheel = (event: ReactWheelEvent<HTMLDivElement>): void => {
  if (hasHorizontalScroller(event.target)) return;
  const now = Date.now();
  if (now - lastWheelAt.current < WHEEL_COOLDOWN_MS) return;
  wheelAcc.current += event.deltaX;
  const direction = decideWheel(wheelAcc.current, event.deltaX, event.deltaY);
  if (direction === 0) return;
  wheelAcc.current = 0;
  lastWheelAt.current = now;
  const next = props.index + direction;
  if (next >= 0 && next <= props.count - 1) props.onShift(direction);
};
```

模块级守卫（不需要 `preventDefault`：横向滚轮在根节点上没有可滚的东西）：

```ts
/**
 * 手指下面的祖先里有没有能横向滚动的东西(卡片行、代码块)。
 * 有就放过:那里的横滑属于它,不属于翻页。
 */
function hasHorizontalScroller(target: EventTarget | null): boolean {
  let node = target instanceof Element ? target : null;
  while (node !== null && node !== undefined) {
    if (node.scrollWidth > node.clientWidth + 1) return true;
    node = node.parentElement;
  }
  return false;
}
```

`styles.ts`：`.dsh-invest-home-pager-viewport` 里加 `touch-action: pan-y;`；文件末尾加

```css
/* 用户关了动效就不位移:翻页仍发生,只是没有 220ms 的过程。 */
@media (prefers-reduced-motion: reduce) {
  .dsh-invest-home-pager,
  .dsh-invest-home-pager-viewport {
    transition: none;
  }
}
```

最后在 `pager.tsx` 的文件头注释里补一句，别让下一个人再查一遍：

```ts
 * ⚠️ iOS 左边缘右滑、macOS 触控板的「历史翻页」都是浏览器级手势：页面里只能被它们抢走,
 * 拦不回来(没有可用的 CSS/JS 出口)。所以那不是 bug,不要试图 eat 掉它。
```

- [ ] **Step 4: 跑用例确认通过**

Run: `pnpm --filter dsh-invest-home exec vitest run tests/client/pager.spec.tsx tests/client/styles.spec.ts`
Expected: PASS（原 `touch-action` 断言仍成立）。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest-home/src/client/components/pager.tsx packages/dsh-invest-home/src/client/styles.ts packages/dsh-invest-home/tests/client/pager.spec.tsx packages/dsh-invest-home/tests/client/styles.spec.ts
git commit -m "feat(home): trackpad paging, pan-y viewport and reduced motion"
```

---

### Task 5: viben 用 idle 消费 `warm`

**Files:**
- Create: `integrations/dsh-invest-provider-viben/src/client/idle.ts`
- Modify: `integrations/dsh-invest-provider-viben/src/client/feed-panel.tsx:32-43`、`.../hot-panel.tsx:28-32`、`.../index.tsx`（两处 `makeFeedPanel` / `makeHotPanel` 的 deps）
- Test: `integrations/dsh-invest-provider-viben/tests/client/panels.spec.tsx`

**Interfaces:**
- Produces: `export function onIdle(fn: () => void): () => void`；`FeedPanelDeps.idle?: (fn: () => void) => () => void`，`HotPanelDeps.idle?` 同签名（缺省 `onIdle`）。
- Consumes: `InvestHomeTabProps.warm`（Task 2）。

- [ ] **Step 1: 写失败的用例**

`panels.spec.tsx` 里加两条（沿用该文件已有的 `render` / `api` 造法）：

```tsx
describe('预热', () => {
  it('warm 的页在空闲时预取一次', async () => {
    const feed = vi.fn(async () => feedPage([]));
    const Panel = makeFeedPanel({
      api: fakeApi({ feed }),
      kind: 'latest',
      localeSource: createLocaleSource(),
      idle: (fn) => { fn(); return () => undefined; },
    });
    const view = mount(createElement(Panel, { active: false, warm: true, search: '', locale: 'en' }));
    await settle();
    expect(feed).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  it('没有 warm 就不预取', async () => {
    const feed = vi.fn(async () => feedPage([]));
    const Panel = makeFeedPanel({
      api: fakeApi({ feed }),
      kind: 'latest',
      localeSource: createLocaleSource(),
      idle: (fn) => { fn(); return () => undefined; },
    });
    const view = mount(createElement(Panel, { active: false, search: '', locale: 'en' }));
    await settle();
    expect(feed).not.toHaveBeenCalled();
    view.unmount();
  });
});
```

（`fakeApi` / `feedPage` 都是该文件里现成的替身，`feed` 的返回类型是 `Promise<ApiResult<VibenFeedPayload>>`。）

- [ ] **Step 2: 跑用例确认失败**

Run: `pnpm --filter dsh-invest-provider-viben exec vitest run tests/client/panels.spec.tsx -t "warm"`
Expected: FAIL，`idle` 不是 `FeedPanelDeps` 的字段（TS）/ 预取没发生。

- [ ] **Step 3: 实现**

`idle.ts`：

```ts
/**
 * 空闲时跑一次。没有 `requestIdleCallback` 的环境(Safari、jsdom)退 200ms 定时。
 * 返回取消函数:面板卸载后不该还有一次迟到的请求。
 */
export function onIdle(fn: () => void): () => void {
  const idle = (globalThis as { requestIdleCallback?: (cb: () => void, options?: { timeout?: number }) => number }).requestIdleCallback;
  if (typeof idle === 'function') {
    const handle = idle(fn, { timeout: 800 });
    return () => {
      (globalThis as { cancelIdleCallback?: (handle: number) => void }).cancelIdleCallback?.(handle);
    };
  }
  const timer = setTimeout(fn, 200);
  return () => { clearTimeout(timer); };
}
```

`feed-panel.tsx` 的 `FeedPanelDeps` 加：

```ts
  /** 空闲调度(测试可注入同步实现)。仅在 `warm` 且未取过数时用。 */
  readonly idle?: (fn: () => void) => () => void;
```

`active` 那个 effect 之后加**独立的**预热 effect（不合并，避免动到前台重取的路径）：

```tsx
useEffect(() => {
  if (props.active === true || props.warm !== true || loaded.current) return undefined;
  return (deps.idle ?? onIdle)(() => {
    if (loaded.current) return;
    loaded.current = true;
    void load();
  });
}, [deps.idle, load, props.active, props.warm]);
```

`hot-panel.tsx` 同样处理（`HotState` 那条路径结构一致）。`index.tsx` 的两处 `makeFeedPanel` / `makeHotPanel` 调用不需要改——`idle` 可选，生产走缺省。

- [ ] **Step 4: 跑用例确认通过**

Run: `pnpm --filter dsh-invest-provider-viben exec vitest run tests/client/panels.spec.tsx`
Expected: PASS（原有 active 用例不受影响：预热只在新分支里发生）。

- [ ] **Step 5: 提交**

```bash
git add integrations/dsh-invest-provider-viben/src/client/idle.ts integrations/dsh-invest-provider-viben/src/client/feed-panel.tsx integrations/dsh-invest-provider-viben/src/client/hot-panel.tsx integrations/dsh-invest-provider-viben/tests/client/panels.spec.tsx
git commit -m "feat(viben): prefetch warm tabs when idle"
```

---

### Task 6: 真页面验证

**Files:**
- Modify: `e2e/home/01-home.spec.ts:73-95`（滑动那段之后）

**Interfaces:**
- Consumes: Task 1–5 的全部行为。

- [ ] **Step 1: 在滑动用例之后追加断言**

插在现有拖拽断言（`tabs.nth(2)` 选中）之后、粘滞/视差那段之前——此时落在「推荐」：

```ts
// ── 触控板横滑:deltaX 累积越过阈值就翻到下一 tab ─────────────────
await expect(tabs.nth(2)).toHaveAttribute('aria-selected', 'true');
await pager.hover();
await page.mouse.wheel(120, 0);
await expect(tabs.nth(3)).toHaveAttribute('aria-selected', 'true');
await page.waitForTimeout(350);
await page.screenshot({ path: testInfo.outputPath('home-wheel.png') });

// ── 缓存:切回发现,卡片立刻还在(页被卸载过就得重新等 10 张) ──────
await tabs.nth(1).click();
await expect(
  root.locator('[role="tabpanel"]:not([aria-hidden="true"]) .dsh-invest-home-card'),
).toHaveCount(10, { timeout: 20_000 });
```

（`tabs` / `pager` / `root` 是这个文件里已有的变量。）

- [ ] **Step 2: 跑这条 story**

Run: `DSH_E2E_PATH=e2e/home/01-home.spec.ts pnpm e2e`
Expected: 1 passed；产物里出现 `home-wheel.png`，打开它确认 tab 条上「推荐」被选中、卡片不是空白。

- [ ] **Step 3: 提交**

```bash
git add e2e/home/01-home.spec.ts
git commit -m "test(home): cover trackpad paging and tab cache"
```

---

## 走完 A 之后

B（换 embla）不在本计划里。触发条件是：A 落地后在真机上仍然觉得「不像原生」。那时新建一份计划，
接缝是 `pager-vendor.ts`（见 spec §6），本计划里的 `decideSwipe` / `decideWheel` 单测随之退役。
