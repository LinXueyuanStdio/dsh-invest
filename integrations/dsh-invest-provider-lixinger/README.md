# dsh-invest-provider-lixinger

把**理杏仁开放 API 的指数跟踪基金**注册成核心的 dataset：

| dataset | 内容 | 参数 |
|---|---|---|
| `lixinger:tracking-fund` | 某个指数的跟踪基金，过滤出场内 ETF | `index`：6 位指数代码，如 `000300` |

指数详情页的「相关 ETF」tab（`dsh-invest-market`）订阅这份 dataset：点一行就打开
`eastmoney.sh.etf:<code>` / `eastmoney.sz.etf:<code>`。

## 为什么是 dataset

「指数 → 跟踪它的基金」是某一刻的一张反向关系表，**没有 symbol / timeframe 轴**，
所以它不是 venue 的 history 面。硬套 venue 会让图表标的选择器里出现一堆点不动的东西。

## 为什么单独一个包

理的接口协议（端点、`POST` + body 里的 `token`、`stockCode`/`name`/`shortName` 字段、
`code === 1` 的成功约定）是**理杏仁的**知识。核心的判据是「某个上游的协议知识出现在
别的包里就是缺陷」，所以它不留在 `dsh-invest-provider-eastmoney` 里 —— 那个包只该认识东财。

## Token

理杏仁的接口需要账号 Token（开放 API 按调用量计费）。两条来源，先到先得：

1. **投资设置 → 理杏仁**（或插件页的行页）：写进 DSH 官方凭据域，引用名 `LIXINGER_TOKEN`；
2. **启动环境** `LIXINGER_TOKEN`（项目 `.env` 或宿主进程环境）。

界面上只显示「已配置 / 掩码」，值不会回显、不进日志、不进 URL（接口要求 `POST` body）。
留空保存表示「不改」——打开卡片什么都不动就保存，不会清掉已有 Token。

> 只导出环境变量的部署也能用：宿主凭据域缺席时，dataset 直接读启动环境。

## 失败语义

| 情况 | 折成 | 界面 |
|---|---|---|
| 429 | `rate-limited` | 「限速，稍后重试」 |
| `code !== 1`（Token 无效/额度用尽） | `upstream-error` | 上游给的 `message`（只提字段名，不回显 Token） |
| 非 2xx | `upstream-error` | HTTP 状态码 |
| 空 `data` | **合法空表** `{ index, rows: [] }` | 「暂无」 |
| 不是 6 位指数代码 | `bad-args` | 参数错误，不是上游故障 |

## 缓存与轮询

跟踪关系按季度调整，不是行情：`minIntervalMs = 1h`、`cacheTtlMs = 6h`。
不参与 5s 的行情轮询。

## 已知限制

- 只接 **A 股指数**（`/api/cn/index/tracking-fund`）；港股/美股的 tracking-fund 没接。
- 「是不是场内 ETF」靠三个判据：上游 `exchange` 是 `sh` / `sz`（`jj` 是场外）、
  名称含 `ETF` / `交易型开放式`（挡掉普通指数基金与 LOF），且名称不含 `联接`
  （`鹏华沪深300ETF联接(LOF)A` 这类场外复制品也可能挂在交易所）。
- 只在没有 `exchange` 的响应里才按代码前缀（15/16 深市、50–59 沪市）推 `market`；
  推断不出来的行直接丢弃，不猜。
- 没有 Token 就没有数据。这不是 bug，是理杏仁的计费模型。

## 许可

MIT。上游数据归理杏仁，见 `THIRD-PARTY-NOTICES.md`。
