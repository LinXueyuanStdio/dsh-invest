# Changelog

> **历史迁移说明**：下文提到的五个旧注册面（`investSources` / `investExecutors` / `investExchanges` / `investLakeVenues` / `investDetails`）**已删除**（M5），现为 `ctx.invest.provideVenues` + manifest 切面；条目保留以记录当时版本。

## [Unreleased]

- 诊断改走宿主 context 的 `ctx.logger`（缺席时 console 后备）；不再直接写 console。

## 0.2.0 - 2026-11-16

- **凭据交给 provider**：执行器与适配器改用 `ctx.invest.credentialStore`，`LONGBRIDGE_APP_KEY/APP_SECRET/ACCESS_TOKEN` 只作默认值；核心不再保存 `credentials.json`。

- 增加 `locale/en.json` 与 `locale/zh.json`:插件页「包含的组件」里这一行的开关标题与
  说明改成可读文案(缺元数据时 DSH 会回退成包名)。

- 新增 `investDetails`（已删除） 面:`longbridge:stock` 标的详情 provider(港股/美股/新加坡)。
  - `depth`:官方 `/quote/depth` 五档(按位置序,不补 0)+ `/quote/quotes` 快照;
    时区按市场后缀,涨跌由最新价与昨收算;两个请求并行、互不拖累。
  - `news`:`/v1/content/{symbol}/news` 的标题/摘要/发布时间/外链(只留 http(s))。
  - `profile`:`/v1/quote/comp-overview` 的公司概况与发行上市两段;上游没有行业字段,
    因此不造「行业」一行。
  - 缺凭据 → `unavailable` 并指路环境变量;429 → `rate-limited`;不认识的标的 →
    `not-covered`;都不抛。
- 按市场后缀声明交易时钟（HK / US / SG）与 2026 年各市场休市日；声明 `requiresApiKey`。


## 0.1.0

- 首个版本:把长桥(Longbridge)接进 dsh-invest 的微内核。
  - `investSources`（已删除）:`longbridge` 港股/美股 K 线 venue(HTTP history-candlesticks)。
  - `investExecutors`（已删除）:`longbridge` 交易执行器(下单/查单/撤单/账户快照/挂单/对账/探测),
    实盘与模拟盘(`testnet` 档)共用一套 REST。
  - `investExchanges`（已删除）:`longbridge` 交易所适配器(Key → 账户卡)。
  - 浏览器半:登记 `LONGBRIDGE.HOST` 的图表周期表。
- 零运行期依赖:HMAC-SHA256 签名走 `node:crypto`,不引入 `longbridge` 原生 SDK。
