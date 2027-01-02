---
title: 数据读取与订阅
description: 追踪从图表发起的一次 K 线请求，了解宿主如何选源和读取缓存。区分页面订阅与上游连接，定位卡片没有数据或行情停止更新的原因。
---

同一张行情卡片可能先显示缓存，再收到推送。排查时先确认宿主能否读到正确的数据，再看页面能否持续收到更新。

## 追踪一次 K 线请求

在运行 DSH 的机器上，把 `DSH_URL` 设为当前服务的地址，包含协议和端口。以下命令适用于 Bash，需要已经启用[<img class="package-icon" src="/blume-assets/content/_/7845d0fb2d122ee3.svg" alt="" width="20" height="20" />腾讯行情](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/integrations/dsh-invest-provider-tencent-finance)组件。

```bash
curl -fsS "${DSH_URL:?请先设置 DSH_URL}/dsh-invest/health"
curl -fsS "${DSH_URL}/dsh-invest/router/query?venue=tencent&ticker=600519&timeframe=1d&limit=3"
```

第一条应返回插件版本和健康信息。第二条请求最近三根日线。检查实际来源、返回时间和缺口，休市或历史不足时不要把少于三根直接判为程序错误。

```mermaid
flowchart TD
  Q["请求标的、市场、周期和时间范围"] --> R["Router 校验参数，选择覆盖该请求的来源"]
  R --> C{"本地历史或缓存能回答吗？"}
  C -->|能| B["返回数据和时间信息"]
  C -->|不能| F["HostFeed 合并相同请求"]
  F --> P["调用 history.fetch"]
  P --> B
```

Router 先检查市场、标的和周期是否匹配。允许自动选源时，同一 `plane` 的候选可根据近期可用性、速度和数据新鲜度重新排序，并在预算内回退。`sceneSelection` 设置为 `declared` 时使用声明顺序的首选项。参见[核心配置](/config)。

`asOf` 表示这份数据的时间，`stale` 表示返回了旧值。旧值可以帮助页面保持可读，不能据此认定刚才的上游请求成功。

## 给卡片提供数据集

当一组数据没有自然的标的和周期，例如某市场的涨跌分布，可以注册命名数据集（dataset）。工作台页面通过场景（scene） (为同一类展示约定共同的输出格式，让卡片可以切换数据来源。)订阅数据，即使只有一个来源也要绑定场景。可以用[市场情绪应用模板](/starters#app)跟着走一遍。

1. 应用用 `provideScene` 声明场景 ID、版本和数据校验方法。
2. 提供商用 `provideDataset` 注册实现，提供 `read`，按需提供 `subscribe`。
3. 用 `provideSceneBinding` 把 `source` 指向数据集 ID，`sceneVersion` 必须与场景版本匹配。
4. 页面通过 `invest.data.scene.subscribe` 订阅场景 ID。根据返回的 `source` 确认实际数据集，`degraded` 可提示发生过回退。

浏览器端用 `invest.data.scene.peek` 读最近的场景快照，用 `invest.data.scene.refresh` 请求刷新。宿主插件或定时任务需要读取一次时，可使用 `ctx.investReads.dataset` 和 `ctx.investReads.detail`。

## 区分两段连接

| 连接 | 谁维护 | 断开后检查 |
| --- | --- | --- |
| 页面到 DSH 的 `/dsh-invest/mux` | 客户端与宿主的订阅服务 | 页面是否在线、订阅是否活跃、对应 `kind` 是否有帧 |
| DSH 到行情服务 | InvestHub 与提供商的 `stream` 驱动 | 上游连接、代理、凭据、通道和订阅键 |

页面把多个逻辑订阅放在一条连接上。宿主按订阅身份复用上游，最后一个订阅者离开后会保留短暂的宽限期。`latest` 只保留最新结果，`journal` 按顺序交付事件。组件卸载时要释放订阅，避免更新继续投到已经离开的页面。

`dataset` 请求由 DatasetHub 处理。没有上游推送能力时，它可以按间隔调用 `read`。所以页面收到 WebSocket 帧并不代表上游也使用 WebSocket。真实推送的实现见[实时订阅](/provider-streams)。

## 判断是否命中缓存

- **浏览器**　内存和 IndexedDB 可以先展示历史 K 线或上次的数据集快照。刷新页面并不一定重新请求上游。
- **宿主**　相同窗口的行情请求可复用内存结果。DatasetReader 也会合并请求并短暂保留失败结果，连续刷新可能得到同一次失败。
- **磁盘**　行情湖可为已收盘的历史区间供数。排查回填缺口时，校对市场键、标的代码、周期和日历，参见[历史回填](/provider-lake)。

图表文档、自选和交易会话属于[用户文件](/privacy)，排查缓存时不要删除整个投资目录。

## 按症状定位

| 症状 | 在 [HTTP 路由](/http-routes) 中检查 |
| --- | --- |
| 组件启用后找不到来源 | `/provider-status` 的包归属和 `/sources` 的来源能力 |
| 能搜到但读不到 K 线 | `/router/query` 的市场、周期和实际来源，`/router/coverage` 的时间范围 |
| 卡片没有可选来源 | `/datasets` 中是否有目标数据集，`/scenes` 中的绑定、版本和候选 |
| 数据能读取，页面不再更新 | `/health` 中的 `mux` 和 `stream`，再查订阅释放与重连 |

Router 返回 `bad-args`（400）时先修请求，`not-covered`（404）时检查覆盖范围，`rate-limited`（429）时降低频率，`upstream-error`（502）时检查凭据、代理和响应结构。`cancelled`（499）表示调用已取消。
