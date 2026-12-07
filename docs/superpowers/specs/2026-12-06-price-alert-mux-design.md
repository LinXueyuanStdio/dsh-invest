# 价格预警接入 mux + agent 订阅设计

Status: implemented (2026-12-06)
Date: 2026-12-06
Related: [price-alert design](./2026-12-06-price-alert-design.md)、[mux 协议](../../architecture/05-data.md)

## 1. 为什么

价格预警已经能收盘穿线、落 `price_hits`、在「我的 → 价格预警」增删改查；但它现在
有三个缺口：

1. 界面靠 10 秒轮询，命中要等下一拍；
2. 命中事件没有进入 mux，浏览器/agent 都不能用现成的订阅平面；
3. agent 只能 `me.schedule.alert.*` 改定义，不能像 executor session 那样订阅命中。

用户选择：**只加 `alerts` kind**；行情 bars 继续走 `liveSourceFor`/`liveRegistry`；
agent 订阅**参考 executor session** 的 `subscribe` 语义；浏览器页面改成纯推送，
不再轮询。

## 2. 决定

### 2.1 核心 `ctx.investAlertStream`

core 不 import schedule，提供一条通用的预警事件流：

```ts
export interface InvestAlertEvent {
  readonly type: 'hit' | 'changed' | 'status';
  readonly alertId: string;
  readonly at: string;
  /** 事件载荷：hit 带 { title, rule, hit }；changed/status 是轻量信息。 */
  readonly payload: unknown;
}

export interface InvestAlertStream {
  publish(event: InvestAlertEvent): number;
  subscribe(
    key: { readonly alertId?: string },
    listener: (event: InvestAlertEvent) => void,
  ): { stop(): void };
}
```

- `subscribe({})` = 全部预警；`subscribe({ alertId })` = 单条。
- 不存历史、不补发；journal 语义由 mux broker 的连接/宽限负责。
- core 在 `apply` 里 `ctx.provide('investAlertStream', …)`，schedule 通过
  `ctx.inject(['investAlertStream'])` 拿 getter；缺席时只保留轮询。

### 2.2 mux kind `alerts`

- `KIND_IDS` 新增 `'alerts'`；`KindInfo`：
  `{ id:'alerts', title:{zh:'预警事件',en:'Alert events'}, key:'structured', delivery:'journal', version:1 }`。
- key 归一：`{ alertId?: string }`；空对象 = 全部；非法 `alertId` = bad-args。
- identity：`alerts\0${alertId ?? '*'}`；同一 key 的浏览器/agent 共用一条 broker ref。
- planner 直接订阅 `InvestAlertStream`，把事件 `sink.push`；不新建上游连接。
- 注册进 core 的 `kindRegistry`（D-54 不变：kind 仍只在 core 注册）。

### 2.3 agent 订阅：参考 executor session

- agent 仍用 executor session 的 **`subscribe` action**（`executor.submit` 提交）：
  `{ name:'subscribe', args:{ kind:'alerts', key:{ alertId? } } }`。
- `MuxSessionSubscriptions` 已按 `agentSessionId` 归属、按 kind/key 去重、把帧
  折成 inject 投递；`alerts` 只需通过 `isKindId` 与 `agentDenyOf`（默认放行）。
- 不为 alerts 另造一条“全局订阅”通道；`me.schedule.alert.*` 继续负责定义/状态，
  订阅走 executor session 的同一套 `subscriptionId`/`unsubscribe`。
- `me.schedule.alert` 动作组描述里补一句：收命中用 `executor.submit subscribe
  kind=alerts`，避免 agent 猜。

### 2.4 浏览器推送

- core client 新增 `ctx.invest.alerts`：
  ```ts
  interface InvestAlertsApi {
    subscribe(
      key: { alertId?: string },
      handlers: { onAlert(event): void; onStatus?; onError? },
    ): (() => void) | undefined;
  }
  ```
  底层是 mux `alerts` port；mux 不可用时返回 `undefined`。
- schedule 的 `PriceAlertStore`：`connect(alerts)` 订阅 `{}`；收到
  `hit/changed/status` 后把载荷合并进快照，不再发 HTTP。首读只做一次；
  端口晚到时短暂重试。
- 详情页的运行时状态取自 store 快照；命中历史只在 lastEvent 变化时重取。

### 2.5 发布点

`PriceAlertService` 新增 `alertStream` getter，并在这些点 publish：

| 事件 | 时机 | payload |
|---|---|---|
| `hit` | `price_hits` 写入成功后 | `{ title, rule, hit }` |
| `changed` | create/update/pause/resume/remove 成功后 | `{ reason, enabled?, view? }`；删除为 `{ reason, deleted: true }` |
| `status` | arm 成功、arm 失败、disabled、每根收盘 | 完整的 `PriceAlertStatusView` |

每根收盘也 publish 一次 status（1m 预警最多每分钟一次），界面不再靠轮询补
`lastBarAt/lastClose`。

## 3. 非目标

- 不改行情 bars 的订阅链路；不把 `liveSourceFor` 换成 mux broker。
- 不新增全局 `me.schedule.alert.subscribe` 动作；订阅语义就是 executor session 的
  `subscribe`/`unsubscribe`。
- 不做 alerts 的历史回放/持久化事件日志；`price_hits` 仍是查询源。
- 不做多规则、日线、离线补发（沿用上一张卡）。

## 4. 验证

- core：alert stream 过滤/多订阅/停止；alerts planner 的 key/identity/帧；
  `MuxSessionSubscriptions` 用 kind=alerts 开订阅、publish 后投递一次、unsubscribe。
- schedule：hit/changed/status 发布到 fake stream；浏览器 store 的推送直接合并
  视图/状态/命中，没有定时器；e2e 价格预警故事把首帧等待收紧到 5s，证明不是等
  轮询。
- 现有 125 个 schedule 测试与 5 个 e2e 故事继续通过。
