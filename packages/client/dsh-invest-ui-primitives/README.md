<p align="center">
  <img src="./icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-ui-primitives</h1>

<p align="center">
  <img alt="Private workspace package" src="https://img.shields.io/badge/workspace-private-64748b">
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://spdx.org/licenses/MIT.html"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

dsh-invest 插件族共用的**高阶 UI 组件**。只放跨插件、标准化后不该各写一份的交互件；不碰数据、不发请求、不读宿主服务。

| 组件 | 底层 | 用途 |
|---|---|---|
| `TabList` | 自研 WAI-ARIA tablist | 只画页签、面板在页面别处渲染；roving tabindex、方向键/Home/End；首页、行情、资产、策略文档在用 |
| `SwipePager` | 自研手势层 | 整页滑动：轴锁、边缘阻尼、触控板横滑、按当前页高度裁切、跨多页直接落位；首页/行情在用 |
| `TimeField` | 原生 `<input type="time">` | 时刻输入；移动端直接给系统滚轮 |
| `OrderBook` | 自研盘口阶梯 | 表头 + 档位 + 买一/卖一/价差 + 累计深度条；股票/加密由调用方给格式与列 |
| `TradeTape` | 自研逐笔表 | 表头 + 最新在上的逐笔行；行复用 |
| `CodeEditor` | CodeMirror 6 | 受控 Markdown 编辑器：行号、查找、撤销、`Mod-s`；查找面板文案由调用方传入 |
| `useMasonrySpan` | 自研 hook | 8px 自动行 + `ResizeObserver` 实测行跨度；列数与跨列规则仍由页面样式表决定 |
| `QuoteHoverCard` / `ValueHoverChart` | 受控浮卡与曲线 | 自选、资产；外部提供报价、采样点、格式与标签 |

## 选择与所有权

- **DSH 宿主**：普通操作用 `Button`、图标提示用 `Tooltip`，枚举及更多操作用 `Menu`（单选 `selectedId`、独立多选 `selectedIds`），布尔偏好用 `Switch`，阻塞对话用 `Modal`。弹层定位、外点、Esc、焦点恢复不在投资包再写。以 upstream 的 `packages/client/ui-primitives/src/client` 与 `ui-theme/src/styles/design-platform.css` 为准。
- **本包**：只有跨插件的受控展示和手势。普通外部面板用 `TabList`；首页、行情、资产用 `variant="underline"`，13px / 500、等宽数字、2px 指示线、内置焦点环与禁用态。页面可调 `--dsh-invest-ui-tab-inset` / `--dsh-invest-ui-tab-touch-inset`，不复制指示线或 `SwipePager` 轨道。文字用 `--dsw-alias-label-primary/secondary`，交互用 `--dsw-alias-state-business-primary`，骨架用 `--dsw-alias-bg-skeleton`，均有 fallback。不将业务蓝、成功或错误色解释为涨跌。
- **页面**：决定 sticky、容器断点、表格列与空态下一步。数据仍走原 scene / card，重试沿用原订阅；涨跌、符号、空值、币种、精度沿用调用方格式化和 `--dsh-invest-up/down`。普通二级页用共享 sticky `PageHeader`；搜索和执行会话保留工作行内返回键，不叠加页头（me/01、home/09、executor-session/18）。

### 消费面盘点与顺序

| 范围 | 已收敛或复用 | 页面保留 / 后续核对 |
|---|---|---|
| 核心 client | 策略列表与详情共用领域内 `StrategyTableTools`，搜索、状态、日期、列、排序、刷新、导出；文档用 `TabList`，编辑用 `CodeEditor` | 列集、排序逻辑与导出内容归各表。图表文档有中键关闭、菜单和提示，不是普通页签。盘口与逐笔沿用 `OrderBook`、`TradeTape` |
| 首页 / 行情 | 外层直接消费 `SwipePager`，页签映射各自分类；首页骨架与失败重试复用 `CardLoadingState` / `CardErrorState` | 瀑布流跨度与 scene 解析、空数据提示、陈旧数据继续展示归卡片。行情设置仍有自管 portal / Esc，补齐独立包的宿主依赖声明后再迁 `Modal` |
| 资产 / 自选 | 资产切片用共享页签，偏好用宿主菜单和开关，未读到值时不画默认值。自选分组沿用宿主菜单 | 持仓对账、部分失败、账户与策略数量归资产；分组有右键和 Shift+F10，不抹平为普通页签 |
| 日历 / AI | 日历沿用首页注入与日期导航；AI 登录/充值沿用宿主弹层 | 日历日期网格、无事件与搜索无结果分开；模型列表空态与登录态分开 |
| 执行会话 | 标题行触控与记录筛选沿用页面作用域；会话菜单走宿主 | `ViewTabs` 含聊天菜单，`ComposerDock` 保留折叠与票据草稿。无选标能力时保留原生选择器；审批、持仓、下单由原执行链负责 |
| 世界 / 产业链 | 独立应用自有容器和主题映射 | 指标选择器可搜索，图谱画布和证据面板有独立交互，不套命令菜单或通用卡 |

顺序：先统一页签、翻页样式和生命周期，再接资产与策略表、合并首页状态；后续优先处理行情弹窗和其余简单枚举，再逐项检查核心主题 fallback 与独立应用键盘路径。验收以真实菜单、焦点、触控和独立构建为准，而不是替换所有原生按钮。

## 为什么这两件是自研

`TabList` 要给**所有**页签写外部 `aria-controls`（面板在页面别处渲染，不只是选中项）。`SwipePager` 要按当前页高度裁切、支持触控板横滑与跨多页直接落位。两者的契约都不在现成的 headless 组件里，所以手势与 roving tabindex 自己维护。

## 用法

```tsx
import { TabList, TimeField } from 'dsh-invest-ui-primitives';

<TabList
  label="Sections"
  value={tab}
  onValueChange={setTab}
  items={[{ value: 'a', label: 'A' }, { value: 'b', label: 'B', disabled: true }]}
  idOf={(value) => `tab-${value}`}
  panelIdOf={(value) => `panel-${value}`}
/>

<TimeField label="At" value={at} onValueChange={setAt} />
```

可读标签全部由调用方传入（`label`、`previousLabel`、`nextLabel`、`pageLabel`），本包不内置文案。

`CodeEditor` 同样是纯受控件：`value` / `onChange` / `label` / `phrases` 都由调用方给；`onSave` 只接 `Mod-s`，真正落盘仍由调用方决定。Markdown 高亮用轻量词法（标题、强调、链接、列表、围栏），不引完整的 Markdown 解析器。

`useMasonrySpan` 只负责「把卡槽实测高度折算成 8px 网格行数」：消费页自己写
`display: grid; grid-auto-rows: 8px; align-items: start`，把 hook 的返回值写进
`grid-row-end`，再用容器查询决定列数和 `data-span` 的跨列规则。首页发现页与执行
会话的卡片仪表盘都用这套框架。

## 响应式与移动端

- **宽度交给调用方**：本包不按视口宽度分支，列数与宽窄档由消费页的样式表决定。
- **触屏**：`@media (pointer: coarse)` 下页签与时刻控件的高度/触控目标到 40px，输入字号到 16px（避免 iOS 聚焦缩放）。它问的是输入能力，不是宽度。

## 样式

组件首次渲染时通过 `useInsertionEffect` 注入 `UI_PRIMITIVES_CSS`。style id 带内容版本号（`UI_PRIMITIVES_STYLE_ID`）：各消费包独立打包时，旧版先注入的标签不会挡住新组件。同一 Document 内，同版本的独立 bundle 共享标签并按挂载次数释放。手动调用也应配对释放：

```ts
import { ensureUiPrimitivesStyles } from 'dsh-invest-ui-primitives';
const dispose = ensureUiPrimitivesStyles();
// 消费者卸载时调用
dispose();
```

类名统一 `.dsh-invest-ui-*`；主题只读宿主令牌并带 fallback。`OrderBook` 的行以档位（卖1/买1…）为 key：价格变了也原地更新，不重建行、不做入场动画；未变的行不重渲染，数字不闪烁，深度条只做宽度过渡。`TradeTape` 的行以成交 id 复用。`prefers-reduced-motion` 下关掉宽度过渡。

## 验证

```bash
pnpm run check:ui-primitives
```

测试只钉行为与结构（DOM、回调、样式守卫），不钉 jsdom 里的可见性。
