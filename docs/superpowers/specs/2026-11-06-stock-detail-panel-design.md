# 标的详情侧栏面板（资讯 / 简况 / 盘口）设计

> 日期：2026-11-06 · 状态：待评审
> 读者：接手的 builder。决策来源：**【用户】**＝提问方当场拍的；**【我的判】**＝代拍的；
> **【代码】**＝本地逐行核实过的现状。
> 相关：[06 插件契约](../../architecture/06-plugin-contract.md)、
> [17 数据源插件](../../architecture/17-data-source-plugins.md)、
> [05 数据基础架构](../../architecture/05-data.md)。

## 0 · 一句话

在 Vela 右侧加一个**核心自带的**「标的详情」面板：标题位置是 `资讯 / 简况 / 盘口`
三个 tab；面板本身只负责编排与状态，三类数据由一个新增的宿主注册面
**`ctx.investDetails`** 提供——腾讯 `dsh-invest-provider-tencent-finance` 供实时五档，
东方财富 `dsh-invest-provider-eastmoney` 供个股新闻与 F10。

## 1 · 现状（代码）

### 1.1 面板接缝已经有了

【代码】Vela 0.8.4 的 `SidePanelDescriptor` 给 `mount(ctx, body, header)`，其中
`header` 有 `slot`（标题与关闭按钮之间的弹性区域）和 `setTitle()`；`title: ''` 会
把标题元素隐藏（`.vela-panel-title:empty { display: none }`，Vela 的 `SidePanel` 类）。
所以「标题位置就是三个 tab」不需要改 Vela，只要：

1. `header.setTitle('')`；
2. 把 tab 条放进 `header.slot`；
3. 面板正文自己渲染当前 tab。

【代码】核心已经在用这条接缝：`packages/dsh-invest/src/client/chart/extensions.ts`
里 `registerSidePanel` 注册了交易、日记、Pine，以及走新贡献面的自选面板。
`chartContributionRegistry.panel` 也支持 `fill`（松开 Vela body 的 padding/overflow）。

### 1.2 数据面只有行情 K 线

【代码】今天 provider 插件能提供的数据面只有：

- `ctx.investSources`（`investSources.register`）：K 线 venue；
- `ctx.investLakeVenues`：行情湖驱动；
- `ctx.investExecutors` / `ctx.investExchanges`：交易；
- `ctx.invest.charts`：图表侧 provider 注册（`create` 无消费者，见 U-12）。

资讯、F10、盘口**没有契约**。`WatchlistQuote` 只有由日线/分钟线派生的价格摘要，
它的 `panel` 字段也仍是派生行情，不是真盘口；自选详情页明确拒绝伪造五档
（`docs/watchlist/features.md`、`packages/dsh-invest-watchlist/src/client/styles.ts`
的注释）。

### 1.3 已有的两条取数纪律

【代码】provider 只能拿到核心的 `FetchJson` 端口（`host/providers/types.ts`、
`host/feed/index.ts`），出站经过宿主代理、并发闸、失败退避与计量。
【代码】`createInvestHandler` 在 `/data/*`、`/lake/*`、`/watchlist/*`、`/trading/*`
上已经有路由分派、loopback 门与错误信封。

本设计沿用这两条：**provider 不自己造 fetch，面板不直连上游**。

## 2 · 目标 / 非目标 / 反目标

**目标**

1. Vela 右侧出现「标的详情」面板，标题位置是 `资讯 / 简况 / 盘口` 三个可切换 tab。
   面板对**所有标的**都打开；有没有数据由 provider 的 `accepts` 回答。
2. 面板跟随当前标的；切标的后三个 tab 都重新取数，并保留当前 tab。
3. 新增宿主注册面 `ctx.investDetails`，provider 包可以按 section 提供
   `news / profile / depth`；同一 section 可以有多个 provider，按优先级取第一个可用。
   契约本身**与市场无关**：`venue/ticker` + 结果模型能表达 A 股、ETF、港股、美股、
   加密、期货。
4. 本次先接真实源（沪深 A 股）：
   - 盘口：腾讯 `qt.gtimg.cn` 的实时五档 + 快照统计；
   - 资讯：东方财富个股新闻；
   - 简况：东方财富 F10（公司概况 / 发行上市 / 板块 / 题材 / 财务 / 预测 /
     机构观点 / 股东 / 分红 / 主营构成 / 经营评述 / 公告 / 简介 / 经营范围）。
5. 失败态可重试、空态有文本、陈旧行情说得出来；绝不编造盘口或财务数字。
6. 面板不可见时停止轮询；切走后不留下仍在跑的请求。
7. tab 选择持久化到当前 `chart.json` 的扩展袋，刷新/重开面板回到原 tab。

**非目标**

- 主实现先交付沪深 A 股的两个 provider；**其余市场不是不做，而是拆成并行的
  子 agent 任务**。ETF / 港股 / 美股 / 加密 / 期货的 provider 按 §11 的交接单
  分别扩，核心/面板/契约不设市场白名单。交付时以各 provider 的 README 为准。
- 不做完整三张表、完整高管名单、公告全文、研报全文；F10 做到 §5.3 列出的那些段，
  研报只放标题/机构/评级。
- 不做逐笔成交、分时图、Level-2、资金流。
- 不做新闻搜索、跨源去重、多源聚合排序；一个 section 一次只用一个 provider
  （多注册是**回退**，不是合并）。
- 不新建 `dsh-invest-news` / `dsh-invest-fundamentals` 包；本次是核心的通用详情面 +
  现有 provider 的第一批数据格。
- 不做浏览器直连；所有出站仍经宿主。

**反目标**（做到了也算失败）

- 没有数据时画一条假的五档/假的财务表。
- 面板可见性判断只靠 `onOpen`，关闭后轮询继续跑。
- 一个 provider 的坏数据把另外两个 tab 或整张图拖垮。
- 把东财的 `secid`、腾讯的字段下标之类协议知识写进核心。
- 为了详情面板恢复 Vela 的浏览器直连 provider。

## 3 · 方案与选择

### A. 核心面板 + 新 `ctx.investDetails` 注册面；腾讯供盘口、东财供资讯/F10（已选）

- 面板归核心，任何标的都能打开；数据按 section 路由。
- 两个现有 provider 包各加一个详情 provider，不新建包。
- 代价：东财包从「ETF 源」扩成「ETF + A 股资讯/F10」，要改包描述与 README。

### B. 新子插件 `dsh-invest-stock-detail` 出面板块

- 更符合「核心只留位子」的长期方向，面板可独立发版。
- 代价：多一个包、多一条安装/发布链；只装核心时看不到面板，和「dsh-invest 里
  加一个 sidepanel」的预期不符。

### C. 三类数据全部塞进东财 provider

- 接线最少。但东财 `push2` 盘口在当前网络实测直接空响应（`stock/get` 四台镜像
  全空），不可靠；也失去「腾讯供实时盘口、东财供资讯/F10」的天然分工。

**【用户】选 A。** 本设计按 A 展开。

## 4 · 契约

### 4.1 共享类型（`src/shared/detail.ts`，双半共享）

```ts
export type DetailSection = 'news' | 'profile' | 'depth';

export interface DetailQuery {
  /** 图表侧的 venue，已去掉 `.HOST` 并小写（`tencent` / `eastmoney` / `sse` / `szse`）。 */
  readonly venue: string;
  /** 图表侧的 ticker 原文（`600519` / `sh600519` / `510300`）。 */
  readonly ticker: string;
  /** 当前界面语言；provider 据此给标题与错误说明。 */
  readonly locale: 'zh' | 'en';
  /** news 的每页条数；其余 section 忽略。 */
  readonly limit?: number;
  /** news 的翻页游标；provider 自定义，核心只透传。 */
  readonly cursor?: string;
}

/** 出站请求的初始化面（`FetchJsonInit` 的结构子集，不 import host 类型）。 */
export interface DetailHttpInit {
  readonly method?: string;
  readonly headers?: Record<string, string>;
  readonly body?: string;
}

/**
 * 出站 JSON 读取面。
 *
 * 这是 `host/feed/index.ts` 的 `FetchJson` 的**结构重述**，不是 import：
 * `src/shared/**` 是双半共享的纯类型层，不能依赖 host 目录。宿主实现
 * （代理 / 计量 / 退避 / 并发闸）在结构上直接赋给这个类型。
 */
export type DetailFetchJson = (
  url: string,
  init?: DetailHttpInit,
) => Promise<{ readonly status: number; readonly body: unknown }>;

export interface DetailPorts {
  /** 宿主唯一出站面：代理 / 并发闸 / 退避 / 计量都在里面。 */
  readonly fetchJson: DetailFetchJson;
  readonly now: () => number;
  readonly warn: (message: string) => void;
}

export type DetailErrorCode =
  | 'not-covered'      // 这个源没有这只标的 / 这一类数据
  | 'rate-limited'     // 上游限速（可重试）
  | 'upstream-error'   // 上游坏了 / 响应不认识（可重试）
  | 'bad-args'         // 调用参数不合法
  | 'unavailable';     // 源暂时不可用（未配置 / 被停用）

export type DetailResult<T> =
  | {
      readonly ok: true;
      readonly data: T;
      /** 数据点的时间（不是取数时间）。行情用交易所时间，F10 用最近报告期。 */
      readonly asOf: number;
      /** 源自己声明「这份不是实时的」。 */
      readonly stale?: boolean;
    }
  | {
      readonly ok: false;
      readonly code: DetailErrorCode;
      readonly message: string;
      /** 缺省：not-covered / bad-args 为 false，其余为 true。 */
      readonly retryable?: boolean;
    };
```

**为什么 provider 返回结果对象而不是抛错**：核心要在多个 provider 之间回退，
「没这只票」是正常分支，不是异常；结果对象也让 `retryable` 与机器码一起过 wire。

**为什么 `asOf` 不在成功结果外面**：不同 section 的「数据点」不同（行情时间 /
新闻时间 / 报告期）；核心的 `fetchedAt` 回答「什么时候取到」，两者不能混。

### 4.2 三类数据

```ts
export interface NewsItem {
  /** provider 内稳定；没有自然 id 时由 url/title+time 派生。 */
  readonly id: string;
  readonly title: string;
  readonly summary?: string;
  /** 媒体名（东财的 `mediaName`）。 */
  readonly source: string;
  /** epoch 毫秒。 */
  readonly publishedAt: number;
  /** 只允许 http(s)；没有合法外链时省略。 */
  readonly url?: string;
  readonly kind?: 'news' | 'announcement' | 'research';
}

export interface NewsFeed {
  readonly items: readonly NewsItem[];
  /** 下一页游标；没有更多时省略。 */
  readonly nextCursor?: string;
}

export interface ProfileFact {
  readonly label: string;
  readonly value: string;
}

export type ProfileSection =
  | {
      readonly id: string;
      readonly title: string;
      readonly kind: 'facts';
      readonly facts: readonly ProfileFact[];
    }
  | {
      readonly id: string;
      readonly title: string;
      readonly kind: 'table';
      readonly columns: readonly string[];
      readonly rows: readonly (readonly string[])[];
      readonly note?: string;
    }
  | {
      readonly id: string;
      readonly title: string;
      readonly kind: 'text';
      readonly text: string;
    };

export interface ProfileDocument {
  /** 公司简称（面板标题优先用它）。 */
  readonly title: string;
  /** 代码 + 市场 / 行业，一行。 */
  readonly subtitle?: string;
  readonly updatedAt?: number;
  readonly sections: readonly ProfileSection[];
  /** 可选段读取失败时的可读说明；整体仍然是 ready。 */
  readonly warnings?: readonly string[];
}

/** 一档。`volume` 统一成「股/份」，不是手。 */
export interface DepthLevel {
  readonly price: number;
  readonly volume: number;
}

export interface DepthSnapshot {
  /** 标的名称（腾讯 JSON 里能拿到 UTF-8 名称时给）。 */
  readonly name?: string;
  readonly last?: number;
  readonly prevClose?: number;
  readonly open?: number;
  readonly high?: number;
  readonly low?: number;
  readonly change?: number;
  /** 百分数：`1.5` 表示 +1.5%。 */
  readonly changePct?: number;
  /** 成交量（股/份）。 */
  readonly volume?: number;
  /** 成交额（计价货币）。 */
  readonly turnover?: number;
  /** 换手率（百分数）。 */
  readonly turnoverRate?: number;
  readonly limitUp?: number;
  readonly limitDown?: number;
  readonly currency?: string;
  /** 行情时钟的 IANA 时区（`Asia/Shanghai` / `America/New_York`）；缺省按浏览器。 */
  readonly timezone?: string;
  /** 买一→买五；缺档时数组短，不补 0。 */
  readonly bids: readonly DepthLevel[];
  /** 卖一→卖五；同上。 */
  readonly asks: readonly DepthLevel[];
  /** 源自己说「不是实时」（停牌 / 废码 / 收盘后定格）。 */
  readonly stale?: boolean;
  readonly note?: string;
}
```

### 4.3 provider 接口（`src/shared/detail.ts`）

```ts
export interface DetailProvider {
  /** 必须 `<plugin>:<local>`；核心校验。 */
  readonly id: string;
  /** 来源展示名（双语）；面板在「来源」处显示。 */
  readonly label: LocalizedText;
  /** 同一 section 多个 provider 时的排序，小的先；缺省 100。 */
  readonly priority?: number;
  /** 这个源认不认这只标的。必须纯、快、不抛。 */
  accepts(query: { readonly venue: string; readonly ticker: string }): boolean;
  news?(query: DetailQuery, ports: DetailPorts): Promise<DetailResult<NewsFeed>>;
  profile?(query: DetailQuery, ports: DetailPorts): Promise<DetailResult<ProfileDocument>>;
  depth?(query: DetailQuery, ports: DetailPorts): Promise<DetailResult<DepthSnapshot>>;
}

export interface DetailProviderInfo {
  readonly id: string;
  readonly label: LocalizedText;
  readonly sections: readonly DetailSection[];
  readonly priority: number;
}

export interface InvestDetailsRegistry {
  register(provider: DetailProvider): () => void;
  /** wire 安全的投影：没有函数，可给诊断/设置页用。 */
  list(): readonly DetailProviderInfo[];
  /** 按 accepts 过滤后的候选，已按 priority + 注册序排序。 */
  providers(query: { readonly venue: string; readonly ticker: string }): readonly DetailProvider[];
  /** 单调递增；缓存签名/诊断用。 */
  signature(): string;
}
```

校验规则（注册时抛错，与 `shared/registry.ts` 一致）：

- `id` 必须带冒号，且 `:` 前非空；
- 至少实现 `news` / `profile` / `depth` 之一；
- `label.zh` / `label.en` 非空；
- 同 id 第二次注册抛错；
- disposer 幂等且做身份检查（复用 `createRegistry` 的语义）。

### 4.4 HTTP 路由

```
GET /dsh-invest/detail/:venue/:ticker/:section
```

- `section ∈ {news, profile, depth}`，其它 → 404 `not-found`；
- query：`locale=zh|en`（缺省 `zh`）、`limit`（news，1–50，缺省 20）、`cursor`（news）；
- 只允许 GET/HEAD；loopback 门沿用 `createInvestHandler`；
- 成功：

```json
{
  "ok": true,
  "section": "depth",
  "source": { "id": "tencent:depth", "label": { "zh": "腾讯行情", "en": "Tencent Finance" } },
  "asOf": 1793865600000,
  "fetchedAt": 1793865601234,
  "stale": false,
  "data": { "...": "section 对应类型" }
}
```

- 失败：

```json
{ "ok": false, "code": "not-covered", "message": "该标的还没有资讯数据源。", "retryable": false }
```

HTTP 状态映射：

| `code` | HTTP | retryable 缺省 |
|---|---|---|
| `not-covered` | 404 | false |
| `bad-args` | 400 | false |
| `rate-limited` | 429 | true |
| `upstream-error` | 502 | true |
| `unavailable` | 503 | true |

信封：`/detail` 加入 `sendError` 的扁平 `{ code, message }` 列表（与 `/watchlist` 一致），
不用 `{ error: { ... } }`。

**接线**：`InvestHandlerExtras` 新增

```ts
detail?: DetailService;
```

`DetailService` 由 `apply` **只建一次**（缓存与单飞必须是进程级的，不能按请求建）：

```ts
export interface DetailService {
  /** 选择 provider、读缓存/单飞、归一错误；`hints` 只用于取本工作区的出站面。 */
  read(
    section: DetailSection,
    query: DetailQuery,
    hints: WorkspaceHints,
  ): Promise<DetailResponse>;
}

export function createDetailService(deps: {
  readonly registry: InvestDetailsRegistry;
  /** 每个请求按工作区取同一个出站面；调用方已经接好代理/闸/计量。 */
  readonly fetchJsonFor: (hints: WorkspaceHints) => Promise<DetailFetchJson>;
  readonly now?: () => number;
  readonly warn?: (message: string) => void;
}): DetailService;
```

`apply` 里的实现：

```ts
const detailService = createDetailService({
  registry: detailRegistry,
  fetchJsonFor: (hints) => runtime.fetchJson(hints),
  warn: (message) => console.warn(`[dsh-invest] ${message}`),
});
// ...
extras: { detail: detailService }
```

`extras.detail` 缺席（旧部署/精简部署）→ 503 `not-implemented`，不是 404。路由处理
函数与现有 `/data`、`/watchlist` 一样返回 `Promise<boolean>`：接住了返回 `true`，
路径不匹配返回 `false`。

### 4.5 选择、缓存、单飞、错误

**选择**（核心，不在 provider）：

1. `registry.providers({ venue, ticker })` → 过滤 `accepts`，按 `priority` 升序、同分按
   注册序；`accepts` 抛错按 `false`（插件 bug 不该变成路由 500）；
2. 过滤掉没有当前 `section` 方法的；
3. 依次调用；`ok:true` 立即返回；provider 抛错折成 `upstream-error` 后继续下一个；
4. 失败的候选：记住第一个非 `not-covered` / `unavailable` 的错误，继续试下一个；
5. 全部失败：有记住的返回它；否则返回 `not-covered`，消息说清「这个标的还没有
   哪一类数据源」。

**缓存**（核心，进程级；挂在上面那个 `DetailService` 实例上，不按请求重建）：

| section | TTL | 理由 |
|---|---|---|
| `depth` | 2s | 首屏 + 宿主推送（Binance WS 实时，REST 源 3s），缓存只吸收同一 tick 的重复读 |
| `news` | 60s | 新闻列表一分钟内不会变 |
| `profile` | 10min | F10 是低频数据，且东财要串行 5 枪 |
| `maxEntries` | 96 | 一个进程里同时打开的标的不会超过这个量级 |

- key：`section \0 venue \0 ticker \0 locale \0 limit \0 cursor`；
- **只缓存成功结果**；失败不缓存（重试必须真的打到 provider）；
- 同一个 key 并发只打一次（单飞），失败时所有等待者拿同一个结果；
- 缓存跨工作区共享（公开数据）；代理/设置在出站端口里按工作区解析；
- 命中缓存时 `fetchedAt` 保持写入时刻，`asOf` 保持数据点时刻。

**超时**：provider 自己用 `ports.fetchJson` 的 10s 超时；核心不再套一层，避免
「F10 串行 5 枪」被外层 10s 砍断。路由整体不设额外超时（Node 请求生命周期由宿主管）。

**诊断**：核心在 provider 抛错时 `warn` 一行 `详情 <section> <providerId>: <message>`，
对用户只回一句可读的失败说明。

## 5 · 内容编排

### 5.1 面板骨架

```
┌ 标的详情 ──────────────────────────────────────────────┐
│ [资讯] [简况] [盘口]                            ×  ⤢   │  ← header.slot；title 清空
├────────────────────────────────────────────────────────┤
│ 贵州茅台 600519 · 来源 东方财富        更新 14:32:05    │  ← meta 行
│                                                        │
│  · 11-03 16:33  东财研究  白酒板块三季报...            │
│  · 11-03 14:10  证券时报  茅台批价...                  │
│  ...                                                   │
└────────────────────────────────────────────────────────┘
```

- 面板 id：`dsh-invest-stock-detail`（顶层持久化 key，不沿用别的面板 id）；
- `order: 13`（自选 10、交易 11、日记 12）；
- `width: 360`，`minWidth: 320`，`maxWidth: 640`，`resizable: true`，
  `maximizable: true`；
- 面板自己管滚动：mount 里把 Vela body 的 padding/overflow 松开，销毁时还原
  （直接 `registerSidePanel`，不走贡献面的 `fill`）；
- 声明 `title: copy('标的详情', 'Details')`（顶栏按钮的 tooltip 用它）；
- header 标题清空，tab 条占 `header.slot`；关闭/最大化按钮仍是 Vela 的；
- 默认 tab：`资讯`；`tabStore` 读到合法值时以它为准。

meta 行（固定在内容顶部，不随 tab 滚走）：

- 左：`name ?? ticker` + `ticker`（名称未到时只显示 ticker）+ `· 来源 <label>`；
- 右：`更新 HH:mm:ss`；`stale` 时换成 `行情时间 MM-DD HH:mm` 并加警示色；
- 右侧一个刷新按钮（当前 tab 的 `force` 重取）。

### 5.2 资讯

- 每页 20 条；列表项：标题（最多 2 行）、`来源 · 相对时间`、摘要（最多 2 行）；
- 有合法 `http(s)` URL 时整项是 `<a target="_blank" rel="noopener noreferrer">`；
- 底部「加载更多」：仅当 `nextCursor` 存在；加载时禁用并显示「正在读取…」；
- 空：`暂无相关资讯。` + 刷新；
- 失败：错误码 + 可读说明 + 重试（`retryable` 才显示重试，但 `not-covered` 也保留
  重试入口，因为用户可以后装 provider）；
- 不自动轮询；切回 tab 时若已加载且 <60s 不重取。

### 5.3 简况

按 provider 给的 `sections` 顺序渲染，每段：

- `facts`：两列定义列表（`label` 左、`value` 右；窄宽度下换行）；
- `table`：横向可滚动的 `<table>`，表头 + 行；单元格原样文本（provider 已格式化）；
- `text`：段落，保留换行；
- 段标题是 `h3`；`warnings` 作为底部警示条 + 「重试」；
- 不自动轮询；切回 tab 时若已加载且 <10min 不重取。

本次东财 provider 的 section 顺序（共 15 段；前 3 段默认展开，其余折叠，段头可点开；
顶部有「全部展开 / 全部收起」）：

1. **公司概况**：公司全称、证券简称、证券代码、上市市场、证券类型、所属行业
   （东财 / 证监会）、注册地址、办公地址、公司网址、电子邮箱、联系电话、董事长、
   总经理、董秘、法人代表、员工人数、注册资本。
2. **发行上市**：成立日期、上市日期、发行价、发行数量、发行市盈率、实际募集资金、
   上市首日开盘/收盘/最高、首日换手率。
3. **所属板块**：`ssbk` 的板块名 + 排名（最多 12 个）。
4. **核心题材**：`hxtc` 的 `KEYWORD` + `MAINPOINT_CONTENT`（最多 8 条）。
5. **主要财务指标**：`OperationsRequired.zyzb` 最近 6–9 个报告期的表（报告期、营业收入、
   营收同比、归母净利润、净利同比、扣非净利、EPS、ROE、毛利率、净利率、资产负债率、
   每股经营现金流）。
6. **盈利预测**：`jgyc` / `yctj_chart` 的年度 EPS / PE / 净利润预测（最多 4 年）。
7. **机构观点**：`ybzy` 最近 8 条（发布日期、机构、评级、标题）。
8. **股东结构**：`gdrs[0]` 的股东户数/户均持股、`sjkzr` 控股股东、`sdltgd` 十大流通
   股东表、`ltgf` 股本结构。
9. **分红送转**：`fhyx` 最近 6 次（公告日期、分配方案、进度、股权登记日、
   除权除息日）。
10. **主营构成**：`BusinessAnalysis.zygcfx` 最新报告期的产品/地区构成表（名称、收入、
    占比、毛利率）。
11. **经营评述**：`BusinessAnalysis.jyps` 文本。
12. **最新公告**：`OperationsRequired.zxgg` 最近 5 条（日期、标题；不内嵌全文）。
13. **公司简介**：`ORG_PROFILE` 文本。
14. **经营范围**：`BUSINESS_SCOPE` / `zyfw` 文本。
15. **特色指标**：`tszb` 的指标名、值、单位、来源（最多 5 条；没有就省略这一段）。

`ProfileSection` 的 `facts` / `table` / `text` 三种形状足够表达以上全部；不需要为
「公告列表」「研报列表」各加一种类型——它们都是两列表格。

### 5.4 盘口

顺序固定：

1. 快照统计（4 列 × 2 行，窄宽度自动 2 列）：
   `最新`、`涨跌`、`今开`、`昨收`、`最高`、`最低`、`成交量`、`成交额`、`换手率`；
   有涨停/跌停价时追加 `涨停`、`跌停`。
2. 五档梯子（默认 5 档；provider 给更多就画更多，最多 10）：
   - 卖五 → 卖一（价格从高到低），中间一条「最新价」分隔，买一 → 买五；
   - 每行：`卖5`、价格、量；价格右侧对齐，量右对齐；
   - 每行背景条按 `volume / maxVolume` 画，宽度 0–100%；
   - 缺失档位显示 `—`，不补 0；
   - **颜色跟随 Vela 当前的 up/down 设置**（见 §7.4），不在面板里写死
     `红涨绿跌`；`买/卖` 标签用中性色，只有价格按「相对昨收」的方向染色。
   - 有快照但两侧都空（指数/无深度标的）：统计照常显示，梯子换成
     `该标的暂无五档盘口。`；连快照都没有才走 `not-covered` 空态。
3. 底部：`来源 腾讯行情 · 行情时间 HH:mm:ss`；`stale` 时改为警示文案。

自动刷新：

- 只在 `tab === '盘口' && 面板可见 && !document.hidden` 时跑；
- 间隔 3s；失败退避 3→6→12→30s，成功后复位；
- 面板关闭 / 切 tab / 切标的 / 页面隐藏 → 立刻停；
- 重新可见 / 切回 tab → 立刻取一次，再恢复间隔。

### 5.5 状态与文案

每个 tab 独立四态：`loading | ready | empty | error`。

| 状态 | 界面 | 可断言文本 |
|---|---|---|
| loading | 骨架行 + 状态行 | `正在读取资讯…` / `正在读取简况…` / `正在读取盘口…` |
| ready | 内容 | — |
| empty | 空态卡 | `暂无相关资讯。` / `该标的暂无可展示的简况。` / `暂无盘口数据。` |
| error | 错误卡 + 重试 | 机器码 + 可读说明；`not-covered` 单独一句 |

- 错误卡用 `role="alert"`；
- 所有可重试失败都带「重试」按钮；重试只重取当前 tab；
- `stale` 不是错误：内容照常显示，meta 行加时间与「非实时」说明；
- 不落进「永恒转圈」：请求有 15s 客户端超时，超时折成 `upstream-error`。

## 6 · 真实数据源

### 6.1 腾讯盘口（`dsh-invest-provider-tencent-finance`）

新文件 `src/host/detail.ts`，注册 `id: 'tencent:depth'`。

**端点**

- 首次（也是名称来源）：
  `https://ifzq.gtimg.cn/appstock/app/fqkline/get?param=<sh|sz|bj><code>,day,,,1,qfq`
  → `data[<symbol>].qt[<symbol>]` 是 88 字段数组；名称在 `[1]`，是正确 UTF-8。
  首次请求同时用于第一屏盘口。
- 轮询（不占 K 线端的配额）：
  `https://qt.gtimg.cn/q=<symbol>&fmt=json`
  → `{ "<symbol>": [ ...88 字段... ] }`；名称会乱码（GBK 被按 UTF-8 解码），
  所以**不用它的 `[1]`**，名称用首次结果缓存。
- 首次 `fqkline` 失败（网络/上游/K 线端限流）**不阻断盘口**：回退到
  `qt.gtimg.cn` 取数，名称缺席；面板显示 ticker。首次成功后的轮询不再打
  `fqkline`，避免 K 线端的 600 次限流。

**字段映射**

| 数组下标 | 字段 | 归一化 |
|---|---|---|
| 1 | 名称 | 只取首次 `fqkline` 的；轮询忽略 |
| 3 | 最新价 | 元 |
| 4 | 昨收 | 元 |
| 5 | 今开 | 元 |
| 6 | 成交量 | 按代码段归一（见下） |
| 9,10 | 买一价、量 | 量按代码段归一 |
| 11,12 | 买二 | 同上 |
| … | 买三/四/五 | 下标 `13..18` |
| 19,20 | 卖一价、量 | 量按代码段归一 |
| … | 卖二/三/四/五 | 下标 `21..28` |
| 30 | 时间 | `YYYYMMDDHHmmss`，按 `Asia/Shanghai` 折 epoch |
| 31 | 涨跌额 | 元 |
| 32 | 涨跌幅 | 百分数 |
| 33 / 34 | 最高 / 最低 | 元 |
| 37 | 成交额 | 万元 → `×10_000` 元 |
| 38 | 换手率 | 百分数 |
| 47 / 48 | 涨停 / 跌停 | 元 |

**量单位**：本面板只接 A 股。腾讯的 `[6]` 与五档量并不总是「手」：
`688/689`（科创板）的计数单位已经是股，**不乘**；其余（主板/创业板）是手，`×100`。
这条只写在腾讯 provider 里，`DepthLevel.volume` 的出参永远是股。实测 `688017` 的
成交额/量比值约为价 ×1，而 `600519` 约为价 ×100，就是这条规则的证据。
ETF 的份/股规则不在本次范围，由 §11 的 ETF provider 自己归一。

- 买卖档：价格 `<= 0` 或量 `<= 0` 视为缺档，不放进数组；
- `stale`：`[37] == 0 && [3] == [4] && [3] > 0`（腾讯对停牌/废码会给一份定格报价），
  或数据点时间距 `now` 超过 5 分钟；`note` 写「无成交 / 非实时」；
- `asOf`：`[30]` 折出的 epoch；解析失败时退回 `now()`；
- `currency: 'CNY'`、`timezone: 'Asia/Shanghai'`；
- `accepts`：标的必须是沪深 A 股（裸 6 位、首位 `0` / `3` / `6`；`688/689` 也算）
  且 venue 在 `tencent / eastmoney / sse / szse` 里（同一个 A 股标的可能由不同图表源
  打开）。ETF（5/15/16/18）、B 股（9）、北交所（4/8/92）本次不提供盘口——面板给
  `not-covered`，不拿别的票的报价来顶。

**名称缓存**：模块级 `Map<string, string>`，key 是腾讯 symbol；首次 `fqkline` 成功后
写入，失败不写。测试导出 `resetTencentDetailCache()`。

### 6.2 东财资讯 / F10（`dsh-invest-provider-eastmoney`）

新文件 `src/host/detail.ts`，注册 `id: 'eastmoney:stock'`，同时实现 `news` 与
`profile`。

**标的范围**

- 只认沪深 A 股：裸 6 位，首位 `0` / `3` / `6`（含 688/689）；`sh`/`sz` 前缀先剥掉；
- venue 在 `tencent / eastmoney / sse / szse` 里；
- 不认 ETF（5/15/16/18）、B 股（9）、北交所（4/8/92）——东财 F10 对这些不保证，
  面板会显示 `not-covered`，而不是拿一只不相干的票的数据。

**资讯端点**

```
GET https://search-api-web.eastmoney.com/search/jsonp
    ?cb=
    &param=<JSON.stringify({
       uid: '', keyword: '<code>', type: ['cmsArticleWebOld'],
       client: 'web', clientType: 'web', clientVersion: 'curr',
       param: { cmsArticleWebOld: {
         searchScope: 'default', sort: 'default',
         pageIndex: <cursor|1>, pageSize: <limit|20>, preTag: '', postTag: ''
       } }
     })>
```

- `cb=` 留空 → 纯 JSON（实测）；
- 响应：`result.cmsArticleWebOld` 是文章数组（不是 `{list}`），`hitsTotal` 是总数；
- 字段：`date`（`YYYY-MM-DD HH:mm:ss`，按 `Asia/Shanghai`）、`title`、`content`、
  `mediaName`、`url`、`code`；
- title/content 去 HTML 标签；summary 截 200 字；`url` 只留 `http(s)`；
- `nextCursor`：`(pageIndex * pageSize < hitsTotal)` 时给 `String(pageIndex + 1)`；
- `asOf`：最新一条的 `publishedAt`，没有时 `now()`；
- 请求头：`User-Agent`（桌面 Chrome 字符串）、`Referer: https://so.eastmoney.com/`。

**F10 端点（串行 5 枪）**

| 段 | 端点 | 取什么 |
|---|---|---|
| 公司概况 + 发行上市 | `https://emweb.securities.eastmoney.com/PC_HSF10/CompanySurvey/PageAjax?code=SH600519` | `jbzl[0]`、`fxxg[0]` |
| 财务 / 预测 / 观点 / 公告 / 板块 / 题材 / 特色指标 | `https://emweb.securities.eastmoney.com/PC_HSF10/OperationsRequired/PageAjax?code=SH600519` | `zyzb`、`jgyc`、`yctj_chart`、`ybzy`、`zxgg`、`ssbk`、`hxtc`、`tszb` |
| 股东 / 股本 | `https://emweb.securities.eastmoney.com/PC_HSF10/ShareholderResearch/PageAjax?code=SH600519` | `gdrs[0]`、`sjkzr[0]`、`sdltgd`、`ltgf` |
| 主营构成 / 经营评述 | `https://emweb.securities.eastmoney.com/PC_HSF10/BusinessAnalysis/PageAjax?code=SH600519` | `zygcfx`、`jyps`、`zyfw` |
| 分红 | `https://emweb.securities.eastmoney.com/PC_HSF10/BonusFinancing/PageAjax?code=SH600519` | `fhyx` 最近 6 次 |

- 代码写法：`SH` / `SZ` + 6 位（`SH600519` / `SZ000001`）；
- 请求头：`User-Agent`、`Referer: https://emweb.securities.eastmoney.com/`；
- `CompanySurvey` 是**必需**：失败 → `ok:false, upstream-error`；
- 其余四段是**可选**：失败时跳过该段，往 `warnings` 里加一句，整体仍 `ok:true`；
  这样「公司概况读到了、财务暂时失败」不会让整块简况变成错误页；
- 每段只取需要的字段，**不把上游原始 JSON 透给客户端**；
- 数字统一在 provider 里格式化成字符串（`亿元` / `%` / `元` / `股`），UI 只排版；
- `OperationsRequired` 是 98KB 级的大响应，**只解析需要的 key**，不整份保留。

**限流**

- 东财请求走模块级串行队列：最小间隔 `1000ms` + `0–250ms` 抖动；
- `news` 与 `profile` 共用同一个队列（同一个源、同一张风控面）；
- 队列只串行东财请求，不阻塞腾讯盘口；
- 失败不重试（核心不缓存失败，用户点重试即可）；上游 429/5xx 在 `fetchJson` 的
  退避守卫里已经会被冷却。

**为什么 F10 不并发**：东财社区实测并发会触发 IP 级封禁；F10 是低频数据，
10 分钟缓存下串行 5 枪的 4–5s 只发生在第一次打开。前 3 段（公司概况/发行/板块）
先渲染？不——`profile` 是一次返回的，面板在 4–5s 内显示「正在读取简况…」，
不会先画一半再跳。

### 6.3 覆盖边界（诚实写出来）

- **主实现先覆盖沪深 A 股**。ETF、B 股、北交所、港股、美股、加密 → 在对应
  provider 落地前，三个 tab 都是 `not-covered`；面板照常打开，给可读的空态。
  **契约与面板本身不设市场白名单**：子 agent 只要给对应 provider 加 `accepts` 和
  section 方法，同一个面板就会出现数据（见 §11）。
- **资讯只有一个源**。东财被风控时 `news` 会失败；本次不接新浪 7×24 作为自动回退
  （它是个股相关过滤，不是同一份列表，语义不同）。后续可以加第二个 provider。
- **盘口不是 Level-2**。腾讯给的是五档快照，不是逐笔/委托队列；面板不把它叫
  「Level-2」。
- **收盘后**：盘口显示最后一份快照 + 行情时间；`stale` 文案要说「非实时」，不能
  让用户以为还在跳。

## 7 · 客户端

### 7.1 挂载与 tab

- 新文件 `src/client/chart/stock-detail-panel.ts`：
  - `mountStockDetailPanel({ ctx, body, header, locale, tabStore }): StockDetailPanelHandle`；
    `tabStore` 读写当前 `chart.json` 的扩展袋（见下），缺席时退化成内存；
  - 创建 React root，渲染 `src/client/components/stock-detail-panel.tsx`；
  - `header.setTitle('')`；tab 条通过 `createPortal` 渲染进 `header.slot`；
  - `body.closest('.vela-panel')` 加类 `dsh-invest-stock-detail-panel`，这样样式表
    能按 `.dsh-invest-*` 命名空间改 Vela 的 header/body（Vela 自己给的是
    `vela-panel-dsh-invest-stock-detail`，不能作为顶层选择器）；
  - `body.style.padding = '0'`、`overflow = 'hidden'`；返回的 dispose 还原，并把
    面板元素上的 `dsh-invest-stock-detail-panel` 类移除；
  - **mount 时 `ctx.chart` 可能还没有活动 cell**（getter 会抛）：try/catch，先画
    「等待图表…」空态，等 handle 的 `onChart(chart)` 到了再绑定并取数；不能让这次
    抛错把整个 panel mount 打断。
  - handle：`onChart(chart?)` 重新绑定活动 cell；`onOpen()` 触发当前 tab 刷新；
    `destroy()` 卸载 React、移除 tab、断开监听、停轮询。
- tab 条：`role="tablist"`，三个 `role="tab"` 按钮；`aria-selected`；左右方向键切换；
  `Home`/`End` 到首尾；面板关闭时 Vela 自己隐藏 body，tab 条随之隐藏（同一个 panel）。
- **活动 tab 持久化**：
  ```ts
  // extensions.ts 的 DshInvestExtensions
  detail?: { activeTab?: 'news' | 'profile' | 'depth' };
  ```
  - 位置：当前 `chart.json` 的 `extensions.dshInvest.detail.activeTab`；不是全局设置，也不是
    `localStorage`——一个 chart 文档一个选择，和 journal/pine 的草稿同一个袋子；
  - `tabStore.read()` 在 mount 时读一次；读到合法值就用它，没读到用 `资讯`；
  - 切 tab 时 `tabStore.write(tab)`，**250ms 防抖**，`destroy` 时 flush 一次；
    bridge 缺席或写失败时只在内存里生效，界面不报错（一次 tab 选择不值得打断用户）；
  - 切标的**不改** tab：用户在简况里看 600519，切到 000001 仍在简况。
- `DshInvestExtensions` 的 `detail` 字段与 `journal` / `pine` 同级；`extensions.ts`
  里的 `bridgeOf()` 是唯一读写口，panel 不直接 fetch `/charts/:slug`。

### 7.2 取数与自动推送

- 新文件 `src/client/detail-api.ts`：
  - `createDetailApi({ fetchImpl?, locale })`；
  - `news({ venue, ticker, limit, cursor, signal })` / `profile(...)` / `depth(...)`；
  - 请求带 `withSessionHeader()`（宿主据此解析工作区设置/代理）；
  - `AbortSignal.any([caller, AbortSignal.timeout(15_000)])`；
  - 非 2xx 时读 `{ code, message }` 并抛 `DetailClientError`（带 `code` / `retryable`）。
- 面板状态：
  ```ts
  type SectionState<T> =
    | { status: 'idle' }
    | { status: 'loading' }
    | { status: 'ready'; data: T; asOf: number; fetchedAt: number; source: Source; stale?: boolean }
    | { status: 'empty'; message: string }
    | { status: 'error'; code: string; message: string; retryable: boolean };
  ```
- 每个 tab 独立 state；`symbol` 变化时全部清空并重取当前 tab；
- `news` 的「加载更多」把新页 append 到现有 `items`，并更新 `nextCursor`；
- `profile` 的 `warnings` 渲染成警示条，不改 `ready` 状态；
- 首屏用 `detail-api` 的一次 HTTP 读；后续**不再由面板轮询**：
  - 宿主新增 `/dsh-invest/detail/ws`，面板订阅当前 `(venue,ticker,section)`；
  - 宿主对资讯/简况按 5 分钟轮询、盘口按 3 秒回退轮询；WS 源（Binance 盘口）则在宿主侧订阅；
  - 连接断开按退避重连，重连后按当前订阅集重发；
  - 面板隐藏/切 tab/换标的时退订；没有「刷新」按钮，错误卡的重试仍保留。
- `depth` 的首屏同样走一次 HTTP；后续快照由 WS 推送。

### 7.3 标的切换与可见性

- 从 `chart.symbol` 解析：
  - `venue = symbol.slice(0, colon).toLowerCase().replace(/\.host$/, '')`；
  - `ticker = symbol.slice(colon + 1)`；
  - 没有冒号 → 面板显示「无法解析标的」空态，不发请求。
- 订阅 `chart.on('market:changed', ...)`；`onChart` 回调也会重新绑定（Vela 换活动 cell）。
- 可见性：
  - `body.closest('.vela-panel')` 的 `hidden` 属性用 `MutationObserver` 监听；
  - `document.visibilitychange`；
  - 不可见 → 退掉 WS 订阅；可见 → 重新订阅并做一次首屏 HTTP 读。
- 切 tab 时 abort 上一个 tab 的在途请求？不必：资讯/简况是一次性请求，abort 会浪费
  一次已发出的上游请求。只 abort **depth**（轮询）和 **symbol 变化**时的全部请求。
  切换 tab 后旧 tab 的结果可以留在 state 里，切回来直接用；WS 订阅只保留当前 tab。

### 7.4 语言与样式

- 面板 chrome 用 `copy(zh, en)`（与现有 Vela 面板一致）；数据文案由 provider 按
  `locale` 给。
- **时间按数据自己的时区显示**：盘口用 `DepthSnapshot.timezone`（A 股 provider
  给 `Asia/Shanghai`，美股给 `America/New_York`）；缺省按浏览器时区。新闻用
  相对时间（现在 − `publishedAt`），超过一天显示日期；F10 的日期不带时区。
  用户在伦敦看茅台时，「行情时间 14:32」仍应是北京时间——这由 provider 的
  `timezone` 回答，不由面板猜。
- 新样式全部以 `.dsh-invest-detail-*` 开头，追加到 `src/client/styles.ts`：
  - 根 `.dsh-invest-stock-detail`：`container-type: inline-size`、flex column、
    `height: 100%`、`min-height: 0`、`overflow: hidden`；
  - 内容滚动区 `.dsh-invest-detail-scroll`：`overflow-y: auto`；
  - 颜色只用宿主声明过的 token + fallback；涨跌色**不写死**：
    - 根上放 `--dsh-detail-up` / `--dsh-detail-down` 两个变量，CSS fallback 是
      Vela 的默认语义色（`#0ecb81` 绿涨 / `#f6465d` 红跌）；
    - JS 从 **当前图**读 `chart.renderer.get('upColor')` / `get('downColor')`，
      读不到时从 `chart.renderer.getConfig()` 的 `candles.upColor` / `downColor`
      找，再读不到才用 fallback；
    - 订阅 `chart.renderer.onConfigChanged`（设置对话框改色）**和**
      `chart.on('theme:changed')`（深浅色/主题切换）；两者都重新读一次；
      解除绑定时退订。
  - 窄容器（`@container (max-width: 300px)`）下：meta 行换行、统计从 4 列变 2 列、
    五档行隐藏「量」列以外的次要信息；
  - 不写视口 media query。

## 8 · 文件与验证

### 8.1 文件清单

**核心**

- `src/shared/detail.ts` — 全部契约类型（纯类型 + 常量 `DETAIL_SECTIONS`）。
- `src/host/detail/registry.ts` — `createDetailRegistry`。
- `src/host/detail/service.ts` — 选择 / 缓存 / 单飞 / 错误归一。
- `src/host/detail/routes.ts` — `handleDetailRoute`。
- `src/index.ts` — 建注册表、`provideDetails`、`extras.detail`、路由分派、类型导出；
  根 404 的 `routes` 清单加 `GET /dsh-invest/detail/:venue/:ticker/:section`。
- `scripts/verify.mjs` — 路由数 51 → 52，并加一条 detail 路由断言。
- `src/client/detail-api.ts` — HTTP 客户端。
- `src/client/detail-format.ts` — 价格/量/额/时间/相对时间格式化（纯函数）。
- `src/client/components/stock-detail-panel.tsx` — React 面板。
- `src/client/chart/stock-detail-panel.ts` — Vela 挂载适配。
- `src/client/chart/extensions.ts` — 注册面板 + 图标；`DshInvestExtensions` 加
  `detail?: { activeTab?: DetailSection }`；从 `bridgeOf()` 造 `tabStore`。
- `src/client/detail-vela-colors.ts` — 从 `chart.renderer` 读 up/down 色并订阅
  `onConfigChanged`（纯函数 + 一个小的订阅器，便于测试）。
- `src/client/styles.ts` — 样式。

**provider**

- `integrations/dsh-invest-provider-tencent-finance/src/host/detail.ts`
- `integrations/dsh-invest-provider-tencent-finance/src/shared/register.ts`（加 `details`）
- `integrations/dsh-invest-provider-tencent-finance/src/index.ts`
- `integrations/dsh-invest-provider-eastmoney/src/host/detail.ts`
- `integrations/dsh-invest-provider-eastmoney/src/shared/register.ts`（加 `details`）
- `integrations/dsh-invest-provider-eastmoney/src/index.ts`
- 两个包的 `README.md` / `package.json` 描述。

**E2E**

- `e2e/stock_detail/helpers.ts`
- `e2e/stock_detail/01-open.spec.ts` … `09-theme.spec.ts`（见 §12.5）
- `e2e/stock_detail/README.md`（故事表、截图、数据策略、已知缺口）
- `e2e/stock_detail/screenshots/`（提交关键帧）

**文档**

- 本篇。
- `docs/architecture/06-plugin-contract.md` 新增 §6.6：`ctx.investDetails` 的用法与红线。
- `packages/dsh-invest/CHANGELOG.md` 的 `Unreleased / Added`。
- 两个 provider 的 `CHANGELOG.md`（如果存在）。

### 8.2 测试

**核心 host**

- `tests/host/detail-registry.spec.ts`：id 命名空间、同 id 拒绝、disposer 身份、
  `providers()` 的 accepts/priority/注册序过滤。
- `tests/host/detail-service.spec.ts`：成功、回退（not-covered → 下一个）、错误归一、
  缓存 TTL、失败不缓存、单飞（同 key 只打一次）、缓存 key 含 locale/cursor。
- `tests/host/detail-routes.spec.ts`：路径解析、GET/HEAD、bad section、参数边界、
  成功信封、错误状态码映射、loopback 门（复用现有 handler 用例的替身）。

**provider**

- `integrations/.../tests/detail.spec.ts`：
  - 腾讯字段映射（含缺档、涨停/跌停、stale、名称缓存、688 与主板的量单位）；
  - 东财新闻 JSON（`cmsArticleWebOld`、`hitsTotal`、翻页、HTML 清理）；
  - 东财 F10 五段映射（公司概况/OperationsRequired/股东/主营/分红；
    可选段失败 → warnings；`OperationsRequired` 只取需要的 key）；
  - 不认的代码 → `not-covered`；
  - 限流队列用假时钟钉住「两次东财请求至少间隔 1s」。

**client**

- `tests/client/stock-detail-panel.spec.tsx`：
  - 三个 tab 渲染与切换；
  - loading / ready / empty / error 四态的可断言文本；
  - 错误重试只重取当前 tab；
  - 资讯「加载更多」append；
  - 简况 facts/table/text/warnings；
  - 盘口五档顺序、缺失档 `—`、成交量单位、stale 文案；
  - 切标的后重新取数、当前 tab 保留；
  - tab 持久化：假 `tabStore` 读到 `profile` 就开在简况；点击盘口后
    `write('depth')` 被调用（防抖后用假定时器推进）；bridge 缺席时不抛；
  - 颜色跟随：`renderer.get('upColor')` 返回 `#0ecb81` / `#f6465d` 时根上的 CSS
    变量是这对值；`onConfigChanged` / `theme:changed` 触发后换成新值；读不到时用 Vela 默认；
  - 时间按 `DepthSnapshot.timezone` 显示（`Asia/Shanghai` 与 `America/New_York`
    各一例）；
  - 面板隐藏时 depth 轮询停止（假定时器 + hidden 属性变化）。
- `tests/client/detail-format.spec.ts`：数字/金额/百分比/时间/相对时间边界。
- `tests/client/detail-vela-colors.spec.ts`：`renderer.get` 正例、`getConfig` 回退、
  默认回退、`onConfigChanged` / `theme:changed` 后换色、退订。

**E2E（真实 DSH 页面点击 + 截图）**

- `e2e/stock_detail/` 全套，按 §12 的用户故事与 `data-testid` 契约；每个故事至少
  一张关键帧。e2e 与组件测试分工：组件测试钉四态/颜色/格式化，e2e 钉面板按钮、
  标题位置 tab、Host 路由、轮询停、刷新后 tab 恢复。

**验证命令**

```bash
pnpm --filter dsh-invest exec vitest run tests/host/detail-registry.spec.ts tests/host/detail-service.spec.ts tests/host/detail-routes.spec.ts tests/client/stock-detail-panel.spec.tsx
pnpm --filter dsh-invest-provider-tencent-finance exec vitest run tests/detail.spec.ts
pnpm --filter dsh-invest-provider-eastmoney exec vitest run tests/detail.spec.ts
pnpm --filter dsh-invest run typecheck
pnpm --filter dsh-invest-provider-tencent-finance run typecheck
pnpm --filter dsh-invest-provider-eastmoney run typecheck
# 真实 DSH 点击 + 截图（先 build:all；需要本机 Chrome 与公网）
pnpm run build:all
DSH_E2E_PATH=e2e/stock_detail node scripts/e2e.mjs
```

（按 AGENTS 的纪律：迭代时只跑自己的那部分，不跑全量；提交前再按仓库流程。）

## 9 · 风险与待定

1. **东财风控**：这是最大风险。串行 1s + 抖动 + 10 分钟缓存把 F10 的请求压到很低，
   但住宅 IP 仍可能间歇性只回 `passportWeb` / 空列表。表现是资讯空或 F10 失败，
   面板给可重试说明；不伪造数据。**不**在本次接第二个新闻源。
2. **腾讯名称**：`qt.gtimg.cn&fmt=json` 的名称是乱码；首次走 `fqkline/get` 拿 UTF-8
   名称。如果首次失败，面板显示 ticker，不显示乱码。
3. **盘口字段下标是腾讯的协议知识**：只放在腾讯 provider 里，核心不认识。
4. **东财 F10 的字段可能变**：provider 对缺字段用 `undefined` 跳过，不把
   `null` 格式化成 `0`；关键段（`jbzl`）缺字段时降级成 `upstream-error`。
5. **tab 持久化按 chart 文档**：它写在 `chart.json` 的 `extensions.dshInvest.detail.activeTab`，
   不是跨图全局；用户在 A 图选简况、B 图选盘口，各自记住。写入失败（页面没接桥、
   CAS 冲突）只退回内存，不弹错。这是「按文档」而不是「按标的」的选择；如果用户
   要「每只票各自记住 tab」，再加一层 `activeTabByTicker`，不改契约。
6. **`detail` 的客户端服务面没有开放**：本次只有 host `ctx.investDetails` 与
   核心面板。第三方 client 插件要自己画详情内容时，再开 `ctx.invest.detail`
   （加 `INVEST_FEATURES`），避免提前冻结 API。
7. **F10 的 15 段依赖东财字段稳定**：`OperationsRequired` 是大响应，字段名/结构
   变更时 provider 必须降级成 `warnings`，不能把整块打成错误；关键段 `jbzl` 缺
   字段才 `upstream-error`。研报/公告只放标题与日期，不嵌全文。
8. **非 A 股是并行子 agent 任务**：面板与契约已经能承载；ETF/港股/美股/加密/期货的
   provider 按 §11 的交接单分别扩。主实现合入时它们可能还没落地，届时这些标的显示
   `not-covered` 空态——这是预期，不是缺陷；provider 合入后同一个面板直接出数据。
9. **Vela 涨跌色读取是 best-effort**：`renderer.get('upColor')` 在未来的渲染器上
   可能不支持；读不到就退回 `getConfig().candles.*`，再退回 Vela 默认绿涨红跌。
   面板绝不因为读不到颜色而失败。

## 10 · 验收

- [ ] 装 `dsh-invest-provider-tencent-finance` + `dsh-invest-provider-eastmoney` 后，
      图表标的为 `TENCENT.HOST:600519` 时打开「标的详情」：
      - 标题位置出现 `资讯 / 简况 / 盘口`，可点击/键盘切换；
      - 资讯是真东财新闻，点击外链新窗口打开；
      - 简况显示 §5.3 的 15 段（公司概况/发行/板块/题材/财务/预测/观点/股东/
        分红/主营/评述/公告/简介/经营范围/特色指标），数字与东财 F10 页面一致；
      - 盘口显示五档 + 统计，3 秒刷新，关闭面板后不再发请求；
      - 涨跌色跟随 Vela：组件测试验 `renderer.get` / `onConfigChanged`；
        e2e 切主题后面板的颜色变量仍是合法 CSS 色、面板不崩。
- [ ] 切到 `000001`（平安银行）后三个 tab 重新取数，不残留上一只票的内容。
- [ ] 切到简况后刷新页面/重开面板，仍停在简况（`chart.json` 的
      `extensions.dshInvest.detail.activeTab` 是 `profile`）。
- [ ] 没有 provider 的标的（如 `BINANCE.HOST:BTCUSDT`）三个 tab 都显示可读空态，
      不出现永恒转圈，也不出现编造的数字；装上对应的 provider 后同一个面板直接有数据。
- [ ] 断网/上游失败时：资讯、简况、盘口各自的错误卡有机器码与重试；点重试真的重发。
- [ ] `pnpm --filter dsh-invest run check:all` 绿；两个 provider 的 `check:all` 绿。
- [ ] `docs/architecture/06-plugin-contract.md` 有 `ctx.investDetails` 的一节，
      且示例能直接抄成一个只供 `depth` 的最小 provider。
- [ ] §11 的交接单能让一个子 agent 在不改核心的前提下，为至少一个非 A 股市场
      加出 `depth` 或 `news`（以测试 provider 验证）。
- [ ] `DSH_E2E_PATH=e2e/stock_detail node scripts/e2e.mjs` 全绿；§12 的故事都有对应
      关键帧，`e2e/stock_detail/README.md` 的「故事 → 截图」表与文件一致。
- [ ] E2E 覆盖：打开面板/三 tab、资讯加载更多、简况 15 段与折叠、盘口五档与轮询停、
      空/错/重试、tab 持久化与切标的、窄面板与中文；真实 provider 烟测按
      `DSH_E2E_REAL_DETAIL=1` 单独跑。

## 11 · Provider 扩展交接单（给子 agent）

> 这一节是给**后续子 agent**的：你不需要改核心、面板、路由或契约，只需要在对应的
> provider 包里实现一个 `DetailProvider`。本节的端点只是候选，**先核实再抄**。
> 可独立交给子 agent 的版本：
> [stock-detail-provider-handoff.md](./2026-11-06-stock-detail-provider-handoff.md)。

### 11.1 判据

一个市场「覆盖了」= 至少有一个已安装的 provider 在 `accepts()` 里认这个
`(venue, ticker)`，并且实现了对应的 section 方法：

- `depth`：盘口/深度（没有就 `not-covered`，不要用 K 线编五档）；
- `news`：标的新闻/公告/研究；
- `profile`：简况/F10/资产说明。

面板对**所有**标的都打开；没有 provider 就是空态。**不要**为了让某个 tab 出现而
改核心的白名单——白名单在 provider 的 `accepts` 里。

### 11.2 当前覆盖与待办

| 市场 | provider 包 | `depth` | `news` | `profile` | 备注 |
|---|---|---|---|---|---|
| 沪深 A 股 | `dsh-invest-provider-tencent-finance` | ✅ 本次 | — | — | 五档 + 快照 |
| 沪深 A 股 | `dsh-invest-provider-eastmoney` | — | ✅ 本次 | ✅ 本次 | 新闻 + F10 |
| 场内 ETF | `dsh-invest-provider-eastmoney` / `dsh-invest-provider-sse` / `dsh-invest-provider-szse` | ✅ 东财 | — | ✅ 东财基金资料 | ETF 的「简况」是基金资料；push2 盘口本机不可达，映射用 fixture 验证 |
| 港股 / 美股 | `dsh-invest-provider-longbridge` | ✅ | ✅ | ✅ | 长桥 OpenAPI 的 depth/news/comp-overview 已核实 |
| 美股 | `dsh-invest-provider-fmp` | —（无五档） | ✅ | ✅ | FMP 只有单档 quote，不伪造五档；Key 走宿主凭据缝 |
| 加密 | `dsh-invest-provider-binance` | ✅ | ✅ Binance 公告 | ✅ 币种资料 | 资产目录 + 24h 行情；公告按代码/全名过滤，不是通用新闻 |
| 加密资讯 | `dsh-invest-provider-coindesk` / `dsh-invest-provider-theblock` | — | ✅ RSS | — | 通用 RSS，按标题里的代码/别名过滤；没有按币种的历史/分页 |
| 加密资料 | `dsh-invest-provider-coingecko` | — | —（News 是 PRO） | ✅ 币种资料 | 公共 API；可选 `COINGECKO_API_KEY`；不抓页面、不伪造新闻 |
| 加密（长尾） | `dsh-invest-provider-ccxt` | ✅ | — | — | `fetchOrderBook`；按交易所限速；没有通用资料/公告 |
| 指数 / 期货 / 期权 | 对应 provider | ⬜ 待扩 | ⬜ | ⬜ | profile 是合约规格/指数资料，不是 F10；还没有 provider |

> 表里的 ⬜ 是**位子**，不是承诺。谁先做谁在对应包的 README/CHANGELOG 里写清
> 「本包提供哪些 section、哪些标的段、哪些不提供」。

### 11.3 每个 provider 的最小步骤

1. 在 `src/host/detail.ts` 实现 `DetailProvider`：
   - `id: '<plugin>:<local>'`（如 `longbridge:stock`）；
   - `label` 双语；
   - `accepts()` 只回答「这个源认不认这个 `(venue,ticker)`」；
   - 每个 section 用 `ports.fetchJson`（**不许**自己 `fetch` / `import` SDK 的网络层）；
   - 返回 `DetailResult<T>`，不要抛错来表达「没有这只票」。
2. 在 `src/shared/register.ts` 里加 `investDetails` 的动态 `ctx.inject`，与现有
   `investSources` / `investLakeVenues` 同一条纪律：服务缺席只告警、注册包在
   `ctx.effect` 里。
3. 在 `src/index.ts` 的 `apply` 里把 provider 加进 `registerAll`。
4. 加 `tests/detail.spec.ts`：用固定 JSON 夹具钉住字段映射；不碰网络。
5. 更新包的 `README.md` / `CHANGELOG.md` / `package.json` 描述。
6. 跑：
   ```bash
   pnpm --filter <package> run typecheck
   pnpm --filter <package> exec vitest run tests/detail.spec.ts
   pnpm --filter <package> run check:all
   ```

### 11.4 不要做的事

- 不要在核心里加市场判断（`if (venue === 'binance')`）——那正是这次要避免的。
- 不要把上游的原始 JSON 直接塞进 `ProfileDocument`；字段映射在 provider 里。
- 不要为「没有深度」的标的编五档；返回 `not-covered` 或空数组 + `note`。
- 不要让一个 section 的失败拖垮另外两个；provider 内部按 section 隔离。
- 不要把凭据写进代码或配置；需要 Key 的源走宿主凭据缝（见 [17 §5](../../architecture/17-data-source-plugins.md)）。

### 11.5 交接验收

一个子 agent 交回来的东西应满足：

- 只改自己的 provider 包（+ 该包的测试/README/CHANGELOG）；
- 不改 `src/shared/detail.ts` 的类型（除非确实缺字段，那要先提出来）；
- `accepts()` 有正例与反例测试；
- 一个 section 的成功、`not-covered`、上游失败三种路径都有测试；
- 面板不改一行就能显示新数据（`not-covered` 变成 ready）。

## 12 · E2E 用户故事与点击截图验证

### 12.1 为什么单独一套

单元测试能证明「组件画对没有」，证明不了下面这几件只有在真实 DSH 页面里才成立的事：

- 面板按钮真的出现在 Vela 顶栏，点它真的把面板 dock 出来；
- `header.setTitle('')` + `header.slot` 里的 tab 真的在标题位置，且能点/键盘切换；
- 面板打开时 `/dsh-invest/detail/...` 真的被请求、Host 真的注册了这条路由；
- 关掉面板后轮询真的停、刷新后 tab 真的从 `chart.json` 恢复；
- 切标的后三个 tab 真的重取，不残留上一只票的内容。

所以新增 `e2e/stock_detail/`，用 `scripts/e2e.mjs` 的临时 `DSH_HOME` + 临时工作区 +
真 `dsh web` + 真 Chrome，跑「用户点出来」的故事，每一步留截图。

### 12.2 测试数据策略

| 需求 | 做法 |
|---|---|
| 确定性 UI | `page.route('**/dsh-invest/detail/**')` 注入固定信封；不依赖东财/腾讯当天返回什么 |
| 真实链路 | 单独一条 `08-real-provider.spec.ts`，只在 `DSH_E2E_REAL_DETAIL=1` 时跑；失败 skip 并写明是网络/风控，不是界面 |
| 标的准备 | setup 用 `POST /dsh-invest/charts/:slug` 把当前图的 `symbol` 写成 `TENCENT.HOST:600519`，再 reload；符号选择本身已由 `e2e/charts/03-symbol-search.spec.ts` 覆盖，不在每条故事里重跑 30s 目录搜索 |
| 不绑价格 | 只断言「出现了/消失了/顺序/计数/状态」；不断言茅台今天多少元、新闻标题是什么 |
| 自动推送 | 首屏 `/dsh-invest/detail/...` 可由 `page.route` 注入；后续由宿主 `/dsh-invest/detail/ws` 推、5min 一轮 |
| 持久化证据 | `GET /dsh-invest/charts` + `GET /dsh-invest/charts/:slug` 读 `extensions.dshInvest.detail.activeTab`；同时刷新后断言 tab 仍选中 |
| 截图 | 关键帧写 `e2e/stock_detail/screenshots/<name>.png`，并 `testInfo.attach`；运行期全量在 `artifacts/e2e/results-<runId>/` |

### 12.3 选择器 / `data-testid` 契约

面板必须给这些稳定钩子（e2e 只认它们，不靠 CSS 文本层级猜结构）：

| `data-testid` | 位置 | 用途 |
|---|---|---|
| `button.vela-widget-panel-dsh-invest-stock-detail` | 顶栏面板按钮（Vela 派生） | 点开/关面板；也可用 accessible name `标的详情` 兜底 |
| `stock-detail-panel` | 面板根 `host` | 等它可见/隐藏 |
| `stock-detail-tab-news` / `-profile` / `-depth` | header tab | 点击、`aria-selected` |
| `stock-detail-info` | meta 行 | `?` 图标；`title` 里是来源/更新时间/自动模式 |
| `stock-detail-loading` / `-empty` / `-error` | 内容区 | 四态 |
| `stock-detail-retry` | 错误卡 | 重试 |
| `stock-detail-news-list` / `-news-item` / `-news-more` | 资讯 | 列表、加载更多 |
| `stock-detail-profile` / `-section-<id>` / `-section-toggle` / `-expand-all` / `-warning` | 简况 | 段落、折叠、警告 |
| `stock-detail-depth` / `-ask-<n>` / `-bid-<n>` / `-last` / `-change` / `-depth-time` / `-stale` | 盘口 | 五档、统计、时间、陈旧 |
| `stock-detail-up` / `-down`（属性 `data-color`） | 根 | 读 Vela 当前涨跌色，供颜色故事断言 |

另外根上保留 `data-symbol` / `data-venue` / `data-ticker` / `data-tab`，便于截图对照；
`data-tab` 必须随点击变化（不用读 React state）。

### 12.4 用户故事总览

| ID | 故事 | 用户轨迹（点击级） | 关键断言 | 截图 |
|---|---|---|---|---|
| US-0 | 准备一只 A 股 | 打开图表 → setup 把 symbol 写成 `TENCENT.HOST:600519` → reload | 顶栏 symbol 是 600519；`chart.json` 的 `symbol` 是它 | 不单独截图 |
| US-1 | 打开详情面板与三个 tab | 点顶栏「标的详情」→ 看默认资讯 → 点简况 → 点盘口 | 面板可见；三个 tab；默认 `news`；每次点击 `aria-selected` 与 `data-tab` 都变；截图每步 | `s1-open`、`s1-news`、`s1-profile`、`s1-depth` |
| US-2 | 资讯列表与加载更多 | 注入第一页 2 条 + `nextCursor` → 点「加载更多」→ 第二页 1 条 | 列表 2 条；加载更多后 3 条；外链 `href` 是 http(s)；`target=_blank`；加载中按钮禁用 | `s2-news`、`s2-news-more` |
| US-3 | 简况 15 段、折叠、警告 | 注入 15 段 + 一条 warning → 点「全部展开」→ 点某段头收起 → 点重试 | 段数 15；前 3 段默认展开；展开后全部可见；warning 条可见且带重试；重试只重取 profile | `s3-profile`、`s3-profile-expanded`、`s3-profile-warning` |
| US-4 | 盘口五档与自动订阅 | 注入首次 depth（10.00/…）→ 隐藏面板 | 五档 ask1..5/bid1..5 顺序正确；隐藏后 WS 退订；`stale` 时 `stock-detail-stale` 可见 | `s4-depth`、`s4-depth-stale` |
| US-5 | 空态/失败/重试 | 注入 404 not-covered → 看空态；注入 502 → 看错误卡；点重试 → 改成 200 | 404 空态文案；502 错误码 + 重试；点重试后内容出现；loading 态在慢响应时可见 | `s5-loading`、`s5-empty`、`s5-error`、`s5-retry` |
| US-6 | tab 持久化与切标的 | 点简况 → 等 250ms → reload → 再开面板；再用 symbol search 切 000001 | reload 后仍是简况；`extensions.dshInvest.detail.activeTab === 'profile'`；切标的后请求 ticker=000001，tab 仍是简况 | `s6-persist`、`s6-switch` |
| US-7 | 窄面板与中文 | viewport 560 → 面板 320 宽 → 切中文 → reload → 再开面板 | 无横向滚动；三 tab 仍可见；`资讯/简况/盘口` 中文；无 raw key | `s7-narrow`、`s7-zh` |
| US-8 | 真实 provider 烟测（opt-in） | 真实腾讯五档 + 东财新闻/F10 | 三个 tab 都 ready；来源是腾讯/东财；无编造数字 | `s8-real-news`、`s8-real-profile`、`s8-real-depth` |
| US-9 | 主题切换不丢色 | 切深浅色主题 | 面板仍可见；根上两个颜色变量仍是合法 CSS 颜色；不崩 | `s9-theme`（暂未落成，见 §12.4 后的缺口说明） |
| US-10 | ETF 基金资料与盘口 | `SSE.HOST:510300` → 简况 → 盘口 | 基金概况/费率/规模/折溢价；五档；缺档 `—` | `s10-etf-profile`、`s10-etf-depth` |
| US-11 | 港股/美股（opt-in） | 长桥 HK depth / US profile | 有 token 才跑；无 token 明确 skip | `s11-*`（需要 `LONGBRIDGE_*`） |
| US-12 | 美股 FMP（opt-in） | profile/news | 有 `FMP_API_KEY` 才跑；无 Key 明确 skip | `s12-*`（需要 `FMP_API_KEY`） |
| US-13 | 加密盘口/资料/公告（Binance） | `BINANCE:BTCUSDT` → 盘口 → 简况 → 资讯 | 五档 ready；币种概况/24h 行情；Binance 公告按 BTC 过滤 | `s13-binance-depth`、`s13-binance-profile`、`s13-binance-news` |
| US-14 | 长尾加密盘口（CCXT） | `GATE.HOST:BTC/USDT` → 盘口 | mock ccxt 五档；来源 CCXT；UTC 时间 | `s14-ccxt-depth` |
| US-15 | 加密通用资讯/资料（opt-in） | 真实 BTCUSDT → 资讯 → 简况 | 来源 CoinDesk/The Block/Binance；CoinGecko/Binance 资料 | `s15-crypto-news`、`s15-crypto-profile`（`DSH_E2E_REAL_DETAIL=1`） |
| US-16 | Binance 实时盘口（opt-in） | 真实 BTCUSDT → 盘口 | 首屏后持续更新（WS 或 3s REST 回退） | `s16-binance-live`（`DSH_E2E_REAL_DETAIL=1`） |

> US-9 不试图点 Vela 设置对话框里的 candle 颜色控件：那一层没有稳定的
> `data-testid`/accessible name，硬点会把测试绑在 Vela 的 DOM 上。自定义涨跌色的
> 读取与 `onConfigChanged` 订阅由 `tests/client/detail-vela-colors.spec.ts` 钉住；
> 这里只证明主题切换时面板不崩、颜色变量仍有效。等 Vela 暴露稳定选择器再补一条
> 真正的「点开设置 → 改色 → 面板变色」故事。

### 12.5 文件拆分

| 文件 | 覆盖 | 说明 |
|---|---|---|
| `helpers.ts` | — | 打开图表、seed symbol、打开面板、注入 fixture、截图、读 chart.json |
| `01-open.spec.ts` | US-0/1 | 面板按钮、三个 tab、默认 tab、每步截图 |
| `02-news.spec.ts` | US-2 | 列表、加载更多、外链 |
| `03-profile.spec.ts` | US-3 | 15 段、折叠、warning、重试 |
| `04-depth.spec.ts` | US-4 | 五档、自动订阅、隐藏退订、stale |
| `05-states.spec.ts` | US-5 | loading/empty/error/retry |
| `06-persist-switch.spec.ts` | US-6 | tab 持久化、切标的 |
| `07-narrow-i18n.spec.ts` | US-7 | 窄面板、中文 |
| `08-real-provider.spec.ts` | US-8 | 仅 `DSH_E2E_REAL_DETAIL=1`；否则 skip |
| `09-theme.spec.ts` | US-9 | 主题切换、颜色变量（暂缓，见缺口） |
| `10-etf.spec.ts` | US-10 | ETF 基金资料/盘口 |
| `11-longbridge.spec.ts` | US-11 | 港股/美股 opt-in |
| `12-fmp.spec.ts` | US-12 | 美股 FMP opt-in |
| `13-binance.spec.ts` | US-13 | 加密盘口/资料/公告 |
| `14-ccxt.spec.ts` | US-14 | 长尾加密盘口 |
| `15-crypto-info.spec.ts` | US-15 | 加密通用资讯/资料（opt-in） |
| `16-binance-live.spec.ts` | US-16 | Binance 实时盘口（opt-in） |

`e2e/stock_detail/README.md` 记录：跑法、故事表、截图表、测试数据策略、已知缺口
（真实网络/自定义 candle 色的选择器缺口），格式照
`e2e/download_historical_data/README.md`。

### 12.6 运行

```bash
pnpm run build:all
DSH_E2E_PATH=e2e/stock_detail node scripts/e2e.mjs
# 只跑一条
DSH_E2E_PATH=e2e/stock_detail/01-open.spec.ts node scripts/e2e.mjs
# 真实 provider 烟测（需要公网 + 东财/腾讯可用）
DSH_E2E_REAL_DETAIL=1 DSH_E2E_PATH=e2e/stock_detail/08-real-provider.spec.ts node scripts/e2e.mjs
```

e2e runner 已经在 web profile 里装好核心 + 腾讯 + 东财 + 其余 provider；不需要额外注册。

### 12.7 截图验收

- 每条故事至少一张关键帧；US-1/3/4/5 各多张（打开、展开、轮询、错误/重试）。
- 截图必须能看出：面板在 Vela 右侧、标题位置是三个 tab、内容区是当前 tab。
- 截图目录：`e2e/stock_detail/screenshots/`；提交时只提交人工挑选的关键帧，
  运行期全量在 `artifacts/e2e/results-<runId>/`（已 gitignore）。
- `README.md` 里放一张「故事 → 截图」表；截图缺失/命名漂移算验收失败。
