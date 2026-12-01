# popover 与宿主 Menu 的取舍

> 结论先行：这个仓库里"出浮层"的地方不少，但**大多数不是菜单**。真正该由宿主
> `Menu` 承接的是三个真菜单：本轮落地策略「更多」与行内「选择分组」，工作区菜单
> 单列一步（§5）。导航速切、布局面板、列设置、服务商选择器都保留自己的形态。
> 判据不是"能不能塞进 Menu"，而是**语义、锚点方向和键盘/关闭契约**。

## 1 · 判据

宿主 `Menu`（`references/deepseek-harness/packages/client/ui-primitives/src/client/Menu.tsx`）
是一个**带锚点的菜单**，不是通用 popover。它一次给出：

- `role="menu"` / `role="menuitem"` 的行语义，以及方向键巡游、Tab settles、Esc/Shift+Tab
  关闭并把焦点还给触发器；
- 外部 pointerdown / 另一个 `aria-haspopup` 触发器 / iframe blur 的关闭；
- 锚定：`side` 只有 `bottom`（默认）/ `top` / `right`，`align` 只有 `start` / `end`；
  `portal` 时用 CSS anchor 定位，并带视口边缘的 fallback；
- `children` 可以放组件行（`MenuItemButton`），`footer` 可以钉在滚动区下方。

因此"应该换"要同时满足：

1. 内容**是一组可选择的动作/选项**，而不是网格、开关、输入框组成的面板；
2. 需要菜单的键盘/关闭/焦点契约，或当前手写实现缺了其中一条；
3. 期望的锚点方向落在 `bottom|top|right × start|end` 里；
4. 不需要在菜单里做居中对齐、内联文本编辑这类菜单不该承载的事。

第 4 条是硬伤：宿主 `Menu` 只对齐锚点的左缘或右缘，**没有"在锚点上方居中"** 这个档位；
`role="menu"` 里塞复选框/开关/网格也不是菜单该有的语义。

## 2 · 版本地板（决定"能不能用"）

核心包的 peer 仍是 `@deepseek-ai/dsh-client-ui-primitives >=0.2.0-rc.2`。当前运行时的
`Menu` 能力与本地类型面并不同步：

| 能力 | 0.2.0-rc.2（核心 peer 地板） | 0.2.2-rc.1+ | 0.2.3 |
|---|---|---|---|
| `portal` / `getAnchorRect` / `children` / `footer` / `selectedId` / `align` / `side: bottom\|top` | 有 | 有 | 有 |
| `anchorRef` / `anchorPoint` / `contextual` / `returnFocus` / `side: right` | 无 | 有 | 有 |
| `search` / `maxVisibleRows` | 无 | 无 | 有 |

实测：e2e 用的 DSH `0.2.2-rc.3` 前端壳里 `Menu` 有 `side-right` 的 CSS 与 `anchorPoint`，
但**没有** `skipAutoFocusOnTouch` / `maxVisibleRows`（即没有 0.2.3 的 `search`）。
自选包已把 peer 提到 `>=0.2.2-rc.1`，核心还没有；**核心若在运行期用上 0.2.2 才有的
props，就必须把核心 peer 抬高**，而 peer 不满足的后果是整份 bundle 被宿主播默跳过
（见 `COMPATIBILITY.md` §1）。所以核心侧的迁移只用 `0.2.0-rc.2` 就有的面。

## 3 · 清单

| # | 位置 | 内容 | 锚点方向 | 现在怎么关 | 判定 |
|---|---|---|---|---|---|
| 1 | `invest-nav.tsx` + `chart-quick-switch.tsx` | 图表速切：标题/计数/关闭/加载/错误/重试 + 图行 | 竖栏 → 按钮右侧；底栏 → 按钮上方**居中** | 自写：hover 宽限、outside、Esc 还焦、滚动/尺寸跟随 | **保留**（dialog，不是菜单） |
| 2 | `charts-menu.tsx` | 工作区菜单：搜索 + 打开的 tab + 新建/复制/改名/全部/导入/探索 | 标签条按钮下方、左对齐 | 自写 outside/Esc、`/` 聚焦搜索；无焦点归还 | **可以换 Menu**（菜单语义，见 §5） |
| 3 | `layout-dialog.tsx` | 布局：预设缩略图网格 + 4×4 自定义格 + 同步开关 + 清空/应用 | Vela 顶栏布局按钮下方；窄档退回面板右上 | 自写 outside/Esc | **保留**（控制面板） |
| 4 | `watchlist-surface.tsx` 列设置 | 复选框 + 列宽输入 + 上/下移 | 按钮下方、右对齐 | `useDismiss`（outside/Esc/还焦） | **保留**（表单） |
| 5 | `strategy-list.tsx` / `strategy-detail.tsx` 列设置 | 同上 | 按钮下方、右对齐 | `useDismiss` | **保留**（表单） |
| 6 | `strategy-list.tsx` / `strategy-detail.tsx`「更多」 | 一项动作（进工作区管理） | 按钮下方、右对齐 | 已换宿主 `Menu`（Esc/outside/焦点归还） | **已换 Menu** |
| 7 | `symbol-search-panel.tsx` 行内「选择分组」 | 分组菜单项 | 按钮下方、右对齐 | 已换宿主 `Menu`：portal 出滚动区、Esc/outside | **已换 Menu** |
| 8 | `provider-picker.tsx` | 可搜索、分组、双行项的单选列表 | 下方；空间不够向上翻；宽度 ≥320 并夹进视口 | 自写 outside + `useModalLayer`（Esc） | **保留**（listbox，不是 menu） |
| 9 | 已用宿主 `Menu` 的站点 | 自选行菜单/更多/筛选/行模式/分组新建/分享、交易面包屑、图表 tab 右键、首页卡片、场景选择、执行会话各菜单 | — | 宿主 | 不动 |

模态（`Modal` / `useModalLayer`）与 Vela 自己的菜单不在这次范围内。

## 4 · 锚点方向：实测

2026-12-02 用临时 e2e 故事在隔离 DSH（`0.2.2-rc.3`，视口 1440×900）里逐项量了
触发器与卡片，并打开了本次 `artifacts/e2e/results-*/charts-98-popover-audit-*/` 下的
PNG。数值是 `getBoundingClientRect()` 的四舍五入。

| 浮层 | 触发器 | 卡片 | 方向结论 |
|---|---|---|---|
| 标签「布局菜单」 | x 805–851 / y 51–83 | x 803–1139 / y 80–379 | **上缘压住触发器 3px**（`top: 42px` 按页面而不是表头算）；左缘基本贴齐 |
| 布局面板 | x 1360–1392 / y 92–122 | x 1184–1430 / y 124–718 | 纵向在按钮下 2px；横向被钉在**面板右缘**（右 1430），不是按钮；入口是顶栏「更多」时按钮会消失，属可接受的退化 |
| 导航速切（底栏） | x 895–981 / y 839–887 | x 801–1121 / y 745–831 | 在按钮上方 8px；因夹在面板内，中心比按钮偏右 23px |
| 导航速切（竖栏） | x 13–65 / y 331–383 | x 73–393 / y 331–417 | 在按钮右侧 8px，上缘对齐 —— 与 `side='right'` 的方向一致 |
| 策略「更多」（迁移后） | x 1387–1415 / y 111–139 | x 1254–1415 / y 143–185 | 右缘贴齐、下 4px，宿主 `Menu` 的 `align='end'` 正确 |
| 自选列设置 | x 1308–1336 / y 75–103 | x 1102–1336 / y 107–461 | 右缘贴齐、下 4px；高度到 461（340 上限内滚动） |

标签菜单那 3px 就是"锚点方向"的实锤：手写 `top: 42px` 不知道表头多高，换主题/字号
或响应式折行后只会更偏。宿主 `Menu` 的 `side='bottom'` 是 `anchor(bottom) + 4px`，
不依赖任何写死的数。这一项值得单独迁移（§5）。

390px 那一档另测了右对齐面板是否越出视口：触发器 x 258–286，卡片 x 52–286，
**没有越界**（列设置面板 234px 宽，右缘贴触发器，左缘还有 52px 余量）。

## 5 · 为什么第 2 项"可以换"但单独做

`charts-menu` 的打开/关闭/搜索/行渲染都是菜单行为，且现在锚在面板左上角
（`styles.ts` 的 `top: 42px; left: 10px`）而不是触发按钮上；换成宿主 `Menu` 能拿到
`portal`（不再被面板裁）、方向键巡游与关闭还焦。它要额外处理的只有两件事：

- 搜索框：0.2.2 的 `Menu` 没有 `search` prop，只能像 `trading-header` 那样作为
  `children` 里的普通输入框（`/` 快捷键自行保留）；
- 内联改名：`MenuItemButton` 之外再挂一个输入框行，键盘巡游会把它当普通按钮之外
  的焦点停靠点 —— 能工作，但"在菜单里改名"本身就不如"改名去详情/对话框"。

它需要把触发器 ref 传进 `ChartTabsPage`（或用 `getAnchorRect` 量按钮），并同步
改 `e2e/charts` 与 `charts-menu` 的断言。**这是独立的一步，不跟第 6/7 项混在一个改动里。**

## 6 · 要做的两个迁移

### 6.1 策略『更多』

`strategy-list.tsx` / `strategy-detail.tsx` 的 `.dsh-invest-strategy-more-panel` 是
一个只有一项的 `role="menu"`，自己 `position: absolute`、靠 `useDismiss` 关。换成
`<Menu open anchor={触发器} align="end" items={[{ id: 'manage', label, icon }]} />`：

- 方向不变（下方、右对齐）；
- 拿到宿主的 Esc/outside/焦点归还；
- `portal` 后不再被外层 `overflow` 裁。

### 6.2 行内『选择分组』

`symbol-search-panel.tsx` 的 `.dsh-invest-watchlist-add-save-groups` 是一个**没有任何
关闭路径**的 `role="menu"`：它挂在可滚动的结果行里、向下绝对定位，行靠近列表底部时
会被 `overflow: auto` 裁掉，点外面也不会关。换成 `Menu` + `portal` + `align="end"`：

- 菜单项与分组数据一一对应；
- Esc/outside 关闭、焦点回到 `add-row-save-menu`；
- portal 出滚动区，不再被裁。

两项都只用 `0.2.0-rc.2` 就有的 `Menu` props，核心 peer 不动。

## 7 · 落地与验证

本次落地的是 §6 的两项（策略「更多」、行内「选择分组」）。两项都只用 `0.2.0-rc.2`
就有的 `Menu` props，核心 peer 不动；`charts-menu` 与其余"保留"项不动。

- 单元：`strategy-list.spec.tsx` / `strategy-detail.spec.tsx` 62 条通过。宿主 `Menu` 替身
  补上了 Esc/点外面关闭与焦点归还（这正是迁移依赖的契约）。`trading-workspace-page.spec.tsx`
  另有 2 条失败（live launcher 的 POST、向导/settings 的 DOM 移除），**在未改动的
  HEAD 上同样失败**（用只 stash 本次改动的办法复核过），与本迁移无关。
- e2e：临时故事在隔离 DSH 里打开标签菜单、布局、导航速切（底栏/竖栏）、策略「更多」、
  自选列设置（1440 与 390），量了 §4 的矩形并截了图；本次 `results-*` 下的 PNG 已逐张
  打开核对方向、遮挡与视口内。临时故事用完删除，不进 README/CI。
- 行内「选择分组」没有真实页面截图：它的入口是图表 K 线覆盖层的选标的请求
  （`extensions.ts` 的 `openPicker`），临时故事点顶栏 ticker 时落到的是 Vela 自己的
  picker（`.vela-sp-*`），没有进入核心面板。这一项只过了 typecheck / build；它与
  策略「更多」用的是同一套宿主 Menu 与同一方向（下方、右对齐），但**截图证据缺一张**，
  下一轮补。

## 8 · 后续（未做）

- **`charts-menu` 换 `Menu`**：需要把标签条触发器的 ref 传进菜单（或用
  `getAnchorRect` 量按钮），把搜索框挂成 `children`，并重写 `charts/menu.spec.tsx`
  与 `e2e/charts` 的选择器。它修的正是 §4 里那 3px 重叠。
- 布局面板横向钉在面板右缘：入口在「更多」里时这是可接受的退化；入口是可见按钮
  时，`chart-page.tsx` 的 `document.querySelector('button.vela-widget-action-left')`
  量到的未必是刚点的那个按钮。要修就改成由 action 把触发按钮 rect 传进来。
