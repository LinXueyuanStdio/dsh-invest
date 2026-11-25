# Onboarding UX 审计：dsh-invest

- 日期：2026-11-23
- 状态：已修复，已验证（改动见 §7；两套入口的真实页面证据见 §3）
- 方法：读代码（`packages/dsh-invest*`）+ 在隔离 DSH 里用 Playwright 点真实页面，两套入口各走一遍
- 相关：[2026-11-18 onboarding 设计](./2026-11-18-onboarding-agent-native-design.md)

> **2026-11-25 后续**：窄档（workbench 容器 ≤720）的引导已改为 `onboarding` 页面栈整页，
> 不再是弹窗；本文的「弹窗分页」只作为表单内部布局保留。宽档（>720）仍是弹窗。


## 1. 结论

这个应用**不缺 onboarding 组件**：首跑弹窗、问卷、画像、引导 skill、重开入口、
各页面的空态 CTA 都已经在。真正的问题是**默认入口走不到这套引导**，以及
**引导讲的故事比应用少一页**。两个问题都不是「再加一个 tour」能解决的 ——
设计早就明确选了 agent-native（对话带着做，不做 spotlight / 强制 tour），
所以这一轮的修法全部落在**入口、文案与 skill 正文**，没有新增引导层。

## 2. 首印象

| 入口 | 用户实际看到的第一屏 | 评分 |
|---|---|---|
| 右侧栏「投资」tab | 首跑弹窗：标题、市场多选、目标单选、工作区、开始/稍后 | 3 / 5 |
| 左侧栏「投资」全局面板（`pinToSidebar` **默认开**） | 一张 BTC/USDT 图表 + 六个导航页，**没有任何引导** | 1 / 5 |

`pinToSidebar` 默认开，左侧栏入口才是大多数新用户点到的那个；它不弹引导，
等于默认路径上没有 onboarding。修复后两套入口都是 4 / 5：弹窗会出现在默认入口，
内容与真实导航一致，需要凭据的市场在**选之前**就标出来。

## 3. 两套入口的真实页面证据

隔离 DSH（临时 `DSH_HOME` + 临时工作区）里跑 `e2e/onboarding/02-left-panel-first-run.spec.ts`：

| 时间点 | 结果 | 现场 |
|---|---|---|
| 修复前 | 点左栏「投资」→ 工作台打开 → 20 秒内没有 `role=dialog` | `artifacts/e2e/results-1795418034436/.../test-failed-1.png` |
| 修复后 | 点左栏「投资」→ 首跑弹窗出现 | `artifacts/e2e/results-1795418322530/.../onboarding-left-panel.png` |

修复后整套 `e2e/onboarding`（tab 席 2 条 + 左栏席 1 条）3 passed。

> `artifacts/` 在本仓库是 gitignore 的本地证据目录；提交里只保留可复现的 spec。

修复前的截图里，左栏一级导航已经是**六项**：Home / Chart / Market / Watchlist /
Assets / Strategy —— 而首跑弹窗的文案还在说「五个页面」。

## 4. 已经做对的（不要重做）

| 面 | 现状 | 证据 |
|---|---|---|
| 首跑弹窗 | 两问 + 工作区 + 稍后/开始；窄屏单列；`prefers-reduced-motion` | `src/client/components/onboarding-dialog.tsx` |
| 引导方式 | agent-native：UI 只触发，内容在运行时 skill | `src/host/skill.ts`；设计 §4 |
| 问卷与画像 | 一次一条、跳过不编造、本地落盘 | `src/shared/onboarding.ts`、`host/onboarding/store.ts` |
| 重开入口 | 设置卡片、各页空态都有「重新开始引导」 | `components/settings-card.tsx:375-390` 等 |
| 空态 | 每个一级页面都有可读文案 + 下一步动作（见 §6） | 各插件 `i18nZh.ts` |
| 降级 | 读不到状态按 `new`；skill 缺席给可复制兜底 | `onboarding-host.tsx:281-288`、`:143-167` |

## 5. 缺口

### G1（已修）默认入口没有首跑引导

`OnboardingHost` 只让右侧 tab 席自动弹：

```tsx
// packages/dsh-invest/src/client/components/invest-tab.tsx:260-263（修复前）
<OnboardingHost t={kit.t} autoOpen={!globalPanel} … />
```

`surface === 'panel'` 正是左栏全局面板（`README.md:114`：默认开、点开在中列整页打开）。
设计 §5.2 写的是「右侧 tab 与左栏全局面板共用同一壳，进入且 `status === 'new'` 时弹」，
实现只剩 tab 席。

**修法**：两个席位都允许自动弹；`dialogClaimed` 本来就是模块级去重，
`Modal` 又 portal 到 `body`，席位被窄屏隐藏也藏不住弹窗。用 e2e 钉住左栏入口。

### G2（已修）引导说「五个页面」，应用有六页

一级导航的注册是六项：

| 页面 | 注册 | `order` |
|---|---|---|
| 首页 | `dsh-invest-home/src/client/index.tsx:472-473` | 0 |
| 图表 | `dsh-invest/src/client/index.ts:473` | 10 |
| 行情 | `dsh-invest-market/src/client/index.tsx:53,196` | 10 |
| 自选 | `dsh-invest-watchlist/src/client/index.tsx:563` | 20 |
| 资产 | `dsh-invest-asset/src/client/index.tsx:397` | 25 |
| 策略 | `dsh-invest/src/client/index.ts:483` | 30 |

行情页 2026-11-18 就进了导航（`802e06d3e`），和 onboarding 设计同一天；攻略一直没补。
受影响的不只是弹窗，还有 **agent 实际执行的 skill**：

- `onboarding.promise` / `art.caption`：五个页面 → 六个，并加上「行情」；
- skill 第 8 节「五块地图」→「六块地图」，补一条**行情**；
- skill 开场白「最后告诉你五个页面」、skill 目录描述「五块地图」；
- 首页空态「再把五个页面讲一遍」。

**修法**：全部改六；插画节点从 5 个改成 6 个，别让图与文案互相打脸。

### G3（已修）目标「用模拟盘跑策略」是空头支票

弹窗把它写成「Paper account and one executor session」，用户选了它，
skill 的落地步骤却只有画像、自选、图表、地图 —— 没有账户、没有策略、没有执行会话。
设计 §5.3 甚至专门写了「只有用户打算开 paper 账户时才追问起始资金」，
但正文里没有任何一步真的去开。

**修法**：
- skill 新增 §7.5：`goal === 'paper-trade'` 时按 `dsh-invest-trading` 第 4–7 步
  建 paper 账户（余额取画像 `paperCapital`，没答 10000）、一个最小策略、
  一个 paper 执行会话，**不下单**；用户说「先别建」就只指入口。
- 完成判据补一条：`paper-trade` 时资产页能看到这个账户。
- 弹窗副文案不再用「执行会话」这个第一次出现就没人懂的词，改成「模拟账户与第一个策略」。

### G4（已修）需要凭据的市场没有在选之前说清

i18n 里 `onboarding.market.us.hint` / `hk.hint` 一直存在，设计 §5.2.2 也要求
「每项 = 图标 + 名称 + 一行副文案 … 需要凭据的两项在选项上直接标注」，
但弹窗只画了名称（`onboarding-dialog.tsx` 的市场按钮）。用户选了美股，才在引导里
被问 FMP Key —— 这正是「不假装开箱可用」要避免的顺序。

**修法**：市场按钮补 `<small>` 副文案（零配置 / 需要 FMP Key / 需要长桥凭据），
与目标卡片同一套结构；样式已经支持两行。

### G5（已修）弹窗没说「这是什么」

原 promise 只说「接下来五分钟挑几只标的、画一张图」，没有一句产品定位。
补成「一个由 agent 带着用的投资工作台。接下来五分钟：…」，
让 10 秒内能回答「这个 app 是干什么的」。

### G6（已修）默认路径的「工作区」一行像死胡同

左栏入口没有会话 prop，首跑时 `props.workspace` 是 `undefined`，弹窗于是显示
「还没有选择工作区」+ 一个「换个位置」。但实际上点「开始引导」会走
`workspaces.initializeDefault()`（`onboarding-flow.ts:101-107`），默认工作区会自己建。
文案把「会自动处理」说成了「你还没做」——新用户会以为必须先选目录。

**修法**：没有显式工作区时显示「将使用默认工作区」；仍保留「换个位置」作为显式选择。

### G7（未修，P3）「至少选一个市场」离控件太远

窄屏下市场网格在上、提示在页脚按钮旁；用户看到的是被禁用的「开始引导」和一行
「至少选一个市场」，但市场选项已经滚出视口。建议把提示移到市场组下方
（`role="status"`），或至少在两处都出现。这一轮没动，避免为一个低风险问题改布局。

### G8（未修，P3）导航自定义只有长按

`nav-editor` 只能长按/右键导航按钮打开（`invest-nav.tsx:171-232`），
编辑器自己的提示「长按导航按钮可再次打开」只有**打开之后**才看得到。
设置里没有入口。新用户不会发现。可在设置卡片加一行「自定义导航」，
或在 skill 的地图收尾里加一句「长按导航可以改顺序」。

## 6. 空态盘点（这块是健康的）

| 面 | 零数据时 | 有下一步动作 |
|---|---|---|
| 自选 | `surface.empty` + 「让引导按我关心的市场挑几只」 | ✅ |
| 行情 | `emptyCard.*` + 「让引导检查数据源」；休市另有一档 | ✅ |
| 资产 | `asset.empty*` + 「让引导跑一个 paper 账户」 | ✅ |
| 策略 | `trading.strategies.empty*` + 「让引导带我跑第一个 paper 策略」 | ✅ |
| 图表 | `chartTabs.empty` + 新建 | ✅ |
| 首页 | 无 tab / 卡片全关 / 信息流空各有文案；搜索空态有 hint | ✅ |

所以这一轮**没有**新增空态组件；把力气花在入口与引导内容上。

## 7. 这一轮改了什么

| 文件 | 改动 |
|---|---|
| `packages/dsh-invest/src/client/components/invest-tab.tsx` | 去掉 `autoOpen={!globalPanel}`，两个席位都自动弹 |
| `packages/dsh-invest/src/client/onboarding-host.tsx` | 更新 `autoOpen` 的契约说明（去重与 portal） |
| `packages/dsh-invest/src/client/components/onboarding-dialog.tsx` | 市场按钮补凭据副文案 |
| `packages/dsh-invest/src/client/components/onboarding-art.tsx` | 五节点 → 六节点 |
| `packages/dsh-invest/src/client/i18nZh.ts` / `i18nEn.ts` | promise / caption / paper-trade 副文案 / 默认工作区文案 |
| `packages/dsh-invest/src/host/skill.ts` | 六块地图、开场白、§7.5 paper 跑道、完成判据 |
| `packages/dsh-invest-home/src/client/i18nZh.ts` / `i18nEn.ts` | 首页空态「六个页面」 |
| `e2e/onboarding/02-left-panel-first-run.spec.ts` | 新增：左栏入口的首跑故事 |
| `docs/superpowers/specs/2026-11-18-…-design.md` | 顶部加一条 2026-11-23 修订注记 |

## 8. 验证

- `DSH_E2E_PATH=e2e/onboarding node scripts/e2e.mjs` → **3 passed**
  （tab 席的首开/预填两条 + 左栏席一条；窄屏截图在 `artifacts/e2e/results-1795418322530/`）。
- 引导相关单测（dialog / flow / prompt / request / skill / store / i18n 奇偶与占位符 /
  styles）通过。仓库当前另有两处**与本次改动无关**的红：`tests/client/i18n.spec.ts`
  的 `DICT_EN` 详情页选择器、`tests/client/styles.spec.ts` 的图表页手机档断言，
  都在在途的 executor session 改动范围内，未在本轮处理。
- `pnpm --filter dsh-invest run typecheck`：`src` 通过；tests 配置的报错同样来自在途改动。
- `pnpm --filter dsh-invest run build`：类名覆盖 834 通过。

## 9. 刻意不做

- **不做 spotlight / 分步 tour / 持久 checklist**：设计 §2 明确非目标；
  引导是对话，不是遮罩层。
- **不做站内帮助中心**：设计 §2 明确「不在本轮做」；`dsh-invest-onboarding`
  skill 同时是活的教程（第二次问「怎么加自选」也走它）。
- **不自动下单、不建 live、不问 Key**：skill 的边界没有变；新增的 paper 分支也不下单。
- **不给快捷键**：仓库约定插件不声明默认键位。
