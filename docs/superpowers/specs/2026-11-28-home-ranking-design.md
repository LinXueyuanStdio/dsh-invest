# 首页「热榜」页（分类榜单）：类目 tablist + 通用榜单壳

Status: ready-for-agent
Date: 2026-11-28
Scope: `packages/dsh-invest-home`、`integrations/dsh-invest-provider-eastmoney`、
`integrations/dsh-invest-provider-sina`

## 0 · 一句话

把首页原来那张「热榜」卡片面换成一个**榜单页**：二级类目 tablist（A 股 / 板块 / ETF /
可转债 / 期货 / 港股 / 美股 / 指数 / 加密 / 黄金商品 / 全球），每个类目下一条或多条榜；页面统一负责预加载、滚动自动加载
与“加载到全部”，下游插件通过新席位注入榜单。**不给 dataset 加通用分页**。

## 1 · 目标与非目标

### 目标

1. 打开榜单页就能看到**完整榜单**，不需要再点卡片进第二层页面。
2. 二级类目 tablist 可横滑；类目内的多条榜用 chips 切换（如 A 股的涨幅 / 人气 /
   主力净流入 / 涨停 / 龙虎榜）。
3. 数据行为统一：首屏预加载、滚到底自动加载下一段、直到该榜全部加载完；切换类目
   回来不重新等网络。
4. 插件化：下游插件通过 `dsh-invest-home.rankings` 席位加一条榜，或加一个新类目，
   不改首页代码。
5. 数据态完整：loading / ready / empty / error 都有可断言文本；旧数据不冒充新数据。
6. 不为这个页面改核心的 dataset 契约，也不做逐页 offset 订阅。

### 非目标

- **核心 dataset 分页**：已决定不做。榜单一次读取 dataset 允许的最大行数（多数 100，
  期货四家 4000），页面按 20 行一段渐进渲染。理由见 §7.4。
- **基金类目**：仓库里没有列表型基金数据源（`lixinger:fund-profile` /
  `fund-net-value` 都是按单只基金代码查），v1 不放。
- **把热榜卡继续留在发现页并做第二套整页榜单**：旧的 `home:hot` 页面栈退役。
- **host-only provider 的客户端半**：期货四家暂时由首页的 fallback 目录注册，
  等其中一家有客户端半再迁走（见 §6）。
- **新的全局分页 hook**：`useExecutorPager` 不抽象；本页自己实现预加载/分段渲染。

## 2 · 现状

- 原热榜 tab 的四张卡已经迁到发现面（`dsh-invest-home:hot` / `eastmoney:lhb` /
  `eastmoney:hot-rank`；7×24 资讯卡已删除，发现页末尾本来就有同一条
  `eastmoney:flash` 的信息流）。
- 旧热榜 tab、热榜面席位与热榜卡片席位、样式与文案已删除；`hotboard` 仅作为旧布局行的
  存储值保留在布局库/API 里，没有界面消费它。
- 首页的 tablist 是一个 list 席位（`dsh-invest-home.tabs`）；卡片是「宿主元数据 +
  浏览器组件」两半；本页沿用同一套“先声明、再注册”的纪律。
- **宿主的 list 席位只保留 `options` 里的 `key / id / order / label / priority`**，
  其余字段在注册时被丢掉；`label` 只接受字符串或 thunk。所以榜单描述符不能塞进
  slot options，必须挂在注册的组件上（§5.3）——这是本设计最初稿的硬错误，已修正。
- 现有 dataset 都是一次性 `(id, params) → JSON`，`params` 不透明；没有
  `nextCursor` / `total` 这类通用分页字段。`dsh-invest:detail-news` 是唯一用
  `cursor` 参数自己翻页的 dataset，证明“分页可以做成 provider 约定”，但本页不需要。
- 数据量：`eastmoney:hot-stocks`、`ths:hot-list`、`eastmoney:etf-quotes`、
  `sina:convertibles` 的 `limit` 上限是 100；`eastmoney:hk-movers` / `us-movers`
  是 50；`eastmoney:hotspots` 是 20（provider 的上游上限，截断不是我们写错）；
  四家期货交易所的 `futures-daily` 上限 4000。这些都在单份载荷的 512 KiB 内。

## 3 · 已定裁定

| # | 裁定 | 理由 |
|---|---|---|
| D-1 | 采用「榜单描述符 + 通用列表壳」（方案 B） | 预加载/自动加载/无限加载只写一遍；插件只声明数据与列 |
| D-2 | 「加载全部」= 每条榜的完整榜单（A 口径），不做 dataset 分页 | 现有 dataset 的 100/4000 行足够；避免 topic 账本被逐页撑爆 |
| D-3 | 新席位 `dsh-invest-home.rankings`（list），**一条榜一个条目** | 下游加一条榜就是加一个条目；类目由条目里的 `category` 分组得到 |
| D-4 | 类目 id/label/order 由首页的种子表提供；新类目在条目里自带 label/order | 内置类目文案/顺序只写一份；新类目不需要改首页 |
| D-5 | 第一方榜单由数据所在的 provider 注册；期货因四家都是 host-only，暂由首页 fallback 注册 | 行点击映射留在 provider；期货没有客户端半，首页只声明 dataset/列，不写协议 |
| D-6 | 旧的 `home:hot` 页面栈与发现页热榜卡的「查看更多」一起退役 | 榜单页就是完整列表；保留第二套整页是重复面 |
| D-7 | 基金 v1 不放；指数/加密留到后续 | 没有列表源 / 不在本轮范围 |
| D-8 | 榜单 tab 的 id 用 `hot`，文案用「热榜」 | 用户要求保留旧名与旧 id；内容跨市场但入口仍叫热榜 |
| D-9 | 榜单也走 scene：内置目录声明 `home:ranking:<id>`，宿主优先解析场景候选，没有候选才退回 dataset | 与卡片同一条来源选择/诊断；下游可追加候选源 |
| D-10 | 宿主把解析结果投影成控制 dataset `dsh-invest-home:rankings`；客户端按 id 与描述符 join | 场景解析只在宿主有 `scenes()`；客户端不自己猜来源 |
| D-11 | 每帧写宿主 SQLite 快照缓存（复用卡片缓存表与路由），打开/切换先画缓存 | 与卡片同一条「先缓存后推送」；分页参数进缓存键，完整载荷存储 |

## 4 · 备选方案与被否原因

| 方案 | 形状 | 取舍 |
|---|---|---|
| A 类目即面板组件 | 每个类目注册一个完整面板组件，首页只管 tablist 与懒挂载 | 最轻、最自由；但预加载/无限加载/列对齐每家各写一遍，host-only 数据源接不进来 |
| **B 描述符 + 通用壳（选中）** | 每条榜声明 dataset/行路径/列/排序/点击；首页渲染通用列表 | 统一行为、插件成本低；特殊载荷需要 `normalize` / 自定义面板 |
| C 宿主注册表 + 控制 dataset | B 的描述符放 host 侧，经控制 dataset 投影给浏览器 | 数据插件零 UI、可进健康面；但最重，且描述符不能带函数 |

B 的描述符允许浏览器侧函数（`normalize` / `instrumentOf`），这也是行点击与特殊载荷
的现实需要；将来真需要 host-only 零 UI 接入时，可把纯 JSON 部分提升成 C，不改页面。

## 5 · 契约

### 5.1 席位

```ts
// constants.ts
export const HOME_RANKINGS_SLOT = 'dsh-invest-home.rankings';
```

- kind: `list`，由榜单 tab 的条目在 `children` 里声明：
  `{ [HOME_RANKINGS_SLOT]: { kind: 'list', scope: 'root' } }`。
- 注册：`slots.register({ name, id, order, priority? }, Panel)`；`options` 只放
  宿主认识的四项，描述符挂在 `Panel.ranking`（§5.3）。
- 读取：页面读**原始账本**（`slots.entries`），按 `options.id` 取 `priority` 最小的
  一条（与 tab 席位同一条遮蔽规则）；描述符从 `component.ranking` 取。缺组件、
  组件上没有合法描述符、或 `id` 不匹配 → 跳过并 warn。
- 下游只能通过 `ctx.slots.inject(HOME_RANKINGS_SLOT, () => ctx.slots.register(...))`
  注册；不要直接 `register`。

### 5.2 一条榜（`RankingEntry`）

描述符是**面板组件的属性**（`Panel.ranking`），不是 slot options；`options` 里只重复
`id` / `order` / `priority` 这三项给宿主排序与遮蔽用。

```ts
interface RankingEntry {
  id: string;                    // <plugin>:<local>，同 id 可被 priority 遮蔽
  label: LocalizedText;          // chips 文案
  order?: number;                // 类目内顺序，缺省 0
  category: string;              // 类目 id；已知 id 用种子表
  categoryLabel?: LocalizedText; // 新类目必填
  categoryOrder?: number;        // 新类目必填
  dataset: { id: string; params?: Record<string, unknown> };
  itemsPath?: string;            // 载荷里的行数组路径，缺省 'items'
  row: {
    idPath: string;              // 行身份；缺这个值的行丢掉
    namePath: string;
    codePath?: string;           // 名称下方的小字
    subtitlePath?: string;       // 第二行（归因/领涨股）
  };
  columns: readonly RankingColumn[];
  sort?: { by: string; dir: 'asc' | 'desc' };   // 客户端排序；缺省保持载荷顺序
  normalize?: (row: Record<string, unknown>) => Record<string, unknown> | undefined;
  instrumentOf?: (row: Record<string, unknown>) => {
    id: string; template?: string; name?: string;
  } | undefined;
  revealSize?: number;           // 每段渲染行数，缺省 20
  unavailablePath?: string;      // 载荷里“这组没取到”的数组路径，如 'unavailable'
  section?: string;              // 本条榜对应的组名，如 'industry' / 'gainers'
}

interface RankingColumn {
  key: string;
  label: LocalizedText;
  path: string;                  // normalize 之后的行路径
  kind: 'price' | 'percent' | 'money' | 'integer' | 'delta' | 'text';
  tier?: 'primary' | 'secondary' | 'tertiary';
  tone?: 'change';               // 按正负着色
}
```

- `label` / `categoryLabel` / 列 `label` 都是 `LocalizedText`（中英都必填）；页面按
  当前语言取。
- `itemsPath` 支持点路径（`a.b`），但 v1 的内置数据都是顶层（`rows` / `items` /
  `gainers` / `industry` / `concept` / `quotes`）。
- `normalize` 在排序与取值之前跑；返回 `undefined` 的行丢掉。期货用它把
  `close` / `prevSettle` 算成 `changePct`。
- `sort` 按 `path` 取值比较：两边都是 number 走数值，否则走字符串；`undefined`
  排最后；排序稳定。
- `instrumentOf` 拿到的是 `normalize` 之后的行；抛错按“不可点”处理，不影响整表。
- `unavailablePath` + `section`：有些 dataset 成功返回，但载荷里点名某一组没取到
  （`hotspots` 的 `industry` / `concept`、`hk-movers` / `us-movers` 的
  `gainers` / `losers`）。数组里出现 `section` 时，这条榜是 **unavailable**（可重试），
  不是 `暂无数据`。
- 行身份 = `${idPath 的值}#${排序后的下标}`；同一只票在龙虎榜里因多个原因出现也不会
  撞 React key。

页面交给面板的行与状态：

```ts
interface RankingRow {
  key: string;
  name: string;
  code?: string;
  subtitle?: string;
  values: Readonly<Record<string, string | number | null>>;
  instrument?: { id: string; template?: string; name?: string };
}

type RankingFeedState =
  | { status: 'loading' }
  | { status: 'ready'; asOf: number; cached?: true; stale?: true }
  | { status: 'empty' }
  | { status: 'unavailable'; code: string; message: string }
  | { status: 'error'; code: string; message: string };
```

### 5.3 组件

```ts
type RankingPanelComponent = ((props: RankingPanelProps) => ReactElement) & {
  readonly ranking: RankingEntry;
};

interface RankingPanelProps {
  spec: RankingEntry;
  active: boolean;        // 当前类目里选中的那条榜
  locale?: string;
  data: RankingFeedState;
  rows: readonly RankingRow[];   // 已 normalize + 排序；全部行
  revealed: number;
  loadMore(): void;
  retry(): void;
  openInstrument(id: string, template?: string, name?: string): void;
  renderDefault(): ReactElement; // 首页的通用列表
}
```

注册写法：

```tsx
const Panel: RankingPanelComponent = Object.assign(
  (props: RankingPanelProps) => props.renderDefault(),
  { ranking: entry },
);
slots.register({ name: HOME_RANKINGS_SLOT, id: entry.id, order: entry.order }, Panel);
```

- 数据型插件只写这一段；需要自定义时用 `data` / `rows` / `revealed` 自己画，
  `loadMore` 与 `retry` 由页面提供。
- 面板抛错由页面包一层边界接住，回退成一句可断言的错误文案，不拖垮整页。

### 5.3.1 场景与缓存

- 内置目录在 `src/shared/rankings.ts`；每条榜带 `itemsPath`、dataset 兜底和 scene id。
  宿主注册场景/默认绑定，`HomeRankingCatalog` 按 `datasets()`/`scenes()` 解析出
  `{ id, params, via }`；控制 dataset 把 `available`、`minIntervalMs` 一并下发。
- 客户端描述符仍负责列、行解析与点击；宿主视图只负责「从哪读、能不能读、多久刷新」。
- 快照缓存键是解析后的 identity + 规范化参数，和卡片缓存同一套；页面挂载即读整表，
  命中先画（`cached`/`stale`），第一帧覆盖。缓存的是 dataset 的完整载荷，不是渲染
  出来的 20 行；dataset 自己带分页参数时，每页是一条独立缓存。
- 控制 dataset 先发首帧，再 2s 复查一次（场景与 dataset 注册没有订阅面），补齐晚到的
  provider；之后只在变化时推送。

### 5.4 类目

首页的种子表（`shared/rankings.ts`）：

| id | 文案 | order |
|---|---|---|
| `a-share` | A 股 / A-shares | 10 |
| `sector` | 板块 / Sectors | 20 |
| `etf` | ETF | 30 |
| `convertible` | 可转债 / Convertibles | 40 |
| `futures` | 期货 / Futures | 50 |
| `hk` | 港股 / Hong Kong | 60 |
| `us` | 美股 / US | 70 |

- 条目引用已知 id：用种子的 label/order。
- 条目引用未知 id：必须带 `categoryLabel` + `categoryOrder`；第一个出现的条目定义该
  类目，后续同 id 条目直接归入。
- 没有任何榜的类目不画。
- 类目按 order、再按 label 排序；类目内的榜按 order、再按注册顺序排序。

## 6 · v1 内置榜单目录

### 6.1 东财（`provider-eastmoney` 浏览器半）

| 类目 | 榜 | dataset / params | 列 | 行点击 |
|---|---|---|---|---|
| A 股 | 涨幅 | `eastmoney:hot-stocks` `{limit:100}` | 价格 / 涨跌 / 成交额（secondary） | 6 位代码 → `eastmoney.{sh,sz,bj}.stock` |
| A 股 | 主力净流入 | `eastmoney:capital-flow` `{limit:100}` | 主力净额 / 净占比 / 涨跌（secondary） | 同上 |
| A 股 | 涨停 | `eastmoney:limit-up` `{limit:100}` | 涨跌 / 连板（secondary）/ 封板时间（tertiary）；subtitle 原因 | 同上 |
| A 股 | 龙虎榜 | `eastmoney:lhb` `{limit:100}` | 净买入 / 涨跌（secondary）；subtitle 原因 | 同上 |
| 板块 | 涨幅 | `eastmoney:hot-sectors` `{limit:100}` | 涨跌 / 主力净流入（secondary）；subtitle 领涨股 | `BK` 代码 → `eastmoney.board`，模板 `market:board` |
| 板块 | 行业热点 | `eastmoney:hotspots` `{limit:20}`，`itemsPath: 'industry'`，`section:'industry'`，`unavailablePath:'unavailable'` | 涨跌 / 点位（secondary） | 同上 |
| 板块 | 概念热点 | `eastmoney:hotspots` `{limit:20}`，`itemsPath: 'concept'`，`section:'concept'`，`unavailablePath:'unavailable'` | 涨跌 / 点位（secondary） | 同上 |
| ETF | 成交额 | `eastmoney:etf-quotes` `{limit:100, sort:'amount'}` | 价格 / 涨跌 / 成交额（secondary） | 代码 + `market` → `eastmoney.{sh,sz}.etf` |
| ETF | 涨幅 | `eastmoney:etf-quotes` `{limit:100, sort:'gainers'}` | 同上 | 同上 |
| ETF | 跌幅 | `eastmoney:etf-quotes` `{limit:100, sort:'losers'}` | 同上 | 同上 |
| 港股 | 涨幅 | `eastmoney:hk-movers` `{limit:50}`，`itemsPath: 'gainers'`，`section:'gainers'`，`unavailablePath:'unavailable'` | 价格 / 涨跌 | 5 位代码 → `eastmoney.hk.stock` |
| 港股 | 跌幅 | 同上，`itemsPath: 'losers'`，`section:'losers'` | 同上 | 同上 |
| 美股 | 涨幅 | `eastmoney:us-movers` `{limit:50}`，`itemsPath: 'gainers'`，`section:'gainers'`，`unavailablePath:'unavailable'` | 价格 / 涨跌 | ticker → `eastmoney.us.stock`（大写） |
| 美股 | 跌幅 | 同上，`itemsPath: 'losers'`，`section:'losers'` | 同上 | 同上 |

- 东财的 `hot-rank`（人气榜）不再进 A 股：A 股的人气由同花顺那条（首页注册）承担，
  与发现页的热榜卡同源；避免两条“人气”口径打架。
- 所有 `instrumentOf` 用 provider 自己的 `venueOfCode` / 现有映射，不在首页复制。
- 指数榜的四行按 `ticker` 映射到 `tencent.index:{sh,sz}<code>`（模板 `market:index`），
  与行情页四个指数的 K 线同源；东财只供快照。
- `hotspots` 的 provider 上限是 20、`hk-movers` / `us-movers` 是 50（`Math.min`
  截断，不是我们写错）；页面显示实际行数，不承诺 100。

### 6.2 同花顺人气（首页注册，挂在 `a-share`）

| 榜 | dataset / params | 列 | 行点击 |
|---|---|---|---|
| 人气 | `ths:hot-list` `{limit:100, period:'day'}` | 名次变化（delta）/ 涨跌；subtitle 归因 | 6 位代码 + 上游 `market` → `tencent:{sh,sz}<code>`（缺 `market` 时按代码段推） |

- 这条榜让发现页的热榜卡（同花顺前 10）与榜单页的「A 股 · 人气」（同花顺前 100）
  同源；两处的行点击走同一个映射（`client/instrument-link.ts`）。
- 首页已有 `parseHot` 的字段知识；只需把它包成描述符，不新增协议代码。
- 2026-11-29 补：原先「不点」是因为 THS 行没有稳定映射的保守判断；上游行自带
  `market`，按它拼腾讯 A 股 id。详情 tab 的东财 dataset 由核心从同一个 id 归一，
  不受 venue 选择影响。

### 6.3 可转债（`provider-sina` 浏览器半）

| 类目 | 榜 | dataset / params | 列 | 行点击 |
|---|---|---|---|---|
| 可转债 | 涨幅 | `sina:convertibles` `{limit:100, sort:'gainers'}` | 价格 / 涨跌 / 成交额（secondary） | 6 位代码 → `eastmoney.{sh,sz}.stock`，模板 `market:bond` |
| 可转债 | 成交额 | 同上，`sort:'amount'` | 同上 | 同上 |
| 可转债 | 跌幅 | 同上，`sort:'losers'` | 同上 | 同上 |

- 用新浪而不是东财的 `convertible-bonds`：后者没有当日涨跌幅，只有条款/溢价；榜单
  要的是涨跌/成交额。

### 6.4 期货（首页 fallback 注册）

| 类目 | 榜 | dataset / params | 列 | 行点击 |
|---|---|---|---|---|
| 期货 | 中金所 | `cffex:futures-daily` `{limit:4000}` | 收盘 / 涨跌（normalize 算）/ 成交量（secondary）/ 持仓（tertiary） | 不点 |
| 期货 | 上期所 | `shfe:futures-daily` `{limit:4000}` | 同上 | 不点 |
| 期货 | 郑商所 | `czce:futures-daily` `{limit:4000}` | 同上 | 不点 |
| 期货 | 能源中心 | `ine:futures-daily` `{limit:4000}` | 同上 | 不点 |

- 四家 provider 都是 host-only；首页只声明 dataset id、`itemsPath: 'rows'` 与
  `normalize`（`(close ?? settle) / prevSettle - 1`），不写交易所协议。
- 等其中一家有了客户端半，把这段目录迁过去，首页 fallback 删除；契约不变。

## 7 · 数据生命周期

### 7.1 预加载

- 榜单 tab 激活时：
  1. 只订阅当前类目当前榜；页面不活跃、类目不可见或文档隐藏时都不订阅；
  2. 不做相邻类目预取 —— 不可见的榜不订阅，点开时再订阅。
- 类目面板懒挂载：首屏只挂当前类目；点开新类目时组件才挂载，先骨架，再命中
  SQLite 缓存，最后由实时帧覆盖。访问过的类目留在 DOM 里，但不可见时不订阅。
- 切到另一个类目：若 `data.peek` 有 store 帧先同步画出来，否则先骨架/缓存；再订阅。
- 同一类目内切 chips：选中的榜立即订阅；未选中的不订阅。
- 类目条右侧的「榜单显示设置」按 localStorage 隐藏类目/榜；隐藏的类目不渲染，
  全部隐藏时保留齿轮与空态。
- 榜单 tab 不活跃（切到关注/发现等）时退订所有活订阅，保留缓存；回来先画缓存再订阅。
- 同一时刻的活订阅上限：当前榜 + 首页上还在轮询的卡片；没有榜单预取。
  poller。这样不会把 hub 的 64 topic / 32 poller 上限吃满。
- 断线/上游重试时保留旧行并标 `stale`；按 `minIntervalMs` 的 3×（地板 15s）本地
  标旧；`retry` 走 `data.refresh`，不重开订阅。

### 7.2 分段加载（“无限加载直到全部”）

- 一次读完整榜单（`limit: 100` 或期货的 4000），行在内存里。
- 首次渲染 `revealSize`（20）行；列表底部哨兵进入视口就再加 20，直到全部显示。
- 表尾：
  - 还有未显示的行：不画“加载更多”按钮，哨兵自动触发（滚动/触底）；
  - 全部显示：`已加载全部 {count} 条`；
  - 首帧还没到：骨架 + `正在加载`。
- 切换 chips / 类目回来保留 reveal 进度；新数据帧替换行时不把进度重置。
- 期货的 `limit: 4000` 是上游上限，不是实际行数（各所合约数通常数百）。v1 不做
  虚拟化：最坏情况下一次性把实际行数都渲染进 DOM；e2e 以实际行数为验收。若某所真的
  超过 1500 行且滚动明显卡顿，再单开窗口化 ticket。

### 7.3 数据态

| 状态 | 界面 |
|---|---|
| loading（无缓存） | 6 行骨架 + `正在加载…`（sr-only 也要有） |
| ready | 行；若有缓存且还没收到实时帧，表尾标 `上次更新 HH:MM` |
| stale（宿主帧带 `stale`） | 行保留，表尾标 `旧数据` |
| empty | `暂无数据` |
| unavailable（载荷点名这一组没取到） | `数据暂不可用` + `重试`；不画成 `暂无数据` |
| error（无数据） | 原因 + `重试`（重试走同一条 dataset key） |
| error（有缓存） | 行保留，表尾标 `更新失败` + 重试 |
| 无任何榜单条目 | `还没有榜单` |

- 首帧 10s 看门狗：到时仍无帧 → error，不永远转圈。
- `retry` 清该榜缓存并重新订阅。

### 7.4 为什么不做 dataset 分页

- 榜单 A 口径下每条榜最多 100 行（期货 4000，一次全表），单份载荷在 512 KiB 内。
- dataset hub 每个不同 `params` 是一个 topic，上限 64、空 topic 只留 30s；逐页
  offset 翻 50 页会挤掉别的卡片/自选的订阅。
- 现有 dataset 都没有 offset/cursor 参数；为这一个页面给核心加通用分页，会把
  “provider 约定”变成“所有 provider 都要遵守的契约”，收益不成比例。
- 将来若真要做全市场（A 股 5000+），先加**描述符级** `paging` 约定，再考虑提升成
  `DatasetInfo` 元数据；页面结构不用重做。

## 8 · 界面

```
tabpanel「热榜」
├─ 二级 tablist: A股 | 板块 | ETF | 可转债 | 期货 | 港股 | 美股   (横向，可滑)
├─ chips（>1 条榜时）: 涨幅 | 人气 | 主力净流入 | 涨停 | 龙虎榜
├─ 列表
│  ├─ 行: # | 名称/代码 | 主指标 | 次指标 …        (可点行进标的详情)
│  ├─ (subtitle: 归因 / 领涨股 / 连板)
│  └─ 哨兵: 滚到底自动加下一段
└─ 表尾: 正在加载… / 已加载全部 N 条 / 上次更新 HH:MM / 旧数据 / 重试
```

- 二级 tablist 不复用首页的粘滞壳：首页顶层 tab 条已经 `position: sticky`，两个 sticky
  会叠在一起。v1 的类目条随内容滚走；切类目时把首页根滚回顶部（与首页切 tab 的
  `resetScroll` 同一条行为）。
- chips 用 `aria-pressed` 按钮组；类目用 `TabList`（host 原语，roving tabindex）。
- 行：可点的用 `<button>`，不可点的用 `<div>`；不要画“可点但没反应”的假按钮。
- 窄容器（≤ 520px）只留 primary 列；≤ 720px 再去掉 tertiary；名称截断，代码在名称下方。
- 触控目标：可点行 ≥ 40px 高。
- 空/错/骨架都有可断言文本；不使用只有视觉的状态。
- 样式全部走 `.dsh-invest-home-ranking-*`；主题令牌走 `--home-*`；容器查询，不用视口
  media query。
- 复用 `card.retry` / `card.loading` 等既有文案；新增的字典 key 见 §9。

## 9 · 改动清单

### 首页（`packages/dsh-invest-home`）

- 新增 `src/shared/rankings.ts`：类目种子表（id/label/order）。
- 新增 `src/client/rankings/`：
  - `types.ts`：`RankingEntry` / `RankingColumn` / `RankingPanelProps` / `RankingRow` /
    `RankingFeedState`（纯类型，供 service 再导出）；
  - `read.ts`：读账本、按 `id` 遮蔽、按 `category` 分组、校验（未知类目缺 label/order
    就跳过）、排序；
  - `format.ts`：price/percent/money/integer/delta 文本与 tone；
  - `feed.ts`：`useRankingFeed`（订阅、首帧看门狗、normalize/排序、缓存、重试）；
  - `panel.tsx`：通用面板（骨架/行/哨兵/表尾/状态）；
  - `page.tsx`：类目 TabList + chips + 各面板 + 预加载调度；
  - `builtin.ts`：期货四条 + 同花顺人气一条的首页 fallback 描述符（只声明 dataset/
    列/normalize，不写交易所协议）。
- `src/client/constants.ts`：`HOME_RANKINGS_SLOT`。
- `src/client/service.ts`：导出 `HomeRankingsSlotName` 与上述纯类型（只 type）。
- `src/client/index.tsx`：
  - 注册热榜 tab（id `hot`，order 40，priority -1，label 复用 `tab.hot`，children 声明
    rankings 席位）；
  - 移除 `home:hot` 页面注册、`HOT_PAGE_KIND` / `makeHotPage` 接线；
  - 注册首页 fallback 榜单（同花顺人气、期货四家）；
  - `INVEST_HOME_FEATURES` 加 `'rankings'`。
- `src/index.ts`（host）：`dsh-invest-home:hot` 卡去掉 `target`（不再压页面栈）。
- 删除：`src/shared/hotboard.ts`、`src/client/hotboard/hot-page.tsx`。
- 移动：`src/client/hotboard/cards/hot-rank.tsx` → `src/client/discover/cards/hot-rank.tsx`；
  `src/client/hotboard/rows.ts` → `src/client/discover/hot-rows.ts`。
- `src/client/i18nZh.ts` / `i18nEn.ts`：新增
  `tab.hot`（复用旧 key）/ `ranking.categories` / `ranking.chips` / `ranking.list` /
  `ranking.empty` / `ranking.noData` / `ranking.loading` /
  `ranking.allLoaded` / `ranking.updatedAt` / `ranking.cachedAt` / `ranking.stale` /
  `ranking.updateFailed`。
- `src/client/styles.ts`：`.dsh-invest-home-ranking-*` 全套 + 窄容器规则。
- 测试：`tests/client/rankings/{read,format,feed,panel,page}.spec.*`、
  `tests/client/apply.spec.tsx`（榜单 tab 与席位声明、旧页面不再注册）、
  `tests/client/discover/hot-card.spec.tsx`（原 hotboard/cards 改名，去掉「查看更多」）、
  `tests/client/styles.spec.ts`（新类名前缀）。
- e2e：删 `e2e/home/04-trending.spec.ts` / `08-trending-wide.spec.ts`；新增
  `04-ranking.spec.ts` / `08-ranking-wide.spec.ts`（见 §10）。

### 东财（`provider-eastmoney`）

- 新增 `src/client/rankings.tsx`：A 股 4 条、板块 3 条、ETF 3 条、港股 2 条、美股 2 条；
  行点击用现有 `venueOfCode` / 代码段映射；每条榜按 §5.3 把描述符挂在面板组件上。
- `src/client/index.tsx`：在 `apply` 里注册（`slots.inject(HOME_RANKINGS_SLOT, ...)`）。
- 新增/扩展测试：注册的榜单 id、dataset/params、行点击映射。
- CHANGELOG/README 补一句。

### 新浪（`provider-sina`）

- 新增 `src/client/rankings.ts`：可转债 3 条；行点击映射 `11/12` → 东财 stock venue
  + `market:bond`。
- `src/client/index.ts`：注册。
- 测试：注册内容与行点击映射。
- CHANGELOG/README 补一句。

### 文档

- 本设计稿；`packages/dsh-invest-home/README.md` 的「热榜」章节改写成分类榜单
  （tab 仍叫热榜）；
  `CHANGELOG.md` 的 Unreleased；`.dsh/skills/.../03-provide-ui/home.md` 增加榜单席位
  与描述符说明。

## 10 · 验证

单测（只跑本包相关文件）：

- `read`：已知/未知类目、同 id 遮蔽、未知类目缺 label/order 跳过、排序。**账本条目
  必须按宿主真实形状构造**（`options` 只有 `id/order/priority`，描述符在
  `component.ranking`）；另加一条反例：描述符塞在 `options` 里的条目被当成缺失并跳过。
  这条防的是“测试假账本保留了任意字段、生产被 `StoredEntry` 白名单丢掉”的假绿。
- `format`：涨跌正负/零/缺值、金额单位、delta、整数分组。
- `feed`：首帧、10s 看门狗、错误重试、normalize/排序、缓存与 stale。
- `panel`：骨架/空/错、reveal 递增、全部加载完的表尾、行点击。
- `page`：类目 tablist、chips、预加载顺序、切类目保留 reveal、无条目空态。
- `apply`：榜单 tab 的 order/priority/children；旧 `home:hot` 页面不再注册。
- provider：注册的 id/params/列/行点击。
- styles：新类名前缀；i18n 两份字典 parity。

e2e（用真实公开端点；只断言形状/计数/文案，不绑定名次）：

- 打开首页 → 点「榜单」→ A 股默认榜出现 ≥ 10 行、涨跌幅是形状、切「板块」有行、
  切「ETF」再切 chips 有行。**这条必须真的经过 provider 的 `slots.register`**（东财
  注册的 A 股涨幅），不能只靠测试假账本；这是 §5.1 那条白名单约束的端到端证明。
- 滚到底 → 表尾 `已加载全部 N 条`，行数到 N。
- 窄屏（390）与宽屏各截一张；深色可读；行点击能进标的详情（A 股涨幅第一行）。
- 数据源缺失时（可选）类目里给可重试错误，不空白。

提交前只跑三个包各自的 build/typecheck/verify 与上面的单测；`pnpm run check:all` 留到 push 前。

## 11 · 后续（不在本轮）

1. **`hotboard` 板的收尾**：`HomeBoard` 只剩 `'discover'` 后，删掉
   `HOME_HOTBOARD_SLOT` / `HOME_HOTBOARD_CARDS_SLOT`、`BOARD_NAMES.hotboard`、
   `layout-db`/`routes`/`actions` 的 board 分支与对应测试。当前保留是为了不把
   布局库/路由的兼容面一起动。
2. **基金**：需要一个新的列表型数据源（按新 provider 准入），再注册一条
   `category: 'fund'` 的榜。
3. **指数/加密/黄金**：同样是新增条目，不改页面。
4. **发现页热榜卡的跳转**：如果要在卡片上点进榜单页，加一个
   `HomeCardTarget = { kind: 'home-tab', tabId, ... }` 并让首页切 tab；v1 先不做。
5. **dataset 分页**：只有出现第二个需要任意 dataset 翻页的消费者时再做；先走
   描述符级约定。

## 12 · 待批准的三个默认决定

1. tab 叫「热榜」（id `hot`），保留旧名。
2. 发现页热榜卡不再有「查看更多」，旧 `home:hot` 整页删除。
3. 基金 v1 不放；期货四家由首页 fallback 注册。
