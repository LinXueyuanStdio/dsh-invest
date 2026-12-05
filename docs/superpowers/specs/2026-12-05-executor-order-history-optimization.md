# Executor 订单历史页优化

Status: implemented (2026-12-05)

## 背景

订单历史 / 成交历史共用 `RecordsView`。调研时确认了这些问题：

- 账户作用域接的是 `SessionUiState.selectedAccountIds`，但它只在建状态时初始化，
  `toggle-account` / `select-all-accounts` 已没有 UI 派发；dock 现在用的是
  `orderAccountIds`。记录页实际从不按账户收窄。
- 空态文案让用户「换账户或切换执行器」，但执行器选择按契约不影响记录页。
- provider 注册的完整委托回单在历史页有 150px 高；多账户同 venue 时看不出账户，
  通用行还会把 `paper:…:binance-spot` 这类内部 id 直接写进 detail。
- 投影里的十进制字符串直接上屏，价格会出现 `44483.225000000006`。
- 没有按天分组、筛选头会滚走、没有单号/标的搜索；筛选菜单子项是普通 button，
  宿主 `Menu` 只遍历 `button[role="menuitem"]`，方向键与回焦不生效。
- 20 页窗口、240px 预加载、撑不满自动补页、滚到底追加到「已加载全部」是契约；
  e2e 与 AGENTS 都钉住这套顺序与窗口。

## 决定

1. **历史行用紧凑两行卡**。`OrderCardUiProps` 新增可选 `variant: 'dock' | 'history'`；
   `OrderCardFrame` 在 `history` 下只画：身份/方向/状态 + 数量@价格、成交进度、
   名义金额、时间、账户、单号。dock 与审批线程仍用完整委托回单；历史页只读，
   紧凑卡不画撤单。类型、模式、只减仓、杠杆、交易所单号进展开详情。
2. **展开详情 + 复制单号**。行是 `role="button"`（Enter/Space 可切换），详情列出
   账户/执行器/模式/标的/方向/数量/价格/成交/名义金额/单号/时间；成交另有来源/
   手续费/关联委托/成交号。复制走 `navigator.clipboard`，失败静默；成功后按钮
   短暂变成「已复制」。
3. **搜索**。`RecordFilters.query` 匹配 `clientOrderId` / `venueOrderId` / `instrument`
   （成交为 `fillId` / `orderId` / `instrument`），不区分大小写；候选值仍取账户
   作用域内的全部记录。
4. **日期分组**。按本地日期键分组，组头是「今天 / 昨天 / YYYY-MM-DD」+ 组内
   已加载笔数；没有时间的记录落在末尾「时间未知」。日期过滤器与分组用同一套
   本地日期，不把未知时间混进某一天。
5. **吸顶筛选头**。`sticky top:0`，负 margin 抵消 pane 顶部内边距，`::before`
   补一块同色背景；日期组头不吸顶，避免手机上把可视区压得太小。
6. **账户范围接 dock**。记录页的 `visibleAccountIds` 改接 `ui.orderAccountIds`
   （「挂单」页的账户条）：`undefined` = 全部，`[]` = 一条都不留。头部在范围
   不是全量时显示「账户范围 n/m」。空态区分「还没有记录 / 账户范围外 / 筛选
   无匹配」三种，并给对应下一步。
7. **数字只做展示格式化**。新增 `formatNumberText`（最多 8 位小数 + 千分位），
   不改变任何提交值；完整原始值仍在 `title` 与展开详情里。
8. **菜单键盘语义**。筛选子项加 `role="menuitem"`，宿主 `Menu` 的键盘遍历、
   选择后回焦因此生效；`data-filter-option` 等 e2e 钩子保持不变。
9. **窗口重置不等一帧**。切 tab / 改筛选 / 改账户的窗口重置放进 layout effect，
   避免换筛选后先画出整份结果；筛选候选值用 memo 计算，并按状态生命周期 /
   方向 / 来源 / 执行器声明顺序稳定排序。

## 不变量

- 20/页、距底 240px 预加载、撑不满自动补页、滚到底追加到「已加载全部」；
  切 tab / 改筛选 / 改账户回第一页顶部。
- `data-records`、`data-page-size`、`data-record-row`、`data-record-id`、
  `data-record-count`、`data-record-progress`、`data-record-more`、
  `data-load-more`、`data-record-end`、`data-filter`、`data-filter-option`、
  `data-filter-active`、`data-filter-clear` 保持；e2e 17 的选择器仍能点。
- 文案只走 `t()`，两份字典同步；组件里不写中文。
- CSS 顶层选择器以 `.dsh-invest-executor-session` 开头，响应式只用 `@container`。
- 订单卡的 provider 边界不变：provider 仍只注册 `OrderCard`，`variant` 通过
  `{...props}` 透传到 `OrderCardFrame`；没有注册的 provider 回退通用紧凑行。

## 验证

- `pnpm --filter dsh-invest-executor-ui exec tsc --noEmit -p tsconfig.json`
  + `tsconfig.tests.json`
- `pnpm --filter dsh-invest-executor-session-ui exec tsc --noEmit -p tsconfig.json`
  + `tsconfig.tests.json`
- `dsh-invest-executor-ui` vitest：13 项全过（含紧凑卡新增用例）
- `dsh-invest-executor-session-ui` vitest：231 项全过（含 records 新增 7 项：
  日期分组、搜索、展开详情/复制、空账户集合、menuitem、数字格式化、行级 memo）
- `packages/dsh-invest` 的 `executor-ui-i18n` 与 `client-i18n-keys` 两道静态门禁
- `pnpm --filter dsh-invest run build` 的类名覆盖检查
- 组件 fixture（真实 CSS / 真实 `RecordsView` / 真实 provider 紧凑卡，Menu 用
  只渲染 anchor 的替身）在 620px 与 340px 截图，并滚到 598px 验证吸顶头；
  截图在 `.tmp/records-preview/`（gitignore）。

## 刻意不做

- 服务端分页 / 虚拟滚动：当前投影全量在前端，窗口语义已够用。
- 日期范围选择器：保留单日过滤，避免换一套日期控件。
- 表格模式 / 导出：与现有「平铺 record card」规格冲突，且是另一条需求。
- e2e 17 的 HTTP snapshot 替身迁移：页面已走 SSE，替身不再覆盖记录；本次只
  在组件层验证，故事留待单独迁移。
