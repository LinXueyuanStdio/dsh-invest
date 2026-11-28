# Changelog

## 0.1.0

- 首个版本：注册 venue `kalshi`（预测市场 / 事件合约），四个切面：
  `catalog`（活跃、非组合市场）+ `history`（0–1 概率 K 线：60m 原生、1d 本地聚合）+
  `quote`（按 ticker 的批量报价：买一 / 卖一 / 最近成交）+ `detail`（结算规则、结算时间、行权价）。
- 上游是 `api.elections.kalshi.com/trade-api/v2` 的**公开行情**，免认证；所有出站只带一个 UA。
- **不做下单**：交易要 RSA-PSS(SHA256) 签名（ROADMAP §5.1 记了形状），本包不声明 `execution`。
- 目录带 `mve_filter=exclude`：不带它时 `status=open` 的前 1000 个市场全是 `KXMVE…` 组合
  （2026-11-28 实测），本地前缀过滤会得到空目录；本地仍保留前缀 + `status` 两道兜底。
- `1d` 由 60m 聚合：上游 `period_interval=1440` **恒回空数组**，所以不声明上游日线。
- 上游给的是**区间结束**时刻（`end_period_ts`），bar 的 `eventTime` 是开盘（减 1 小时）。
- 没有 OHLC 的小时（上游只给 `previous_dollars`）跳过，不造零振幅假 K 线。
- 分页：升序 → 去重留最后 → 裁 `[from, to]` → 取尾部 `limit` 根；单次上游请求按 5000 根切段。
- 报价：价格取买卖一中间价，`prevClose` 只在 `previous_price > 0` 时给，未覆盖的 id 放 `missing`。
