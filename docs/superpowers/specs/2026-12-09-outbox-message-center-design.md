# Outbox 消息中心：持久化、两级缓存与列表

Status: implemented（2026-12-09）
日期：2026-12-09
范围：核心 `dsh-invest` 的 outbox host 面、浏览器半的 outbox 缓存与列表、首页右上角
消息入口、图表页顶栏提醒入口、schedule 的价格预警与事件提醒投递。

## 1. 结论

1. **outbox 是给用户推送的消息的唯一落点。** 价格预警命中、事件提醒命中、图表脚本
   `alert` 都先写入 outbox，再由 outbox 决定列表与瞬时 toast；不再由各个插件各自
   `showToast` 或各自维护一份历史。
2. **两级缓存。** 第一级是宿主 SQLite（`$DSH_HOME/invest/outbox.sqlite`），第二级是
   浏览器 IndexedDB（`dsh-invest:outbox`）。列表先读 IndexedDB 立刻出内容，再用宿主
   的 `GET /dsh-invest/outbox` 校准；实时消息由 mux `outbox` 推送。
3. **一个列表，两个入口。** 首页右上角的 Bell 与图表页顶栏原「提醒」按钮把同一个
   `invest:outbox` 页压进宿主页面栈，不使用 Modal。图表页不再使用 Vela 自带的
   alerts 铃铛；脚本提醒在 Vela `alert` 事件里进入 outbox，因此换入口不丢功能。
4. **读状态是用户状态。** `readAt` 持久化在宿主库，IndexedDB 只镜像；列表打开时
   标记单条，「全部已读」一次提交。跨页面的读状态在下次同步时校准。
5. **outbox 不是系统通知。** DSH App/浏览器没运行时不会弹；消息留在宿主库里，
   下次打开页面时出现在列表顶部。

## 2. 消息模型

```ts
type OutboxKind = 'price-alert' | 'event-alert' | 'chart-alert' | 'system';
type OutboxSeverity = 'info' | 'success' | 'warning' | 'error';

interface OutboxMessageRefs {
  venue?: string;
  ticker?: string;
  market?: string;
  name?: string;
  alertId?: string;
  hitId?: string;
  taskId?: string;
  chartSlug?: string;
  sessionId?: string;
  workspace?: string;
  url?: string;
}

interface OutboxMessage {
  id: string;
  kind: OutboxKind;
  severity: OutboxSeverity;
  title: string;
  body?: string;
  at: string;       // ISO，消息发生的时刻
  readAt?: string;  // ISO，已读时刻；缺席 = 未读
  source?: string;  // 发布方插件 id
  refs?: OutboxMessageRefs;
  dedupeKey?: string;
}
```

- `title` / `body` 由发布方在**发布时**写好，不在渲染时查语言服务。价格预警与事件提醒
  按创建时记录的语言生成；图表脚本提醒使用脚本自己的文本与指标名。
- `refs` 只放结构化身份，不从 `id` 或展示字符串反解 venue/ticker。
- `dedupeKey` 用于幂等：同一 key 的第二次发布返回已有消息，不新增、不再推送。
- 保留上限：宿主 500 条，浏览器 300 条；超出按 `at` 从旧到新删除。

## 3. 宿主面

### 3.1 存储

`createOutboxService({ file, warn, now })`：

- 表：

```sql
CREATE TABLE IF NOT EXISTS outbox (
  id         TEXT PRIMARY KEY,
  kind       TEXT NOT NULL,
  severity   TEXT NOT NULL,
  title      TEXT NOT NULL,
  body       TEXT,
  at         INTEGER NOT NULL,
  read_at    INTEGER,
  source     TEXT,
  refs       TEXT,
  dedupe_key TEXT
);
CREATE INDEX IF NOT EXISTS outbox_at ON outbox(at DESC, id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS outbox_dedupe ON outbox(dedupe_key)
  WHERE dedupe_key IS NOT NULL;
```

- 写路径懒建库、建表；读路径在文件不存在时返回空表，不创建任何东西。
- 库打不开时退回**进程内环形缓冲**，列表与已读仍可用，重启丢失；只告警一次。
- 读失败只返回空表或跳过坏行，不让消息中心变成整页错误。

### 3.2 服务

```ts
interface InvestOutboxService {
  push(input: OutboxPushInput): OutboxMessage;
  list(options?: { limit?: number }): { items: OutboxMessage[]; unread: number };
  markRead(ids: readonly string[] | 'all'): { updated: number; unread: number };
  unread(): number;
  subscribe(listener: (event: OutboxEvent): void): () => void;
}
```

服务键是 `ctx.investOutbox`。`push` 只做校验、幂等、落库、保留裁剪与通知；不认识
价格预警、事件提醒或脚本的字段。

`OutboxEvent` 只有两种：

```ts
type OutboxEvent =
  | { type: 'message'; message: OutboxMessage }
  | { type: 'read'; ids?: string[]; all?: boolean; readAt: string };
```

### 3.3 HTTP

| 方法 | 路径 | 结果 |
|---|---|---|
| GET | `/dsh-invest/outbox?limit=` | `{ items, unread }` |
| POST | `/dsh-invest/outbox` | `{ item }`（同 id 幂等） |
| POST | `/dsh-invest/outbox/read` | `{ updated, unread }` |

- `limit` 默认 100、上限 500。
- 写路径接受客户端生成的 `id` 与 `readAt`：浏览器先写 IndexedDB 再补发，断网时消息
  不丢。
- 只允许本机访问；错误信封与 watchlist 一致（扁平 `{ code, message }`）。

### 3.4 mux

新增 kind `outbox`（journal、structured key `{}`）。它只把
`InvestOutboxService.subscribe` 的事件转给浏览器。读事件也走这条，两个页面同时
打开时已读状态不用等下一次全量同步。

## 4. 浏览器面

### 4.1 IndexedDB

库 `dsh-invest:outbox`，版本 1，object store `messages`（keyPath `id`，索引 `at`）。

- 打开失败、隐私模式、配额满都退回内存缓存，不影响页面。
- 收到实时消息、发布本地消息、标记已读都会写回。
- 全量同步成功后用宿主结果整体替换本地表，避免陈旧的未读状态长期存在。

### 4.2 store

`createOutboxStore({ api, persistence, notify, now })`：

- 快照：`{ status: 'ready' | 'error', syncing, items, unread, cached, error? }`。
- 启动：先 `load()` IndexedDB（立即可见），再 `sync()`。
- `sync()`：先补发本地 `pending` 消息，再 `GET /outbox`；成功即整体替换本地表，
  失败保留缓存并把 `cached` 置真。
- 实时事件：`message` 插入并 toast，`read` 更新读状态。
- `publish()`：图表脚本提醒用。本地先生成 `id` 并写入 store/IndexedDB，再 POST；
  失败保留 `pending`，下次同步补发。
- 标记已读：先乐观更新，再 POST；失败保留本地状态并在下一次 `sync()` 校准。
- 瞬时 toast 只在**新消息**进入时发；启动时的同步结果不弹。
- 单例由核心 `apply` 启动，页面刷新才重建。

### 4.3 列表

`OutboxPage` 注册成页面栈 kind `invest:outbox`，内容由 `PageHeader` + `OutboxPanel`
组成：

- 头部由页面自己画（`PageHeader`：返回 + 「消息」）；返回、Esc、浏览器后退与
  返回手势都由页面栈负责。`OutboxPanel` 只画工具栏与列表。
- 工具栏：`全部 / 未读 / 预警 / 图表` 四个文字筛选项（活动项下方 2px 品牌色线），
  右侧「全部已读」。`未读` 项带未读数。
- 列表按自然日分组：`今天`、`昨天`、`M月D日`；分组标题粘在滚动区顶部。
- 行是一个按钮：左侧 28px 圆形事件字形，一条贯穿分组的时间轴细线；标题一行、
  相对时间贴右，正文一行（`body` 可空）。类型由字形与筛选项表达，不在行内重复。
  未读行左侧 2px 品牌色竖条并加浅色底；已读行标题降为次级墨色。
- 行点击：有结构化标的就打开标的详情并关闭列表；只有 URL 就用新标签打开；
  两者都没有时只标记已读。
- 空态：居中铃铛、`还没有新的消息`、一句「价格预警、事件提醒和图表脚本提醒都会
  出现在这里。」
- 首次同步且无缓存：三行骨架。同步失败：列表顶部一条可重试提示，已有缓存照常显示。
- 时间格式走 `Intl`，语言跟随页面；数字用 tabular-nums。
- 页面占满活动席位（右栏 tab 或左栏全局面板），窄屏与宽屏同一套版式。

## 5. 入口

### 5.1 首页右上角

Bell 按钮保留 `aria-label="消息"`，增加未读徽标（>99 显示 `99+`）。点击调用
`openOutbox()`，把 `invest:outbox` 压进页面栈。原来的「消息」空态弹窗删除。

### 5.2 图表页顶栏

Vela 顶栏右侧的 `alerts` 从主图表页组合里移除，换成 `dsh-invest.outbox` 动作：
图标是铃铛，label 是「提醒 / Alerts」，点击调用 `openOutbox()` 打开同一个页面栈
消息页。

标的详情图的内嵌图表保留 Vela 自己的 alerts 铃铛；它的脚本提醒同样进入 outbox
（capture 在 `createVelaController` 内，对所有 cell 生效）。

## 6. 发布方

| 来源 | 入口 | title | body | refs |
|---|---|---|---|---|
| 价格预警命中 | `PriceAlertService.evaluate` 落 `price_hits` 后 | `ticker 上穿/下穿 level` | `来源 · timeframe 收盘 price` | `alertId/hitId/venue/ticker/market` |
| 事件提醒命中 | `EventWatchRuntime.storeHit` 落 `hits` 后 | 命中候选标题 | 订阅名 + 摘要首行 | `taskId/venue/ticker/url` |
| 图表脚本提醒 | `createVelaController` 的 `chart.on('alert')` | 脚本消息首行 | 指标名 + 标的 + 周期 | `chartSlug/venue/ticker` |

价格预警与事件提醒仍在各自的表里保留命中记录；outbox 是**给用户看的那一份**，
不是命中的唯一存储。

## 7. 迁移

- 删除 `dsh-invest-schedule/src/client/alert-outbox.ts` 与它的用例：toast、24 小时
  补发与 localStorage 游标都由 outbox 取代。补发不再需要 —— 命中的每一条都已经在
  宿主库里，页面下次打开时由列表显示。
- 删除 `priceAlert.toast.*` 文案：它们只被旧 outbox 使用。
- schedule README 与 `docs/schedule/index.html` 的「全局 outbox」段改写为
  「命中写入核心 outbox」。

## 8. 验收

- 宿主库：重启后消息仍在；同 `dedupeKey` 不重复；超过 500 条丢最旧；库坏只告警。
- 浏览器：刷新后先出缓存；断网打开列表显示缓存与可重试提示；恢复后同步成功。
- 首页：Bell 未读数正确；点开是页面栈的 `invest:outbox` 页；返回键回到首页；
  点「全部已读」徽标消失。
- 图表：顶栏按钮打开同一个页面栈消息页；Pine 脚本 `alert()` 进入列表并弹 toast。
- 价格预警：命中后列表出现一条、首页徽标 +1、toast 出现；e2e 截图包含列表。
- 双语：中英文列表的标题、筛选项、空态、分组与相对时间都正确；明暗两套主题下
  未读竖条、时间轴与分组标题可读。
- 定向测试与构建通过；按仓库约定不跑全量。
