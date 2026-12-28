<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/apps/dsh-invest-app-world/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-app-world</h1>

<p align="center"><strong>世界</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-app-world"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-app-world?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://spdx.org/licenses/MIT.html"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

请先安装 dsh-invest-workbench。

在可旋转的三维地球上探索世界银行发展指标。切换国家、指标和年份，查看全球排名、历史趋势和国家对比。还可以切换到行情，观察各地股指和人民币汇率中间价的变化。

![三维地球按人均 GDP 着色，标注各国数值和观测年份](https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/assets/readme/world.png)

## 安装

在 DSH 桌面端的「插件」页添加 `dsh-invest-app-world`。请使用安装工作台时的同一份配置。Web 版可用以下命令，已有工作台时跳过第一行。

```sh
dsh plugin --profile web add dsh-invest-workbench
dsh plugin --profile web add dsh-invest-app-world
```

重启 DSH 并刷新页面，在投资工作台的导航栏打开「世界」。

## 从一个问题开始

**哪些国家的人均 GDP 增长更快？** 在顶部选择人均 GDP，切换到年度变化，再打开国家数据表，按「变化」列排序。悬停一行可在地球上定位该国。比较前先核对每行的观测年份和对比年份。

<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/assets/readme/world-table.png" width="300" alt="国家数据表与地球联动">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/assets/readme/world-country.png" width="300" alt="国家档案的世界排名和历年趋势">
</p>

**一个国家在全球处于什么位置？** 打开「数据」查看指标分布、中位数和有效国家数，再点选国家对比年度趋势。在「AI 观察」中点「比较这些国家」，把所选国家、指标和年份带入对话。

![地球与全球指标分布面板](https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/assets/readme/world-indicators.png)

**今天各地市场表现如何？** 切到「行情」查看股指和汇率。选中一条报价，地球会定位到对应市场。比较汇率时请留意报价方向和单位。

![全球股指涨跌与商品行情面板](https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/assets/readme/world-markets.png)

## 功能

- **全屏沉浸布局**：可交互地球占满整个工作区的宽高；顶部 HUD 使用跟随宿主明暗主题的
  透明玻璃分组，不画整条底色。议题与指标选择器、数据卡、图例与数据面板都覆盖在球面上方；
  右栏或底板打开时，地球根据可见空间平滑移动和缩放，保留用户的旋转角度与缩放倍数。`全屏` 按钮进入浏览器全屏，再次点击或按 `Esc` 退出。
- **无限随机巡游**从预热过的全球人均 GDP 开始。每轮随机走完十个议题的十一幕，下一幕提前确定并预热。
  有可用行情时，每三次前进穿插一条指数或汇率，优先轮换类型并避开近期报价。悬停数据卡可暂停计时，
  支持回看最近 50 幕并沿原路前进。打开行情或数据面板可接手浏览。
- **全球行情**在地球上按股指较前收盘的涨跌幅或人民币中间价的基点变动着色。保留原始报价方向和
  数量，如 `100JPY/CNY` 和 `CNY/KRW`。同一地区有多个指数时，选中的报价优先。欧元用法兰克福定位。
  选择报价可转到对应市场，列表支持按变动排序。布伦特原油与纽约黄金单列展示，不归入某个国家。
- **Three.js 地球**支持拖动、滚轮、双指缩放和键盘。空闲自转时轨道光点随之移动，悬停暂停。
  星场、轨道和表面纹理是装饰效果。启用减少动效时即时定位，WebGL2 不可用时保留基础地图。
- **读图**时可直接看国家标注上的指标名称、观测年份、数值和单位。水平值从深蓝渐变到薄荷绿，
  变化率以零为中心，涨跌沿用宿主 `colorScheme`。斜纹表示缺测。图例标出色阶范围，
  悬停或选中国家时可查看它在色阶上的位置。
- **议题与指标选择器**：顶部两个可展开的选择器分别承载十个议题、当前议题的策展指标与
  全量 WDI 指标搜索；宽屏把整条 HUD 合成一行。
- **十个议题、七十个策展指标**；也可以搜索世界银行发展指标（WDI）目录，指标数量随数据源更新。
- **世界脉搏**：世界银行 WLD 的五条全球年度序列。
- **悬停联动**：当前指标值、变化、排名，加上国家的六项发展画像；指针停稳 350ms 才取
  档案，避免扫过几十个国家时连发全球请求；点击进入完整档案。
- **底部面板**可直接切换数据、表格和行情。上滑巡游卡打开数据，向下浏览时面板展开，回到
  顶部后再下拉恢复半屏。也可以点按或拖动把手。宽屏保持固定侧栏。
- **国家数据表**支持按上升、下降筛选，按全球排名、国家、指标值、变化率双向排序。
  每行标注观测年份和对比年份，缺少变化率的行在变化率排序时始终排在末尾。
  悬停或聚焦一行会联动地球，点击可查看完整档案。
- **数据预热**复用宿主的订阅与缓存。插件启动后错峰准备国界、国家目录、首幕指标。
  巡游只提前取下一幕，指针或焦点停留在策展指标上时按当前年份预取。国家目录缺失时
  可先按国界着色，目录恢复后再计算全球排名。失败时可单独重试，迟到的结果会自动更新。
- **国家档案**：当前指标趋势、12 项发展画像、年度序列、世界排名和国家对比（最多三个）。
- **世界切面**：中位数 / 均值 / 有效国家数、分布、领先与落后、收入组构成。
- **AI 研究提示**：用当前国家 / 指标 / 对比生成一段提示词，优先送进宿主的新对话；
  没有该能力时复制到剪贴板。
- **agent 动作**：`world.focus` 与 `world.compare`，用 `reveal` 在页面栈里打开世界页。

页面外框、HUD、下拉层和数据面板都读取宿主的文字、边框、卡片与背景令牌；亮色与暗色主题
跟随宿主切换。地球与被指标着色的数据面保持深色，以便海陆边界、色阶与文字稳定可读。

## 数据依赖

页面通过宿主订阅以下数据。

| Dataset 或场景 | 提供方 | 用途 |
|---|---|---|
| `worldbank:countries` | `dsh-invest-provider-worldbank` | 国家元数据、收入组、区域、首都 |
| `worldbank:sources` | 同上 | WDI 的名称与更新时间 |
| `worldbank:snapshot` | 同上 | 一个指标在所有经济体上的最新横截面 |
| `worldbank:indicator` | 同上 | 国家画像、年度趋势、世界脉搏 |
| `worldbank:indicators` | 同上 | 全量 WDI 指标搜索 |
| `natural-earth:countries` | `dsh-invest-provider-natural-earth` | 177 个国家 / 地区的简化边界 |
| `market:world-indices`、`market:global` | `dsh-invest-market` 及可用行情源 | 全球股指与商品，可选 |
| `chinamoney:ccpr` | `dsh-invest-provider-chinamoney` | 人民币汇率中间价，可选 |

中间价按发布批次更新，不能当作实时成交价。行情缺失时仍可查看发展指标，巡游会跳过失效的报价。

## 开发

本应用也可作为下游插件的参考实现。一级导航、页面栈、数据订阅、宿主涨跌配色与 AI 动作均通过 `dsh-invest` 接入。

在仓库根目录构建并加载本地版本。

```sh
pnpm --filter dsh-invest-app-world run build
dsh plugin --profile web add apps/dsh-invest-app-world
```

修改宿主端代码后需要重启 DSH，修改浏览器端代码后刷新页面即可。

### 验证

```bash
pnpm --filter dsh-invest-app-world run build
pnpm --filter dsh-invest-app-world run typecheck
pnpm --filter dsh-invest-app-world run test
pnpm --filter dsh-invest-app-world run check:all
```

### 模块

- `src/shared/metrics.ts`：十个议题、七十个指标的策展表与画像 / 对比分组。
- `src/client/projection.ts`：正交投影、反投影与经纬度命中判断。
- `src/client/components/globe-canvas.tsx`：自动旋转、拖动 / 滚轮 / 触控 / 键盘及降级绘制。
- `src/client/globe/` 负责 Three.js 场景、国家索引纹理、着色器和屏幕标注。
- `src/client/tour.ts` / `components/world-tour.tsx`：随机巡游队列、历史回看与联动数据卡。
- `src/client/markets.ts` 和 `src/client/components/world-markets.tsx` 负责行情订阅、去重、地理定位和列表展示。
- `src/client/snapshot-model.ts`：横截面派生统计、排名、分布。
- `src/client/use-dataset.ts`：把 `ctx.invest.data` 推送折成页面状态（缓存、超时、重试）。
- `src/client/world-page.tsx`：状态编排与数据订阅。
- `src/host/actions.ts`：`world.focus` / `world.compare`。

### 新增一个指标

在 `src/shared/metrics.ts` 的对应议题 `metric(...)` 项里加入官方 WDI 代码、双语名称、
单位、好坏方向与色阶。项会被指标选择器、国家画像或搜索自动接入；不在策展表里的指标仍能
从搜索里直接着色。

### 新增一个议题

在 `WORLD_LENSES` 增加一项并给它一个 `WorldLensIcon` 名字（先在 `world-lens-picker.tsx` 的
`ICONS` 里映射到 Lucide 图标）。议题的指标必须放进 `CURATED_METRICS` 的派生集合。
