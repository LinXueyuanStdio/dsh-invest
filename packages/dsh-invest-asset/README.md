<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/packages/dsh-invest-asset/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-asset</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-asset"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-asset?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/packages/dsh-invest-asset/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

**资产页**：DSH 投资 tab 里的一个一级页面（`assets`）与 `asset:overview` 工作台窗口。
它把核心的**组合派生视图**画成「账户 / 策略」两种切片：权益、现金、敞口、持仓、
已实现/未实现盈亏，以及账户的对账残差。

数据只有一条来源：核心的组合订阅 `ctx.invest.portfolios`（`portfolios` kind，
只读派生视图 `PortfolioView`）。本插件**不重算组合**、不拥有账户、不写文件、
不碰凭据，也不自己轮询 `/trading/portfolios`。

## 运行

```bash
pnpm install
pnpm --filter dsh-invest-asset run check:all   # build + typecheck + verify + verify:plugin + test
pnpm dev:register                              # 把核心与子插件注册进 profile（见根 README）
pnpm dev:web                                   # 重启 dsh web
```

`dev:register` 注册的是**包目录**（`packages/dsh-invest-asset`），不是仓库根；
仓库根没有 `dsh` 元数据，宿主会跳过整个 bundle。

## 页面

版面按「一本账」组织,不再用描边卡片分区:

- **账户页**按记账币分别汇总权益、现金、多空构成、敞口、盈亏、敞口/权益与最大单一标的。
- **策略页**按策略列出执行会话，最新创建的会话排在同一策略的最前面。每条会话独立展示持仓、敞口和盈亏，
  页签数字仍按策略计数。持仓只读会话快照，完整空仓显示「没有持仓」，快照不完整时单独报错。
  已实现盈亏取自会话内的账户，缺报时显示「—」。
- **组合账目**:只有一个组合时直接铺开,不要求先点一下;多个组合时每个组合一行
  (权益/毛敞口 + 未实现),点开才是补足的数字行与持仓。展开体不再重复行头已经画过的数。
- **持仓**按账户执行器或策略中每条持仓的场所与市场匹配同一套只读卡片，可点开标的详情。
  策略卡按毛敞口显示占比，展示可归属的杠杆、仓位保证金和强平价，隐藏账户模式与账户可用额。缺少专用卡片时，策略使用通用卡片，
  账户保留四列表。
- **排序 / 筛选**:表头工具条换排序(敞口 / 盈亏)与方向(全部 / 多 / 空)。两个选择是
  整页镜头 —— 切组合、切切片都保持;筛选只作用于持仓列表，各组合的指标与账户汇总保持不变。
  筛选后计数是 `可见 / 总数`;没有持仓时不画工具条,筛到空时说「没有符合筛选的持仓」。
- **对账残差**:升到页级一张表(账户 | 标的 | 本地 | 场所 | 差额),只列差额非零的行;
  多于一个账户时才画账户列。设置里可关掉。
- **读取失败**:横幅给出宿主的 `code` 与 `message`,可重试;已有数据时保留旧数据并
  明确说「可能已过期」,不把整页压成空白。宿主 `failures[]` 逐条显示,不吞掉。
- **默认切片跟随数据**:偏好 `defaultSlice` 仍生效,但那一侧没有组合时落到另一侧,并
  用一行状态说明。只决定一次 —— 之后另一侧长出数据也不会在用户看的时候把页面挪走。

数据态约定见根 [`AGENTS.md`](../../AGENTS.md):展示面 fail open,每次读取都落到
「数据」或可重试的失败说明,不落进永恒转圈。

## 窄屏 / 移动端

- **同一份 DOM**,只靠容器查询分档:宽档是四列表格;表格拿到的宽度 ≤520px 时一行持仓
  改成两行卡片(表头隐藏,每个数值格用 `data-label` 当字段名),字段一个不少,不需要
  横向滚动。
- 页面头与 hero 在 ≤480px 时收紧字号、允许账目行换行。
- 触屏能力查询 `(pointer: coarse)` 下:刷新/重试/页签/空态按钮至少 40px,账目行 44px,
  设置卡片的文本输入与下拉至少 16px(避免 iOS 聚焦放大整页)。
- hover 只在 `(hover: hover)` 下生效;刷新图标的旋转在 `prefers-reduced-motion` 下停掉。
- 桌面端(细指针、宽容器)的表格、按钮尺寸与 hover 行为保持不变。

## 订阅

- 组合结构来自 `ctx.invest.portfolios`，持仓快照、成交和账户写入都会触发推送。
- 现价来自 `ctx.invest.quotes`：按**当前切片**的持仓标的订阅，标记价合进组合视图。
  报价键取自持仓的结构化 venue / market / ticker（`instrumentRefKey`），不从拼出来的串反解。
- 页面不可见（tab 切走、面板收起、窗口最小化）时两条订阅都退订，恢复时重订。
- 一条订阅等 12 秒还没有帧，就落成可重试的失败（宿主对连续失败去重，页面不能只等事件）；
  现价订阅被判死/拒绝时给「现价已停」，不装作行情还在。
- 手动刷新让宿主重读一次账本，不改变节奏；成功后给一条通知。

## 偏好

| 字段 | 默认 | 作用 |
|---|---|---|
| `density` | `comfortable` | 行高与间距（`comfortable` / `compact`） |
| `defaultSlice` | `account` | 打开时默认切片（`account` / `strategy`）；该侧没有组合时落到另一侧 |
| `showReconciliation` | `true` | 是否显示对账残差 |

host 半的 `Config` 与客户端 `src/shared/prefs.ts` 是同一组字段；「一致」由
`tests/host/config.spec.ts` 逐项比对来守。

## 入口

- 导航组：`assets`（`order: 25`，宽屏在左、窄屏在底）。
- 工作台窗口：`asset:overview`（单例），与页面同一个展示面：实盘入口、标的详情与
  空态引导都在；它只有作用域的 **id**，没有工作区路径，所以不带 `workspace` 订阅。
- 输入框命令：`/assets`。
- 快捷键：`dsh-invest-asset.open`，**不声明默认键位**（宿主在默认值重叠时会让
  required entry 整体失败，第三方插件不该预占键位），在「设置 → 快捷键」里自行绑定。

命令会先展开右侧栏再切页；老核心没有 `nav` 能力时退回打开窗口。

## 对外服务面

浏览器半在 `apply` 里 `ctx.provide('investAsset', ...)`，给其它插件一条组合订阅：

```ts
import type { InvestAssetService } from 'dsh-invest-asset/client/service';

ctx.inject(['investAsset'], (injected) => {
  const asset = injected.get('investAsset') as InvestAssetService | undefined;
  const sub = asset?.subscribe({ workspace }, {
    onPortfolios(frame, meta) { /* frame.portfolios 是同形的持仓切片 */ },
    onError(code, message) { /* 可重试 */ },
  });
  // 页签不可见 / 卸载时 sub?.stop()
});
```

- `subscribe()` 转发核心的 `ctx.invest.portfolios`：宿主按工作区合流一条上游、按变更
  推送；同一工作区的资产页与持仓页签共用这条订阅，不会各发一轮 HTTP。
- 帧形状 `{ portfolios: [{ id, label, scope, asOf, positions[] }], failures[] }`；
  没有组合订阅能力时返回 `undefined`，调用方据此显示「不支持」而不是空转。
- 策略会话的 `scope` 同时包含 `strategyId` 和 `executorSessionId`，增量更新按组合 `id` 区分会话。
- 契约是**纯类型**入口（`./client/service`），没有值导出；下游只 `import type`。
- 服务不持有状态与节奏：退订/重订归读它的那一侧。
- 没有 `ctx.provide` 的旧宿主只少这个服务，资产页仍完整。

## 边界

- 对核心只有**类型**依赖（`dsh-invest/client/service`），运行期产物里没有核心代码。
- 风格与自选插件一致：样式作用域 `.dsh-invest-asset-*`、容器查询、主题令牌带
  fallback。不注册右侧栏 tab，不 value-import 宿主 UI 原语。
- 账户资产用 `executor.list_accounts`、`executor.read_account` 和 `executor.list_positions`。策略归因用 `strategy.list`、`strategy.status` 和 `strategy.nav`。资产页与自选持仓共用执行会话投影。
