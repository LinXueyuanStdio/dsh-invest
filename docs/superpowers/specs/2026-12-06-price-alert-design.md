# 价格预警（price-alert）设计

Status: implemented (2026-12-06)
Date: 2026-12-06
Owners: dsh-invest schedule
Related: [schedule 设计](../../schedule/index.html)、[05 数据面](../../architecture/05-data.md)、`market.watch price-cross`（`packages/dsh-invest/src/host/trading/executor-session-triggers.ts`）

## 1. 为什么做

上一张卡把行情预警推迟了：行情预警要走订阅，而当时核心没有给插件一条
行情订阅面。事件提醒已经把「订阅 spec → 命中 → hits → 投递」这条链跑通；价格预警
应该复用它的投递、hits 展示和「我的」入口模式，但**不要**把价格判定塞进
`event-alert` 的 keywords/prompt/cursor 语义。

用户要的不只是「到点跑一次」：预警定义要持久化，要有一个列表/状态页面做增删改查，
并且命中后能看到状态与投递回执。

## 2. 决定（先定这些，后面按它写计划）

1. **判定用已收盘 K 线的 close 穿线**，不是实时 tick。默认 `1m`，可选
   `1m / 5m / 15m / 30m / 60m（界面写 1h）`。向上 = `previous < level && current >= level`；
   向下 = `previous > level && current <= level`。第一根收盘只播种，不触发。
2. **核心新增 host 面 `ctx.investMarketWatch`**，只暴露「按结构化 query 订阅 bars」，
   内部复用现有的 `liveSourceFor(root)` / `liveRegistry`（与 executor 盯盘、浏览器
   推送共用一条上游），不新造行情链路。
3. **预警是 schedule 包里的兄弟运行时**，不塞进 `tasks/runs` 的 driven-task 模型。
   原因：价格预警是长驻订阅，而 driven task 的语义是「到点跑一次并 settle」；硬套会
   让 `nextAt`/runs/退避都变成假的。事件提醒继续用 tasks，价格预警用 `alerts`。
4. **一条预警一条规则**（venue/ticker/timeframe/direction/level）。多条规则
   留到以后；v1 的列表/状态/命中都以一条规则为单位，简单且可解释。
5. **复用同一个 domain** `dsh_invest_schedule`，新增 `alerts` / `price_hits` 两张表。
   版本仍是 1（与上一张卡新增 `hits` 同样的 additive 处理；旧库打开时新表为空）。
6. **delivery 沿用 `inbox | host`**；`host` 仍然必须是真实宿主任务，复用事件提醒的
   `ctx.schedule.create` 投递逻辑（抽成共享模块），全局 `hostPage` 开关继续生效。
7. **界面是「我的 → 价格预警」独立二级页**，不新开一级 nav tab。列表 + 编辑器 +
   详情/状态页；详情页在状态之外列最近命中。事件提醒页不合并，避免两个不同生命周期
   的东西共用一套 `nextAt`。

## 3. 非目标

- 不做盘中 tick 穿线（那是另一套采样/arming 问题）；不做指标/公式预警。
- 不做离线补跑：进程重启/暂停期间错过的穿线不补发；arm/重启后从最后一根已收盘 bar
  重新播种（不是拿停机前的旧价）。
- 不做多条规则/多个标的合并在一条预警里。
- 不做多市场 `market` 维度：v1 的 live 订阅只认 venue/ticker；同一 venue 下同 ticker
  跨市场有歧义时，`supports()`/feed 会明确失败，不做静默选一个。
- 不做「N 个周期没新 bar 就 error」的 watchdog：收盘/周末会误报；改为展示 lastBarAt。
- 不把预警投影成宿主任务；`host` 投递才建真实宿主任务。
- 不做自动交易、下单或策略联动。
- 不新开一级 nav tab。

## 4. 核心：`ctx.investMarketWatch`

### 4.1 契约（host-only，只 import type）

```ts
export type MarketWatchTimeframe = '1m' | '5m' | '15m' | '30m' | '60m';
export type MarketWatchTransport = 'websocket' | 'polling' | 'connecting';

export interface InvestMarketWatchSubject {
  readonly venue: string;
  readonly ticker: string;
  readonly timeframe: MarketWatchTimeframe;
  readonly session?: 'regular' | 'extended';
}

export interface InvestMarketWatchEvent {
  readonly subject: InvestMarketWatchSubject;
  readonly bar: {
    readonly time: number;
    readonly open: number;
    readonly high: number;
    readonly low: number;
    readonly close: number;
    readonly volume?: number;
  };
  /** 上游明确说这根已收盘。轮询实现恒为 false（见 §5.2 的补法）。 */
  readonly closed: boolean;
  readonly transport: MarketWatchTransport;
}

export interface InvestMarketWatchHandle {
  stop(): void;
  transport(): MarketWatchTransport;
}

export interface InvestMarketWatchBar {
  readonly time: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
  readonly volume?: number;
}

export interface InvestMarketWatch {
  /** 一次只读，给 arm 时播种/状态页用；limit 默认 2。 */
  read(
    subject: InvestMarketWatchSubject,
    options?: { readonly workspace?: string; readonly limit?: number },
  ): Promise<{ readonly bars: readonly InvestMarketWatchBar[]; readonly asOf: number }>;

  subscribe(
    subject: InvestMarketWatchSubject,
    onEvent: (event: InvestMarketWatchEvent) => void,
    options?: { readonly workspace?: string; readonly signal?: AbortSignal },
  ): InvestMarketWatchHandle;

  /** 创建/恢复前的前置校验：坏周期、未知 venue、该 venue 不支持这个周期。 */
  supports(
    subject: InvestMarketWatchSubject,
    options?: { readonly workspace?: string },
  ): { readonly ok: true } | { readonly ok: false; readonly code: 'bad-args' | 'not-covered'; readonly message: string };
}
```

- 只收结构化的 `venue/ticker/timeframe`；**不解析 instrument 串**。
- 周期用契约层 `'1m'` 等，核心内部用 `velaTimeframe()` 翻译成 `LiveBars` 的 `'1'`/`'D'`；
  不支持的周期抛带 `bad-args` 的错，由预警运行时折成 `lastError`，不拖垮进程。
- root 取 `options.workspace ?? processWorkspaceRoot()`；复用
  `liveSourceFor(root)`（manifest 流走 Hub，其余走 `liveRegistry` 的共享轮询）。
  这样和 executor 盯盘/浏览器推送是**同一条上游**，不会多挂一条 WS。
- `closed` 如实透传：manifest 流有明确收盘；`createLiveBars` 轮询恒 `false`。
- **轮询源的首次历史批量**：`createLiveBars` 每次 read 会把最近 300 根 bar 逐条
  发出来，且 `closed` 恒 false。所以 `read` 是必须的：arm 时先 `read({limit:2})`
  取最近两根，挑出**最后一根已收盘 bar** 作为播种值；订阅里 `time <= seedBarTime`
  的帧一律忽略。没有 `read` 时（读取失败）就只能等第一次 bar-time 过渡播种，
  绝不放任首轮 300 根历史参与穿线。
- `supports()` 的前置校验只回答**结构问题**：周期有没有 Vela 写法、venue 是否注册、
  该 venue 的 stream/history caps 是否包含这个周期。它不保证某个 ticker 在上游
  一定有数据 —— 那类失败继续由 `lastBarAt` 老化与用户可见状态回答。
- 核心在 `apply` 里 `ctx.provide('investMarketWatch', …)`；缺席时价格预警降级为
  `error` 状态并重试，不假装在盯。

### 4.2 文档

`docs/architecture/05-data.md` 新增一小节：这是 host 侧行情订阅面，给价格预警/以后的
盯盘类插件用；它不是浏览器 `ctx.invest.quotes` 的替代，也不暴露 provider 细节。

## 5. 数据模型

同 domain `dsh_invest_schedule`，版本 1，新增两张 per-record 表。

### 5.1 `alerts`（用户定义）

```ts
interface PriceAlertRecord {
  readonly id: string;
  readonly title: string;                 // 1..120
  readonly rule: {
    readonly venue: string;
    readonly ticker: string;
    readonly timeframe: MarketWatchTimeframe;
    readonly direction: 'above' | 'below';
    readonly level: number;               // 有限正数
  };
  readonly delivery: 'inbox' | 'host';
  readonly workspace?: string;
  readonly sessionId?: string;             // host 投递的绑定会话
  readonly locale?: 'zh' | 'en';
  /** 用户意图：true = 盯，false = 暂停。运行期状态不落在这里。 */
  readonly enabled: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}
```

- 只持久化**定义 + 用户意图**。`lastBarAt/lastClose/lastError/attempts/retryAt` 是
  运行时状态，放内存（见 5.2），避免每根 K 线写记录、每根 K 线 bump `updatedAt`
  把用户的编辑/CAS 撞掉。
- **不持久化 `previousClose`**：重启/恢复时重新 `read` 播种，避免拿停机前的旧价
  在恢复瞬间误报。

### 5.2 运行时状态（不落盘）

```ts
interface PriceAlertStatus {
  readonly alertId: string;
  readonly state: 'starting' | 'active' | 'error' | 'disabled';
  readonly transport?: 'websocket' | 'polling' | 'connecting';
  readonly lastBarAt?: string;            // 最近一根判定过的收盘
  readonly lastClose?: number;
  readonly lastError?: string;
  readonly attempts: number;
  readonly retryAt?: string;
}
```

- `PriceAlertService` 在内存维护；`list/view` 把记录 + 运行时状态 + 最近一条
  `price_hits` 合并成给界面的 view。
- 重启后状态从 `starting` 开始，arm 成功后变 `active`；不需要把状态写盘。
- 因为不写盘，状态变化不触发 `domain/changed`：arm 成功/失败/每根收盘都从宿主
  publish 完整 `PriceAlertStatusView` 到 mux `alerts`，界面订阅后直接合并。
  定义/命中的写仍走 `domain/changed`。这是有意的：50 条 1m 预警每分钟 50 次
  记录写会把 SSE 打成噪声，内存状态只推视图。

### 5.3 `price_hits`

```ts
interface PriceHitRecord {
  readonly id: string;
  readonly alertId: string;
  /** `${alertId}:${barAt}`；同一根 K 线只写一次。 */
  readonly occurrenceKey: string;
  readonly barAt: string;
  readonly price: number;
  readonly level: number;
  readonly direction: 'above' | 'below';
  readonly timeframe: MarketWatchTimeframe;
  readonly delivery: 'inbox' | 'host' | 'failed';
  readonly deliveryRef?: string;
  readonly deliveryError?: string;
  readonly createdAt: string;
}
```

- 每个 alert 保留最近 200 条，按 `createdAt` 裁剪（与 `hits` 同量级）。
- 删除 alert 时连同 hits 删除。

## 6. 运行时：`PriceAlertService`

新文件 `packages/dsh-invest-schedule/src/host/price-alerts/service.ts`，与
`ScheduleService` 并列；`openService` 用同一个 domain 实例构造两者。

### 6.1 生命周期

- `start()`：从 `alerts` 表加载全部记录；`enabled` 的 arm，`!enabled` 的不订。
- `create`：`enabled=true`，先 `supports()`，写记录，再 arm。
- `update`：**保留 `enabled`**。`enabled=true` 才 arm；`enabled=false` 只落定义，
  不因为编辑把用户暂停的预警悄悄恢复。
- `pause`：`enabled=false`，disarm。
- `resume`：`enabled=true`，`supports()` + arm。
- `remove`：disarm，删 `alerts` 记录和 `price_hits`。
- `dispose()`：停止全部订阅、bar-close timer 与重试 timer。
- 工作区：`workspace` 可选；创建/恢复/编辑时给了才校验存在。不可用 → 创建拒绝；
  运行中变没 → 运行时 `disabled`（内存状态，不落盘），用户 resume/edit 时重新校验。
- `domain/changed`：定义/命中的写仍由现有 SSE 通知界面重读；运行时状态变化不写盘，
  由 mux `alerts` 的 status 推送（见 5.2）。

### 6.2 arm / 订阅

- 创建/编辑/恢复前先 `supports()`：
  - `bad-args` / `not-covered`（周期不支持、venue 未注册、caps 不覆盖）是**永久失败**：
    创建时直接拒绝并指出字段；运行中遇到则运行时 `state='disabled'`，不重试，等用户
    改规则或手动 resume。`disabled` 不会自动恢复。
  - 工作区给了但不可用：创建时拒绝；运行中变没则 `disabled`，不自动恢复（没有
    workspace sweep；用户 resume/edit 时重新校验）。
- **事务性 arm**：先 `read(subject, {limit:2})` 取播种 bar；没有可用的已收盘 bar
  就 `state='error'`、`attempts++`、退避重试，**不建立订阅**。这样首轮 300 根历史
  永远不会参与穿线，也不需要猜「第一批」边界。
- 订阅成功：`attempts=0`、`lastError` 清空、`retryAt` 清空；如果之前是 `error`，回到 `active`。
- 瞬时失败（`investMarketWatch` 服务缺席、订阅入口抛 `unavailable`、`read` 失败）：
  `attempts++`，`state='error'`，`lastError` 记录一句；
  `retryAt = now + min(30s × 2^(attempts-1), 6h)`，timer 到点重试。`dispose` 清 timer。
- **上游取数失败不改变 state**：`createLiveBars` 会吞掉异常继续轮询，manifest 失败
  也会降级到轮询；运行时没有可靠的错误信号，不假装知道。列表/详情显示
  `lastBarAt/lastClose` 与「最近收盘 N 前」；用户据此判断是否有数据。**不做**
  「N 个周期没新 bar → error」的 watchdog（A 股收盘/周末会误报）。
- 核心 `investMarketWatch` 晚到：`ctx.inject(['investMarketWatch'])` 到达后对全部
  `enabled` 记录重新 arm；缺席时 `lastError='行情订阅面未就绪'`，定时重试。

### 6.3 收盘判定与穿线

每个 alert 的运行时状态（内存）：

```ts
{
  pending?: { time, close },
  closeTimer?: ReturnType<typeof setTimeout>,
  lastEvaluatedBarTime?: number,
  previousClose?: number
}
```

- **arm 时先播种**：`read(subject, {limit:2})`，按 `time + timeframeMs <= now` 取
  最后一根已收盘 bar，设 `previousClose`、`lastBarAt`、`lastEvaluatedBarTime`。
  没有符合的 bar → 事务性 arm 失败（见 6.2），不订阅。
- 订阅事件里 `time <= lastEvaluatedBarTime` 的一律忽略（首轮历史批量、当前正在形成的
  bar、重复帧）。
- `event.closed === true`：直接判定这根收盘 bar。
- `event.closed === false`（轮询源）：缓存当前 bar；下一帧 `bar.time` 更大时，把
  **上一根缓存 bar** 当收盘判定，再缓存新 bar；流式 `closed` 事件到达时清掉 pending。
- **bar-close timer**：每收到一根新的进行中 bar，就按 `bar.time + timeframeMs`
  安排一次判定（已过期则立即）。到点时用该 bar 当前最新的 close 判定并清 pending。
  下一个 bar 先到时先判定上一根并取消 timer。这样 11:30 / 15:00 这种**交易日最后一根**
  不需要等下一交易日开盘才提醒；同一 `bar.time` 用 `lastEvaluatedBarTime` 去重。
- 第一根播种不写 hit；播种后的下一根收盘起按方向比较；命中才写 `price_hits`、
  更新内存 `lastEvent/lastBarAt/lastClose`、投递。
- 命中后 `previousClose` 继续更新；同一 alert **可以再次触发**下一次穿线（不是一次性）。
- 穿线只认 close，不认 high/low。
- **v1 不做 `1d`**：日线的「收盘」要按交易所 session/clock 判定，不是
  `time + 1d`；留给以后带 session-aware 收盘的卡。v1 只做
  `1m / 5m / 15m / 30m / 60m`。

### 6.4 投递

把 `EventWatchRuntime` 里的宿主投递抽成 `host/alert-delivery.ts`：

```ts
deliverAlert({ title, prompt, at, sessionId? }, deps): Promise<
  | { delivery: 'inbox' }
  | { delivery: 'host'; deliveryRef?: string }
  | { delivery: 'failed'; deliveryError: string }
>
```

- `inbox`：只写 `price_hits`。
- `host`：`ctx.schedule.create({ title, prompt, timing: { kind:'at', at: max(now, barAt)+5s }, target: sessionId ? session : new_once })`；
  prompt 含 alert 标题、规则、收盘价、level、bar 时间。
- `hostPage=false` 或 `ctx.schedule` 缺席：创建时就拒绝 `delivery:'host'` 的预警
  （与事件提醒同一条校验）；运行期若宿主服务消失，回执记 `failed`，状态仍 active。
- 宿主任务必须是真实任务；不把 alert 投影成宿主任务。

## 7. HTTP / 动作

路由继续挂在 `/dsh-invest-schedule`：

| 方法 | 路径 | 作用 |
|---|---|---|
| GET | `/alerts?status=&search=` | 列表 + 状态 |
| POST | `/alerts` | 新建 |
| GET | `/alerts/:id` | 详情 + 最近 50 条 hits |
| PATCH | `/alerts/:id` | 更新（`expectedUpdatedAt` CAS） |
| DELETE | `/alerts/:id` | 删除（含 hits） |
| POST | `/alerts/:id/pause` | 暂停 |
| POST | `/alerts/:id/resume` | 恢复 |

动作沿用 `me.schedule` 前缀，新增子组 `me.schedule.alert.*`：
`list / create / update / pause / resume / remove / lastEvent`。参数用
`priceAlertSpecSchema` / `priceAlertPatchSchema` 校验，坏参数 `bad-args` 并指出字段；
与界面等价。`create/update` 的 `delivery:'host'` 同样在写入前检查 `hostPage` 与
`ctx.schedule`。

## 8. 界面

新增「我的 → 价格预警」二级页（`dsh-invest-me.items` 新条目；不新开一级 nav tab）。

### 8.1 列表 / 状态页

- 页头「价格预警」+「新建」。
- 筛选：运行中 / 已暂停 / 异常 / 全部；搜索标题或标的。
- 行：标题、`venue:ticker`、`向上突破/向下跌破 level`、周期、状态徽章
  （运行中/已暂停/异常/已停用）、最近收盘与时间、最近触发时间与投递回执。
- 运行时状态不落盘，所以宿主在 arm/失败/每根收盘时推 mux `alerts`，页面订阅合并；
  定义与命中的写仍由 `domain/changed` 的 SSE 立即刷新。
- 行内动作：暂停/恢复、编辑、删除（删除确认）。

### 8.2 编辑器

- 标题。
- 标的：复用核心 `openSymbolPicker`（venue/ticker）。多市场同 ticker 的歧义是 v1 的非目标。
- 方向：向上突破 / 向下跌破（chips）。
- 价位：number > 0。
- 周期：1m / 5m / 15m / 30m / 60m（界面写 1h，默认 1m；v1 不做 1d）。
- 投递：只记录 / 发到会话（host）。
- 工作区：可选，留空全局；错误提示按字段。
- 窄屏单列、宽屏两栏；容器查询，不用视口 media query。
- 文案进 `ctx.locale` 双语字典。

### 8.3 详情 / 状态页

- 状态 hero：运行中/已暂停/异常/已停用，最近收盘、最近 bar 时间、最近错误。
- 规则：标的、方向、价位、周期、投递、工作区、绑定会话。
- 最近命中（`price_hits` 最近 50 条）：bar 时间、收盘价、level、方向、投递回执。
- 操作：编辑、暂停/恢复、删除。

## 9. 测试与验收

### 9.1 单测

- 核心 `investMarketWatch`：周期翻译、坏周期、workspace 透传、stop、transport、
  复用 `liveSourceFor`。
- `PriceAlertService`：
  - 第一根收盘只播种；第二根穿线 fire；不穿线不 fire；
  - 向上/向下；同 bar 重复不重复写；
  - `closed:false` 轮询的「新 bar 时间 → 上一根算收盘」；
  - pause/resume、edit 重订阅、delete 清 hits；
  - arm 失败 → error + 退避；恢复后回 active；
  - 重启：已存 active 记录重新 arm，第一根重新播种；
  - delivery inbox / host（`ctx.schedule` 假实现）；hostPage=false 拒绝。
- 路由/动作：CRUD、CAS、分页/筛选、坏参数；编辑 paused 不自动恢复。
- 客户端：列表状态、编辑器校验、详情 hits、窄屏；推送合并状态，没有定时器。
- bar-close timer：11:30 / 15:00 最后一根不必等下一交易日；同一 bar 不重复。
- 事务性 arm：read 失败/没有已收盘 bar → error + 退避，不建立订阅。
- 状态只在内存：并发编辑不会因为每根 bar 的状态写而 CAS 冲突。

### 9.2 e2e

- 假 bar 源放在 **schedule 包**（`DSH_E2E_PRICE_ALERT=1` 时用它覆盖
  `PriceAlertService` 的 `marketWatch` getter），不进核心、不进生产 profile；
  它实现 `read/supports/subscribe`：`read` 返回 seed 99，订阅随后发一根 101 的
  收盘 bar，创建一个 `above 100` 的预警 → 列表/详情出现「已触发」、hits 一段、
  host 投递回执；截图覆盖列表、编辑器、详情。
- 不依赖公网，不依赖真实交易所的波动。

## 10. 风险 / 需要 builder 注意

- `LiveBars` 的 `closed` 在轮询源恒 false；价格预警必须按 §6.3 的 bar-time 过渡补，
  否则没有 stream 的 venue 永远不会触发。
- `liveSourceFor` 的 root 决定设置/代理；工作区可选，但绑定错 root 会拿错代理。
- 长驻订阅必须在 edit/pause/delete/dispose 全部释放；泄漏的表现是进程里多一条 WS
  或轮询 timer。bar-close timer 也要在 disarm/新 bar 到达时清掉。
- 运行时状态不落盘，必须由宿主推给界面；不要把“最近收盘”误当成历史事实存进 hits。
- `alerts`/`price_hits` 是同一 domain 的新表；版本保持 1 的 additive 处理与 `hits` 一致。
- 一条预警一条规则是 v1 的明确边界；多规则需要重新设计 hits/状态聚合。
- 重启不补发停机期间的穿线；第一根收盘只播种。
