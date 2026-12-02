# 资产页重设计

Status: 已批准并落地（方向 B：组合优先）

## 一句话

把资产页从「KPI 卡片 + 主从列表」改成**一本账**：一个 hero（权益/毛敞口）+
一条多空构成带 + 一行风险数字 + 可展开的组合账目。数字是主角，边框退成发丝线，
不再有描边卡片。

## 为什么

现行页面能读，但读起来不像账：

1. **默认打开是空的**：`portfolioViews()` 跳过 `mode === 'paper'` 的账户
   （`packages/dsh-invest/src/host/trading/runtime.ts:2866`），默认切片却是 `account`
   （`packages/dsh-invest-asset/src/shared/prefs.ts:34`）。一屏 `—` 与 `$0.00`，
   用户会以为坏了。
2. **数字不是主角**：5 张描边数值卡、药丸 tab、卡片列表、7 列表格，全靠边框分区；
   组合卡与详情头把同一组权益/敞口/行数说两遍。
3. **有原料没表达**：每个持仓有 `weight`，每个切片有 `exposure.gross/net`、`cash/equity`，
   但没有任何构成、集中度、多空比例的可视表达。
4. **对账埋在详情底部**，主列表看不出哪个账户对不上。
5. **历史接口存在但没接**：策略 NAV `GET /trading/strategies/:id/nav`
   （`packages/dsh-invest/src/host/trading/routes.ts:978`）。本稿**不接**（见「不做」），
   但版式要为它留位置。

## 用户与需求

| 优先级 | 需求 | 本稿怎么答 |
|---|---|---|
| 每天 | 总资产/总敞口是多少 | hero 大数字 |
| 每天 | 钱在哪：现金 vs 持仓、多 vs 空、集中在谁身上 | 构成带 + 集中度数字 |
| 每天 | 打开就是我的数据 | 默认切片跟随数据 |
| 每天 | 异常要跳出来 | 页级告警区 |
| 每周 | 风险读数：敞口/权益、单一标的占比 | 数字行 |
| 每周 | 多个组合分别怎样 | 折叠账目，行头带关键数 |
| 加分 | 从这一页去标的详情 | 标的名可点（保留） |
| 做不了 | 多币种/多场所合并成一个总资产 | 契约没有币种与 venue，只说明不假装 |

## 信息架构

```
页头      资产                              更新于 16:18:18  [刷新]
切片条    账户 0   │   策略 1
hero      总权益 $10,500.00
          现金 $500.00
          ├ 多 ███████████░░░░ 62%   空 ████░░ 38%
数字行    毛敞口 | 净敞口 | 未实现 | 已实现 | 敞口/权益 | 最大单一标的
告警      ⚠ 1 个标的对账不一致（Paper · Main）        [查看]
账目      Paper · Main  账户 · 计算于 16:18:18
          标的          市值        权重        未实现
          BTC/USDT 多   $6,500.00   ███████ 62%  +$500.00 +8.3%
                       0.1 @ 60,000 · 现价 65,000
          ETH/USDT 空   -$2,800.00  ███ 27%      +$200.00 +6.7%
                       1 @ 3,000 · 现价 2,800
```

**切片不同，hero 不同**：

| 切片 | hero 主数字 | 副行 | 数字行 |
|---|---|---|---|
| 账户 | 总权益 | 现金 | 毛敞口、净敞口、未实现、已实现、敞口/权益、最大单一标的 |
| 策略 | 毛敞口（策略合计） | 净敞口 + 策略数 | 未实现、已实现、最大单一标的 |

> 策略合计是**各策略账面毛敞口之和**，同一标的在两个策略里会被加两次；
> 副行写「N 个策略合计」说明口径，不与账户切片的真实敞口混为一谈。

**多个组合**（同一切片 N>1）：数字行是合计；下面每个组合一行，行头是名称、
账户/策略标记、该组合的权益或毛敞口、未实现（带色）；点开是它的完整数字行 +
持仓表。默认展开第一个。**只有一个组合时不出现可以点的行** —— 账目直接铺开，
不要求用户多点一次。这个规则消掉了今天「卡片与详情说同一件事」的重复。

## 视觉系统

沿用宿主令牌，不新增颜色体系；全部带 fallback，涨跌沿用红涨绿跌。

```
--asset-ink        label-primary
--asset-ink-soft   label-secondary
--asset-ink-mute   label-tertiary
--asset-rule       border-l1 @ 70%
--asset-wash       bg-layer-1
--asset-long       brand-primary（多）
--asset-short      state-warn-primary（空）
--asset-up/down    state-error/success-primary（盈亏）
```

- **字体**：宿主默认族；所有数字 `font-variant-numeric: tabular-nums`。
  **字重一律 ≤500**（repo 规则），靠字号与墨色分级，不靠加粗。
- **字号阶梯**：hero 数值 26px（≤480 时 22px）/1.1；hero 标签 11px；区块标题 12px/500；
  正文 13px；表格 12px；微标签 11px；表头 11px。13px 是既有行/明细尺寸，不新造。
- **布局**：单列左对齐，14px 页边距；**不用卡片**，只用发丝线分隔；区块间距 10–14px。
- **原则**：① 数字是唯一主角；② 一条横向构成带承担「钱在哪」；③ 规则线分区，不用盒子；
  ④ 只有一个组合时不点击；⑤ 空态是一句判断加一条出路，不是数值状态。

**自检（对默认套路）**：没有圆角卡片网格、没有渐变、没有全大写标签、没有
`A · B · C` 式元信息串、没有编号标记、没有给按钮加 `→`。构成带是页面上唯一的图形，
其余全是字与线。hero 用大数字是因为「总额」本来就是这一页的首要答案，但数字不放进
任何带底色的容器里。

## 区块规格

### 页头

标题 15px/500 + 右侧「更新于 HH:MM:SS」（11px，muted）+ 刷新图标按钮（28px，
`RefreshCw`，刷新时旋转并 disabled，`prefers-reduced-motion` 下不转）。
刷新期间「更新于…」替换为「正在刷新…」（可断言文本）。

### 切片条

两项，下划线指示当前项，带计数（`账户 3`）。`role="tablist"` + `role="tab"`，
左右方向键切换，`aria-controls` 指向内容区。**不**再用胶囊。

### 构成带

- 轨道高 8px，圆角 3，两段之间留 2px 间隙；多段用 `--asset-long`，空段用 `--asset-short`。
- 图例在带下方：`多 62%`、`空 38%`（各带一个 6px 色点）。
- 无持仓时轨道只画底色，图例位置写「无持仓」。
- 语义：`role="img"` + `aria-label="多 62% · 空 38%"`；色点 `aria-hidden`。
- 百分比按 `Σ|notional|` 为分母（gross）；空头取绝对值。**不**用 `weight`
  （账户按权益、策略按 gross，两者分母不同）。

### 数字行

`grid-template-columns: repeat(auto-fit, minmax(112px, 1fr))`，单元格之间 1px 竖线，
无外框。每格：标签 11px muted / 值 13px tabular。缺失值画 `—`。

- 敞口/权益 = gross / equity（equity 有且 >0 才画）。
- 最大单一标的 = `max|notional|` / 分母（账户 equity、策略 gross）+ 标的名，
  值形如 `BTC/USDT 62%`；没有持仓时不画这格。

### 告警区

紧接数据区，最多三块，按严重度：读取失败 → 宿主 failures → 对账残差。三块共用一种
「页边批注」：页面左缘一条语义色轨 + 同色浅底，标题行依次是图标、标题、计数徽标与
操作，细节（消息 / 列表 / 表）排在标题下面、与图标同一条左轴。

- 失败批注保留可重试按钮与 `code` 标记；有旧数据时明说「下面显示的是上一次读到的数据」。
  读取失败后不再挂「正在读取」。
- failures 逐条列出（id + message），轻量样式，不吞。
- 对账残差**升级为页级一张表**：`账户 | 标的 | 本地 | 场所 | 差额`，
  只列差额非零行；N=1 时不重复画在组合体内。设置关掉时整块不画。差额带正负号，
  不借盈亏的红绿语义。
- 每块都有可断言标题（「读取资产失败」「组合读取失败」「对账残差」）；数量落在标题旁的
  计数徽标里，不拼进标题文案。

### 账目（组合 + 持仓）

- 组合行头是 `<button aria-expanded>`：名称 13px/500 + 账户/策略标记（11px muted）
  + 右侧主数字与未实现（带涨跌色）。触控高度 ≥44px。
- 展开体：该组合数字行（只画存在的字段：现金/权益/毛敞口/净敞口/未实现/已实现）
  + 持仓表。
- 持仓表列：**标的（含方向与数量/均价/现价副行）| 市值 | 权重 | 未实现（金额 + 率）**。
  由 7 列收到 4 列；数量、均价、现价放进标的下方的副行，字号 11px muted。
- 权重列：数值 + 4px 细条（宽度 `min(|weight|,1)`，颜色按方向），命中「集中度」的
  直觉；空头条向左/用 short 色。
- 排序保持按 `|notional|` 降序；同一标的点击打开核心详情（保留）。
- 窄档（容器 ≤520px）：表头隐藏，一行持仓改为两行卡片式排布（同一份 DOM），
  四个字段与副行全部保留，不需要横向滚动。

### 数据态

| 状态 | 画面 | 可断言文本 |
|---|---|---|
| 读取中 | hero 数字 `—`，数字行 `—` | 「正在读取资产…」 |
| 空（无任何组合） | 空态块：标题 + 说明 + 引导按钮 | 「还没有可展示的账户或策略组合。」 |
| 空切片（另一个有数据） | 自动切到有数据的一侧 + 一行说明 | 「账户为空，已切到策略。」 |
| 手动切到空切片 | 该侧写「这个分类下还没有组合。」+「看策略/看账户」 | 同上 |
| 读取失败无数据 | 失败横幅 + 重试；数字全 `—` | `code` + message |
| 读取失败有旧数据 | 横幅 + 旧数据，「可能已过期」 | 「…可能已过期。」 |

**默认切片跟随数据**：偏好 `defaultSlice` 仍生效，但仅当该切片有组合；
否则落到另一侧（另一侧也为空时仍按偏好）。用户手动切过后不再自动改。

## 交互与可达性

- 折叠行 `aria-expanded`；展开体 `role="region"`，由可见的组合名标注；`aria-controls`
  只在展开时指向存在的节点。
- 焦点环用宿主 accent；图标按钮 28px，触屏 40px；表行 hover 仅 `(hover: hover)`。
- 刷新按钮 `aria-label` 与 title 都有；旋转动画尊重 `prefers-reduced-motion`。
- 颜色不单独承载语义：多/空既有颜色也有文字标签；盈亏既有颜色也有 `+/-` 号。

## 文案（新增 key，中英各一份）

```
asset.hero.equity / gross            总权益 / 毛敞口
asset.hero.cash                      现金 {value}
asset.hero.strategies                策略合计 {n}
asset.composition.label              多空构成
asset.composition.long / short       多 {pct} / 空 {pct}
asset.composition.none               无持仓
asset.stat.gross / net / unrealized / realized
asset.stat.leverage                  敞口/权益
asset.stat.concentration             最大单一标的
asset.stat.concentrationValue        {id} {pct}
asset.book.title                     组合
asset.book.expand / collapse         展开 {label} / 收起 {label}
asset.book.asOf                      {scope} · 计算于 {time}
asset.empty.account                 没有可展示的账户
asset.empty.accountHint             paper 账户在执行会话里，去「策略」看。
asset.empty.switched                 账户为空，已切到策略。
asset.empty.strategy                还没有策略组合
asset.empty.strategyHint            运行一个策略后，这里会显示它的持仓与盈亏。
asset.recon.col.portfolio            账户
asset.recon.title                    对账残差
```

删除改用新结构后不再使用的 key（`asset.kpi.sub.*`、`asset.detail.*`、
`asset.card.*` 里被替代的部分），中英同步删；`DictKey` 由类型守。

## 代码改动

- `src/client/model.ts`：新增纯函数
  `bookOf(views, slice)`（hero 主数字 + 副行 + 数字行 + 构成 + 集中度）、
  `warningCountsOf(views)`、`preferredSliceOf(views, fallback)`。
  继续不重算组合，只做展示派生。
- `src/client/components/asset-surface.tsx`：页面骨架、切片状态、数据态。
- 新增 `components/hero.tsx`、`components/book.tsx`、`components/positions.tsx`、
  `components/warnings.tsx`、`components/empty.tsx`；`asset-surface.tsx` 降为装配层。
- `src/client/styles.ts`：整份重写（保留容器查询、触屏、密度分档三条既有约束）。
- `src/client/i18nZh.ts` / `i18nEn.ts`：按上表增删。
- `tests/client/surface.spec.tsx`：改用例到新结构；新增「默认切片跟随数据」
  「只有一个组合时不出现折叠按钮」「构成带的 aria 文本」「对账页级表」。
  `model.spec.ts` 覆盖新纯函数；`styles.spec.ts` 仍守作用域前缀。

## 验收

1. 账户为空、策略有数据时，打开落在策略，并有一行说明。
2. 只有一屏宽 600px 时，hero / 构成带 / 数字行 / 账目都在首屏可见，无横向滚动。
3. 一个组合：不出现折叠按钮；两个组合：出现且可键盘展开。
4. 构成带的百分比与手算一致（按 gross，空头取绝对值）。
5. 对账行只在页级出现一次，关掉设置后消失。
6. 390px / 600px / 860px 三个宽度，light + dark 各截一次图，逐张检查；
   390 下四个字段与副行都在，按钮 ≥40px。
7. 四个数据态都有可断言文本；失败可重试且保留旧数据。
8. 资产页既有 e2e 故事（`e2e/asset/01-open-assets.spec.ts`）更新后通过。

## 不做

- 不重算组合、不改核心 `PortfolioView`、不新增接口（NAV 曲线留到下一步）。
- 不把 paper 账户伪装成账户切片。
- 不做当日盈亏（没有日初权益，不编造）。
- 不做多币种换算；金额符号仍是显示符号。
- 不做排序/筛选/搜索（下一轮）。
- 不引入图表库。

## 风险

- **策略合计会重复计同一标的**：用副行说明口径，且账户切片才是真实敞口。
- **集中度/杠杆是派生数**：分母随切片不同，标签与 aria 写清「按权益 / 按毛敞口」。
- **折叠会藏数据**：行头必须带关键数，并默认展开第一个。
- 删除旧 i18n key 会牵动 `tests/build/client-i18n-keys.spec.ts` 的字面量扫描，
  改调用点时同步改字典。

## 增补：持仓排序 / 筛选

- 位置：持仓表上方的工具条，不是点表头。窄档（≤520px）表头会隐藏，表头排序在手机上会消失。
- 两组：排序（敞口 / 盈亏）与方向（全部 / 多 / 空），`aria-pressed`，两组之间一条发丝线。
- 状态在 `AssetSurface`：整页一个镜头，切组合、切切片都保持；不落盘（不为它新增偏好字段）。
- 排序：敞口 = `|notional|` 降序；盈亏 = 未实现降序；并列先看敞口再看标的，刷新之间顺序稳定。
- 筛选只作用于这张表：hero 与构成带始终是整本账；计数变成 `可见 / 总数`；筛到空说
  「没有符合筛选的持仓」，与「没有持仓」分开。没有持仓时不画工具条。

## 落地记录

实现落在 `packages/dsh-invest-asset`：`model.ts` 加 `compositionOf` / `concentrationOf` /
`preferredSliceOf` / `reconciliationRowsOf`，`asset-surface.tsx` 降为装配层，新增
`hero.tsx` / `book.tsx` / `positions.tsx` / `warnings.tsx` / `shared.tsx`，`styles.ts` 整份重写。

与设计稿的差异（都是实现时才看清的）：

1. **不做「正在刷新…」文案**。组合结构由 `portfolios` 按变更推送、现价由 `quotes` 推送；
   只有手动刷新才进入刷新态，反馈只留旋转图标与禁用态，`asset.refreshing` 随之删掉。
2. **没有持仓时整条构成带不画**。设计稿写的是留空轨道 + 「无持仓」，但持仓表紧接着就有
   一行同样的「没有持仓」，视觉上是重复；空轨道只在加载态出现。
3. **账户/策略计数按需出现**：账户数只在 >1 时进副行，策略合计只在 >1 时出现（单策略
   时账目已经把它说清楚了，而且 `1 strategies combined` 在英文里是错的）。
4. **时刻改成本地时区**。原实现固定 UTC，东八区用户会看到「更新于 21:02」而墙上是 05:02；
   核心的 `trading-format.formatClock` 一直是本地口径。`formatClock` 的用例改成用同一个
   `Intl` 口径算期望值，不再绑定跑测试的机器时区。
5. **「多」的颜色用 `#4d8dff` 字面量**，而不是 `--dsw-alias-brand-primary`：宿主的 brand
   是近黑色，拿它画多空构成带会变成一条墨条，和「空」的琥珀色不成对。旧样式里的
   `--asset-accent` 本来就是 `#4d8dff`。
6. **数字行的列数由格子数决定**：≥620px 时 `--asset-stat-cols` 把它铺成一行（上限 6），
   <620px 三列；组合体里的 2–4 格固定两列，避免出现 3+1 的落单格。默认右栏约 647px，
   所以默认就是六格一行。

验证：

- `pnpm --filter dsh-invest-asset run check:all` 全绿（build / typecheck / verify /
  verify:plugin / 96 个用例）。
- 真实页面：`DSH_E2E_PATH=e2e/asset pnpm run e2e:run` 跑 US-1 与 US-2；截图在
  `artifacts/e2e/results-*/asset-*`。默认右栏约 647px、390px、深色三种都逐张看过：
  构成带的多/空、蓝/琥珀、权重条、折叠行、对账表、窄档卡片布局都成立；390 下
  `scrollWidth - clientWidth ≤ 1`，没有横向溢出。
- 权重条与构成带的轨道改成 12% 墨色：原来的 `bg-layer-1` 在白底上几乎透明，
  54% 的条子看起来像一截孤零零的蓝线。
- 最后一次单跑 US-2 时第一次卡在 Chrome 启动超时（180s，机器负载），重试通过；
  失败点是浏览器启动，不是断言。

**未覆盖**：`asset:overview` 窗口（860×600）没有 UI 入口，打不开；647px 已经命中
620px 的同一档容器查询，但严格说 860 的宽度没有实测。宽档（整屏展开右栏）同样没有
入口，用 647 的下沿覆盖了六列数字行。
