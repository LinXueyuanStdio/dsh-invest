# dsh-invest-asset

**资产页**：DSH 投资 tab 里的一个一级页面（`assets`）与 `asset:overview` 工作台窗口。
它把核心的**组合派生视图**画成「账户 / 策略」两种切片：权益、现金、敞口、持仓、
已实现/未实现盈亏，以及账户的对账残差。

数据只有一条来源：核心的 `GET /dsh-invest/trading/portfolios`（只读派生视图，
`PortfolioView`）。本插件**不重算组合**、不拥有账户、不写文件、不碰凭据。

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

- **汇总**：总权益、现金、毛敞口、净敞口、未实现/已实现盈亏。策略切片没有权益与
  现金（策略不拥有资金），所以那两张卡不画 —— 不拿 `0` 冒充。金额按核心给的数值
  原样显示、统一用 `$` 符号，不做币种换算。
- **账户列表**：每个账户一张卡（权益、现金、毛敞口、持仓行数、计算时刻）。
- **策略列表**：每个策略一张卡（毛敞口、持仓行数、计算时刻）。
- **持仓表**：标的、方向、数量、均价、现价、市值、权重、未实现盈亏（含盈亏率）。
  按市值绝对值降序。
- **对账残差**：只列**差额非零**的标的（场所快照 vs 本地成交派生），并说明差额可能
  来自本系统之外的活动。设置里可关掉。
- **读取失败**：横幅给出宿主的 `code` 与 `message`，可重试；已有数据时保留旧数据并
  明确说「可能已过期」，不把整页压成空白。
- **宿主 `failures[]`**：逐个切片显示失败原因，不吞掉。

数据态约定见根 [`AGENTS.md`](../../AGENTS.md)：展示面 fail open，每次读取都落到
「数据」或可重试的失败说明，不落进永恒转圈。

## 窄屏 / 移动端

- **同一份 DOM**，只靠容器查询分档：宽档是表格；详情区拿到的宽度 ≤520px 时，一行持仓
  改成一张卡片（表头隐藏，每个数值格用 `data-label` 当字段名），所有字段都还在，不需要
  横向滚动。
- 页面头在 ≤480px 时改为上下两行：标题/说明一行，更新时间与刷新一行。
- 触屏能力查询 `(pointer: coarse)` 下：刷新/重试等按钮与页签至少 40px，设置卡片的文本
  输入与下拉至少 16px（避免 iOS 聚焦放大整页），checkbox 的触控面积由整行 label 承担。
- hover 只在 `(hover: hover)` 下生效，触屏点一下不会留下悬停高亮。
- 桌面端（细指针、宽容器）的表格、按钮尺寸与 hover 行为保持不变。

## 刷新

- 间隔来自宿主机设置卡片里的 `refreshSec`（1–300 秒，默认 5）。
- 定时器是**上一次请求落定之后**才排下一次：慢网络下不叠加请求。
- 窗口 `visible === false`（最小化）时完全停表；恢复时按间隔继续。
- 手动刷新只刷新，不改变节奏；成功后给一条通知。

## 偏好

| 字段 | 默认 | 作用 |
|---|---|---|
| `refreshSec` | `5` | 刷新间隔（秒，1–300） |
| `density` | `comfortable` | 行高/卡片密度（`comfortable` / `compact`） |
| `defaultSlice` | `account` | 打开时默认切片（`account` / `strategy`） |
| `showReconciliation` | `true` | 是否显示对账残差 |

host 半的 `Config` 与客户端 `src/shared/prefs.ts` 是同一组字段；「一致」由
`tests/host/config.spec.ts` 逐项比对来守。

## 入口

- 导航组：`assets`（`order: 25`，宽屏在左、窄屏在底）。
- 工作台窗口：`asset:overview`（单例）。
- 输入框命令：`/assets`。
- 快捷键：`dsh-invest-asset.open`，**不声明默认键位**（宿主在默认值重叠时会让
  required entry 整体失败，第三方插件不该预占键位），在「设置 → 快捷键」里自行绑定。

命令会先展开右侧栏再切页；老核心没有 `nav` 能力时退回打开窗口。

## 边界

- 对核心只有**类型**依赖（`dsh-invest/client/service`），运行期产物里没有核心代码。
- 风格与自选插件一致：样式作用域 `.dsh-invest-asset-*`、容器查询、主题令牌带
  fallback。不注册右侧栏 tab，不 value-import 宿主 UI 原语。
- 不注册 `asset.*` 宿主动作：核心已有 `portfolio.list` / `portfolio.status`，重复
  注册只会让 agent 在两张表里看到同一个东西。
