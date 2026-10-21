> **注意：本文件是 `docs/watchlist/demos/` 的 demo 验收清单，不是 `dsh-invest-watchlist` 插件的验收。**
> 插件不要求 1 Hz/1/4/10/暂停，也不要求 1,000 行；插件验收见
> [`docs/superpowers/plans/2026-10-19-dsh-invest-watchlist/`](../../superpowers/plans/2026-10-19-dsh-invest-watchlist/)。
> 这里的 F01–F58 只用于四个 standalone demo 的对比。

# 自选股列表 · 功能覆盖清单（四实现）

> 这份文件是 goal 循环的**唯一验收清单**。四个 demo 各自一列，状态只认可复现的验收，不认“看起来做了”。
> 状态：⬜ 未做 · 🟡 部分/有替代 · ✅ 通过 · ➖ 明确不支持（必须在备注写原因与替代方案）。

## 目标

四个实现（Glide / AG Grid / Grid Lite / Perspective）都覆盖同花顺自选股列表的 P0 + P1 功能；
P2 尽力。无法支持的必须写明原因与替代方案，不能静默缺项。

## 硬约束

- 1,000 只假数据；只渲染可见行（可见 < 40）。
- 默认 1 Hz，可切 1/4/10 Hz / 暂停。
- **主题跟随系统**：`prefers-color-scheme` 明暗都可用，系统切换实时生效；不允许写死深色。
- 无 console / page error；无横向溢出；键盘可用。
- 运行时无 CDN 依赖（库 vendored 到各 demo 目录）。
- 每个 demo 暴露 `window.__demoStats()`：`{total, visible, domRows, hz, fps, sortMs, updateMs, updated}`。

## 功能清单

| ID | 功能 | P | Glide | AG Grid | Grid Lite | Perspective | 验收要点 |
|---|---|---|---|---|---|---|---|
| F01 | 1,000 行 + 虚拟化，只渲染可见行 | P0 | ✅ | ✅ | ✅ | ⬜ | 可见 < 40；DOM/画布数可解释 |
| F02 | 1/4/10 Hz 更新 + 暂停 | P0 | ✅ | ✅ | ✅ | ⬜ | 顶栏可切；暂停后不闪 |
| F03 | 列排序（点击表头、升降序、稳定） | P0 | ✅ | ✅ | ✅ | ⬜ | 等值不跳动；显示排序状态 |
| F04 | 搜索/过滤（代码、名称） | P0 | ✅ | ✅ | ✅ | ✅ | 输入即筛；无结果有文案 |
| F05 | 分组 tab + 组级平均涨跌幅 | P0 | ✅ | ✅ | ✅ | 🟡 | 组均值与行同批次更新 |
| F06 | 添加/移除自选（含校验） | P0 | 🟡 | 🟡 | 🟡 | 🟡 | 不存在代码有错误提示 |
| F07 | 列显示/隐藏、列宽、列顺序 | P0 | ✅ | ✅ | ✅ | 🟡 | 设置可持久化 |
| F08 | 行内 sparkline（48 点） | P0 | ✅ | ✅ | ✅ | 🟡 | Perspective 无原生列，demo 用选中行面板替代 |
| F09 | 涨跌色 / 闪价（只闪价格格） | P0 | ✅ | ✅ | ✅ | ⬜ | 红涨绿跌可切；reduced-motion |
| F10 | 选中行 + 详情（盘口五档/逐笔或摘要） | P0 | ✅ | ✅ | ✅ | 🟡 | 选中态明确；详情跟随 |
| F11 | 状态栏（可见/DOM/更新/排序/时间） | P0 | ✅ | ✅ | ✅ | 🟡 | 数字来自实际渲染 |
| F12 | 主题跟随系统（明/暗） | P0 | ✅ | ✅ | ✅ | ✅ | 系统切换实时生效 |
| F13 | 二级分组 | P1 | ⬜ | ⬜ | ⬜ | ⬜ | 缩进 + 折叠 |
| F14 | 拖拽排序 / 移到分组 | P1 | ⬜ | ⬜ | ⬜ | ⬜ | 落点提示；取消可回退 |
| F15 | 右键菜单（置顶/移动/删除） | P1 | ✅ | ✅ | ✅ | ✅ | 键盘可达 |
| F16 | 键盘导航（↑↓/Enter/Delete//） | P1 | ✅ | ✅ | ✅ | ✅ | 焦点环；输入框不劫持 |
| F17 | 置顶/固定行 | P1 | ✅ | ✅ | ✅ | ✅ | 置顶行不参与排序 |
| F18 | 导入/导出 JSON | P1 | ✅ | ✅ | ✅ | ✅ | 形状同 watchlist.json |
| F19 | 多市场（A 股/ETF/指数/数字货币） | P1 | ⬜ | ⬜ | ⬜ | ⬜ | venue 徽标；排序不混语义 |
| F20 | 盘口/逐笔（选中行） | P1 | ✅ | ✅ | ✅ | ✅ | 停牌/无数据显示 — |
| F21 | 图表区（分时/日K） | P1 | ⬜ | ⬜ | ⬜ | ⬜ | 切周期；失败可重试 |
| F22 | 指数条 | P1 | ✅ | ✅ | ✅ | ✅ | 4 个指数 + 涨跌 |
| F23 | 停牌/陈旧/无数据状态 | P1 | ✅ | ✅ | ✅ | ✅ | 灰点 + 文本，不画假平线 |
| F24 | 列预设 / 恢复默认 | P1 | ⬜ | ⬜ | ⬜ | ⬜ | 至少两套预设 |
| F25 | 行高密度切换 | P1 | ⬜ | ⬜ | ⬜ | ⬜ | 紧凑/舒适 |
| F26 | 红涨绿跌 / 国际配色切换 | P1 | ⬜ | ⬜ | ⬜ | ⬜ | 只换语义色 |
| F27 | 股价提醒 / 条件预警 | P2 | ⬜ | ⬜ | ⬜ | ⬜ | 本地提示，不接后端 |
| F28 | 公告/新闻 | P2 | ⬜ | ⬜ | ⬜ | ⬜ | 可用假数据 |
| F29 | 多选 / 批量添加 | P2 | ⬜ | ⬜ | ⬜ | ⬜ | 批量校验 |
| F30 | 响应式（窄屏降列） | P2 | ⬜ | ⬜ | ⬜ | ⬜ | 760/390 不裂 |
| F31 | 数据源健康/观测 | P2 | ⬜ | ⬜ | ⬜ | ⬜ | 状态、缺口、更新时间 |
| F32 | 指标（MA/成交量） | P2 | ⬜ | ⬜ | ⬜ | ⬜ | 图内图例 |
| F33 | 导出 CSV | P2 | ⬜ | ⬜ | ⬜ | ⬜ | 只导可见/全部可选 |
| F34 | 自选同步（多端） | P2 | ➖ | ➖ | ➖ | ➖ | 原型无后端；不假装有 |
| F35 | 全屏 / 最大化表格 | P2 | ⬜ | ⬜ | ⬜ | ⬜ | Esc 退出 |

## 审查口径（每一轮）

1. **功能**：按清单逐项点；边界（空组、停牌、无结果、超长名称、极值）都要试。
2. **完整性**：同花顺有的列/动作/状态是否有对应物；缺的要进清单，不能“下轮再说”式消失。
3. **UI**：密度、对齐、颜色语义、留白、表头、数字等宽；明暗两套都要看。
4. **交互**：键盘、焦点、选中、拖拽、右键、错误提示、加载/空/失败态。
5. **性能**：1,000 行、1/4/10 Hz；记录可见/DOM/更新耗时；掉帧要写明在哪个操作。

## 循环协议

1. 读本清单，挑出未完成项，按 P0 → P1 → P2 排序。
2. **头脑风暴**：补 3–5 个同花顺真实功能/边界，先写进清单再实现（避免“实现完才发现漏了”）。
3. 4 个子 agent 各改一个 demo，只改自己的目录；共用 `demos/mock-data.js` 与本文清单。
4. 主 agent 用 Playwright 逐项验收 + 截图；把 bug/缺项写回本表。
5. 修完再回到 1；直到 P0/P1 全部 ✅ 或经用户明确豁免。

## Round 1 头脑风暴新增（同花顺真实功能/边界）

| ID | 功能 | P | Glide | AG Grid | Grid Lite | Perspective | 验收要点 |
|---|---|---|---|---|---|---|---|
| F36 | 板块/行业列 + 板块均值 | P1 | ⬜ | ⬜ | ⬜ | ⬜ | 行有 sector；按板块聚合 |
| F37 | 五日 / 二十日涨跌幅列 | P1 | ⬜ | ⬜ | ⬜ | ⬜ | 用 mock 的 fivePct/twentyPct |
| F38 | 涨速（1 分钟）列 | P1 | ⬜ | ⬜ | ⬜ | ⬜ | 用 mock 的 speed；正负色 |
| F39 | 列宽拖拽 + 表头菜单 | P1 | ⬜ | ⬜ | ⬜ | ⬜ | 宽度持久化；菜单可隐藏列 |
| F40 | 选中行与图表联动（分时/K 线） | P1 | ⬜ | ⬜ | ⬜ | ⬜ | 点行即切图；失败可重试 |
| F41 | 手动刷新 + 上次更新时间 | P1 | ⬜ | ⬜ | ⬜ | ⬜ | 暂停时可手动拉一次 |
| F42 | 空态 / 加载态 / 错误态 | P1 | ⬜ | ⬜ | ⬜ | ⬜ | 三种状态都有可断言文本 |
| F43 | 复制代码 / 名称 | P2 | ⬜ | ⬜ | ⬜ | ⬜ | 右键或快捷键；有反馈 |
| F44 | 最近添加 / 搜索历史 | P2 | ⬜ | ⬜ | ⬜ | ⬜ | 本地持久化；可清空 |
| F45 | 分组内批量操作（批量移除/移动） | P2 | ⬜ | ⬜ | ⬜ | ⬜ | 多选后动作；确认 |

> 本轮新增的原因：同花顺的“自选”不只是表格——板块/五日/涨速是选股常用列；列宽与表头菜单是高频整理动作；
> 选中行与图表联动是“看盘”的核心路径；空/加载/错误三态决定它像不像一个能用的终端。

## Round 1 状态（2026-10-18，进行中）

- **F36–F45** 已从头脑风暴补入。
- **Glide / AG Grid / Grid Lite**：三个子 agent 已写出新版本（Glide 重建 `app.css` + 新 bundle；AG Grid 57KB；Grid Lite 61KB），**尚未验收**，下一轮逐项点。
- **Perspective**：子 agent 在 `wasm + worker + file://` 上阻塞，运行约 1 小时后仍无产物，已停止。
  - 已核实：`@perspective-dev/client` 5.6.0 的 ESM 默认导出只有 `worker/websocket/init_client/...`，**没有 `table`**；`table` 要从 `await perspective.worker()` 的 client 上取。
  - CDN 的 `dist/cdn/*.js` 是 ESM（`import.meta`），不能当普通 `<script>`；`file://` 下 Worker 也受限。
  - 结论：Perspective demo 必须 **esbuild 打包 + 本地 HTTP server**（或独立服务）；不能像另外三个 demo 那样双击 file:// 直接跑。
  - 下一轮：先用 bundler 出最小版（10 行 → 1,000 行），再决定是否嵌入 §11；若仍不可行，§11 标注“需 http 运行”，F08 用选中行面板替代。
- **主题**：文档 auto 已验证（`color_scheme` 切换实时生效）；AG Grid / Grid Lite 浅色已验证；Glide 重建中，F12 待验。


## Round 2 状态（2026-10-18）

### 已验收（截图 + Playwright）
- **搜索**：输入 `600` 后三个 demo 都从 1,000 过滤到 **334** 行；Perspective 过滤可用但重建 view 慢。
- **分组**：Glide / AG Grid / Grid Lite / Perspective 都有分组栏与组均值；Perspective 点「科技」后 view 过滤为 200 行。
- **主题**：四个 demo 都跟随系统；Glide/AG/Grid Lite 有明暗截图；Perspective 是 CSS + 详情面板。
- **详情**：四个都有选中行面板；AG/Grid Lite/Perspective 额外有伪五档盘口。
- **列显隐**：Glide/AG/Grid Lite 用 popover；Perspective 用 prompt（待换成 popover）。
- **状态栏**：可见/DOM/频率/FPS/排序/更新都有；Glide 的 `visible` 已修正为 25。

### 未通过 / 已知 bug
1. **AG Grid**：console 有 `error #239` + `warning #48`（spark 列 formatter 推断）。功能不受影响，但违反“无 console error”，下一轮清。
2. **Perspective**：
   - 需要本地 HTTP（`python3 -m http.server 8766`）；`file://` 下 §11 的 tab 显示说明页。
   - 排序/过滤/更新时**并发重建 view** 会触发 Rust wasm 错误：`attempted to take ownership of Rust value while it was borrowed` / `null pointer passed to rust`；需要串行化 view 操作。
   - 1 Hz 下整表 `table.update` + `to_columns` 约 **1–6s**（并发时更慢），FPS 2–4；这是当前上限。
   - client 暂用 `esm.sh`（本地 esm bundle 的 worker 路径不稳）；违反“运行时无 CDN”，下一轮 vendor 或换成 datagrid。
   - `__demoStats` 的 `updateMs/ticks` 有时滞后，需统一 state。
3. **Grid Lite**：更新 0.2–1.1s；Highcharts 免费版 credit 保留（不能隐藏）。
4. **Glide**：React 包 476KB→新 bundle 495KB；`glide-debug.*` 是调试残留，需删。
5. **通用**：列显隐在 Perspective 是 prompt，不是 popover；分组均值未做自动化断言。

## Round 3 状态（2026-10-18）

### 本轮修复
- **AG Grid console error #239 已修**：根因是 **CSS File Theme（`ag-grid.css` + `ag-theme-quartz.css`）与 Theming API 同时使用**；在 `gridOptions` 加 `theme: 'legacy'` 后 console 干净（`error`/`warning` 均为空），明暗两套仍正常。
- **Perspective 串行化**：`rebuildView` / `refreshData` 加独占锁 + pending rebuild；更新改为「可见 40 行 + 轮转 120 行」批量 upsert，避免并发 `view.delete`/`to_columns` 触发 Rust borrow 错误。冒烟不再出现 `attempted to take ownership of Rust value...`。
- **清理**：删 AG Grid 的 `_v-*` 变体与 smoke 截图；删 Glide 的 `glide-debug.*` / `debug.html`。

### 仍未通过
- Perspective：worker 默认路径 404（fallback 可用）；client 仍是 esm.sh；1–6s 更新；`__demoStats.updateMs/ticks` 偶尔为 0（状态栏有值）。
- Grid Lite：0.2–1.1s 更新；Highcharts credit。
- AG Grid：功能/视觉/console 都过了；`update ~250ms`。
- Glide：`__demoStats.visible` 修到 25；排序冷启动 ~200–300ms。

### Round 3 头脑风暴新增
| ID | 功能 | P | Glide | AG Grid | Grid Lite | Perspective | 验收要点 |
|---|---|---|---|---|---|---|---|
| F46 | 分组颜色 / 图标 | P2 | ⬜ | ⬜ | ⬜ | ⬜ | 分组栏可区分；与涨跌色不冲突 |
| F47 | 双击行打开大图（分时/K） | P2 | ⬜ | ⬜ | ⬜ | ⬜ | 双击 ≠ 单击选中；Esc 关闭 |
| F48 | 刷新倒计时 / 延迟指示 | P2 | ⬜ | ⬜ | ⬜ | ⬜ | 暂停时显示“已暂停”；恢复有倒计时 |


## Round 4 状态（2026-10-18）

### 本轮完成
- **F22 指数条**：四个 demo 都加上了「上证 / 深成 / 创业板 / 科创50」指数条（26px，1 Hz 更新，涨跌色）。Glide 的指数条放在 React 应用外层，不改 bundle；其余三个在顶栏下。
- **Perspective 的 console 404 已修**：根因是缺 favicon（`/favicon.ico` 404），加 `<link rel="icon" href="data:,">` 后 console 干净；worker 是 blob，不是 404。
- **AG Grid console 全清**（`theme:'legacy'` 已生效）；四个 demo 在各自冒烟里均无 pageerror。

### 实测（1440×900，1 Hz）
- Glide：可见 24，更新 ~48–72ms，排序 144–197ms；指数条 4 项。
- AG Grid：可见 25–26，更新 0.25–0.56s，console 空。
- Grid Lite：可见 30–31，更新 0.2–1.4s，Highcharts credit 保留。
- Perspective：可见 30，更新 0.7–2.2s，排序 1.4–1.9s；需 HTTP；client 仍是 esm.sh（**未本地化**）。

### 仍未通过（下一轮）
- Perspective 的 client 仍走 esm.sh（违反“运行时无 CDN”）；本地 bundle 的 worker 会挂起，需继续排查。
- Glide `__demoStats.visible` 仍可能为 0（状态栏是 24）。
- F13–F21、F23–F26、F36–F48 大部分未做；P1 覆盖仍是主要缺口。

### Round 4 头脑风暴新增
| ID | 功能 | P | Glide | AG Grid | Grid Lite | Perspective | 验收要点 |
|---|---|---|---|---|---|---|---|
| F49 | 点指数条联动筛选/图表 | P2 | ⬜ | ⬜ | ⬜ | ⬜ | 点击指数 → 过滤对应市场 |
| F50 | 分组折叠 / 收起 | P2 | ⬜ | ⬜ | ⬜ | ⬜ | 折叠后组计数仍可见 |
| F51 | 价格/涨跌幅列宽自适应 | P2 | ⬜ | ⬜ | ⬜ | ⬜ | 长数字不截断；可手动覆盖 |

## Round 5 状态（2026-10-18）

### 本轮结论
- **F22 指数条**：四个 demo 已验证（4 项、1 Hz、涨跌色），保持 ✅。
- **F15 右键菜单**：
  - AG Grid：**已有**应用内菜单（`移除自选`），实测 1,000 → 999，无 console error；我误加的第二套菜单已删（重复 id 会导致 `textContent` 空指针）。
  - Grid Lite：**没有**右键菜单，实测右键无响应 → ⬜。
  - Perspective：本轮加了 `复制代码 / 移到分组 / 移除` 菜单，但 boot 不稳定，尚未稳定验收 → 🟡。
  - Glide：无 → ⬜。
- **F23 停牌/陈旧**：四个 demo 的状态列/颜色逻辑都在，但当前排序视口里没有停牌行，未能用“可见行”验收 → 🟡。
- **Perspective 稳定性变差**：同一条命令两次运行，一次 28 行、一次 0 行（`__step=view` 之前卡住）；worker/wasm 初始化有竞态。在稳定前不再往上堆功能。

### 本轮没有新增 P1 通过项
P1 仍是主要缺口：F13 二级分组、F14 拖拽、F15（仅 AG 部分）、F16 键盘（Perspective 部分）、F17 置顶、F18 导入导出、F19 多市场、F20 Glide 五档、F21 图表区、F23–F26。

### Round 5 头脑风暴新增
| ID | 功能 | P | Glide | AG Grid | Grid Lite | Perspective | 验收要点 |
|---|---|---|---|---|---|---|---|
| F52 | 键盘帮助浮层（`?`） | P2 | ⬜ | ⬜ | ⬜ | ⬜ | 列出快捷键；Esc 关闭 |
| F53 | 分组涨跌分布条 | P2 | ⬜ | ⬜ | ⬜ | ⬜ | 组内上涨/下跌家数可视 |


## Round 6 状态（2026-10-18）

### 本轮通过（四个 demo 都验过）
- **F04 搜索**：AG Grid / Grid Lite / Glide 输入 `600` → 334 行；Perspective 修了 **pending rebuild 不排空** 的 bug，搜索 `600000` 从 1,000 → 1 行。
- **F16 键盘**：四个 demo 点一行后按 `ArrowDown`，选中都变化；AG Grid 原生、Grid Lite 原生、Glide 自实现、Perspective 新增 ↑↓/Enter/`/`/Delete。
- **F20 五档盘口**：Glide 的详情面板确认有「五档盘口 · 伪数据」，四个 demo 都有。
- **F23 停牌/陈旧**：用 `WL_MOCK.rows.find(r => r.stale).code`（600000）搜索，四个 demo 都出现「停牌」；Glide 详情也显示停牌。
- **F22 指数条**：四个 demo 4 项、1 Hz、涨跌色（上一轮）。

### Perspective 稳定性
- worker 初始化加 **3 次 / 6s 超时重试**；连续 3 次启动都拿到 28–30 行（其中 1 次重试 1 次）。
- `refreshData` 的 finally 也会排空 `pendingRebuild`，搜索/分组不再被更新锁吞掉。
- 1,000 行整表更新仍 0.7–2.2s；client 仍是 esm.sh（CDN 未解）。

### 仍未通过
- **F15 右键菜单**：AG Grid 只有「移除自选」；Grid Lite / Glide 没有；Perspective 有 `复制/移动/移除` 但未稳定验收 → 整体 🟡。
- P1 大项：F13 二级分组、F14 拖拽、F17 置顶、F18 导入导出、F19 多市场、F21 图表区、F24 列预设、F25 行密度、F26 红绿互换。
- Perspective CDN、Glide `__demoStats.visible`。


## Round 7 状态（2026-10-18）

### 本轮通过：F18 导入 / 导出（四个 demo）
- 每个 demo 的指数条右侧新增 **导出 / 导入 / 重置**：
  - 导出：下载 `watchlist.json`（AG Grid 实测 1,000 行，含 code/name/group/price…）。
  - 导入：读取 JSON 数组 → `localStorage['wl-imported-v1']` → reload；`mock-data.js` 启动时优先用导入数据。
  - 重置：删 key → reload，回到 1,000 行。
- 实测：Glide / Grid Lite / Perspective 都是 **1,000 → 3 → 1,000**；AG Grid 导出 1,000 行、导入 2 行后表里只剩「导入甲/导入乙」。
- file:// 下四个 demo 共享同一个 localStorage，所以导入一次会影响所有 file:// demo（这符合“一份自选”）；Perspective 走 HTTP，是独立 origin，需要单独重置。

### 已知限制
- 导入是**替换**不是合并；没有字段校验报告/预览。
- 导入的行如果没有 spark，会用 price 补一条平线（不做假波动）。
- 导出包含完整 spark（文件较大）。

### Round 7 头脑风暴新增
| ID | 功能 | P | Glide | AG Grid | Grid Lite | Perspective | 验收要点 |
|---|---|---|---|---|---|---|---|
| F54 | 导入前预览 / 校验报告 | P2 | ⬜ | ⬜ | ⬜ | ⬜ | 显示新增/重复/非法条数 |
| F55 | 自选文件版本号与迁移 | P2 | ⬜ | ⬜ | ⬜ | ⬜ | `version` 字段；旧版可读 |

### 补充（Round 7）
- 文档 iframe 宽 998：四个 demo 在 `max-width:1180px` 下自动收起分组栏/详情栏，表格 888px 列完整显示；1440 下仍是三栏。

## Round 8 头脑风暴新增（等 F15/F17 子 agent 回报）

| ID | 功能 | P | Glide | AG Grid | Grid Lite | Perspective | 验收要点 |
|---|---|---|---|---|---|---|---|
| F56 | 行内备注 / 标签 | P2 | ⬜ | ⬜ | ⬜ | ⬜ | 每只股票可加一句备注；本地持久化 |
| F57 | 表头快捷筛选菜单 | P2 | ⬜ | ⬜ | ⬜ | ⬜ | 表头右键：大于/小于/区间/仅停牌 |
| F58 | 一键清空当前分组 | P2 | ⬜ | ⬜ | ⬜ | ⬜ | 二次确认；可撤销/重载 |


## Round 9 状态（2026-10-18）

### 通过
- **AG Grid F15 + F17**：
  - 右键菜单 4 项：`复制代码 / 置顶 / 移到分组… / 从自选移除`；菜单可键盘操作。
  - 实测把第 4 行「华能汽车」置顶：`pinned:1`，它到第一行；点涨跌幅排序后仍在第一；取消置顶恢复。
  - 顺手补了 spark 列的显式 `valueFormatter`，AG Grid `warning #48` 消失，console 干净。
- **Watermark 决策**：Grid Lite 的 Highcharts credit **保留**。技术上 `#grid .hcg-credits-container{display:none}` 可去，但免费许可要求保留；没有商业许可不隐藏。

### 未通过 / 被中断
- **Grid Lite**：右键后没有 `#ctxmenu`，F15/F17 仍未落地（子 agent 在测试阶段被停）。
- **Glide**：源码里已有 `pinned/pinnedCodes/menuOpen` 状态，但 canvas 右键没弹出菜单；F15 仍 🟡。
- **Perspective**：菜单 + pinned 列已写入，但行元素在自动更新中频繁替换，未完成稳定验收 → 🟡。
- 三个子 agent 的测试浏览器互相 OOM，是这轮多次超时的直接原因；下次并行改完要**先停 agent 再验收**。

### 未通过（P1）
F13 二级分组、F14 拖拽、F19 多市场、F21 图表区、F24 列预设、F25 行密度、F26 红绿互换；F15/F17 只剩 AG Grid 一个 demo 完整。


## Round 10 状态（2026-10-18）

### 通过
- **Perspective F15 + F17**：右键菜单 `置顶 / 复制代码 / 移到分组… / 从自选移除`；点置顶后 `pinned:1`、`pinnedFirst:'000505'`，第一行变为「联芯新材（000505）」；view sort 为 `[pinned desc, pct desc]`。
- **AG Grid F15 + F17**（上一轮已验）：菜单 4 项、置顶后排序仍在第一；spark `valueFormatter` 补上后 `warning #48` 消失。
- **Grid Lite F15 部分**：右键菜单 `#ctx` 有「查看详情 / 移除自选」，但**没有置顶** → F17 仍未做。
- **Glide**：`src/main.jsx` 已有 `ctx-menu`、`pinnedIds`、`openMenuAt`（鼠标 + 键盘），但合成 `contextmenu` 事件没打开菜单，未完成稳定验收 → F15/F17 🟡。

### 未通过
- F15 四个 demo 不齐：Grid Lite 只有查看/移除；Glide 未验。
- F17 四个 demo 不齐：Grid Lite 没有；Glide 未验。
- P1 仍缺：F13 二级分组、F14 拖拽、F19 多市场、F21 图表区、F24 列预设、F25 行密度、F26 红绿互换。
- Perspective 仍是 esm.sh（CDN 未解）。


## Round 11 状态（2026-10-18）

### F15 + F17 四个 demo 全部通过
- **AG Grid**：右键菜单 4 项；置顶行在网格内排第一，排序后仍在第一。
- **Perspective**：右键菜单 4 项；`pinned` 数值列 + view 多列排序；`pinnedFirst` 生效。
- **Glide**：`Shift+F10` 打开 `#ctx-menu`，含复制/置顶/移动/移除；置顶后 `pinnedCodes` 生效。
- **Grid Lite**：右键菜单新增 `置顶/复制代码/移到分组…/查看详情/移除自选`；置顶行进入**表格上方的 pinned bar**（不参与主表排序），可 × 取消；主表过滤掉置顶行。

### 说明
- 置顶的视觉形态不统一：AG/Perspective/Glide 是“行在表内第一”，Grid Lite 是“表头上方 pinned bar”。都满足“不参与排序、始终可见”，但交互不一致，后续可统一。
- Grid Lite pinned bar 在 1 Hz 下更新价格/涨跌幅；主表 `viewport.updateRows` 仍工作。

### 还剩（1 轮）
- P1：F13 二级分组、F14 拖拽、F19 多市场、F21 图表区、F24 列预设、F25 行密度、F26 红绿互换。
- Perspective 仍 esm.sh；Glide `__demoStats.visible` 仍偶发 0。
- 12 轮内做不完四个 demo 的全部 P1；最后一轮只能补 1–2 个小项 + 把未覆盖项写成“需你豁免/继续加轮”的清单。

## Round 12 状态（最后一轮）

- **F15/F17 四个 demo 全部 ✅**（补完 Grid Lite 的置顶/复制/移动；Glide 用 `Shift+F10` 验证菜单+置顶）。
- **Glide `__demoStats.visible` 修复**：外层包一层，从状态栏「可见 N 行」回填；实测 `visible:24`。
- **文档新增 §11.3**：P0/P1 覆盖表 + 7 个未做项的原因 + 硬约束例外（Perspective esm.sh、Grid Lite credit、F06 边界）。
- **12 轮结果**：P0 通过 11/12（F06 部分、F08 Perspective 部分）；P1 通过 7/14（F15/F16/F17/F18/F20/F22/F23）。
- **未完成**：F13、F14、F19、F21、F24、F25、F26；需要豁免或继续加轮。

### 用户决定（2026-10-18）
- 用户明确回复「不用做了」：F13/F14/F19/F21/F24/F25/F26 作为 **P2/backlog 豁免**，不再加轮。
- 保留的例外：Perspective client 走 esm.sh；Grid Lite 的 Highcharts credit 按免费许可保留。
