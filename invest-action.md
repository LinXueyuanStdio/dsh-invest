---
title: 用 invest_action 查询投资数据
description: 在 DSH 对话里查贵州茅台的报价和日线。用 list_actions 和 view_action 核对参数，按来源和市场选标的，区分查询翻页与大结果续读。
search:
  keywords: [invest_action, invest action, 助手工具, 动作调用, list_actions, view_action, read_result, data.search]
---

`invest_action` 是 DSH 助手调用投资工作台的工具。在对话里说清楚要查的标的、来源和时间范围，助手会选择相应的动作。下面的例子只读公开行情，无需交易账户，也不用打开图表。

**复制到 DSH 对话，查询贵州茅台的报价和最近五根日线**

> 请用 invest_action 查腾讯行情里贵州茅台（600519）的最新价、涨跌幅和报价时间，再按日期从早到晚列出最近五根日线的开盘价和收盘价。标明数据来源、是否过期和缺失的字段。只读查询，不修改图表、自选或账户。

如果助手找不到工具，在 DSH 的 **插件** 页确认投资插件已启用，再到插件详情检查 [`injectInvestAction` 配置](/config)。关闭它后仍可手动使用工作台。

## 查动作还是查数据？

每次调用只选一个动作。`name` 是动作名，`args` 是参数对象，省略时默认为空对象。下表和后面的 JSON 都是传给 `invest_action` 的输入。

| 你知道什么 | 调用示例 | 看返回结果中的什么 |
| --- | --- | --- |
| 想浏览当前会话的全部动作 | `{"name":"list_actions"}` | 按前缀分组的动作名 |
| 记得部分名称或标题 | `{"name":"list_actions","args":{"query":"^data[.]read_"}}` | 匹配的动作定义。结果太长时只列摘要 |
| 已知动作名，想查参数 | `{"name":"view_action","args":{"actionName":"data.read_quotes"}}` | 参数定义 `args`，以及动作提供的 `examples`、`returns`、`links` 和 `errors` |
| 只知道研究主题 | `{"name":"data.search","args":{"query":"财经日历"}}` | `items[].kind` 区分标的、场景、数据集和金融动作，`items[].next` 给出下一步调用 |

`list_actions` 的 `query` 是匹配动作名和标题的正则表达式，忽略大小写。`data.search` 用关键词搜索，也可以用 `types` 限定范围，例如 `["scene","dataset"]`。

在[动作 API 参考](/actions)中按功能查找动作，展开 [data.read_quotes](/actions#action-data-read_quotes) 即可复制报价示例、查看参数和返回结构。实际可用的动作取决于本机插件和当前会话，可用 `GET /dsh-invest/action-catalog` 批量查询。

## 从代码查到报价和日线

1. **确定来源和市场**

    已知代码时直接用 `data.search_instrument`。在 `rows` 里核对名称，取出匹配行的整个 `instrument` 对象。相同代码可能出现在多个市场，保留原样的 `venue`、`market` 和 `ticker`。

    ```json
    {
      "name": "data.search_instrument",
      "args": { "query": "600519", "venue": "tencent", "market": "stock" }
    }
    ```

    没有匹配行时，先用 `data.list_catalogs` 检查市场目录的覆盖和状态。下面两步以搜索返回腾讯股票市场的 `600519` 为例。

2. **批量读报价，检查缺失项**

    `data.read_quotes` 接收 `instruments` 数组。即使只查一只股票，也要把标的放进数组。用 `fields` 指定额外字段。

    ```json
    {
      "name": "data.read_quotes",
      "args": {
        "instruments": [{ "venue": "tencent", "market": "stock", "ticker": "600519" }],
        "fields": ["volume", "amount"]
      }
    }
    ```

    在 `quotes` 中读最新价 `price` 和涨跌幅 `pct`（`1.23` 表示上涨 1.23%）。用 `providerId`、`asOf` 和 `stale` 核对来源、报价时间和是否过期。批量查询漏掉的标的在 `missing`，单条报价缺少的字段在该行的 `missingFields`。缺失值不要填成零。

3. **用同一个标的读五根日线**

    `data.read_bars` 每次接收一个 `instrument`。日线用 `1d`，如需限定时间范围，`from` 和 `to` 都用毫秒时间戳。

    ```json
    {
      "name": "data.read_bars",
      "args": {
        "instrument": { "venue": "tencent", "market": "stock", "ticker": "600519" },
        "timeframe": "1d",
        "limit": 5
      }
    }
    ```

    `bars` 按时间升序排列，`time` 是开盘时间。按日期核对 `open` 和 `close`，盘中最后一根日线的收盘价仍可能变化。只有报价、没有日线时，检查[历史行情覆盖和周期](/data-sources#troubleshoot)。

## 继续查档案、账户或策略

| 目标 | 如何选动作 |
| --- | --- |
| 公司新闻或合约规格 | 把 `instrument` 传给 `data.view_instrument`，先看 `availableSections`，再用 `sections` 选分区，例如 `["news"]` 或 `["specification","funding"]`。 |
| 场景或数据集 | 用 `data.search_scene` 或 `data.search_dataset` 找到 ID。用 `data.view_scene` 或 `data.view_dataset` 核对来源与参数，再把 `sceneId` 或 `datasetId` 和对应的 `params` 传给 `data.read_scene` 或 `data.read_dataset`。 |
| 盘口或公开成交 | `data.read_orderbook` 读买卖盘快照，`data.read_trades` 读公开成交的首帧。个人成交记录用 `executor.list_fills`。 |
| 当前图表的 K 线 | `{"name":"chart.read_bars","args":{"limit":30,"barOffset":0}}` 读取图表当前标的和周期的最近 30 根 K 线。用 `barOffset` 向前翻页。指定标的和时间范围时用 `data.read_bars`。 |
| 数据源与插件设置 | `settings.list_sources` 列出已注册源。用 `settings.get` 查自定义源，用 `settings.configure_source` 修改已有内置源或自定义源。要改插件参数，先在 `settings.list_providers` 核对 `providerId` 和字段，再用 `settings.configure_provider`。密钥建议在插件设置页填写。 |
| 账户资产 | 从 `executor.list_accounts` 的同一行取 `executorSessionId` 和 `accountId`。用 `executor.read_account` 选 `summary`、`exposure`、`performance` 或 `reconciliation` 分区，用 `executor.list_positions` 查持仓。若 `complete` 为 `false`，先看账户列表的 `failures`。 |
| 风控与对账 | 用 `executor.list_risk_rules` 查风控规则，用 `executor.list_reconcile_policies` 查对账差异处理策略。创建或更新策略时，分别填写 `riskRuleId` 和 `reconcilePolicyId`。新执行会话会保存创建时的选择，之后修改策略不会改变已有会话的对账规则。 |
| 策略归因 | 从 `strategy.list` 取 `strategyId`，用 `strategy.status` 查归属于策略的持仓、敞口和盈亏，用 `strategy.nav` 查净值序列。 |

持续跟踪时，按订阅范围选择同一行的三个动作。查询只返回当前助手自己的订阅。退订时传入查询结果里的 `subscriptionId`。

| 订阅范围 | 订阅 | 查询 | 退订 |
| --- | --- | --- | --- |
| 当前工作区的临时研究 | `data.subscribe` | `{"name":"data.list_subscriptions"}` | `data.unsubscribe` |
| 已关联执行会话的账户、成交或策略信号，三步都要传 `executorSessionId` | `executor.subscribe` | `{"name":"executor.list_subscriptions","args":{"executorSessionId":"es_1"}}` | `executor.unsubscribe` |

## 翻页和续读

| 返回的标记 | 下一次调用 |
| --- | --- |
| 查询结果中有 `nextCursor` | 继续调用原查询动作，保留筛选条件，把值传给 `args.cursor`，获取下一批记录。 |
| `format` 为 `json-parts` | 这次结果被拆成多页。把顶层 `next` 对象原样传给 `invest_action`，直到 `next` 为 `null`。 |

例如，若第一段返回下面的 `next` 内容，第二次调用就用这个对象。实际使用时保留返回的 `resultId` 和页码。

```json
{ "name": "read_result", "args": { "resultId": "本次返回的快照 ID", "page": 2 } }
```

`read_result` 只读同一份快照，不会重新执行动作。`parts` 中的 `path` 指向原始 JSON 路径，数字表示数组下标，`offset` 是数组或字符串片段的起点，`value` 是内容。先拼完本次结果，再检查其中的 `nextCursor`。

快照仅限原对话和工作区，最多保留 10 分钟。如果快照已失效或提示无法续读，缩小范围后重新做只读查询。

## 如何判断调用是否成功

> **写入超时先核对状态**
>
> `完成` 只说明动作返回了结果。提交委托后，用 `executor.list_orders` 查委托状态，用 `executor.list_fills` 核对成交。遇到 `timeout` 或结果未知时，按[交易记录与对账步骤](/trading)核实，确认前不要重发。

- **未完成** 表示业务拒绝，例如风控未通过。先看返回的原因。
- **失败** 表示工具或动作执行出错。`bad-args` 时用 `view_action` 核对必填字段、类型和允许的参数名，删除未声明的参数。`action-unknown` 时重新查当前会话的动作清单。
- **缺少截图动作** 时，确认当前会话的图表页已就绪。`list_actions` 默认不打开面板。需要切到图表时可传 `{"name":"list_actions","args":{"autoOpenPath":"chart"}}`。若收到 `client-unavailable` 或 `blocked-session`，请用户确认前台会话和面板，避免反复切换。
