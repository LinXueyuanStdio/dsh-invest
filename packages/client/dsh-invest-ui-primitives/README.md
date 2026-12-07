# dsh-invest-ui-primitives

dsh-invest 插件族共用的**高阶 UI 组件**。只放跨插件、标准化后不该各写一份的交互件；不碰数据、不发请求、不读宿主服务。

| 组件 | 底层 | 用途 |
|---|---|---|
| `Tabs` | Ark UI Tabs | tablist + 面板；`line` / `segmented` 两种视觉，横向/纵向 |
| `TabList` | 自研 WAI-ARIA tablist | 只画页签、面板在页面别处渲染；roving tabindex、方向键/Home/End |
| `ViewPager` | Ark UI Carousel | 通用内容轮播 + 上一页/下一页/圆点 |
| `SwipePager` | 自研手势层 | 整页滑动：轴锁、边缘阻尼、触控板横滑、按当前页高度裁切、跨多页直接落位；首页/行情在用 |
| `DatePicker` | Ark UI DatePicker | 单日选择；日历弹层 portal 到 body |
| `TimeField` | 原生 `<input type="time">` | 时刻输入；移动端直接给系统滚轮 |
| `OrderBook` | 自研盘口阶梯 | 表头 + 档位 + 买一/卖一/价差 + 累计深度条；股票/加密由调用方给格式与列 |
| `TradeTape` | 自研逐笔表 | 表头 + 最新在上的逐笔行；行复用 |
| `CodeEditor` | CodeMirror 6 | 受控 Markdown 编辑器：行号、查找、撤销、`Mod-s`；查找面板文案由调用方传入 |
| `useMasonrySpan` | 自研 hook | 8px 自动行 + `ResizeObserver` 实测行跨度；列数与跨列规则仍由页面样式表决定 |

## 为什么是 Ark UI

Tabs、Carousel、DatePicker 由同一套 headless 无障碍状态机提供（Zag.js），三件都覆盖；样式完全归本仓库所有，不引入任何成品主题。`@ark-ui/react` 用子路径导入（`@ark-ui/react/tabs` 等），打包时只带用到的部分。

`TabList` 与 `SwipePager` 是刻意的自研：前者要给**所有**页签写外部 `aria-controls`（Ark 只给选中项写）；后者要按当前页高度裁切、支持触控板横滑与跨多页直接落位，Ark Carousel 没有这些契约。

## 用法

```tsx
import { DatePicker, TabList, Tabs, TimeField, ViewPager } from 'dsh-invest-ui-primitives';

<Tabs
  label="Sections"
  value={tab}
  onValueChange={setTab}
  items={[
    { value: 'a', label: 'A', content: <PanelA /> },
    { value: 'b', label: 'B', content: <PanelB />, disabled: true },
  ]}
/>
```

日期/时间选择器的可读标签全部由调用方传入（`label`、`previousMonthLabel`、`nextMonthLabel`、`clearLabel`），本包不内置文案。

`CodeEditor` 同样是纯受控件：`value` / `onChange` / `label` / `phrases` 都由调用方给；`onSave` 只接 `Mod-s`，真正落盘仍由调用方决定。Markdown 高亮用轻量词法（标题、强调、链接、列表、围栏），不引完整的 Markdown 解析器。

`useMasonrySpan` 只负责「把卡槽实测高度折算成 8px 网格行数」：消费页自己写
`display: grid; grid-auto-rows: 8px; align-items: start`，把 hook 的返回值写进
`grid-row-end`，再用容器查询决定列数和 `data-span` 的跨列规则。首页发现页与执行
会话的卡片仪表盘都用这套框架。

## 响应式与移动端

- **容器查询**：`Tabs` 与 `ViewPager` 根节点自己声明具名容器（`dsh-invest-ui-tabs` / `dsh-invest-ui-pager`），窄档作用于后代，不按宽度分支渲染，也不看视口。
- **触屏**：`@media (pointer: coarse)` 下 tab / 翻页 / 日期 / 时刻控件的高度与触控目标到 40px，输入字号到 16px（避免 iOS 聚焦缩放）。这是唯一的 `@media`，它问的是输入能力。
- **日期弹层**：portal 到 `document.body`，宽度 `min(340px, calc(100vw - 24px))`；320px 视口下 7 × 40px 的日期格仍放得下。
- **不自动聚焦输入**：打开日期弹层不会主动把键盘抬起来。

## 样式

组件首次渲染时通过 `useInsertionEffect` 注入 `UI_PRIMITIVES_CSS`。style id 带内容版本号（`UI_PRIMITIVES_STYLE_ID`）：各消费包独立打包时，旧版先注入的标签不会挡住新组件。也可以手动：

```ts
import { ensureUiPrimitivesStyles } from 'dsh-invest-ui-primitives';
const dispose = ensureUiPrimitivesStyles();
```

类名统一 `.dsh-invest-ui-*`；主题只读宿主令牌并带 fallback。`OrderBook` 的行以档位（卖1/买1…）为 key：价格变了也原地更新，不重建行、不做入场动画；未变的行不重渲染，数字不闪烁，深度条只做宽度过渡。`TradeTape` 的行以成交 id 复用。`prefers-reduced-motion` 下关掉宽度过渡。

## 验证

```bash
pnpm --filter dsh-invest-ui-primitives run typecheck
pnpm --filter dsh-invest-ui-primitives run test
```

测试只钉行为与结构（DOM、回调、样式守卫），不钉 jsdom 里的可见性。
