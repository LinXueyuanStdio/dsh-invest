# 滚动帧账单：行情页与右栏工作台的裁剪 / 布局读取

**日期：** 2026-12-06
**范围：** 两个最热的滚动面（`packages/dsh-invest-market` 的行情页、
`packages/dsh-invest` 的右栏工作台）在**合成与裁剪**这一层的成本，以及滚动路径上的
布局读取。不涉及 GPU 文本渲染。
**方法：** 静态扫描（样式 + JSX 归属）→ 运行时探针（真页面里列出嵌套裁剪）→
Chrome trace（`viz` / `cc`）。前两步可复现；trace 只给口径，**本文不承诺量级**。

判据来自 Chromium 的实现（`property_tree_manager.cc` 的 *"Nested rounded corner
clips need to force render surfaces for clips other than the leaf ones"*）与 VS Code
的 `#350107`（`bcb7291f1`，圆角裁剪嵌套 → 滚动 `render passes` 2.95 → 0）、
`#350291`（`1ee35dc18`，diff 的 gutter 每帧 7.07 次强制布局 → 0.17）。两者都把
「每帧多付的那一笔」当成唯一值得改的东西。

## 0. 结论

| 面 | 项 | 判据 | 处理 |
|---|---|---|---|
| 行情页 | ETF 板 ⊃ 涨跌分布条 | 两个非 0 圆角 + `overflow: hidden` 直接嵌套 | 改（§4） |
| 行情页 | 页面滚动容器 | `overflow-y: auto`，无圆角 | 不动 |
| 行情页 | 其余 5 条「圆角 + 裁剪」 | 叶子，或父级不裁剪（单层） | 不动（§2.2） |
| 工作台 | 32 条「圆角 + 裁剪」 | 全部单层：页根不裁剪，卡片不裁剪 | 不动（§3.2） |
| 工作台 | 连接弹窗 ⊃ IP 代码块 | 确认嵌套，冷面（弹窗内静态文本） | 记一条，不改 |
| 两者 | 滚动路径上的布局读取 | 只读 `scrollTop` 后写 CSS 变量；rAF 合帧 | 不动（§3.3） |

一句话：**这一层已经没有可观的每帧成本。** 唯一确定的嵌套在行情板的分布条上，
它的代价是「每次重绘多一个离屏 surface」，**不是「每个滚动帧」**——滚动不重绘那棵
子树，量级比 VS Code 那次（编辑器每帧重绘）小一个档。真正的每帧成本仍落在
[`2026-12-05-performance-bottlenecks-survey.md`](2026-12-05-performance-bottlenecks-survey.md)
§2 那几条（整表重建、重订订阅、每帧 `JSON.stringify`）上，不在 CSS。

## 1. 方法

### 1.1 静态：找出「非 0 圆角 + 裁剪」的规则

```js
// node audit.mjs packages/dsh-invest/src/client/styles.ts
import { readFileSync } from 'node:fs';
const css = readFileSync(process.argv[2], 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
  const sel = m[1].replace(/\s+/g, ' ').trim();
  const body = m[2];
  const radius = [...body.matchAll(/border(-[a-z]+)?-radius\s*:\s*([^;]+)/g)]
    .map((r) => r[2].trim()).find((v) => !/^(0|0px|0%)$/.test(v));
  const clip = body.match(/overflow(-[xy])?\s*:\s*([^;]+)/);
  if (radius && clip && !/^visible$/.test(clip[2].trim())) {
    console.log(`${sel}\n    radius=${radius} overflow=${clip[2].trim()}`);
  }
}
```

**只认非 0 圆角**：方形 `overflow: hidden`（文本省略号那种）不付这份代价，即使它嵌在
圆角容器里。下一步是归属——选择器本身不携带祖先关系，所以要回到 JSX 看谁包着谁。

### 1.2 运行时：在真页面上确认

静态扫描只给候选；真正会不会生成 render surface，由浏览器算。把下面这段贴到
DevTools 的控制台（右栏已展开、页面数据已 ready）：

```js
(() => {
  const isClip = (el) => {
    const s = getComputedStyle(el);
    const r = ['borderTopLeftRadius', 'borderTopRightRadius',
      'borderBottomLeftRadius', 'borderBottomRightRadius']
      .reduce((max, k) => Math.max(max, parseFloat(s[k]) || 0), 0);
    return r > 0 && /hidden|clip|auto|scroll/.test(s.overflow);
  };
  const clips = [...document.querySelectorAll('[class*="dsh-invest-"]')].filter(isClip);
  const nested = clips.filter((el) => clips.some((up) => up !== el && up.contains(el)));
  console.table(nested.map((el) => {
    const outer = clips.find((up) => up !== el && up.contains(el));
    return { inner: el.className, outer: outer.className,
      radius: getComputedStyle(el).borderRadius };
  }));
  return nested;
})();
```

`outer` 那一列非空，就是 §0 表里要处理的对象。

## 2. 行情页

### 2.1 确认：ETF 板 ⊃ 涨跌分布条

- 外层 [`styles.ts:1386`](../../../packages/dsh-invest-market/src/client/styles.ts)：
  `.dsh-invest-market-etf-board`，`overflow: hidden` + `border-radius: 12px`。
- 内层 [`styles.ts:1463`](../../../packages/dsh-invest-market/src/client/styles.ts)：
  `.dsh-invest-market-etf-breadth`，`overflow: hidden` + `border-radius: 2px`，
  3px 高的三段条；三个 `span` 的底色在 `:1474-1490`。
- 归属：[`etf-board.tsx:228`](../../../packages/dsh-invest-market/src/client/components/etf-board.tsx)
  的 `BoardSummary` 里，外层是 `:274` 的 `.dsh-invest-market-etf-board`；板在
  `.dsh-invest-market-panel`（`styles.ts:253`）里，由 `.dsh-invest-market-root`
  （`styles.ts:46` 起，`overflow-y: auto`）滚动。

**外层裁剪是承重的**：行 hover 底色、分段控件、读数带的 `border-bottom` 都是矩形，
去掉外层的 clip 会盖掉 12px 圆角（VS Code `#350107` 的修法就是「只让最外层裁剪」）。
**内层裁剪不是**：它唯一的用处是让 3px 高条的两端跟着 2px 圆角收边；背景
（`--market-skeleton`）由 `border-radius` 自己画，不需要 `overflow`。

### 2.2 排除掉的候选

| 选择器 | 位置 | 为什么不是嵌套 |
|---|---|---|
| `.dsh-invest-market-etf-profiles` | `styles.ts:1798` | 12px + hidden，子树里没有第二个圆角裁剪（行是 `border-radius: 0`） |
| `.dsh-invest-market-settings` | `styles.ts:532` | 弹窗 12px + hidden，`-body`（`:567`）是 `overflow-y: auto` 且无圆角 → 单层 |
| `.dsh-invest-market-breadth-track` | `styles.ts:1087` | 叶子进度条；父级 `.dsh-invest-market-card`（`:776`）只有圆角没有 `overflow` |
| `.dsh-invest-market-percentile` | `styles.ts:1762` | 同上（估值模块在 card 里） |
| `.dsh-invest-market-constituent-weight-track` | `styles.ts:2881` | 同上（成分股行不裁剪） |

## 3. 右栏工作台

### 3.1 结构

滚动容器是 `.dsh-invest-root`（`styles.ts:38-46`，`overflow-y: auto`，**无圆角**）。
页面卡片普遍有 `border-radius` 但**不裁剪**；需要裁的只有滚动表、编辑器与弹窗，
各自一层。

### 3.2 32 条「圆角 + 裁剪」的抽样

| 选择器 | 位置 | 结论 |
|---|---|---|
| `.dsh-invest-strategy-table-wrap` | `styles.ts:9001` | `overflow-x: auto` + 9px；父级 `.dsh-invest-strategy-list-head`（`:8775`）有圆角但无 `overflow` → 单层 |
| `.dsh-invest-window` | `styles.ts:1735` | 10px + hidden；`-body`（`:1796`）是 `overflow: auto` 无圆角 → 单层 |
| `.dsh-invest-editor-surface` | `styles.ts:7439` | 10px + hidden；里面是 CodeMirror 的 `.cm-scroller`（无圆角）→ 单层 |
| `.dsh-invest-nav` | `styles.ts:457` | 16px + auto；子项是按钮（不裁剪）→ 单层 |
| `.dsh-invest-session-equity-canvas` | `styles.ts:6626` | 8px + hidden；父卡片 `.dsh-invest-session-card` 不裁剪 → 单层 |
| `.dsh-invest-connect-ip-row code` | `styles.ts:10622` | 6px + hidden，**在** 16px 的 `.dsh-invest-connect-modal`（`:10281`）里 → 确认嵌套，但只在弹窗里显示静态 IP 文本，冷面 |

结论：**工作台不需要改**。这张表的价值是「查过了」——下次有人加 `overflow: hidden`
到一个已经带圆角的卡片里时，用 §1.2 的探针一贴就能看出来。

### 3.3 滚动路径上的布局读取

| 位置 | 读什么 | 结论 |
|---|---|---|
| `market-surface.tsx:220` → `market/client/scroll.ts:31` | 只读 `scrollTop`，写两个 CSS 变量 + `data-scrolled` | 与布局无关，不改 |
| `home-page.tsx:286` → `home/client/scroll.ts` | 同上（同源实现） | 不改 |
| `invest-nav.tsx:458` 的 `measure()` | 两个 `getBoundingClientRect` | 只在浮层打开时跑，rAF 合帧；先读后写 → 不是强制布局 |
| `constituent-list.tsx:341` 的 `measure()` | `getBoundingClientRect` ×2 + `clientHeight` | 见下 |

`constituent-list` 每 rAF 读三次矩形，但**读发生在写之前**（`setQuoteChunk` 在最后），
而滚动本身不弄脏布局，所以这些读多半是缓存命中——与 VS Code `#350291` 的场景
（gutter 刚被移动、随后读自身高度 → 每帧 7.07 次强制布局）不同类。**不改。**
判据：将来若在列表上方插入会变高的兄弟节点，就按「尺寸在 `ResizeObserver` 里量、
scroll 时只读 `scrollTop`」改，并把 `measure` 里的 `clientHeight` 换成缓存值。

## 4. 改法（1 处，待落地）

```diff
 .dsh-invest-market-etf-breadth {
   display: flex;
   gap: 2px;
   width: 100%;
   height: 3px;
   margin-top: 5px;
-  overflow: hidden;
   border-radius: 2px;
   background: var(--market-skeleton);
 }
+
+.dsh-invest-market-etf-breadth > span:first-child {
+  border-start-start-radius: 2px;
+  border-end-start-radius: 2px;
+}
+
+.dsh-invest-market-etf-breadth > span:last-child {
+  border-start-end-radius: 2px;
+  border-end-end-radius: 2px;
+}
```

验收要点：

- 两端的 2px 圆角与改前一致；段间 `gap: 2px` 不变；
- 不用 `border-radius: inherit` 一把刷到所有 `span`：中间段会把内角也切掉，段与段
  之间出现圆缺口；
- 不引入新类名（`:first-child` 是伪类），构建期的类名覆盖检查不受影响；
- 落地要一次 DPR 2 的截图对比，只应差在 2px 弧上（≤1/255/通道）。

## 5. trace 前后对比口径

1. 打开右栏 → 行情页，等数据到 ready（否则量到的是骨架）。
2. Performance 面板：CPU throttling **4×**（对应 VS Code release notes 的
   "main thread slowed down four times"）；关掉截图采集。
3. 三个场景，同一会话、同一滚动距离：
   - **a 空转滚动**：脚本驱动 `root.scrollTop += 40`，每 rAF 一次，共 60 帧
     （人手抖动的方差比这大，测不出差值）；
   - **b 拖滚动条**：在滚动条上按下拖到底再拖回（每帧换一整屏内容）；
   - **c 重绘**：清掉行情缓存重拉一次（骨架 → 内容），或切一次榜单 ——
     §4 的改动只该影响这个场景。
4. 看三类计数，不看总时长：
   - `viz` 轨道：`DirectRenderer::DrawRenderPass` 次数/帧；
     `RenderSurfaceReasonCount` 里 `rounded corner` 的条数；
   - `cc` 轨道：`LayerTreeHostImpl::DrawLayers` 的时长；
   - Blink：`Layout` 与 `UpdateLayerTree` 的条数（a/b 场景应 ≈0）。
5. A/B 交替：同一实例里交替「改前 / 改后」各 8 轮，报中位数差与「8/8 同向」。
   单次前后对比不作证据（同机重跑抖动 10%–30%，见 survey §5）。
6. 判据：
   - 成功：场景 **c** 少一个 `rounded corner` surface、少一次 `DrawRenderPass`；
     场景 a/b **不变**；
   - 失败：a/b 也变了 → 说明「滚动不重绘这棵子树」判断错了，本文结论要改。

## 6. 不做

- **不上 GPU 文本渲染**：我们的面是稀疏 UI + 少量 canvas 图表，收益只在大面积、
  密集、每帧全变的文本上；在这两个面上上 WebGPU 是纯负债。
- **不把 §1.1 的静态扫描做成 CI 门禁**：祖先关系不在样式表里，前缀匹配会误报
  （`.card` 与 `.card-head` 常常是兄弟）。要做门禁，判据只能是「新增
  `radius + overflow` 规则必须在 PR 里声明它是叶子还是容器」，不是机器猜。
- 不为这一条改 `styles.ts` 的其余 31 条：它们不在热面上，改了只增加回归面。
