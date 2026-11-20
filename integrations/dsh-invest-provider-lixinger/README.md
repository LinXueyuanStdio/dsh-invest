# dsh-invest-provider-lixinger

把**理杏仁开放 API 的指数跟踪基金**注册成核心的 dataset：

| dataset | 内容 | 参数 |
|---|---|---|
| `lixinger:tracking-fund` | 某个指数的跟踪基金，过滤出场内 ETF | `index`：6 位指数代码，如 `000300` |
| `lixinger:index-fundamental` | 指数估值（PE-TTM/PB/PS-TTM/股息率）与 10 年/5 年分位 | `index` |
| `lixinger:index-constituents` | 指数样本名单（**无权重**） | `index` |
| `lixinger:company-fundamental` | A 股个股估值（PE-TTM/PB/PS-TTM/股息率）与 10 年分位 | `ticker`：6 位代码，如 `600519` |

界面上的三处落点（都在 `dsh-invest-market`）：

- 指数详情「相关 ETF」：点一行就打开 `eastmoney.sh.etf:<code>` / `eastmoney.sz.etf:<code>`；
- 指数详情「估值」：中证官方文件失败时回退到这里 —— 官方只有当前值，这里补的是分位；
- 指数详情「成分股」：回退链 东财 → 中证 → 国证 → **理杏仁** → 新浪（理杏仁没有权重）；
- 个股详情「基本面」：只对 A 股个股出现。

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

## 单位

- 分位点与股息率都是**百分数**（`67.34` 表示 67.34%）；上游的 0–1 比率在 host 半换算，
  界面不再乘 100。
- 金额是元；指数收盘是点位。

## 财报口径

个股估值在上游按财报类型拆成多个端点（非金融 / 银行 / 证券 / 保险 / REIT / 其它金融）。
本包先查一次 `/api/cn/company` 的 `fsTableType` 再拼端点 —— **用错一支不会报错**，只会把
银行股的 PE 算成非金融口径。`fsTableType` 认不出来时如实回 `not-covered`，不猜。

## 失败语义

| 情况 | 折成 | 界面 |
|---|---|---|
| 429 | `rate-limited` | 「限速，稍后重试」 |
| `code !== 1`（Token 无效/额度用尽） | `upstream-error` | 上游给的 `message`（只提字段名，不回显 Token） |
| 非 2xx | `upstream-error` | HTTP 状态码 |
| 空 `data` | **合法空表** `{ index, rows: [] }` | 「暂无」 |
| 不是 6 位代码 | `bad-args` | 参数错误，不是上游故障 |
| 认不出的财报类型 / 上游没有这只股票 | `not-covered` | 「不覆盖」，让上层回退或如实说没有 |

## 缓存与轮询

四份都是日频/季度频数据，不是行情：`minIntervalMs = 1h`、`cacheTtlMs = 6h`。
不参与 5s 的行情轮询。

## 已知限制

- 只接 **A 股指数与 A 股个股**；港股/美股的对应端点没接。
- 指数成分没有权重（上游不给）；要权重走 `cnindex:*` 或东财。
- 个股估值分位用的是近 10 年；5 年口径没接（同一次请求里加指标要 ×2 的载荷，界面也放不下）。
- 三表全文（利润表/资产负债表/现金流量表）没接 —— 那是另一个量级的面，本包只回答「贵不贵」。
- 「是不是场内 ETF」靠三个判据：上游 `exchange` 是 `sh` / `sz`（`jj` 是场外）、
  名称含 `ETF` / `交易型开放式`（挡掉普通指数基金与 LOF），且名称不含 `联接`
  （`鹏华沪深300ETF联接(LOF)A` 这类场外复制品也可能挂在交易所）。
- 只在没有 `exchange` 的响应里才按代码前缀（15/16 深市、50–59 沪市）推 `market`；
  推断不出来的行直接丢弃，不猜。
- 没有 Token 就没有数据。这不是 bug，是理杏仁的计费模型。

## 许可

MIT。上游数据归理杏仁，见 `THIRD-PARTY-NOTICES.md`。
